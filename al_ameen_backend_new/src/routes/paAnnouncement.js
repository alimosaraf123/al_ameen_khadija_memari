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

module.exports = router;
