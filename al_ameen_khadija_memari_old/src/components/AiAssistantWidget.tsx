import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { api } from '../lib/api';

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  navigateTo?: string | null;
};

export default function AiAssistantWidget() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceLang, setVoiceLang] = useState<'en-IN' | 'bn-IN'>('en-IN');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'আসসালামু আলাইকুম!',
    },
  ]);
  const recognitionRef = useRef<any>(null);

  const sendMessage = async (textOverride?: string) => {
    const query = String(textOverride ?? input).trim();
    if (!query || loading) return;
    if (!textOverride) setInput('');

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', text: query };
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    try {
      const data = await api('/api/ai-assistant/chat', {
        method: 'POST',
        body: JSON.stringify({ message: query }),
      });
      const replyText = data?.reply || data?.message || 'কোনো উত্তর পাওয়া যায়নি।';
      const navPath = data?.navigateTo || null;
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: replyText,
          navigateTo: navPath,
        },
      ]);
      if (navPath) {
        router.push(navPath as any);
      }
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: `ত্রুটি: ${err?.message || 'AI Assistant-এ সংযোগ করা যায়নি।'}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const toggleVoice = () => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setMessages((prev) => [
        ...prev,
        {
          id: `v-${Date.now()}`,
          role: 'assistant',
          text: 'এই ব্রাউজারে Voice Recognition সাপোর্ট নেই (Chrome বা Edge ব্যবহার করুন)।',
        },
      ]);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = voiceLang;
    rec.interimResults = false;
    rec.maxAlternatives = 3;
    rec.onresult = (event: any) => {
      const transcript = event?.results?.[0]?.[0]?.transcript || '';
      setListening(false);
      if (transcript.trim()) {
        setInput(transcript.trim());
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  if (Platform.OS !== 'web') return null;

  return (
    <View style={s.root} pointerEvents="box-none">
      {open && (
        <View style={s.panel}>
          <View style={s.header}>
            <View>
              <Text style={s.headerTitle}>🤖 Al-Ameen AI Assistant</Text>
              <Text style={s.headerSub}>Voice বা Chat-এ যেকোনো তথ্য খুঁজুন</Text>
            </View>
            <TouchableOpacity onPress={() => setOpen(false)} style={s.closeBtn}>
              <Text style={s.closeText}>×</Text>
            </TouchableOpacity>
          </View>

          <View style={s.chipsRow}>
            {[
              'Ke ke barite ache?',
              '77077 er documents',
              'Class V 2nd term result',
            ].map((chip) => (
              <TouchableOpacity
                key={chip}
                style={s.chip}
                onPress={() => sendMessage(chip)}
                disabled={loading}
              >
                <Text style={s.chipText}>{chip}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <ScrollView style={s.messagesWrap} contentContainerStyle={{ padding: 12, gap: 8 }}>
            {messages.map((m) => (
              <View
                key={m.id}
                style={[s.bubble, m.role === 'user' ? s.userBubble : s.botBubble]}
              >
                <Text style={[s.bubbleText, m.role === 'user' && { color: '#fff' }]}>
                  {m.text}
                </Text>
                {!!m.navigateTo && (
                  <TouchableOpacity
                    style={s.navBtn}
                    onPress={() => router.push(m.navigateTo as any)}
                  >
                    <Text style={s.navBtnText}>Open {m.navigateTo} →</Text>
                  </TouchableOpacity>
                )}
              </View>
            ))}
            {loading && (
              <View style={[s.bubble, s.botBubble, { flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
                <ActivityIndicator size="small" color="#1e3a8a" />
                <Text style={{ fontSize: 12, color: '#475569' }}>খুঁজছি...</Text>
              </View>
            )}
          </ScrollView>

          <View style={s.inputRow}>
            <TouchableOpacity
              style={[s.micBtn, listening && s.micBtnActive]}
              onPress={toggleVoice}
            >
              <Text style={{ fontSize: 16 }}>{listening ? '⏹️' : '🎤'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={s.langBtn}
              onPress={() => setVoiceLang((prev) => (prev === 'en-IN' ? 'bn-IN' : 'en-IN'))}
            >
              <Text style={s.langBtnText}>{voiceLang === 'en-IN' ? 'EN' : 'বাংলা'}</Text>
            </TouchableOpacity>
            <TextInput
              style={s.input}
              value={input}
              onChangeText={setInput}
              placeholder={listening ? 'শুনছি...' : 'লিখুন বা মাইকে বলুন...'}
              onSubmitEditing={() => sendMessage()}
            />
            <TouchableOpacity
              style={[s.sendBtn, (!input.trim() || loading) && { opacity: 0.5 }]}
              onPress={() => sendMessage()}
              disabled={!input.trim() || loading}
            >
              <Text style={s.sendText}>Send</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <TouchableOpacity style={s.fab} onPress={() => setOpen((v) => !v)}>
        <Text style={s.fabText}>{open ? '✕ Close AI' : '🤖 AI / 🎤 Voice'}</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  root: {
    position: 'fixed' as any,
    right: 18,
    bottom: 18,
    zIndex: 9999,
    alignItems: 'flex-end',
  },
  fab: {
    backgroundColor: '#1e3a8a',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 999,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 6,
  },
  fabText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  panel: {
    width: 360,
    maxWidth: '92vw' as any,
    height: 460,
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    marginBottom: 10,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 14,
    elevation: 10,
  },
  header: {
    backgroundColor: '#1e3a8a',
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: { color: '#fff', fontWeight: '800', fontSize: 14 },
  headerSub: { color: '#cbd5e1', fontSize: 11, marginTop: 1 },
  closeBtn: { paddingHorizontal: 8, paddingVertical: 2 },
  closeText: { color: '#fff', fontSize: 22, fontWeight: '700', lineHeight: 22 },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#f8fafc',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  chip: {
    backgroundColor: '#e0e7ff',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  chipText: { fontSize: 11, fontWeight: '700', color: '#1e3a8a' },
  messagesWrap: { flex: 1, backgroundColor: '#fff' },
  bubble: {
    maxWidth: '88%',
    padding: 10,
    borderRadius: 10,
  },
  userBubble: {
    alignSelf: 'flex-end',
    backgroundColor: '#1e3a8a',
  },
  botBubble: {
    alignSelf: 'flex-start',
    backgroundColor: '#f1f5f9',
  },
  bubbleText: { fontSize: 13, color: '#0f172a', lineHeight: 18 },
  navBtn: {
    marginTop: 6,
    backgroundColor: '#0284c7',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  navBtnText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 8,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
  },
  micBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtnActive: { backgroundColor: '#fecaca' },
  langBtn: {
    height: 36,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: '#e0e7ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  langBtnText: { fontSize: 11, fontWeight: '800', color: '#1e3a8a' },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
    backgroundColor: '#fff',
  },
  sendBtn: {
    backgroundColor: '#15803d',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  sendText: { color: '#fff', fontWeight: '700', fontSize: 13 },
});
