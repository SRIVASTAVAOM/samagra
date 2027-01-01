/**
 * Admission enquiries sent from a school's public website.
 *
 * No login: a parent fills the form and the enquiry appears in
 * Front Desk > Admission Query with source "Website" and status "NEW".
 * The school is decided here from the website address, never by the request body.
 * This route has its own CORS rule, so these websites get no access to the rest of the API.
 */
import { Router, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { z } from 'zod';
import { pool } from '../../config/db.config';
import { isModuleEnabled, normalizeEnabledModules } from '../../config/modules.registry';
import { createRateLimiter } from '../../middlewares/rateLimit.middleware';
import { TokenPayload } from '../../types/auth.types';
import { EnquiryService, createEnquirySchema } from './enquiry.service';

/** Website address -> school code fallback */
const WEBSITE_SCHOOLS: Record<string, string> = {
  'https://www.dlintschool.info': 'DLSC',
  'https://dlintschool.info': 'DLSC',
};

const WEBSITE_CACHE_TTL_MS = 60 * 1000;
let websiteCache: { expiresAt: number; hosts: Map<string, string | null> } | null = null;

/** Parse an HTTPS URL and return lowercased hostname with a single leading `www.` stripped. */
const normalizeHttpsHostname = (raw: string | undefined | null): string | null => {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return null;
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
};

const loadWebsiteHostMap = async (): Promise<Map<string, string | null> | null> => {
  const now = Date.now();
  if (websiteCache && websiteCache.expiresAt > now) {
    return websiteCache.hosts;
  }
  try {
    const { rows } = await pool.query(
      `SELECT code, website_url FROM schools
        WHERE status = 'ACTIVE' AND website_url IS NOT NULL`
    );
    const hosts = new Map<string, string | null>();
    for (const row of rows) {
      const host = normalizeHttpsHostname(row.website_url);
      const code = typeof row.code === 'string' ? row.code.trim().toUpperCase() : '';
      if (!host || !code) continue;
      if (hosts.has(host)) {
        // Ambiguous: two or more active schools normalize to the same hostname.
        hosts.set(host, null);
      } else {
        hosts.set(host, code);
      }
    }
    websiteCache = { expiresAt: now + WEBSITE_CACHE_TTL_MS, hosts };
    return hosts;
  } catch {
    console.error('[public_enquiry] Failed to load active school websites');
    return null;
  }
};

export const resolveSchoolCodeFromOrigin = async (origin: string | undefined): Promise<string | null> => {
  if (!origin) return null;
  let parsed: URL;
  try {
    parsed = new URL(origin.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname) return null;

  if (Object.prototype.hasOwnProperty.call(WEBSITE_SCHOOLS, parsed.origin)) {
    return WEBSITE_SCHOOLS[parsed.origin];
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const hostMap = await loadWebsiteHostMap();
  if (!hostMap) return null;
  return hostMap.get(host) ?? null;
};

/** "+91 98765 43210" and "098765 43210" become "9876543210". */
const tenDigits = (v: string) => {
  const d = v.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d;
};

const websiteEnquirySchema = z.object({
  student_name: z.string().trim().min(2, 'Student name is required').max(120),
  class_name: z.string().trim().min(1, 'Class is required').max(50),
  parent_name: z.string().trim().min(2, 'Parent / guardian name is required').max(120),
  mobile: z
    .string()
    .max(20, 'Mobile number must be 10 digits')
    .transform(tenDigits)
    .refine((v) => /^[6-9]\d{9}$/.test(v), 'Mobile number must be 10 digits'),
  message: z.string().trim().max(1000, 'Message is too long').optional().default(''),
  /** Hidden field that people never see; only bots fill it. */
  website: z.string().max(200).optional().default(''),
});

const websiteEnquiryLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many enquiries from this network. Please try again later or call the school.',
});

const todayInIndia = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const router = Router();

router.use(
  cors({
    origin: (origin, callback) => {
      resolveSchoolCodeFromOrigin(origin)
        .then((code) => callback(null, code !== null))
        .catch(() => callback(null, false));
    },
    credentials: false,
    methods: ['POST'],
    allowedHeaders: ['Content-Type'],
  })
);

/** POST /public/enquiries — admission enquiry from the school website. */
router.post('/', websiteEnquiryLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const code = await resolveSchoolCodeFromOrigin(req.get('origin'));
    if (!code) {
      res.status(403).json({ success: false, error: 'This website cannot send enquiries' });
      return;
    }

    const parsed = websiteEnquirySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid enquiry' });
      return;
    }
    const form = parsed.data;
    if (form.website) {
      res.status(201).json({ success: true });
      return;
    }

    const { rows } = await pool.query(
      `SELECT id, enabled_modules FROM schools
        WHERE UPPER(code) = $1 AND COALESCE(status, 'ACTIVE') = 'ACTIVE' LIMIT 1`,
      [code]
    );
    if (!rows.length || !isModuleEnabled(normalizeEnabledModules(rows[0].enabled_modules), 'front_desk')) {
      res.status(503).json({ success: false, error: 'Online enquiry is not available right now' });
      return;
    }

    const input = createEnquirySchema.parse({
      enquiry_date: todayInIndia(),
      student_name: form.student_name,
      class_sought: form.class_name,
      father_name: form.parent_name,
      mobile: form.mobile,
      source: 'Website',
      remarks: form.message,
    });
    // Nobody is logged in: only the school is known, and created_by stays empty.
    const visitor = { schoolId: rows[0].id, userId: null } as unknown as TokenPayload;
    await EnquiryService.create(visitor, input);
    res.status(201).json({ success: true });
  } catch (error) {
    next(error);
  }
});

export default router;
