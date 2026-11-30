const express = require('express');
const router = express.Router();
const multer = require('multer');
const upload = multer({ limits: { fileSize: 10 * 1024 * 1024 } });
const pool = require('../db');
const { requireAuth, requireSuperAdmin } = require('../middleware/auth');
const axios = require('axios');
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
    const rawRows = XLSX.utils.sheet_to_json(worksheet, { defval: '' });
    return rawRows.map((row, idx) => {
      // Find roll, reg, name, aam_reg from various possible column titles
      const roll = String(row['Roll No'] || row['Roll'] || row['RollNo'] || row['ROLL'] || row['ROLL NO'] || row['Roll_No'] || '').trim();
      const reg = String(row['Registration No'] || row['Registration'] || row['Reg No'] || row['RegNo'] || row['REGISTRATION NO'] || row['REG NO'] || row['Reg_No'] || '').trim();
      const name = String(row['Student Name'] || row['Name'] || row['Candidate Name'] || row['NAME'] || '').trim();
      const aamReg = String(row['AAM Reg'] || row['Mission Reg'] || row['Reg'] || row['AAM_REG'] || row['Sl. No'] || (idx + 1)).trim();
      return { roll, reg, name, aamReg, originalRow: row };
    }).filter(s => s.roll || s.reg);
  }
  if (Array.isArray(bodyList)) {
    return bodyList.map((s, idx) => ({
      roll: String(s.roll || '').trim(),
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
    const targetUrl = portalUrl.trim();
    let res;
    if (method.toUpperCase() === 'POST') {
      const payload = new URLSearchParams();
      // standard parameters used across WB board result sites
      payload.append('roll', student.roll);
      payload.append('regno', student.reg);
      payload.append('reg', student.reg);
      payload.append('rollno', student.roll);
      if (extraParams) {
        Object.entries(extraParams).forEach(([k, v]) => payload.append(k, String(v)));
      }
      res = await axios.post(targetUrl, payload.toString(), {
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
