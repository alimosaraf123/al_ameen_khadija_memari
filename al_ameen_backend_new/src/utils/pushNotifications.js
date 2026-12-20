const pool = require('../db');

const EXPO_PUSH_BATCH_SIZE = 100;

async function sendExpoPushMessages(messages) {
  const validMessages = (messages || []).filter((m) => m && m.to && /^ExponentPushToken\[.+\]$/.test(String(m.to).trim()));
  if (!validMessages.length) return;

  for (let i = 0; i < validMessages.length; i += EXPO_PUSH_BATCH_SIZE) {
    const chunk = validMessages.slice(i, i + EXPO_PUSH_BATCH_SIZE);
    try {
      const response = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(chunk),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        console.error(`[PUSH] Expo returned ${response.status}:`, text);
        continue;
      }
      const payload = await response.json().catch(() => null);
      const tickets = Array.isArray(payload?.data) ? payload.data : [];
      const staleTokens = [];
      tickets.forEach((ticket, idx) => {
        if (ticket?.status === 'error') {
          const token = chunk[idx]?.to;
          console.warn('[PUSH] Ticket error:', ticket?.message, ticket?.details?.error || '', token);
          if (ticket?.details?.error === 'DeviceNotRegistered' && token) {
            staleTokens.push(token);
          }
        }
      });
      if (staleTokens.length) {
        await pool.query(
          'UPDATE push_tokens SET is_active = FALSE, updated_at = NOW() WHERE expo_push_token = ANY($1::text[])',
          [staleTokens]
        ).catch((err) => console.warn('[PUSH] Failed to deactivate stale tokens:', err.message));
      }
    } catch (err) {
      console.error('[PUSH] Batch send failed:', err.message);
    }
  }
}

async function sendPushForNotice(noticeId) {
  const result = await pool.query(`SELECT DISTINCT pt.expo_push_token,u.role,n.title,n.notice_text,n.notice_type,
    COALESCE((
      SELECT COUNT(*)::int 
      FROM notices un 
      WHERE un.is_active=TRUE 
        AND NOT EXISTS(SELECT 1 FROM notification_reads nr WHERE nr.notice_id=un.id AND nr.user_id=u.id)
    ), 1) AS unread_count
    FROM notices n JOIN notice_targets nt ON nt.notice_id=n.id JOIN push_tokens pt ON pt.is_active=TRUE
    JOIN users u ON u.id=pt.user_id AND u.is_active=TRUE WHERE n.id=$1 AND (
      nt.target_type='all' OR (nt.target_type='role' AND nt.target_value=u.role) OR
      (nt.target_type='class' AND u.role='guardian' AND EXISTS(SELECT 1 FROM guardian_profiles gp JOIN student_guardians sg ON sg.guardian_id=gp.id JOIN students s ON s.id=sg.student_id WHERE gp.user_id=u.id AND s.is_active=TRUE AND s.class_name=nt.target_value)) OR
      (nt.target_type='class_session' AND u.role='guardian' AND EXISTS(
        SELECT 1 FROM guardian_profiles gp
        JOIN student_guardians sg ON sg.guardian_id=gp.id
        JOIN students s ON s.id=sg.student_id
        WHERE gp.user_id=u.id
          AND s.is_active=TRUE
          AND regexp_replace(lower(trim(s.class_name)), '^class\\s*[-:]?\\s*', '') = regexp_replace(lower(trim(split_part(nt.target_value, '|', 1))), '^class\\s*[-:]?\\s*', '')
          AND (
            trim(split_part(nt.target_value, '|', 2)) = ''
            OR (s.session_from::text || '-' || s.session_to::text) = trim(split_part(nt.target_value, '|', 2))
            OR s.session_from::text = trim(split_part(nt.target_value, '|', 2))
            OR s.session_to::text = trim(split_part(nt.target_value, '|', 2))
          )
      )) OR
      (nt.target_type='student' AND EXISTS(SELECT 1 FROM guardian_profiles gp JOIN student_guardians sg ON sg.guardian_id=gp.id WHERE gp.user_id=u.id AND sg.student_id::text=nt.target_value))
    )`, [noticeId]);
  await sendExpoPushMessages(result.rows.map(row => ({
    to: row.expo_push_token,
    title: row.notice_type === 'result' ? 'Result Published' : row.title || 'New Notice',
    body: row.notice_text || row.title || 'You have a new update.',
    sound: 'default',
    badge: Math.max(1, Number(row.unread_count || 1)),
    priority: 'high',
    channelId: 'default',
    data: { type: row.notice_type === 'result' ? 'result' : 'notice', noticeId: String(noticeId), role: row.role },
  })));
}

async function sendPushForRoutine({ group, date }) {
  const result = await pool.query(`
    SELECT DISTINCT pt.expo_push_token, u.role
    FROM push_tokens pt
    JOIN users u ON u.id = pt.user_id AND u.is_active = TRUE
    WHERE pt.is_active = TRUE AND u.role = 'teacher'
  `);
  if (!result.rows.length) return;
  const groupLabel = group === 'xi_xii' ? 'Class XI-XII' : group === 'coaching' ? 'Coaching' : 'Class V-X';
  const formattedDate = date ? String(date).slice(0, 10) : 'Upcoming';
  await sendExpoPushMessages(result.rows.map(row => ({
    to: row.expo_push_token,
    title: `New Routine Published — ${groupLabel}`,
    body: `Routine for ${formattedDate} has been published. Please check your schedule in the Teacher App.`,
    sound: 'default',
    badge: 1,
    priority: 'high',
    channelId: 'default',
    data: { type: 'routine', role: 'teacher', date, group },
  })));
}

module.exports = { sendPushForNotice, sendPushForRoutine, sendExpoPushMessages };
