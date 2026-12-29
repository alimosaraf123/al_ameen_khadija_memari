const pool = require('../db');
const { getDueListData } = require('../utils/alAmeenAccounts');
const { buildDueReminderText, buildSdfReminderText, synthesizeTextToAlaw, synthesizeHangupPromptsToAlaw } = require('../utils/dueReminderTts');
const { placeDueReminderCall, isSipBridgeActive } = require('./yealinkSipBridge');

let tablesEnsured = false;
let workerTimer = null;
let isCallInProgress = false;
let lastAutoSyncKey = '';
let lastSdfAutoSyncKey = '';

function getSdfCycleKey(ist) {
  const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const dow = dayMap[ist.weekday] ?? 0;
  const dt = new Date(Date.UTC(ist.year, ist.month - 1, ist.day));
  dt.setUTCDate(dt.getUTCDate() + (4 - dow));
  return `SDF-${dt.toISOString().slice(0, 10)}`;
}

function isWithinSdfReminderWindow(date = new Date()) {
  const ist = getIstParts(date);
  const isThursday = ist.weekday === 'Thu';
  const inHours = ist.hour >= 8 && ist.hour < 20;
  return {
    allowed: isThursday && inHours,
    isThursday,
    inHours,
    ist,
    sdfCycleKey: getSdfCycleKey(ist)
  };
}

function cleanMobile(val) {
  let digits = String(val || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits.length === 10 ? digits : '';
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const MONTH_INDEX = {
  january: 1, jan: 1,
  february: 2, feb: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12
};

function parseDueMonths(dueMonthStr) {
  return String(dueMonthStr || '')
    .split(/[,&/|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// Monthly fees become due after the 10th of each month.
// When monthly_due >= 2000, expand continuously from the earliest due month up to current month (if day > 10).
function expandDueMonthsToCurrent(rawDueMonth, ist) {
  const tokens = parseDueMonths(rawDueMonth);
  const indices = tokens
    .map((t) => MONTH_INDEX[t.toLowerCase()])
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 12);

  if (indices.length === 0) return tokens;

  const endMonth = ist.day > 10 ? ist.month : (ist.month === 1 ? 12 : ist.month - 1);
  // Pick the earliest month going backwards from endMonth (handles Dec -> Jan wrap properly)
  let bestStart = indices[0];
  let bestSpan = (endMonth - indices[0] + 12) % 12;
  for (const idx of indices) {
    const span = (endMonth - idx + 12) % 12;
    if (span <= 10 && span > bestSpan) {
      bestSpan = span;
      bestStart = idx;
    }
  }

  if (bestSpan > 10) {
    return tokens.map((t) => {
      const idx = MONTH_INDEX[t.toLowerCase()];
      return idx ? MONTH_NAMES[idx - 1] : t;
    });
  }

  const expanded = [];
  for (let step = 0; step <= bestSpan; step++) {
    const mNum = ((bestStart - 1 + step) % 12) + 1;
    expanded.push(MONTH_NAMES[mNum - 1]);
  }
  return expanded;
}

function getIstParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  const map = {};
  for (const p of fmt.formatToParts(date)) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  const weekday = map.weekday; // Sun, Mon, Tue, Wed, Thu, Fri, Sat
  const cycleMonth = `${year}-${String(month).padStart(2, '0')}`;
  const toDateParam = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, hour, minute, weekday, cycleMonth, toDateParam, dateKey };
}

function isWithinDueReminderWindow(date = new Date()) {
  const ist = getIstParts(date);
  const inDateRange = ist.day >= 20 && ist.day <= 30;
  const allowedDay = ist.weekday !== 'Fri' && ist.weekday !== 'Sat';
  const inHours = ist.hour >= 8 && ist.hour < 20;
  return {
    allowed: inDateRange && allowedDay && inHours,
    inDateRange,
    allowedDay,
    inHours,
    ist
  };
}

async function ensureDueReminderTables() {
  if (tablesEnsured) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS due_reminder_settings (
      id INTEGER PRIMARY KEY DEFAULT 1,
      is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      active_classes JSONB NOT NULL DEFAULT '[]'::jsonb,
      force_run_now BOOLEAN NOT NULL DEFAULT FALSE,
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE due_reminder_settings
      ADD COLUMN IF NOT EXISTS active_classes JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE due_reminder_settings
      ADD COLUMN IF NOT EXISTS force_run_now BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE due_reminder_settings
      ADD COLUMN IF NOT EXISTS sdf_enabled BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE due_reminder_settings
      ADD COLUMN IF NOT EXISTS sdf_force_run_now BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE due_reminder_settings
      ADD COLUMN IF NOT EXISTS sdf_active_classes JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE due_reminder_settings
      ADD COLUMN IF NOT EXISTS sdf_min_amount NUMERIC NOT NULL DEFAULT 100;
    INSERT INTO due_reminder_settings (id, is_enabled, active_classes, force_run_now)
    VALUES (1, FALSE, '[]'::jsonb, FALSE)
    ON CONFLICT (id) DO NOTHING;

    CREATE TABLE IF NOT EXISTS due_reminder_calls (
      id SERIAL PRIMARY KEY,
      cycle_month TEXT NOT NULL,
      is_test BOOLEAN NOT NULL DEFAULT FALSE,
      student_id INTEGER,
      reg_no TEXT NOT NULL,
      student_name TEXT NOT NULL,
      class_name TEXT,
      due_months TEXT NOT NULL,
      due_month_count INTEGER NOT NULL DEFAULT 0,
      monthly_due NUMERIC DEFAULT 0,
      admission_due NUMERIC DEFAULT 0,
      due_type TEXT DEFAULT 'monthly',
      father_mobile TEXT,
      mother_mobile TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      last_target TEXT,
      last_dialed_mobile TEXT,
      attempt_count INTEGER NOT NULL DEFAULT 0,
      quick_retry_count INTEGER NOT NULL DEFAULT 0,
      next_retry_at TIMESTAMPTZ,
      last_called_at TIMESTAMPTZ,
      answered_at TIMESTAMPTZ,
      duration_seconds INTEGER DEFAULT 0,
      recording_url TEXT,
      notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(cycle_month, reg_no)
    );
    CREATE INDEX IF NOT EXISTS idx_due_reminder_calls_cycle_status
      ON due_reminder_calls (cycle_month, status);
    ALTER TABLE due_reminder_calls
      ADD COLUMN IF NOT EXISTS admission_due NUMERIC DEFAULT 0;
    ALTER TABLE due_reminder_calls
      ADD COLUMN IF NOT EXISTS due_type TEXT DEFAULT 'monthly';
    ALTER TABLE due_reminder_calls
      ADD COLUMN IF NOT EXISTS quick_retry_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE due_reminder_calls
      ADD COLUMN IF NOT EXISTS reminder_kind TEXT NOT NULL DEFAULT 'monthly';
  `);
  tablesEnsured = true;
}

function normalizeClassList(val) {
  if (!Array.isArray(val)) return [];
  return Array.from(new Set(val.map((c) => String(c || '').trim()).filter(Boolean)));
}

async function getSettings() {
  await ensureDueReminderTables();
  const { rows } = await pool.query(
    `SELECT id, is_enabled,
            COALESCE(active_classes, '[]'::jsonb) AS active_classes,
            COALESCE(force_run_now, FALSE) AS force_run_now,
            COALESCE(sdf_enabled, FALSE) AS sdf_enabled,
            COALESCE(sdf_force_run_now, FALSE) AS sdf_force_run_now,
            COALESCE(sdf_active_classes, '[]'::jsonb) AS sdf_active_classes,
            COALESCE(sdf_min_amount, 100) AS sdf_min_amount,
            updated_by, updated_at
     FROM due_reminder_settings WHERE id = 1`
  );
  const row = rows[0] || {
    id: 1,
    is_enabled: false,
    active_classes: [],
    force_run_now: false,
    sdf_enabled: false,
    sdf_force_run_now: false,
    sdf_active_classes: [],
    sdf_min_amount: 100,
    updated_by: null,
    updated_at: null
  };
  return {
    ...row,
    active_classes: normalizeClassList(row.active_classes),
    force_run_now: Boolean(row.force_run_now),
    sdf_enabled: Boolean(row.sdf_enabled),
    sdf_force_run_now: Boolean(row.sdf_force_run_now),
    sdf_active_classes: normalizeClassList(row.sdf_active_classes),
    sdf_min_amount: Math.max(1, Number(row.sdf_min_amount || 100))
  };
}

async function setSettings({ isEnabled, activeClasses, forceRunNow, sdfEnabled, sdfForceRunNow, sdfActiveClasses, sdfMinAmount, updatedBy }) {
  await ensureDueReminderTables();
  const current = await getSettings();
  const nextEnabled = typeof isEnabled === 'boolean' ? isEnabled : Boolean(current.is_enabled);
  const nextClasses = Array.isArray(activeClasses) ? normalizeClassList(activeClasses) : current.active_classes;
  const nextForceRun = typeof forceRunNow === 'boolean' ? forceRunNow : Boolean(current.force_run_now);
  const nextSdfEnabled = typeof sdfEnabled === 'boolean' ? sdfEnabled : Boolean(current.sdf_enabled);
  const nextSdfForceRun = typeof sdfForceRunNow === 'boolean' ? sdfForceRunNow : Boolean(current.sdf_force_run_now);
  const nextSdfClasses = Array.isArray(sdfActiveClasses) ? normalizeClassList(sdfActiveClasses) : current.sdf_active_classes;
  const nextSdfMin = Number.isFinite(Number(sdfMinAmount)) && Number(sdfMinAmount) >= 1 ? Number(sdfMinAmount) : current.sdf_min_amount;
  const { rows } = await pool.query(
    `UPDATE due_reminder_settings
     SET is_enabled = $1,
         active_classes = $2::jsonb,
         force_run_now = $3,
         sdf_enabled = $4,
         sdf_force_run_now = $5,
         sdf_active_classes = $6::jsonb,
         sdf_min_amount = $7,
         updated_by = $8,
         updated_at = NOW()
     WHERE id = 1
     RETURNING id, is_enabled,
               COALESCE(active_classes, '[]'::jsonb) AS active_classes,
               COALESCE(force_run_now, FALSE) AS force_run_now,
               COALESCE(sdf_enabled, FALSE) AS sdf_enabled,
               COALESCE(sdf_force_run_now, FALSE) AS sdf_force_run_now,
               COALESCE(sdf_active_classes, '[]'::jsonb) AS sdf_active_classes,
               COALESCE(sdf_min_amount, 100) AS sdf_min_amount,
               updated_by, updated_at`,
    [nextEnabled, JSON.stringify(nextClasses), nextForceRun, nextSdfEnabled, nextSdfForceRun, JSON.stringify(nextSdfClasses), nextSdfMin, updatedBy || null]
  );
  return {
    ...rows[0],
    active_classes: normalizeClassList(rows[0]?.active_classes),
    force_run_now: Boolean(rows[0]?.force_run_now),
    sdf_enabled: Boolean(rows[0]?.sdf_enabled),
    sdf_force_run_now: Boolean(rows[0]?.sdf_force_run_now),
    sdf_active_classes: normalizeClassList(rows[0]?.sdf_active_classes),
    sdf_min_amount: Math.max(1, Number(rows[0]?.sdf_min_amount || 100))
  };
}

async function syncEligibleDueStudents({ cycleMonth, toDateParam } = {}) {
  await ensureDueReminderTables();
  const ist = getIstParts();
  const targetCycle = cycleMonth || ist.cycleMonth;
  const targetDate = toDateParam || ist.toDateParam;

  const dueData = await getDueListData({
    toDate: targetDate,
    classId: 'all',
    sessionYear: 'last_2_sessions'
  });

  const rawRows = Array.isArray(dueData?.rows) ? dueData.rows : [];
  // Evaluate eligibility per new rules:
  // 1. monthly_due >= 2000 -> expand from earliest due month to current month (after 10th) -> eligible if >= 2 months
  // 2. monthly_due > 0 && monthly_due < 2000 -> NOT monthly (small/medical fee) -> do NOT expand months; speak "কিছু ফি বাকি আছে"
  // 3. admission_due > 0 -> eligible; speak "অ্যাডমিশন ফি বাকি আছে"
  const candidateRows = [];
  for (const r of rawRows) {
    const monthlyDue = Number(r.monthly_due || 0);
    const admissionDue = Number(r.admission_due || 0);
    const hasAdmission = admissionDue > 0;
    const isSmallFee = monthlyDue > 0 && monthlyDue < 2000;
    const expandedMonths = monthlyDue >= 2000 ? expandDueMonthsToCurrent(r.due_month, ist) : [];
    const hasTwoPlusMonthly = monthlyDue >= 2000 && expandedMonths.length >= 2;

    if (!hasTwoPlusMonthly && !hasAdmission && !isSmallFee) continue;

    let dueLabelParts = [];
    let dueTypes = [];
    if (hasTwoPlusMonthly) {
      dueLabelParts.push(expandedMonths.join(', '));
      dueTypes.push('monthly');
    }
    if (hasAdmission) {
      dueLabelParts.push(`Admission Due (₹${Math.round(admissionDue)})`);
      dueTypes.push('admission');
    }
    if (isSmallFee) {
      dueLabelParts.push(`Other Fee (₹${Math.round(monthlyDue)})`);
      dueTypes.push('small_fee');
    }

    candidateRows.push({
      row: r,
      monthlyDue,
      admissionDue,
      dueLabel: dueLabelParts.join(' + '),
      dueMonthCount: hasTwoPlusMonthly ? expandedMonths.length : 0,
      dueType: dueTypes.join('+')
    });
  }

  if (candidateRows.length === 0) {
    return { synced: 0, totalPortalRows: rawRows.length, twoPlusRows: 0, activeMatched: 0, cycleMonth: targetCycle };
  }

  const regNos = candidateRows.map((c) => String(c.row.registration_no || c.row.reg_no || '').trim()).filter(Boolean);
  const { rows: activeStudents } = await pool.query(
    `SELECT s.id, s.registration_no, s.student_name, s.class_name,
            COALESCE(NULLIF(TRIM(c.father_mobile), ''), s.father_mobile) AS father_mobile,
            COALESCE(NULLIF(TRIM(c.mother_mobile), ''), s.mother_mobile, s.alternate_mobile) AS mother_mobile,
            s.guardian_mobile
     FROM students s
     LEFT JOIN student_guardian_contacts c ON c.student_id = s.id
     WHERE s.is_active = TRUE
       AND TRIM(s.registration_no) = ANY($1::text[])`,
    [regNos]
  );

  const studentByReg = new Map();
  for (const s of activeStudents) {
    studentByReg.set(String(s.registration_no || '').trim(), s);
  }

  let synced = 0;
  for (const cand of candidateRows) {
    const r = cand.row;
    const regNo = String(r.registration_no || r.reg_no || '').trim();
    const stu = studentByReg.get(regNo);
    if (!stu) continue; // Only active students in our DB

    const motherMob = cleanMobile(stu.mother_mobile);
    let fatherMob = cleanMobile(stu.father_mobile);
    if (!fatherMob) {
      const guardMob = cleanMobile(stu.guardian_mobile);
      if (guardMob && guardMob !== motherMob) fatherMob = guardMob;
    }
    const initialStatus = fatherMob || motherMob ? 'pending' : 'no_mobile';

    await pool.query(
      `INSERT INTO due_reminder_calls (
         cycle_month, is_test, student_id, reg_no, student_name, class_name,
         due_months, due_month_count, monthly_due, admission_due, due_type,
         father_mobile, mother_mobile, status, notes
       ) VALUES ($1, FALSE, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       ON CONFLICT (cycle_month, reg_no) DO UPDATE SET
         student_id = EXCLUDED.student_id,
         student_name = EXCLUDED.student_name,
         class_name = EXCLUDED.class_name,
         due_months = EXCLUDED.due_months,
         due_month_count = EXCLUDED.due_month_count,
         monthly_due = EXCLUDED.monthly_due,
         admission_due = EXCLUDED.admission_due,
         due_type = EXCLUDED.due_type,
         father_mobile = EXCLUDED.father_mobile,
         mother_mobile = EXCLUDED.mother_mobile,
         status = CASE
           WHEN due_reminder_calls.status IN ('no_mobile') AND (EXCLUDED.father_mobile <> '' OR EXCLUDED.mother_mobile <> '') THEN 'pending'
           ELSE due_reminder_calls.status
         END,
         updated_at = NOW()`,
      [
        targetCycle,
        stu.id,
        regNo,
        stu.student_name || r.student_name || r.name || regNo,
        stu.class_name || r.class_name || '',
        cand.dueLabel,
        cand.dueMonthCount,
        cand.monthlyDue,
        cand.admissionDue,
        cand.dueType,
        fatherMob,
        motherMob,
        initialStatus,
        initialStatus === 'no_mobile' ? 'No valid Father/Mother mobile in DB' : null
      ]
    );
    synced += 1;
  }

  return {
    synced,
    totalPortalRows: rawRows.length,
    twoPlusRows: candidateRows.length,
    activeMatched: activeStudents.length,
    cycleMonth: targetCycle
  };
}

async function syncEligibleSdfStudents({ cycleMonth, minAmount } = {}) {
  await ensureDueReminderTables();
  const settings = await getSettings();
  const ist = getIstParts();
  const targetCycle = cycleMonth || getSdfCycleKey(ist);
  const minAmt = Number.isFinite(Number(minAmount)) && Number(minAmount) >= 1 ? Number(minAmount) : (settings.sdf_min_amount || 100);

  const { rows } = await pool.query(
    `WITH bal AS (
       SELECT s.id, s.registration_no, s.student_name, s.class_name,
              COALESCE(NULLIF(TRIM(c.father_mobile), ''), s.father_mobile) AS father_mobile,
              COALESCE(NULLIF(TRIM(c.mother_mobile), ''), s.mother_mobile, s.alternate_mobile) AS mother_mobile,
              s.guardian_mobile,
              COALESCE((SELECT SUM(CASE WHEN t.transaction_type='deposit' THEN t.amount ELSE 0 END) FROM student_deposit_transactions t WHERE t.student_id=s.id),0) AS dep,
              COALESCE((SELECT SUM(CASE WHEN t.transaction_type='expense' THEN t.amount ELSE 0 END) FROM student_deposit_transactions t WHERE t.student_id=s.id),0) AS exp,
              COALESCE((SELECT SUM(d.amount) FROM student_dues d WHERE d.student_id=s.id AND d.status='due' AND d.amount>0 AND (d.session_name IS NOT NULL OR d.due_title ~* 's\\.?d\\.?f|student development fund|bus fare|admission fee|registration fee') AND NOT (d.due_title ILIKE 'Bus fare for the third-semester examination.' AND EXISTS (SELECT 1 FROM student_dues d2 WHERE d2.student_id=d.student_id AND d2.due_title ILIKE 'Bus fare for the 3rd semester examination' AND d2.amount=d.amount AND d2.due_date IS NOT DISTINCT FROM d.due_date))),0) AS sdf_dues
       FROM students s
       LEFT JOIN student_guardian_contacts c ON c.student_id = s.id
       WHERE s.is_active = TRUE
     )
     SELECT id, registration_no, student_name, class_name, father_mobile, mother_mobile, guardian_mobile,
            ROUND(GREATEST(0, (sdf_dues + exp - dep))::numeric, 2) AS sdf_due
     FROM bal
     WHERE (sdf_dues + exp - dep) >= $1
     ORDER BY class_name, registration_no`,
    [minAmt]
  );

  let synced = 0;
  for (const stu of rows) {
    const regNo = String(stu.registration_no || '').trim();
    const sdfDue = Math.round(Number(stu.sdf_due || 0));
    const motherMob = cleanMobile(stu.mother_mobile);
    let fatherMob = cleanMobile(stu.father_mobile);
    if (!fatherMob) {
      const guardMob = cleanMobile(stu.guardian_mobile);
      if (guardMob && guardMob !== motherMob) fatherMob = guardMob;
    }
    const initialStatus = fatherMob || motherMob ? 'pending' : 'no_mobile';

    await pool.query(
      `INSERT INTO due_reminder_calls (
         cycle_month, reminder_kind, is_test, student_id, reg_no, student_name, class_name,
         due_months, due_month_count, monthly_due, admission_due, due_type,
         father_mobile, mother_mobile, status, notes
       ) VALUES ($1, 'sdf', FALSE, $2, $3, $4, $5, $6, 0, $7, 0, 'sdf', $8, $9, $10, $11)
       ON CONFLICT (cycle_month, reg_no) DO UPDATE SET
         student_id = EXCLUDED.student_id,
         student_name = EXCLUDED.student_name,
         class_name = EXCLUDED.class_name,
         due_months = EXCLUDED.due_months,
         monthly_due = EXCLUDED.monthly_due,
         due_type = 'sdf',
         reminder_kind = 'sdf',
         father_mobile = EXCLUDED.father_mobile,
         mother_mobile = EXCLUDED.mother_mobile,
         status = CASE
           WHEN due_reminder_calls.status IN ('no_mobile') AND (EXCLUDED.father_mobile <> '' OR EXCLUDED.mother_mobile <> '') THEN 'pending'
           ELSE due_reminder_calls.status
         END,
         updated_at = NOW()`,
      [
        targetCycle,
        stu.id,
        regNo,
        stu.student_name || regNo,
        stu.class_name || '',
        `SDF Due (₹${sdfDue})`,
        sdfDue,
        fatherMob,
        motherMob,
        initialStatus,
        initialStatus === 'no_mobile' ? 'No valid Father/Mother mobile in DB' : null
      ]
    );
    synced += 1;
  }

  // Remove stale pending/retry/no_mobile SDF rows for this cycle that are no longer >= minAmt
  const validRegs = rows.map((stu) => String(stu.registration_no || '').trim()).filter(Boolean);
  let removed = 0;
  if (validRegs.length) {
    const del = await pool.query(
      `DELETE FROM due_reminder_calls
       WHERE cycle_month = $1
         AND reminder_kind = 'sdf'
         AND is_test = FALSE
         AND status IN ('pending', 'retry_later', 'no_mobile')
         AND NOT (reg_no = ANY($2::text[]))`,
      [targetCycle, validRegs]
    );
    removed = del.rowCount || 0;
  } else {
    const del = await pool.query(
      `DELETE FROM due_reminder_calls
       WHERE cycle_month = $1
         AND reminder_kind = 'sdf'
         AND is_test = FALSE
         AND status IN ('pending', 'retry_later', 'no_mobile')`,
      [targetCycle]
    );
    removed = del.rowCount || 0;
  }

  return { synced, removed, minAmount: minAmt, cycleMonth: targetCycle };
}

async function queueSdfTestCall({ mobile, regNo, studentName, sdfDueAmount, updatedBy }) {
  await ensureDueReminderTables();
  const ist = getIstParts();
  let finalReg = String(regNo || 'TEST-SDF').trim();
  let finalName = String(studentName || 'Test Student').trim();
  let finalAmt = Math.round(Number(sdfDueAmount || 500));
  let fatherMob = cleanMobile(mobile);
  let motherMob = '';
  let studentId = null;
  let className = '';

  if (regNo && !mobile) {
    const { rows } = await pool.query(
      `SELECT s.id, s.registration_no, s.student_name, s.class_name,
              COALESCE(NULLIF(TRIM(c.father_mobile), ''), s.father_mobile) AS father_mobile,
              COALESCE(NULLIF(TRIM(c.mother_mobile), ''), s.mother_mobile, s.alternate_mobile) AS mother_mobile,
              s.guardian_mobile,
              COALESCE((SELECT SUM(CASE WHEN t.transaction_type='deposit' THEN t.amount ELSE 0 END) FROM student_deposit_transactions t WHERE t.student_id=s.id),0) AS dep,
              COALESCE((SELECT SUM(CASE WHEN t.transaction_type='expense' THEN t.amount ELSE 0 END) FROM student_deposit_transactions t WHERE t.student_id=s.id),0) AS exp,
              COALESCE((SELECT SUM(d.amount) FROM student_dues d WHERE d.student_id=s.id AND d.status='due' AND d.amount>0 AND (d.session_name IS NOT NULL OR d.due_title ~* 's\\.?d\\.?f|student development fund|bus fare|admission fee|registration fee') AND NOT (d.due_title ILIKE 'Bus fare for the third-semester examination.' AND EXISTS (SELECT 1 FROM student_dues d2 WHERE d2.student_id=d.student_id AND d2.due_title ILIKE 'Bus fare for the 3rd semester examination' AND d2.amount=d.amount AND d2.due_date IS NOT DISTINCT FROM d.due_date))),0) AS sdf_dues
       FROM students s
       LEFT JOIN student_guardian_contacts c ON c.student_id = s.id
       WHERE TRIM(s.registration_no) = $1 LIMIT 1`,
      [finalReg]
    );
    if (rows[0]) {
      studentId = rows[0].id;
      finalName = rows[0].student_name || finalName;
      className = rows[0].class_name || '';
      fatherMob = cleanMobile(rows[0].father_mobile) || cleanMobile(rows[0].guardian_mobile);
      motherMob = cleanMobile(rows[0].mother_mobile);
      const calcDue = Math.round(Math.max(0, Number(rows[0].sdf_dues || 0) + Number(rows[0].exp || 0) - Number(rows[0].dep || 0)));
      if (calcDue > 0) finalAmt = calcDue;
    }
  }

  if (!fatherMob && !motherMob) {
    const err = new Error('Valid 10-digit mobile number or student Reg No is required for SDF test call');
    err.status = 400;
    throw err;
  }

  const testCycle = `TEST-SDF-${ist.dateKey}-${Date.now()}`;
  const { rows } = await pool.query(
    `INSERT INTO due_reminder_calls (
       cycle_month, reminder_kind, is_test, student_id, reg_no, student_name, class_name,
       due_months, due_month_count, monthly_due, admission_due, due_type,
       father_mobile, mother_mobile, status, notes
     ) VALUES ($1, 'sdf', TRUE, $2, $3, $4, $5, $6, 0, $7, 0, 'sdf', $8, $9, 'test_pending', $10)
     RETURNING *`,
    [
      testCycle,
      studentId,
      finalReg,
      finalName,
      className,
      `SDF Due (₹${finalAmt})`,
      finalAmt,
      fatherMob,
      motherMob,
      `SDF Test call queued by ${updatedBy || 'admin'}`
    ]
  );

  if (isSipBridgeActive() && !isCallInProgress) {
    setImmediate(() => runDueReminderTick().catch(() => {}));
  }

  return rows[0];
}

async function queueTestCall({ mobile, regNo, studentName, dueMonths, updatedBy }) {
  await ensureDueReminderTables();
  const ist = getIstParts();
  let finalReg = String(regNo || 'TEST-001').trim();
  let finalName = String(studentName || 'Test Student').trim();
  let finalDueMonths = String(dueMonths || 'October, November').trim();
  let fatherMob = cleanMobile(mobile);
  let motherMob = '';
  let studentId = null;
  let className = '';

  if (regNo && !mobile) {
    const { rows } = await pool.query(
      `SELECT s.id, s.registration_no, s.student_name, s.class_name,
              COALESCE(NULLIF(TRIM(c.father_mobile), ''), s.father_mobile) AS father_mobile,
              COALESCE(NULLIF(TRIM(c.mother_mobile), ''), s.mother_mobile, s.alternate_mobile) AS mother_mobile,
              s.guardian_mobile
       FROM students s
       LEFT JOIN student_guardian_contacts c ON c.student_id = s.id
       WHERE TRIM(s.registration_no) = $1 LIMIT 1`,
      [finalReg]
    );
    if (rows[0]) {
      studentId = rows[0].id;
      finalName = rows[0].student_name || finalName;
      className = rows[0].class_name || '';
      fatherMob = cleanMobile(rows[0].father_mobile) || cleanMobile(rows[0].guardian_mobile);
      motherMob = cleanMobile(rows[0].mother_mobile);
    }
  }

  if (!fatherMob && !motherMob) {
    const err = new Error('Valid 10-digit mobile number or student Reg No is required for test call');
    err.status = 400;
    throw err;
  }

  const testCycle = `TEST-${ist.dateKey}-${Date.now()}`;
  const months = parseDueMonths(finalDueMonths);
  const { rows } = await pool.query(
    `INSERT INTO due_reminder_calls (
       cycle_month, is_test, student_id, reg_no, student_name, class_name,
       due_months, due_month_count, monthly_due, father_mobile, mother_mobile, status, notes
     ) VALUES ($1, TRUE, $2, $3, $4, $5, $6, $7, 0, $8, $9, 'test_pending', $10)
     RETURNING *`,
    [
      testCycle,
      studentId,
      finalReg,
      finalName,
      className,
      months.join(', ') || 'October, November',
      Math.max(2, months.length || 2),
      fatherMob,
      motherMob,
      `Test call queued by ${updatedBy || 'admin'}`
    ]
  );

  // If SIP bridge is active in this process, trigger worker tick right away
  if (isSipBridgeActive() && !isCallInProgress) {
    setImmediate(() => runDueReminderTick().catch(() => {}));
  }

  return rows[0];
}

async function executeSingleCall(row) {
  if (isCallInProgress || !isSipBridgeActive()) return;
  isCallInProgress = true;
  try {
    const ist = getIstParts();
    await pool.query(
      `UPDATE due_reminder_calls SET status = 'calling', last_called_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [row.id]
    );

    const text = row.reminder_kind === 'sdf' || row.due_type === 'sdf'
      ? buildSdfReminderText({
          regNo: row.reg_no,
          studentName: row.student_name,
          sdfDueAmount: row.monthly_due
        })
      : buildDueReminderText({
          regNo: row.reg_no,
          studentName: row.student_name,
          dueMonthsText: row.due_months,
          year: ist.year,
          monthlyDue: row.monthly_due,
          admissionDue: row.admission_due
        });
    const alawBuffer = await synthesizeTextToAlaw(text);
    const hangupPrompts = await synthesizeHangupPromptsToAlaw();

    const fatherMob = cleanMobile(row.father_mobile);
    const motherMob = cleanMobile(row.mother_mobile);
    let answeredResult = null;
    let lastTarget = null;
    let lastMobile = null;
    let lastReason = '';

    // 1. Try Father first
    if (fatherMob) {
      lastTarget = 'Father';
      lastMobile = fatherMob;
      await pool.query(
        `UPDATE due_reminder_calls SET last_target = 'Father', last_dialed_mobile = $1, updated_at = NOW() WHERE id = $2`,
        [fatherMob, row.id]
      );
      const res = await placeDueReminderCall({
        mobile: fatherMob,
        regNo: row.reg_no,
        studentName: row.student_name,
        relation: 'Father',
        alawBuffer,
        hangupPrompts
      });
      lastReason = res.reason || res.status;
      if (res.answered) {
        answeredResult = { ...res, target: 'Father', mobile: fatherMob };
      }
    }

    // 2. Fallback to Mother immediately if Father did not answer
    if (!answeredResult && motherMob && motherMob !== fatherMob) {
      lastTarget = 'Mother';
      lastMobile = motherMob;
      await pool.query(
        `UPDATE due_reminder_calls SET last_target = 'Mother', last_dialed_mobile = $1, updated_at = NOW() WHERE id = $2`,
        [motherMob, row.id]
      );
      const res = await placeDueReminderCall({
        mobile: motherMob,
        regNo: row.reg_no,
        studentName: row.student_name,
        relation: 'Mother',
        alawBuffer,
        hangupPrompts
      });
      lastReason = res.reason || res.status;
      if (res.answered) {
        answeredResult = { ...res, target: 'Mother', mobile: motherMob };
      }
    }

    const currentAttempts = Number(row.attempt_count) || 0;
    const currentQuick = Number(row.quick_retry_count) || 0;

    if (answeredResult) {
      await pool.query(
        `UPDATE due_reminder_calls
         SET status = 'answered',
             last_target = $1,
             last_dialed_mobile = $2,
             attempt_count = $3,
             quick_retry_count = 0,
             answered_at = NOW(),
             duration_seconds = $4,
             recording_url = COALESCE($5, recording_url),
             next_retry_at = NULL,
             notes = $6,
             updated_at = NOW()
         WHERE id = $7`,
        [
          answeredResult.target,
          answeredResult.mobile,
          currentAttempts + 1,
          answeredResult.durationSec || 0,
          answeredResult.recordingUrl || null,
          `Confirmed by ${answeredResult.target} (${answeredResult.reason || 'hangup'}, ${answeredResult.durationSec || 0}s)`,
          row.id
        ]
      );
    } else if (row.is_test) {
      await pool.query(
        `UPDATE due_reminder_calls
         SET status = 'no_answer',
             last_target = $1,
             last_dialed_mobile = $2,
             attempt_count = $3,
             quick_retry_count = 0,
             notes = $4,
             updated_at = NOW()
         WHERE id = $5`,
        [lastTarget, lastMobile, currentAttempts + 1, `Test call not confirmed (${lastReason || 'no_hangup'})`, row.id]
      );
    } else if (currentQuick < 2) {
      // Quick retry #1 and #2 before waiting 2 hours
      const nextQuick = currentQuick + 1;
      await pool.query(
        `UPDATE due_reminder_calls
         SET status = 'retry_wait',
             last_target = $1,
             last_dialed_mobile = $2,
             quick_retry_count = $3,
             next_retry_at = NOW() + INTERVAL '2 minutes',
             notes = $4,
             updated_at = NOW()
         WHERE id = $5`,
        [lastTarget, lastMobile, nextQuick, `Not confirmed (${lastReason || 'no_hangup'}). Quick retry ${nextQuick}/2 in 2 min.`, row.id]
      );
    } else if (currentAttempts + 1 >= 3) {
      await pool.query(
        `UPDATE due_reminder_calls
         SET status = 'no_answer',
             last_target = $1,
             last_dialed_mobile = $2,
             attempt_count = $3,
             quick_retry_count = 0,
             next_retry_at = NULL,
             notes = $4,
             updated_at = NOW()
         WHERE id = $5`,
        [lastTarget, lastMobile, currentAttempts + 1, `Max 3 cycles reached (${lastReason || 'no_hangup'})`, row.id]
      );
    } else {
      await pool.query(
        `UPDATE due_reminder_calls
         SET status = 'retry_wait',
             last_target = $1,
             last_dialed_mobile = $2,
             attempt_count = $3,
             quick_retry_count = 0,
             next_retry_at = NOW() + INTERVAL '2 hours',
             notes = $4,
             updated_at = NOW()
         WHERE id = $5`,
        [lastTarget, lastMobile, currentAttempts + 1, `2 quick retries not confirmed (${lastReason || 'no_hangup'}). Retry in 2 hours.`, row.id]
      );
    }
  } catch (err) {
    console.error('[DueReminder] executeSingleCall error:', err.message);
    await pool.query(
      `UPDATE due_reminder_calls
       SET status = CASE WHEN is_test THEN 'failed' ELSE 'retry_wait' END,
           next_retry_at = CASE WHEN is_test THEN NULL ELSE NOW() + INTERVAL '2 hours' END,
           notes = $1,
           updated_at = NOW()
       WHERE id = $2`,
      [`Error: ${err.message}`, row.id]
    ).catch(() => {});
  } finally {
    isCallInProgress = false;
  }
}

async function runDueReminderTick() {
  const ACTIVE_POLL_MS = 10 * 1000;
  const IDLE_POLL_MS = 10 * 60 * 1000;
  const NIGHT_POLL_MS = 15 * 60 * 1000;
  if (process.env.RENDER === 'true' || process.env.DISABLE_DUE_REMINDER_WORKER === 'true') return IDLE_POLL_MS;
  if (isCallInProgress || !isSipBridgeActive()) return ACTIVE_POLL_MS;

  // Outside 8:00 AM – 8:00 PM IST, skip DB query completely so Neon stays asleep
  const istNow = getIstParts();
  if (istNow.hour < 8 || istNow.hour >= 20) return NIGHT_POLL_MS;

  try {
    await ensureDueReminderTables();

    // 1. Always process any queued test call first (works anytime during 8AM-8PM)
    const { rows: testRows } = await pool.query(
      `SELECT * FROM due_reminder_calls WHERE status = 'test_pending' ORDER BY id ASC LIMIT 1`
    );
    if (testRows[0]) {
      await executeSingleCall(testRows[0]);
      return ACTIVE_POLL_MS;
    }

    // 2. Check global ON/OFF toggles + schedule windows OR manual Run Now overrides
    const settings = await getSettings();
    const win = isWithinDueReminderWindow();
    const sdfWin = isWithinSdfReminderWindow();
    const monthlyManual = Boolean(settings.force_run_now);
    const monthlyActive = monthlyManual || (Boolean(settings.is_enabled) && win.allowed);
    const sdfManual = Boolean(settings.sdf_force_run_now);
    const sdfActive = sdfManual || (Boolean(settings.sdf_enabled) && sdfWin.allowed);

    // 2A. Process Monthly Due Reminder queue if active
    if (monthlyActive) {
      if (!monthlyManual && lastAutoSyncKey !== win.ist.dateKey) {
        lastAutoSyncKey = win.ist.dateKey;
        try {
          await syncEligibleDueStudents({ cycleMonth: win.ist.cycleMonth, toDateParam: win.ist.toDateParam });
        } catch (syncErr) {
          console.warn('[DueReminder] Auto-sync warning:', syncErr.message);
        }
      }

      const activeClasses = normalizeClassList(settings.active_classes);
      const { rows: nextRows } = await pool.query(
        `SELECT * FROM due_reminder_calls
         WHERE cycle_month = $1
           AND reminder_kind = 'monthly'
           AND is_test = FALSE
           AND (
             $2::int = 0
             OR TRIM(COALESCE(class_name, '')) = ANY($3::text[])
           )
           AND (
             status = 'pending'
             OR (status = 'retry_wait' AND (next_retry_at IS NULL OR next_retry_at <= NOW()))
           )
         ORDER BY
           CASE WHEN status = 'pending' THEN 0 ELSE 1 END,
           id ASC
         LIMIT 1`,
        [win.ist.cycleMonth, activeClasses.length, activeClasses]
      );

      if (nextRows[0]) {
        await executeSingleCall(nextRows[0]);
        return ACTIVE_POLL_MS;
      } else if (monthlyManual) {
        await setSettings({ forceRunNow: false, updatedBy: 'auto_complete' });
        console.log('[DueReminder] Monthly Manual Run Now completed; auto-stopped.');
      }
    }

    // 2B. Process SDF Due Reminder queue (Every Thursday 8AM-8PM IST, min ₹100) if active
    if (sdfActive) {
      if (!sdfManual && lastSdfAutoSyncKey !== sdfWin.ist.dateKey) {
        lastSdfAutoSyncKey = sdfWin.ist.dateKey;
        try {
          await syncEligibleSdfStudents({ cycleMonth: sdfWin.sdfCycleKey, minAmount: settings.sdf_min_amount });
        } catch (syncErr) {
          console.warn('[DueReminder] SDF auto-sync warning:', syncErr.message);
        }
      }

      const sdfClasses = normalizeClassList(settings.sdf_active_classes);
      const { rows: nextSdfRows } = await pool.query(
        `SELECT * FROM due_reminder_calls
         WHERE cycle_month = $1
           AND reminder_kind = 'sdf'
           AND is_test = FALSE
           AND (
             $2::int = 0
             OR TRIM(COALESCE(class_name, '')) = ANY($3::text[])
           )
           AND (
             status = 'pending'
             OR (status = 'retry_wait' AND (next_retry_at IS NULL OR next_retry_at <= NOW()))
           )
         ORDER BY
           CASE WHEN status = 'pending' THEN 0 ELSE 1 END,
           id ASC
         LIMIT 1`,
        [sdfWin.sdfCycleKey, sdfClasses.length, sdfClasses]
      );

      if (nextSdfRows[0]) {
        await executeSingleCall(nextSdfRows[0]);
        return ACTIVE_POLL_MS;
      } else if (sdfManual) {
        await setSettings({ sdfForceRunNow: false, updatedBy: 'auto_complete_sdf' });
        console.log('[DueReminder] SDF Manual Run Now completed; auto-stopped.');
      }
    }

    return (monthlyActive || sdfActive) ? ACTIVE_POLL_MS : IDLE_POLL_MS;
  } catch (err) {
    console.error('[DueReminder] Worker tick error:', err.message);
    return IDLE_POLL_MS;
  }
}

function startDueReminderWorker() {
  if (process.env.RENDER === 'true' || process.env.DISABLE_DUE_REMINDER_WORKER === 'true') {
    console.log('[DueReminder] Worker disabled on this host (cloud/API-only mode).');
    return;
  }
  if (workerTimer) return;
  console.log('[DueReminder] Smart worker initialized (10s when active, 10m when idle, paused 8PM-8AM IST to save Neon compute).');
  const scheduleNext = (delayMs) => {
    workerTimer = setTimeout(async () => {
      let nextDelay = 10 * 60 * 1000;
      try {
        nextDelay = (await runDueReminderTick()) || nextDelay;
      } catch (_) {}
      scheduleNext(nextDelay);
    }, delayMs);
  };
  scheduleNext(10000);
}

async function getReminderStatusPayload() {
  await ensureDueReminderTables();
  // Auto-recover any stale 'calling' rows stuck > 5 minutes (e.g. server restart mid-call)
  await pool.query(
    `UPDATE due_reminder_calls
     SET status = CASE WHEN is_test THEN 'no_answer' ELSE 'pending' END,
         notes = CASE WHEN is_test THEN 'Cleared stuck test call (restart)' ELSE 'Auto-recovered after restart' END,
         updated_at = NOW()
     WHERE status = 'calling'
       AND COALESCE(last_called_at, updated_at) < NOW() - INTERVAL '5 minutes'`
  ).catch(() => {});
  const settings = await getSettings();
  const win = isWithinDueReminderWindow();
  const sdfWin = isWithinSdfReminderWindow();

  const { rows: countRows } = await pool.query(
    `SELECT status, COUNT(*)::int AS cnt
     FROM due_reminder_calls
     WHERE cycle_month = $1 AND reminder_kind = 'monthly' AND is_test = FALSE
     GROUP BY status`,
    [win.ist.cycleMonth]
  );
  const summary = { pending: 0, calling: 0, answered: 0, retry_wait: 0, no_answer: 0, failed: 0, no_mobile: 0, total: 0 };
  for (const r of countRows) {
    summary[r.status] = r.cnt;
    summary.total += r.cnt;
  }

  const { rows: classRows } = await pool.query(
    `SELECT COALESCE(NULLIF(TRIM(class_name), ''), 'Unknown') AS class_name,
            status,
            COUNT(*)::int AS cnt
     FROM due_reminder_calls
     WHERE cycle_month = $1 AND reminder_kind = 'monthly' AND is_test = FALSE
     GROUP BY COALESCE(NULLIF(TRIM(class_name), ''), 'Unknown'), status
     ORDER BY class_name ASC`,
    [win.ist.cycleMonth]
  );
  const activeClassSet = new Set(settings.active_classes || []);
  const classMap = new Map();
  for (const r of classRows) {
    if (!classMap.has(r.class_name)) {
      classMap.set(r.class_name, {
        class_name: r.class_name,
        total: 0,
        pending: 0,
        calling: 0,
        answered: 0,
        retry_wait: 0,
        no_answer: 0,
        failed: 0,
        no_mobile: 0,
        remaining: 0,
        is_active: activeClassSet.size === 0 || activeClassSet.has(r.class_name)
      });
    }
    const entry = classMap.get(r.class_name);
    entry[r.status] = (entry[r.status] || 0) + r.cnt;
    entry.total += r.cnt;
    if (r.status === 'pending' || r.status === 'retry_wait' || r.status === 'calling') {
      entry.remaining += r.cnt;
    }
  }
  const classSummary = Array.from(classMap.values());

  // SDF Due Reminder summary & class breakdown
  const { rows: sdfCountRows } = await pool.query(
    `SELECT status, COUNT(*)::int AS cnt
     FROM due_reminder_calls
     WHERE cycle_month = $1 AND reminder_kind = 'sdf' AND is_test = FALSE
     GROUP BY status`,
    [sdfWin.sdfCycleKey]
  );
  const sdfSummary = { pending: 0, calling: 0, answered: 0, retry_wait: 0, no_answer: 0, failed: 0, no_mobile: 0, total: 0 };
  for (const r of sdfCountRows) {
    sdfSummary[r.status] = r.cnt;
    sdfSummary.total += r.cnt;
  }

  const { rows: sdfClassRows } = await pool.query(
    `SELECT COALESCE(NULLIF(TRIM(class_name), ''), 'Unknown') AS class_name,
            status,
            COUNT(*)::int AS cnt
     FROM due_reminder_calls
     WHERE cycle_month = $1 AND reminder_kind = 'sdf' AND is_test = FALSE
     GROUP BY COALESCE(NULLIF(TRIM(class_name), ''), 'Unknown'), status
     ORDER BY class_name ASC`,
    [sdfWin.sdfCycleKey]
  );
  const sdfActiveSet = new Set(settings.sdf_active_classes || []);
  const sdfClassMap = new Map();
  for (const r of sdfClassRows) {
    if (!sdfClassMap.has(r.class_name)) {
      sdfClassMap.set(r.class_name, {
        class_name: r.class_name,
        total: 0,
        pending: 0,
        calling: 0,
        answered: 0,
        retry_wait: 0,
        no_answer: 0,
        failed: 0,
        no_mobile: 0,
        remaining: 0,
        is_active: sdfActiveSet.size === 0 || sdfActiveSet.has(r.class_name)
      });
    }
    const entry = sdfClassMap.get(r.class_name);
    entry[r.status] = (entry[r.status] || 0) + r.cnt;
    entry.total += r.cnt;
    if (r.status === 'pending' || r.status === 'retry_wait' || r.status === 'calling') {
      entry.remaining += r.cnt;
    }
  }
  const sdfClassSummary = Array.from(sdfClassMap.values());

  const { rows: activeCalls } = await pool.query(
    `SELECT * FROM due_reminder_calls WHERE status IN ('calling', 'test_pending') ORDER BY updated_at DESC LIMIT 5`
  );

  const { rows: logs } = await pool.query(
    `SELECT * FROM due_reminder_calls
     WHERE (cycle_month = $1 AND reminder_kind = 'monthly')
        OR (is_test = TRUE AND reminder_kind = 'monthly')
     ORDER BY updated_at DESC, id DESC
     LIMIT 200`,
    [win.ist.cycleMonth]
  );

  const { rows: sdfLogs } = await pool.query(
    `SELECT * FROM due_reminder_calls
     WHERE (cycle_month = $1 AND reminder_kind = 'sdf')
        OR (is_test = TRUE AND reminder_kind = 'sdf')
     ORDER BY updated_at DESC, id DESC
     LIMIT 250`,
    [sdfWin.sdfCycleKey]
  );

  return {
    settings,
    window: win,
    sdfWindow: sdfWin,
    sipBridgeActive: isSipBridgeActive(),
    isCallInProgress,
    summary,
    classSummary,
    sdfSummary,
    sdfClassSummary,
    activeCall: activeCalls[0] || null,
    logs,
    sdfLogs
  };
}

async function resetCallForRetry(id) {
  await ensureDueReminderTables();
  const { rows } = await pool.query(
    `UPDATE due_reminder_calls
     SET status = 'pending',
         attempt_count = 0,
         quick_retry_count = 0,
         next_retry_at = NULL,
         notes = 'Manually re-queued for retry'
     WHERE id = $1
     RETURNING *`,
    [Number(id)]
  );
  if (!rows[0]) {
    const err = new Error('Call log not found');
    err.status = 404;
    throw err;
  }
  return rows[0];
}

module.exports = {
  ensureDueReminderTables,
  getSettings,
  setSettings,
  syncEligibleDueStudents,
  syncEligibleSdfStudents,
  queueTestCall,
  queueSdfTestCall,
  resetCallForRetry,
  getReminderStatusPayload,
  startDueReminderWorker,
  isWithinDueReminderWindow,
  isWithinSdfReminderWindow
};
