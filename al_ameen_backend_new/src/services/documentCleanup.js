const pool = require('../db');
const { deleteCloudinaryUrl, cloudinaryAsset } = require('../utils/cloudStorage');

const CLEANUP_DOC_TYPES = [
  'father_aadhaar',
  'father_voter',
  'mother_voter',
  'mother_aadhaar',
  'passbook',
  'bank_passbook',
  'visitor_photo',
  'visitor_1',
  'visitor_2',
  'visitor_3',
  'birth_certificate',
  'tc',
  'others',
  'others_2',
  'others_3',
];

async function runDocumentCleanup() {
  try {
    const q = await pool.query(
      `SELECT sd.id, sd.file_url, sd.document_type, sd.student_id
       FROM student_documents sd
       JOIN student_exit_records ser ON ser.student_id = sd.student_id
       JOIN students st ON st.id = sd.student_id
       WHERE st.is_active = FALSE
         AND ser.reactivated_at IS NULL
         AND LOWER(sd.document_type) = ANY($1::text[])
         AND (
           (
             LOWER(COALESCE(ser.dropout_reason, '')) LIKE '%pass%out%'
             AND COALESCE(ser.dropout_date, ser.updated_at::date) <= (CURRENT_DATE - INTERVAL '3 years')
           )
           OR (
             LOWER(COALESCE(ser.dropout_reason, '')) NOT LIKE '%pass%out%'
             AND COALESCE(ser.tc_issued_at::date, ser.dropout_date, ser.updated_at::date) <= (CURRENT_DATE - INTERVAL '2 years')
           )
         )`,
      [CLEANUP_DOC_TYPES]
    );

    if (!q.rowCount) return;

    let deletedCount = 0;
    for (const row of q.rows) {
      try {
        if (row.file_url && cloudinaryAsset(row.file_url)) {
          await deleteCloudinaryUrl(row.file_url).catch(() => {});
        }
        await pool.query('DELETE FROM student_documents WHERE id = $1', [row.id]);
        deletedCount++;
      } catch (err) {
        console.warn('[Document Cleanup] Failed deleting doc', row.id, err.message);
      }
    }
    if (deletedCount > 0) {
      console.log(`[Document Cleanup] Auto-deleted ${deletedCount} expired student documents.`);
    }
  } catch (err) {
    console.warn('[Document Cleanup] Query error:', err.message);
  }
}

function startDocumentCleanupScheduler() {
  setTimeout(() => { void runDocumentCleanup(); }, 30 * 1000);
  setInterval(() => { void runDocumentCleanup(); }, 24 * 60 * 60 * 1000);
  console.log('[Document Cleanup] Auto-delete scheduled (Passout: 3y, Dropout/TC: 2y).');
}

module.exports = { startDocumentCleanupScheduler, runDocumentCleanup };
