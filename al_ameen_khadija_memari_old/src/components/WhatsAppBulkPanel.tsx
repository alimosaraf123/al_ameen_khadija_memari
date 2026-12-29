import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { api } from '../lib/api';

type Props = {
  dueRows: any[];
  sdfLogs: any[];
};

const confirmAction = (title: string, message: string): Promise<boolean> => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  }
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Send Now', onPress: () => resolve(true) },
    ]);
  });
};

const notify = (title: string, message: string) => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
};

export default function WhatsAppBulkPanel({ dueRows, sdfLogs }: Props) {
  const [status, setStatus] = useState<any>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const [sendingBulk, setSendingBulk] = useState<'due' | 'sdf' | null>(null);
  const [sendingTest, setSendingTest] = useState(false);
  const [testPhone, setTestPhone] = useState('');
  const [testType, setTestType] = useState<'due' | 'sdf'>('due');
  const [showLogs, setShowLogs] = useState(false);
  const [logs, setLogs] = useState<any[]>([]);
  const [lastResult, setLastResult] = useState<string>('');
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [showNotice, setShowNotice] = useState(false);
  const [noticeAudience, setNoticeAudience] = useState<'new_2027' | 'all' | 'class' | 'custom'>('new_2027');
  const [noticeClass, setNoticeClass] = useState('IX');
  const [noticeSession, setNoticeSession] = useState('');
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeMessage, setNoticeMessage] = useState('');
  const [noticeCustomPhones, setNoticeCustomPhones] = useState('');
  const [noticeCount, setNoticeCount] = useState<number | null>(null);
  const [sendingNotice, setSendingNotice] = useState(false);

  const normClass = (c: any) =>
    String(c || '')
      .trim()
      .toUpperCase()
      .replace(/^CLASS\s*[-:]?\s*/, '');

  const availableClasses = Array.from(
    new Set([
      ...(dueRows || []).map((r: any) => String(r.class_name || '').trim()).filter(Boolean),
      ...(sdfLogs || []).map((s: any) => String(s.class_name || '').trim()).filter(Boolean),
    ])
  ).sort((a, b) => a.localeCompare(b));

  const matchesClass = (cls: any) => {
    if (selectedClass === 'ALL') return true;
    return normClass(cls) === normClass(selectedClass);
  };

  const eligibleDue = (dueRows || [])
    .filter((r: any) => matchesClass(r.class_name))
    .map((r: any) => ({
      reg_no: String(r.registration_no || ''),
      student_name: String(r.student_name || 'Student'),
      phone: String(r.whatsapp || r.phone || ''),
      due_details: String(r.due_month || 'Pending Fees'),
      amount: Number(r.total_due || 0),
    }))
    .filter((x) => x.phone.replace(/\D+/g, '').length >= 10 && x.amount > 0);

  const eligibleSdf = (sdfLogs || [])
    .filter((s: any) => s.status !== 'test' && matchesClass(s.class_name) && Number(s.monthly_due || s.sdf_due_amount || 0) >= 100)
    .map((s: any) => ({
      reg_no: String(s.reg_no || ''),
      student_name: String(s.student_name || 'Student'),
      phone: String(s.father_mobile || s.mother_mobile || s.active_mobile || s.mobile || ''),
      due_details: 'SDF Due',
      amount: Number(s.monthly_due || s.sdf_due_amount || 0),
    }))
    .filter((x) => x.phone.replace(/\D+/g, '').length >= 10);

  const loadStatus = async () => {
    setLoadingStatus(true);
    try {
      const res = await api('/api/whatsapp/status');
      if (res?.success) setStatus(res);
    } catch {
      // ignore initial error
    } finally {
      setLoadingStatus(false);
    }
  };

  const loadLogs = async () => {
    try {
      const res = await api('/api/whatsapp/logs?limit=100');
      if (res?.success) setLogs(res.logs || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const handleSetupTemplates = async () => {
    setSettingUp(true);
    setLastResult('');
    try {
      const res = await api('/api/whatsapp/templates/setup', { method: 'POST' });
      const summary = (res?.results || [])
        .map((r: any) => `${r.name}: ${r.action} (${r.status || r.error || ''})`)
        .join('\n');
      setLastResult(summary || 'Templates checked.');
      await loadStatus();
      notify('Meta Templates Setup', summary || 'Completed.');
    } catch (err: any) {
      notify('Template Setup Error', err?.message || 'Failed to create templates.');
    } finally {
      setSettingUp(false);
    }
  };

  const handleTest = async () => {
    const clean = testPhone.replace(/\D+/g, '');
    if (clean.length < 10) {
      notify('Invalid Number', 'Please enter a valid 10-digit mobile number.');
      return;
    }
    setSendingTest(true);
    try {
      await api('/api/whatsapp/test', {
        method: 'POST',
        body: JSON.stringify({
          phone: clean,
          type: testType,
          reg_no: 'TEST-01',
          student_name: 'Test Student',
          due_details: testType === 'sdf' ? 'SDF Due' : 'November, December',
          amount: testType === 'sdf' ? 450 : 2500,
        }),
      });
      notify('Test Sent', `Bilingual ${testType.toUpperCase()} WhatsApp sent to ${clean}.`);
      await loadStatus();
      if (showLogs) await loadLogs();
    } catch (err: any) {
      notify('Test Failed', err?.message || 'Could not send test message.');
    } finally {
      setSendingTest(false);
    }
  };

  const handleBulkSend = async (type: 'due' | 'sdf') => {
    const rawItems = type === 'due' ? eligibleDue : eligibleSdf;

    if (!rawItems.length) {
      notify('No Recipients', `No valid ${type.toUpperCase()} recipients found for ${selectedClass === 'ALL' ? 'All Classes' : selectedClass}.`);
      return;
    }

    const approxCost = Math.round(rawItems.length * 0.14);
    const ok = await confirmAction(
      `Send Bulk ${type === 'sdf' ? 'SDF' : 'Monthly Due'} WhatsApp (${selectedClass === 'ALL' ? 'All Classes' : `Class ${selectedClass}`})?`,
      `Total recipients: ${rawItems.length}\nEstimated Meta cost: ~₹${approxCost}\nEach message includes BOTH English & Bengali.`
    );
    if (!ok) return;

    setSendingBulk(type);
    setLastResult('');
    try {
      const res = await api('/api/whatsapp/send-bulk', {
        method: 'POST',
        body: JSON.stringify({ type, items: rawItems }),
      });
      const msg = `Sent: ${res.sent || 0} | Failed: ${res.failed || 0} | Total: ${res.total || rawItems.length}`;
      setLastResult(msg);
      notify('Bulk WhatsApp Complete', msg);
      await loadStatus();
      if (showLogs) await loadLogs();
    } catch (err: any) {
      notify('Bulk Send Failed', err?.message || 'Error sending bulk WhatsApp.');
    } finally {
      setSendingBulk(null);
    }
  };

  const tplList: any[] = status?.templates || [];
  const dueTpl = tplList.find((t) => t.name === 'due_fee_reminder_v2' && t.status === 'APPROVED')
    || tplList.find((t) => t.name === 'due_fee_reminder_v2')
    || tplList.find((t) => t.name === 'due_fee_reminder');
  const sdfTpl = tplList.find((t) => t.name === 'sdf_due_reminder_v2' && t.status === 'APPROVED')
    || tplList.find((t) => t.name === 'sdf_due_reminder_v2')
    || tplList.find((t) => t.name === 'sdf_due_reminder');
  const noticeTpl = tplList.find((t) => t.name === 'general_notice');

  const checkNoticeCount = async () => {
    if (noticeAudience === 'custom') {
      const n = noticeCustomPhones.split(/[\s,;]+/).filter((p) => p.replace(/\D+/g, '').length >= 10).length;
      setNoticeCount(n);
      return;
    }
    try {
      const params = new URLSearchParams({ audience: noticeAudience });
      if (noticeAudience === 'class' && noticeClass) params.set('class_name', noticeClass);
      if (noticeSession && noticeAudience !== 'new_2027') params.set('session', noticeSession);
      const res = await api(`/api/whatsapp/recipients?${params.toString()}`);
      if (res?.success) setNoticeCount(Number(res.count || 0));
    } catch {
      setNoticeCount(null);
    }
  };

  const handleSendNotice = async () => {
    if (!noticeTitle.trim() || !noticeMessage.trim()) {
      notify('Required', 'Please enter both Title and Message.');
      return;
    }
    const label =
      noticeAudience === 'new_2027'
        ? '2027-2027 New Admissions'
        : noticeAudience === 'all'
          ? 'All Active Students'
          : noticeAudience === 'class'
            ? `Class ${noticeClass}${noticeSession ? ` (${noticeSession})` : ''}`
            : 'Custom Numbers';
    const ok = await confirmAction(
      `Send General WhatsApp Notice?`,
      `Audience: ${label}\nTitle: ${noticeTitle.trim()}\nEstimated cost: ~₹0.14 per message.`
    );
    if (!ok) return;

    setSendingNotice(true);
    setLastResult('');
    try {
      const res = await api('/api/whatsapp/send-notice', {
        method: 'POST',
        body: JSON.stringify({
          title: noticeTitle.trim(),
          message: noticeMessage.trim(),
          audience: noticeAudience,
          class_name: noticeClass,
          session: noticeSession,
          custom_phones: noticeCustomPhones,
        }),
      });
      const msg = `General Notice Sent: ${res.sent || 0} | Failed: ${res.failed || 0} | Total: ${res.total || 0}`;
      setLastResult(msg);
      notify('General WhatsApp Complete', msg);
      await loadStatus();
      if (showLogs) await loadLogs();
    } catch (err: any) {
      notify('Send Failed', err?.message || 'Could not send general WhatsApp notice.');
    } finally {
      setSendingNotice(false);
    }
  };

  return (
    <View style={ws.card}>
      <View style={ws.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={ws.title}>💬 Official WhatsApp Bulk Message (English + বাংলা)</Text>
          <Text style={ws.subtitle}>
            Meta Cloud API (+91 74790 20344) • Utility Template (~₹0.12–0.15/msg) • No ban risk
          </Text>
        </View>
        <View style={ws.actionRow}>
          <TouchableOpacity
            disabled={loadingStatus}
            onPress={() => void loadStatus()}
            style={[ws.btn, { backgroundColor: '#475569' }, loadingStatus && { opacity: 0.6 }]}
          >
            {loadingStatus ? <ActivityIndicator size="small" color="#fff" /> : <Text style={ws.btnText}>↻ Status</Text>}
          </TouchableOpacity>
          <TouchableOpacity
            disabled={settingUp}
            onPress={handleSetupTemplates}
            style={[ws.btn, ws.btnTeal, settingUp && { opacity: 0.6 }]}
          >
            {settingUp ? <ActivityIndicator size="small" color="#fff" /> : <Text style={ws.btnText}>⚡ Setup Templates</Text>}
          </TouchableOpacity>
          <TouchableOpacity
            disabled={Boolean(sendingBulk)}
            onPress={() => handleBulkSend('due')}
            style={[ws.btn, ws.btnGreen, Boolean(sendingBulk) && { opacity: 0.6 }]}
          >
            {sendingBulk === 'due' ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={ws.btnText}>📤 Send Bulk Due ({eligibleDue.length})</Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            disabled={Boolean(sendingBulk)}
            onPress={() => handleBulkSend('sdf')}
            style={[ws.btn, ws.btnAmber, Boolean(sendingBulk) && { opacity: 0.6 }]}
          >
            {sendingBulk === 'sdf' ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={ws.btnText}>📤 Send Bulk SDF ({eligibleSdf.length})</Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              const next = !showNotice;
              setShowNotice(next);
              if (next) void checkNoticeCount();
            }}
            style={[ws.btn, { backgroundColor: '#2563eb' }]}
          >
            <Text style={ws.btnText}>{showNotice ? '▲ Hide Notice' : '📢 General Notice'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={async () => {
              const next = !showLogs;
              setShowLogs(next);
              if (next) await loadLogs();
            }}
            style={[ws.btn, ws.btnDark]}
          >
            <Text style={ws.btnText}>{showLogs ? '▲ Hide Logs' : `📋 WA Logs (${status?.stats?.total_sent || 0})`}</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={ws.badgesRow}>
        <View style={[ws.badge, { backgroundColor: status?.configured ? '#dcfce7' : '#fee2e2' }]}>
          <Text style={[ws.badgeText, { color: status?.configured ? '#166534' : '#991b1b' }]}>
            {loadingStatus ? 'Checking...' : status?.configured ? 'API: CONNECTED' : 'API: NOT CONFIGURED'}
          </Text>
        </View>
        <View style={[ws.badge, { backgroundColor: dueTpl?.status === 'APPROVED' ? '#dcfce7' : '#fef3c7' }]}>
          <Text style={[ws.badgeText, { color: dueTpl?.status === 'APPROVED' ? '#166534' : '#92400e' }]}>
            due_fee_reminder: {dueTpl?.status || 'NOT CREATED'}
          </Text>
        </View>
        <View style={[ws.badge, { backgroundColor: sdfTpl?.status === 'APPROVED' ? '#dcfce7' : '#fef3c7' }]}>
          <Text style={[ws.badgeText, { color: sdfTpl?.status === 'APPROVED' ? '#166534' : '#92400e' }]}>
            sdf_due_reminder: {sdfTpl?.status || 'NOT CREATED'}
          </Text>
        </View>
        <View style={[ws.badge, { backgroundColor: noticeTpl?.status === 'APPROVED' ? '#dcfce7' : '#fef3c7' }]}>
          <Text style={[ws.badgeText, { color: noticeTpl?.status === 'APPROVED' ? '#166534' : '#92400e' }]}>
            general_notice: {noticeTpl?.status || 'NOT CREATED'}
          </Text>
        </View>
        <View style={[ws.badge, { backgroundColor: '#e0f2fe' }]}>
          <Text style={[ws.badgeText, { color: '#075985' }]}>
            Today Sent: {status?.stats?.sent_today || 0} | Failed: {status?.stats?.total_failed || 0}
          </Text>
        </View>
      </View>

      {availableClasses.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10, alignItems: 'center' }}>
          <Text style={{ fontSize: 12, fontWeight: '800', color: '#14532d', marginRight: 2 }}>Class Filter:</Text>
          {['ALL', ...availableClasses].map((cls) => {
            const active = selectedClass === cls;
            return (
              <TouchableOpacity
                key={cls}
                onPress={() => setSelectedClass(cls)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 6,
                  backgroundColor: active ? '#14532d' : '#dcfce7',
                  borderWidth: 1,
                  borderColor: active ? '#14532d' : '#86efac',
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '800', color: active ? '#ffffff' : '#14532d' }}>
                  {cls === 'ALL' ? 'All Classes' : cls}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {status?.template_error ? (
        <Text style={[ws.resultText, { backgroundColor: '#fee2e2', color: '#991b1b' }]}>
          Meta API Error: {status.template_error}
        </Text>
      ) : null}

      {lastResult ? <Text style={ws.resultText}>{lastResult}</Text> : null}

      <View style={ws.testRow}>
        <TextInput
          value={testPhone}
          onChangeText={setTestPhone}
          placeholder="Test 10-digit WhatsApp No"
          keyboardType="phone-pad"
          style={ws.testInput}
        />
        <TouchableOpacity
          onPress={() => setTestType(testType === 'due' ? 'sdf' : 'due')}
          style={[ws.badge, { backgroundColor: '#e2e8f0', paddingVertical: 8 }]}
        >
          <Text style={[ws.badgeText, { color: '#0f172a' }]}>Mode: {testType.toUpperCase()}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          disabled={sendingTest}
          onPress={handleTest}
          style={[ws.btn, ws.btnPurple, sendingTest && { opacity: 0.6 }]}
        >
          {sendingTest ? <ActivityIndicator size="small" color="#fff" /> : <Text style={ws.btnText}>Test WA</Text>}
        </TouchableOpacity>
      </View>

      {showNotice && (
        <View style={{ marginTop: 12, padding: 12, backgroundColor: '#eff6ff', borderWidth: 1, borderColor: '#93c5fd', borderRadius: 10, gap: 8 }}>
          <Text style={{ fontSize: 14, fontWeight: '900', color: '#1e3a8a' }}>
            📢 Send General WhatsApp Notice (বাংলা / English)
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            {([
              ['new_2027', '2027-2027 New Admissions'],
              ['all', 'All Active'],
              ['class', 'Class-wise'],
              ['custom', 'Custom Numbers'],
            ] as const).map(([key, label]) => (
              <TouchableOpacity
                key={key}
                onPress={() => {
                  setNoticeAudience(key);
                  setNoticeCount(null);
                }}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 6,
                  backgroundColor: noticeAudience === key ? '#1d4ed8' : '#dbeafe',
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '800', color: noticeAudience === key ? '#fff' : '#1e3a8a' }}>
                  {label}
                </Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity onPress={checkNoticeCount} style={[ws.btn, { backgroundColor: '#475569', paddingVertical: 5 }]}>
              <Text style={ws.btnText}>Count{noticeCount !== null ? `: ${noticeCount}` : ''}</Text>
            </TouchableOpacity>
          </View>

          {noticeAudience === 'class' && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <TextInput
                value={noticeClass}
                onChangeText={setNoticeClass}
                placeholder="Class (e.g. X, IX, XI-Sc.)"
                style={[ws.testInput, { width: 170, borderColor: '#93c5fd' }]}
              />
              <TextInput
                value={noticeSession}
                onChangeText={setNoticeSession}
                placeholder="Session optional (e.g. 2027-2028)"
                style={[ws.testInput, { width: 220, borderColor: '#93c5fd' }]}
              />
            </View>
          )}

          {noticeAudience === 'custom' && (
            <TextInput
              value={noticeCustomPhones}
              onChangeText={setNoticeCustomPhones}
              placeholder="Enter 10-digit numbers separated by comma or newline"
              multiline
              style={[ws.testInput, { width: '100%', minHeight: 54, borderColor: '#93c5fd' }]}
            />
          )}

          <TextInput
            value={noticeTitle}
            onChangeText={setNoticeTitle}
            placeholder="Title / শিরোনাম (e.g. 2027 New Admission Reporting Date)"
            style={[ws.testInput, { width: '100%', borderColor: '#93c5fd' }]}
          />
          <TextInput
            value={noticeMessage}
            onChangeText={setNoticeMessage}
            placeholder="Message / বার্তা (বাংলা বা ইংরেজিতে লিখুন — মিশনে আসার তারিখ ও কী কী আনতে হবে...)"
            multiline
            style={[ws.testInput, { width: '100%', minHeight: 80, borderColor: '#93c5fd', textAlignVertical: 'top' }]}
          />
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
            <TouchableOpacity
              disabled={sendingNotice}
              onPress={handleSendNotice}
              style={[ws.btn, { backgroundColor: '#1d4ed8', paddingHorizontal: 18, paddingVertical: 10 }, sendingNotice && { opacity: 0.6 }]}
            >
              {sendingNotice ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={ws.btnText}>📤 Send General WhatsApp</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      )}

      {showLogs && (
        <ScrollView horizontal style={{ marginTop: 10 }}>
          <View style={{ minWidth: 760 }}>
            <View style={[ws.logRow, { backgroundColor: '#bbf7d0' }]}>
              <Text style={[ws.logHead, { width: 55 }]}>Type</Text>
              <Text style={[ws.logHead, { width: 85 }]}>Reg No</Text>
              <Text style={[ws.logHead, { width: 150 }]}>Student</Text>
              <Text style={[ws.logHead, { width: 120 }]}>Phone</Text>
              <Text style={[ws.logHead, { width: 85 }]}>Amount</Text>
              <Text style={[ws.logHead, { width: 70 }]}>Status</Text>
              <Text style={[ws.logHead, { width: 190 }]}>Time / Error</Text>
            </View>
            {logs.map((l: any) => (
              <View key={l.id} style={ws.logRow}>
                <Text style={{ width: 55, fontSize: 12, fontWeight: '700' }}>{String(l.reminder_type || '').toUpperCase()}</Text>
                <Text style={{ width: 85, fontSize: 12 }}>{l.reg_no}</Text>
                <Text style={{ width: 150, fontSize: 12 }}>{l.student_name}</Text>
                <Text style={{ width: 120, fontSize: 12 }}>{l.phone}</Text>
                <Text style={{ width: 85, fontSize: 12 }}>₹{Number(l.amount || 0).toFixed(0)}</Text>
                <Text style={{ width: 70, fontSize: 12, fontWeight: '700', color: l.status === 'sent' ? '#15803d' : '#b91c1c' }}>
                  {l.status}
                </Text>
                <Text style={{ width: 190, fontSize: 11, color: '#475569' }}>
                  {l.error_message ? l.error_message : new Date(l.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                </Text>
              </View>
            ))}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const ws = StyleSheet.create({
  card: {
    backgroundColor: '#f0fdf4',
    borderWidth: 1.5,
    borderColor: '#22c55e',
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
  },
  headerRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  title: { fontSize: 16, fontWeight: '900', color: '#14532d' },
  subtitle: { fontSize: 12.5, color: '#166534', marginTop: 2 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  btn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  btnTeal: { backgroundColor: '#0f766e' },
  btnGreen: { backgroundColor: '#16a34a' },
  btnAmber: { backgroundColor: '#d97706' },
  btnDark: { backgroundColor: '#1e293b' },
  btnPurple: { backgroundColor: '#7c3aed' },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 12.5 },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },
  badgeText: { fontSize: 12, fontWeight: '800' },
  resultText: { marginTop: 8, fontSize: 12.5, fontWeight: '700', color: '#14532d', backgroundColor: '#dcfce7', padding: 8, borderRadius: 6 },
  testRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 10 },
  testInput: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#86efac', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, width: 200, fontSize: 13 },
  logRow: { flexDirection: 'row', paddingVertical: 6, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: '#dcfce7', alignItems: 'center' },
  logHead: { fontSize: 12, fontWeight: '800', color: '#14532d' },
});
