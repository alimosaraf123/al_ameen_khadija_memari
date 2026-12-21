const express = require('express');
const pool = require('../db');
const { auth, allow } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const whatsapp = require('../utils/whatsappCloud');

const router = express.Router();
const roles = allow('super_admin', 'admin', 'office');

const schemaReady = pool.query(`
  CREATE TABLE IF NOT EXISTS whatsapp_reminder_logs (
    id BIGSERIAL PRIMARY KEY,
    reminder_type VARCHAR(20) NOT NULL,
    reg_no VARCHAR(40),
    student_name VARCHAR(200),
    phone VARCHAR(30) NOT NULL,
    due_details TEXT,
    amount NUMERIC(12,2),
    template_name VARCHAR(100),
    wa_message_id VARCHAR(120),
    status VARCHAR(20) NOT NULL DEFAULT 'sent',
    error_message TEXT,
    sent_by VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_wa_logs_created ON whatsapp_reminder_logs(created_at DESC);
`);

router.get('/status', auth, roles, asyncHandler(async (req, res) => {
  await schemaReady;
  const cfg = whatsapp.getWhatsAppConfig();
  let templates = [];
  let templateError = null;
  if (cfg.configured && cfg.businessAccountId) {
    try {
      const data = await whatsapp.listTemplates();
      templates = (data?.data || []).map((t) => ({
        name: t.name,
        status: t.status,
        category: t.category,
        language: t.language,
      }));
    } catch (err) {
      templateError = err.message;
    }
  }
  const counts = await pool.query(`
    SELECT
      COUNT(*) FILTER (WHERE status = 'sent')::int AS total_sent,
      COUNT(*) FILTER (WHERE status = 'failed')::int AS total_failed,
      COUNT(*) FILTER (WHERE status = 'sent' AND created_at::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date)::int AS sent_today
    FROM whatsapp_reminder_logs
  `);
  res.json({
    success: true,
    configured: cfg.configured,
    phone_number_id_set: Boolean(cfg.phoneNumberId),
    business_account_id_set: Boolean(cfg.businessAccountId),
    templates,
    template_error: templateError,
    stats: counts.rows[0] || { total_sent: 0, total_failed: 0, sent_today: 0 },
  });
}));

router.post('/templates/setup', auth, allow('super_admin', 'admin'), asyncHandler(async (req, res) => {
  const results = await whatsapp.ensureDefaultTemplates();
  res.json({ success: true, results });
}));

router.post('/test', auth, roles, asyncHandler(async (req, res) => {
  await schemaReady;
  const { phone, type = 'due', reg_no = '61477', student_name = 'Test Student', due_details = 'November, December', amount = 450 } = req.body || {};
  const normalized = whatsapp.normalizeWhatsAppPhone(phone);
  if (!normalized) return res.status(400).json({ success: false, message: 'Valid 10-digit mobile number required.' });

  const isSdf = String(type).toLowerCase() === 'sdf';
  const sentBy = req.user?.username || req.user?.name || String(req.user?.userId || 'admin');
  const templateName = isSdf ? 'sdf_due_reminder' : 'due_fee_reminder';

  try {
    const resp = isSdf
      ? await whatsapp.sendSdfDueReminderTemplate({ to: normalized, regNo: reg_no, studentName: student_name, sdfAmount: amount })
      : await whatsapp.sendDueFeeReminderTemplate({ to: normalized, regNo: reg_no, studentName: student_name, dueDetails: due_details, totalAmount: amount });

    const waId = resp?.messages?.[0]?.id || null;
    await pool.query(
      `INSERT INTO whatsapp_reminder_logs(reminder_type, reg_no, student_name, phone, due_details, amount, template_name, wa_message_id, status, sent_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,'sent',$9)`,
      [isSdf ? 'sdf_test' : 'due_test', reg_no, student_name, normalized, isSdf ? 'SDF Due' : due_details, Number(amount || 0), templateName, waId, sentBy]
    );
    res.json({ success: true, wa_message_id: waId, to: normalized, template: templateName });
  } catch (err) {
    await pool.query(
      `INSERT INTO whatsapp_reminder_logs(reminder_type, reg_no, student_name, phone, due_details, amount, template_name, status, error_message, sent_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,'failed',$8,$9)`,
      [isSdf ? 'sdf_test' : 'due_test', reg_no, student_name, normalized, isSdf ? 'SDF Due' : due_details, Number(amount || 0), templateName, err.message, sentBy]
    );
    res.status(400).json({ success: false, message: err.message });
  }
}));

router.post('/send-bulk', auth, roles, asyncHandler(async (req, res) => {
  await schemaReady;
  const { type = 'due', items = [] } = req.body || {};
  if (!Array.isArray(items) || !items.length) {
    return res.status(400).json({ success: false, message: 'No recipients provided.' });
  }
  const isSdf = String(type).toLowerCase() === 'sdf';
  const templateName = isSdf ? 'sdf_due_reminder' : 'due_fee_reminder';
  const sentBy = req.user?.username || req.user?.name || String(req.user?.userId || 'admin');

  let sent = 0;
  let failed = 0;
  const results = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i] || {};
    const normalized = whatsapp.normalizeWhatsAppPhone(it.phone || it.mobile);
    const regNo = String(it.reg_no || it.regNo || '-');
    const studentName = String(it.student_name || it.studentName || 'Student');
    const dueDetails = String(it.due_details || it.dueDetails || (isSdf ? 'SDF Due' : 'Pending Fees'));
    const amount = Number(it.amount || 0);

    if (!normalized) {
      failed++;
      results.push({ reg_no: regNo, student_name: studentName, status: 'failed', error: 'Invalid mobile number' });
      continue;
    }

    try {
      const resp = isSdf
        ? await whatsapp.sendSdfDueReminderTemplate({ to: normalized, regNo, studentName, sdfAmount: amount })
        : await whatsapp.sendDueFeeReminderTemplate({ to: normalized, regNo, studentName, dueDetails, totalAmount: amount });

      const waId = resp?.messages?.[0]?.id || null;
      await pool.query(
        `INSERT INTO whatsapp_reminder_logs(reminder_type, reg_no, student_name, phone, due_details, amount, template_name, wa_message_id, status, sent_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,'sent',$9)`,
        [isSdf ? 'sdf' : 'due', regNo, studentName, normalized, dueDetails, amount, templateName, waId, sentBy]
      );
      sent++;
      results.push({ reg_no: regNo, student_name: studentName, phone: normalized, status: 'sent', wa_message_id: waId });
    } catch (err) {
      await pool.query(
        `INSERT INTO whatsapp_reminder_logs(reminder_type, reg_no, student_name, phone, due_details, amount, template_name, status, error_message, sent_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,'failed',$8,$9)`,
        [isSdf ? 'sdf' : 'due', regNo, studentName, normalized, dueDetails, amount, templateName, err.message, sentBy]
      );
      failed++;
      results.push({ reg_no: regNo, student_name: studentName, phone: normalized, status: 'failed', error: err.message });
    }

    // Small pacing delay between messages (one by one)
    if (i < items.length - 1) {
      await new Promise((r) => setTimeout(r, 350));
    }
  }

  res.json({ success: true, total: items.length, sent, failed, results });
}));

router.get('/logs', auth, roles, asyncHandler(async (req, res) => {
  await schemaReady;
  const limit = Math.min(300, Math.max(10, Number(req.query.limit || 100)));
  const r = await pool.query(
    `SELECT * FROM whatsapp_reminder_logs ORDER BY created_at DESC LIMIT $1`,
    [limit]
  );
  res.json({ success: true, logs: r.rows });
}));

module.exports = router;
