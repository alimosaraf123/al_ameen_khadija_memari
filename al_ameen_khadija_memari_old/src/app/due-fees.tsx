import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import AcademyHeader from '../components/AcademyHeader';
import ScrollNavigationButtons from '../components/ScrollNavigationButtons';
import DatePickerField from '../components/DatePickerField';
import WhatsAppBulkPanel from '../components/WhatsAppBulkPanel';
import { api, getApiBase } from '../lib/api';
import { getToken, getUser } from '../lib/auth';
import { isHostelFeesBlockedUser } from '../lib/routeAccess';

const getTodayDate = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatCurrency = (val: any) => {
  const n = Number(val || 0);
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
};

const formatCallDateTime = (val?: string | null) => {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

interface DueColumnDef {
  key: string;
  label: string;
  width: number;
  align?: 'flex-start' | 'center' | 'flex-end';
  sortable?: boolean;
}

const DUE_TABLE_COLUMNS: DueColumnDef[] = [
  { key: 'sl', label: 'Sl No', width: 60, align: 'center', sortable: true },
  { key: 'registration_no', label: 'Reg No', width: 90, align: 'center', sortable: true },
  { key: 'class_name', label: 'Class', width: 85, align: 'center', sortable: true },
  { key: 'student_name', label: 'Name', width: 220, align: 'flex-start', sortable: true },
  { key: 'admission_due', label: 'Admission Due', width: 120, align: 'center', sortable: true },
  { key: 'monthly_due', label: 'Monthly Due', width: 120, align: 'center', sortable: true },
  { key: 'due_month', label: 'Due Month', width: 110, align: 'center', sortable: true },
  { key: 'total_due', label: 'Total Due', width: 120, align: 'center', sortable: true },
  { key: 'whatsapp', label: 'Whatsapp', width: 95, align: 'center', sortable: false },
  { key: 'phone', label: 'Phone call', width: 95, align: 'center', sortable: false },
  { key: 'whatsapp_call', label: 'Whatsapp call', width: 105, align: 'center', sortable: false },
];

function getSortAscLabel(key?: string) {
  switch (key) {
    case 'sl':
      return '(1 → 100)';
    case 'registration_no':
      return '(Lowest First)';
    case 'student_name':
      return '(A → Z)';
    case 'due_month':
      return '(Jan → Dec)';
    case 'admission_due':
    case 'monthly_due':
    case 'total_due':
      return '(Low → High)';
    default:
      return '(A → Z)';
  }
}

function getSortDescLabel(key?: string) {
  switch (key) {
    case 'sl':
      return '(100 → 1)';
    case 'registration_no':
      return '(Highest First)';
    case 'student_name':
      return '(Z → A)';
    case 'due_month':
      return '(Dec → Jan)';
    case 'admission_due':
    case 'monthly_due':
    case 'total_due':
      return '(High → Low)';
    default:
      return '(Z → A)';
  }
}

function NavTabLink({
  path,
  style,
  onPress,
  children,
}: {
  path: string;
  style: any;
  onPress?: () => void;
  children: React.ReactNode;
}) {
  if (Platform.OS === 'web') {
    return (
      <a
        href={path}
        onClick={(e: any) => {
          if (e.metaKey || e.ctrlKey || e.button === 1) return;
          e.preventDefault();
          if (onPress) {
            onPress();
          } else {
            router.push(path as any);
          }
        }}
        style={{
          ...StyleSheet.flatten(style),
          display: 'flex',
          boxSizing: 'border-box',
          textDecorationLine: 'none',
          textDecoration: 'none',
          cursor: 'pointer',
        } as any}
      >
        {children}
      </a>
    );
  }
  return (
    <TouchableOpacity
      style={style}
      onPress={() => {
        if (onPress) {
          onPress();
        } else {
          router.push(path as any);
        }
      }}
    >
      {children}
    </TouchableOpacity>
  );
}

const CLASS_OPTIONS = [
  { label: 'All Classes', value: 'all' },
  { label: 'Class V', value: '6' },
  { label: 'Class VI', value: '7' },
  { label: 'Class VII', value: '8' },
  { label: 'Class VIII', value: '9' },
  { label: 'Class IX', value: '10' },
  { label: 'Class X', value: '11' },
  { label: 'Class XI-Sc.', value: '12' },
  { label: 'Class XI-Arts', value: '13' },
  { label: 'Class XII-Sc.', value: '16' },
  { label: 'Class XII-Arts', value: '15' },
];

const SESSION_OPTIONS = [
  { label: 'Last 2 Sessions (2026 & 2025)', value: 'last_2_sessions' },
  { label: 'Session 2026-2027 (2026)', value: '2026' },
  { label: 'Session 2025-2026 (2025)', value: '2025' },
];

export default function DueFeesScreen() {
  const scrollRef = useRef<any>(null);
  const [toDate, setToDate] = useState<string>(getTodayDate());
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [selectedSession, setSelectedSession] = useState<string>('last_2_sessions');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [loading, setLoading] = useState<boolean>(false);
  const [exportingExcel, setExportingExcel] = useState<boolean>(false);
  const [dueData, setDueData] = useState<any>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState<boolean>(false);
  const [showHostelFeesTab, setShowHostelFeesTab] = useState<boolean>(false);

  // Column Sorting
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [activeFilterMenuCol, setActiveFilterMenuCol] = useState<DueColumnDef | null>(null);

  const openColumnMenu = (col: DueColumnDef) => {
    setActiveFilterMenuCol(col);
  };

  const handleSort = (colKey: string, direction: 'asc' | 'desc') => {
    if (sortColumn === colKey && sortDirection === direction) {
      setSortColumn(null);
    } else {
      setSortColumn(colKey);
      setSortDirection(direction);
    }
  };

  // Portal Credentials Modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [portalUsername, setPortalUsername] = useState('mosaraf');
  const [portalPassword, setPortalPassword] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // Auto Due Reminder Voice Call State
  const [reminderData, setReminderData] = useState<any>(null);
  const [togglingReminder, setTogglingReminder] = useState(false);
  const [syncingReminder, setSyncingReminder] = useState(false);
  const [sendingTestCall, setSendingTestCall] = useState(false);
  const [testMobileInput, setTestMobileInput] = useState('');
  const [showReminderLogs, setShowReminderLogs] = useState(false);
  const [savingClasses, setSavingClasses] = useState(false);
  const [reminderClassFilter, setReminderClassFilter] = useState<string>('ALL');
  const [togglingForceRun, setTogglingForceRun] = useState(false);

  // SDF Due Reminder State (Min ₹100 • Every Thursday)
  const [togglingSdf, setTogglingSdf] = useState(false);
  const [syncingSdf, setSyncingSdf] = useState(false);
  const [togglingSdfForceRun, setTogglingSdfForceRun] = useState(false);
  const [savingSdfClasses, setSavingSdfClasses] = useState(false);
  const [sendingSdfTest, setSendingSdfTest] = useState(false);
  const [sdfTestInput, setSdfTestInput] = useState('');
  const [showSdfLogs, setShowSdfLogs] = useState(false);
  const [sdfClassFilter, setSdfClassFilter] = useState<string>('ALL');

  const handleToggleSdfEnabled = async () => {
    const nextVal = !Boolean(reminderData?.settings?.sdf_enabled);
    try {
      setTogglingSdf(true);
      const res = await api('/api/dues/reminder/settings', {
        method: 'PUT',
        body: JSON.stringify({ sdf_enabled: nextVal }),
      });
      if (res?.success) await loadReminderStatus();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to update SDF auto-call');
    } finally {
      setTogglingSdf(false);
    }
  };

  const handleSyncSdf = async () => {
    try {
      setSyncingSdf(true);
      const res = await api('/api/dues/reminder/sdf/sync', { method: 'POST', body: JSON.stringify({ min_amount: 100 }) });
      if (res?.success) {
        Alert.alert('SDF Dues Synced', `Active students with SDF due ≥ ₹${res.minAmount}: ${res.synced} (Cycle: ${res.cycleMonth})`);
        await loadReminderStatus();
      }
    } catch (err: any) {
      Alert.alert('Sync Failed', err?.message || 'Could not sync SDF dues');
    } finally {
      setSyncingSdf(false);
    }
  };

  const handleToggleSdfForceRun = async () => {
    const isRunning = Boolean(reminderData?.settings?.sdf_force_run_now);
    const activeList: string[] = Array.isArray(reminderData?.settings?.sdf_active_classes)
      ? reminderData.settings.sdf_active_classes
      : [];
    const targetLabel = activeList.length === 0 ? 'All Classes' : activeList.join(', ');
    if (!isRunning && Platform.OS === 'web' && typeof window !== 'undefined') {
      const ok = window.confirm(`এখনই SDF Due ভয়েস কল শুরু করবেন?\n\nSelected Classes: ${targetLabel}\nMinimum Due: ₹100`);
      if (!ok) return;
    }
    try {
      setTogglingSdfForceRun(true);
      const res = await api('/api/dues/reminder/settings', {
        method: 'PUT',
        body: JSON.stringify({ sdf_force_run_now: !isRunning }),
      });
      if (res?.success) await loadReminderStatus();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to toggle SDF Run Now');
    } finally {
      setTogglingSdfForceRun(false);
    }
  };

  const handleToggleSdfClass = async (className: string) => {
    const current: string[] = Array.isArray(reminderData?.settings?.sdf_active_classes)
      ? reminderData.settings.sdf_active_classes
      : [];
    let next: string[];
    if (current.length === 0) next = [className];
    else if (current.includes(className)) next = current.filter((c) => c !== className);
    else next = [...current, className];
    try {
      setSavingSdfClasses(true);
      const res = await api('/api/dues/reminder/settings', {
        method: 'PUT',
        body: JSON.stringify({ sdf_active_classes: next }),
      });
      if (res?.success) {
        setSdfClassFilter(next.length > 0 ? 'SELECTED' : 'ALL');
        await loadReminderStatus();
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to update SDF active classes');
    } finally {
      setSavingSdfClasses(false);
    }
  };

  const handleSelectAllSdfClasses = async () => {
    try {
      setSavingSdfClasses(true);
      const res = await api('/api/dues/reminder/settings', {
        method: 'PUT',
        body: JSON.stringify({ sdf_active_classes: [] }),
      });
      if (res?.success) {
        setSdfClassFilter('ALL');
        await loadReminderStatus();
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to reset SDF class filter');
    } finally {
      setSavingSdfClasses(false);
    }
  };

  const handleSdfTestCall = async () => {
    const clean = sdfTestInput.trim();
    if (!clean) {
      Alert.alert('Input Required', 'Enter a 10-digit mobile number or Student Reg No for SDF Test Call.');
      return;
    }
    try {
      setSendingSdfTest(true);
      const isTenDigits = /^\d{10}$/.test(clean.replace(/\D/g, '')) && clean.replace(/\D/g, '').length === 10;
      const body = isTenDigits
        ? { mobile: clean.replace(/\D/g, ''), reg_no: '37262', student_name: 'Kalema Khatun', sdf_due_amount: 500 }
        : { reg_no: clean };
      const res = await api('/api/dues/reminder/sdf/test-call', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (res?.success) {
        Alert.alert('SDF Test Call Queued', 'Calling Booth PC will dial within 10 seconds.');
        setShowSdfLogs(true);
        await loadReminderStatus();
      }
    } catch (err: any) {
      Alert.alert('SDF Test Call Failed', err?.message || 'Could not queue SDF test call');
    } finally {
      setSendingSdfTest(false);
    }
  };

  const handleRetryReminderCall = async (callId: number) => {
    try {
      const res = await api(`/api/dues/reminder/calls/${callId}/retry`, { method: 'POST' });
      if (res?.success) {
        await loadReminderStatus();
      }
    } catch (err: any) {
      Alert.alert('Retry Failed', err?.message || 'Could not re-queue call');
    }
  };

  const handleToggleForceRun = async () => {
    const isRunning = Boolean(reminderData?.settings?.force_run_now);
    const activeList: string[] = Array.isArray(reminderData?.settings?.active_classes)
      ? reminderData.settings.active_classes
      : [];
    const targetLabel = activeList.length === 0 ? 'All Classes' : activeList.join(', ');

    if (!isRunning && Platform.OS === 'web' && typeof window !== 'undefined') {
      const ok = window.confirm(
        `এখনই ম্যানুয়ালি কল শুরু করবেন?\n\nSelected Classes: ${targetLabel}\n\nCalling Booth পিসি (192.168.0.192) ১০ সেকেন্ডের মধ্যে একের পর এক কল করা শুরু করবে।`
      );
      if (!ok) return;
    }

    try {
      setTogglingForceRun(true);
      const res = await api('/api/dues/reminder/settings', {
        method: 'PUT',
        body: JSON.stringify({ force_run_now: !isRunning }),
      });
      if (res?.success) {
        await loadReminderStatus();
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to toggle manual Run Now');
    } finally {
      setTogglingForceRun(false);
    }
  };

  const handleToggleReminderClass = async (className: string) => {
    const current: string[] = Array.isArray(reminderData?.settings?.active_classes)
      ? reminderData.settings.active_classes
      : [];
    let next: string[];
    if (current.length === 0) {
      // Currently "All Classes" -> clicking one selects just that class for today
      next = [className];
    } else if (current.includes(className)) {
      next = current.filter((c) => c !== className);
    } else {
      next = [...current, className];
    }
    try {
      setSavingClasses(true);
      const res = await api('/api/dues/reminder/settings', {
        method: 'PUT',
        body: JSON.stringify({ active_classes: next }),
      });
      if (res?.success) {
        setReminderClassFilter(next.length > 0 ? 'SELECTED' : 'ALL');
        await loadReminderStatus();
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to update active classes');
    } finally {
      setSavingClasses(false);
    }
  };

  const handleSelectAllReminderClasses = async () => {
    try {
      setSavingClasses(true);
      const res = await api('/api/dues/reminder/settings', {
        method: 'PUT',
        body: JSON.stringify({ active_classes: [] }),
      });
      if (res?.success) {
        setReminderClassFilter('ALL');
        await loadReminderStatus();
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to reset class filter');
    } finally {
      setSavingClasses(false);
    }
  };

  const loadReminderStatus = async () => {
    try {
      const res = await api('/api/dues/reminder/status');
      if (res?.success) setReminderData(res);
    } catch {
      // ignore background poll errors
    }
  };

  const handleToggleReminder = async () => {
    const nextVal = !Boolean(reminderData?.settings?.is_enabled);
    try {
      setTogglingReminder(true);
      const res = await api('/api/dues/reminder/settings', {
        method: 'PUT',
        body: JSON.stringify({ is_enabled: nextVal }),
      });
      if (res?.success) {
        await loadReminderStatus();
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to update auto-call setting');
    } finally {
      setTogglingReminder(false);
    }
  };

  const handleSyncReminder = async () => {
    try {
      setSyncingReminder(true);
      const res = await api('/api/dues/reminder/sync', { method: 'POST' });
      if (res?.success) {
        Alert.alert(
          'Synced Eligible Students',
          `Active students with 2+ months due synced: ${res.synced} (Cycle: ${res.cycleMonth})`
        );
        await loadReminderStatus();
      }
    } catch (err: any) {
      Alert.alert('Sync Failed', err?.message || 'Could not sync due list');
    } finally {
      setSyncingReminder(false);
    }
  };

  const handleTestReminderCall = async () => {
    const clean = testMobileInput.trim();
    if (!clean) {
      Alert.alert('Input Required', 'Enter a 10-digit mobile number or Student Reg No for Test Call.');
      return;
    }
    try {
      setSendingTestCall(true);
      const isTenDigits = /^\d{10}$/.test(clean.replace(/\D/g, '')) && clean.replace(/\D/g, '').length === 10;
      const body = isTenDigits
        ? { mobile: clean.replace(/\D/g, ''), reg_no: '37262', student_name: 'Kalema Khatun', due_months: 'October, November' }
        : { reg_no: clean, due_months: 'October, November' };
      const res = await api('/api/dues/reminder/test-call', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (res?.success) {
        Alert.alert('Test Call Queued', 'Calling Booth PC will dial within a few seconds.');
        setShowReminderLogs(true);
        await loadReminderStatus();
      }
    } catch (err: any) {
      Alert.alert('Test Call Failed', err?.message || 'Could not queue test call');
    } finally {
      setSendingTestCall(false);
    }
  };

  useEffect(() => {
    void getUser<any>().then((u) => {
      if (u?.role === 'super_admin') setIsSuperAdmin(true);
      setShowHostelFeesTab(Boolean(u) && !isHostelFeesBlockedUser(u));
    });
    void loadDueList();
    void loadReminderStatus();
  }, []);

  useEffect(() => {
    const shouldPoll = Boolean(
      reminderData?.settings?.is_enabled ||
      reminderData?.settings?.force_run_now ||
      reminderData?.settings?.sdf_enabled ||
      reminderData?.settings?.sdf_force_run_now ||
      reminderData?.activeCall ||
      showReminderLogs ||
      showSdfLogs
    );
    if (!shouldPoll) return;
    const t = setInterval(() => {
      void loadReminderStatus();
    }, 5000);
    return () => clearInterval(t);
  }, [
    reminderData?.settings?.is_enabled,
    reminderData?.settings?.force_run_now,
    reminderData?.settings?.sdf_enabled,
    reminderData?.settings?.sdf_force_run_now,
    Boolean(reminderData?.activeCall),
    showReminderLogs,
    showSdfLogs,
  ]);

  const loadDueList = async (targetToDate = toDate, targetClass = selectedClass, targetSession = selectedSession) => {
    try {
      setLoading(true);
      const q = new URLSearchParams();
      if (targetToDate) q.set('to_date', targetToDate);
      if (targetClass) q.set('class_id', targetClass);
      if (targetSession) q.set('session_year', targetSession);

      const res = await api('/api/guardians/admin/due-list?' + q.toString(), {
        timeoutMs: 90000,
      });

      if (res?.need_login) {
        setDueData(null);
        if (isSuperAdmin) setSettingsOpen(true);
        Alert.alert('Login Required', res.message || 'Please connect your Al-Ameen Accounts credentials.');
        return;
      }

      setDueData(res);
    } catch (err: any) {
      console.error('Failed to load dues:', err);
      Alert.alert('Due List', err.message || 'Unable to fetch due fees from Accounts portal.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveCredentials = async () => {
    if (!portalUsername.trim() || !portalPassword.trim()) {
      Alert.alert('Validation Error', 'Please enter both username and password.');
      return;
    }
    try {
      setSavingSettings(true);
      const res = await api('/api/guardians/admin/alameen-accounts/login', {
        method: 'POST',
        body: JSON.stringify({
          username: portalUsername.trim(),
          password: portalPassword.trim(),
        }),
      });
      if (res?.success) {
        Alert.alert('Success', 'Credentials verified and saved successfully.');
        setSettingsOpen(false);
        setPortalPassword('');
        void loadDueList();
      } else {
        Alert.alert('Login Failed', res?.message || 'Could not log in to Accounts portal.');
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Failed to connect to Accounts portal.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      setExportingExcel(true);
      const token = await getToken();
      const base = getApiBase();
      const exportUrl = `${base}/api/guardians/admin/due-list-export?to_date=${toDate}&class_id=${selectedClass}&session_year=${selectedSession}`;

      if (Platform.OS === 'web') {
        const response = await fetch(exportUrl, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        if (!response.ok) throw new Error('Failed to download Excel file');
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `due_fees_list_${toDate || 'report'}.xlsx`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
      } else {
        await Linking.openURL(exportUrl);
      }
    } catch (err: any) {
      Alert.alert('Excel Export Error', err.message || 'Failed to export Excel.');
    } finally {
      setExportingExcel(false);
    }
  };

  // WhatsApp Message Action
  const handleSendWhatsApp = (item: any) => {
    const rawNumber = String(item.whatsapp || item.phone || '').trim();
    const cleanNum = rawNumber.replace(/[^0-9]/g, '');
    if (!cleanNum || cleanNum.length < 10) {
      Alert.alert('Invalid Number', `No valid WhatsApp number found for ${item.student_name}.`);
      return;
    }
    const intlNumber = cleanNum.length === 10 ? `91${cleanNum}` : cleanNum;
    const msg = item.whatsapp_message || `Dear, ${item.student_name}, Reg.No.${item.registration_no}, class-${item.class_name}, Pay Your total dues Rs.${item.total_due} , if already paid please ignore it. From-Al Ameen Mission Academy,Memari`;
    const url = `https://wa.me/${intlNumber}?text=${encodeURIComponent(msg)}`;

    if (Platform.OS === 'web') {
      window.open(url, '_blank');
    } else {
      Linking.openURL(url).catch(() => {
        Alert.alert('Error', 'Unable to open WhatsApp.');
      });
    }
  };

  // Direct Phone Call Action
  const handlePhoneCall = (item: any) => {
    const rawNumber = String(item.phone || item.whatsapp || '').trim();
    const cleanNum = rawNumber.replace(/[^0-9]/g, '');
    if (!cleanNum || cleanNum.length < 10) {
      Alert.alert('Invalid Number', `No phone number found for ${item.student_name}.`);
      return;
    }
    const url = `tel:${cleanNum}`;
    if (Platform.OS === 'web') {
      window.location.href = url;
    } else {
      Linking.openURL(url).catch(() => {
        Alert.alert('Call Error', 'Unable to initiate phone call.');
      });
    }
  };

  // WhatsApp Voice Call Action
  const handleWhatsAppCall = (item: any) => {
    const rawNumber = String(item.whatsapp || item.phone || '').trim();
    const cleanNum = rawNumber.replace(/[^0-9]/g, '');
    if (!cleanNum || cleanNum.length < 10) {
      Alert.alert('Invalid Number', `No WhatsApp number found for ${item.student_name}.`);
      return;
    }
    const intlNumber = cleanNum.length === 10 ? `91${cleanNum}` : cleanNum;
    const url = `https://wa.me/${intlNumber}`;

    if (Platform.OS === 'web') {
      window.open(url, '_blank');
    } else {
      Linking.openURL(url).catch(() => {
        Alert.alert('Error', 'Unable to open WhatsApp.');
      });
    }
  };

  // Filtered rows by search input
  const searchedRows = useMemo(() => {
    const rows = dueData?.rows || [];
    if (!searchQuery.trim()) return rows;
    const q = searchQuery.toLowerCase().trim();
    return rows.filter((r: any) => {
      const reg = String(r.registration_no || '').toLowerCase();
      const name = String(r.student_name || '').toLowerCase();
      const cls = String(r.class_name || '').toLowerCase();
      const fName = String(r.father_name || '').toLowerCase();
      const phone = String(r.phone || '').toLowerCase();
      const month = String(r.due_month || '').toLowerCase();
      return reg.includes(q) || name.includes(q) || cls.includes(q) || fName.includes(q) || phone.includes(q) || month.includes(q);
    });
  }, [dueData?.rows, searchQuery]);

  // Sorted rows
  const filteredRows = useMemo(() => {
    if (!sortColumn) return searchedRows;
    const sorted = [...searchedRows];

    const parseNum = (val: any) => {
      if (typeof val === 'number') return val;
      const clean = String(val || '').replace(/[^0-9.-]/g, '');
      const n = parseFloat(clean);
      return isNaN(n) ? 0 : n;
    };

    const MONTH_MAP: Record<string, number> = {
      jan: 1, january: 1,
      feb: 2, february: 2,
      mar: 3, march: 3,
      apr: 4, april: 4,
      may: 5,
      jun: 6, june: 6,
      jul: 7, july: 7,
      aug: 8, august: 8,
      sep: 9, sept: 9, september: 9,
      oct: 10, october: 10,
      nov: 11, november: 11,
      dec: 12, december: 12,
    };

    const getMonthNum = (val: any) => {
      const str = String(val || '').toLowerCase().trim();
      for (const [k, num] of Object.entries(MONTH_MAP)) {
        if (str.includes(k)) return num;
      }
      return 99;
    };

    sorted.sort((a: any, b: any) => {
      let cmp = 0;
      switch (sortColumn) {
        case 'sl': {
          const slA = parseNum(a.sl_no || a.sl || 0);
          const slB = parseNum(b.sl_no || b.sl || 0);
          cmp = slA - slB;
          break;
        }
        case 'registration_no': {
          const numA = parseNum(a.registration_no);
          const numB = parseNum(b.registration_no);
          if (numA && numB && numA !== numB) {
            cmp = numA - numB;
          } else {
            cmp = String(a.registration_no || '').localeCompare(String(b.registration_no || ''), undefined, { numeric: true });
          }
          break;
        }
        case 'class_name': {
          cmp = String(a.class_name || '').localeCompare(String(b.class_name || ''));
          break;
        }
        case 'student_name': {
          cmp = String(a.student_name || '').localeCompare(String(b.student_name || ''));
          break;
        }
        case 'admission_due': {
          cmp = parseNum(a.admission_due) - parseNum(b.admission_due);
          break;
        }
        case 'monthly_due': {
          cmp = parseNum(a.monthly_due) - parseNum(b.monthly_due);
          break;
        }
        case 'due_month': {
          const mA = getMonthNum(a.due_month);
          const mB = getMonthNum(b.due_month);
          cmp = mA - mB;
          if (cmp === 0) {
            cmp = String(a.due_month || '').localeCompare(String(b.due_month || ''));
          }
          break;
        }
        case 'total_due': {
          cmp = parseNum(a.total_due) - parseNum(b.total_due);
          break;
        }
        default: {
          const valA = String(a[sortColumn] || '');
          const valB = String(b[sortColumn] || '');
          cmp = valA.localeCompare(valB);
        }
      }
      return sortDirection === 'desc' ? -cmp : cmp;
    });

    return sorted;
  }, [searchedRows, sortColumn, sortDirection]);

  // Dynamic filtered totals
  const totals = useMemo(() => {
    const count = filteredRows.length;
    const admDue = filteredRows.reduce((sum: number, r: any) => sum + (Number(r.admission_due) || 0), 0);
    const mDue = filteredRows.reduce((sum: number, r: any) => sum + (Number(r.monthly_due) || 0), 0);
    const totDue = filteredRows.reduce((sum: number, r: any) => sum + (Number(r.total_due) || 0), 0);
    return { count, admDue, mDue, totDue };
  }, [filteredRows]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <AcademyHeader
        subtitle="Al-Ameen Mission Academy Memari • Accounts Portal Live Sync"
        extraActions={
          isSuperAdmin ? (
            <TouchableOpacity
              onPress={() => setSettingsOpen(true)}
              style={styles.settingsHeaderBtn}
            >
              <Text style={styles.settingsHeaderBtnText}>⚙️ Portal Login</Text>
            </TouchableOpacity>
          ) : undefined
        }
      />

      <ScrollView
        ref={scrollRef}
        style={styles.scrollContainer}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Navigation Tabs (Accounts Sub-Menus) */}
        <View style={styles.tabNav}>
          <NavTabLink
            path="/fees?tab=fees_collection"
            style={styles.tabBtn}
          >
            <Text style={styles.tabBtnText}>💳 Fees</Text>
          </NavTabLink>

          <NavTabLink
            path="/fees?tab=receipt_payment"
            style={styles.tabBtn}
          >
            <Text style={styles.tabBtnText}>📑 Receipt & Payment</Text>
          </NavTabLink>

          <NavTabLink
            path="/due-fees"
            style={[styles.tabBtn, styles.tabBtnActive]}
          >
            <Text style={[styles.tabBtnText, styles.tabBtnTextActive]}>
              ⏳ Due Fees
            </Text>
          </NavTabLink>

          <NavTabLink
            path="/bank-statement-matcher"
            style={styles.tabBtn}
          >
            <Text style={styles.tabBtnText}>🏦 Bank Matcher</Text>
          </NavTabLink>

          {showHostelFeesTab && (
            <NavTabLink
              path="/hostel-fees"
              style={styles.tabBtn}
            >
              <Text style={styles.tabBtnText}>🏠 Hostel Fees</Text>
            </NavTabLink>
          )}

          <NavTabLink
            path="/daily-cashbook"
            style={styles.tabBtn}
          >
            <Text style={styles.tabBtnText}>📒 Daily Cash Book</Text>
          </NavTabLink>
        </View>

        {/* Filter Controls Bar */}
        <View style={styles.filterCard}>
          <View style={styles.filterRow}>
            {/* Date To */}
            <View style={styles.filterItem}>
              <DatePickerField
                label="Date To (Current Date)"
                value={toDate}
                onChange={setToDate}
              />
            </View>

            {/* Class Filter */}
            <View style={styles.filterItem}>
              <Text style={styles.filterLabel}>Class / Course</Text>
              <View style={styles.selectWrapper}>
                <select
                  value={selectedClass}
                  onChange={(e) => setSelectedClass(e.target.value)}
                  style={{
                    width: '100%',
                    height: 42,
                    padding: '8px 12px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#ffffff',
                    fontSize: 14,
                    color: '#1e293b',
                    outlineStyle: 'none',
                    fontWeight: 600,
                  }}
                >
                  {CLASS_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </View>
            </View>

            {/* Session Filter */}
            <View style={styles.filterItem}>
              <Text style={styles.filterLabel}>Session</Text>
              <View style={styles.selectWrapper}>
                <select
                  value={selectedSession}
                  onChange={(e) => setSelectedSession(e.target.value)}
                  style={{
                    width: '100%',
                    height: 42,
                    padding: '8px 12px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#ffffff',
                    fontSize: 14,
                    color: '#1e293b',
                    outlineStyle: 'none',
                    fontWeight: 600,
                  }}
                >
                  {SESSION_OPTIONS.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </View>
            </View>
          </View>

          {/* Action Buttons & Search */}
          <View style={styles.searchAndActionsRow}>
            <View style={styles.searchInputContainer}>
              <Text style={styles.searchIcon}>🔍</Text>
              <TextInput
                style={styles.searchInput}
                placeholder="Search by Name, Reg No, Mobile, Month..."
                placeholderTextColor="#94a3b8"
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
              {searchQuery ? (
                <TouchableOpacity onPress={() => setSearchQuery('')}>
                  <Text style={styles.clearSearchIcon}>✕</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            <View style={styles.btnRow}>
              <TouchableOpacity
                style={styles.searchBtn}
                onPress={() => loadDueList(toDate, selectedClass, selectedSession)}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text style={styles.searchBtnText}>🔄 Fetch Live Dues</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.exportBtn}
                onPress={handleExportExcel}
                disabled={exportingExcel || loading}
              >
                {exportingExcel ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text style={styles.exportBtnText}>📥 Export Excel</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Summary Metric KPI Cards */}
        <View style={styles.kpiContainer}>
          <View style={[styles.kpiCard, { borderLeftColor: '#3b82f6' }]}>
            <Text style={styles.kpiLabel}>STUDENTS WITH DUE</Text>
            <Text style={[styles.kpiValue, { color: '#1d4ed8' }]}>{totals.count}</Text>
          </View>

          <View style={[styles.kpiCard, { borderLeftColor: '#f59e0b' }]}>
            <Text style={styles.kpiLabel}>ADMISSION DUE</Text>
            <Text style={[styles.kpiValue, { color: '#b45309' }]}>
              ₹{formatCurrency(totals.admDue)}
            </Text>
          </View>

          <View style={[styles.kpiCard, { borderLeftColor: '#8b5cf6' }]}>
            <Text style={styles.kpiLabel}>MONTHLY DUE</Text>
            <Text style={[styles.kpiValue, { color: '#6d28d9' }]}>
              ₹{formatCurrency(totals.mDue)}
            </Text>
          </View>

          <View style={[styles.kpiCard, { borderLeftColor: '#ef4444' }]}>
            <Text style={styles.kpiLabel}>TOTAL DUE</Text>
            <Text style={[styles.kpiValue, { color: '#b91c1c' }]}>
              ₹{formatCurrency(totals.totDue)}
            </Text>
          </View>
        </View>

        {/* Auto Due Reminder Voice Call Control */}
        <View style={{ backgroundColor: '#ffffff', borderRadius: 12, padding: 14, marginBottom: 14, borderWidth: 1, borderColor: '#cbd5e1' }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flex: 1, minWidth: 240 }}>
              <Text style={{ fontSize: 15, fontWeight: '800', color: '#0f172a' }}>
                📞 Auto Due Reminder Voice Call (2+ Months Monthly Due)
              </Text>
              <Text style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>
                20th–30th • 8 AM – 8 PM (Excl. Fri & Sat) • Active DB Students Only • Father → Mother → 2h Retry
              </Text>
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <TouchableOpacity
                onPress={handleToggleReminder}
                disabled={togglingReminder}
                style={{
                  backgroundColor: reminderData?.settings?.is_enabled ? '#16a34a' : '#dc2626',
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 8,
                }}
              >
                <Text style={{ color: '#ffffff', fontWeight: '800', fontSize: 12 }}>
                  {togglingReminder ? 'Saving...' : reminderData?.settings?.is_enabled ? '● AUTO CALL: ON' : '○ AUTO CALL: OFF'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleToggleForceRun}
                disabled={togglingForceRun}
                style={{
                  backgroundColor: reminderData?.settings?.force_run_now ? '#ea580c' : '#15803d',
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 8,
                }}
              >
                <Text style={{ color: '#ffffff', fontWeight: '800', fontSize: 12 }}>
                  {togglingForceRun ? 'Updating...' : reminderData?.settings?.force_run_now ? '⏹ Stop Run Now' : '▶ Run Now'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleSyncReminder}
                disabled={syncingReminder}
                style={{ backgroundColor: '#0284c7', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 }}
              >
                <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 12 }}>
                  {syncingReminder ? 'Syncing...' : '🔄 Sync 2+ Months'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => { setShowReminderLogs((v) => !v); void loadReminderStatus(); }}
                style={{ backgroundColor: '#334155', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 }}
              >
                <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 12 }}>
                  {showReminderLogs ? '▲ Hide Logs' : `📋 Call Logs (${reminderData?.logs?.length || 0})`}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {reminderData?.activeCall && (
            <View style={{ marginTop: 10, backgroundColor: '#fef2f2', borderColor: '#ef4444', borderWidth: 1, borderRadius: 8, padding: 10 }}>
              <Text style={{ color: '#b91c1c', fontWeight: '800', fontSize: 13 }}>
                🔴 LIVE CALL IN PROGRESS: {reminderData.activeCall.student_name} ({reminderData.activeCall.reg_no}) → {reminderData.activeCall.last_target || 'Dialing'} ({reminderData.activeCall.last_dialed_mobile || reminderData.activeCall.father_mobile || '...'})
              </Text>
            </View>
          )}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, gap: 10 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#0369a1', backgroundColor: '#e0f2fe', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}>
                Pending: {reminderData?.summary?.pending || 0}
              </Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#15803d', backgroundColor: '#dcfce7', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}>
                Answered: {reminderData?.summary?.answered || 0}
              </Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#b45309', backgroundColor: '#fef3c7', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}>
                Retry (2h): {reminderData?.summary?.retry_wait || 0}
              </Text>
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '700',
                  color: reminderData?.settings?.force_run_now ? '#ffffff' : reminderData?.window?.allowed ? '#15803d' : '#64748b',
                  backgroundColor: reminderData?.settings?.force_run_now ? '#ea580c' : reminderData?.window?.allowed ? '#dcfce7' : '#f1f5f9',
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                  borderRadius: 6,
                }}
              >
                {reminderData?.settings?.force_run_now
                  ? 'MANUAL RUN ACTIVE'
                  : `Window: ${reminderData?.window?.allowed ? 'ACTIVE NOW' : 'WAITING (20-30th 8AM-8PM)'}`}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <TextInput
                value={testMobileInput}
                onChangeText={setTestMobileInput}
                placeholder="Test Mobile / Reg No"
                placeholderTextColor="#94a3b8"
                style={{
                  borderWidth: 1,
                  borderColor: '#cbd5e1',
                  borderRadius: 6,
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  fontSize: 12,
                  minWidth: 160,
                  color: '#0f172a',
                  backgroundColor: '#f8fafc',
                }}
              />
              <TouchableOpacity
                onPress={handleTestReminderCall}
                disabled={sendingTestCall}
                style={{ backgroundColor: '#7c3aed', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6 }}
              >
                <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 12 }}>
                  {sendingTestCall ? 'Queuing...' : '📞 Test Call'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Class-wise Calling Control */}
          {Array.isArray(reminderData?.classSummary) && reminderData.classSummary.length > 0 && (
            <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#e2e8f0' }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, gap: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#0f172a' }}>
                  🎯 Class-wise Active Control (যে ক্লাস সিলেক্ট করবেন শুধু সেগুলোতেই কল যাবে)
                </Text>
                <Text style={{ fontSize: 11, color: '#475569', fontWeight: '600' }}>
                  {(reminderData?.settings?.active_classes || []).length === 0
                    ? 'Active: All Classes'
                    : `Active: ${(reminderData.settings.active_classes || []).join(', ')}`}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <TouchableOpacity
                  onPress={handleSelectAllReminderClasses}
                  disabled={savingClasses}
                  style={{
                    backgroundColor: (reminderData?.settings?.active_classes || []).length === 0 ? '#0f172a' : '#f1f5f9',
                    borderColor: (reminderData?.settings?.active_classes || []).length === 0 ? '#0f172a' : '#cbd5e1',
                    borderWidth: 1,
                    borderRadius: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '800', color: (reminderData?.settings?.active_classes || []).length === 0 ? '#ffffff' : '#334155' }}>
                    🌐 All Classes
                  </Text>
                </TouchableOpacity>

                {reminderData.classSummary.map((cs: any) => {
                  const activeList: string[] = Array.isArray(reminderData?.settings?.active_classes)
                    ? reminderData.settings.active_classes
                    : [];
                  const isExplicitlySelected = activeList.includes(cs.class_name);
                  const isAllMode = activeList.length === 0;
                  const isOn = isAllMode || isExplicitlySelected;
                  const allDone = cs.total > 0 && cs.remaining === 0;
                  return (
                    <TouchableOpacity
                      key={cs.class_name}
                      onPress={() => handleToggleReminderClass(cs.class_name)}
                      disabled={savingClasses}
                      style={{
                        backgroundColor: allDone ? '#f0fdf4' : isOn ? '#dcfce7' : '#f8fafc',
                        borderColor: allDone ? '#86efac' : isOn ? '#16a34a' : '#cbd5e1',
                        borderWidth: 1.5,
                        borderRadius: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '800', color: isOn ? '#14532d' : '#475569' }}>
                        {isExplicitlySelected ? '☑ ' : isAllMode ? '● ' : '☐ '}{cs.class_name}
                      </Text>
                      <Text style={{ fontSize: 10, color: isOn ? '#166534' : '#64748b', fontWeight: '600' }}>
                        ✓ {cs.answered}/{cs.total} • {cs.remaining > 0 ? `বাকি ${cs.remaining}` : 'Done'}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {showReminderLogs && (
            <View style={{ marginTop: 12, borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 10 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                {['ALL', 'SELECTED', 'TEST', ...((reminderData?.classSummary || []).map((c: any) => c.class_name))].map((cls) => {
                  const activeList: string[] = Array.isArray(reminderData?.settings?.active_classes)
                    ? reminderData.settings.active_classes
                    : [];
                  if (cls === 'SELECTED' && activeList.length === 0) return null;
                  return (
                    <TouchableOpacity
                      key={cls}
                      onPress={() => setReminderClassFilter(cls)}
                      style={{
                        backgroundColor: reminderClassFilter === cls ? '#1e293b' : '#f1f5f9',
                        paddingHorizontal: 9,
                        paddingVertical: 4,
                        borderRadius: 6,
                      }}
                    >
                      <Text style={{ fontSize: 10, fontWeight: '700', color: reminderClassFilter === cls ? '#ffffff' : '#334155' }}>
                        {cls === 'ALL' ? 'All Logs' : cls === 'SELECTED' ? `Selected (${activeList.join(', ')})` : cls === 'TEST' ? 'Test Calls' : cls}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator>
                <View style={{ minWidth: 1015 }}>
                  <View style={{ flexDirection: 'row', backgroundColor: '#f1f5f9', paddingVertical: 6, paddingHorizontal: 8, borderRadius: 6 }}>
                    <Text style={{ width: 46, fontWeight: '800', fontSize: 11, color: '#334155' }}>SL No</Text>
                    <Text style={{ width: 90, fontWeight: '800', fontSize: 11, color: '#334155' }}>Reg No</Text>
                    <Text style={{ width: 150, fontWeight: '800', fontSize: 11, color: '#334155' }}>Student</Text>
                    <Text style={{ width: 130, fontWeight: '800', fontSize: 11, color: '#334155' }}>Due Months</Text>
                    <Text style={{ width: 120, fontWeight: '800', fontSize: 11, color: '#334155' }}>Target / Mobile</Text>
                    <Text style={{ width: 95, fontWeight: '800', fontSize: 11, color: '#334155' }}>Status</Text>
                    <Text style={{ width: 65, fontWeight: '800', fontSize: 11, color: '#334155' }}>Duration</Text>
                    <Text style={{ width: 145, fontWeight: '800', fontSize: 11, color: '#334155' }}>Call Time</Text>
                    <Text style={{ width: 170, fontWeight: '800', fontSize: 11, color: '#334155' }}>Recording / Notes</Text>
                  </View>
                  {(() => {
                    const activeList: string[] = Array.isArray(reminderData?.settings?.active_classes)
                      ? reminderData.settings.active_classes
                      : [];
                    const filteredLogs = (reminderData?.logs || []).filter((item: any) => {
                      if (reminderClassFilter === 'ALL') return true;
                      if (reminderClassFilter === 'SELECTED') {
                        if (activeList.length === 0) return true;
                        return !item.is_test && activeList.includes(String(item.class_name || '').trim());
                      }
                      if (reminderClassFilter === 'TEST') return Boolean(item.is_test);
                      return !item.is_test && String(item.class_name || '').trim() === reminderClassFilter;
                    });
                    if (filteredLogs.length === 0) {
                      return <Text style={{ padding: 10, fontSize: 12, color: '#64748b' }}>No reminder calls logged for this filter yet.</Text>;
                    }
                    return filteredLogs.map((item: any, idx: number) => {
                      const recUrl = item.recording_url
                        ? (String(item.recording_url).startsWith('http') ? item.recording_url : `${getApiBase()}${item.recording_url}`)
                        : null;
                      return (
                        <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: '#f1f5f9' }}>
                          <Text style={{ width: 46, fontSize: 11, fontWeight: '700', color: '#475569' }}>{idx + 1}</Text>
                          <Text style={{ width: 90, fontSize: 11, fontWeight: '700', color: '#0f172a' }}>{item.reg_no}{item.is_test ? ' (T)' : ''}</Text>
                          <Text style={{ width: 150, fontSize: 11, color: '#1e293b' }} numberOfLines={1}>{item.student_name}</Text>
                          <Text style={{ width: 130, fontSize: 11, color: '#475569' }} numberOfLines={1}>{item.due_months}</Text>
                          <Text style={{ width: 120, fontSize: 11, color: '#334155' }} numberOfLines={1}>
                            {item.last_target ? `${item.last_target}: ` : ''}{item.last_dialed_mobile || item.father_mobile || item.mother_mobile || '-'}
                          </Text>
                          <Text style={{ width: 95, fontSize: 11, fontWeight: '700', color: item.status === 'answered' ? '#15803d' : item.status === 'calling' ? '#dc2626' : '#b45309' }}>
                            {item.status} ({item.attempt_count || 0})
                          </Text>
                          <Text style={{ width: 65, fontSize: 11, color: '#334155' }}>{item.duration_seconds || 0}s</Text>
                          <Text style={{ width: 145, fontSize: 10, color: '#334155' }} numberOfLines={1}>
                            {formatCallDateTime(item.last_called_at || item.answered_at)}
                          </Text>
                          <View style={{ width: 170, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            {recUrl ? (
                              <TouchableOpacity
                                onPress={() => void Linking.openURL(recUrl)}
                                style={{ backgroundColor: '#0f766e', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4 }}
                              >
                                <Text style={{ color: '#ffffff', fontSize: 10, fontWeight: '700' }}>▶ Recording</Text>
                              </TouchableOpacity>
                            ) : (
                              <Text style={{ fontSize: 10, color: '#64748b', flexShrink: 1 }} numberOfLines={1}>{item.notes || '-'}</Text>
                            )}
                            {!item.is_test && item.status !== 'pending' && item.status !== 'calling' && (
                              <TouchableOpacity
                                onPress={() => void handleRetryReminderCall(item.id)}
                                style={{ backgroundColor: '#d97706', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 4 }}
                              >
                                <Text style={{ color: '#ffffff', fontSize: 10, fontWeight: '700' }}>↻ Retry</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        </View>
                      );
                    });
                  })()}
                </View>
              </ScrollView>
            </View>
          )}
        </View>

        {/* Auto SDF Due Reminder Voice Call Control (Min ₹100 • Every Thursday) */}
        <View style={{ backgroundColor: '#f0fdf4', borderRadius: 12, padding: 14, marginBottom: 14, borderWidth: 1, borderColor: '#86efac' }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flex: 1, minWidth: 240 }}>
              <Text style={{ fontSize: 17, fontWeight: '800', color: '#14532d' }}>
                💰 Auto SDF Due Reminder Voice Call (Minimum ₹100 • Every Thursday)
              </Text>
              <Text style={{ fontSize: 13, color: '#166534', marginTop: 2 }}>
                প্রতি বৃহস্পতিবার • 8 AM – 8 PM • Active DB Students (SDF Due ≥ ₹100) • শুধু SDF Due বলবে
              </Text>
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <TouchableOpacity
                onPress={handleToggleSdfEnabled}
                disabled={togglingSdf}
                style={{
                  backgroundColor: reminderData?.settings?.sdf_enabled ? '#16a34a' : '#dc2626',
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 8,
                }}
              >
                <Text style={{ color: '#ffffff', fontWeight: '800', fontSize: 13 }}>
                  {togglingSdf ? 'Saving...' : reminderData?.settings?.sdf_enabled ? '● SDF AUTO: ON' : '○ SDF AUTO: OFF'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleToggleSdfForceRun}
                disabled={togglingSdfForceRun}
                style={{
                  backgroundColor: reminderData?.settings?.sdf_force_run_now ? '#ea580c' : '#15803d',
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 8,
                }}
              >
                <Text style={{ color: '#ffffff', fontWeight: '800', fontSize: 13 }}>
                  {togglingSdfForceRun ? 'Updating...' : reminderData?.settings?.sdf_force_run_now ? '⏹ Stop SDF Run' : '▶ Run Now'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleSyncSdf}
                disabled={syncingSdf}
                style={{ backgroundColor: '#15803d', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 }}
              >
                <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 13 }}>
                  {syncingSdf ? 'Syncing...' : '🔄 Sync SDF (≥₹100)'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => { setShowSdfLogs((v) => !v); void loadReminderStatus(); }}
                style={{ backgroundColor: '#334155', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 }}
              >
                <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 13 }}>
                  {showSdfLogs ? '▲ Hide Logs' : `📋 SDF Logs (${reminderData?.sdfLogs?.length || 0})`}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, gap: 10 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#0369a1', backgroundColor: '#e0f2fe', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}>
                Pending: {reminderData?.sdfSummary?.pending || 0}
              </Text>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#15803d', backgroundColor: '#dcfce7', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}>
                Confirmed: {reminderData?.sdfSummary?.answered || 0}
              </Text>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#15803d', backgroundColor: '#dcfce7', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}>
                Retry: {reminderData?.sdfSummary?.retry_wait || 0}
              </Text>
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: '700',
                  color: reminderData?.settings?.sdf_force_run_now ? '#ffffff' : reminderData?.sdfWindow?.allowed ? '#15803d' : '#64748b',
                  backgroundColor: reminderData?.settings?.sdf_force_run_now ? '#ea580c' : reminderData?.sdfWindow?.allowed ? '#dcfce7' : '#f1f5f9',
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                  borderRadius: 6,
                }}
              >
                {reminderData?.settings?.sdf_force_run_now
                  ? 'MANUAL SDF RUN ACTIVE'
                  : `Window: ${reminderData?.sdfWindow?.allowed ? 'ACTIVE NOW (THURSDAY)' : 'WAITING (Every Thursday 8AM-8PM)'}`}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <TextInput
                value={sdfTestInput}
                onChangeText={setSdfTestInput}
                placeholder="SDF Test Mobile / Reg No"
                placeholderTextColor="#94a3b8"
                style={{
                  borderWidth: 1,
                  borderColor: '#86efac',
                  borderRadius: 6,
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  fontSize: 13,
                  minWidth: 165,
                  color: '#0f172a',
                  backgroundColor: '#ffffff',
                }}
              />
              <TouchableOpacity
                onPress={handleSdfTestCall}
                disabled={sendingSdfTest}
                style={{ backgroundColor: '#9333ea', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6 }}
              >
                <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 13 }}>
                  {sendingSdfTest ? 'Queuing...' : '📞 Test SDF'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {Array.isArray(reminderData?.sdfClassSummary) && reminderData.sdfClassSummary.length > 0 && (
            <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#bbf7d0' }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, gap: 6 }}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#14532d' }}>
                  🎯 SDF Class-wise Active Control
                </Text>
                <Text style={{ fontSize: 12.5, color: '#166534', fontWeight: '600' }}>
                  {(reminderData?.settings?.sdf_active_classes || []).length === 0
                    ? 'Active: All Classes'
                    : `Active: ${(reminderData.settings.sdf_active_classes || []).join(', ')}`}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <TouchableOpacity
                  onPress={handleSelectAllSdfClasses}
                  disabled={savingSdfClasses}
                  style={{
                    backgroundColor: (reminderData?.settings?.sdf_active_classes || []).length === 0 ? '#14532d' : '#ffffff',
                    borderColor: '#16a34a',
                    borderWidth: 1,
                    borderRadius: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                  }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: (reminderData?.settings?.sdf_active_classes || []).length === 0 ? '#ffffff' : '#14532d' }}>
                    🌐 All Classes
                  </Text>
                </TouchableOpacity>

                {reminderData.sdfClassSummary.map((cs: any) => {
                  const activeList: string[] = Array.isArray(reminderData?.settings?.sdf_active_classes)
                    ? reminderData.settings.sdf_active_classes
                    : [];
                  const isSelected = activeList.includes(cs.class_name);
                  const isAll = activeList.length === 0;
                  const isOn = isAll || isSelected;
                  const allDone = cs.total > 0 && cs.remaining === 0;
                  return (
                    <TouchableOpacity
                      key={cs.class_name}
                      onPress={() => handleToggleSdfClass(cs.class_name)}
                      disabled={savingSdfClasses}
                      style={{
                        backgroundColor: allDone ? '#f0fdf4' : isOn ? '#bbf7d0' : '#ffffff',
                        borderColor: allDone ? '#86efac' : isOn ? '#16a34a' : '#cbd5e1',
                        borderWidth: 1.5,
                        borderRadius: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                      }}
                    >
                      <Text style={{ fontSize: 12.5, fontWeight: '800', color: isOn ? '#14532d' : '#475569' }}>
                        {isSelected ? '☑ ' : isAll ? '● ' : '☐ '}{cs.class_name}
                      </Text>
                      <Text style={{ fontSize: 13, color: isOn ? '#166534' : '#64748b', fontWeight: '600' }}>
                        ✓ {cs.answered}/{cs.total} • {cs.remaining > 0 ? `বাকি ${cs.remaining}` : 'Done'}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {showSdfLogs && (
            <View style={{ marginTop: 12, borderTopWidth: 1, borderTopColor: '#bbf7d0', paddingTop: 10 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                {['ALL', 'SELECTED', 'TEST', ...((reminderData?.sdfClassSummary || []).map((c: any) => c.class_name))].map((cls) => {
                  const activeList: string[] = Array.isArray(reminderData?.settings?.sdf_active_classes)
                    ? reminderData.settings.sdf_active_classes
                    : [];
                  if (cls === 'SELECTED' && activeList.length === 0) return null;
                  return (
                    <TouchableOpacity
                      key={cls}
                      onPress={() => setSdfClassFilter(cls)}
                      style={{
                        backgroundColor: sdfClassFilter === cls ? '#14532d' : '#ffffff',
                        paddingHorizontal: 9,
                        paddingVertical: 4,
                        borderRadius: 6,
                        borderWidth: 1,
                        borderColor: '#86efac',
                      }}
                    >
                      <Text style={{ fontSize: 13, fontWeight: '700', color: sdfClassFilter === cls ? '#ffffff' : '#14532d' }}>
                        {cls === 'ALL' ? 'All SDF Logs' : cls === 'SELECTED' ? `Selected (${activeList.join(', ')})` : cls === 'TEST' ? 'Test Calls' : cls}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator>
                <View style={{ minWidth: 1015 }}>
                  <View style={{ flexDirection: 'row', backgroundColor: '#dcfce7', paddingVertical: 6, paddingHorizontal: 8, borderRadius: 6 }}>
                    <Text style={{ width: 46, fontWeight: '800', fontSize: 12.5, color: '#14532d' }}>SL No</Text>
                    <Text style={{ width: 90, fontWeight: '800', fontSize: 12.5, color: '#14532d' }}>Reg No</Text>
                    <Text style={{ width: 150, fontWeight: '800', fontSize: 12.5, color: '#14532d' }}>Student</Text>
                    <Text style={{ width: 130, fontWeight: '800', fontSize: 12.5, color: '#14532d' }}>SDF Due</Text>
                    <Text style={{ width: 120, fontWeight: '800', fontSize: 12.5, color: '#14532d' }}>Target / Mobile</Text>
                    <Text style={{ width: 95, fontWeight: '800', fontSize: 12.5, color: '#14532d' }}>Status</Text>
                    <Text style={{ width: 65, fontWeight: '800', fontSize: 12.5, color: '#14532d' }}>Duration</Text>
                    <Text style={{ width: 145, fontWeight: '800', fontSize: 12.5, color: '#14532d' }}>Call Time</Text>
                    <Text style={{ width: 170, fontWeight: '800', fontSize: 12.5, color: '#14532d' }}>Recording / Notes</Text>
                  </View>
                  {(() => {
                    const activeList: string[] = Array.isArray(reminderData?.settings?.sdf_active_classes)
                      ? reminderData.settings.sdf_active_classes
                      : [];
                    const filteredSdf = (reminderData?.sdfLogs || []).filter((item: any) => {
                      if (sdfClassFilter === 'ALL') return true;
                      if (sdfClassFilter === 'SELECTED') {
                        if (activeList.length === 0) return true;
                        return !item.is_test && activeList.includes(String(item.class_name || '').trim());
                      }
                      if (sdfClassFilter === 'TEST') return Boolean(item.is_test);
                      return !item.is_test && String(item.class_name || '').trim() === sdfClassFilter;
                    });
                    if (filteredSdf.length === 0) {
                      return <Text style={{ padding: 10, fontSize: 13, color: '#166534' }}>No SDF reminder calls logged for this filter yet.</Text>;
                    }
                    return filteredSdf.map((item: any, idx: number) => {
                      const recUrl = item.recording_url
                        ? (String(item.recording_url).startsWith('http') ? item.recording_url : `${getApiBase()}${item.recording_url}`)
                        : null;
                      return (
                        <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: '#bbf7d0' }}>
                          <Text style={{ width: 46, fontSize: 12.5, fontWeight: '700', color: '#14532d' }}>{idx + 1}</Text>
                          <Text style={{ width: 90, fontSize: 12.5, fontWeight: '700', color: '#0f172a' }}>{item.reg_no}{item.is_test ? ' (T)' : ''}</Text>
                          <Text style={{ width: 150, fontSize: 12.5, color: '#1e293b' }} numberOfLines={1}>{item.student_name}</Text>
                          <Text style={{ width: 130, fontSize: 12.5, fontWeight: '700', color: '#15803d' }} numberOfLines={1}>
                            {String(item.due_months || '').replace(/^SDF Due\s*\(([^)]+)\)$/i, '$1')}
                          </Text>
                          <Text style={{ width: 120, fontSize: 12.5, color: '#334155' }} numberOfLines={1}>
                            {item.last_target ? `${item.last_target}: ` : ''}{item.last_dialed_mobile || item.father_mobile || item.mother_mobile || '-'}
                          </Text>
                          <Text style={{ width: 95, fontSize: 12.5, fontWeight: '700', color: item.status === 'answered' ? '#15803d' : item.status === 'calling' ? '#dc2626' : '#15803d' }}>
                            {item.status} ({item.attempt_count || 0})
                          </Text>
                          <Text style={{ width: 65, fontSize: 12.5, color: '#334155' }}>{item.duration_seconds || 0}s</Text>
                          <Text style={{ width: 145, fontSize: 13, color: '#14532d' }} numberOfLines={1}>
                            {formatCallDateTime(item.last_called_at || item.answered_at)}
                          </Text>
                          <View style={{ width: 170, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            {recUrl ? (
                              <TouchableOpacity
                                onPress={() => void Linking.openURL(recUrl)}
                                style={{ backgroundColor: '#0f766e', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4 }}
                              >
                                <Text style={{ color: '#ffffff', fontSize: 13, fontWeight: '700' }}>▶ Recording</Text>
                              </TouchableOpacity>
                            ) : (
                              <Text style={{ fontSize: 13, color: '#64748b', flexShrink: 1 }} numberOfLines={1}>{item.notes || '-'}</Text>
                            )}
                            {!item.is_test && item.status !== 'pending' && item.status !== 'calling' && (
                              <TouchableOpacity
                                onPress={() => void handleRetryReminderCall(item.id)}
                                style={{ backgroundColor: '#d97706', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 4 }}
                              >
                                <Text style={{ color: '#ffffff', fontSize: 13, fontWeight: '700' }}>↻ Retry</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        </View>
                      );
                    });
                  })()}
                </View>
              </ScrollView>
            </View>
          )}
        </View>

        <WhatsAppBulkPanel dueRows={filteredRows} sdfLogs={reminderData?.sdfLogs || []} />

        {/* Table Content Card */}
        <View style={styles.tableCard}>
          <View style={styles.tableHeaderInfo}>
            <View style={styles.tableHeaderInfoRow}>
              <View>
                <Text style={styles.tableTitle}>
                  📋 Student Fees Due List ({filteredRows.length} Records)
                </Text>
                <Text style={styles.tableSubtitle}>
                  Branch: <Text style={{ fontWeight: '700', color: '#0f172a' }}>Memari</Text> • XI-XII filtered to local active students only
                </Text>
              </View>
              {sortColumn && (
                <View style={styles.activeSortChip}>
                  <Text style={styles.activeSortChipText}>
                    Sorted by: {DUE_TABLE_COLUMNS.find((c) => c.key === sortColumn)?.label} ({sortDirection === 'asc' ? 'Ascending ▲' : 'Descending ▼'})
                  </Text>
                  <TouchableOpacity onPress={() => setSortColumn(null)} style={styles.activeSortClearBtn}>
                    <Text style={styles.activeSortClearBtnText}>✕ Reset</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>

          {loading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#0284c7" />
              <Text style={styles.loadingText}>Fetching live due list from Al-Ameen Accounts portal...</Text>
            </View>
          ) : filteredRows.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyIcon}>🎉</Text>
              <Text style={styles.emptyTitle}>No Dues Found</Text>
              <Text style={styles.emptySubtitle}>
                No pending fee records match the selected class, session, and date criteria.
              </Text>
            </View>
          ) : (
            <ScrollView horizontal style={styles.horizontalScroll}>
              <View style={styles.table}>
                {/* Table Header Row with Filter & Sort */}
                <View style={styles.tableHeadRow}>
                  {DUE_TABLE_COLUMNS.map((col, cIdx) => {
                    const isSorted = sortColumn === col.key;
                    const isLast = cIdx === DUE_TABLE_COLUMNS.length - 1;
                    if (!col.sortable) {
                      return (
                        <View
                          key={col.key}
                          style={[
                            styles.thCell,
                            { width: col.width },
                            isLast && { borderRightWidth: 0 },
                          ]}
                        >
                          <Text style={styles.thText}>{col.label}</Text>
                        </View>
                      );
                    }

                    return (
                      <TouchableOpacity
                        key={col.key}
                        activeOpacity={0.7}
                        style={[
                          styles.thCell,
                          styles.thCellSortable,
                          { width: col.width },
                          isSorted && styles.thCellSorted,
                          isLast && { borderRightWidth: 0 },
                        ]}
                        onPress={() => openColumnMenu(col)}
                      >
                        <View
                          style={[
                            styles.thInnerRow,
                            col.align === 'flex-start' ? { justifyContent: 'flex-start' } : { justifyContent: 'center' },
                          ]}
                        >
                          <Text
                            style={[
                              styles.thText,
                              isSorted && styles.thTextSorted,
                            ]}
                            numberOfLines={1}
                          >
                            {col.label}
                          </Text>
                          <View style={[styles.thBadgeWrap, isSorted && styles.thBadgeWrapSorted]}>
                            {isSorted ? (
                              <Text style={styles.sortIndicatorText}>
                                {sortDirection === 'asc' ? '▲' : '▼'}
                              </Text>
                            ) : (
                              <Text style={styles.sortDefaultIndicator}>▾</Text>
                            )}
                          </View>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* Table Body Rows */}
                {filteredRows.map((row: any, index: number) => {
                  const isEven = index % 2 === 0;
                  return (
                    <View
                      key={`${row.registration_no}_${row.session_year}_${index}`}
                      style={[styles.tableRow, isEven ? styles.tableRowEven : styles.tableRowOdd]}
                    >
                      {/* Sl No */}
                      <View style={[styles.tdCell, { width: 60 }]}>
                        <Text style={styles.tdTextMuted}>{index + 1}</Text>
                      </View>

                      {/* Reg No */}
                      <View style={[styles.tdCell, { width: 90 }]}>
                        <Text style={styles.tdTextBold}>{row.registration_no}</Text>
                      </View>

                      {/* Class */}
                      <View style={[styles.tdCell, { width: 85 }]}>
                        <Text style={styles.tdTextBold}>{row.class_name || '-'}</Text>
                      </View>

                      {/* Name */}
                      <View style={[styles.tdCell, { width: 220, alignItems: 'flex-start' }]}>
                        <Text style={styles.tdStudentName}>{row.student_name}</Text>
                        {row.father_name ? (
                          <Text style={styles.tdFatherName}>F: {row.father_name}</Text>
                        ) : null}
                      </View>

                      {/* Admission Due */}
                      <View style={[styles.tdCell, { width: 120 }]}>
                        <Text style={[styles.tdText, Number(row.admission_due) > 0 && styles.tdDueAdm]}>
                          {formatCurrency(row.admission_due)}
                        </Text>
                      </View>

                      {/* Monthly Due */}
                      <View style={[styles.tdCell, { width: 120 }]}>
                        <Text style={[styles.tdText, Number(row.monthly_due) > 0 && styles.tdDueMonthly]}>
                          {formatCurrency(row.monthly_due)}
                        </Text>
                      </View>

                      {/* Due Month */}
                      <View style={[styles.tdCell, { width: 110 }]}>
                        <View style={styles.monthBadge}>
                          <Text style={styles.monthBadgeText}>
                            {row.due_month || 'Current'}
                          </Text>
                        </View>
                      </View>

                      {/* Total Due */}
                      <View style={[styles.tdCell, { width: 120 }]}>
                        <Text style={styles.tdTotalDue}>
                          {formatCurrency(row.total_due)}
                        </Text>
                      </View>

                      {/* Whatsapp Message Button */}
                      <View style={[styles.tdCell, { width: 95 }]}>
                        <TouchableOpacity
                          style={styles.actionLogoBtn}
                          onPress={() => handleSendWhatsApp(row)}
                          accessibilityLabel="Send WhatsApp Due Notice"
                        >
                          <View style={styles.waLogoCircle}>
                            <Text style={styles.waLogoEmoji}>💬</Text>
                          </View>
                        </TouchableOpacity>
                      </View>

                      {/* Phone call Button */}
                      <View style={[styles.tdCell, { width: 95 }]}>
                        <TouchableOpacity
                          style={styles.actionLogoBtn}
                          onPress={() => handlePhoneCall(row)}
                          accessibilityLabel="Call Guardian / Student"
                        >
                          <View style={styles.phoneLogoCircle}>
                            <Text style={styles.phoneLogoEmoji}>📞</Text>
                          </View>
                        </TouchableOpacity>
                      </View>

                      {/* Whatsapp call Button */}
                      <View style={[styles.tdCell, { width: 105 }]}>
                        <TouchableOpacity
                          style={styles.actionLogoBtn}
                          onPress={() => handleWhatsAppCall(row)}
                          accessibilityLabel="WhatsApp Voice Call"
                        >
                          <View style={styles.waCallLogoCircle}>
                            <Text style={styles.waCallLogoEmoji}>📱</Text>
                          </View>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}

                {/* Table Footer Total Row */}
                <View style={styles.tableFootRow}>
                  <View style={[styles.tdCell, { width: 60 }]}>
                    <Text style={styles.thText}></Text>
                  </View>
                  <View style={[styles.tdCell, { width: 90 }]}>
                    <Text style={styles.thText}></Text>
                  </View>
                  <View style={[styles.tdCell, { width: 220, alignItems: 'flex-start' }]}>
                    <Text style={[styles.thText, { fontWeight: '800', color: '#0f172a' }]}>
                      GRAND TOTAL ({totals.count} Students)
                    </Text>
                  </View>
                  <View style={[styles.tdCell, { width: 120 }]}>
                    <Text style={[styles.tdTotalDue, { color: '#b45309' }]}>
                      {formatCurrency(totals.admDue)}
                    </Text>
                  </View>
                  <View style={[styles.tdCell, { width: 120 }]}>
                    <Text style={[styles.tdTotalDue, { color: '#6d28d9' }]}>
                      {formatCurrency(totals.mDue)}
                    </Text>
                  </View>
                  <View style={[styles.tdCell, { width: 110 }]}>
                    <Text style={styles.thText}></Text>
                  </View>
                  <View style={[styles.tdCell, { width: 120 }]}>
                    <Text style={[styles.tdTotalDue, { color: '#b91c1c', fontSize: 15 }]}>
                      {formatCurrency(totals.totDue)}
                    </Text>
                  </View>
                  <View style={[styles.tdCell, { width: 95 }]} />
                  <View style={[styles.tdCell, { width: 95 }]} />
                  <View style={[styles.tdCell, { width: 105 }]} />
                </View>
              </View>
            </ScrollView>
          )}
        </View>
      </ScrollView>

      {/* Floating 1-Click Scroll Top and Bottom Buttons */}
      <ScrollNavigationButtons scrollRef={scrollRef} />

      {/* Column Sort / Filter Modal */}
      <Modal
        visible={Boolean(activeFilterMenuCol)}
        transparent
        animationType="fade"
        onRequestClose={() => setActiveFilterMenuCol(null)}
      >
        <View style={styles.filterModalOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setActiveFilterMenuCol(null)}
          />
          <View style={styles.filterModalCard}>
            {/* Modal Header */}
            <View style={styles.filterModalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ fontSize: 16 }}>📊</Text>
                <Text style={styles.filterModalTitle}>
                  Sort: {activeFilterMenuCol?.label}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.filterModalCloseBtn}
                onPress={() => setActiveFilterMenuCol(null)}
              >
                <Text style={styles.filterModalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.modalSection}>
              <Text style={styles.modalSectionTitle}>SORTING ORDER</Text>
              <View style={styles.sortButtonsRow}>
                <TouchableOpacity
                  style={[
                    styles.sortBtn,
                    sortColumn === activeFilterMenuCol?.key && sortDirection === 'asc' && styles.sortBtnActive,
                  ]}
                  onPress={() => {
                    handleSort(activeFilterMenuCol!.key, 'asc');
                    setActiveFilterMenuCol(null);
                  }}
                >
                  <Text
                    style={[
                      styles.sortBtnText,
                      sortColumn === activeFilterMenuCol?.key && sortDirection === 'asc' && styles.sortBtnTextActive,
                    ]}
                  >
                    ▲ Sort Ascending {getSortAscLabel(activeFilterMenuCol?.key)}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.sortBtn,
                    sortColumn === activeFilterMenuCol?.key && sortDirection === 'desc' && styles.sortBtnActive,
                  ]}
                  onPress={() => {
                    handleSort(activeFilterMenuCol!.key, 'desc');
                    setActiveFilterMenuCol(null);
                  }}
                >
                  <Text
                    style={[
                      styles.sortBtnText,
                      sortColumn === activeFilterMenuCol?.key && sortDirection === 'desc' && styles.sortBtnTextActive,
                    ]}
                  >
                    ▼ Sort Descending {getSortDescLabel(activeFilterMenuCol?.key)}
                  </Text>
                </TouchableOpacity>

                {sortColumn === activeFilterMenuCol?.key && (
                  <TouchableOpacity
                    style={styles.clearSortBtn}
                    onPress={() => {
                      setSortColumn(null);
                      setActiveFilterMenuCol(null);
                    }}
                  >
                    <Text style={styles.clearSortBtnText}>⟲ Reset / Clear Sort</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Al-Ameen Accounts Portal Credentials Modal */}
      <Modal visible={settingsOpen} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>⚙️ Accounts Portal Connection</Text>
              <TouchableOpacity onPress={() => setSettingsOpen(false)}>
                <Text style={styles.closeBtn}>✕</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.modalNote}>
              Configure your credentials for{' '}
              <Text style={{ fontWeight: '700' }}>alameenmission.net/alameen/accounts/</Text> to allow automated live fetching of dues.
            </Text>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Portal Email / Username</Text>
              <TextInput
                style={styles.textInput}
                value={portalUsername}
                onChangeText={setPortalUsername}
                placeholder="e.g. mosaraf"
                autoCapitalize="none"
              />
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Portal Password</Text>
              <TextInput
                style={styles.textInput}
                value={portalPassword}
                onChangeText={setPortalPassword}
                placeholder="Enter portal password"
                secureTextEntry
              />
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setSettingsOpen(false)}
                disabled={savingSettings}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.saveBtn}
                onPress={handleSaveCredentials}
                disabled={savingSettings}
              >
                {savingSettings ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text style={styles.saveBtnText}>Connect & Save</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  scrollContainer: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 90,
  },
  settingsHeaderBtn: {
    backgroundColor: '#e0f2fe',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#7dd3fc',
  },
  settingsHeaderBtnText: {
    color: '#0369a1',
    fontWeight: '700',
    fontSize: 12,
  },
  tabNav: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  tabBtn: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 8,
    backgroundColor: '#e2e8f0',
  },
  tabBtnActive: {
    backgroundColor: '#0284c7',
  },
  tabBtnText: {
    color: '#334155',
    fontWeight: '800',
    fontSize: 14,
  },
  tabBtnTextActive: {
    color: '#ffffff',
  },
  filterCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 2,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    marginBottom: 14,
  },
  filterItem: {
    flex: 1,
    minWidth: 200,
  },
  filterLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 6,
  },
  selectWrapper: {
    borderRadius: 8,
    overflow: 'hidden',
  },
  searchAndActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  searchInputContainer: {
    flex: 1,
    minWidth: 280,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    borderRadius: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    height: 42,
  },
  searchIcon: {
    fontSize: 15,
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#0f172a',
    height: 40,
    outlineStyle: 'none',
  } as any,
  clearSearchIcon: {
    fontSize: 14,
    color: '#94a3b8',
    padding: 4,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  searchBtn: {
    backgroundColor: '#0284c7',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  exportBtn: {
    backgroundColor: '#059669',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  exportBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  kpiContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 16,
  },
  kpiCard: {
    flex: 1,
    minWidth: 160,
    backgroundColor: '#ffffff',
    padding: 14,
    borderRadius: 10,
    borderLeftWidth: 4,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 1,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748b',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  kpiValue: {
    fontSize: 20,
    fontWeight: '900',
  },
  tableCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 2,
  },
  tableHeaderInfo: {
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    backgroundColor: '#ffffff',
  },
  tableTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
    marginBottom: 2,
  },
  tableSubtitle: {
    fontSize: 12,
    color: '#64748b',
  },
  loadingContainer: {
    padding: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 12,
    color: '#64748b',
    fontSize: 14,
    fontWeight: '600',
  },
  emptyContainer: {
    padding: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyIcon: {
    fontSize: 40,
    marginBottom: 10,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0f172a',
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
  },
  horizontalScroll: {
    width: '100%',
  },
  table: {
    minWidth: 1150,
  },
  // Table Header (Light blue background matching screenshot 4)
  tableHeadRow: {
    flexDirection: 'row',
    backgroundColor: '#bae6fd', // light sky blue matching #bbf2f6
    borderBottomWidth: 1.5,
    borderBottomColor: '#7dd3fc',
  },
  thCell: {
    paddingVertical: 12,
    paddingHorizontal: 8,
    justifyContent: 'center',
    alignItems: 'center',
    borderRightWidth: 1,
    borderRightColor: '#93c5fd',
  },
  thText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0f172a',
    textAlign: 'center',
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  tableRowEven: {
    backgroundColor: '#ffffff',
  },
  tableRowOdd: {
    backgroundColor: '#f8fafc',
  },
  tdCell: {
    paddingVertical: 10,
    paddingHorizontal: 8,
    justifyContent: 'center',
    alignItems: 'center',
    borderRightWidth: 1,
    borderRightColor: '#e2e8f0',
  },
  tdText: {
    fontSize: 13,
    color: '#1e293b',
    fontWeight: '600',
    textAlign: 'center',
  },
  tdTextMuted: {
    fontSize: 13,
    color: '#64748b',
    fontWeight: '600',
    textAlign: 'center',
  },
  tdTextBold: {
    fontSize: 13,
    color: '#0f172a',
    fontWeight: '800',
    textAlign: 'center',
  },
  tdSubtext: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '600',
    marginTop: 2,
  },
  tdStudentName: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0f172a',
    textTransform: 'uppercase',
  },
  tdFatherName: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  tdDueAdm: {
    color: '#b45309',
    fontWeight: '700',
  },
  tdDueMonthly: {
    color: '#6d28d9',
    fontWeight: '700',
  },
  tdTotalDue: {
    fontSize: 14,
    fontWeight: '900',
    color: '#0f172a',
    textAlign: 'center',
  },
  monthBadge: {
    backgroundColor: '#e0f2fe',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#bae6fd',
  },
  monthBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0369a1',
    textTransform: 'capitalize',
  },
  tableFootRow: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderTopWidth: 2,
    borderTopColor: '#cbd5e1',
  },
  // Logos / Action Buttons
  actionLogoBtn: {
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waLogoCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#22c55e',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#16a34a',
    shadowOpacity: 0.3,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 3,
    elevation: 2,
  },
  waLogoEmoji: {
    fontSize: 17,
  },
  phoneLogoCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#0284c7',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0369a1',
    shadowOpacity: 0.3,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 3,
    elevation: 2,
  },
  phoneLogoEmoji: {
    fontSize: 16,
  },
  waCallLogoCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#059669',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#047857',
    shadowOpacity: 0.3,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 3,
    elevation: 2,
  },
  waCallLogoEmoji: {
    fontSize: 16,
  },
  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  modalContent: {
    width: '100%',
    maxWidth: 450,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 20,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 12,
    elevation: 5,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0f172a',
  },
  closeBtn: {
    fontSize: 18,
    color: '#64748b',
    fontWeight: '800',
    padding: 4,
  },
  modalNote: {
    fontSize: 13,
    color: '#64748b',
    lineHeight: 18,
    marginBottom: 16,
  },
  inputGroup: {
    marginBottom: 14,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
  },
  textInput: {
    height: 42,
    backgroundColor: '#f8fafc',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingHorizontal: 12,
    fontSize: 14,
    color: '#0f172a',
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 8,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
  saveBtn: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#0284c7',
  },
  saveBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#ffffff',
  },
  tableHeaderInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 12,
  },
  activeSortChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#e0f2fe',
    borderWidth: 1,
    borderColor: '#7dd3fc',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  activeSortChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0369a1',
  },
  activeSortClearBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: '#bae6fd',
  },
  activeSortClearBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0369a1',
  },
  thCellSortable: {
    cursor: 'pointer' as any,
    userSelect: 'none' as any,
  },
  thCellSorted: {
    backgroundColor: '#7dd3fc',
    borderBottomWidth: 2,
    borderBottomColor: '#0284c7',
  },
  thInnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    width: '100%',
    paddingHorizontal: 2,
  },
  thTextSorted: {
    color: '#0369a1',
    fontWeight: '900',
  },
  thBadgeWrap: {
    marginLeft: 3,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thBadgeWrapSorted: {
    backgroundColor: '#0284c7',
  },
  sortIndicatorText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#ffffff',
  },
  sortDefaultIndicator: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  filterModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  filterModalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 18,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 8,
  },
  filterModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    marginBottom: 12,
  },
  filterModalTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0f172a',
  },
  filterModalCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterModalCloseText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#64748b',
  },
  modalSection: {
    marginBottom: 8,
  },
  modalSectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748b',
    letterSpacing: 0.6,
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  sortButtonsRow: {
    gap: 8,
  },
  sortBtn: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  sortBtnActive: {
    backgroundColor: '#f0fdf4',
    borderColor: '#16a34a',
  },
  sortBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
  },
  sortBtnTextActive: {
    color: '#15803d',
    fontWeight: '800',
  },
  clearSortBtn: {
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    alignItems: 'center',
    marginTop: 4,
  },
  clearSortBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#dc2626',
  },
});
