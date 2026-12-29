const axios = require('axios');
const { MPEGDecoder } = require('mpg123-decoder');

let decoderPromise = null;
async function getDecoder() {
  if (!decoderPromise) {
    decoderPromise = (async () => {
      const dec = new MPEGDecoder();
      await dec.ready;
      return dec;
    })();
  }
  return decoderPromise;
}

// Standard ITU-T G.711 A-Law encoding (16-bit signed linear PCM -> 8-bit A-Law)
function linearToAlaw(sample) {
  let pcm = Math.max(-32768, Math.min(32767, sample | 0));
  let mask = 0xd5;
  if (pcm < 0) {
    pcm = -pcm - 1;
    mask = 0x55;
  }
  let seg = 0;
  if (pcm >= 256) {
    let val = pcm >> 8;
    if (val >= 16) { seg += 4; val >>= 4; }
    if (val >= 4) { seg += 2; val >>= 2; }
    if (val >= 2) { seg += 1; }
    seg += 1;
  }
  const mantissa = seg === 0 ? (pcm >> 4) & 0x0f : (pcm >> (seg + 3)) & 0x0f;
  return ((seg << 4) | mantissa) ^ mask;
}

function splitTtsChunks(text, maxLen = 175) {
  const words = String(text || '').trim().split(/\s+/);
  const chunks = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxLen) {
      if (cur) chunks.push(cur.trim());
      cur = w;
    } else {
      cur = (cur + ' ' + w).trim();
    }
  }
  if (cur) chunks.push(cur.trim());
  return chunks;
}

function countInBengali(n) {
  const map = { 1: 'এক', 2: 'দুই', 3: 'তিন', 4: 'চার', 5: 'পাঁচ', 6: 'ছয়', 7: 'সাত', 8: 'আট', 9: 'নয়', 10: 'দশ', 11: 'এগারো', 12: 'বারো' };
  return map[n] || String(n);
}

function toTitleCase(str) {
  return String(str || '')
    .trim()
    .toLowerCase()
    .replace(/\b([a-z])/g, (ch) => ch.toUpperCase());
}

function monthToBengali(name) {
  const key = String(name || '').trim().toLowerCase();
  const map = {
    january: 'জানুয়ারি', jan: 'জানুয়ারি',
    february: 'ফেব্রুয়ারি', feb: 'ফেব্রুয়ারি',
    march: 'মার্চ', mar: 'মার্চ',
    april: 'এপ্রিল', apr: 'এপ্রিল',
    may: 'মে',
    june: 'জুন', jun: 'জুন',
    july: 'জুলাই', jul: 'জুলাই',
    august: 'আগস্ট', aug: 'আগস্ট',
    september: 'সেপ্টেম্বর', sep: 'সেপ্টেম্বর', sept: 'সেপ্টেম্বর',
    october: 'অক্টোবর', oct: 'অক্টোবর',
    november: 'নভেম্বর', nov: 'নভেম্বর',
    december: 'ডিসেম্বর', dec: 'ডিসেম্বর',
  };
  return map[key] || toTitleCase(name);
}

const ALREADY_PAID_NOTE = 'অর্থ পরিশোধ করা থাকলে বার্তাটি উপেক্ষা করুন।';

function buildDueReminderText({ regNo, studentName, dueMonthsText, year, monthlyDue = 0, admissionDue = 0 }) {
  const yr = year || new Date().getFullYear();
  const cleanName = toTitleCase(studentName);
  const mDue = Number(monthlyDue || 0);
  const aDue = Number(admissionDue || 0);
  const hasAdmission = aDue > 0;
  const isSmallFee = mDue > 0 && mDue < 2000;
  const months = String(dueMonthsText || '')
    .split(/[,+]+/)
    .map((m) => m.trim())
    .filter((m) => m && !/^(small|other|admission)/i.test(m))
    .map((m) => monthToBengali(m));
  const hasMonthlyMonths = mDue >= 2000 && months.length > 0;

  const prefix = `আসসালামু আলাইকুম, ডিয়ার গার্ডিয়ান। রেজিস্ট্রেশন নম্বর ${regNo}, ${cleanName} এর`;

  // Case 1: Both monthly (2000+) and admission due
  if (hasMonthlyMonths && hasAdmission) {
    const countWord = countInBengali(months.length);
    const monthsSpoken = months.length > 1
      ? `${months.slice(0, -1).join(', ')} ও ${months[months.length - 1]} ${yr}`
      : `${months[0]} ${yr}`;
    return `${prefix} ${countWord} মাসের মাসিক ফি বাকি আছে, ${monthsSpoken}, এবং অ্যাডমিশন ফি বাকি আছে। অনুগ্রহ করে ফি পেমেন্ট করে দিন। ${ALREADY_PAID_NOTE} ধন্যবাদ।`;
  }

  // Case 2: Monthly due (2000+) only
  if (hasMonthlyMonths) {
    const countWord = countInBengali(months.length);
    const monthsSpoken = months.length > 1
      ? `${months.slice(0, -1).join(', ')} ও ${months[months.length - 1]} ${yr}`
      : `${months[0]} ${yr}`;
    return `${prefix} ${countWord} মাসের মাসিক ফি বাকি আছে, ${monthsSpoken}। অনুগ্রহ করে মাসিক ফি পেমেন্ট করে দিন। ${ALREADY_PAID_NOTE} ধন্যবাদ।`;
  }

  // Case 3: Admission due + small misc/medical fee (< 2000)
  if (hasAdmission && isSmallFee) {
    return `${prefix} অ্যাডমিশন ফি এবং কিছু ফি বাকি আছে। অনুগ্রহ করে ফি পেমেন্ট করে দিন। ${ALREADY_PAID_NOTE} ধন্যবাদ।`;
  }

  // Case 4: Admission due only
  if (hasAdmission) {
    return `${prefix} অ্যাডমিশন ফি বাকি আছে। অনুগ্রহ করে অ্যাডমিশন ফি পেমেন্ট করে দিন। ${ALREADY_PAID_NOTE} ধন্যবাদ।`;
  }

  // Case 5: Small misc/medical fee (< 2000) only — do NOT call it monthly fee
  if (isSmallFee) {
    return `${prefix} কিছু ফি বাকি আছে। অনুগ্রহ করে ফি পেমেন্ট করে দিন। ${ALREADY_PAID_NOTE} ধন্যবাদ।`;
  }

  // Fallback (legacy callers passing only dueMonthsText)
  if (months.length > 0) {
    const countWord = countInBengali(months.length);
    const monthsSpoken = months.length > 1
      ? `${months.slice(0, -1).join(', ')} ও ${months[months.length - 1]} ${yr}`
      : `${months[0]} ${yr}`;
    return `${prefix} ${countWord} মাসের ফি বাকি আছে, ${monthsSpoken}। অনুগ্রহ করে মাসিক ফি পেমেন্ট করে দিন। ${ALREADY_PAID_NOTE} ধন্যবাদ।`;
  }

  return `${prefix} কিছু ফি বাকি আছে। অনুগ্রহ করে ফি পেমেন্ট করে দিন। ${ALREADY_PAID_NOTE} ধন্যবাদ।`;
}

function buildSdfReminderText({ regNo, studentName, sdfDueAmount }) {
  const cleanName = toTitleCase(studentName);
  const amount = Math.round(Number(sdfDueAmount || 0));
  return `আসসালামু আলাইকুম, ডিয়ার গার্ডিয়ান। রেজিস্ট্রেশন নম্বর ${regNo}, ${cleanName} এর এসডিএফ ফান্ডে ${amount} টাকা বাকি আছে। অনুগ্রহ করে এসডিএফ ফান্ডের টাকা নগদ জমা করে দিন, অনলাইনে নয়। ${ALREADY_PAID_NOTE} ধন্যবাদ।`;
}

let cachedHangupPrompts = null;

async function synthesizeHangupPromptsToAlaw() {
  if (cachedHangupPrompts) return cachedHangupPrompts;
  const phrases = [
    'মেসেজটি শুনে থাকলে অনুগ্রহ করে এখনই কলটি কেটে দিন।',
    'অনুগ্রহ করে কলটি কেটে দিন।',
    'দয়া করে এখনই কলটি কেটে দিন, না হলে কলটি কেটে যাবে।'
  ];
  const waitSilence = Buffer.alloc(44000, 0xd5); // 5.5s silence at 8kHz to wait for user hangup
  const prompts = [];
  for (const p of phrases) {
    const audio = await synthesizeTextToAlaw(p, { leadingSilenceBytes: 1600, trailingSilenceBytes: 0 });
    prompts.push(Buffer.concat([audio, waitSilence]));
  }
  cachedHangupPrompts = prompts;
  return prompts;
}

async function synthesizeTextToAlaw(text, opts = {}) {
  const leadingBytes = typeof opts.leadingSilenceBytes === 'number' ? opts.leadingSilenceBytes : 4000;
  const trailingBytes = typeof opts.trailingSilenceBytes === 'number' ? opts.trailingSilenceBytes : 6400;
  const chunks = splitTtsChunks(text);
  const decoder = await getDecoder();
  const alawParts = [];

  // Leading silence so first words are never clipped on pickup
  if (leadingBytes > 0) alawParts.push(Buffer.alloc(leadingBytes, 0xd5));

  for (const chunk of chunks) {
    const resp = await axios.get('https://translate.google.com/translate_tts', {
      params: { ie: 'UTF-8', q: chunk, tl: 'bn', client: 'tw-ob' },
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      responseType: 'arraybuffer',
      timeout: 15000,
    });
    const decoded = decoder.decode(new Uint8Array(resp.data));
    const { channelData, samplesDecoded, sampleRate } = decoded;
    if (!samplesDecoded || !channelData?.length) continue;

    // Mix to mono Float32
    const mono = new Float32Array(samplesDecoded);
    if (channelData.length === 1) {
      mono.set(channelData[0]);
    } else {
      const ch0 = channelData[0];
      const ch1 = channelData[1];
      for (let i = 0; i < samplesDecoded; i++) {
        mono[i] = 0.5 * (ch0[i] + ch1[i]);
      }
    }

    // Anti-alias low-pass filter (3.4kHz smoothing) before downsampling 24kHz -> 8kHz
    const filtered = new Float32Array(samplesDecoded);
    for (let i = 0; i < samplesDecoded; i++) {
      const m2 = mono[Math.max(0, i - 2)];
      const m1 = mono[Math.max(0, i - 1)];
      const c0 = mono[i];
      const p1 = mono[Math.min(samplesDecoded - 1, i + 1)];
      const p2 = mono[Math.min(samplesDecoded - 1, i + 2)];
      filtered[i] = 0.1 * m2 + 0.2 * m1 + 0.4 * c0 + 0.2 * p1 + 0.1 * p2;
    }

    // Normalize peak loudness to ~0.72 so voice is clear without A-Law quantization noise or clipping
    let peak = 0;
    for (let i = 0; i < samplesDecoded; i++) {
      const a = Math.abs(filtered[i]);
      if (a > peak) peak = a;
    }
    const gain = peak > 0.01 ? Math.min(3.0, 0.72 / peak) : 1.0;

    // Linearly resample from sampleRate -> 8000 Hz and encode to A-Law
    const ratio = sampleRate / 8000;
    const outLen = Math.floor(samplesDecoded / ratio);
    const alawBuf = Buffer.allocUnsafe(outLen);
    for (let i = 0; i < outLen; i++) {
      const srcPos = i * ratio;
      const idx = Math.floor(srcPos);
      const frac = srcPos - idx;
      const s0 = filtered[idx] || 0;
      const s1 = filtered[Math.min(idx + 1, samplesDecoded - 1)] || s0;
      const sample = (s0 + (s1 - s0) * frac) * gain * 32767;
      alawBuf[i] = linearToAlaw(sample);
    }
    alawParts.push(alawBuf);
  }

  // Trailing silence before auto-hangup
  if (trailingBytes > 0) alawParts.push(Buffer.alloc(trailingBytes, 0xd5));
  return Buffer.concat(alawParts);
}

module.exports = {
  buildDueReminderText,
  buildSdfReminderText,
  synthesizeTextToAlaw,
  synthesizeHangupPromptsToAlaw,
};
