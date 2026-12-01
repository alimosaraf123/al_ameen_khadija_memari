const express = require('express');
const router = express.Router();
const multer = require('multer');
const upload = multer({ limits: { fileSize: 15 * 1024 * 1024 } });
const pool = require('../db');
const axios = require('axios');
const https = require('https');
const crypto = require('crypto');
const cheerio = require('cheerio');
const XLSX = require('xlsx');
const ExcelJS = require('exceljs');

let tablesReadyPromise = null;

/**
 * Build axios request options, enabling legacy TLS for older WB govt portals.
 */
function buildAxiosOptions(url, extra = {}) {
  const isLegacyWb = /result\.wb\.gov\.in|wbresults\.nic\.in/i.test(String(url || ''));
  return {
    timeout: 15000,
    httpsAgent: isLegacyWb
      ? new https.Agent({ secureOptions: crypto.constants.SSL_OP_LEGACY_SERVER_CONNECT })
      : undefined,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      ...(extra.headers || {}),
    },
    ...extra,
  };
}

/**
 * Ensure board result persistence tables exist in PostgreSQL.
 */
async function ensureBoardResultTables() {
  if (!tablesReadyPromise) {
    tablesReadyPromise = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS board_result_batches (
          id SERIAL PRIMARY KEY,
          exam_title TEXT NOT NULL,
          portal_url TEXT DEFAULT '',
          http_method TEXT DEFAULT 'POST',
          total_students INTEGER NOT NULL DEFAULT 0,
          fetched_count INTEGER NOT NULL DEFAULT 0,
          created_by TEXT DEFAULT '',
          portal_config JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE board_result_batches
          ADD COLUMN IF NOT EXISTS portal_config JSONB NOT NULL DEFAULT '{}'::jsonb;
        CREATE TABLE IF NOT EXISTS board_result_entries (
          id SERIAL PRIMARY KEY,
          batch_id INTEGER NOT NULL REFERENCES board_result_batches(id) ON DELETE CASCADE,
          row_index INTEGER NOT NULL DEFAULT 0,
          aam_reg TEXT DEFAULT '',
          student_name TEXT DEFAULT '',
          roll_no TEXT DEFAULT '',
          reg_no TEXT DEFAULT '',
          success BOOLEAN NOT NULL DEFAULT FALSE,
          error_message TEXT DEFAULT '',
          result_status TEXT DEFAULT '',
          grand_total TEXT DEFAULT '',
          subjects_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          raw_html TEXT DEFAULT '',
          student_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_board_result_entries_batch_id
          ON board_result_entries(batch_id, row_index);
      `);
    })().catch((err) => {
      tablesReadyPromise = null;
      throw err;
    });
  }
  return tablesReadyPromise;
}

/**
 * Format an Excel cell value or date string into a requested DOB format.
 */
function formatDobValue(rawVal, targetFormat = 'dd/mm/yyyy') {
  if (rawVal === undefined || rawVal === null || rawVal === '') return '';
  let d = null;
  let m = null;
  let y = null;

  if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal > 1000 && rawVal < 100000) {
    const parsed = XLSX.SSF.parse_date_code(rawVal);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      d = parsed.d;
      m = parsed.m;
      y = parsed.y;
    }
  } else {
    const str = String(rawVal).trim();
    if (!str) return '';
    // YYYY-MM-DD or YYYY/MM/DD
    let match = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (match) {
      y = Number(match[1]);
      m = Number(match[2]);
      d = Number(match[3]);
    } else {
      // DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY
      match = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
      if (match) {
        d = Number(match[1]);
        m = Number(match[2]);
        y = Number(match[3]);
        if (y < 100) y += y > 50 ? 1900 : 2000;
      } else if (/^\d{8}$/.test(str)) {
        // DDMMYYYY
        d = Number(str.slice(0, 2));
        m = Number(str.slice(2, 4));
        y = Number(str.slice(4, 8));
      } else {
        return str;
      }
    }
  }

  if (!d || !m || !y) return String(rawVal).trim();
  const dd = String(d).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  const yyyy = String(y).padStart(4, '0');
  const yy = yyyy.slice(-2);

  switch (targetFormat) {
    case 'dd-mm-yyyy':
      return `${dd}-${mm}-${yyyy}`;
    case 'yyyy-mm-dd':
      return `${yyyy}-${mm}-${dd}`;
    case 'dd/mm/yy':
      return `${dd}/${mm}/${yy}`;
    case 'dd-mm-yy':
      return `${dd}-${mm}-${yy}`;
    case 'ddmmyyyy':
      return `${dd}${mm}${yyyy}`;
    case 'ddmmyy':
      return `${dd}${mm}${yy}`;
    case 'mm/dd/yyyy':
      return `${mm}/${dd}/${yyyy}`;
    case 'dd/mm/yyyy':
    default:
      return `${dd}/${mm}/${yyyy}`;
  }
}

/**
 * Pick first matching value from an object using case-insensitive regex patterns.
 */
function pickByHeader(row, patterns) {
  const entries = Object.entries(row || {});
  for (const pat of patterns) {
    for (const [k, v] of entries) {
      if (pat.test(k) && String(v ?? '').trim() !== '') {
        return String(v).trim();
      }
    }
  }
  return '';
}

/**
 * Normalize one Excel row into a student record while preserving all original columns.
 */
function buildStudentRecord(row, columns, idx) {
  let roll = pickByHeader(row, [/^roll\s*no\.?$/i, /^rollno$/i, /^roll_no$/i, /^full\s*roll$/i, /^roll$/i]);
  let rollPrefix = pickByHeader(row, [/^roll\s*pre(fix)?$/i, /^prefix$/i, /^rollpre$/i]);
  let rollNumber = pickByHeader(row, [/^no\.?$/i, /^roll\s*number$/i, /^roll_no_2$/i, /^number$/i]);

  if (!rollPrefix && /^\d{6}$/.test(roll) && /^\d{4}$/.test(rollNumber)) {
    rollPrefix = roll;
  }
  if (rollPrefix && rollNumber) {
    roll = `${rollPrefix}${rollNumber}`;
  }
  if (!rollPrefix && /^\d{10}$/.test(roll)) {
    rollPrefix = roll.slice(0, 6);
    rollNumber = roll.slice(6);
  }

  const reg = pickByHeader(row, [
    /^board\s*reg\.?\s*no\.?$/i,
    /^registration\s*no\.?$/i,
    /^regn\.?\s*no\.?$/i,
    /^reg\.?\s*no\.?$/i,
    /^regno$/i,
    /^registration$/i,
  ]);
  const dobRaw = pickByHeader(row, [/^dob$/i, /date\s*of\s*birth/i, /^birth\s*date$/i, /^bdate$/i]);
  const dob = formatDobValue(dobRaw, 'dd/mm/yyyy');
  const name = pickByHeader(row, [/student\s*name/i, /name\s*of\s*student/i, /candidate\s*name/i, /^name$/i]);
  const aamReg = pickByHeader(row, [/aam\s*reg/i, /mission\s*reg/i, /^sl\.?\s*no\.?$/i]) || String(idx + 1);

  // Format any Excel date serial in originalRow for clean display/export
  const cleanOriginal = {};
  columns.forEach((col) => {
    const raw = row[col];
    if (/dob|date\s*of\s*birth|birth/i.test(col) && typeof raw === 'number') {
      cleanOriginal[col] = formatDobValue(raw, 'dd/mm/yyyy');
    } else {
      cleanOriginal[col] = raw ?? '';
    }
  });

  return {
    roll,
    rollPrefix,
    rollNumber,
    reg,
    dob,
    name,
    aamReg,
    originalRow: cleanOriginal,
  };
}

/**
 * Parse an uploaded Excel/CSV buffer, detecting header rows automatically and keeping all columns.
 */
function parseExcelWorkbook(fileBuffer) {
  const workbook = XLSX.read(fileBuffer, { type: 'buffer' });
  const firstSheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });

  // Find header row: prefer the row containing Roll/Reg/Name/DOB with multiple columns
  let headerIndex = -1;
  for (let i = 0; i < Math.min(matrix.length, 25); i += 1) {
    const cells = matrix[i].map((c) => String(c || '').replace(/\s+/g, ' ').trim());
    const nonEmpty = cells.filter(Boolean);
    if (nonEmpty.length < 2) continue;
    const joined = nonEmpty.join(' ').toLowerCase();
    if (/\b(roll|reg|registration|dob|birth|name)\b/.test(joined)) {
      headerIndex = i;
      // Keep scanning in case a second sub-header row (like Roll / No under Exam Details) immediately follows
      if (i + 1 < matrix.length) {
        const nextCells = matrix[i + 1].map((c) => String(c || '').replace(/\s+/g, ' ').trim());
        const nextJoined = nextCells.filter(Boolean).join(' ').toLowerCase();
        if (/\b(roll|no|reg|board)\b/.test(nextJoined) && nextCells.filter(Boolean).length >= 3) {
          headerIndex = i + 1;
        }
      }
      break;
    }
  }

  let columns = [];
  let dataRows = [];

  if (headerIndex >= 0) {
    const headerRow = matrix[headerIndex];
    const parentRow = headerIndex > 0 ? matrix[headerIndex - 1] : [];
    const seen = new Map();
    columns = headerRow.map((cell, idx) => {
      let key = String(cell || '').replace(/\s+/g, ' ').trim();
      if (!key && parentRow[idx]) {
        key = String(parentRow[idx] || '').replace(/\s+/g, ' ').trim();
      }
      if (!key) key = `Column_${idx + 1}`;
      if (seen.has(key)) {
        const count = seen.get(key) + 1;
        seen.set(key, count);
        key = `${key}_${count}`;
      } else {
        seen.set(key, 1);
      }
      return key;
    });

    // Trim trailing empty placeholder columns
    while (columns.length > 0 && /^Column_\d+$/.test(columns[columns.length - 1])) {
      const colIdx = columns.length - 1;
      const hasAnyValue = matrix.slice(headerIndex + 1).some((r) => String(r[colIdx] ?? '').trim() !== '');
      if (!hasAnyValue) columns.pop();
      else break;
    }

    dataRows = matrix
      .slice(headerIndex + 1)
      .filter((row) => row.some((c) => String(c ?? '').trim() !== ''))
      .map((row) => {
        const obj = {};
        columns.forEach((col, idx) => {
          obj[col] = row[idx] ?? '';
        });
        return obj;
      });
  } else {
    dataRows = XLSX.utils.sheet_to_json(worksheet, { defval: '' });
    if (dataRows.length > 0) {
      columns = Object.keys(dataRows[0]);
    }
  }

  const students = dataRows.map((row, idx) => buildStudentRecord(row, columns, idx));
  return { columns, students };
}

/**
 * Helper to parse Excel buffer or JSON payload of students.
 */
function parseStudentInput(fileBuffer, bodyList) {
  if (fileBuffer) {
    return parseExcelWorkbook(fileBuffer);
  }
  if (Array.isArray(bodyList)) {
    const columns = [];
    const seen = new Set();
    bodyList.forEach((s) => {
      Object.keys(s.originalRow || {}).forEach((k) => {
        if (!seen.has(k)) {
          seen.add(k);
          columns.push(k);
        }
      });
    });
    const students = bodyList
      .map((s, idx) => ({
        roll: String(s.roll || '').trim(),
        rollPrefix: String(s.rollPrefix || '').trim(),
        rollNumber: String(s.rollNumber || '').trim(),
        reg: String(s.reg || '').trim(),
        dob: String(s.dob || '').trim(),
        name: String(s.name || '').trim(),
        aamReg: String(s.aamReg || idx + 1).trim(),
        originalRow: s.originalRow || {},
      }))
      .filter((s) => s.roll || s.reg || s.dob || Object.keys(s.originalRow).length > 0);
    return { columns, students };
  }
  return { columns: [], students: [] };
}

/**
 * Inspect a board portal URL to discover its form action, method, visible inputs, and hidden tokens.
 */
async function inspectPortalForm(portalUrl) {
  let targetUrl = String(portalUrl || '').trim();
  if (/^https?:\/\/result\.wb\.gov\.in\/?$/i.test(targetUrl)) {
    targetUrl = 'https://result.wb.gov.in/result-sem3.php';
  }
  const res = await axios.get(targetUrl, buildAxiosOptions(targetUrl));
  const html = typeof res.data === 'string' ? res.data : '';
  const cookies = Array.isArray(res.headers['set-cookie'])
    ? res.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ')
    : '';

  if (!html) {
    return {
      portalUrl: targetUrl,
      actionUrl: targetUrl,
      method: 'POST',
      visibleFields: [],
      hiddenFields: {},
      hasCaptcha: false,
      cookies,
    };
  }

  const $ = cheerio.load(html);
  const forms = $('form').toArray();
  let chosenForm = forms[0] || null;
  for (const f of forms) {
    const txt = $(f).html() || '';
    if (/roll|reg|dob|birth|index|enroll|candidate/i.test(txt)) {
      chosenForm = f;
      break;
    }
  }

  const formEl = chosenForm ? $(chosenForm) : $('body');
  const rawAction = chosenForm ? formEl.attr('action') || '' : '';
  let actionUrl = targetUrl;
  try {
    actionUrl = rawAction ? new URL(rawAction, targetUrl).toString() : targetUrl;
  } catch {
    actionUrl = targetUrl;
  }
  const method = (chosenForm ? formEl.attr('method') || 'POST' : 'POST').toUpperCase() === 'GET' ? 'GET' : 'POST';

  const hiddenFields = {};
  const visibleFields = [];
  const seenNames = new Set();

  formEl.find('input, select').each((_, el) => {
    const $el = $(el);
    const tag = (el.tagName || '').toLowerCase();
    const type = (tag === 'select' ? 'select' : ($el.attr('type') || 'text')).toLowerCase();
    const name = ($el.attr('name') || '').trim();
    if (!name) return;
    if (['submit', 'button', 'reset', 'image', 'file'].includes(type)) return;

    if (type === 'hidden') {
      hiddenFields[name] = $el.attr('value') ?? '';
      return;
    }
    if (seenNames.has(name)) return;
    seenNames.add(name);

    const id = $el.attr('id') || '';
    let label = '';
    if (id) {
      label = formEl.find(`label[for="${id}"]`).first().text().replace(/\s+/g, ' ').trim();
    }
    if (!label) {
      const prevTd = $el.closest('td').prev('td, th').text().replace(/\s+/g, ' ').trim();
      const parentLabel = $el.closest('label').text().replace(/\s+/g, ' ').trim();
      label = prevTd || parentLabel || $el.attr('placeholder') || name;
    }

    const options = tag === 'select'
      ? $el.find('option').map((__, opt) => ({
          value: $(opt).attr('value') ?? '',
          text: $(opt).text().trim(),
        })).get()
      : [];

    visibleFields.push({
      name,
      type,
      label: label.slice(0, 80),
      placeholder: $el.attr('placeholder') || '',
      defaultValue: $el.attr('value') || '',
      options,
    });
  });

  const formHtml = formEl.html() || '';
  const hasCaptcha = /captcha|g-recaptcha|h-captcha|cf-turnstile/i.test(formHtml);

  return {
    portalUrl: targetUrl,
    actionUrl,
    method,
    visibleFields,
    hiddenFields,
    hasCaptcha,
    cookies,
  };
}

/**
 * Automatically suggest mapping between detected portal form fields and Excel columns.
 */
function suggestFieldMappings(visibleFields, excelColumns = []) {
  const findCol = (patterns) => {
    for (const pat of patterns) {
      const match = excelColumns.find((col) => pat.test(col));
      if (match) return match;
    }
    return '';
  };

  return (visibleFields || []).map((field) => {
    const hint = `${field.name} ${field.label} ${field.placeholder}`.toLowerCase();
    let excelColumn = '';
    let virtualField = '';
    let transform = 'raw';

    if (/dob|birth|bdate|date\s*of\s*birth/.test(hint)) {
      excelColumn = findCol([/^dob$/i, /date\s*of\s*birth/i, /birth/i]);
      virtualField = excelColumn ? '' : '__DOB__';
      if (/dd-mm-yyyy/i.test(hint)) transform = 'dob_dd-mm-yyyy';
      else if (/yyyy-mm-dd/i.test(hint) || field.type === 'date') transform = 'dob_yyyy-mm-dd';
      else if (/ddmmyyyy/i.test(hint)) transform = 'dob_ddmmyyyy';
      else if (/dd\/mm\/yy(?!yy)/i.test(hint)) transform = 'dob_dd/mm/yy';
      else transform = 'dob_dd/mm/yyyy';
    } else if (/rollpre|roll_pre|prefix|centre|center/.test(hint)) {
      excelColumn = findCol([/^roll\s*pre(fix)?$/i, /^roll$/i]);
      virtualField = '__ROLL_PREFIX__';
    } else if (/^rollno$|roll_no|roll\s*number/.test(field.name.toLowerCase()) && visibleFields.some((f) => /pre/i.test(f.name))) {
      excelColumn = findCol([/^no\.?$/i, /^roll\s*number$/i]);
      virtualField = '__ROLL_SUFFIX__';
    } else if (/reg|regn|registration/.test(hint)) {
      excelColumn = findCol([/board\s*reg/i, /registration/i, /regn/i, /reg\s*no/i]);
      virtualField = '__REG__';
    } else if (/roll/.test(hint)) {
      excelColumn = findCol([/^roll\s*no\.?$/i, /^rollno$/i, /^full\s*roll$/i, /^roll$/i]);
      virtualField = '__ROLL_FULL__';
    } else if (/name|candidate/.test(hint)) {
      excelColumn = findCol([/student\s*name/i, /candidate/i, /^name$/i]);
      virtualField = '__NAME__';
    }

    return {
      formField: field.name,
      label: field.label || field.name,
      placeholder: field.placeholder || '',
      excelColumn,
      virtualField,
      fixedValue: '',
      transform,
    };
  });
}

/**
 * Resolve a mapped field value for a single student.
 */
function resolveMappedValue(student, mapping) {
  if (mapping.fixedValue !== undefined && String(mapping.fixedValue).trim() !== '') {
    return String(mapping.fixedValue).trim();
  }
  let val = '';
  if (mapping.excelColumn && student.originalRow && mapping.excelColumn in student.originalRow) {
    val = student.originalRow[mapping.excelColumn];
  }
  if ((val === undefined || val === null || String(val).trim() === '') && mapping.virtualField) {
    switch (mapping.virtualField) {
      case '__ROLL_PREFIX__':
        val = student.rollPrefix || student.roll;
        break;
      case '__ROLL_SUFFIX__':
        val = student.rollNumber || student.roll;
        break;
      case '__ROLL_FULL__':
        val = student.roll;
        break;
      case '__REG__':
        val = student.reg;
        break;
      case '__DOB__':
        val = student.dob;
        break;
      case '__NAME__':
        val = student.name;
        break;
      default:
        val = '';
    }
  }
  const str = String(val ?? '').trim();
  if (!str && typeof val !== 'number') return '';

  switch (mapping.transform) {
    case 'dob_dd/mm/yyyy':
      return formatDobValue(val, 'dd/mm/yyyy');
    case 'dob_dd-mm-yyyy':
      return formatDobValue(val, 'dd-mm-yyyy');
    case 'dob_yyyy-mm-dd':
      return formatDobValue(val, 'yyyy-mm-dd');
    case 'dob_dd/mm/yy':
      return formatDobValue(val, 'dd/mm/yy');
    case 'dob_dd-mm-yy':
      return formatDobValue(val, 'dd-mm-yy');
    case 'dob_ddmmyyyy':
      return formatDobValue(val, 'ddmmyyyy');
    case 'dob_ddmmyy':
      return formatDobValue(val, 'ddmmyy');
    case 'roll_prefix_6':
      return str.length >= 10 ? str.slice(0, 6) : str;
    case 'roll_suffix_4':
      return str.length >= 10 ? str.slice(6) : str;
    default:
      return str;
  }
}

/**
 * Inject a <base href="..."> tag into official HTML so external stylesheets and logos load unchanged on print.
 */
function ensureBaseHref(html, baseUrl) {
  if (!html || !baseUrl || /<base\s/i.test(html)) return html;
  const baseTag = `<base href="${baseUrl.replace(/"/g, '&quot;')}">`;
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head([^>]*)>/i, `<head$1>${baseTag}`);
  }
  return `${baseTag}${html}`;
}

/**
 * Parse marks, candidate metadata, and status from a board result HTML page.
 */
function parseResultHtml(html, student) {
  const $ = cheerio.load(html);
  const textContent = $('body').text().replace(/\s+/g, ' ').trim();

  const parsedData = {
    candidateName: student.name || '',
    rollNo: student.roll || '',
    regNo: student.reg || '',
    aamReg: student.aamReg || '',
    dob: student.dob || '',
    subjects: [],
    totalMarks: 0,
    grandTotal: '',
    resultStatus: '',
    division: '',
    rawHtml: html,
  };

  $('table').each((_, tbl) => {
    const rows = $(tbl).find('tr');
    let headerCols = [];
    rows.each((rIdx, tr) => {
      const cells = $(tr)
        .find('th, td')
        .map((__, c) => $(c).text().replace(/\s+/g, ' ').trim())
        .get();
      if (!cells.length) return;

      const rowText = cells.join(' ').toLowerCase();
      if (cells.length >= 3 && /subject|paper|type/i.test(rowText) && /mark|grade|total|obt|result/i.test(rowText)) {
        headerCols = cells.map((h) => h.toLowerCase());
        return;
      }

      // Key-value metadata rows (2 columns, or label+value)
      if (cells.length === 2 || (cells.length <= 4 && headerCols.length === 0)) {
        const first = cells[0].toLowerCase();
        const val = cells[1] || '';
        if ((first.includes('candidate') || first === 'name' || first.includes('student name')) && val) {
          parsedData.candidateName = val;
          return;
        }
        if (first.includes('roll') && !first.includes('enroll') && val) {
          parsedData.rollNo = val;
          return;
        }
        if (first.includes('reg') && val) {
          parsedData.regNo = val;
          return;
        }
        if (first.includes('institution') || first.includes('school')) {
          return;
        }
        if (first.includes('marks obtained') || first.includes('grand total') || first === 'total' || first.includes('total marks')) {
          const outOf = val.match(/(\d+(?:\.\d+)?)\s+out\s+of\s+(?:total\s+marks:\s*)?(\d+(?:\.\d+)?)/i);
          if (outOf) {
            parsedData.grandTotal = outOf[1];
            parsedData.fullMarks = outOf[2];
          } else {
            parsedData.grandTotal = val;
          }
          return;
        }
        if (first.includes('overall percentage') || first === 'percentage' || first === '%') {
          parsedData.percentage = val;
          return;
        }
        if (first.includes('supplementary')) {
          if (val && !/^(nil|none|-)$/i.test(val)) {
            parsedData.resultStatus = `SUPPLE (${val})`;
          }
          return;
        }
        if ((first.includes('result') || first.includes('status') || first.includes('remark')) && val) {
          parsedData.resultStatus = val;
          return;
        }
        if (cells.length === 2) {
          // Do not treat generic 2-column metadata rows as subject rows
          return;
        }
      }

      // Subject marks rows (3+ columns)
      if (cells.length >= 3 && !/^(type|subject|paper|sl\.?|code|total|grand|result)/i.test(cells[0])) {
        let subName = '';
        let marks = '';
        let grade = '';

        if (headerCols.length >= 3) {
          const nameIdx = headerCols.findIndex((h) => /subject\s*name|paper\s*name/.test(h));
          const codeIdx = headerCols.findIndex((h) => /subject\s*code|sub\s*code|^code$/.test(h));
          const genericSubIdx = headerCols.findIndex((h) => /subject|paper/.test(h) && !/result|status/.test(h));
          const subIdx = nameIdx >= 0 ? nameIdx : codeIdx >= 0 ? codeIdx : genericSubIdx >= 0 ? genericSubIdx : 0;

          let obtIdx = headerCols.findIndex((h) => /marks\s*obt|obtained|scored/.test(h));
          if (obtIdx < 0) obtIdx = headerCols.findIndex((h) => /^total$/.test(h));
          if (obtIdx < 0) obtIdx = headerCols.findIndex((h) => /marks/.test(h) && !/full|max|pass|min/.test(h));

          const gradeIdx = headerCols.findIndex((h) => /^grade$|subject\s*result|^result$|^status$/.test(h));
          subName = cells[subIdx] || '';
          marks = obtIdx >= 0 ? cells[obtIdx] : '';
          grade = gradeIdx >= 0 ? cells[gradeIdx] : '';
        }

        if (!subName || marks === '') {
          const numericIdx = cells.findIndex((c, i) => i > 0 && /^\d+(\.\d+)?$/.test(c));
          if (numericIdx > 0) {
            subName = cells[0].length <= 6 && cells[1] && isNaN(Number(cells[1])) ? cells[1] : cells[0];
            marks = cells[numericIdx];
            grade = cells[numericIdx + 1] && isNaN(Number(cells[numericIdx + 1])) ? cells[numericIdx + 1] : '';
          }
        }

        if (subName && marks !== '' && !isNaN(parseFloat(marks))) {
          parsedData.subjects.push({ subject: subName, marks, grade });
        }
      }
    });
  });

  if (!parsedData.grandTotal && parsedData.subjects.length > 0) {
    const sum = parsedData.subjects.reduce((acc, s) => acc + (parseFloat(s.marks) || 0), 0);
    parsedData.totalMarks = sum;
    parsedData.grandTotal = String(sum);
  }
  if (!parsedData.totalMarks && parsedData.grandTotal) {
    const parsedTotal = parseFloat(parsedData.grandTotal);
    if (Number.isFinite(parsedTotal)) parsedData.totalMarks = parsedTotal;
  }

  const looksNotFound =
    /not found|invalid|no record|check your roll|incorrect|does not exist|no data/i.test(textContent) &&
    parsedData.subjects.length === 0;

  if (looksNotFound || (parsedData.subjects.length === 0 && !parsedData.grandTotal && !parsedData.resultStatus)) {
    return {
      success: false,
      error: looksNotFound ? 'Result not found on portal' : 'No marks table found on portal response',
      rawHtml: html,
    };
  }

  if (!parsedData.resultStatus) {
    parsedData.resultStatus = 'PASS';
  }

  return { success: true, rawHtml: html, data: parsedData };
}

/**
 * Fetch a single student's result from the target portal using either mapped fields or smart defaults.
 */
async function fetchSingleResult(portalUrl, student, options = {}) {
  try {
    if (!student.roll && !student.reg && !student.dob && !Object.values(student.originalRow || {}).some(Boolean)) {
      return { success: false, error: 'Missing Roll/Reg/DOB in Excel row', rawHtml: '' };
    }

    let targetUrl = String(options.actionUrl || portalUrl || '').trim();
    if (/^https?:\/\/result\.wb\.gov\.in\/?$/i.test(targetUrl)) {
      targetUrl = 'https://result.wb.gov.in/result-sem3.php';
    }
    const method = (options.method || 'POST').toUpperCase();
    const fieldMappings = Array.isArray(options.fieldMappings) && options.fieldMappings.length > 0
      ? options.fieldMappings
      : null;
    const hiddenFields = options.hiddenFields || {};
    const cookies = options.cookies || '';

    const paramsObj = { ...hiddenFields };

    if (fieldMappings) {
      fieldMappings.forEach((m) => {
        if (!m?.formField) return;
        paramsObj[m.formField] = resolveMappedValue(student, m);
      });
    } else {
      // Standard WB + generic parameter fallback
      paramsObj.roll = student.roll;
      paramsObj.regno = student.reg;
      paramsObj.reg = student.reg;
      paramsObj.rollno = student.roll;
      if (student.dob) {
        paramsObj.dob = student.dob;
        paramsObj.bdate = student.dob;
        paramsObj.date_of_birth = student.dob;
      }
      if (/result\.wb\.gov\.in/i.test(targetUrl)) {
        const combinedRoll = student.roll || '';
        const rollPrefix = student.rollPrefix || (/^\d{10}$/.test(combinedRoll) ? combinedRoll.slice(0, 6) : combinedRoll);
        const rollNumber = student.rollNumber || (/^\d{10}$/.test(combinedRoll) ? combinedRoll.slice(6) : '');
        paramsObj.rollpre = rollPrefix;
        paramsObj.rollno = rollNumber;
        paramsObj.regnno = student.reg;
      }
    }

    const extraHeaders = {};
    if (cookies) extraHeaders.Cookie = cookies;
    try {
      const origin = new URL(targetUrl).origin;
      extraHeaders.Referer = portalUrl || targetUrl;
      extraHeaders.Origin = origin;
    } catch {
      // ignore invalid url
    }

    let res;
    if (method === 'POST') {
      const payload = new URLSearchParams();
      Object.entries(paramsObj).forEach(([k, v]) => payload.append(k, String(v ?? '')));
      res = await axios.post(
        targetUrl,
        payload.toString(),
        buildAxiosOptions(targetUrl, {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            ...extraHeaders,
          },
        })
      );
    } else {
      const urlObj = new URL(targetUrl);
      Object.entries(paramsObj).forEach(([k, v]) => urlObj.searchParams.set(k, String(v ?? '')));
      res = await axios.get(
        urlObj.toString(),
        buildAxiosOptions(targetUrl, { headers: extraHeaders })
      );
    }

    const rawHtml = typeof res.data === 'string' ? ensureBaseHref(res.data, targetUrl) : '';
    if (!rawHtml) {
      return { success: false, error: 'Empty or invalid response from portal', rawHtml: '' };
    }

    return parseResultHtml(rawHtml, student);
  } catch (err) {
    return { success: false, error: err.message || 'Network / connection error', rawHtml: '' };
  }
}

/**
 * Save or update a processed board result batch in PostgreSQL.
 */
async function saveBatchToDb({ batchId, examTitle, portalUrl, httpMethod, results, createdBy, portalConfig }) {
  await ensureBoardResultTables();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const totalStudents = results.length;
    const fetchedCount = results.filter((item) => item?.result?.success).length;
    const cleanTitle = String(examTitle || 'WBCHSE HS Examination').trim() || 'WBCHSE HS Examination';
    const configJson = JSON.stringify(portalConfig || {});

    let savedBatch;
    if (batchId) {
      const upd = await client.query(
        `UPDATE board_result_batches
         SET exam_title = $1, portal_url = $2, http_method = $3,
             total_students = $4, fetched_count = $5, portal_config = $6::jsonb, updated_at = NOW()
         WHERE id = $7
         RETURNING *`,
        [cleanTitle, portalUrl || '', httpMethod || 'POST', totalStudents, fetchedCount, configJson, Number(batchId)]
      );
      if (upd.rowCount > 0) {
        savedBatch = upd.rows[0];
        await client.query('DELETE FROM board_result_entries WHERE batch_id = $1', [savedBatch.id]);
      }
    }

    if (!savedBatch) {
      const ins = await client.query(
        `INSERT INTO board_result_batches
         (exam_title, portal_url, http_method, total_students, fetched_count, created_by, portal_config)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
         RETURNING *`,
        [cleanTitle, portalUrl || '', httpMethod || 'POST', totalStudents, fetchedCount, createdBy || '', configJson]
      );
      savedBatch = ins.rows[0];
    }

    for (let i = 0; i < results.length; i += 1) {
      const item = results[i] || {};
      const stu = item.student || {};
      const r = item.result || {};
      const d = r.data || {};
      await client.query(
        `INSERT INTO board_result_entries
         (batch_id, row_index, aam_reg, student_name, roll_no, reg_no,
          success, error_message, result_status, grand_total, subjects_json, raw_html, student_meta)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13::jsonb)`,
        [
          savedBatch.id,
          i,
          String(d.aamReg || stu.aamReg || ''),
          String(d.candidateName || stu.name || ''),
          String(d.rollNo || stu.roll || ''),
          String(d.regNo || stu.reg || ''),
          Boolean(r.success),
          String(r.error || ''),
          String(d.resultStatus || ''),
          String(d.grandTotal || ''),
          JSON.stringify(Array.isArray(d.subjects) ? d.subjects : []),
          String(r.rawHtml || d.rawHtml || ''),
          JSON.stringify({
            rollPrefix: stu.rollPrefix || '',
            rollNumber: stu.rollNumber || '',
            dob: stu.dob || '',
            division: d.division || '',
            totalMarks: d.totalMarks || 0,
            originalRow: stu.originalRow || {},
          }),
        ]
      );
    }

    await client.query('COMMIT');
    return savedBatch;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

const SUBJECT_ALIAS_GROUPS = [
  ['bnga', 'beng', 'bengali', 'beng.', 'ben'],
  ['engb', 'eng', 'english', 'eng.'],
  ['phys', 'physics', 'phy'],
  ['chem', 'chemistry', 'che'],
  ['math', 'mathematics', 'maths'],
  ['bios', 'bio', 'biology'],
  ['coms', 'comp', 'computer', 'computer science'],
  ['nutn', 'nutrition', 'nut'],
  ['geog', 'geography', 'geo'],
  ['hist', 'history', 'his'],
  ['pols', 'pol. sc.', 'political science'],
  ['econ', 'economics', 'eco'],
  ['acct', 'accountancy'],
  ['bstd', 'business studies'],
  ['arbc', 'arab', 'arabic'],
  ['islm', 'isst', 'islamic'],
];

function findSubjectGroup(label) {
  const norm = String(label || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!norm) return null;
  return SUBJECT_ALIAS_GROUPS.find((grp) => grp.some((alias) => alias.replace(/[^a-z0-9]/g, '') === norm)) || null;
}

function findMatchingSubjectValue(colHeader, subMap) {
  const normCol = String(colHeader || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!normCol) return undefined;
  const colGroup = findSubjectGroup(colHeader);
  for (const [subName, marks] of subMap.entries()) {
    const normSub = String(subName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (normSub === normCol) return { subName, marks };
    if (colGroup && colGroup === findSubjectGroup(subName)) return { subName, marks };
  }
  return undefined;
}

/**
 * Build a styled .xlsx Buffer combining original uploaded Excel columns with tabulated subject marks.
 */
async function buildTabulationWorkbookBuffer({ examTitle, originalColumns, results }) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Tabulation');

  const baseCols = Array.isArray(originalColumns) && originalColumns.length > 0
    ? [...originalColumns]
    : ['Sl. No.', 'AAM Reg', 'Candidate Name', 'Roll No', 'Registration No', 'DOB'];

  // Collect all unique subject names across fetched results
  const subjectNames = [];
  const seenSubs = new Set();
  results.forEach((item) => {
    const subs = item?.result?.data?.subjects || [];
    subs.forEach((s) => {
      const name = String(s.subject || '').trim();
      if (name && !seenSubs.has(name)) {
        seenSubs.add(name);
        subjectNames.push(name);
      }
    });
  });

  // Determine which subjects / summary columns are NOT already present in baseCols
  const unmappedSubjects = subjectNames.filter((subName) => {
    const subGroup = findSubjectGroup(subName);
    const normSub = subName.toLowerCase().replace(/[^a-z0-9]/g, '');
    return !baseCols.some((col) => {
      const normCol = String(col || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (normCol === normSub) return true;
      return subGroup && subGroup === findSubjectGroup(col);
    });
  });

  const hasTotalCol = baseCols.some((c) => /^total/i.test(String(c || '').trim()));
  const hasStatusCol = baseCols.some((c) => /^(status|result)/i.test(String(c || '').trim()));
  const extraCols = [...unmappedSubjects];
  if (!hasTotalCol) extraCols.push('Total');
  if (!hasStatusCol) extraCols.push('Result Status');

  const allHeaders = [...baseCols, ...extraCols];

  // Title rows
  const titleRow = ws.addRow([examTitle || 'Board Result Tabulation']);
  titleRow.font = { bold: true, size: 14, color: { argb: 'FF1E3A8A' } };
  if (allHeaders.length > 1) {
    ws.mergeCells(1, 1, 1, allHeaders.length);
  }
  const declared = results.filter((r) => r?.result?.success).length;
  const subTitleRow = ws.addRow([`Total Candidates: ${results.length} | Results Fetched: ${declared} | Generated: ${new Date().toLocaleString('en-IN')}`]);
  subTitleRow.font = { italic: true, size: 10, color: { argb: 'FF475569' } };
  if (allHeaders.length > 1) {
    ws.mergeCells(2, 1, 2, allHeaders.length);
  }

  const headerRow = ws.addRow(allHeaders);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

  results.forEach((item, idx) => {
    const stu = item?.student || {};
    const orig = stu.originalRow || {};
    const r = item?.result || {};
    const d = r.data || {};
    const subMap = new Map();
    (d.subjects || []).forEach((s) => {
      subMap.set(String(s.subject || '').trim(), s.marks ?? '');
    });

    const numericMarks = (d.subjects || []).map((s) => parseFloat(s.marks)).filter((n) => Number.isFinite(n));
    const all6Sum = numericMarks.reduce((a, b) => a + b, 0);
    const best5Sum = [...numericMarks].sort((a, b) => b - a).slice(0, 5).reduce((a, b) => a + b, 0);
    const totalVal = d.grandTotal || (d.totalMarks ? d.totalMarks : (all6Sum || ''));
    const numericTotal = Number(totalVal);
    const totalCell = totalVal !== '' && Number.isFinite(numericTotal) ? numericTotal : totalVal;
    const statusCell = r.success ? (d.resultStatus || 'PASS') : (r.error || 'Not Found');
    const pctVal = d.percentage ? Number(d.percentage) : (Number.isFinite(numericTotal) && numericTotal > 0 ? Number(((numericTotal / 190) * 100).toFixed(2)) : '');

    const toNumIfNumeric = (v) => {
      if (v === undefined || v === null || v === '') return '';
      const n = Number(v);
      return Number.isFinite(n) && String(v).trim() !== '' ? n : v;
    };

    const baseValues = Array.isArray(originalColumns) && originalColumns.length > 0
      ? baseCols.map((col) => {
          const existing = orig[col];
          const hasExisting = existing !== undefined && existing !== null && String(existing).trim() !== '';
          const matchedSub = findMatchingSubjectValue(col, subMap);
          if (matchedSub) return toNumIfNumeric(matchedSub.marks);
          if (/^best\s*5/i.test(col)) return r.success && numericMarks.length ? best5Sum : existing ?? '';
          if (/^all\s*6/i.test(col)) return r.success && numericMarks.length ? all6Sum : existing ?? '';
          if (/^total/i.test(col)) return r.success ? totalCell : existing ?? '';
          if (/^(%|percentage)/i.test(col)) return r.success && pctVal !== '' ? pctVal : existing ?? '';
          if (/^(status|result)/i.test(col)) return statusCell;
          return hasExisting ? existing : '';
        })
      : [
          idx + 1,
          stu.aamReg || '',
          d.candidateName || stu.name || '',
          d.rollNo || stu.roll || '',
          d.regNo || stu.reg || '',
          stu.dob || '',
        ];

    const extraValues = extraCols.map((col) => {
      if (col === 'Total') return totalCell;
      if (col === 'Result Status') return statusCell;
      return toNumIfNumeric(subMap.get(col));
    });

    const row = ws.addRow([...baseValues, ...extraValues]);
    row.eachCell((cell) => {
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });
  });

  ws.columns.forEach((column, idx) => {
    const headerLen = String(allHeaders[idx] || '').length;
    column.width = Math.min(Math.max(headerLen + 4, 11), 32);
  });

  return wb.xlsx.writeBuffer();
}

/**
 * POST /api/board-results/inspect-portal
 * Inspects a board result website URL and optional Excel file to auto-detect form fields and column mappings.
 */
router.post('/inspect-portal', upload.single('excel_file'), async (req, res) => {
  try {
    const portalUrl = String(req.body.portal_url || '').trim();
    let excelColumns = [];
    if (req.file?.buffer) {
      const parsed = parseExcelWorkbook(req.file.buffer);
      excelColumns = parsed.columns;
    } else if (req.body.excel_columns) {
      excelColumns = JSON.parse(req.body.excel_columns);
    }

    let inspection = null;
    if (portalUrl) {
      inspection = await inspectPortalForm(portalUrl);
    }

    const suggestedMappings = inspection
      ? suggestFieldMappings(inspection.visibleFields, excelColumns)
      : [];

    res.json({
      success: true,
      portal: inspection,
      excelColumns,
      suggestedMappings,
    });
  } catch (err) {
    console.error('[Board Results Inspect Error]:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to inspect portal form' });
  }
});

/**
 * POST /api/board-results/process
 * Accepts Excel file + portal URL + optional field mappings, scrapes official result HTML,
 * saves permanently to PostgreSQL, and returns results + original Excel columns for tabulation.
 */
router.post('/process', upload.single('excel_file'), async (req, res) => {
  try {
    const portalUrl = String(req.body.portal_url || '').trim();
    const httpMethod = String(req.body.http_method || 'POST').toUpperCase();
    const examTitle = String(req.body.exam_title || 'WBCHSE HS Examination 2027').trim();
    const saveBatch = req.body.save_batch !== 'false';
    const studentsJson = req.body.students ? JSON.parse(req.body.students) : null;
    const { columns: originalColumns, students } = parseStudentInput(req.file?.buffer, studentsJson);

    if (!students || students.length === 0) {
      return res.status(400).json({ success: false, message: 'No student rows found in Excel or list.' });
    }
    if (!portalUrl) {
      return res.status(400).json({ success: false, message: 'Portal URL is required.' });
    }

    let actionUrl = String(req.body.action_url || '').trim();
    let resolvedMethod = httpMethod;
    let hiddenFields = req.body.hidden_fields ? JSON.parse(req.body.hidden_fields) : {};
    let fieldMappings = req.body.field_mappings ? JSON.parse(req.body.field_mappings) : null;
    let cookies = '';

    // Auto-inspect portal form when no explicit field mapping was supplied
    if (!fieldMappings || !fieldMappings.length || !actionUrl) {
      try {
        const inspected = await inspectPortalForm(portalUrl);
        if (!actionUrl) actionUrl = inspected.actionUrl;
        if (!req.body.http_method && inspected.method) resolvedMethod = inspected.method;
        if (!Object.keys(hiddenFields).length) hiddenFields = inspected.hiddenFields;
        cookies = inspected.cookies || '';
        if ((!fieldMappings || !fieldMappings.length) && inspected.visibleFields.length > 0) {
          fieldMappings = suggestFieldMappings(inspected.visibleFields, originalColumns);
        }
      } catch {
        // Proceed with direct portalUrl & fallback payload if GET inspection fails
      }
    }

    const results = [];
    for (let i = 0; i < students.length; i += 4) {
      const chunk = students.slice(i, i + 4);
      const chunkRes = await Promise.all(
        chunk.map((stu) =>
          fetchSingleResult(portalUrl, stu, {
            actionUrl: actionUrl || portalUrl,
            method: resolvedMethod,
            fieldMappings,
            hiddenFields,
            cookies,
          })
        )
      );
      chunkRes.forEach((r, idx) => {
        results.push({
          student: chunk[idx],
          result: r,
        });
      });
    }

    const portalConfig = {
      originalColumns,
      actionUrl: actionUrl || portalUrl,
      fieldMappings: fieldMappings || [],
    };

    let savedBatch = null;
    if (saveBatch) {
      savedBatch = await saveBatchToDb({
        examTitle,
        portalUrl,
        httpMethod: resolvedMethod,
        results,
        createdBy: req.user?.loginId || String(req.user?.userId || ''),
        portalConfig,
      });
    }

    res.json({
      success: true,
      totalStudents: students.length,
      processed: results.length,
      batchId: savedBatch?.id || null,
      saved: Boolean(savedBatch),
      originalColumns,
      results,
    });
  } catch (err) {
    console.error('[Board Results Process Error]:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to process board results' });
  }
});

/**
 * POST /api/board-results/export-xlsx
 * Generates and downloads a real .xlsx tabulation workbook preserving the uploaded Excel's columns.
 */
router.post('/export-xlsx', async (req, res) => {
  try {
    const { examTitle, originalColumns, results } = req.body || {};
    if (!Array.isArray(results) || !results.length) {
      return res.status(400).json({ success: false, message: 'No results to export.' });
    }
    const buf = await buildTabulationWorkbookBuffer({ examTitle, originalColumns, results });
    const safeName = String(examTitle || 'Board_Result_Tabulation').replace(/[^a-z0-9_-]+/gi, '_');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}_Tabulation.xlsx"`);
    res.send(Buffer.from(buf));
  } catch (err) {
    console.error('[Board Results Export XLSX Error]:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to export XLSX' });
  }
});

/**
 * POST /api/board-results/save-tabulation
 * Saves or updates a processed board result batch in PostgreSQL.
 */
router.post('/save-tabulation', async (req, res) => {
  try {
    const { batchId, examName, examTitle, portalUrl, httpMethod, results, tabulationData, originalColumns } = req.body || {};
    const items = Array.isArray(results) ? results : Array.isArray(tabulationData) ? tabulationData : [];
    if (!items.length) {
      return res.status(400).json({ success: false, message: 'No results data provided to save.' });
    }

    const savedBatch = await saveBatchToDb({
      batchId,
      examTitle: examTitle || examName || 'WBCHSE HS Examination',
      portalUrl: portalUrl || '',
      httpMethod: httpMethod || 'POST',
      results: items,
      createdBy: req.user?.loginId || String(req.user?.userId || ''),
      portalConfig: { originalColumns: Array.isArray(originalColumns) ? originalColumns : [] },
    });

    res.json({
      success: true,
      message: 'Board results saved permanently to database.',
      batch: savedBatch,
    });
  } catch (err) {
    console.error('[Board Results Save Error]:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to save board results' });
  }
});

/**
 * GET /api/board-results/batches
 * Lists all permanently saved board result batches.
 */
router.get('/batches', async (req, res) => {
  try {
    await ensureBoardResultTables();
    const q = await pool.query(
      `SELECT id, exam_title, portal_url, http_method, total_students, fetched_count,
              created_by, created_at, updated_at
       FROM board_result_batches
       ORDER BY updated_at DESC, id DESC`
    );
    res.json({ success: true, batches: q.rows });
  } catch (err) {
    console.error('[Board Results List Batches Error]:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to load saved batches' });
  }
});

/**
 * GET /api/board-results/batches/:id
 * Loads a saved batch and all its student results (including rawHtml & original Excel columns).
 */
router.get('/batches/:id', async (req, res) => {
  try {
    await ensureBoardResultTables();
    const batchId = Number(req.params.id);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid batch ID' });
    }

    const batchRes = await pool.query(
      `SELECT id, exam_title, portal_url, http_method, total_students, fetched_count,
              created_by, portal_config, created_at, updated_at
       FROM board_result_batches WHERE id = $1`,
      [batchId]
    );
    if (!batchRes.rowCount) {
      return res.status(404).json({ success: false, message: 'Saved batch not found' });
    }

    const entriesRes = await pool.query(
      `SELECT row_index, aam_reg, student_name, roll_no, reg_no, success, error_message,
              result_status, grand_total, subjects_json, raw_html, student_meta
       FROM board_result_entries
       WHERE batch_id = $1
       ORDER BY row_index ASC, id ASC`,
      [batchId]
    );

    const results = entriesRes.rows.map((row) => {
      const meta = row.student_meta || {};
      return {
        student: {
          aamReg: row.aam_reg || '',
          name: row.student_name || '',
          roll: row.roll_no || '',
          reg: row.reg_no || '',
          dob: meta.dob || '',
          rollPrefix: meta.rollPrefix || '',
          rollNumber: meta.rollNumber || '',
          originalRow: meta.originalRow || {},
        },
        result: {
          success: Boolean(row.success),
          error: row.error_message || undefined,
          rawHtml: row.raw_html || '',
          data: row.success
            ? {
                candidateName: row.student_name || '',
                rollNo: row.roll_no || '',
                regNo: row.reg_no || '',
                aamReg: row.aam_reg || '',
                dob: meta.dob || '',
                subjects: Array.isArray(row.subjects_json) ? row.subjects_json : [],
                totalMarks: meta.totalMarks || 0,
                grandTotal: row.grand_total || '',
                resultStatus: row.result_status || 'PASS',
                division: meta.division || '',
                rawHtml: row.raw_html || '',
              }
            : undefined,
        },
      };
    });

    const batch = batchRes.rows[0];
    res.json({
      success: true,
      batch,
      originalColumns: batch.portal_config?.originalColumns || [],
      results,
    });
  } catch (err) {
    console.error('[Board Results Load Batch Error]:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to load saved batch' });
  }
});

/**
 * DELETE /api/board-results/batches/:id
 * Deletes a saved board result batch.
 */
router.delete('/batches/:id', async (req, res) => {
  try {
    await ensureBoardResultTables();
    const batchId = Number(req.params.id);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid batch ID' });
    }
    const del = await pool.query('DELETE FROM board_result_batches WHERE id = $1 RETURNING id', [batchId]);
    if (!del.rowCount) {
      return res.status(404).json({ success: false, message: 'Saved batch not found' });
    }
    res.json({ success: true, message: 'Saved batch deleted.' });
  } catch (err) {
    console.error('[Board Results Delete Batch Error]:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to delete saved batch' });
  }
});

module.exports = router;
