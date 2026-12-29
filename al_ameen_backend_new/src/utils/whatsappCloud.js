const GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION || 'v22.0';

function getWhatsAppConfig() {
  const accessToken = String(process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const phoneNumberId = String(process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const businessAccountId = String(process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '').trim();
  return {
    accessToken,
    phoneNumberId,
    businessAccountId,
    configured: Boolean(accessToken && phoneNumberId),
  };
}

function normalizeWhatsAppPhone(raw) {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return digits.length >= 10 ? digits : '';
}

function formatInrPlain(amount) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return '0';
  return Math.round(num).toLocaleString('en-IN');
}

async function graphRequest(path, { method = 'GET', body } = {}) {
  const cfg = getWhatsAppConfig();
  if (!cfg.configured) {
    throw new Error('WhatsApp Cloud API is not configured (missing WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID)');
  }
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${path.replace(/^\/+/, '')}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${cfg.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || data?.error?.error_user_msg || `Meta API HTTP ${res.status}`;
    const err = new Error(msg);
    err.meta = data?.error || data;
    err.status = res.status;
    throw err;
  }
  return data;
}

async function sendTemplateMessage({ to, templateName, languageCode = 'en', bodyParams = [] }) {
  const cfg = getWhatsAppConfig();
  const normalizedTo = normalizeWhatsAppPhone(to);
  if (!normalizedTo) throw new Error(`Invalid phone number: ${to}`);

  const components = bodyParams.length
    ? [
        {
          type: 'body',
          parameters: bodyParams.map((val) => ({
            type: 'text',
            text: String(val ?? '-').slice(0, 1024),
          })),
        },
      ]
    : [];

  return graphRequest(`${cfg.phoneNumberId}/messages`, {
    method: 'POST',
    body: {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: normalizedTo,
      type: 'template',
      template: {
        name: templateName,
        language: { code: languageCode },
        components,
      },
    },
  });
}

async function sendDueFeeReminderTemplate({ to, regNo, studentName, dueDetails, totalAmount, templateName = 'due_fee_reminder', languageCode = 'en' }) {
  return sendTemplateMessage({
    to,
    templateName,
    languageCode,
    bodyParams: [
      String(regNo || '-'),
      String(studentName || 'Student'),
      String(dueDetails || 'Pending Fees'),
      formatInrPlain(totalAmount),
    ],
  });
}

async function sendSdfDueReminderTemplate({ to, regNo, studentName, sdfAmount, templateName = 'sdf_due_reminder', languageCode = 'en' }) {
  return sendTemplateMessage({
    to,
    templateName,
    languageCode,
    bodyParams: [
      String(regNo || '-'),
      String(studentName || 'Student'),
      formatInrPlain(sdfAmount),
    ],
  });
}

async function sendGeneralNoticeTemplate({ to, title, message, templateName = 'general_notice', languageCode = 'en' }) {
  return sendTemplateMessage({
    to,
    templateName,
    languageCode,
    bodyParams: [
      String(title || 'Notice').replace(/\s*\n\s*/g, ' ').trim().slice(0, 120),
      String(message || '').replace(/\r?\n/g, ' | ').trim().slice(0, 900),
    ],
  });
}

async function listTemplates() {
  const cfg = getWhatsAppConfig();
  if (!cfg.businessAccountId) throw new Error('Missing WHATSAPP_BUSINESS_ACCOUNT_ID');
  return graphRequest(`${cfg.businessAccountId}/message_templates?fields=name,status,category,language&limit=50`);
}

const DEFAULT_BILINGUAL_TEMPLATES = [
  {
    name: 'due_fee_reminder_v2',
    category: 'UTILITY',
    language: 'en',
    components: [
      {
        type: 'BODY',
        text:
          'Assalamu Alaikum, Dear Guardian,\n' +
          'Fees due reminder from Al-Ameen Mission Academy, Memari.\n' +
          'Reg No: {{1}}\n' +
          'Student: {{2}}\n' +
          'Due: {{3}}\n' +
          'Amount: Rs. {{4}}\n' +
          'Please pay at the earliest. Ignore if already paid.\n\n' +
          'আসসালামু আলাইকুম, প্রিয় অভিভাবক,\n' +
          'রেজিস্ট্রেশন নম্বর {{1}}, {{2}} এর {{3}} বাবদ {{4}} টাকা বাকি আছে। অনুগ্রহ করে দ্রুত পরিশোধ করুন। অর্থ পরিশোধ করা থাকলে বার্তাটি উপেক্ষা করুন।\n' +
          '- Al-Ameen Mission Academy, Memari',
        example: {
          body_text: [['61477', 'Sohasini Nasrin Sekh', 'November, December', '10,590']],
        },
      },
    ],
  },
  {
    name: 'sdf_due_reminder_v2',
    category: 'UTILITY',
    language: 'en',
    components: [
      {
        type: 'BODY',
        text:
          'Assalamu Alaikum, Dear Guardian,\n' +
          'SDF (Student Deposit Fund) due reminder from Al-Ameen Mission Academy, Memari.\n' +
          'Reg No: {{1}}\n' +
          'Student: {{2}}\n' +
          'SDF Due Amount: Rs. {{3}}\n' +
          'Please deposit in CASH at office (not online). Ignore if already paid.\n\n' +
          'আসসালামু আলাইকুম, প্রিয় অভিভাবক,\n' +
          'রেজিস্ট্রেশন নম্বর {{1}}, {{2}} এর এসডিএফ ফান্ডে {{3}} টাকা বাকি আছে। অনুগ্রহ করে অফিসে নগদ জমা করুন (অনলাইনে নয়)। অর্থ পরিশোধ করা থাকলে বার্তাটি উপেক্ষা করুন।\n' +
          '- Al-Ameen Mission Academy, Memari',
        example: {
          body_text: [['53862', 'Sania Sultana', '450']],
        },
      },
    ],
  },
  {
    name: 'general_notice',
    category: 'UTILITY',
    language: 'en',
    components: [
      {
        type: 'BODY',
        text:
          'Assalamu Alaikum, Dear Guardian,\n' +
          'Al-Ameen Mission Academy, Memari\n\n' +
          '*{{1}}*\n' +
          '{{2}}\n\n' +
          'Thank you.\n' +
          '- Al-Ameen Mission Academy, Memari',
        example: {
          body_text: [['Important Notice (2027 Session)', 'Reporting date is 2nd January 2027 at 10 AM. Please bring original documents and bedding items.']],
        },
      },
    ],
  },
];

async function ensureDefaultTemplates() {
  const cfg = getWhatsAppConfig();
  if (!cfg.businessAccountId) throw new Error('Missing WHATSAPP_BUSINESS_ACCOUNT_ID');
  const existingRes = await listTemplates();
  const existingNames = new Set((existingRes?.data || []).map((t) => `${t.name}:${t.language}`));
  const results = [];
  for (const tpl of DEFAULT_BILINGUAL_TEMPLATES) {
    const key = `${tpl.name}:${tpl.language}`;
    if (existingNames.has(key)) {
      const found = (existingRes.data || []).find((t) => t.name === tpl.name && t.language === tpl.language);
      results.push({ name: tpl.name, action: 'exists', status: found?.status || 'UNKNOWN' });
      continue;
    }
    try {
      const created = await graphRequest(`${cfg.businessAccountId}/message_templates`, {
        method: 'POST',
        body: tpl,
      });
      results.push({ name: tpl.name, action: 'created', id: created?.id, status: created?.status || 'PENDING' });
    } catch (err) {
      results.push({ name: tpl.name, action: 'error', error: err.message });
    }
  }
  return results;
}

module.exports = {
  getWhatsAppConfig,
  normalizeWhatsAppPhone,
  sendTemplateMessage,
  sendDueFeeReminderTemplate,
  sendSdfDueReminderTemplate,
  sendGeneralNoticeTemplate,
  listTemplates,
  ensureDefaultTemplates,
  DEFAULT_BILINGUAL_TEMPLATES,
};
