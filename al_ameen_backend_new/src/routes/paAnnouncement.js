const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { auth } = require('../middleware/auth');

const router = express.Router();

const RECEIVER_TTL_MS = 15000;
const SESSION_TTL_MS = 10 * 60 * 1000;

let receiverState = {
  onlineAt: 0,
  deviceName: 'Ahuja SSB-120 Receiver',
  userId: null,
  username: '',
};

let activeSession = null;
const sseClients = new Set();

function isReceiverOnline() {
  return Date.now() - receiverState.onlineAt < RECEIVER_TTL_MS;
}

function getActiveSession() {
  if (!activeSession) return null;
  if (!activeSession.active || Date.now() - activeSession.updatedAt > SESSION_TTL_MS) {
    activeSession = null;
    return null;
  }
  return activeSession;
}

function requireStaff(req, res, next) {
  if (!req.user || req.user.role === 'guardian') {
    return res.status(403).json({ success: false, message: 'Forbidden' });
  }
  next();
}

// SSE audio stream for receiver (token passed via ?token= because EventSource doesn't support headers)
router.get('/stream', (req, res) => {
  const token = String(req.query.token || '');
  if (!token) return res.status(401).end();
  try {
    const user = jwt.verify(token, process.env.JWT_SECRET);
    if (!user || user.role === 'guardian') return res.status(403).end();
  } catch {
    return res.status(401).end();
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const client = { res };
  sseClients.add(client);
  receiverState.onlineAt = Date.now();

  const hb = setInterval(() => {
    receiverState.onlineAt = Date.now();
    try {
      res.write(': ping\n\n');
    } catch {}
  }, 8000);

  req.on('close', () => {
    clearInterval(hb);
    sseClients.delete(client);
  });
});

router.use(auth, requireStaff);

router.post('/audio', (req, res) => {
  const { pcm16, sampleRate } = req.body || {};
  if (!pcm16) return res.json({ success: true, listeners: sseClients.size });
  const payload = JSON.stringify({
    pcm16,
    sampleRate: Number(sampleRate) || 16000,
    broadcaster: req.user.loginId || 'Admin',
  });
  for (const client of sseClients) {
    try {
      client.res.write(`data: ${payload}\n\n`);
    } catch {}
  }
  res.json({ success: true, listeners: sseClients.size });
});

router.get('/status', (req, res) => {
  const session = getActiveSession();
  res.json({
    success: true,
    receiverOnline: isReceiverOnline(),
    receiverInfo: isReceiverOnline()
      ? {
          deviceName: receiverState.deviceName,
          username: receiverState.username,
          onlineAt: receiverState.onlineAt,
        }
      : null,
    activeSession: session
      ? {
          sessionId: session.sessionId,
          broadcasterName: session.broadcasterName,
          startedAt: session.startedAt,
          connected: Boolean(session.answer),
        }
      : null,
  });
});

router.post('/receiver/poll', (req, res) => {
  receiverState = {
    onlineAt: Date.now(),
    deviceName: String(req.body?.deviceName || 'Ahuja SSB-120 Receiver').slice(0, 80),
    userId: req.user.userId,
    username: req.user.loginId || req.user.role || 'Staff',
  };
  const session = getActiveSession();
  res.json({
    success: true,
    receiverOnline: true,
    session: session
      ? {
          sessionId: session.sessionId,
          broadcasterName: session.broadcasterName,
          offer: session.offer,
          offerCandidates: session.offerCandidates,
          hasAnswer: Boolean(session.answer),
          active: session.active,
        }
      : null,
  });
});

router.post('/broadcaster/offer', (req, res) => {
  const { offer } = req.body || {};
  if (!offer || !offer.sdp || !offer.type) {
    return res.status(400).json({ success: false, message: 'Valid WebRTC offer is required.' });
  }
  const sessionId = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
  activeSession = {
    sessionId,
    broadcasterId: req.user.userId,
    broadcasterName: String(req.body?.broadcasterName || req.user.loginId || 'Admin').slice(0, 80),
    offer,
    offerCandidates: [],
    answer: null,
    answerCandidates: [],
    startedAt: Date.now(),
    updatedAt: Date.now(),
    active: true,
  };
  res.json({ success: true, sessionId });
});

router.post('/broadcaster/candidate', (req, res) => {
  const { sessionId, candidate } = req.body || {};
  const session = getActiveSession();
  if (!session || session.sessionId !== sessionId || !candidate) {
    return res.json({ success: true, ignored: true });
  }
  session.offerCandidates.push(candidate);
  session.updatedAt = Date.now();
  res.json({ success: true });
});

router.get('/broadcaster/poll/:sessionId', (req, res) => {
  const session = getActiveSession();
  if (!session || session.sessionId !== req.params.sessionId) {
    return res.json({ success: true, active: false, answer: null, answerCandidates: [] });
  }
  session.updatedAt = Date.now();
  res.json({
    success: true,
    active: session.active,
    answer: session.answer,
    answerCandidates: session.answerCandidates,
  });
});

router.post('/receiver/answer', (req, res) => {
  const { sessionId, answer } = req.body || {};
  const session = getActiveSession();
  if (!session || session.sessionId !== sessionId || !answer) {
    return res.status(404).json({ success: false, message: 'Announcement session not found.' });
  }
  session.answer = answer;
  session.updatedAt = Date.now();
  res.json({ success: true });
});

router.post('/receiver/candidate', (req, res) => {
  const { sessionId, candidate } = req.body || {};
  const session = getActiveSession();
  if (!session || session.sessionId !== sessionId || !candidate) {
    return res.json({ success: true, ignored: true });
  }
  session.answerCandidates.push(candidate);
  session.updatedAt = Date.now();
  res.json({ success: true });
});

router.post('/stop', (req, res) => {
  const { sessionId } = req.body || {};
  if (activeSession && (!sessionId || activeSession.sessionId === sessionId)) {
    activeSession.active = false;
    activeSession = null;
  }
  res.json({ success: true });
});

const RECEIVER_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ahuja SSB-120 Receiver</title>
<style>
body{font-family:sans-serif;background:#f1f5f9;margin:0;padding:16px;color:#0f172a}
.card{max-width:440px;margin:16px auto;background:#fff;border-radius:12px;padding:18px;box-shadow:0 2px 8px rgba(0,0,0,.08)}
h2{margin:0 0 12px;color:#173f77;font-size:20px}
input,button{width:100%;box-sizing:border-box;padding:12px;margin:6px 0;border-radius:8px;font-size:15px}
input{border:1px solid #cbd5e1}
button{border:none;font-weight:700;color:#fff;cursor:pointer}
.blue{background:#0284c7}.green{background:#16a34a}.red{background:#dc2626}.gray{background:#64748b}
.status{padding:12px;border-radius:8px;background:#e2e8f0;font-weight:700;text-align:center;margin:10px 0}
.ok{background:#dcfce7;color:#166534}.live{background:#fee2e2;color:#991b1b}
.hide{display:none}
</style>
</head>
<body>
<div class="card">
  <h2>Ahuja SSB-120 Receiver</h2>
  <div id="loginBox">
    <input id="uid" placeholder="Login ID (e.g. superadmin)">
    <input id="pwd" type="password" placeholder="Password">
    <button class="blue" onclick="doLogin()">Login</button>
    <div id="loginErr" style="color:#dc2626;font-size:13px;margin-top:6px"></div>
  </div>
  <div id="rxBox" class="hide">
    <div id="st" class="status">Standby — Tap Activate below</div>
    <button id="actBtn" class="green" onclick="activate()">Activate Ahuja Receiver</button>
    <button id="stopBtn" class="red hide" onclick="deactivate()">Turn Off Receiver</button>
    <button class="blue" onclick="testTone()">Test Ahuja Sound</button>
    <button class="gray" onclick="doLogout()">Logout</button>
  </div>
  <audio id="aud" autoplay playsinline></audio>
</div>
<script>
var token = localStorage.getItem('pa_rx_token') || '';
var active = false, es = null, actx = null, nextTime = 0;
function showBox(){
  document.getElementById('loginBox').className = token ? 'hide' : '';
  document.getElementById('rxBox').className = token ? '' : 'hide';
}
showBox();
function req(url, method, body, cb){
  var x = new XMLHttpRequest();
  x.open(method, url, true);
  x.setRequestHeader('Content-Type', 'application/json');
  if(token) x.setRequestHeader('Authorization', 'Bearer ' + token);
  x.onreadystatechange = function(){
    if(x.readyState === 4){
      var d = {}; try{ d = JSON.parse(x.responseText); }catch(e){}
      cb(x.status, d);
    }
  };
  x.send(body ? JSON.stringify(body) : null);
}
function doLogin(){
  var u = document.getElementById('uid').value.trim();
  var p = document.getElementById('pwd').value;
  document.getElementById('loginErr').innerText = 'Logging in...';
  req('/api/login', 'POST', {loginId: u, password: p}, function(st, d){
    if(st >= 200 && st < 300 && d.token){
      token = d.token; localStorage.setItem('pa_rx_token', token);
      document.getElementById('loginErr').innerText = ''; showBox();
    } else {
      document.getElementById('loginErr').innerText = d.message || 'Login failed';
    }
  });
}
function doLogout(){
  deactivate(); token = ''; localStorage.removeItem('pa_rx_token'); showBox();
}
function ensureCtx(){
  var Ctx = window.AudioContext || window.webkitAudioContext;
  if(!actx) actx = new Ctx();
  if(actx.state === 'suspended') actx.resume();
  return actx;
}
function testTone(){
  try{
    var c = ensureCtx(); var o = c.createOscillator(); var g = c.createGain();
    o.frequency.value = 700; g.gain.value = 0.25;
    o.connect(g); g.connect(c.destination); o.start();
    setTimeout(function(){ try{o.stop();}catch(e){} }, 350);
  }catch(e){}
}
function playPcm16(b64, sr){
  try{
    var c = ensureCtx();
    var bin = atob(b64);
    var len = bin.length >> 1;
    var buf = c.createBuffer(1, len, sr || 16000);
    var ch = buf.getChannelData(0);
    for(var i = 0; i < len; i++){
      var lo = bin.charCodeAt(i * 2);
      var hi = bin.charCodeAt(i * 2 + 1);
      var val = (hi << 8) | lo;
      if(val >= 0x8000) val -= 0x10000;
      ch[i] = val / 32768;
    }
    var src = c.createBufferSource();
    src.buffer = buf;
    src.connect(c.destination);
    var now = c.currentTime;
    if(nextTime < now) nextTime = now + 0.05;
    src.start(nextTime);
    nextTime += buf.duration;
  }catch(e){}
}
function activate(){
  testTone(); active = true; nextTime = 0;
  document.getElementById('actBtn').className = 'green hide';
  document.getElementById('stopBtn').className = 'red';
  setSt('Receiver Active - Waiting...', 'status ok');
  if(es){ try{es.close();}catch(e){} }
  es = new EventSource('/api/pa-announcement/stream?token=' + encodeURIComponent(token));
  es.onmessage = function(ev){
    if(!active) return;
    try{
      var d = JSON.parse(ev.data);
      if(d.pcm16){
        setSt('LIVE: ' + (d.broadcaster || 'Admin'), 'status live');
        playPcm16(d.pcm16, d.sampleRate);
      }
    }catch(e){}
  };
  es.onerror = function(){
    if(active) setSt('Reconnecting...', 'status');
  };
}
function deactivate(){
  active = false;
  if(es){ try{es.close();}catch(e){} es = null; }
  document.getElementById('actBtn').className = 'green';
  document.getElementById('stopBtn').className = 'red hide';
  setSt('Standby', 'status');
}
function setSt(t, c){ var el = document.getElementById('st'); el.innerText = t; el.className = c; }
</script>
</body>
</html>`;

router.serveReceiverPage = (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(RECEIVER_HTML);
};

module.exports = router;
