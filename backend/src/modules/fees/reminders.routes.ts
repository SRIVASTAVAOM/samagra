/**
 * Fee reminders by SMS.
 *  POST /reminders/queue  builds messages for defaulters into sms_outbox (QUEUED)
 *  POST /reminders/send   delivers queued messages through the configured provider
 * SMS_PROVIDER=CONSOLE logs messages only. SMS_PROVIDER=HTTP posts JSON
 * { sender, to, message } to SMS_HTTP_URL; adapt sendViaHttp() to the provider's API.
 * Messages sent in India must use a DLT-registered template.
 */
import { Router } from 'express';
import { z } from 'zod';
import { feePool as pool, many, one, h, ok, me, allow, own, audit, today, isoDate } from './fee.lib';
import { feeConfig as config } from './fee.config';

export const remindersRouter = Router();
const uuid = z.string().uuid();

export function fillTemplate(tpl: string, v: Record<string, string | number>) {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (v[k] !== undefined ? String(v[k]) : `{${k}}`));
}

async function sendViaHttp(phone: string, message: string): Promise<string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (config.SMS_HTTP_AUTH_HEADER.includes(':')) {
    const [k, ...v] = config.SMS_HTTP_AUTH_HEADER.split(':');
    headers[k.trim()] = v.join(':').trim();
  }
  const r = await fetch(config.SMS_HTTP_URL, { method: 'POST', headers, body: JSON.stringify({ sender: config.SMS_SENDER_ID, to: phone, message }) });
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return `http-${r.status}`;
}

const DEFAULT_TEMPLATE = 'Dear Parent, fees of Rs {balance} are outstanding for {name} ({adm_no}, Class {class}). Kindly clear the dues at the earliest. - {school}';

remindersRouter.post('/reminders/queue', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req);
  const b = z.object({
    sessionId: uuid, classId: uuid.optional(), asOfDate: z.string().regex(isoDate).default(() => today()), minBalance: z.number().min(0).default(1),
    template: z.string().min(10).max(500).default(DEFAULT_TEMPLATE),
  }).parse(req.body);
  await own(pool, 'session', b.sessionId, u.schoolId); await own(pool, 'class', b.classId, u.schoolId);
  const school = await one(pool, 'SELECT name FROM schools WHERE id = $1', [u.schoolId]);
  // Only amounts that have fallen due by asOfDate, for students still on roll
  const rows = await many(pool, `
    SELECT st.id AS student_id, st.adm_no, st.name, st.phone, c.name AS class_name, SUM(v.balance) AS balance
      FROM v_due_status v JOIN v_fee_students st ON st.id = v.student_id JOIN classes c ON c.id = v.collect_class_id
      JOIN fee_enrollments e ON e.id = v.collect_enrollment_id
     WHERE v.school_id = $1 AND v.collect_session_id = $2 AND ($3::uuid IS NULL OR v.collect_class_id = $3)
       AND v.due_date <= $4 AND st.is_active AND e.exit_status IS NULL
     GROUP BY st.id, st.adm_no, st.name, st.phone, c.name
    HAVING SUM(v.balance) >= $5`, [u.schoolId, b.sessionId, b.classId ?? null, b.asOfDate, b.minBalance]);
  let queued = 0; const noPhone: string[] = [];
  for (const r of rows) {
    if (!r.phone) { noPhone.push(r.adm_no); continue; }
    const msg = fillTemplate(b.template, { name: r.name, adm_no: r.adm_no, class: r.class_name, balance: Number(r.balance).toFixed(0), school: school.name });
    await pool.query(`INSERT INTO sms_outbox (school_id, student_id, phone, message, purpose) VALUES ($1,$2,$3,$4,'REMINDER')`, [u.schoolId, r.student_id, r.phone, msg]);
    queued++;
  }
  await audit(pool, u.schoolId, u.userId, 'REMINDER_QUEUE', 'sms_outbox', null, { ...b, queued });
  ok(res, { defaulters: rows.length, queued, noPhone });
}));

remindersRouter.post('/reminders/send', allow('ACCOUNTANT'), h(async (req, res) => {
  const u = me(req);
  const b = z.object({ limit: z.number().int().min(1).max(1000).default(200) }).parse(req.body ?? {});
  const msgs = await many(pool, `SELECT id, phone, message FROM sms_outbox WHERE school_id = $1 AND status = 'QUEUED' ORDER BY id LIMIT $2`, [u.schoolId, b.limit]);
  let sent = 0, failed = 0;
  for (const m of msgs) {
    try {
      const ref = config.SMS_PROVIDER === 'HTTP' ? await sendViaHttp(m.phone, m.message) : (console.log(`[SMS] ${m.phone}: ${m.message}`), 'console');
      await pool.query(`UPDATE sms_outbox SET status = 'SENT', provider_ref = $2, sent_at = now() WHERE id = $1`, [m.id, ref]);
      sent++;
    } catch (e: any) {
      await pool.query(`UPDATE sms_outbox SET status = 'FAILED', error = $2 WHERE id = $1`, [m.id, String(e.message).slice(0, 500)]);
      failed++;
    }
  }
  ok(res, { provider: config.SMS_PROVIDER, sent, failed });
}));

remindersRouter.get('/reminders', h(async (req, res) => {
  const q = z.object({ status: z.enum(['QUEUED', 'SENT', 'FAILED']).optional() }).parse(req.query);
  ok(res, await many(pool, `SELECT * FROM sms_outbox WHERE school_id = $1 AND ($2::text IS NULL OR status = $2) ORDER BY id DESC LIMIT 500`, [me(req).schoolId, q.status ?? null]));
}));
