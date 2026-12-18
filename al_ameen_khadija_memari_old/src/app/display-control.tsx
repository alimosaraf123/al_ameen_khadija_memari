import React, { useEffect, useRef, useState } from 'react';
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
import { useRouter } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import AcademyHeader from '../components/AcademyHeader';
import DatePickerField from '../components/DatePickerField';
import { api, getApiBase, imageUrl } from '../lib/api';
import { getToken } from '../lib/auth';

const MODES = [
  ['display', 'Display'],
  ['routine', 'Routine'],
  ['notice', 'Notice'],
  ['weekly_exam', 'Weekly Test'],
  ['result', 'Result'],
  ['seating_arrangement', 'Seating Arrangement'],
  ['video', '🎬 VDO'],
] as const;

export interface WeeklyItem {
  class_name: string;
  subject: string;
  time: string;
  from_time?: string;
  to_time?: string;
  full_marks: string;
  syllabus: string;
}

export const CLASS_OPTIONS = [
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XA',
  'XB',
  'XI',
  'XI-Sc.',
  'XI-Arts',
  'XII',
  'XII-Sc.',
  'XII-Arts',
];

export const SUBJECT_OPTIONS = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'Bengali',
  'English',
  'English-I',
  'English-II',
  'History',
  'Geography',
  'Life Science',
  'Physical Science',
  'Arabic',
  'Computer',
  'Hindi',
  'Art',
  'Science',
];

const splitTime = (timeStr: string) => {
  const s = String(timeStr || '').trim();
  const parts = s.split(/\s*-\s*|\s+to\s+/i);
  return {
    from_time: parts[0]?.trim() || '',
    to_time: parts[1]?.trim() || '',
  };
};

const fromText = (text: string): WeeklyItem[] =>
  text
    .split(/\n+/)
    .map(x => x.split('|').map(y => y.trim()))
    .filter(parts => parts.some(Boolean))
    .map(parts => {
      const className = parts[0] || '';
      const subject = parts[1] || '';
      const timeStr = parts[2] || '';
      const times = splitTime(timeStr);
      if (parts.length >= 5) {
        return {
          class_name: className,
          subject: subject,
          time: timeStr,
          from_time: times.from_time,
          to_time: times.to_time,
          full_marks: parts[3] || '',
          syllabus: parts.slice(4).join(' | ') || '',
        };
      }
      return {
        class_name: className,
        subject: subject,
        time: timeStr,
        from_time: times.from_time,
        to_time: times.to_time,
        full_marks: '',
        syllabus: parts[3] || '',
      };
    });

const toText = (items: WeeklyItem[]): string =>
  (items || [])
    .map(x => {
      const time = x.time || [x.from_time, x.to_time].filter(Boolean).join(' - ');
      return [x.class_name, x.subject, time, x.full_marks || '', x.syllabus].join(' | ');
    })
    .join('\n');

const DEFAULTS: any = {
  v_x_start_time: '10:00',
  v_x_end_time: '15:00',
  xi_xii_start_time: '06:00',
  xi_xii_end_time: '13:00',
  coaching_start_time: '18:00',
  coaching_end_time: '21:15',
  weekly_start_time: '06:00',
  weekly_end_time: '13:00',
  weekly_test_date: null,
  result_start_time: '06:00',
  result_end_time: '13:00',
};

const initial = {
  mode: 'display',
  routine_group: 'all',
  class_end_time: '15:00',
  coaching_start_time: '18:00',
  coaching_end_time: '21:15',
  v_x_start_time: '10:00',
  v_x_end_time: '15:00',
  xi_xii_start_time: '06:00',
  xi_xii_end_time: '13:00',
  weekly_start_time: '06:00',
  weekly_end_time: '13:00',
  weekly_test_date: '',
  result_start_time: '06:00',
  result_end_time: '13:00',
  result_type: 'weekly',
  result_exam_id: null,
  weekly_result_batch_id: null,
  display_notices: [] as any[],
  display_videos: [] as any[],
  weekly_exam_items: [] as WeeklyItem[],
};

const TIME_PICKER_OPTIONS: { value: string; label: string }[] = (() => {
  const opts: { value: string; label: string }[] = [{ value: 'off', label: 'Off' }];
  for (let h = 0; h < 24; h++) {
    for (let m = 0; m < 60; m += 5) {
      const hh = String(h).padStart(2, '0');
      const mm = String(m).padStart(2, '0');
      const val = `${hh}:${mm}`;
      const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
      const ampm = h < 12 ? 'AM' : 'PM';
      opts.push({ value: val, label: `${String(h12).padStart(2, '0')}:${mm} ${ampm} (${val})` });
    }
  }
  return opts;
})();

const TimeSelect = ({
  value,
  onChange,
  placeholder = '06:00',
  style,
  allowOff = true,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  style?: any;
  allowOff?: boolean;
}) => {
  const current = String(value || '').trim();
  if (Platform.OS === 'web') {
    const baseOpts = allowOff ? TIME_PICKER_OPTIONS : TIME_PICKER_OPTIONS.filter(o => o.value !== 'off');
    const options = baseOpts.some(o => o.value === current) || !current
      ? (allowOff ? baseOpts : [{ value: '', label: `-- ${placeholder} --` }, ...baseOpts])
      : [{ value: current, label: current }, ...baseOpts];
    return (
      <View style={[{ flex: 1, minWidth: 130 }, style]}>
        <select
          value={current || (allowOff ? placeholder : '')}
          onChange={(e: any) => onChange(e.target.value)}
          style={{
            width: '100%',
            padding: '10px 12px',
            borderRadius: 7,
            border: '1px solid #cbd5e1',
            backgroundColor: '#ffffff',
            fontSize: 15,
            fontWeight: '600',
            color: '#0f172a',
            cursor: 'pointer',
            outline: 'none',
          }}
        >
          {options.map(o => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </View>
    );
  }
  return (
    <TextInput
      value={current}
      onChangeText={onChange}
      style={[s.input, s.time, style]}
      placeholder={placeholder}
    />
  );
};

export default function DisplayControl() {
  const router = useRouter();
  const [settings, setSettings] = useState<any>(initial);
  const settingsRef = useRef<any>(initial);
  const [terminalResults, setTerminalResults] = useState<any[]>([]);
  const [weeklyResults, setWeeklyResults] = useState<any[]>([]);
  const [weeklyText, setWeeklyText] = useState('');
  const [weeklyItems, setWeeklyItems] = useState<WeeklyItem[]>([
    { class_name: '', subject: '', time: '', from_time: '', to_time: '', full_marks: '', syllabus: '' },
  ]);
  const [videoTitle, setVideoTitle] = useState('');
  const [videoUrlInput, setVideoUrlInput] = useState('');
  const [videoSourceType, setVideoSourceType] = useState<'youtube' | 'facebook' | 'file'>('youtube');
  const [videoStartTime, setVideoStartTime] = useState('06:00');
  const [videoEndTime, setVideoEndTime] = useState('23:00');
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const weeklyItemsRef = useRef<WeeklyItem[]>(weeklyItems);
  const [showBulkText, setShowBulkText] = useState(false);

  const addWeeklyRow = () => {
    const next: WeeklyItem[] = [
      ...weeklyItemsRef.current,
      { class_name: '', subject: '', time: '', from_time: '', to_time: '', full_marks: '', syllabus: '' },
    ];
    weeklyItemsRef.current = next;
    setWeeklyItems(next);
    setWeeklyText(toText(next));
  };

  const updateWeeklyRow = (index: number, key: keyof WeeklyItem, value: string) => {
    const next = weeklyItemsRef.current.map((row, i) =>
      i === index ? { ...row, [key]: value } : row
    );
    weeklyItemsRef.current = next;
    setWeeklyItems(next);
    setWeeklyText(toText(next));
  };

  const updateWeeklyTime = (index: number, field: 'from_time' | 'to_time', val: string) => {
    const next = weeklyItemsRef.current.map((row, i) => {
      if (i !== index) return row;
      const from_time = field === 'from_time' ? val : (row.from_time || '');
      const to_time = field === 'to_time' ? val : (row.to_time || '');
      const time = [from_time, to_time].filter(Boolean).join(' - ');
      return { ...row, [field]: val, time };
    });
    weeklyItemsRef.current = next;
    setWeeklyItems(next);
    setWeeklyText(toText(next));
  };

  const removeWeeklyRow = (index: number) => {
    let next = weeklyItemsRef.current.filter((_, i) => i !== index);
    if (next.length === 0) {
      next = [{ class_name: '', subject: '', time: '', from_time: '', to_time: '', full_marks: '', syllabus: '' }];
    }
    weeklyItemsRef.current = next;
    setWeeklyItems(next);
    setWeeklyText(toText(next));
  };

  const onBulkTextChange = (text: string) => {
    setWeeklyText(text);
    const parsed = fromText(text);
    const items =
      parsed.length > 0
        ? parsed
        : [{ class_name: '', subject: '', time: '', from_time: '', to_time: '', full_marks: '', syllabus: '' }];
    weeklyItemsRef.current = items;
    setWeeklyItems(items);
  };
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [editId, setEditId] = useState<string | null>(null);
  const [resultSubTab, setResultSubTab] = useState<'weekly' | 'terminal'>('weekly');
  const [notice, setNotice] = useState({
    title: '',
    text: '',
    start: '06:00',
    end: '23:00',
    file: null as any,
  });

  const load = async () => {
    try {
      const control = await api('/api/display-board/control');
      const loaded = control.settings || initial;
      if (loaded.mode === 'auto') loaded.mode = 'display';
      loaded.routine_group = 'all';
      setSettings(loaded);
      settingsRef.current = loaded;
      const loadedItems: WeeklyItem[] =
        loaded.weekly_exam_items && loaded.weekly_exam_items.length > 0
          ? loaded.weekly_exam_items.map((it: any) => {
              const times = splitTime(it.time);
              return {
                class_name: String(it.class_name || ''),
                subject: String(it.subject || ''),
                time: String(it.time || ''),
                from_time: it.from_time || times.from_time,
                to_time: it.to_time || times.to_time,
                full_marks: String(it.full_marks || ''),
                syllabus: String(it.syllabus || ''),
              };
            })
          : [{ class_name: '', subject: '', time: '', from_time: '', to_time: '', full_marks: '', syllabus: '' }];
      setWeeklyItems(loadedItems);
      weeklyItemsRef.current = loadedItems;
      setWeeklyText(toText(loadedItems));
      setAuthError('');
      if (loaded.result_type === 'terminal') setResultSubTab('terminal');
      else setResultSubTab('weekly');

      const [terminal, weeklyData] = await Promise.allSettled([
        api('/api/terminal-exams/published'),
        api('/api/marks/weekly-tests'),
      ]);
      setTerminalResults(terminal.status === 'fulfilled' ? terminal.value.exams || [] : []);
      setWeeklyResults(
        weeklyData.status === 'fulfilled'
          ? (weeklyData.value.tests || []).filter((x: any) => x.locked && x.is_published)
          : []
      );
    } catch (e: any) {
      console.error('Display Control load error:', e);
      setAuthError(e.message || 'Admin login is required.');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const put = async (next?: any) => {
    setBusy(true);
    const toSend = next || settingsRef.current;
    try {
      const validItems = weeklyItemsRef.current.filter(
        x =>
          (x.class_name && x.class_name.trim()) ||
          (x.subject && x.subject.trim()) ||
          (x.syllabus && x.syllabus.trim())
      );
      const saved = await api('/api/display-board/control', {
        method: 'PUT',
        body: JSON.stringify({
          ...toSend,
          mode: toSend.mode === 'display' ? 'display' : toSend.mode,
          routine_group: 'all',
          weekly_exam_items: validItems,
        }),
      });
      const updated = saved.settings;
      if (updated.mode === 'auto') updated.mode = 'display';
      updated.routine_group = 'all';
      setSettings(updated);
      settingsRef.current = updated;
      const updatedItems: WeeklyItem[] =
        updated.weekly_exam_items && updated.weekly_exam_items.length > 0
          ? updated.weekly_exam_items.map((it: any) => {
              const times = splitTime(it.time);
              return {
                class_name: String(it.class_name || ''),
                subject: String(it.subject || ''),
                time: String(it.time || ''),
                from_time: it.from_time || times.from_time,
                to_time: it.to_time || times.to_time,
                full_marks: String(it.full_marks || ''),
                syllabus: String(it.syllabus || ''),
              };
            })
          : [{ class_name: '', subject: '', time: '', from_time: '', to_time: '', full_marks: '', syllabus: '' }];
      setWeeklyItems(updatedItems);
      weeklyItemsRef.current = updatedItems;
      setWeeklyText(toText(updatedItems));
      return true;
    } catch (e: any) {
      Alert.alert('Display Board', e.message || 'Could not save.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const board = () => {
    if (Platform.OS === 'web') window.open('/display-board', '_blank');
    else router.push('/display-board' as any);
  };

  const changeMode = async (id: string) => {
    const next = { ...settingsRef.current, mode: id };
    settingsRef.current = next;
    setSettings(next);
    await put(next);
  };

  const toggleRoutine = async (start: string, end: string, label = 'Routine') => {
    const current = settingsRef.current;
    const isOff = current[start] === 'off' || current[end] === 'off';
    const next = {
      ...current,
      [start]: isOff ? DEFAULTS[start] || '06:00' : 'off',
      [end]: isOff ? DEFAULTS[end] || '13:00' : 'off',
      ...(start === 'result_start_time' || start === 'seating_start_time' ? { mode: 'display' } : {}),
    };
    settingsRef.current = { ...next, mode: current.mode };
    setSettings({ ...next, mode: current.mode });
    if (await put(next)) {
      if (current.mode !== settingsRef.current.mode) {
        const keepTab = { ...settingsRef.current, mode: current.mode };
        settingsRef.current = keepTab;
        setSettings(keepTab);
      }
      Alert.alert(isOff ? `${label} On` : `${label} Off`, `${label} is now ${isOff ? 'on' : 'off'} on the projector.`);
    } else {
      await load();
      const keepTab = { ...settingsRef.current, mode: current.mode };
      settingsRef.current = keepTab;
      setSettings(keepTab);
    }
  };

  const chooseFile = async () => {
    try {
      const r = await DocumentPicker.getDocumentAsync({
        type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
        copyToCacheDirectory: true,
      });
      if (!r.canceled && r.assets && r.assets.length > 0) {
        setNotice(o => ({ ...o, file: r.assets[0] }));
      }
    } catch (e: any) {
      Alert.alert('File Picker', e.message || 'Could not select file.');
    }
  };

  const addNotice = async () => {
    if (!notice.title.trim()) {
      return Alert.alert('Notice title required', 'Enter a notice title.');
    }
    setBusy(true);
    try {
      let attachment_url: string | null = null;
      let file_type = 'image';
      if (notice.file) {
        const form = new FormData();
        const f = notice.file;
        const isPdf =
          f.mimeType === 'application/pdf' ||
          String(f.name || '').toLowerCase().endsWith('.pdf');
        file_type = isPdf ? 'pdf' : 'image';
        if (f.file) {
          form.append('image', f.file);
        } else {
          form.append('image', {
            uri: f.uri,
            name: f.name || (isPdf ? 'notice.pdf' : 'notice.jpg'),
            type: f.mimeType || (isPdf ? 'application/pdf' : 'image/jpeg'),
          } as any);
        }
        const uploaded = await api('/api/notices/image', { method: 'POST', body: form });
        attachment_url = uploaded.url;
      }

      const next = {
        ...settingsRef.current,
        mode: 'notice',
        display_notices: [
          ...settingsRef.current.display_notices,
          {
            id: `display-${Date.now()}`,
            title: notice.title.trim(),
            notice_text: notice.text.trim(),
            attachment_url,
            file_type,
            start_time: notice.start || '06:00',
            end_time: notice.end || '23:00',
            active: true,
          },
        ],
      };
      settingsRef.current = next;
      setSettings(next);
      await put(next);
      setNotice({ title: '', text: '', start: '06:00', end: '23:00', file: null });
      Alert.alert('Notice Added', 'Notice has been uploaded and added to the projector.');
    } catch (e: any) {
      Alert.alert('Notice Upload Error', e.message || 'Could not save notice.');
    } finally {
      setBusy(false);
    }
  };

  const updateNotice = (id: string, key: string, value: any) => {
    const next = {
      ...settingsRef.current,
      display_notices: settingsRef.current.display_notices.map((n: any) =>
        n.id === id ? { ...n, [key]: value } : n
      ),
    };
    settingsRef.current = next;
    setSettings(next);
  };

  const toggleNotice = async (n: any) => {
    const next = {
      ...settingsRef.current,
      display_notices: settingsRef.current.display_notices.map((x: any) =>
        x.id === n.id ? { ...x, active: !x.active } : x
      ),
    };
    settingsRef.current = next;
    setSettings(next);
    if (!(await put(next))) await load();
  };

  const removeNotice = async (id: string) => {
    const next = {
      ...settingsRef.current,
      display_notices: settingsRef.current.display_notices.filter((n: any) => n.id !== id),
    };
    settingsRef.current = next;
    setSettings(next);
    if (await put(next)) setEditId(null);
  };

  const handleSave = async () => {
    const ok = await put();
    if (ok) Alert.alert('Saved', 'Display settings have been saved successfully.');
  };

  const isRoutineOn = (start: string, end: string) =>
    settings[start] !== 'off' && settings[end] !== 'off';

  // ---------------- Sub-views ----------------

  const renderDashboard = () => {
    const vxOn = isRoutineOn('v_x_start_time', 'v_x_end_time');
    const xiOn = isRoutineOn('xi_xii_start_time', 'xi_xii_end_time');
    const coachOn = isRoutineOn('coaching_start_time', 'coaching_end_time');
    const weeklyOn = isRoutineOn('weekly_start_time', 'weekly_end_time');
    const resultOn = isRoutineOn('result_start_time', 'result_end_time');
    const activeNotices = (settings.display_notices || []).filter((n: any) => n.active);

    const activeList = [
      vxOn && 'Class V–X Routine',
      xiOn && 'Class XI–XII Routine',
      coachOn && 'Coaching Routine',
      activeNotices.length > 0 && `${activeNotices.length} Notice(s)`,
      weeklyOn && 'Weekly Test',
      resultOn && 'Result',
    ].filter(Boolean);

    return (
      <View style={s.dashboardContainer}>
        <View style={s.statusBanner}>
          <Text style={s.bannerTitle}>Display Status Overview (প্রজেক্টর স্ট্যাটাস)</Text>
          <Text style={s.bannerSub}>
            বর্তমানে যা চালু আছে: {activeList.length ? activeList.join(' • ') : 'সব বন্ধ আছে (All Off)'}
          </Text>
        </View>

        {/* Routine Overview Card */}
        <View style={s.dashCard}>
          <View style={s.dashCardHeader}>
            <Text style={s.dashCardTitle}>1. Routine Status (রুটিন)</Text>
            <TouchableOpacity onPress={() => changeMode('routine')} style={s.dashActionBtn}>
              <Text style={s.dashActionBtnText}>Edit Routine →</Text>
            </TouchableOpacity>
          </View>
          <View style={s.dashRow}>
            <Text style={s.dashItemLabel}>Class V–X Routine:</Text>
            <View style={s.dashStatusGroup}>
              <Text style={s.dashTimeText}>{vxOn ? `${settings.v_x_start_time} - ${settings.v_x_end_time}` : 'Disabled'}</Text>
              <View style={[s.badge, vxOn ? s.badgeOn : s.badgeOff]}>
                <Text style={s.badgeText}>{vxOn ? 'ON' : 'OFF'}</Text>
              </View>
            </View>
          </View>
          <View style={s.dashRow}>
            <Text style={s.dashItemLabel}>Class XI–XII Routine:</Text>
            <View style={s.dashStatusGroup}>
              <Text style={s.dashTimeText}>{xiOn ? `${settings.xi_xii_start_time} - ${settings.xi_xii_end_time}` : 'Disabled'}</Text>
              <View style={[s.badge, xiOn ? s.badgeOn : s.badgeOff]}>
                <Text style={s.badgeText}>{xiOn ? 'ON' : 'OFF'}</Text>
              </View>
            </View>
          </View>
          <View style={s.dashRow}>
            <Text style={s.dashItemLabel}>Coaching Routine:</Text>
            <View style={s.dashStatusGroup}>
              <Text style={s.dashTimeText}>{coachOn ? `${settings.coaching_start_time} - ${settings.coaching_end_time}` : 'Disabled'}</Text>
              <View style={[s.badge, coachOn ? s.badgeOn : s.badgeOff]}>
                <Text style={s.badgeText}>{coachOn ? 'ON' : 'OFF'}</Text>
              </View>
            </View>
          </View>
          <Text style={s.help}>
            রোটেশন মোড:{' '}
            {settings.routine_group === 'all'
              ? 'সব সক্রিয় রুটিন প্রতি ৫ সেকেন্ড পর পর ঘুরবে'
              : `শুধুমাত্র ${settings.routine_group}`}
          </Text>
        </View>

        {/* Notice Overview Card */}
        <View style={s.dashCard}>
          <View style={s.dashCardHeader}>
            <Text style={s.dashCardTitle}>
              2. Notice Status ({activeNotices.length} active notices)
            </Text>
            <TouchableOpacity onPress={() => changeMode('notice')} style={s.dashActionBtn}>
              <Text style={s.dashActionBtnText}>Manage Notices →</Text>
            </TouchableOpacity>
          </View>
          {activeNotices.length ? (
            activeNotices.map((n: any, idx: number) => {
              const isPdf =
                n.file_type === 'pdf' ||
                String(n.attachment_url || '').toLowerCase().endsWith('.pdf');
              return (
                <View key={n.id || idx} style={s.dashNoticeRow}>
                  <Text style={s.dashNoticeTitle}>• {n.title || 'Untitled Notice'}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {n.attachment_url ? (
                      <View style={[s.fileTypeBadge, isPdf ? s.pdfBadge : s.jpgBadge]}>
                        <Text style={s.fileTypeBadgeText}>{isPdf ? 'PDF' : 'JPG'}</Text>
                      </View>
                    ) : null}
                    <Text style={s.dashTimeText}>{n.start_time} - {n.end_time}</Text>
                    <View style={[s.badge, s.badgeOn]}>
                      <Text style={s.badgeText}>ON</Text>
                    </View>
                  </View>
                </View>
              );
            })
          ) : (
            <Text style={s.emptyNoticeText}>কোনো active notice চালু নেই।</Text>
          )}
        </View>

        {/* Weekly Test Overview Card */}
        <View style={s.dashCard}>
          <View style={s.dashCardHeader}>
            <Text style={s.dashCardTitle}>3. Weekly Test Schedule</Text>
            <TouchableOpacity onPress={() => changeMode('weekly_exam')} style={s.dashActionBtn}>
              <Text style={s.dashActionBtnText}>Edit Weekly Test →</Text>
            </TouchableOpacity>
          </View>
          <View style={s.dashRow}>
            <Text style={s.dashItemLabel}>Display Status:</Text>
            <View style={s.dashStatusGroup}>
              <Text style={s.dashTimeText}>{weeklyOn ? `${settings.weekly_start_time} - ${settings.weekly_end_time}` : 'Disabled'}</Text>
              <View style={[s.badge, weeklyOn ? s.badgeOn : s.badgeOff]}>
                <Text style={s.badgeText}>{weeklyOn ? 'ON' : 'OFF'}</Text>
              </View>
            </View>
          </View>
          <Text style={s.help}>
            Schedule Items:{' '}
            {(settings.weekly_exam_items || []).length
              ? `${settings.weekly_exam_items.length} items configured`
              : 'None'}
          </Text>
        </View>

        {/* Result Overview Card */}
        <View style={s.dashCard}>
          <View style={s.dashCardHeader}>
            <Text style={s.dashCardTitle}>4. Result Display</Text>
            <TouchableOpacity onPress={() => changeMode('result')} style={s.dashActionBtn}>
              <Text style={s.dashActionBtnText}>Configure Result →</Text>
            </TouchableOpacity>
          </View>
          <View style={s.dashRow}>
            <Text style={s.dashItemLabel}>Display Status:</Text>
            <View style={s.dashStatusGroup}>
              <Text style={s.dashTimeText}>{resultOn ? `${settings.result_start_time} - ${settings.result_end_time}` : 'Disabled'}</Text>
              <View style={[s.badge, resultOn ? s.badgeOn : s.badgeOff]}>
                <Text style={s.badgeText}>{resultOn ? 'ON' : 'OFF'}</Text>
              </View>
            </View>
          </View>
          <Text style={s.help}>
            Result Type: {settings.result_type === 'weekly' ? 'Weekly Test Result' : 'Terminal Exam Result'}
            {settings.result_type === 'weekly' && settings.weekly_result_batch_id
              ? ` (Batch ID: ${settings.weekly_result_batch_id})`
              : ''}
            {settings.result_type !== 'weekly' && settings.result_exam_id
              ? ` (Exam ID: ${settings.result_exam_id})`
              : ''}
          </Text>
        </View>

        <View style={s.dashCard}>
          <View style={s.dashCardHeader}>
            <Text style={s.dashCardTitle}>5. Seating Arrangement</Text>
            <TouchableOpacity onPress={() => changeMode('seating_arrangement')} style={s.dashActionBtn}>
              <Text style={s.dashActionBtnText}>Configure Seating →</Text>
            </TouchableOpacity>
          </View>
          <View style={s.dashRow}>
            <Text style={s.dashItemLabel}>Display Status:</Text>
            <View style={s.dashStatusGroup}>
              <Text style={s.dashTimeText}>
                {settings.seating_start_time && settings.seating_start_time !== 'off' && settings.seating_end_time !== 'off'
                  ? `${settings.seating_start_time} - ${settings.seating_end_time}`
                  : 'Disabled'}
              </Text>
              <View style={[s.badge, settings.seating_start_time && settings.seating_start_time !== 'off' && settings.seating_end_time !== 'off' ? s.badgeOn : s.badgeOff]}>
                <Text style={s.badgeText}>
                  {settings.seating_start_time && settings.seating_start_time !== 'off' && settings.seating_end_time !== 'off' ? 'ON' : 'OFF'}
                </Text>
              </View>
            </View>
          </View>
          <Text style={s.help}>
            Rooms Loaded: {Array.isArray(settings.seating_rooms) ? settings.seating_rooms.length : 0}
          </Text>
        </View>

        <View style={s.dashCard}>
          <View style={s.dashCardHeader}>
            <Text style={s.dashCardTitle}>6. VDO (Video Display)</Text>
            <TouchableOpacity onPress={() => changeMode('video')} style={s.dashActionBtn}>
              <Text style={s.dashActionBtnText}>Manage Videos →</Text>
            </TouchableOpacity>
          </View>
          <View style={s.dashRow}>
            <Text style={s.dashItemLabel}>Active Videos:</Text>
            <View style={s.dashStatusGroup}>
              <Text style={s.dashTimeText}>
                {(Array.isArray(settings.display_videos) ? settings.display_videos.filter((v: any) => v.active !== false).length : 0)} Active
              </Text>
              <View style={[s.badge, (Array.isArray(settings.display_videos) && settings.display_videos.some((v: any) => v.active !== false)) ? s.badgeOn : s.badgeOff]}>
                <Text style={s.badgeText}>
                  {(Array.isArray(settings.display_videos) && settings.display_videos.some((v: any) => v.active !== false)) ? 'ON' : 'OFF'}
                </Text>
              </View>
            </View>
          </View>
          <Text style={s.help}>
            YouTube, Facebook ও আপলোড করা ভিডিও শেষ না হওয়া পর্যন্ত রোটেট হবে না।
          </Text>
        </View>
      </View>
    );
  };

  const renderRoutine = () => (
    <>
      <Text style={s.label}>Routine group and display timing</Text>
      <View style={s.modeRow}>
        <View style={[s.mode, s.active]}>
          <Text style={[s.modeText, s.activeText]}>✓ All groups (rotate)</Text>
        </View>
      </View>
      <Text style={s.help}>
        নিচে যেসব রুটিন On করা থাকবে, সেগুলো প্রজেক্টরে পর্যায়ক্রমে ৫ সেকেন্ড অন্তর অন্তর রোটেট করবে।
      </Text>

      {[
        ['Class V–X', 'v_x_start_time', 'v_x_end_time'],
        ['Class XI–XII', 'xi_xii_start_time', 'xi_xii_end_time'],
        ['Coaching', 'coaching_start_time', 'coaching_end_time'],
      ].map(([label, start, end]) => {
        const isOff = settings[start] === 'off' || settings[end] === 'off';
        return (
          <View key={label} style={s.card}>
            <View style={s.head}>
              <Text style={s.strong}>{label}</Text>
              <TouchableOpacity
                disabled={busy}
                onPress={() => void toggleRoutine(start, end, label)}
                style={isOff ? s.off : s.on}
              >
                <Text style={s.white}>{isOff ? 'Off' : 'On'}</Text>
              </TouchableOpacity>
            </View>
            <View style={s.timeRow}>
              <TimeSelect
                value={settings[start] || ''}
                onChange={v => {
                  const next = { ...settingsRef.current, [start]: v };
                  settingsRef.current = next;
                  setSettings(next);
                }}
                placeholder="06:00"
              />
              <TimeSelect
                value={settings[end] || ''}
                onChange={v => {
                  const next = { ...settingsRef.current, [end]: v };
                  settingsRef.current = next;
                  setSettings(next);
                }}
                placeholder="13:00"
              />
            </View>
            <Text style={s.help}>সময় ফরম্যাট: শুরু | শেষ (HH:MM)</Text>
          </View>
        );
      })}
    </>
  );

  const renderNotice = () => (
    <>
      <Text style={s.label}>Projector-only notices ({settings.display_notices.length})</Text>
      <Text style={s.help}>Off করলে notice মুছবে না, শুধু projector-এ দেখা বন্ধ হবে।</Text>

      {settings.display_notices.map((n: any) => {
        const editing = editId === n.id;
        const isPdf =
          n.file_type === 'pdf' ||
          String(n.attachment_url || '').toLowerCase().endsWith('.pdf');
        return (
          <View key={n.id} style={[s.noticeCard, !n.active && s.dim]}>
            <View style={{ flex: 1 }}>
              {editing ? (
                <>
                  <TextInput
                    value={n.title || ''}
                    onChangeText={v => updateNotice(n.id, 'title', v)}
                    style={s.editTitle}
                    placeholder="Notice title"
                  />
                  <TextInput
                    value={n.notice_text || ''}
                    onChangeText={v => updateNotice(n.id, 'notice_text', v)}
                    multiline
                    style={[s.input, s.details]}
                    placeholder="Notice details"
                  />
                </>
              ) : (
                <>
                  <Text style={s.strong}>{n.title}</Text>
                  {n.notice_text ? <Text style={s.help}>{n.notice_text}</Text> : null}
                  {n.attachment_url ? (
                    <TouchableOpacity
                      onPress={() => {
                        if (Platform.OS === 'web') window.open(imageUrl(n.attachment_url), '_blank');
                      }}
                      style={s.attachmentBadgeRow}
                    >
                      <View style={[s.fileTypeBadge, isPdf ? s.pdfBadge : s.jpgBadge]}>
                        <Text style={s.fileTypeBadgeText}>{isPdf ? 'PDF' : 'JPG'}</Text>
                      </View>
                      <Text style={s.attachmentLinkText}>
                        {isPdf ? 'PDF Document attached (Click to preview)' : 'JPG Image attached'}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </>
              )}
              <View style={s.timeRow}>
                <TimeSelect
                  value={n.start_time || ''}
                  onChange={v => updateNotice(n.id, 'start_time', v)}
                  placeholder="06:00"
                />
                <TimeSelect
                  value={n.end_time || ''}
                  onChange={v => updateNotice(n.id, 'end_time', v)}
                  placeholder="23:00"
                />
              </View>
              <Text style={s.help}>সময়: শুরু | শেষ (HH:MM)</Text>
            </View>
            <View style={s.actions}>
              <TouchableOpacity
                disabled={busy}
                onPress={() =>
                  editing ? void put().then(ok => ok && setEditId(null)) : setEditId(n.id)
                }
                style={s.edit}
              >
                <Text style={s.editText}>{editing ? 'Save' : 'Edit'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={busy}
                onPress={() => void toggleNotice(n)}
                style={n.active ? s.on : s.off}
              >
                <Text style={s.white}>{n.active ? 'On' : 'Off'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={busy}
                onPress={() => void removeNotice(n.id)}
                style={s.remove}
              >
                <Text style={s.removeText}>Remove</Text>
              </TouchableOpacity>
            </View>
          </View>
        );
      })}

      <Text style={s.label}>Add projector notice (JPG বা PDF আপলোড করুন)</Text>
      <TextInput
        value={notice.title}
        onChangeText={v => setNotice(o => ({ ...o, title: v }))}
        style={s.input}
        placeholder="Notice title (যেমন: আগামীকালের ছুটির বিজ্ঞপ্তি)"
      />
      <TextInput
        value={notice.text}
        onChangeText={v => setNotice(o => ({ ...o, text: v }))}
        multiline
        style={[s.input, s.details]}
        placeholder="Notice details (optional)"
      />
      <View style={s.timeRow}>
        <TextInput
          value={notice.start}
          onChangeText={v => setNotice(o => ({ ...o, start: v }))}
          style={[s.input, s.time]}
          placeholder="06:00"
        />
        <TextInput
          value={notice.end}
          onChangeText={v => setNotice(o => ({ ...o, end: v }))}
          style={[s.input, s.time]}
          placeholder="23:00"
        />
      </View>

      <TouchableOpacity onPress={() => void chooseFile()} style={s.filePickerBtn}>
        <Text style={s.filePickerBtnText}>
          {notice.file
            ? `File selected: ${notice.file.name} (${String(notice.file.name || '').toLowerCase().endsWith('.pdf') ? 'PDF' : 'Image'})`
            : '📎 Attach JPG or PDF Notice File'}
        </Text>
      </TouchableOpacity>
      {notice.file && (
        <TouchableOpacity
          onPress={() => setNotice(o => ({ ...o, file: null }))}
          style={s.removeFileBtn}
        >
          <Text style={s.removeFileBtnText}>Clear Selected File</Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity disabled={busy} onPress={() => void addNotice()} style={s.blue}>
        <Text style={s.white}>Upload & Show Now</Text>
      </TouchableOpacity>
    </>
  );

  const renderWeeklyExam = () => {
    const isOff = settings.weekly_start_time === 'off' || settings.weekly_end_time === 'off';
    const previewItems = weeklyItems.filter(
      x => x.class_name?.trim() || x.subject?.trim() || x.syllabus?.trim()
    );

    return (
      <>
        <View style={[s.head, { flexWrap: 'wrap', gap: 12 }]}>
          <Text style={s.label}>Weekly Test display timing</Text>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ fontSize: 14, fontWeight: '700', color: '#173f77' }}>Date:</Text>
            <View style={{ width: 170 }}>
              <DatePickerField
                label=""
                value={settings.weekly_test_date || ''}
                onChange={v => {
                  const next = { ...settingsRef.current, weekly_test_date: v };
                  settingsRef.current = next;
                  setSettings(next);
                  void put(next);
                }}
                style={{ marginBottom: 0, minWidth: 150, height: 38 }}
                optional
              />
            </View>
          </View>

          <TouchableOpacity
            disabled={busy}
            onPress={() => void toggleRoutine('weekly_start_time', 'weekly_end_time', 'Weekly Test')}
            style={isOff ? s.off : s.on}
          >
            <Text style={s.white}>{isOff ? 'Off' : 'On'}</Text>
          </TouchableOpacity>
        </View>

        <View style={s.timeRow}>
          <TimeSelect
            value={settings.weekly_start_time || ''}
            onChange={v => {
              const next = { ...settingsRef.current, weekly_start_time: v };
              settingsRef.current = next;
              setSettings(next);
            }}
            placeholder="06:00"
          />
          <TimeSelect
            value={settings.weekly_end_time || ''}
            onChange={v => {
              const next = { ...settingsRef.current, weekly_end_time: v };
              settingsRef.current = next;
              setSettings(next);
            }}
            placeholder="13:00"
          />
        </View>

        <Text style={s.label}>Weekly Test Schedule Editor (টেবিল ফরম্যাট)</Text>
        <Text style={s.help}>
          প্রতিটি বিষয়ের ক্লাস (ড্রপডাউন), বিষয় (ড্রপডাউন), সময় (হতে - পর্যন্ত), পূর্ণমান ও সিলেবাস নিচের টেবিলে লিখুন।
        </Text>

        {/* Table Editor matching user screenshot */}
        <View style={s.tableCard}>
          <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ paddingBottom: 6 }}>
            <View style={s.tableRowsContainer}>
              {weeklyItems.map((row, index) => {
                const currentClass = row.class_name || '';
                const classList = currentClass && !CLASS_OPTIONS.includes(currentClass)
                  ? [currentClass, ...CLASS_OPTIONS]
                  : CLASS_OPTIONS;

                const currentSub = row.subject || '';
                const subList = currentSub && !SUBJECT_OPTIONS.includes(currentSub)
                  ? [currentSub, ...SUBJECT_OPTIONS]
                  : SUBJECT_OPTIONS;

                return (
                  <View key={index} style={s.tableRowLine}>
                    {/* 1. Class Dropdown */}
                    <View style={s.cellClass}>
                      <Text style={s.tableRowLabel}>Class:</Text>
                      {Platform.OS === 'web' ? (
                        <select
                          value={row.class_name}
                          onChange={(e: any) => updateWeeklyRow(index, 'class_name', e.target.value)}
                          style={{
                            width: 105,
                            height: 36,
                            border: '1px solid #ced4da',
                            borderRadius: 4,
                            padding: '6px 8px',
                            fontSize: 14,
                            backgroundColor: '#fff',
                            outline: 'none',
                            color: '#212529',
                            cursor: 'pointer',
                          }}
                        >
                          <option value="">Select Class</option>
                          {classList.map(c => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      ) : (
                        <TextInput
                          value={row.class_name}
                          onChangeText={val => updateWeeklyRow(index, 'class_name', val)}
                          placeholder="Class"
                          style={s.cellInputClass}
                        />
                      )}
                    </View>

                    {/* 2. Subject Dropdown */}
                    <View style={s.cellSubject}>
                      <Text style={s.tableRowLabel}>Subject:</Text>
                      {Platform.OS === 'web' ? (
                        <select
                          value={row.subject}
                          onChange={(e: any) => updateWeeklyRow(index, 'subject', e.target.value)}
                          style={{
                            width: 155,
                            height: 36,
                            border: '1px solid #ced4da',
                            borderRadius: 4,
                            padding: '6px 8px',
                            fontSize: 14,
                            backgroundColor: '#fff',
                            outline: 'none',
                            color: '#212529',
                            cursor: 'pointer',
                          }}
                        >
                          <option value="">Select Subject</option>
                          {subList.map(sub => (
                            <option key={sub} value={sub}>{sub}</option>
                          ))}
                        </select>
                      ) : (
                        <TextInput
                          value={row.subject}
                          onChangeText={val => updateWeeklyRow(index, 'subject', val)}
                          placeholder="Subject"
                          style={s.cellInputSubject}
                        />
                      )}
                    </View>

                    {/* 3. Time: From - To */}
                    <View style={s.cellTime}>
                      <Text style={s.tableRowLabel}>Time:</Text>
                      <TimeSelect
                        value={row.from_time || ''}
                        onChange={val => updateWeeklyTime(index, 'from_time', val)}
                        placeholder="10:00"
                        allowOff={false}
                        style={{ flex: 0, minWidth: 150 }}
                      />
                      <Text style={s.toLabel}>to</Text>
                      <TimeSelect
                        value={row.to_time || ''}
                        onChange={val => updateWeeklyTime(index, 'to_time', val)}
                        placeholder="11:30"
                        allowOff={false}
                        style={{ flex: 0, minWidth: 150 }}
                      />
                    </View>

                    {/* 4. Full Marks (FM) */}
                    <View style={s.cellMarks}>
                      <Text style={s.tableRowLabel}>FM:</Text>
                      <TextInput
                        value={row.full_marks || ''}
                        onChangeText={val => updateWeeklyRow(index, 'full_marks', val)}
                        placeholder="50"
                        keyboardType="numeric"
                        style={s.cellInputMarks}
                      />
                    </View>

                    {/* 5. Syllabus */}
                    <View style={s.cellSyllabus}>
                      <Text style={s.tableRowLabel}>Syllabus:</Text>
                      <TextInput
                        value={row.syllabus || ''}
                        onChangeText={val => updateWeeklyRow(index, 'syllabus', val)}
                        placeholder="Enter Syllabus / Chapters"
                        style={s.cellInputSyllabus}
                      />
                    </View>

                    {/* 6. Action (+Add / Remove) */}
                    <View style={s.cellActions}>
                      {index === 0 ? (
                        <TouchableOpacity onPress={addWeeklyRow} style={s.actionBtnText}>
                          <Text style={s.tableAddText}>+ Add</Text>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity onPress={() => removeWeeklyRow(index)} style={s.actionBtnText}>
                          <Text style={s.tableRemoveText}>Remove</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          </ScrollView>

          {/* Table Bottom Action Bar */}
          <View style={s.tableBottomBar}>
            <TouchableOpacity onPress={addWeeklyRow} style={s.addMoreBtn}>
              <Text style={s.addMoreBtnText}>+ Add More Row</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setShowBulkText(prev => !prev)} style={s.toggleBulkBtn}>
              <Text style={s.toggleBulkBtnText}>
                {showBulkText ? 'Hide Bulk Text Editor' : 'Bulk Text Paste Editor'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Optional Bulk Text Mode */}
        {showBulkText && (
          <View style={{ marginTop: 12 }}>
            <Text style={s.help}>
              প্রতি লাইনে লিখুন ফরম্যাট:{' '}
              <Text style={{ fontWeight: 'bold' }}>Class | Subject | Time | Full Marks | Syllabus</Text>
            </Text>
            <TextInput
              value={weeklyText}
              onChangeText={onBulkTextChange}
              multiline
              style={[s.input, s.details, { minHeight: 120, fontFamily: Platform.OS === 'web' ? 'monospace' : undefined }]}
              placeholder="V | Bengali | 10:00-11:00 | 25 | Chapter 1 to 3&#10;X | Mathematics | 11:30-01:00 | 50 | Geometry & Algebra"
            />
          </View>
        )}

        {/* Structured Preview */}
        <Text style={[s.label, { marginTop: 16 }]}>Scheduled Items Preview ({previewItems.length})</Text>
        <View style={s.weeklyPreviewContainer}>
          {previewItems.length ? (
            previewItems.map((item, idx) => (
              <View key={idx} style={s.weeklyPreviewCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={s.weeklyClassBadge}>CLASS {item.class_name || '-'}</Text>
                  {item.full_marks ? (
                    <View style={s.fullMarksBadge}>
                      <Text style={s.fullMarksText}>Full Marks: {item.full_marks}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={s.weeklySubjectText}>{item.subject || '-'}</Text>
                <Text style={s.weeklyTimeText}>Time: {item.time || '-'}</Text>
                {item.syllabus ? (
                  <Text style={s.weeklySyllabusText}>Syllabus: {item.syllabus}</Text>
                ) : null}
              </View>
            ))
          ) : (
            <Text style={s.help}>কোনো শিডিউল আইটেম যোগ করা হয়নি। উপরের টেবিলে তথ্য লিখুন।</Text>
          )}
        </View>
      </>
    );
  };

  const uploadSeatingExcel = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          'text/csv',
        ],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.length) return;
      const asset = picked.assets[0];
      setBusy(true);
      const fd = new FormData();
      if (Platform.OS === 'web' && (asset as any).file) {
        fd.append('file', (asset as any).file);
      } else {
        fd.append('file', {
          uri: asset.uri,
          name: asset.name || 'seating.xlsx',
          type: asset.mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        } as any);
      }
      const token = await getToken();
      const base = getApiBase().replace(/\/$/, '');
      const resp = await fetch(`${base}/api/display-board/parse-seating-excel`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const json = await resp.json();
      if (!resp.ok || !json.success) {
        throw new Error(json.message || 'Failed to parse Excel');
      }
      const next = {
        ...settingsRef.current,
        seating_title: json.title || '',
        seating_rooms: json.rooms || [],
        seating_start_time: settingsRef.current.seating_start_time === 'off' ? '06:00' : settingsRef.current.seating_start_time || '06:00',
        seating_end_time: settingsRef.current.seating_end_time === 'off' ? '13:00' : settingsRef.current.seating_end_time || '13:00',
      };
      settingsRef.current = next;
      setSettings(next);
      await put(next);
      const msg = `Loaded ${json.rooms.length} rooms (${json.rooms.reduce((n: number, r: any) => n + (r.students?.length || 0), 0)} students)!`;
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Seating Arrangement', msg);
    } catch (e: any) {
      const msg = e?.message || 'Could not upload Excel';
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Seating Arrangement', msg);
    } finally {
      setBusy(false);
    }
  };

  const renderSeatingArrangement = () => {
    const isOff = settings.seating_start_time === 'off' || settings.seating_end_time === 'off';
    const rooms = Array.isArray(settings.seating_rooms) ? settings.seating_rooms : [];
    return (
      <>
        <View style={s.head}>
          <Text style={s.label}>Seating Arrangement display timing</Text>
          <TouchableOpacity
            disabled={busy}
            onPress={() => void toggleRoutine('seating_start_time', 'seating_end_time', 'Seating Arrangement')}
            style={isOff ? s.off : s.on}
          >
            <Text style={s.white}>{isOff ? 'Off' : 'On'}</Text>
          </TouchableOpacity>
        </View>
        {!isOff && (
          <View style={s.row}>
            <TimeSelect
              value={settings.seating_start_time || '06:00'}
              onChange={v => {
                const n = { ...settingsRef.current, seating_start_time: v };
                settingsRef.current = n;
                setSettings(n);
              }}
              placeholder="06:00"
            />
            <TimeSelect
              value={settings.seating_end_time || '13:00'}
              onChange={v => {
                const n = { ...settingsRef.current, seating_end_time: v };
                settingsRef.current = n;
                setSettings(n);
              }}
              placeholder="13:00"
            />
          </View>
        )}
        <Text style={[s.label, { marginTop: 8 }]}>Class & Date Heading (যেমন: Class XI · Date: 06-12-2026)</Text>
        <TextInput
          style={s.input}
          value={settings.seating_title || ''}
          onChangeText={v => {
            const n = { ...settingsRef.current, seating_title: v };
            settingsRef.current = n;
            setSettings(n);
          }}
          placeholder="Class & Date (e.g. Class XI · Date: 06-12-2026)"
        />
        <TouchableOpacity
          disabled={busy}
          onPress={() => void uploadSeatingExcel()}
          style={[s.save, { backgroundColor: '#0f766e', marginTop: 10 }]}
        >
          <Text style={s.white}>📤 Upload Seating Excel (.xlsx / .csv)</Text>
        </TouchableOpacity>
        {rooms.length > 0 && (
          <View style={{ marginTop: 12, gap: 6 }}>
            <Text style={s.label}>Loaded Rooms ({rooms.length}):</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {rooms.map((rm: any) => (
                <View key={rm.room} style={{ backgroundColor: '#e0f2fe', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}>
                  <Text style={{ fontWeight: '700', color: '#0369a1', fontSize: 12 }}>
                    ROOM-{rm.room} ({rm.students?.length || 0})
                  </Text>
                </View>
              ))}
            </View>
          </View>
        )}
      </>
    );
  };

  const detectVideoSource = (url: string, fallback: 'youtube' | 'facebook' | 'file') => {
    if (/youtube\.com|youtu\.be/i.test(url)) return 'youtube';
    if (/facebook\.com|fb\.watch/i.test(url)) return 'facebook';
    return fallback;
  };

  const uploadVideoFile = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: 'video/*',
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.length) return;
      const asset = picked.assets[0];
      setUploadingVideo(true);
      const form = new FormData();
      if (Platform.OS === 'web') {
        const fileObj = (asset as any).file;
        if (fileObj) {
          form.append('video', fileObj);
        } else {
          const blob = await fetch(asset.uri).then(r => r.blob());
          form.append('video', blob, asset.name || 'video.mp4');
        }
      } else {
        form.append('video', { uri: asset.uri, name: asset.name || 'video.mp4', type: asset.mimeType || 'video/mp4' } as any);
      }
      const res = await api('/api/display-board/upload-video', { method: 'POST', body: form });
      if (res?.url) {
        setVideoUrlInput(res.url);
        setVideoSourceType('file');
        if (!videoTitle.trim() && asset.name) {
          setVideoTitle(asset.name.replace(/\.[^.]+$/, ''));
        }
        Alert.alert('Uploaded', 'Video uploaded! Click "Add Video & Save" to publish it to the projector.');
      }
    } catch (e: any) {
      Alert.alert('Upload Failed', e?.message || 'Could not upload video file.');
    } finally {
      setUploadingVideo(false);
    }
  };

  const addVideoItem = async () => {
    const cleanUrl = videoUrlInput.trim();
    if (!cleanUrl) {
      return Alert.alert('Video Required', 'Please paste a YouTube/Facebook link or upload a video file.');
    }
    const newVideo = {
      id: `vdo-${Date.now()}`,
      title: videoTitle.trim(),
      source_type: detectVideoSource(cleanUrl, videoSourceType),
      url: cleanUrl,
      start_time: videoStartTime || '00:00',
      end_time: videoEndTime || '23:59',
      active: true,
    };
    const nextList = [...(Array.isArray(settingsRef.current.display_videos) ? settingsRef.current.display_videos : []), newVideo];
    const next = { ...settingsRef.current, display_videos: nextList };
    settingsRef.current = next;
    setSettings(next);
    if (await put(next)) {
      setVideoTitle('');
      setVideoUrlInput('');
      Alert.alert('Saved', 'Video added to Projector Display!');
    }
  };

  const updateVideoField = (id: string, key: string, value: any) => {
    const nextList = (settingsRef.current.display_videos || []).map((v: any) =>
      v.id === id ? { ...v, [key]: value } : v
    );
    const next = { ...settingsRef.current, display_videos: nextList };
    settingsRef.current = next;
    setSettings(next);
  };

  const toggleVideoActive = async (id: string) => {
    const nextList = (settingsRef.current.display_videos || []).map((v: any) =>
      v.id === id ? { ...v, active: v.active === false } : v
    );
    const next = { ...settingsRef.current, display_videos: nextList };
    settingsRef.current = next;
    setSettings(next);
    await put(next);
  };

  const removeVideoItem = async (id: string) => {
    const nextList = (settingsRef.current.display_videos || []).filter((v: any) => v.id !== id);
    const next = { ...settingsRef.current, display_videos: nextList };
    settingsRef.current = next;
    setSettings(next);
    await put(next);
  };

  const renderVideo = () => {
    const videos: any[] = Array.isArray(settings.display_videos) ? settings.display_videos : [];
    return (
      <>
        <Text style={s.label}>🎬 Projector Videos ({videos.length})</Text>
        <Text style={s.help}>
          YouTube লিংক, Facebook ভিডিও লিংক অথবা কম্পিউটার থেকে ভিডিও ফাইল আপলোড করুন। ভিডিও সম্পূর্ণ শেষ না হওয়া পর্যন্ত প্রজেক্টর অন্য স্লাইডে রোটেট হবে না।
        </Text>

        {videos.map((v: any) => (
          <View key={v.id} style={[s.noticeCard, v.active === false && s.dim]}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Text style={s.strong}>{v.title || 'Untitled Video'}</Text>
                <View style={{ backgroundColor: v.source_type === 'youtube' ? '#fee2e2' : v.source_type === 'facebook' ? '#dbeafe' : '#dcfce7', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: v.source_type === 'youtube' ? '#b91c1c' : v.source_type === 'facebook' ? '#1d4ed8' : '#166534' }}>
                    {v.source_type === 'youtube' ? 'YouTube' : v.source_type === 'facebook' ? 'Facebook' : 'Uploaded Video'}
                  </Text>
                </View>
              </View>
              <Text numberOfLines={1} style={[s.help, { marginBottom: 6 }]}>{v.url}</Text>
              <View style={s.timeRow}>
                <TimeSelect value={v.start_time || '00:00'} onChange={val => updateVideoField(v.id, 'start_time', val)} placeholder="00:00" />
                <TimeSelect value={v.end_time || '23:59'} onChange={val => updateVideoField(v.id, 'end_time', val)} placeholder="23:59" />
              </View>
            </View>
            <View style={s.actions}>
              <TouchableOpacity
                disabled={busy}
                onPress={() => void toggleVideoActive(v.id)}
                style={v.active === false ? s.off : s.on}
              >
                <Text style={s.white}>{v.active === false ? 'Off' : 'On'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={busy}
                onPress={() => void removeVideoItem(v.id)}
                style={s.remove}
              >
                <Text style={{ color: '#b91c1c', fontWeight: '900', fontSize: 12 }}>Remove</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}

        <View style={[s.card, { marginTop: 16 }]}>
          <Text style={[s.strong, { marginBottom: 10 }]}>➕ Add Video (YouTube / Facebook / Upload File)</Text>
          <View style={s.modeRow}>
            {([
              ['youtube', '▶ YouTube Link'],
              ['facebook', '📘 Facebook Link'],
              ['file', '📁 Upload Video File'],
            ] as const).map(([srcKey, srcLabel]) => (
              <TouchableOpacity
                key={srcKey}
                onPress={() => setVideoSourceType(srcKey)}
                style={[s.mode, videoSourceType === srcKey && s.active]}
              >
                <Text style={[s.modeText, videoSourceType === srcKey && s.activeText]}>{srcLabel}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <TextInput
            style={s.input}
            placeholder="Video title (optional)"
            value={videoTitle}
            onChangeText={setVideoTitle}
          />

          {videoSourceType === 'file' ? (
            <>
              <TouchableOpacity
                disabled={uploadingVideo}
                onPress={() => void uploadVideoFile()}
                style={s.filePickerBtn}
              >
                <Text style={s.filePickerBtnText}>
                  {uploadingVideo ? '⏳ Uploading Video...' : '📤 Choose & Upload Video File (MP4 / WebM)'}
                </Text>
              </TouchableOpacity>
              {videoUrlInput ? (
                <Text style={[s.help, { color: '#15803d', fontWeight: '700' }]}>✓ Uploaded: {videoUrlInput}</Text>
              ) : null}
            </>
          ) : (
            <TextInput
              style={s.input}
              placeholder={videoSourceType === 'youtube' ? 'Paste YouTube link (e.g. https://youtu.be/... or youtube.com/watch?v=...)' : 'Paste Facebook video link (e.g. https://www.facebook.com/.../videos/...)'}
              value={videoUrlInput}
              onChangeText={setVideoUrlInput}
            />
          )}

          <Text style={[s.help, { marginTop: 10 }]}>Display Timing (শুরু | শেষ):</Text>
          <View style={s.timeRow}>
            <TimeSelect value={videoStartTime} onChange={setVideoStartTime} placeholder="06:00" />
            <TimeSelect value={videoEndTime} onChange={setVideoEndTime} placeholder="23:00" />
          </View>

          <TouchableOpacity
            disabled={busy || uploadingVideo}
            onPress={() => void addVideoItem()}
            style={[s.blue, { marginTop: 14 }]}
          >
            <Text style={s.white}>➕ Add Video & Save</Text>
          </TouchableOpacity>
        </View>
      </>
    );
  };

  const renderResult = () => {
    const isOff = settings.result_start_time === 'off' || settings.result_end_time === 'off';
    return (
      <>
        <View style={s.head}>
          <Text style={s.label}>Result display timing</Text>
          <TouchableOpacity
            disabled={busy}
            onPress={() => void toggleRoutine('result_start_time', 'result_end_time', 'Result')}
            style={isOff ? s.off : s.on}
          >
            <Text style={s.white}>{isOff ? 'Off' : 'On'}</Text>
          </TouchableOpacity>
        </View>

        <View style={s.timeRow}>
          <TimeSelect
            value={settings.result_start_time || ''}
            onChange={v => {
              const next = { ...settingsRef.current, result_start_time: v };
              settingsRef.current = next;
              setSettings(next);
            }}
            placeholder="06:00"
          />
          <TimeSelect
            value={settings.result_end_time || ''}
            onChange={v => {
              const next = { ...settingsRef.current, result_end_time: v };
              settingsRef.current = next;
              setSettings(next);
            }}
            placeholder="13:00"
          />
        </View>

        <Text style={s.label}>Select Result Type (রেজাল্ট ধরণ নির্বাচন করুন)</Text>
        <View style={s.modeRow}>
          <TouchableOpacity
            onPress={() => {
              setResultSubTab('weekly');
              const next = { ...settingsRef.current, result_type: 'weekly' };
              settingsRef.current = next;
              setSettings(next);
            }}
            style={[s.mode, resultSubTab === 'weekly' && s.active]}
          >
            <Text style={[s.modeText, resultSubTab === 'weekly' && s.activeText]}>Weekly Test Results</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              setResultSubTab('terminal');
              const next = { ...settingsRef.current, result_type: 'terminal' };
              settingsRef.current = next;
              setSettings(next);
            }}
            style={[s.mode, resultSubTab === 'terminal' && s.active]}
          >
            <Text style={[s.modeText, resultSubTab === 'terminal' && s.activeText]}>Terminal Exam Results</Text>
          </TouchableOpacity>
        </View>

        <ScrollView style={s.examScroller} nestedScrollEnabled>
          {resultSubTab === 'weekly' ? (
            weeklyResults.length ? (
              weeklyResults.map(test => {
                const isSelected =
                  Number(settings.weekly_result_batch_id) === Number(test.id);
                return (
                  <TouchableOpacity
                    key={test.id}
                    onPress={() => {
                      const next = {
                        ...settingsRef.current,
                        result_type: 'weekly',
                        weekly_result_batch_id: isSelected ? null : test.id,
                        result_exam_id: null,
                      };
                      settingsRef.current = next;
                      setSettings(next);
                    }}
                    style={[s.card, isSelected && s.selected]}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={s.strong}>
                        {test.exam_name} — Class {test.class_name}
                      </Text>
                      {isSelected ? (
                        <View style={s.selectedBadge}>
                          <Text style={s.selectedBadgeText}>✓ SELECTED FOR PROJECTOR</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={s.help}>
                      Subject: {test.subject_name} | Date: {String(test.exam_date || '').slice(0, 10)}
                    </Text>
                  </TouchableOpacity>
                );
              })
            ) : (
              <Text style={s.emptyNoticeText}>কোনো published weekly test result পাওয়া যায়নি।</Text>
            )
          ) : terminalResults.length ? (
            terminalResults.map(exam => {
              const isSelected =
                Number(settings.result_exam_id) === Number(exam.id);
              return (
                <TouchableOpacity
                  key={exam.id}
                  onPress={() => {
                    const next = {
                      ...settingsRef.current,
                      result_type: 'terminal',
                      result_exam_id: isSelected ? null : exam.id,
                      weekly_result_batch_id: null,
                    };
                    settingsRef.current = next;
                    setSettings(next);
                  }}
                  style={[s.card, isSelected && s.selected]}
                >
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={s.strong}>
                      {exam.exam_name} — Class {exam.class_name}
                    </Text>
                    {isSelected ? (
                      <View style={s.selectedBadge}>
                        <Text style={s.selectedBadgeText}>✓ SELECTED FOR PROJECTOR</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={s.help}>Session: {exam.session_name || 'Current'}</Text>
                </TouchableOpacity>
              );
            })
          ) : (
            <Text style={s.emptyNoticeText}>কোনো published terminal exam result পাওয়া যায়নি।</Text>
          )}
        </ScrollView>
      </>
    );
  };

  return (
    <ScrollView style={s.page} contentContainerStyle={s.content}>
      <AcademyHeader />
      <View style={s.top}>
        <TouchableOpacity onPress={() => router.back()} style={s.back}>
          <Text style={{ fontWeight: '700' }}>← Back</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={board} style={s.blue}>
          <Text style={s.white}>Open Projector Display 🖥️</Text>
        </TouchableOpacity>
      </View>

      <Text style={s.title}>Projector Display Control</Text>

      <Text style={s.label}>Display Mode / Navigation</Text>
      <View style={s.modeRow}>
        {MODES.map(([id, label]) => (
          <TouchableOpacity
            key={id}
            onPress={() => void changeMode(id)}
            style={[s.mode, settings.mode === id && s.active]}
          >
            <Text style={[s.modeText, settings.mode === id && s.activeText]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {Boolean(authError) && (
        <View style={s.authWarningCard}>
          <Text style={s.authWarningTitle}>⚠️ Admin Access Required</Text>
          <Text style={s.authWarningText}>{authError}</Text>
          <TouchableOpacity onPress={() => router.push('/' as any)} style={s.authLoginBtn}>
            <Text style={s.authLoginBtnText}>Go to Login Page →</Text>
          </TouchableOpacity>
        </View>
      )}

      {settings.mode === 'display' && renderDashboard()}
      {settings.mode === 'routine' && renderRoutine()}
      {settings.mode === 'notice' && renderNotice()}
      {settings.mode === 'weekly_exam' && renderWeeklyExam()}
      {settings.mode === 'result' && renderResult()}
      {settings.mode === 'seating_arrangement' && renderSeatingArrangement()}
      {settings.mode === 'video' && renderVideo()}

      {settings.mode !== 'notice' && settings.mode !== 'display' && (
        <TouchableOpacity disabled={busy} onPress={() => void handleSave()} style={s.save}>
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={s.white}>Save Display Settings</Text>
          )}
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#eef4f9' },
  content: { padding: 16, width: '100%', maxWidth: 1000, alignSelf: 'center', paddingBottom: 60 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 },
  back: { backgroundColor: '#e0eaf3', paddingVertical: 10, paddingHorizontal: 16, borderRadius: 6 },
  blue: { backgroundColor: '#174f75', paddingVertical: 11, paddingHorizontal: 18, borderRadius: 7, alignItems: 'center' },
  white: { color: '#fff', fontWeight: '900', textAlign: 'center' },
  title: { fontSize: 26, fontWeight: '900', color: '#173f77', marginTop: 18 },
  label: { color: '#173f77', fontSize: 16, fontWeight: '900', marginTop: 20, marginBottom: 8 },
  help: { color: '#5b7085', marginTop: 4, fontSize: 13 },
  modeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  mode: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 7, borderWidth: 1, borderColor: '#9cb4cb', backgroundColor: '#fff' },
  active: { backgroundColor: '#174f75', borderColor: '#174f75' },
  modeText: { color: '#173f77', fontWeight: '800' },
  activeText: { color: '#fff' },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#aabed0', borderRadius: 7, padding: 12, fontSize: 15, marginTop: 8 },
  timeRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  time: { flex: 1 },
  card: { backgroundColor: '#fff', padding: 14, borderRadius: 8, borderWidth: 1, borderColor: '#b8c9d8', marginTop: 10 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  strong: { fontWeight: '900', color: '#173f77', fontSize: 16 },
  noticeCard: { flexDirection: 'row', gap: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: '#b8c9d8', borderRadius: 7, padding: 12, marginTop: 10 },
  dim: { opacity: 0.55 },
  actions: { gap: 8, justifyContent: 'center' },
  edit: { backgroundColor: '#dbeafe', borderRadius: 5, paddingVertical: 8, paddingHorizontal: 12 },
  editText: { color: '#174f75', fontWeight: '900', textAlign: 'center' },
  off: { backgroundColor: '#b91c1c', borderRadius: 5, paddingVertical: 8, paddingHorizontal: 14 },
  on: { backgroundColor: '#167447', borderRadius: 5, paddingVertical: 8, paddingHorizontal: 14 },
  remove: { backgroundColor: '#fee2e2', borderRadius: 5, paddingVertical: 8, paddingHorizontal: 12 },
  removeText: { color: '#b91c1c', fontWeight: '900' },
  editTitle: { backgroundColor: '#fff', borderBottomWidth: 1, borderColor: '#aabed0', padding: 7, fontWeight: '800', fontSize: 16 },
  details: { minHeight: 90, textAlignVertical: 'top' },
  selected: { backgroundColor: '#e2f0fc', borderColor: '#1768c5', borderWidth: 2 },
  save: { backgroundColor: '#167447', borderRadius: 7, padding: 14, marginTop: 24, alignItems: 'center' },
  examScroller: { maxHeight: 420, marginTop: 10 },

  // Dashboard styles
  dashboardContainer: { marginTop: 14, gap: 14 },
  statusBanner: { backgroundColor: '#174f75', padding: 16, borderRadius: 8 },
  bannerTitle: { color: '#f9d56d', fontWeight: '900', fontSize: 18 },
  bannerSub: { color: '#fff', marginTop: 4, fontSize: 14, fontWeight: '700' },
  dashCard: { backgroundColor: '#fff', padding: 16, borderRadius: 8, borderWidth: 1, borderColor: '#b8c9d8' },
  dashCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, borderBottomWidth: 1, borderColor: '#eef2f6', paddingBottom: 8 },
  dashCardTitle: { fontSize: 17, fontWeight: '900', color: '#173f77' },
  dashActionBtn: { backgroundColor: '#e0eaf3', paddingVertical: 6, paddingHorizontal: 12, borderRadius: 5 },
  dashActionBtnText: { color: '#174f75', fontWeight: '800', fontSize: 13 },
  dashRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderColor: '#f4f7fa' },
  dashItemLabel: { color: '#243b53', fontSize: 15, fontWeight: '700' },
  dashStatusGroup: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dashTimeText: { color: '#5b7085', fontSize: 13, fontWeight: '700' },
  badge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 4 },
  badgeOn: { backgroundColor: '#167447' },
  badgeOff: { backgroundColor: '#b91c1c' },
  badgeText: { color: '#fff', fontWeight: '900', fontSize: 12 },
  dashNoticeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderColor: '#f0f4f8' },
  dashNoticeTitle: { color: '#173f77', fontWeight: '700', fontSize: 14, flex: 1 },
  emptyNoticeText: { color: '#71869e', fontStyle: 'italic', paddingVertical: 8 },

  // File badges & upload buttons
  fileTypeBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 4 },
  pdfBadge: { backgroundColor: '#dc2626' },
  jpgBadge: { backgroundColor: '#2563eb' },
  fileTypeBadgeText: { color: '#fff', fontWeight: '900', fontSize: 11 },
  attachmentBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  attachmentLinkText: { color: '#174f75', fontWeight: '700', fontSize: 13 },
  filePickerBtn: { backgroundColor: '#fff', borderWidth: 2, borderColor: '#174f75', borderStyle: 'dashed', borderRadius: 7, padding: 14, marginTop: 10, alignItems: 'center' },
  filePickerBtnText: { color: '#174f75', fontWeight: '800', fontSize: 15 },
  removeFileBtn: { alignSelf: 'flex-start', marginTop: 4, paddingVertical: 4 },
  removeFileBtnText: { color: '#b91c1c', fontSize: 13, fontWeight: '700' },

  // Weekly Preview styles
  weeklyPreviewContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 },
  weeklyPreviewCard: { backgroundColor: '#fff', padding: 12, borderRadius: 7, borderWidth: 1, borderColor: '#b8c9d8', minWidth: 260, flex: 1 },
  weeklyClassBadge: { color: '#174f75', fontWeight: '900', fontSize: 15 },
  fullMarksBadge: { backgroundColor: '#174f75', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4 },
  fullMarksText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  weeklySubjectText: { color: '#102a45', fontWeight: '800', fontSize: 16, marginTop: 4 },
  weeklyTimeText: { color: '#b45309', fontWeight: '700', fontSize: 13, marginTop: 2 },
  weeklySyllabusText: { color: '#5b7085', fontSize: 13, marginTop: 4 },

  // Selected badge in result
  selectedBadge: { backgroundColor: '#167447', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4 },
  selectedBadgeText: { color: '#fff', fontWeight: '900', fontSize: 11 },

  // Table form styles matching office.tsx and user screenshot
  tableCard: {
    backgroundColor: '#fcd3c7',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#f5b5a6',
    padding: 16,
    marginTop: 12,
    gap: 12,
  },
  tableRowScroller: {
    width: '100%',
  },
  tableRowsContainer: {
    gap: 10,
    minWidth: 1050,
    paddingVertical: 4,
  },
  tableRowLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  tableRowLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#212529',
  },
  cellClass: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    width: 155,
  },
  cellInputClass: {
    width: 95,
    height: 36,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#ced4da',
    borderRadius: 4,
    paddingHorizontal: 8,
    fontSize: 14,
    color: '#212529',
  },
  cellSubject: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    width: 220,
  },
  cellInputSubject: {
    width: 155,
    height: 36,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#ced4da',
    borderRadius: 4,
    paddingHorizontal: 8,
    fontSize: 14,
    color: '#212529',
  },
  cellTime: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    width: 245,
  },
  cellInputTimeSmall: {
    width: 80,
    height: 36,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#ced4da',
    borderRadius: 4,
    paddingHorizontal: 6,
    textAlign: 'center',
    fontSize: 13,
    color: '#212529',
  },
  toLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#495057',
  },
  cellMarks: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    width: 105,
  },
  cellInputMarks: {
    width: 65,
    height: 36,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#ced4da',
    borderRadius: 4,
    paddingHorizontal: 6,
    textAlign: 'center',
    fontSize: 14,
    color: '#212529',
  },
  cellSyllabus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 240,
  },
  cellInputSyllabus: {
    flex: 1,
    height: 36,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#ced4da',
    borderRadius: 4,
    paddingHorizontal: 10,
    fontSize: 14,
    color: '#212529',
  },
  cellActions: {
    width: 70,
    alignItems: 'flex-start',
  },
  actionBtnText: {
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  tableAddText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0d6efd',
  },
  tableRemoveText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0d6efd',
  },
  tableBottomBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderColor: '#f5b5a6',
    paddingTop: 10,
    marginTop: 4,
  },
  addMoreBtn: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#0d6efd',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 6,
  },
  addMoreBtnText: {
    color: '#0d6efd',
    fontWeight: '800',
    fontSize: 13,
  },
  toggleBulkBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  toggleBulkBtnText: {
    color: '#6c757d',
    fontSize: 13,
    textDecorationLine: 'underline',
  },

  // Auth warning card
  authWarningCard: { backgroundColor: '#fee2e2', borderColor: '#ef4444', borderWidth: 1, padding: 14, borderRadius: 8, marginTop: 12 },
  authWarningTitle: { color: '#991b1b', fontWeight: '900', fontSize: 16 },
  authWarningText: { color: '#b91c1c', fontSize: 14, marginTop: 4, fontWeight: '600' },
  authLoginBtn: { alignSelf: 'flex-start', backgroundColor: '#dc2626', paddingVertical: 8, paddingHorizontal: 14, borderRadius: 6, marginTop: 8 },
  authLoginBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
});
