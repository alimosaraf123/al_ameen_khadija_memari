const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

const pool = require('../db');
const { auth, allow } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const { loginRateLimit, recordFailedLogin, clearFailedLogin } = require('../middleware/security');
const { generateSecret, buildOtpAuthUri, verifyTotp, generateBackupCodes, hashBackupCode } = require('../utils/totp');

const router = express.Router();
const passwordSchemaReady=pool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS password_change_required BOOLEAN NOT NULL DEFAULT FALSE");
const twofaSchemaReady = pool.query(`
  ALTER TABLE users
    ADD COLUMN IF NOT EXISTS twofa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS twofa_secret TEXT,
    ADD COLUMN IF NOT EXISTS twofa_verified BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS twofa_backup_codes JSONB NOT NULL DEFAULT '[]'::jsonb;
  ALTER TABLE users ALTER COLUMN twofa_enabled SET DEFAULT FALSE;
  UPDATE users SET twofa_enabled = FALSE WHERE twofa_verified = FALSE AND twofa_enabled = TRUE;
`).then(() => pool.query(`
  INSERT INTO app_settings(setting_key, setting_value)
  VALUES('global_2fa_enabled', 'true')
  ON CONFLICT(setting_key) DO NOTHING;
`)).catch(() => {});

async function isGlobal2faEnabled() {
  try {
    const r = await pool.query(`SELECT setting_value FROM app_settings WHERE setting_key='global_2fa_enabled' LIMIT 1`);
    if (!r.rowCount) return true;
    return String(r.rows[0].setting_value).trim().toLowerCase() !== 'false';
  } catch {
    return true;
  }
}

const guardianSessionSchemaReady=pool.query(`
  CREATE TABLE IF NOT EXISTS guardian_login_sessions(
    id BIGSERIAL PRIMARY KEY,user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_id VARCHAR(150) NOT NULL,token_jti VARCHAR(100) NOT NULL,is_active BOOLEAN NOT NULL DEFAULT TRUE,
    expires_at TIMESTAMPTZ NOT NULL,last_login_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),logged_out_at TIMESTAMPTZ,
    UNIQUE(user_id,device_id)
  );
  CREATE INDEX IF NOT EXISTS idx_guardian_login_sessions_active ON guardian_login_sessions(user_id,is_active,expires_at);
`);
function normalToken(user){return jwt.sign({userId:user.id,loginId:user.login_id,role:user.role},process.env.JWT_SECRET,{expiresIn:'12h'});}
async function issueToken(user,deviceId){
  if(user.role!=='guardian')return normalToken(user);
  await guardianSessionSchemaReady;
  const device=String(deviceId||'').trim().slice(0,150);
  if(device.length<12){const e=new Error('This phone could not be identified. Please update/reopen the app and try again.');e.status=400;throw e;}
  const c=await pool.connect();
  try{
    await c.query('BEGIN');
    const studentIds=(await c.query(`SELECT sg.student_id FROM guardian_profiles gp JOIN student_guardians sg ON sg.guardian_id=gp.id WHERE gp.user_id=$1 ORDER BY sg.student_id`,[user.id])).rows.map(x=>Number(x.student_id));
    for(const studentId of studentIds){
      await c.query('SELECT pg_advisory_xact_lock($1)',[studentId]);
      const devices=(await c.query(`SELECT DISTINCT gls.device_id FROM student_guardians sg JOIN guardian_profiles gp ON gp.id=sg.guardian_id JOIN guardian_login_sessions gls ON gls.user_id=gp.user_id WHERE sg.student_id=$1 AND gls.is_active=TRUE AND gls.expires_at>NOW()`,[studentId])).rows.map(x=>x.device_id);
      if(!devices.includes(device)&&devices.length>=3){const e=new Error('This student already has active logins on 3 mobile devices. Logout from one device before logging in here.');e.status=409;throw e;}
    }
    const jti=crypto.randomUUID(),expires=new Date(Date.now()+12*60*60*1000);
    await c.query(`INSERT INTO guardian_login_sessions(user_id,device_id,token_jti,is_active,expires_at,last_login_at,logged_out_at) VALUES($1,$2,$3,TRUE,$4,NOW(),NULL) ON CONFLICT(user_id,device_id) DO UPDATE SET token_jti=EXCLUDED.token_jti,is_active=TRUE,expires_at=EXCLUDED.expires_at,last_login_at=NOW(),logged_out_at=NULL`,[user.id,device,jti,expires]);
    await c.query('COMMIT');
    return jwt.sign({userId:user.id,loginId:user.login_id,role:user.role,jti,deviceId:device},process.env.JWT_SECRET,{expiresIn:'12h'});
  }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}


// ========================================
// EMERGENCY UNBLOCK & RESET LOCKOUT
// ========================================
const handleResetLockout = (req, res) => {
  const { clearFailedLogin, resetAllLockouts, getClientIp } = require('../middleware/security');
  clearFailedLogin(req, req.query?.login_id || req.body?.login_id || 'superadmin');
  if (req.query?.all === 'true') {
    resetAllLockouts();
  }
  res.json({
    success: true,
    message: `Lockout successfully reset for IP ${getClientIp(req)}. You can now log in.`
  });
};
router.all('/reset-lockout', handleResetLockout);
router.all('/auth/reset-lockout', handleResetLockout);

// ========================================
// LOGIN WITH PASSWORD
// ========================================

router.post(
  '/login',
  loginRateLimit,
  asyncHandler(async (req, res) => {
    await passwordSchemaReady;
    await twofaSchemaReady;

    const {
      login_id,
      password
    } = req.body || {};

    if (!login_id || !password) {
      return res.status(400).json({
        success: false,
        message: 'User ID and password are required',
      });
    }

    const result = await pool.query(
      `
      SELECT
        u.id,
        u.login_id,
        u.password_hash,
        COALESCE(sp.name, tp.name, gp.guardian_name, u.full_name) AS full_name,
        u.role,
        u.is_active,
        u.twofa_enabled,
        u.twofa_secret,
        u.twofa_verified,
        CASE WHEN u.role = 'guardian' THEN FALSE ELSE u.password_change_required END AS password_change_required,
        COALESCE(u.photo_url, sp.photo_url, tp.photo_url, gp.photo_url) AS photo_url,
        tp.id AS teacher_id,
        tp.staff_id
      FROM users u
      LEFT JOIN service_staff_profiles sp ON sp.user_id = u.id
      LEFT JOIN teachers tp ON tp.user_id = u.id
      LEFT JOIN guardian_profiles gp ON gp.user_id = u.id
      WHERE u.login_id=$1 
         OR u.login_id='office_' || $1 
         OR regexp_replace(u.login_id, '^office_', '')=$1 
         OR u.id IN (SELECT user_id FROM teachers WHERE staff_id=$1)
      LIMIT 1
      `,
      [String(login_id).trim()]
    );

    if (!result.rowCount) {
      const lockInfo = recordFailedLogin(req, login_id);
      if (lockInfo.isBlocked) {
        return res.status(429).json({
          success: false,
          blocked: true,
          remaining_minutes: 15,
          message: 'একই IP থেকে ৫ বার ভুল পাসওয়ার্ড দেওয়ার কারণে এই IPটি ১৫ মিনিটের জন্য ব্লক করা হয়েছে। অনুগ্রহ করে ১৫ মিনিট পর আবার চেষ্টা করুন।'
        });
      }
      return res.status(401).json({
        success: false,
        remaining_attempts: lockInfo.remainingAttempts,
        message: 'This account does not exist.'
      });
    }

    const user = result.rows[0];

    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        message: 'This account is inactive',
      });
    }

    const ok = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!ok) {
      const lockInfo = recordFailedLogin(req, login_id);
      if (lockInfo.isBlocked) {
        return res.status(429).json({
          success: false,
          blocked: true,
          remaining_minutes: 15,
          message: 'একই IP থেকে ৫ বার ভুল পাসওয়ার্ড দেওয়ার কারণে এই IPটি ১৫ মিনিটের জন্য ব্লক করা হয়েছে। অনুগ্রহ করে ১৫ মিনিট পর আবার চেষ্টা করুন।'
        });
      }
      return res.status(401).json({
        success: false,
        remaining_attempts: lockInfo.remainingAttempts,
        message: lockInfo.remainingAttempts > 0
          ? `Wrong password. (${lockInfo.remainingAttempts} attempt(s) remaining before 15-minute lockout)`
          : 'Wrong password. Account/IP blocked for 15 minutes.'
      });
    }

    // Success: clear failed attempts
    clearFailedLogin(req, login_id);

    // Record login audit event
    try {
      const { getClientIp, resolveLocation } = require('../middleware/governance');
      const clientIp = getClientIp(req);
      resolveLocation(req, clientIp).then((locObj) => {
        const ua = String(req.headers['user-agent'] || '');
        const isMobile = /mobile|android|iphone|ipad/i.test(ua);
        const platform = isMobile ? 'Mobile App' : 'Web Browser';
        const details = {
          platform,
          user_agent: ua.slice(0, 100),
          latitude: locObj.latitude,
          longitude: locObj.longitude,
          accuracy: locObj.accuracy,
          maps_url: locObj.maps_url,
          location_source: locObj.source
        };
        return pool.query(
          'INSERT INTO admin_audit_logs(user_id, method, path, status_code, details, ip_address, location) VALUES($1, $2, $3, $4, $5, $6, $7)',
          [user.id, 'POST', '/api/auth/login', 200, JSON.stringify(details), clientIp, locObj.location]
        );
      }).catch(() => {});
    } catch {}

    const global2fa = await isGlobal2faEnabled();
    const needs2fa =
      global2fa &&
      user.role !== 'guardian' &&
      user.role !== 'teacher' &&
      user.twofa_enabled === true &&
      user.twofa_verified === true &&
      Boolean(user.twofa_secret);

    if (needs2fa) {
      const preAuthToken = jwt.sign(
        { userId: user.id, loginId: user.login_id, role: user.role, purpose: '2fa_verify' },
        process.env.JWT_SECRET,
        { expiresIn: '10m' }
      );
      return res.json({
        success: true,
        requires_2fa: true,
        needs_setup: false,
        pre_auth_token: preAuthToken,
        user_preview: {
          login_id: user.login_id,
          full_name: user.full_name,
          role: user.role,
        },
      });
    }

    const token = await issueToken(user, req.body?.device_id || req.headers['x-device-id']);

    res.json({
      success: true,
      token,
      user: {
        id: user.id,
        login_id: user.login_id,
        full_name: user.full_name,
        role: user.role,
        photo_url: user.photo_url || null,
        password_change_required: user.role === 'guardian' ? false : !!user.password_change_required,
        teacher_id: user.teacher_id || null,
        staff_id: user.staff_id || null,
      },
    });

  })
);

router.post(
  '/2fa/verify',
  asyncHandler(async (req, res) => {
    await twofaSchemaReady;
    const { pre_auth_token, code, device_id } = req.body || {};
    if (!pre_auth_token || !code) {
      return res.status(400).json({ success: false, message: 'Verification token and 6-digit code are required.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(String(pre_auth_token), process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ success: false, message: '2FA session expired. Please login again with password.' });
    }
    if (decoded?.purpose !== '2fa_verify' || !decoded?.userId) {
      return res.status(401).json({ success: false, message: 'Invalid 2FA session.' });
    }

    const uRes = await pool.query(
      `SELECT u.id, u.login_id, u.role, u.is_active, u.twofa_secret, u.twofa_verified, u.twofa_backup_codes,
              COALESCE(sp.name, tp.name, gp.guardian_name, u.full_name) AS full_name,
              u.password_change_required,
              COALESCE(u.photo_url, sp.photo_url, tp.photo_url, gp.photo_url) AS photo_url,
              tp.id AS teacher_id, tp.staff_id
       FROM users u
       LEFT JOIN service_staff_profiles sp ON sp.user_id = u.id
       LEFT JOIN teachers tp ON tp.user_id = u.id
       LEFT JOIN guardian_profiles gp ON gp.user_id = u.id
       WHERE u.id = $1 LIMIT 1`,
      [decoded.userId]
    );
    if (!uRes.rowCount || !uRes.rows[0].is_active) {
      return res.status(403).json({ success: false, message: 'Account not found or inactive.' });
    }
    const user = uRes.rows[0];
    const cleanCode = String(code || '').trim();
    const isTotpValid = verifyTotp(user.twofa_secret, cleanCode, 1);

    let usedBackup = false;
    let remainingHashes = Array.isArray(user.twofa_backup_codes) ? user.twofa_backup_codes : [];
    if (!isTotpValid) {
      const candidateHash = hashBackupCode(cleanCode);
      const matchIdx = remainingHashes.indexOf(candidateHash);
      if (matchIdx !== -1 && user.twofa_verified) {
        usedBackup = true;
        remainingHashes = remainingHashes.filter((_, idx) => idx !== matchIdx);
      } else {
        return res.status(401).json({
          success: false,
          message: 'Invalid 6-digit Google Authenticator code (or backup code). Please check and try again.',
        });
      }
    }

    let freshBackupCodes = null;
    if (!user.twofa_verified) {
      const generated = generateBackupCodes(10);
      freshBackupCodes = generated.plain;
      await pool.query(
        'UPDATE users SET twofa_verified=TRUE, twofa_backup_codes=$1::jsonb, updated_at=NOW() WHERE id=$2',
        [JSON.stringify(generated.hashed), user.id]
      );
    } else if (usedBackup) {
      await pool.query(
        'UPDATE users SET twofa_backup_codes=$1::jsonb, updated_at=NOW() WHERE id=$2',
        [JSON.stringify(remainingHashes), user.id]
      );
    }

    const token = await issueToken(user, device_id || req.headers['x-device-id']);
    res.json({
      success: true,
      token,
      backup_codes: freshBackupCodes,
      user: {
        id: user.id,
        login_id: user.login_id,
        full_name: user.full_name,
        role: user.role,
        photo_url: user.photo_url || null,
        password_change_required: user.role === 'guardian' ? false : !!user.password_change_required,
        teacher_id: user.teacher_id || null,
        staff_id: user.staff_id || null,
      },
    });
  })
);

// Self-service 2FA Account Settings endpoints (all roles except guardian & teacher)
router.get('/2fa/status', auth, asyncHandler(async (req, res) => {
  await twofaSchemaReady;
  if (['guardian', 'teacher'].includes(req.user.role)) {
    return res.json({ success: true, available: false, twofa_enabled: false, twofa_verified: false });
  }
  const r = await pool.query('SELECT twofa_enabled, twofa_verified FROM users WHERE id=$1', [req.user.userId]);
  const row = r.rows[0] || {};
  res.json({
    success: true,
    available: true,
    twofa_enabled: Boolean(row.twofa_enabled && row.twofa_verified),
    twofa_verified: Boolean(row.twofa_verified),
  });
}));

router.post('/2fa/setup/start', auth, asyncHandler(async (req, res) => {
  await twofaSchemaReady;
  if (['guardian', 'teacher'].includes(req.user.role)) {
    return res.status(403).json({ success: false, message: '2FA is not available for Guardian or Teacher accounts.' });
  }
  const secret = generateSecret();
  await pool.query(
    'UPDATE users SET twofa_secret=$1, twofa_verified=FALSE, twofa_enabled=FALSE, updated_at=NOW() WHERE id=$2',
    [secret, req.user.userId]
  );
  res.json({
    success: true,
    otpauth_uri: buildOtpAuthUri({ secret, accountName: req.user.loginId || `user-${req.user.userId}`, issuer: 'Al-Ameen Mission' }),
    manual_secret: secret,
  });
}));

router.post('/2fa/setup/confirm', auth, asyncHandler(async (req, res) => {
  await twofaSchemaReady;
  if (['guardian', 'teacher'].includes(req.user.role)) {
    return res.status(403).json({ success: false, message: '2FA is not available for Guardian or Teacher accounts.' });
  }
  const code = String(req.body?.code || '').trim();
  const r = await pool.query('SELECT twofa_secret FROM users WHERE id=$1', [req.user.userId]);
  const secret = r.rows[0]?.twofa_secret;
  if (!secret || !verifyTotp(secret, code, 1)) {
    return res.status(400).json({ success: false, message: 'Invalid 6-digit Google Authenticator code. Please check and try again.' });
  }
  const generated = generateBackupCodes(10);
  await pool.query(
    'UPDATE users SET twofa_enabled=TRUE, twofa_verified=TRUE, twofa_backup_codes=$1::jsonb, updated_at=NOW() WHERE id=$2',
    [JSON.stringify(generated.hashed), req.user.userId]
  );
  res.json({
    success: true,
    twofa_enabled: true,
    backup_codes: generated.plain,
  });
}));

router.post('/2fa/disable', auth, asyncHandler(async (req, res) => {
  await twofaSchemaReady;
  if (['guardian', 'teacher'].includes(req.user.role)) {
    return res.status(403).json({ success: false, message: '2FA is not available for Guardian or Teacher accounts.' });
  }
  await pool.query(
    `UPDATE users SET twofa_enabled=FALSE, twofa_verified=FALSE, twofa_secret=NULL, twofa_backup_codes='[]'::jsonb, updated_at=NOW() WHERE id=$1`,
    [req.user.userId]
  );
  res.json({ success: true, twofa_enabled: false });
}));

router.post('/2fa/backup-codes/regenerate', auth, asyncHandler(async (req, res) => {
  await twofaSchemaReady;
  if (['guardian', 'teacher'].includes(req.user.role)) {
    return res.status(403).json({ success: false, message: '2FA is not available for Guardian or Teacher accounts.' });
  }
  const r = await pool.query('SELECT twofa_enabled, twofa_verified FROM users WHERE id=$1', [req.user.userId]);
  if (!r.rowCount || !r.rows[0].twofa_enabled || !r.rows[0].twofa_verified) {
    return res.status(400).json({ success: false, message: 'Please activate 2FA first before generating backup codes.' });
  }
  const generated = generateBackupCodes(10);
  await pool.query(
    'UPDATE users SET twofa_backup_codes=$1::jsonb, updated_at=NOW() WHERE id=$2',
    [JSON.stringify(generated.hashed), req.user.userId]
  );
  res.json({ success: true, backup_codes: generated.plain });
}));


// ========================================
// CURRENT USER
// ========================================

router.get(
  '/me',
  auth,
  asyncHandler(async (req, res) => {
    await passwordSchemaReady;
    await twofaSchemaReady;
    const result = await pool.query(
      `
      SELECT
        u.id,
        u.login_id,
        COALESCE(sp.name, tp.name, gp.guardian_name, u.full_name) AS full_name,
        u.role,
        u.is_active,
        u.twofa_enabled,
        u.twofa_secret,
        u.twofa_verified,
        CASE WHEN u.role = 'guardian' THEN FALSE ELSE u.password_change_required END AS password_change_required,
        COALESCE(u.photo_url, sp.photo_url, tp.photo_url, gp.photo_url) AS photo_url,
        tp.id AS teacher_id,
        tp.staff_id
      FROM users u
      LEFT JOIN service_staff_profiles sp ON sp.user_id = u.id
      LEFT JOIN teachers tp ON tp.user_id = u.id
      LEFT JOIN guardian_profiles gp ON gp.user_id = u.id
      WHERE u.id=$1
      `,
      [req.user.userId]
    );

    if (!result.rowCount) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    const permissions=(await pool.query('SELECT module_key FROM user_module_permissions WHERE user_id=$1 ORDER BY module_key',[req.user.userId])).rows.map(x=>x.module_key);
    res.json({
      success: true,
      user: result.rows[0],
      restricted: result.rows[0].role==='admin' && permissions.length>0,
      permissions,
    });

  })
);


// ========================================
// GUARDIAN CHANGE PASSWORD
// ========================================

router.post(
  '/change-password',

  auth,

  allow('super_admin','admin','guardian','teacher','gateman','office','library'),

  asyncHandler(async (req, res) => {

    const {
      current_password,
      new_password,
      confirm_password
    } = req.body || {};

    if (
      !current_password ||
      !new_password ||
      !confirm_password
    ) {
      return res.status(400).json({
        success: false,
        message:
          'Current password, new password and confirmation are required',
      });
    }

    if (new_password !== confirm_password) {
      return res.status(400).json({ success: false, message: 'New password confirmation does not match' });
    }

    if (
      String(new_password).length < 6
    ) {
      return res.status(400).json({
        success: false,
        message:
          'New password must be at least 6 characters',
      });
    }

    if (
      current_password ===
      new_password
    ) {
      return res.status(400).json({
        success: false,
        message:
          'New password must be different from current password',
      });
    }

    const result = await pool.query(
      `
      SELECT
        id,
        password_hash,
        is_active
      FROM users
      WHERE id=$1
      LIMIT 1
      `,
      [req.user.userId]
    );

    if (!result.rowCount) {
      return res.status(404).json({
        success: false,
        message:
          'User not found',
      });
    }

    const user =
      result.rows[0];

    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        message:
          'This account is inactive',
      });
    }

    const passwordOk =
      await bcrypt.compare(
        current_password,
        user.password_hash
      );

    if (!passwordOk) {
      return res.status(401).json({
        success: false,
        message:
          'Current password is incorrect',
      });
    }

    const newHash =
      await bcrypt.hash(
        new_password,
        12
      );

    await pool.query(
      `
      UPDATE users
      SET password_hash=$1, password_change_required=FALSE
      WHERE id=$2
      `,
      [
        newHash,
        req.user.userId,
      ]
    );

    if(req.user.role==='guardian')await pool.query('DELETE FROM guardian_temporary_credentials WHERE user_id=$1',[req.user.userId]);

    res.json({
      success: true,
      message:
        'Password changed successfully',
    });

  })
);


// ========================================
// GUARDIAN SET / CHANGE mPIN
// ========================================

router.post(
  '/set-mpin',

  auth,

  allow('super_admin','admin','guardian','teacher','gateman','office','library'),

  asyncHandler(async (req, res) => {

    const {
      current_password,
      mpin
    } = req.body || {};

    if (
      !current_password ||
      !mpin
    ) {
      return res.status(400).json({
        success: false,
        message:
          'Current password and mPIN are required',
      });
    }

    if (
      !/^\d{6}$/.test(
        String(mpin)
      )
    ) {
      return res.status(400).json({
        success: false,
        message:
          'mPIN must be exactly 6 digits',
      });
    }

    const result =
      await pool.query(
        `
        SELECT
          id,
          password_hash,
          is_active
        FROM users
        WHERE id=$1
        LIMIT 1
        `,
        [req.user.userId]
      );

    if (!result.rowCount) {
      return res.status(404).json({
        success: false,
        message:
          'User not found',
      });
    }

    const user =
      result.rows[0];

    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        message:
          'This account is inactive',
      });
    }

    const passwordOk =
      await bcrypt.compare(
        current_password,
        user.password_hash
      );

    if (!passwordOk) {
      return res.status(401).json({
        success: false,
        message:
          'Current password is incorrect',
      });
    }

    const mpinHash =
      await bcrypt.hash(
        String(mpin),
        12
      );

    await pool.query(
      `
      UPDATE users
      SET mpin_hash=$1
      WHERE id=$2
      `,
      [
        mpinHash,
        req.user.userId,
      ]
    );

    res.json({
      success: true,
      message:
        'mPIN saved successfully',
    });

  })
);


// ========================================
// GUARDIAN LOGIN WITH mPIN
// ========================================

router.post(
  '/mpin-login',
  loginRateLimit,

  asyncHandler(async (req, res) => {

    const {
      login_id,
      mpin
    } = req.body || {};

    if (
      !login_id ||
      !mpin
    ) {
      return res.status(400).json({
        success: false,
        message:
          'User ID and mPIN are required',
      });
    }

    if (
      !/^\d{6}$/.test(
        String(mpin)
      )
    ) {
      return res.status(400).json({
        success: false,
        message:
          'Invalid User ID or mPIN',
      });
    }

    const result =
      await pool.query(
        `
        SELECT
          id,
          login_id,
          mpin_hash,
          full_name,
          role,
          is_active
        FROM users
        WHERE login_id=$1
        LIMIT 1
        `,
        [
          String(login_id).trim()
        ]
      );

    if (!result.rowCount) {
      const lockInfo = recordFailedLogin(req, login_id);
      if (lockInfo.isBlocked) {
        return res.status(429).json({
          success: false,
          blocked: true,
          remaining_minutes: 15,
          message: 'একই IP থেকে ৫ বার ভুল পাসওয়ার্ড/mPIN দেওয়ার কারণে এই IPটি ১৫ মিনিটের জন্য ব্লক করা হয়েছে। অনুগ্রহ করে ১৫ মিনিট পর আবার চেষ্টা করুন।'
        });
      }
      return res.status(401).json({
        success: false,
        remaining_attempts: lockInfo.remainingAttempts,
        message: 'This account does not exist.'
      });
    }

    const user =
      result.rows[0];

    if (
      !['super_admin','guardian','teacher','gateman','office','library'].includes(user.role)
    ) {
      return res.status(403).json({
        success: false,
        message:
          'mPIN login is not available for this account',
      });
    }

    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        message:
          'This account is inactive',
      });
    }

    if (!user.mpin_hash) {
      return res.status(400).json({
        success: false,
        message:
          'mPIN has not been set for this account',
      });
    }

    const mpinOk =
      await bcrypt.compare(
        String(mpin),
        user.mpin_hash
      );

    if (!mpinOk) {
      const lockInfo = recordFailedLogin(req, login_id);
      if (lockInfo.isBlocked) {
        return res.status(429).json({
          success: false,
          blocked: true,
          remaining_minutes: 15,
          message: 'একই IP থেকে ৫ বার ভুল পাসওয়ার্ড/mPIN দেওয়ার কারণে এই IPটি ১৫ মিনিটের জন্য ব্লক করা হয়েছে। অনুগ্রহ করে ১৫ মিনিট পর আবার চেষ্টা করুন।'
        });
      }
      return res.status(401).json({
        success: false,
        remaining_attempts: lockInfo.remainingAttempts,
        message: lockInfo.remainingAttempts > 0
          ? `Invalid User ID or mPIN. (${lockInfo.remainingAttempts} attempt(s) remaining before 15-minute lockout)`
          : 'Invalid User ID or mPIN. Account/IP blocked for 15 minutes.'
      });
    }

    // Success: clear failed attempts
    clearFailedLogin(req, login_id);

    // Record login audit event
    try {
      const { getClientIp, resolveLocation } = require('../middleware/governance');
      const clientIp = getClientIp(req);
      resolveLocation(req, clientIp).then((locObj) => {
        const ua = String(req.headers['user-agent'] || '');
        const isMobile = /mobile|android|iphone|ipad/i.test(ua);
        const platform = isMobile ? 'Mobile App' : 'Web Browser';
        const details = {
          platform,
          user_agent: ua.slice(0, 100),
          latitude: locObj.latitude,
          longitude: locObj.longitude,
          accuracy: locObj.accuracy,
          maps_url: locObj.maps_url,
          location_source: locObj.source
        };
        return pool.query(
          'INSERT INTO admin_audit_logs(user_id, method, path, status_code, details, ip_address, location) VALUES($1, $2, $3, $4, $5, $6, $7)',
          [user.id, 'POST', '/api/auth/login', 200, JSON.stringify(details), clientIp, locObj.location]
        );
      }).catch(() => {});
    } catch {}

    const token = await issueToken(user, req.body?.device_id || req.headers['x-device-id']);

    res.json({
      success: true,

      token,

      user: {
        id:
          user.id,

        login_id:
          user.login_id,

        full_name:
          user.full_name,

        role:
          user.role,
      },
    });

  })
);


// ========================================
// BIOMETRIC TOKEN HASH
// ========================================

function hashDeviceToken(
  token
) {

  return crypto
    .createHash('sha256')
    .update(token)
    .digest('hex');

}


// ========================================
// GUARDIAN ENABLE FINGERPRINT
// ========================================

router.post(
  '/biometric/register',

  auth,

  allow('super_admin','admin','guardian','teacher','gateman','office','library'),

  asyncHandler(async (req, res) => {

    const deviceName =
      String(
        req.body?.device_name ||
        'Guardian Device'
      )
        .trim()
        .slice(0, 150);


    const deviceToken =
      crypto
        .randomBytes(48)
        .toString('hex');


    const tokenHash =
      hashDeviceToken(
        deviceToken
      );


    // Fingerprint login valid for 180 days.
    // It can be renewed later.
    const expiresAt =
      new Date(
        Date.now() +
        180 *
        24 *
        60 *
        60 *
        1000
      );


    await pool.query(
      `
      INSERT INTO guardian_device_tokens
      (
        user_id,
        token_hash,
        device_name,
        is_active,
        expires_at
      )

      VALUES
      (
        $1,
        $2,
        $3,
        TRUE,
        $4
      )
      `,
      [
        req.user.userId,
        tokenHash,
        deviceName,
        expiresAt,
      ]
    );


    res.json({
      success: true,

      message:
        'Fingerprint login enabled successfully',

      device_token:
        deviceToken,

      expires_at:
        expiresAt,
    });

  })
);


// ========================================
// GUARDIAN LOGIN WITH FINGERPRINT TOKEN
// ========================================

router.post(
  '/biometric-login',

  asyncHandler(async (req, res) => {

    const deviceToken =
      String(
        req.body?.device_token ||
        ''
      ).trim();


    if (!deviceToken) {
      return res.status(400).json({
        success: false,
        message:
          'Device token is required',
      });
    }


    const tokenHash =
      hashDeviceToken(
        deviceToken
      );


    const result =
      await pool.query(
        `
        SELECT
          gdt.id AS token_id,
          gdt.user_id,
          gdt.is_active AS token_active,
          gdt.expires_at,
          u.login_id,
          COALESCE(sp.name, tp.name, gp.guardian_name, u.full_name) AS full_name,
          u.role,
          u.is_active AS user_active,
          COALESCE(u.photo_url, sp.photo_url, tp.photo_url, gp.photo_url) AS photo_url
        FROM guardian_device_tokens gdt
        JOIN users u ON u.id = gdt.user_id
        LEFT JOIN service_staff_profiles sp ON sp.user_id = u.id
        LEFT JOIN teachers tp ON tp.user_id = u.id
        LEFT JOIN guardian_profiles gp ON gp.user_id = u.id
        WHERE
          gdt.token_hash=$1
        LIMIT 1
        `,
        [
          tokenHash
        ]
      );


    if (!result.rowCount) {
      return res.status(401).json({
        success: false,
        message:
          'Fingerprint login is not available',
      });
    }


    const row =
      result.rows[0];


    if (!['guardian','admin','teacher','gateman','super_admin','office','library'].includes(row.role)) {
      return res.status(403).json({
        success: false,
        message:
          'Fingerprint login is not enabled for this account type',
      });
    }


    if (
      !row.user_active ||
      !row.token_active
    ) {
      return res.status(401).json({
        success: false,
        message:
          'Fingerprint login has been disabled',
      });
    }


    if (
      row.expires_at &&
      new Date(
        row.expires_at
      ) < new Date()
    ) {
      return res.status(401).json({
        success: false,
        message:
          'Fingerprint login has expired. Please login with password again.',
      });
    }


    await pool.query(
      `
      UPDATE guardian_device_tokens

      SET
        last_used_at=NOW()

      WHERE
        id=$1
      `,
      [
        row.token_id
      ]
    );


    const token = await issueToken({id:row.user_id,login_id:row.login_id,role:row.role}, req.body?.device_id || req.headers['x-device-id']);


    res.json({
      success: true,

      token,

      user: {
        id:
          row.user_id,

        login_id:
          row.login_id,

        full_name:
          row.full_name,

        role:
          row.role,

        photo_url:
          row.photo_url || null,
      },
    });

  })
);


// ========================================
// GUARDIAN DISABLE FINGERPRINT
// ========================================

router.post(
  '/biometric/revoke',

  auth,

  allow('super_admin','admin','guardian','teacher','gateman','office','library'),

  asyncHandler(async (req, res) => {

    const deviceToken =
      String(
        req.body?.device_token ||
        ''
      ).trim();


    if (!deviceToken) {
      return res.status(400).json({
        success: false,
        message:
          'Device token is required',
      });
    }


    const tokenHash =
      hashDeviceToken(
        deviceToken
      );


    await pool.query(
      `
      UPDATE guardian_device_tokens

      SET
        is_active=FALSE

      WHERE
        user_id=$1

        AND
        token_hash=$2
      `,
      [
        req.user.userId,
        tokenHash,
      ]
    );


    res.json({
      success: true,

      message:
        'Fingerprint login disabled',
    });

  })
);



router.post('/logout',auth,asyncHandler(async(req,res)=>{if(req.user.role==='guardian'&&req.user.jti){await guardianSessionSchemaReady;await pool.query(`UPDATE guardian_login_sessions SET is_active=FALSE,logged_out_at=NOW() WHERE user_id=$1 AND token_jti=$2`,[req.user.userId,req.user.jti]);}res.json({success:true});}));

// ========================================
// EXPORT ROUTER
// IMPORTANT: KEEP THIS AT THE VERY END
// ========================================

module.exports = router;
