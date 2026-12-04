import React, { useEffect, useRef, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import AcademyHeader from '../components/AcademyHeader';
import { api } from '../lib/api';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

type Mode = 'broadcaster' | 'receiver';

export default function PaAnnouncementPage() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string }>();
  const [mode, setMode] = useState<Mode>(params.mode === 'receiver' ? 'receiver' : 'broadcaster');

  // Broadcaster state
  const [receiverOnline, setReceiverOnline] = useState(false);
  const [receiverDevice, setReceiverDevice] = useState('');
  const [broadcastState, setBroadcastState] = useState<'idle' | 'connecting' | 'live'>('idle');
  const [muted, setMuted] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');

  // Receiver state
  const [receiverActive, setReceiverActive] = useState(false);
  const [rxStatus, setRxStatus] = useState<'standby' | 'connecting' | 'playing'>('standby');
  const [rxBroadcaster, setRxBroadcaster] = useState('');

  // Refs for cleanup & WebRTC
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterTimerRef = useRef<any>(null);
  const pollTimerRef = useRef<any>(null);
  const liveTimerRef = useRef<any>(null);
  const wakeLockRef = useRef<any>(null);
  const addedCandidatesCountRef = useRef<number>(0);

  const isWeb = Platform.OS === 'web';

  const cleanupPeer = () => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (meterTimerRef.current) {
      clearInterval(meterTimerRef.current);
      meterTimerRef.current = null;
    }
    if (liveTimerRef.current) {
      clearInterval(liveTimerRef.current);
      liveTimerRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {}
      pcRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    if (audioElRef.current) {
      try {
        audioElRef.current.srcObject = null;
      } catch {}
    }
    addedCandidatesCountRef.current = 0;
  };

  useEffect(() => {
    return () => {
      cleanupPeer();
      if (wakeLockRef.current) {
        try {
          wakeLockRef.current.release();
        } catch {}
      }
    };
  }, []);

  // Broadcaster status polling
  useEffect(() => {
    if (mode !== 'broadcaster') return;
    let cancelled = false;
    const checkStatus = async () => {
      try {
        const res = await api('/api/pa-announcement/status');
        if (!cancelled) {
          setReceiverOnline(Boolean(res.receiverOnline));
          setReceiverDevice(res.receiverInfo?.deviceName || '');
        }
      } catch {}
    };
    void checkStatus();
    const id = setInterval(() => void checkStatus(), 2500);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [mode]);

  // Play soft chime (used for receiver unlock & speaker test)
  const playTestChime = () => {
    if (!isWeb || typeof window === 'undefined') return;
    try {
      const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new Ctx();
      const ctx = audioCtxRef.current!;
      if (ctx.state === 'suspended') void ctx.resume();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.18);
      gain.gain.setValueAtTime(0.25, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.46);
    } catch {}
  };

  const stopBroadcast = async () => {
    const sid = sessionIdRef.current;
    sessionIdRef.current = null;
    cleanupPeer();
    setBroadcastState('idle');
    setMuted(false);
    setElapsedSec(0);
    setMicLevel(0);
    if (sid) {
      try {
        await api('/api/pa-announcement/stop', {
          method: 'POST',
          body: JSON.stringify({ sessionId: sid }),
        });
      } catch {}
    }
  };

  const startBroadcast = async () => {
    setErrorMsg('');
    if (!isWeb || typeof window === 'undefined') {
      setErrorMsg('Live mic broadcast works in web browser.');
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg(
        'Microphone blocked: Open the site over HTTPS (or localhost) so Chrome allows microphone access.'
      );
      return;
    }

    try {
      setBroadcastState('connecting');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      streamRef.current = stream;

      // Mic level meter + Live PCM16 Relay to /api/pa-announcement/audio
      const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
      const ctx = new Ctx({ sampleRate: 16000 });
      if (ctx.state === 'suspended') await ctx.resume();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      meterTimerRef.current = setInterval(() => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        setMicLevel(Math.min(100, Math.round((sum / data.length) * 1.8)));
      }, 100);

      const proc = ctx.createScriptProcessor(4096, 1, 1);
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      src.connect(proc);
      proc.connect(silentGain);
      silentGain.connect(ctx.destination);
      proc.onaudioprocess = (ev: any) => {
        if (!streamRef.current) return;
        const track = streamRef.current.getAudioTracks()[0];
        if (!track || !track.enabled) return;
        const input = ev.inputBuffer.getChannelData(0);
        const buf = new ArrayBuffer(input.length * 2);
        const view = new DataView(buf);
        for (let i = 0; i < input.length; i++) {
          const s = Math.max(-1, Math.min(1, input[i]));
          view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
        }
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        const b64 = btoa(bin);
        void api('/api/pa-announcement/audio', {
          method: 'POST',
          body: JSON.stringify({ pcm16: b64, sampleRate: ctx.sampleRate || 16000 }),
        }).catch(() => {});
      };
      setBroadcastState('live');
      setElapsedSec(0);
      liveTimerRef.current = setInterval(() => {
        setElapsedSec(prev => prev + 1);
      }, 1000);
      return;

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pcRef.current = pc;
      stream.getTracks().forEach(track => pc.addTrack(track, stream));

      const pendingLocalCandidates: RTCIceCandidateInit[] = [];
      pc.onicecandidate = event => {
        if (event.candidate) {
          const cand = event.candidate.toJSON();
          if (sessionIdRef.current) {
            void api('/api/pa-announcement/broadcaster/candidate', {
              method: 'POST',
              body: JSON.stringify({ sessionId: sessionIdRef.current, candidate: cand }),
            }).catch(() => {});
          } else {
            pendingLocalCandidates.push(cand);
          }
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setBroadcastState('live');
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          setErrorMsg('Connection interrupted with Ahuja Receiver.');
        }
      };

      const offer = await pc.createOffer({ offerToReceiveAudio: false });
      await pc.setLocalDescription(offer);

      const res = await api('/api/pa-announcement/broadcaster/offer', {
        method: 'POST',
        body: JSON.stringify({
          offer: pc.localDescription,
          broadcasterName: 'Office Admin',
        }),
      });
      const sessionId = res.sessionId as string;
      sessionIdRef.current = sessionId;

      for (const cand of pendingLocalCandidates) {
        void api('/api/pa-announcement/broadcaster/candidate', {
          method: 'POST',
          body: JSON.stringify({ sessionId, candidate: cand }),
        }).catch(() => {});
      }

      setElapsedSec(0);
      liveTimerRef.current = setInterval(() => {
        setElapsedSec(prev => prev + 1);
      }, 1000);

      let answerSet = false;
      pollTimerRef.current = setInterval(async () => {
        if (!sessionIdRef.current || sessionIdRef.current !== sessionId) return;
        try {
          const pollRes = await api(`/api/pa-announcement/broadcaster/poll/${sessionId}`);
          if (!pollRes.active) {
            void stopBroadcast();
            return;
          }
          if (pollRes.answer && !answerSet) {
            answerSet = true;
            await pc.setRemoteDescription(new RTCSessionDescription(pollRes.answer));
            setBroadcastState('live');
          }
          if (answerSet && Array.isArray(pollRes.answerCandidates)) {
            const list = pollRes.answerCandidates;
            while (addedCandidatesCountRef.current < list.length) {
              const cand = list[addedCandidatesCountRef.current++];
              try {
                await pc.addIceCandidate(new RTCIceCandidate(cand));
              } catch {}
            }
          }
        } catch {}
      }, 600);
    } catch (e: any) {
      cleanupPeer();
      setBroadcastState('idle');
      setErrorMsg(e?.message || 'Could not start live microphone.');
    }
  };

  const toggleMute = () => {
    if (!streamRef.current) return;
    const next = !muted;
    streamRef.current.getAudioTracks().forEach(t => {
      t.enabled = !next;
    });
    setMuted(next);
  };

  // Receiver polling loop
  useEffect(() => {
    if (mode !== 'receiver' || !receiverActive || !isWeb) return;
    let cancelled = false;
    let currentSid: string | null = null;
    let localAddedOffers = 0;

    const handleSession = async (session: any) => {
      if (!session || !session.active) {
        if (currentSid) {
          currentSid = null;
          localAddedOffers = 0;
          cleanupPeer();
          setRxStatus('standby');
          setRxBroadcaster('');
        }
        return;
      }

      if (currentSid !== session.sessionId) {
        cleanupPeer();
        currentSid = session.sessionId;
        localAddedOffers = 0;
        setRxStatus('connecting');
        setRxBroadcaster(session.broadcasterName || 'Admin');

        const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
        pcRef.current = pc;

        pc.ontrack = event => {
          const remoteStream = event.streams[0];
          if (audioElRef.current && remoteStream) {
            audioElRef.current.srcObject = remoteStream;
            void audioElRef.current.play().catch(() => {});
          }
          setRxStatus('playing');
        };

        pc.onicecandidate = event => {
          if (event.candidate && currentSid) {
            void api('/api/pa-announcement/receiver/candidate', {
              method: 'POST',
              body: JSON.stringify({
                sessionId: currentSid,
                candidate: event.candidate.toJSON(),
              }),
            }).catch(() => {});
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') setRxStatus('playing');
        };

        await pc.setRemoteDescription(new RTCSessionDescription(session.offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await api('/api/pa-announcement/receiver/answer', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: currentSid,
            answer: pc.localDescription,
          }),
        });
      }

      if (pcRef.current && Array.isArray(session.offerCandidates)) {
        while (localAddedOffers < session.offerCandidates.length) {
          const cand = session.offerCandidates[localAddedOffers++];
          try {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(cand));
          } catch {}
        }
      }
    };

    const poll = async () => {
      if (cancelled) return;
      try {
        const res = await api('/api/pa-announcement/receiver/poll', {
          method: 'POST',
          body: JSON.stringify({ deviceName: 'Ahuja SSB-120 Mobile' }),
        });
        if (!cancelled) await handleSession(res.session);
      } catch {}
    };

    void poll();
    const id = setInterval(() => void poll(), 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
      cleanupPeer();
      setRxStatus('standby');
    };
  }, [mode, receiverActive, isWeb]);

  const activateReceiver = async () => {
    setErrorMsg('');
    playTestChime();
    if (isWeb && typeof navigator !== 'undefined' && (navigator as any).wakeLock) {
      try {
        wakeLockRef.current = await (navigator as any).wakeLock.request('screen');
      } catch {}
    }
    setReceiverActive(true);
  };

  const deactivateReceiver = () => {
    setReceiverActive(false);
    cleanupPeer();
    setRxStatus('standby');
    if (wakeLockRef.current) {
      try {
        wakeLockRef.current.release();
      } catch {}
      wakeLockRef.current = null;
    }
  };

  const formatDuration = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <AcademyHeader />

      <View style={styles.topRow}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Text style={styles.backBtnText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.pageTitle}>PA Announcement (Ahuja SSB-120)</Text>
      </View>

      {/* Mode Switcher */}
      <View style={styles.modeTabs}>
        <TouchableOpacity
          style={[styles.modeTab, mode === 'broadcaster' && styles.modeTabActive]}
          onPress={() => {
            if (receiverActive) deactivateReceiver();
            setMode('broadcaster');
          }}
        >
          <Text style={[styles.modeTabText, mode === 'broadcaster' && styles.modeTabTextActive]}>
            🎙️ Live Mic (Broadcaster)
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.modeTab, mode === 'receiver' && styles.modeTabActive]}
          onPress={() => {
            if (broadcastState !== 'idle') void stopBroadcast();
            setMode('receiver');
          }}
        >
          <Text style={[styles.modeTabText, mode === 'receiver' && styles.modeTabTextActive]}>
            🔊 Ahuja Receiver (Old Mobile)
          </Text>
        </TouchableOpacity>
      </View>

      {errorMsg ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      ) : null}

      {mode === 'broadcaster' ? (
        <View style={styles.card}>
          <View style={[styles.statusBadge, receiverOnline ? styles.onlineBadge : styles.offlineBadge]}>
            <Text style={styles.statusText}>
              {receiverOnline
                ? `🟢 Ahuja Receiver Online (${receiverDevice || 'Connected'})`
                : '🔴 Ahuja Receiver Offline — পুরোনো মোবাইলে "Ahuja Receiver" চালু করুন'}
            </Text>
          </View>

          <Text style={styles.helpText}>
            পুরোনো মোবাইলটি `3.5mm AUX` কেবল দিয়ে Ahuja SSB-120-এর `AUX IN`-এ লাগিয়ে "Ahuja Receiver" মোড অন রাখুন।
            তারপর নিচের বাটন চেপে কথা বললে সরাসরি মাইকে শোনা যাবে।
          </Text>

          {broadcastState === 'idle' ? (
            <TouchableOpacity style={styles.startMicBtn} onPress={() => void startBroadcast()}>
              <Text style={styles.startMicText}>🎙️ Start Live Mic Announcement</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.liveBox}>
              <Text style={styles.liveStatus}>
                {broadcastState === 'connecting'
                  ? '⏳ Connecting to Ahuja Receiver...'
                  : `🔴 LIVE ON AIR — ${formatDuration(elapsedSec)}`}
              </Text>

              <View style={styles.meterTrack}>
                <View style={[styles.meterFill, { width: `${muted ? 0 : micLevel}%` }]} />
              </View>

              <View style={styles.liveActions}>
                <TouchableOpacity
                  style={[styles.muteBtn, muted && styles.mutedBtn]}
                  onPress={toggleMute}
                >
                  <Text style={styles.actionText}>{muted ? '🔇 Unmute Mic' : '🎙️ Mute Mic'}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.stopBtn}
                  onPress={() => void stopBroadcast()}
                >
                  <Text style={styles.actionText}>⏹ Stop Announcement</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Ahuja SSB-120 Receiver Mode</Text>
          <Text style={styles.helpText}>
            ১. পুরোনো মোবাইলের হেডফোন জ্যাক (3.5mm AUX) থেকে তার Ahuja SSB-120-এর AUX IN-এ লাগান।{'\n'}
            ২. মোবাইলের ভলিউম ৮০-৯০% রাখুন।{'\n'}
            ৩. নিচের "Activate Ahuja Receiver" বাটনে একবার চাপুন এবং স্ক্রিন খোলা রাখুন।
          </Text>

          {!receiverActive ? (
            <TouchableOpacity style={styles.activateBtn} onPress={() => void activateReceiver()}>
              <Text style={styles.startMicText}>🔊 Activate Ahuja Receiver</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.rxActiveBox}>
              <Text style={styles.rxStatusTitle}>
                {rxStatus === 'playing'
                  ? `🔊 LIVE ANNOUNCEMENT (${rxBroadcaster})`
                  : rxStatus === 'connecting'
                  ? '⏳ Connecting Live Audio...'
                  : '🟢 Receiver Active — Waiting for Announcement...'}
              </Text>

              <View style={styles.liveActions}>
                <TouchableOpacity style={styles.testBtn} onPress={playTestChime}>
                  <Text style={styles.actionText}>🔔 Test Ahuja Sound</Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.stopBtn} onPress={deactivateReceiver}>
                  <Text style={styles.actionText}>⏹ Turn Off Receiver</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {isWeb ? (
            // Hidden HTML5 audio element for WebRTC playback into 3.5mm AUX
            // @ts-ignore
            <audio ref={audioElRef} autoPlay playsInline style={{ display: 'none' }} />
          ) : null}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 14,
    backgroundColor: '#f3f6fa',
    minHeight: '100%' as any,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexWrap: 'wrap',
  },
  backBtn: {
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  backBtnText: {
    fontWeight: '700',
    color: '#1e293b',
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: '#173f77',
  },
  modeTabs: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  modeTab: {
    flex: 1,
    minWidth: 200,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
  },
  modeTabActive: {
    backgroundColor: '#173f77',
    borderColor: '#173f77',
  },
  modeTabText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#334155',
  },
  modeTabTextActive: {
    color: '#ffffff',
  },
  errorBox: {
    backgroundColor: '#fee2e2',
    borderColor: '#ef4444',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  errorText: {
    color: '#991b1b',
    fontWeight: '700',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 18,
    gap: 14,
    borderWidth: 1,
    borderColor: '#dbe4f0',
  },
  statusBadge: {
    padding: 12,
    borderRadius: 8,
  },
  onlineBadge: {
    backgroundColor: '#dcfce7',
    borderWidth: 1,
    borderColor: '#22c55e',
  },
  offlineBadge: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#f87171',
  },
  statusText: {
    fontWeight: '800',
    fontSize: 14,
    color: '#0f172a',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#173f77',
  },
  helpText: {
    fontSize: 14,
    lineHeight: 21,
    color: '#475569',
  },
  startMicBtn: {
    backgroundColor: '#16a34a',
    paddingVertical: 18,
    paddingHorizontal: 20,
    borderRadius: 12,
    alignItems: 'center',
  },
  activateBtn: {
    backgroundColor: '#0284c7',
    paddingVertical: 18,
    paddingHorizontal: 20,
    borderRadius: 12,
    alignItems: 'center',
  },
  startMicText: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '900',
  },
  liveBox: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#ef4444',
    borderRadius: 12,
    padding: 16,
    gap: 12,
  },
  liveStatus: {
    fontSize: 16,
    fontWeight: '900',
    color: '#b91c1c',
    textAlign: 'center',
  },
  meterTrack: {
    height: 12,
    borderRadius: 6,
    backgroundColor: '#e2e8f0',
    overflow: 'hidden',
  },
  meterFill: {
    height: '100%' as any,
    backgroundColor: '#16a34a',
  },
  liveActions: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  muteBtn: {
    flex: 1,
    minWidth: 150,
    backgroundColor: '#f59e0b',
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
  },
  mutedBtn: {
    backgroundColor: '#64748b',
  },
  testBtn: {
    flex: 1,
    minWidth: 150,
    backgroundColor: '#0284c7',
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
  },
  stopBtn: {
    flex: 1,
    minWidth: 150,
    backgroundColor: '#dc2626',
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
  },
  actionText: {
    color: '#ffffff',
    fontWeight: '800',
    fontSize: 15,
  },
  rxActiveBox: {
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#10b981',
    borderRadius: 12,
    padding: 16,
    gap: 14,
  },
  rxStatusTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: '#065f46',
    textAlign: 'center',
  },
});
