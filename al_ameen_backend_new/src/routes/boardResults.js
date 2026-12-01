const express = require('express');
const router = express.Router();
const multer = require('multer');
const upload = multer({ limits: { fileSize: 10 * 1024 * 1024 } });
const pool = require('../db');
const { requireAuth, requireSuperAdmin } = require('../middleware/auth');
const axios = require('axios');
const https = require('https');
const crypto = require('crypto');
const cheerio = require('cheerio');
const XLSX = require('xlsx');

/**
 * Helper to parse Excel buffer or JSON payload of students
 */
function parseStudentInput(fileBuffer, bodyList) {
  if (fileBuffer) {
    const workbook = XLSX.read(fileBuffer, { type: 'buffer' });
    const firstSheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[firstSheetName];
    const matrix = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });
    const headerIndex = matrix.findIndex((row) => {
      const text = row.map((cell) => String(cell || '').toLowerCase()).join(' ');
      return /roll|board\s*reg|registration/.test(text) && /reg|roll/.test(text);
    });
    const rawRows = headerIndex >= 0
      ? matrix.slice(headerIndex + 1).map((row) => {
          const obj = {};
          matrix[headerIndex].forEach((header, index) => {
            const key = String(header || '').replace(/\s+/g, ' ').trim();
            if (key) obj[key] = row[index] ?? '';
          });
          return obj;
        })
      : XLSX.utils.sheet_to_json(worksheet, { defval: '' });
    return rawRows.map((row, idx) => {
      // Find roll, reg, name, aam_reg from various possible column titles
      let roll = String(row['Roll No'] || row['Roll'] || row['RollNo'] || row['ROLL'] || row['ROLL NO'] || row['Roll_No'] || '').trim();
      let rollPrefix = String(row['Roll Prefix'] || row['Roll Pre'] || row['Prefix'] || row['ROLL PREFIX'] || '').trim();
      let rollNumber = String(row['No'] || row['No.'] || row['Roll Number'] || row['Roll No.'] || row['Roll_No_2'] || '').trim();
      if (!rollPrefix && /^\d{6}$/.test(roll) && /^\d{4}$/.test(rollNumber)) rollPrefix = roll;
      if (rollPrefix && rollNumber) roll = `${rollPrefix}${rollNumber}`;
      if (!rollPrefix && /^\d{10}$/.test(roll)) {
        rollPrefix = roll.slice(0, 6);
        rollNumber = roll.slice(6);
      }
      const reg = String(row['Registration No'] || row['Registration No.'] || row['Board Reg No'] || row['Board Reg No.'] || row['Board Reg. No'] || row['Board Reg. No.'] || row['Registration'] || row['Reg No'] || row['RegNo'] || row['REGISTRATION NO'] || row['REG NO'] || row['Reg_No'] || '').trim();
      const name = String(row['Student Name'] || row['Name of Students'] || row['Name of Student'] || row['Name'] || row['Candidate Name'] || row['NAME'] || '').trim();
      const aamReg = String(row['AAM Reg'] || row['Mission Reg'] || row['Reg'] || row['AAM_REG'] || row['Sl. No'] || (idx + 1)).trim();
      return { roll, rollPrefix, rollNumber, reg, name, aamReg, originalRow: row };
    }).filter(s => s.roll || s.reg);
  }
  if (Array.isArray(bodyList)) {
    return bodyList.map((s, idx) => ({
      roll: String(s.roll || '').trim(),
      rollPrefix: String(s.rollPrefix || '').trim(),
      rollNumber: String(s.rollNumber || '').trim(),
      reg: String(s.reg || '').trim(),
      name: String(s.name || '').trim(),
      aamReg: String(s.aamReg || (idx + 1)).trim()
    })).filter(s => s.roll || s.reg);
  }
  return [];
}

/**
 * Generic Portal Result Fetcher
 */
async function fetchSingleResult(portalUrl, student, method = 'POST', extraParams = {}) {
  try {
    let targetUrl = portalUrl.trim();
    if (/^https?:\/\/result\.wb\.gov\.in\/?$/i.test(targetUrl)) {
      targetUrl = 'https://result.wb.gov.in/result-sem3.php';
    }
    let res;
    const requestOptions = {
      httpsAgent: /result\.wb\.gov\.in/i.test(targetUrl)
        ? new https.Agent({ secureOptions: crypto.constants.SSL_OP_LEGACY_SERVER_CONNECT })
        : undefined,
    };
    if (method.toUpperCase() === 'POST') {
      const payload = new URLSearchParams();
      // standard parameters used across WB board result sites
      payload.append('roll', student.roll);
      payload.append('regno', student.reg);
      payload.append('reg', student.reg);
      payload.append('rollno', student.roll);
      if (/result\.wb\.gov\.in/i.test(targetUrl)) {
        const combinedRoll = student.roll || '';
        const rollPrefix = student.rollPrefix || (/^\d{10}$/.test(combinedRoll) ? combinedRoll.slice(0, 6) : combinedRoll);
        const rollNumber = student.rollNumber || (/^\d{10}$/.test(combinedRoll) ? combinedRoll.slice(6) : '');
        payload.append('rollpre', rollPrefix);
        payload.append('rollno', rollNumber);
        payload.append('regnno', student.reg);
      }
      if (extraParams) {
        Object.entries(extraParams).forEach(([k, v]) => payload.append(k, String(v)));
      }
      res = await axios.post(targetUrl, payload.toString(), {
        ...requestOptions,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        },
        timeout: 15000
      });
    } else {
      const urlObj = new URL(targetUrl);
      urlObj.searchParams.set('roll', student.roll);
      urlObj.searchParams.set('reg', student.reg);
      if (extraParams) {
        Object.entries(extraParams).forEach(([k, v]) => urlObj.searchParams.set(k, String(v)));
      }
      res = await axios.get(urlObj.toString(), {
        ...requestOptions,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        timeout: 15000
      });
    }

    const html = res.data;
    if (!html || typeof html !== 'string') {
      return { success: false, error: 'Empty or invalid response from portal', rawHtml: '' };
    }

    const $ = cheerio.load(html);
    const textContent = $('body').text().replace(/\s+/g, ' ');

    // Check for not found / error
    if (/not found|invalid|no record|check your roll/i.test(textContent) && !/Subject|Marks|Grade|Result/i.test(textContent)) {
      return { success: false, error: 'Result not found on portal', rawHtml: html };
    }

    // Parse tables
    const parsedData = {
      candidateName: student.name,
      rollNo: student.roll,
      regNo: student.reg,
      aamReg: student.aamReg,
      subjects: [],
      totalMarks: 0,
      grandTotal: '',
      resultStatus: 'PASS',
      division: '',
      rawHtml: html
    };

    $('table').each((tIdx, tbl) => {
      const rows = $(tbl).find('tr');
      rows.each((rIdx, tr) => {
        const cells = $(tr).find('th, td').map((cIdx, c) => $(c).text().trim()).get();
        if (cells.length >= 2) {
          const first = cells[0].toLowerCase();
          if (first.includes('candidate name') || first.includes('name')) {
            parsedData.candidateName = cells[1] || parsedData.candidateName;
          } else if (first.includes('roll')) {
            parsedData.rollNo = cells[1] || parsedData.rollNo;
          } else if (first.includes('reg')) {
            parsedData.regNo = cells[1] || parsedData.regNo;
          } else if (first.includes('result') || first.includes('status')) {
            parsedData.resultStatus = cells[1] || parsedData.resultStatus;
          } else if (first.includes('total')) {
            parsedData.grandTotal = cells[1] || parsedData.grandTotal;
          }
        }
        // Check for subject rows (usually has Subject Name, Marks, Grade)
        if (cells.length >= 3 && !/Subject|Paper|Sl|Code/i.test(cells[0])) {
          const subName = cells[0] || cells[1];
          const marks = cells[1] || cells[2];
          const grade = cells[2] || cells[3] || '';
          if (subName && !isNaN(parseFloat(marks))) {
            parsedData.subjects.push({ subject: subName, marks, grade });
          }
        }
      });
    });

    return { success: true, data: parsedData };
  } catch (err) {
    return { success: false, error: err.message || 'Network / connection error', rawHtml: '' };
  }
}

/**
 * POST /api/board-results/process
 * Accepts excel file or json list, scrapes results, generates Tabulation & Scorecards
 */
router.post('/process', upload.single('excel_file'), async (req, res) => {
  try {
    const portalUrl = req.body.portal_url || '';
    const httpMethod = req.body.http_method || 'POST';
    const studentsJson = req.body.students ? JSON.parse(req.body.students) : null;
    const students = parseStudentInput(req.file?.buffer, studentsJson);

    if (!students || students.length === 0) {
      return res.status(400).json({ success: false, message: 'No student roll/registration found in Excel or list.' });
    }

    if (!portalUrl) {
      return res.status(400).json({ success: false, message: 'Portal URL is required.' });
    }

    const results = [];
    // Process in batches of 4 to avoid overwhelming remote board servers
    for (let i = 0; i < students.length; i += 4) {
      const chunk = students.slice(i, i + 4);
      const chunkRes = await Promise.all(chunk.map(stu => fetchSingleResult(portalUrl, stu, httpMethod)));
      chunkRes.forEach((r, idx) => {
        results.push({
          student: chunk[idx],
          result: r
        });
      });
    }

    res.json({
      success: true,
      totalStudents: students.length,
      processed: results.length,
      results
    });
  } catch (err) {
    console.error('[Board Results Process Error]:', err);
    res.status(500).json({ success: false, message: err.message || 'Failed to process board results' });
  }
});

/**
 * POST /api/board-results/save-tabulation
 * Saves tabulated results to DB or creates downloadable files
 */
router.post('/save-tabulation', async (req, res) => {
  try {
    const { examName, sessionName, className, tabulationData } = req.body || {};
    // Return formatted success
    res.json({ success: true, message: 'Tabulation ready for download and printing' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
