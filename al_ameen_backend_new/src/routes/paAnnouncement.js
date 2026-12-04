const express = require('express');
const crypto = require('crypto');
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

router.use(auth, requireStaff);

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
var active = false, timer = null, pc = null, curSid = null, candIdx = 0;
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
function testTone(){
  try{
    var Ctx = window.AudioContext || window.webkitAudioContext;
    var c = new Ctx(); var o = c.createOscillator(); var g = c.createGain();
    o.frequency.value = 700; g.gain.value = 0.25;
    o.connect(g); g.connect(c.destination); o.start();
    setTimeout(function(){ try{o.stop(); c.close();}catch(e){} }, 350);
  }catch(e){}
}
function closePc(){
  if(pc){ try{pc.close();}catch(e){} pc = null; }
  curSid = null; candIdx = 0;
  var a = document.getElementById('aud'); if(a) a.srcObject = null;
}
function activate(){
  testTone(); active = true;
  document.getElementById('actBtn').className = 'green hide';
  document.getElementById('stopBtn').className = 'red';
  setSt('Receiver Active - Waiting...', 'status ok');
  poll(); timer = setInterval(poll, 1000);
}
function deactivate(){
  active = false; if(timer){ clearInterval(timer); timer = null; }
  closePc();
  document.getElementById('actBtn').className = 'green';
  document.getElementById('stopBtn').className = 'red hide';
  setSt('Standby', 'status');
}
function setSt(t, c){ var el = document.getElementById('st'); el.innerText = t; el.className = c; }
function poll(){
  if(!active) return;
  req('/api/pa-announcement/receiver/poll', 'POST', {deviceName: 'Old Mobile (Ahuja)'}, function(st, d){
    if(st === 401){ doLogout(); return; }
    if(!d || !d.session || !d.session.active){
      if(curSid){ closePc(); setSt('Receiver Active - Waiting...', 'status ok'); }
      return;
    }
    var s = d.session;
    if(curSid !== s.sessionId){
      closePc(); curSid = s.sessionId;
      setSt('LIVE: ' + (s.broadcasterName || 'Admin'), 'status live');
      var RTCPeer = window.RTCPeerConnection || window.webkitRTCPeerConnection;
      pc = new RTCPeer({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
      pc.ontrack = function(ev){
        var a = document.getElementById('aud');
        a.srcObject = ev.streams[0];
        try{ a.play(); }catch(e){}
      };
      pc.onicecandidate = function(ev){
        if(ev.candidate && curSid){
          req('/api/pa-announcement/receiver/candidate', 'POST', {sessionId: curSid, candidate: ev.candidate}, function(){});
        }
      };
      pc.setRemoteDescription(new RTCSessionDescription(s.offer)).then(function(){
        return pc.createAnswer();
      }).then(function(ans){
        return pc.setLocalDescription(ans);
      }).then(function(){
        req('/api/pa-announcement/receiver/answer', 'POST', {sessionId: curSid, answer: pc.localDescription}, function(){});
      });
    }
    if(pc && s.offerCandidates){
      while(candIdx < s.offerCandidates.length){
        try{ pc.addIceCandidate(new RTCIceCandidate(s.offerCandidates[candIdx++])); }catch(e){ candIdx++; }
      }
    }
  });
}
</script>
</body>
</html>`;

router.serveReceiverPage = (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(RECEIVER_HTML);
};

module.exports = router;
