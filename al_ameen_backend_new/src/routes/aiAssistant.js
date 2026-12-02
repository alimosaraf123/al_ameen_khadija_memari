const express = require('express');
const axios = require('axios');
const pool = require('../db');
const { auth, allow } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();

const HF_MODEL = process.env.HF_MODEL || 'Qwen/Qwen2.5-72B-Instruct';
const HF_ENDPOINT = 'https://router.huggingface.co/v1/chat/completions';

function toOpenAiTools() {
  return TOOL_DECLARATIONS.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: {
        type: 'object',
        properties: Object.fromEntries(
          Object.entries(t.parameters?.properties || {}).map(([k, v]) => [
            k,
            { type: String(v.type || 'string').toLowerCase(), description: v.description },
          ])
        ),
        required: t.parameters?.required || [],
      },
    },
  }));
}

async function callHuggingFace(hfToken, messages, tools = []) {
  return axios.post(
    HF_ENDPOINT,
    {
      model: HF_MODEL,
      messages,
      tools: tools.length ? tools : undefined,
      tool_choice: tools.length ? 'auto' : undefined,
      max_tokens: 512,
    },
    {
      timeout: 30000,
      headers: {
        Authorization: `Bearer ${hfToken}`,
        'Content-Type': 'application/json',
      },
    }
  );
}

const GEMINI_MODELS = [
  process.env.GEMINI_MODEL || 'gemini-3-flash-preview',
  'gemini-3.1-flash-lite-preview',
  'gemini-2.5-flash-lite',
  'gemini-3.8-flash',
];

async function callGemini(apiKey, payload) {
  let lastErr;
  for (const model of GEMINI_MODELS) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    try {
      return await axios.post(url, payload, { timeout: 25000 });
    } catch (err) {
      lastErr = err;
      const status = err?.response?.status;
      if (status === 429 || status === 503 || status === 404) {
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

const TOOL_DECLARATIONS = [
  {
    name: 'open_page',
    description: 'Open or navigate to a specific menu or page in the Al-Ameen Mission software.',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: {
          type: 'STRING',
          description: 'Route path such as /superadmin, /students, /documents, /gate-pass, /visits, /class-results, /terminal-exams, /terminal-admit, /board-results, /marks, /omr-evaluation, /dues, /due-fees, /fees, /deposit-fund, /daily-cashbook, /rooms, /attendance, /behavior, /illness, /problems, /notices, /routines, /teachers, /teacher-attendance, /library, /kanyashree, /audit-log, /system-admin',
        },
        label: { type: 'STRING', description: 'Human-readable name of the page' },
      },
      required: ['path', 'label'],
    },
  },
  {
    name: 'find_student',
    description: 'Search for students by registration number, name, mobile, or address/location (district, police station, village, post office like Kolkata, Nakashipara, Burdwan) and open /students.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Student registration number, name, or address/place name' },
      },
      required: ['query'],
    },
  },
  {
    name: 'find_student_and_documents',
    description: 'Check uploaded/missing documents ONLY when the user explicitly asks for documents, photos, aadhaar, or certificates of a student.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Student registration number or name' },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_students_at_home',
    description: 'List students who are currently at home / outside campus on a gate pass (not yet returned).',
    parameters: {
      type: 'OBJECT',
      properties: {
        class_name: { type: 'STRING', description: 'Optional class filter such as V, VI, X, XI-Sc.' },
      },
    },
  },
  {
    name: 'get_terminal_exam_results',
    description: 'Find a terminal exam result for a class and term (e.g. Class V 2nd Term) and open Print Terminal Result.',
    parameters: {
      type: 'OBJECT',
      properties: {
        class_name: { type: 'STRING', description: 'Class name like V, VI, VII, VIII, IX, X, XI-Sc., XII-Sc.' },
        exam_keyword: { type: 'STRING', description: 'Exam keyword like 1st, 2nd, 3rd, annual, term' },
      },
      required: ['class_name'],
    },
  },
  {
    name: 'get_student_dues_summary',
    description: 'Check pending monthly or SDF dues/fees for a student by registration number or name.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Student registration number or name' },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_class_routine',
    description: 'Get today or latest class/teacher routine and open the Routines page.',
    parameters: {
      type: 'OBJECT',
      properties: {
        class_name: { type: 'STRING', description: 'Optional class name like V, VI, X, XI-Sc.' },
      },
    },
  },
  {
    name: 'get_staff_activity_today',
    description: 'Check what work a staff member or admin (e.g. Noorsaba) did today from the audit log.',
    parameters: {
      type: 'OBJECT',
      properties: {
        staff_name: { type: 'STRING', description: 'Staff or admin name or login_id (optional)' },
      },
    },
  },
  {
    name: 'get_today_fee_collection',
    description: 'Check how much fee / deposit / receipt was collected today and open Daily Cashbook or Fees.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'get_new_students_today',
    description: 'Count and list students newly entered or admitted on today or a specific date (checks both admission_date and created_at).',
    parameters: {
      type: 'OBJECT',
      properties: {
        date: { type: 'STRING', description: 'Optional date in YYYY-MM-DD or DD-MM-YYYY format (defaults to today)' },
      },
    },
  },
  {
    name: 'get_student_exam_result',
    description: 'Check an individual student exam result / marks (terminal exam or board exam) by student name or registration number.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Student name or registration number (e.g. Abida, 37213)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_student_count_by_session',
    description: 'Count total active students (overall or for a specific session like 2026-2026 or 2027-2027, or a specific class).',
    parameters: {
      type: 'OBJECT',
      properties: {
        session: { type: 'STRING', description: 'Optional session like 2027-2027, 2026-2026, or 2027' },
        class_name: { type: 'STRING', description: 'Optional class name like V, VI, IX, XI-Sc.' },
      },
    },
  },
];

async function executeTool(name, args = {}) {
  switch (name) {
    case 'open_page': {
      const path = String(args.path || '/superadmin').startsWith('/') ? String(args.path) : `/${args.path}`;
      return {
        navigateTo: path,
        result: { opened: path, label: args.label || path },
      };
    }

    case 'find_student': {
      const q = String(args.query || '').trim();
      const likeQ = `%${q}%`;
      const stuRes = await pool.query(
        `SELECT id, registration_no, student_name, class_name, roll_no, mobile_number, guardian_mobile,
                father_name, mother_name, guardian_name, is_active,
                COALESCE(NULLIF(present_district, ''), NULLIF(permanent_district, ''), district) AS district,
                COALESCE(NULLIF(present_police_station, ''), NULLIF(permanent_police_station, ''), police_station) AS police_station,
                COALESCE(NULLIF(present_village, ''), NULLIF(permanent_village, ''), village) AS village
         FROM students
         WHERE registration_no ILIKE $1
            OR student_name ILIKE $2
            OR father_name ILIKE $2
            OR mother_name ILIKE $2
            OR guardian_name ILIKE $2
            OR mobile_number ILIKE $2
            OR whatsapp_number ILIKE $2
            OR guardian_mobile ILIKE $2
            OR father_mobile ILIKE $2
            OR mother_mobile ILIKE $2
            OR address ILIKE $2
            OR village ILIKE $2
            OR post_office ILIKE $2
            OR police_station ILIKE $2
            OR district ILIKE $2
            OR present_village ILIKE $2
            OR present_post_office ILIKE $2
            OR present_police_station ILIKE $2
            OR present_district ILIKE $2
            OR permanent_village ILIKE $2
            OR permanent_post_office ILIKE $2
            OR permanent_police_station ILIKE $2
            OR permanent_district ILIKE $2
         ORDER BY is_active DESC, id DESC
         LIMIT 20`,
        [q, likeQ]
      );
      if (!stuRes.rowCount) {
        return { navigateTo: `/students?search=${encodeURIComponent(q)}`, result: { found: false, query: q } };
      }
      const student = stuRes.rows[0];
      const isSingleReg = stuRes.rowCount === 1 || String(student.registration_no || '').toLowerCase() === q.toLowerCase();
      return {
        navigateTo: `/students?search=${encodeURIComponent(isSingleReg ? (student.registration_no || q) : q)}`,
        result: {
          found: true,
          count: stuRes.rowCount,
          student,
          matches: stuRes.rows,
        },
      };
    }

    case 'find_student_and_documents': {
      const q = String(args.query || '').trim();
      const stuRes = await pool.query(
        `SELECT id, registration_no, student_name, class_name, roll_no, is_active
         FROM students
         WHERE registration_no ILIKE $1 OR student_name ILIKE $2
         ORDER BY is_active DESC, id DESC
         LIMIT 5`,
        [q, `%${q}%`]
      );
      if (!stuRes.rowCount) {
        return { navigateTo: '/documents', result: { found: false, query: q } };
      }
      const student = stuRes.rows[0];
      let docs = [];
      try {
        const docRes = await pool.query(
          `SELECT doc_type, file_url, updated_at
           FROM student_documents
           WHERE student_id = $1
           ORDER BY updated_at DESC`,
          [student.id]
        );
        docs = docRes.rows;
      } catch {
        // Fallback if student_documents schema differs
      }
      return {
        navigateTo: `/documents?search=${encodeURIComponent(student.registration_no)}`,
        result: {
          found: true,
          student,
          uploaded_documents: docs.map((d) => d.doc_type),
          total_uploaded: docs.length,
        },
      };
    }

    case 'get_students_at_home': {
      const cls = String(args.class_name || '').trim();
      const params = [];
      let classFilter = '';
      if (cls) {
        params.push(cls);
        classFilter = `AND regexp_replace(lower(trim(st.class_name)), '^class\\s*[-:]?\\s*', '') = regexp_replace(lower(trim($1)), '^class\\s*[-:]?\\s*', '')`;
      }
      const gpRes = await pool.query(
        `SELECT st.registration_no, st.student_name, st.class_name,
                to_char(gp.departure_at, 'DD-MM-YYYY HH12:MI AM') AS departure,
                to_char(gp.expected_return_at, 'DD-MM-YYYY') AS expected_return,
                gp.status
         FROM gate_passes gp
         JOIN students st ON st.id = gp.student_id
         WHERE gp.returned_at IS NULL
           AND gp.status IN ('pending', 'issued', 'out', 'approved')
           ${classFilter}
         ORDER BY gp.departure_at DESC NULLS LAST, gp.id DESC
         LIMIT 30`,
        params
      );
      return {
        navigateTo: '/gate-pass',
        result: {
          count: gpRes.rowCount,
          students: gpRes.rows,
        },
      };
    }

    case 'get_terminal_exam_results': {
      const cls = String(args.class_name || '').trim();
      const kw = String(args.exam_keyword || '').trim();
      const params = [cls];
      let kwFilter = '';
      if (kw) {
        params.push(`%${kw}%`);
        kwFilter = `AND exam_name ILIKE $2`;
      }
      const exRes = await pool.query(
        `SELECT id, exam_name, class_name, session_name, status
         FROM terminal_exams
         WHERE regexp_replace(lower(trim(class_name)), '^class\\s*[-:]?\\s*', '') = regexp_replace(lower(trim($1)), '^class\\s*[-:]?\\s*', '')
           ${kwFilter}
         ORDER BY created_at DESC
         LIMIT 5`,
        params
      );
      const first = exRes.rows[0] || null;
      return {
        navigateTo: first ? `/class-results?examId=${first.id}` : '/class-results',
        result: {
          found: exRes.rowCount > 0,
          exams: exRes.rows,
        },
      };
    }

    case 'get_student_dues_summary': {
      const q = String(args.query || '').trim();
      const stuRes = await pool.query(
        `SELECT id, registration_no, student_name, class_name
         FROM students
         WHERE registration_no ILIKE $1 OR student_name ILIKE $2
         ORDER BY is_active DESC, id DESC
         LIMIT 3`,
        [q, `%${q}%`]
      );
      if (!stuRes.rowCount) {
        return { navigateTo: '/due-fees', result: { found: false, query: q } };
      }
      const st = stuRes.rows[0];
      const dueRes = await pool.query(
        `SELECT due_title, amount, to_char(due_date, 'DD-MM-YYYY') AS due_date
         FROM student_dues
         WHERE student_id = $1 AND status = 'due' AND amount > 0
         ORDER BY due_date NULLS LAST, id DESC
         LIMIT 20`,
        [st.id]
      );
      const totalDue = dueRes.rows.reduce((sum, d) => sum + Number(d.amount || 0), 0);
      return {
        navigateTo: '/due-fees',
        result: {
          found: true,
          student: st,
          total_due: totalDue,
          dues: dueRes.rows,
        },
      };
    }

    case 'get_class_routine': {
      const rRes = await pool.query(
        `SELECT id, title, to_char(routine_date, 'DD-MM-YYYY') AS routine_date
         FROM routines
         ORDER BY routine_date DESC NULLS LAST, published_at DESC
         LIMIT 5`
      );
      return {
        navigateTo: '/routines',
        result: {
          requested_class: args.class_name || '',
          latest_routines: rRes.rows,
        },
      };
    }

    case 'get_staff_activity_today': {
      const staff = String(args.staff_name || '').trim();
      const params = [];
      let staffFilter = '';
      if (staff) {
        params.push(`%${staff}%`);
        staffFilter = `AND (u.full_name ILIKE $1 OR u.login_id ILIKE $1)`;
      }
      const actRes = await pool.query(
        `SELECT a.method, a.path, a.details,
                to_char(a.created_at AT TIME ZONE 'Asia/Kolkata', 'HH12:MI AM') AS time_ist,
                u.full_name, u.login_id
         FROM admin_audit_logs a
         LEFT JOIN users u ON u.id = a.user_id
         WHERE (a.created_at AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
           ${staffFilter}
         ORDER BY a.created_at DESC
         LIMIT 25`,
        params
      );
      return {
        navigateTo: '/audit-log',
        result: {
          staff_query: staff || 'All',
          count: actRes.rowCount,
          activities: actRes.rows,
        },
      };
    }

    case 'get_today_fee_collection': {
      let depositTotal = 0;
      let depositCount = 0;
      let cashbookTotal = 0;
      try {
        const depRes = await pool.query(
          `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(amount), 0)::numeric(12,2) AS total
           FROM student_deposit_transactions
           WHERE transaction_type = 'deposit'
             AND transaction_date::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date`
        );
        depositTotal = Number(depRes.rows[0]?.total || 0);
        depositCount = Number(depRes.rows[0]?.cnt || 0);
      } catch {
        // ignore if table differs
      }
      try {
        const cbRes = await pool.query(
          `SELECT COALESCE(SUM(amount), 0)::numeric(12,2) AS total
           FROM daily_cash_book_entries
           WHERE entry_type IN ('receipt', 'credit', 'income')
             AND entry_date::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date`
        );
        cashbookTotal = Number(cbRes.rows[0]?.total || 0);
      } catch {
        // ignore if table differs
      }
      return {
        navigateTo: '/daily-cashbook',
        result: {
          deposit_count_today: depositCount,
          deposit_total_today: depositTotal,
          cashbook_receipt_today: cashbookTotal,
        },
      };
    }

    case 'get_new_students_today': {
      let targetIso = null;
      const rawDate = String(args.date || '').trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
        targetIso = rawDate;
      } else {
        const dmy = rawDate.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
        if (dmy) {
          const dd = dmy[1].padStart(2, '0');
          const mm = dmy[2].padStart(2, '0');
          const yy = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
          targetIso = `${yy}-${mm}-${dd}`;
        }
      }

      const stuRes = targetIso
        ? await pool.query(
          `SELECT registration_no, student_name, class_name,
                    to_char(admission_date, 'DD-MM-YYYY') AS admission_date,
                    to_char(created_at AT TIME ZONE 'Asia/Kolkata', 'DD-MM-YYYY HH12:MI AM') AS entry_time
             FROM students
             WHERE admission_date::date = $1::date
                OR (created_at AT TIME ZONE 'Asia/Kolkata')::date = $1::date
             ORDER BY created_at DESC
             LIMIT 30`,
          [targetIso]
        )
        : await pool.query(
          `SELECT registration_no, student_name, class_name,
                    to_char(admission_date, 'DD-MM-YYYY') AS admission_date,
                    to_char(created_at AT TIME ZONE 'Asia/Kolkata', 'DD-MM-YYYY HH12:MI AM') AS entry_time
             FROM students
             WHERE admission_date::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
                OR (created_at AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
             ORDER BY created_at DESC
             LIMIT 30`
        );

      return {
        navigateTo: '/students',
        result: {
          date_checked: targetIso || 'today',
          count: stuRes.rowCount,
          students: stuRes.rows,
        },
      };
    }

    case 'get_student_exam_result': {
      const q = String(args.query || '').trim();
      const stuRes = await pool.query(
        `SELECT id, registration_no, student_name, class_name, roll_no
         FROM students
         WHERE registration_no ILIKE $1 OR student_name ILIKE $2
         ORDER BY is_active DESC, id DESC
         LIMIT 3`,
        [q, `%${q}%`]
      );
      if (!stuRes.rowCount) {
        return { navigateTo: '/class-results', result: { found: false, query: q } };
      }
      const st = stuRes.rows[0];
      const termRes = await pool.query(
        `SELECT te.exam_name, te.class_name, s.subject_name, tes.full_marks, tm.obtained_marks, tm.remarks
         FROM terminal_marks tm
         JOIN terminal_exam_subjects tes ON tes.id = tm.exam_subject_id
         JOIN terminal_exams te ON te.id = tes.terminal_exam_id
         JOIN subjects s ON s.id = tes.subject_id
         WHERE tm.student_id = $1
         ORDER BY te.created_at DESC, s.subject_name
         LIMIT 30`,
        [st.id]
      );
      let boardRows = [];
      try {
        const bRes = await pool.query(
          `SELECT b.exam_title, e.roll_no, e.grand_total, e.result_status, e.subjects_json
           FROM board_result_entries e
           JOIN board_result_batches b ON b.id = e.batch_id
           WHERE e.aam_reg = $1 OR e.student_name ILIKE $2
           ORDER BY b.updated_at DESC
           LIMIT 3`,
          [st.registration_no, `%${st.student_name}%`]
        );
        boardRows = bRes.rows;
      } catch {
        // table may not exist yet
      }
      return {
        navigateTo: '/class-results',
        result: {
          found: true,
          student: st,
          terminal_marks: termRes.rows,
          board_results: boardRows,
        },
      };
    }

    case 'get_student_count_by_session': {
      const rawSess = String(args.session || '').trim();
      const cls = String(args.class_name || '').trim();
      const where = ['is_active = TRUE'];
      const params = [];
      if (rawSess) {
        const years = rawSess.match(/\d{4}/g);
        if (years && years.length >= 2) {
          params.push(Number(years[0]), Number(years[1]));
          where.push(`session_from = $${params.length - 1} AND session_to = $${params.length}`);
        } else if (years && years.length === 1) {
          params.push(Number(years[0]));
          where.push(`(session_from = $${params.length} OR session_to = $${params.length})`);
        }
      }
      if (cls) {
        params.push(cls);
        where.push(`regexp_replace(lower(trim(class_name)), '^class\\s*[-:]?\\s*', '') = regexp_replace(lower(trim($${params.length})), '^class\\s*[-:]?\\s*', '')`);
      }
      const whereSql = where.join(' AND ');
      const totalRes = await pool.query(`SELECT COUNT(*)::int AS total FROM students WHERE ${whereSql}`, params);
      const classRes = await pool.query(
        `SELECT class_name, COUNT(*)::int AS total FROM students WHERE ${whereSql} GROUP BY class_name ORDER BY class_name`,
        params
      );
      const listRes = await pool.query(
        `SELECT registration_no, student_name, class_name, roll_no, session_from, session_to, mobile_number
         FROM students
         WHERE ${whereSql}
         ORDER BY class_name, student_name
         LIMIT 25`,
        params
      );
      const total = totalRes.rows[0]?.total || 0;
      const singleReg = total === 1 && listRes.rows[0]?.registration_no ? listRes.rows[0].registration_no : '';
      const navParams = new URLSearchParams();
      navParams.set('status', 'active');
      if (singleReg) {
        navParams.set('search', singleReg);
      } else {
        const matchedClass = listRes.rows[0]?.class_name || cls;
        if (cls && matchedClass) navParams.set('className', matchedClass);
      }
      return {
        navigateTo: `/students?${navParams.toString()}`,
        result: {
          session: rawSess || 'All Active',
          class_name: cls || 'All',
          total_students: total,
          class_breakdown: classRes.rows,
          students: listRes.rows,
        },
      };
    }

    default:
      return { navigateTo: null, result: { error: `Unknown tool: ${name}` } };
  }
}

router.post('/chat', auth, allow('super_admin', 'admin'), asyncHandler(async (req, res) => {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  const hfToken = String(process.env.HF_TOKEN || process.env.HUGGINGFACE_API_KEY || '').trim();
  if (!apiKey && !hfToken) {
    return res.status(503).json({
      success: false,
      message: 'GEMINI_API_KEY (or HF_TOKEN) is not configured in backend .env',
    });
  }

  const message = String(req.body?.message || '').trim();
  if (!message) {
    return res.status(400).json({ success: false, message: 'Message is required' });
  }

  // Instant fast-path for pure registration numbers (avoids Gemini latency/503)
  if (/^\d{3,8}$/.test(message)) {
    const toolOutcome = await executeTool('find_student', { query: message });
    const st = toolOutcome.result?.student;
    const reply = st
      ? `${st.student_name} (Reg: ${st.registration_no}, Class: ${st.class_name}${st.is_active ? '' : ', Inactive'})`
      : `"${message}" নম্বরে কোনো ছাত্রী পাওয়া যায়নি।`;
    return res.json({
      success: true,
      reply,
      navigateTo: toolOutcome.navigateTo,
      tool: 'find_student',
      data: toolOutcome.result,
    });
  }

  const systemInstruction = {
    parts: [
      {
        text: `You are the smart AI assistant for Al-Ameen Mission Academy, Memari.
The user speaks Bengali, Banglish (Romanized Bengali), or English.
Always use the provided tools to look up real database records or open the requested page/menu.
Reply concisely in the same language style the user used (e.g. Bengali/Banglish or English).
If you find students, list up to 8 clearly with Reg No and Class; if more exist, mention the total count and that the page is being opened.`,
      },
    ],
  };

  const contents = [{ role: 'user', parts: [{ text: message }] }];

  let firstResp;
  let geminiErr = null;
  if (apiKey) {
    try {
      firstResp = await callGemini(apiKey, {
        systemInstruction,
        contents,
        tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
      });
    } catch (err) {
      geminiErr = err;
    }
  }

  // Fallback to HuggingFace Qwen/Qwen2.5-72B-Instruct if Gemini failed or key missing
  if (!firstResp && hfToken) {
    const hfMessages = [
      { role: 'system', content: systemInstruction.parts[0].text },
      { role: 'user', content: message },
    ];
    const hfTools = toOpenAiTools();
    const hfResp = await callHuggingFace(hfToken, hfMessages, hfTools);
    const hfMsg = hfResp.data?.choices?.[0]?.message || {};
    const toolCall = hfMsg.tool_calls?.[0];
    if (!toolCall) {
      return res.json({
        success: true,
        reply: String(hfMsg.content || 'আমি বুঝতে পারিনি, আবার বলুন।').trim(),
        navigateTo: null,
        provider: HF_MODEL,
      });
    }
    const fnName = toolCall.function?.name;
    let fnArgs = {};
    try {
      fnArgs = JSON.parse(toolCall.function?.arguments || '{}');
    } catch {}
    const toolOutcome = await executeTool(fnName, fnArgs);
    let hfReply = '';
    try {
      const hfFollowup = await callHuggingFace(hfToken, [
        ...hfMessages,
        hfMsg,
        { role: 'tool', tool_call_id: toolCall.id, content: JSON.stringify(toolOutcome.result) },
      ]);
      hfReply = String(hfFollowup.data?.choices?.[0]?.message?.content || '').trim();
    } catch {}
    if (!hfReply) {
      hfReply = 'পেজ ও ডেটা প্রস্তুত।';
    }
    return res.json({
      success: true,
      reply: hfReply,
      navigateTo: toolOutcome.navigateTo || null,
      tool: fnName,
      provider: HF_MODEL,
      data: toolOutcome.result,
    });
  }

  if (!firstResp) {
    const st = geminiErr?.response?.status;
    if (st === 429) {
      return res.status(429).json({
        success: false,
        message: 'Gemini API ফ্রি লিমিট সাময়িকভাবে পূর্ণ হয়েছে—১৫-২০ সেকেন্ড পর আবার চেষ্টা করুন।',
      });
    }
    if (st === 503) {
      return res.status(503).json({
        success: false,
        message: 'Google AI সার্ভার সাময়িকভাবে ব্যস্ত (503)—কয়েক সেকেন্ড পর আবার চেষ্টা করুন।',
      });
    }
    throw geminiErr || new Error('AI provider unavailable');
  }

  const candidate = firstResp.data?.candidates?.[0];
  const parts = candidate?.content?.parts || [];
  const fnCallPart = parts.find((p) => p.functionCall);

  if (!fnCallPart) {
    const textReply = parts.map((p) => p.text || '').join('').trim() || 'আমি বুঝতে পারিনি, আবার বলুন।';
    return res.json({ success: true, reply: textReply, navigateTo: null });
  }

  const { name, args } = fnCallPart.functionCall;
  const toolOutcome = await executeTool(name, args || {});

  // Send tool response back to Gemini for a clean human summary (with graceful fallback on 429)
  const secondContents = [
    ...contents,
    { role: 'model', parts: [fnCallPart] },
    {
      role: 'user',
      parts: [
        {
          functionResponse: {
            name,
            response: toolOutcome.result,
          },
        },
      ],
    },
  ];

  let finalReply = '';
  try {
    const secondResp = await callGemini(apiKey, {
      systemInstruction,
      contents: secondContents,
      tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
    });
    const finalParts = secondResp.data?.candidates?.[0]?.content?.parts || [];
    finalReply = finalParts.map((p) => p.text || '').join('').trim();
  } catch {
    // Fallback summary if 2nd Gemini call hits rate limit
    const resObj = toolOutcome.result || {};
    if (resObj.label || resObj.opened) {
      finalReply = `${resObj.label || resObj.opened} পেজ খোলা হচ্ছে।`;
    } else if (typeof resObj.total_students === 'number') {
      finalReply = `মোট ${resObj.total_students} জন ছাত্র/ছাত্রী পাওয়া গেছে।`;
    } else if (typeof resObj.count === 'number') {
      finalReply = `মোট ${resObj.count} টি রেকর্ড পাওয়া গেছে।`;
    } else {
      finalReply = 'পেজ ও ডেটা প্রস্তুত।';
    }
  }
  if (!finalReply) finalReply = 'পেজ ও ডেটা প্রস্তুত।';

  res.json({
    success: true,
    reply: finalReply,
    navigateTo: toolOutcome.navigateTo || null,
    tool: name,
    data: toolOutcome.result,
  });
}));

module.exports = router;
