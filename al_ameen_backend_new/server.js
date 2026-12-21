require('dotenv').config();
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Rejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});
const path=require('path');
const express=require('express');
const cors=require('cors');
const pool=require('./src/db');
const {moduleAccess}=require('./src/middleware/moduleAccess');
const {governance}=require('./src/middleware/governance');

const app=express();
const PORT=process.env.PORT||3000;
app.set('trust proxy', 1);
const allowedOrigins=String(process.env.CORS_ORIGINS||'https://al-ameen-khadija.onrender.com,https://al-ameen-khadija-memari.onrender.com,http://localhost:8081,http://127.0.0.1:8081,http://localhost:8082,http://127.0.0.1:8082,http://localhost:8083,http://127.0.0.1:8083').split(',').map(x=>x.trim()).filter(Boolean);
//app.use(cors({origin:(origin,callback)=>{if(!origin||allowedOrigins.includes(origin))return callback(null,true);return callback(new Error('Origin not allowed'));}}));
app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    try {
      const u = new URL(origin);
      if (u.hostname.endsWith('.onrender.com') || u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname.startsWith('192.168.') || u.hostname.startsWith('10.')) return callback(null, true);
    } catch {}
    return callback(new Error('Origin not allowed'));
  }
}));
app.disable('x-powered-by');

// =========================================================================
// HTTPS & In-Transit SSL Security Enforcement (HSTS, SSL Redirect, CSP)
// =========================================================================
app.use((req, res, next) => {
  // 1. Force HTTPS redirect in production environments (Prevents SSL stripping)
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  if (!isHttps && (process.env.NODE_ENV === 'production' || process.env.FORCE_HTTPS === 'true')) {
    return res.redirect(301, `https://${req.headers.host}${req.url}`);
  }

  // 2. HTTP Strict Transport Security (HSTS) & Complete Transport Encryption Headers
  if (isHttps && process.env.NODE_ENV === 'production') {
    res.set({
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
      'Content-Security-Policy': 'upgrade-insecure-requests',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
  }
  next();
});
app.use(express.json({limit:'20mb'}));
app.use(express.urlencoded({extended:true,limit:'20mb'}));

// =========================================================================
// Real-time IP & Traffic Logger (Visible in Render Logs)
// =========================================================================
app.use((req, res, next) => {
  const rawIp = req.headers['x-forwarded-for'] ? req.headers['x-forwarded-for'].split(',')[0].trim() : (req.socket?.remoteAddress || req.ip);
  const clientIp = rawIp ? rawIp.replace(/^::ffff:/, '') : 'Unknown IP';
  const ua = req.headers['user-agent'] || 'App/Unknown';
  console.log(`[TRAFFIC] ${new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} IST | IP: ${clientIp} | ${req.method} ${req.originalUrl} | UA: ${ua.slice(0, 60)}`);
  next();
});

// Privacy policy for Google Play Console & Users
app.use(['/privacy', '/privacy-policy'], require('./src/routes/privacy'));

app.use(governance);
app.get('/uploads/routines/:filename',require('./src/routes/routines').servePublishedImage);
app.use('/uploads',express.static(path.join(__dirname,'uploads')));

app.get('/',(req,res)=>res.json({success:true,message:'Al-Ameen Backend API is running'}));
app.get('/db-test',require('./src/middleware/auth').auth,require('./src/middleware/auth').allow('super_admin'),async(req,res)=>{try{const r=await pool.query('SELECT NOW() server_time');res.json({success:true,message:'Neon PostgreSQL connection successful',serverTime:r.rows[0].server_time});}catch(e){res.status(500).json({success:false,message:'Database connection failed'});}});

app.use('/api',require('./src/routes/auth'));
app.use('/api/rooms',...moduleAccess(['rooms','rooms_support'],(req,all)=>{
  if(all&&all.includes('rooms'))return true;
  return req.method==='GET'&&['/accessible','/','/list'].includes(req.path);
}),require('./src/routes/rooms'));
app.use('/api/students',...moduleAccess(['students','student_transfer','student_lifecycle','kanyashree']),require('./src/routes/students'));
app.use('/api/student-transfer',...moduleAccess(['student_transfer','students']),require('./src/routes/studentTransfer').createTransferRouter(pool));
app.use('/api/teachers/attendance',...moduleAccess(['teachers','teachers_support','attendance']),require('./src/routes/staffAttendance'));
app.use('/api/teachers',...moduleAccess(['teachers','teachers_support','routines'],(req,all)=>{
  if(all&&all.includes('teachers'))return true;
  return req.method==='GET'||(req.method==='PATCH'&&/^\/\d+\/subjects$/.test(req.path));
}),require('./src/routes/teachers'));
app.use('/api/guardians',...moduleAccess('guardians',null,req=>req.method==='GET'&&['/fee-payment/open','/fee-receipt/open'].includes(req.path)),require('./src/routes/guardians'));
app.use('/api/attendance',...moduleAccess(['attendance','rooms','students']),require('./src/routes/attendance'));
app.use('/api/behavior',...moduleAccess(['behavior','rooms']),require('./src/routes/behavior'));
app.use('/api/illness',...moduleAccess(['illness','students']),require('./src/routes/illness'));
app.use('/api/problems',...moduleAccess(['problems','rooms']),require('./src/routes/problems'));
app.use('/api/notices',...moduleAccess('notices'),require('./src/routes/notices'));
app.use('/api/display-board',require('./src/routes/displayBoard'));
app.use('/api/push',require('./src/routes/push'));
app.use('/api/routines',...moduleAccess('routines'),require('./src/routes/routines'));
app.use('/api/gate-passes',...moduleAccess('gate_passes'),require('./src/routes/gatePasses'));
app.use('/api/visits',...moduleAccess('visits'),require('./src/routes/visits'));
app.use('/api/student-lifecycle',...moduleAccess(['student_lifecycle','students']),require('./src/routes/studentLifecycle'));
app.use('/api/system-admin',require('./src/routes/systemAdmin'));
app.use('/api/service-panels',...moduleAccess(['service_staff','dining_stock','office_panel','library_panel','gateman_panel']),require('./src/routes/servicePanels'));
app.use('/api/marks',...moduleAccess('marks'),require('./src/routes/marks'));
app.use('/api/board-results',...moduleAccess(['marks','published_results']),require('./src/routes/boardResults'));
app.use('/api/terminal-exams',...moduleAccess(['terminal_exams','marks','published_results']),require('./src/routes/terminalExams'));
app.use('/api/dues',...moduleAccess(['dues','students','deposit_fund']),require('./src/routes/dues'));
app.use('/api/whatsapp',...moduleAccess(['dues','students','deposit_fund']),require('./src/routes/whatsapp'));
app.use('/api/bank-matcher',...moduleAccess(['dues','deposit_fund','fees'],null,req=>req.method==='GET'&&req.path.startsWith('/download/')),require('./src/routes/bankStatementMatcher'));
app.use('/api/hostel-fees',...moduleAccess(['dues','deposit_fund','fees','students']),require('./src/routes/hostelFees'));
app.use('/api/daily-cashbook',...moduleAccess(['fees','dues','receipt_payment','daily_cashbook']),require('./src/routes/dailyCashBook'));
app.use('/api/documents',...moduleAccess(['documents','students']),require('./src/routes/documents'));
app.use('/api/mobile-capture',require('./src/routes/mobileCapture'));
app.use('/api/assets',...moduleAccess('asset_register'),require('./src/routes/assetRegister'));
app.use('/api/omr',require('./src/routes/omr'));
app.use('/api/calls',require('./src/routes/calls'));
app.use('/api/calling-schedules',...moduleAccess(['rooms','rooms_support','students']),require('./src/routes/callingSchedule'));
app.use('/api/calling-booth',require('./src/routes/callingBooth').router);
app.use('/api/pa-announcement',require('./src/routes/paAnnouncement'));
app.get('/pa-receiver',require('./src/routes/paAnnouncement').serveReceiverPage);
app.use('/api/ai-assistant',require('./src/routes/aiAssistant'));

app.use((err,req,res,next)=>{console.error(err);if(err.code==='CLOUDINARY_NOT_CONFIGURED')return res.status(503).json({success:false,message:err.message});res.status(err.status||500).json({success:false,message:err.status?err.message:'Server error',error:process.env.NODE_ENV==='development'?err.message:undefined});});

app.listen(PORT,'0.0.0.0',()=>{
  console.log(`Server running on http://localhost:${PORT}`);
  try {
    require('./src/services/yealinkSipBridge').startSipBridge();
  } catch (err) {
    console.warn('Yealink SIP Bridge start notice:', err.message);
  }
  try {
    require('./src/services/dueReminderService').startDueReminderWorker();
  } catch (err) {
    console.warn('Due reminder worker notice:', err.message);
  }
  try {
    require('./src/services/recordingCleanup').startRecordingCleanupScheduler();
  } catch (err) {
    console.warn('Recording cleanup scheduler notice:', err.message);
  }
  try {
    require('./src/services/documentCleanup').startDocumentCleanupScheduler();
  } catch (err) {
    console.warn('Document cleanup scheduler notice:', err.message);
  }
});
