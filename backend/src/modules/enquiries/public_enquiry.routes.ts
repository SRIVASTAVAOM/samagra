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

/** Website address -> school code */
const WEBSITE_SCHOOLS: Record<string, string> = {
  'https://www.dlintschool.info': 'DLSC',
  'https://dlintschool.info': 'DLSC',
};

const schoolCodeFor = (origin: string | undefined): string | null =>
  origin && Object.prototype.hasOwnProperty.call(WEBSITE_SCHOOLS, origin) ? WEBSITE_SCHOOLS[origin] : null;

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
    origin: (origin, callback) => callback(null, schoolCodeFor(origin) !== null),
    credentials: false,
    methods: ['POST'],
    allowedHeaders: ['Content-Type'],
  })
);

/** POST /public/enquiries — admission enquiry from the school website. */
router.post('/', websiteEnquiryLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const code = schoolCodeFor(req.get('origin'));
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
