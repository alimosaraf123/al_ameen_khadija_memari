import React, { useEffect, useMemo, useState } from 'react';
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
import { router, useLocalSearchParams } from 'expo-router';
import { clearSession, getUser } from '../lib/auth';
import AcademyHeader from '../components/AcademyHeader';
import PrayerTimeModal from '../components/PrayerTimeModal';
import { api } from '../lib/api';
import { isHostelFeesBlockedUser } from '../lib/routeAccess';
import { initiateAudioCall } from '../lib/callManager';
import * as Location from 'expo-location';

const MISSION_LOCATION = {
  latitude: 23.186813165763375,
  longitude: 88.11163491185468,
  maxDistanceMeters: 200,
};
const LOCATION_ERROR_MSG = 'please contact- 7479020091 for submit attednance';

function calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function showAttendanceAlert(message: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.alert(message);
  } else {
    Alert.alert('Attendance Alert', message);
  }
}

async function getDeviceCoordinates(): Promise<{ latitude: number; longitude: number } | null> {
  try {
    let perm = await Location.getForegroundPermissionsAsync().catch(() => null);
    if (!perm || perm.status !== 'granted') {
      perm = await Location.requestForegroundPermissionsAsync().catch(() => null);
    }
    if (perm?.status === 'granted') {
      const loc = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      if (loc?.coords && Number.isFinite(loc.coords.latitude) && Number.isFinite(loc.coords.longitude)) {
        return {
          latitude: loc.coords.latitude,
          longitude: loc.coords.longitude,
        };
      }
    }
  } catch {}

  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    try {
      const coords = await new Promise<{ latitude: number; longitude: number }>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            resolve({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
            });
          },
          (err) => reject(err),
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
        );
      });
      return coords;
    } catch {}
  }

  return null;
}

const menuPermission: Record<string, string | string[]> = {
  // Student Management
  '/students': 'students',
  '/student-entry': ['student_entry', 'students'],
  '/student-registration-form': ['students'],
  '/daily-attendance': ['daily_attendance', 'attendance', 'students'],
  '/id-cards': ['id_cards', 'students'],
  '/documents': ['documents', 'students'],
  '/student-lifecycle': ['student_lifecycle', 'students'],
  '/student-transfer': ['student_transfer', 'students'],
  '/kanyashree': ['kanyashree', 'students'],
  '/behavior': ['behavior', 'students'],
  '/gate-pass': ['gate_passes', 'gate_pass_generate', 'gate_pass_bulk', 'gate_pass_execute', 'gate_pass_ready', 'gate_pass_records'],
  '/visits': ['visits', 'students'],
  '/guardians': ['guardians', 'students'],

  // Staff Management
  '/teacher': ['teachers', 'teachers_view'],
  '/teachers': ['teachers', 'teachers_view'],
  '/teachers?mode=view': ['teachers', 'teachers_view'],
  '/teachers?mode=add': ['teachers_add', 'teachers'],
  '/teachers?mode=icard': ['teachers_icard', 'teachers'],
  '/staff-registration-form': ['teachers', 'teachers_view'],
  '/teachers?action=gateman_sheet': ['gateman_sheet', 'teachers'],
  '/teacher-attendance': ['teacher_attendance', 'teachers'],
  '/staff-summary': ['staff_summary', 'teachers'],
  '/service-staff': 'service_staff',
  '/gateman': 'gateman_panel',

  // Hostel Management
  '/hostel-menu': 'rooms',
  '/rooms': 'rooms',
  '/room-assignments': 'room_assignments',
  '/calling-schedule': ['rooms', 'students'],
  '/attendance': 'attendance',
  '/dining-stock': 'dining_stock',

  // Academic Management
  '/academy-menu': 'marks',
  '/marks': 'marks',
  '/omr-evaluation': 'omr_evaluation',
  '/terminal-exams': 'terminal_exams',
  '/class-results': ['published_results', 'class_results'],
  '/terminal-admit': ['terminal_exams', 'published_results', 'class_results'],
  '/board-results': ['published_results', 'marks'],
  '/routines': 'routines',
  '/display-control': 'routines',
  '/pa-announcement': 'routines',
  '/notices': 'notices',
  '/library': 'library_panel',
  '/illness': 'illness',
  '/problems': 'problems',

  // Accounts & Fees
  '/fees': ['fees', 'receipt_payment'],
  '/fees?tab=fees_collection': 'fees',
  '/fees?tab=receipt_payment': ['receipt_payment', 'fees'],
  '/due-fees': ['due_fees', 'fees'],
  '/bank-statement-matcher': ['bank_matcher', 'fees'],
  '/hostel-fees': ['fees', 'due_fees', 'hostel_fees'],
  '/daily-cashbook': ['fees', 'receipt_payment', 'daily_cashbook'],
  '/deposit-fund': 'deposit_fund',

  // Governance & System
  '/asset-register': 'asset_register',
  '/audit-log': 'audit_log',
  '/office': 'office_panel',
};

function AdminLink({
  path,
  style,
  onPress,
  children,
}: {
  path: string;
  style: any;
  onPress: () => void;
  children: React.ReactNode;
}) {
  if (Platform.OS === 'web') {
    return (
      <a
        href={path}
        onClick={(event: any) => {
          if (event.metaKey || event.ctrlKey || event.button === 1) return;
          event.preventDefault();
          onPress();
        }}
        style={
          {
            ...StyleSheet.flatten(style),
            display: 'flex',
            boxSizing: 'border-box',
            textDecorationLine: 'none',
            textDecoration: 'none',
            cursor: 'pointer',
          } as any
        }
      >
        {children}
      </a>
    );
  }
  return (
    <TouchableOpacity style={style} onPress={onPress}>
      {children}
    </TouchableOpacity>
  );
}

export default function Dashboard() {
  const { menu } = useLocalSearchParams<{ menu?: string }>();
  const [unread, setUnread] = useState(0);
  const [teacherMenu, setTeacherMenu] = useState(false);
  const [hostelMenu, setHostelMenu] = useState(false);
  const [academyMenu, setAcademyMenu] = useState(false);
  const [studentMenu, setStudentMenu] = useState(false);
  const [accountsMenu, setAccountsMenu] = useState(false);
  const [allMenusDrawer, setAllMenusDrawer] = useState(false);
  const [prayerModal, setPrayerModal] = useState(false);
  const [menuSearchQuery, setMenuSearchQuery] = useState('');
  const [genericMenu, setGenericMenu] = useState<{ title: string; path: string } | null>(null);

  // Calling Modal States
  const [callingModal, setCallingModal] = useState(false);
  const [callingContacts, setCallingContacts] = useState<any[]>([]);
  const [callingSearch, setCallingSearch] = useState('');
  const [callingRoleFilter, setCallingRoleFilter] = useState('all');
  const [callingLoading, setCallingLoading] = useState(false);

  const openCallingModal = async (role = 'all', query = '') => {
    setCallingModal(true);
    setCallingRoleFilter(role);
    setCallingSearch(query);
    setCallingLoading(true);
    try {
      const q = new URLSearchParams();
      if (role && role !== 'all') q.set('role', role);
      if (query) q.set('q', query);
      const res = await api(`/api/calls/contacts?${q.toString()}`);
      if (res?.success && Array.isArray(res.contacts)) {
        setCallingContacts(res.contacts);
      }
    } catch (err) {
      console.warn('Failed to fetch call contacts:', err);
    } finally {
      setCallingLoading(false);
    }
  };

  const [restricted, setRestricted] = useState(false);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [userRole, setUserRole] = useState('');
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [availability, setAvailability] = useState('Present');
  const [submittingAvailability, setSubmittingAvailability] = useState(false);
  const [isStaffUser, setIsStaffUser] = useState(false);
  const [dashboardName, setDashboardName] = useState('');
  const [currentDateTime, setCurrentDateTime] = useState('');
  const [activeTab, setActiveTab] = useState<'cards' | 'overview'>('cards');

  const isKnownStaffAccount = useMemo(() => {
    const raw = `${currentUser?.login_id || ''} ${currentUser?.full_name || ''}`.toLowerCase();
    return (
      isStaffUser ||
      !!currentUser?.teacher_id ||
      raw.includes('noorsaba') ||
      raw.includes('nasmin') ||
      raw.includes('masema')
    );
  }, [isStaffUser, currentUser]);

  const handleSetAvailability = async (nextStatus: 'Present' | 'Absent') => {
    if (submittingAvailability) return;
    setSubmittingAvailability(true);
    try {
      const coords = await getDeviceCoordinates();
      if (!coords) {
        showAttendanceAlert(LOCATION_ERROR_MSG);
        return;
      }

      const dist = calculateDistanceMeters(
        coords.latitude,
        coords.longitude,
        MISSION_LOCATION.latitude,
        MISSION_LOCATION.longitude
      );

      if (!Number.isFinite(dist) || dist > MISSION_LOCATION.maxDistanceMeters) {
        showAttendanceAlert(LOCATION_ERROR_MSG);
        return;
      }

      const res = await api('/api/teachers/me/availability', {
        method: 'POST',
        body: JSON.stringify({
          date: new Date().toISOString().slice(0, 10),
          status: nextStatus,
          latitude: coords.latitude,
          longitude: coords.longitude,
        }),
      });

      setAvailability(res.status || nextStatus);
      showAttendanceAlert(
        nextStatus === 'Present'
          ? `Marked IN / PRESENT successfully (${Math.round(dist)}m from mission).`
          : `Marked OUT / ABSENT successfully (${Math.round(dist)}m from mission).`
      );
    } catch (e: any) {
      showAttendanceAlert(e?.message || LOCATION_ERROR_MSG);
    } finally {
      setSubmittingAvailability(false);
    }
  };

  // Check which menus the user is allowed to access
  const canAccess = (path: string) => {
    if (userRole === 'super_admin') return true;
    if (path === '/system-admin') return false;
    if (path === '/hostel-fees' && isHostelFeesBlockedUser(currentUser)) return false;
    if (!restricted) return true;
    let required = menuPermission[path];
    if (!required) {
      const base = path.split('?')[0];
      required = menuPermission[base];
    }
    if (!required) return true;
    if (Array.isArray(required)) {
      return required.some((req) => permissions.includes(req));
    }
    return permissions.includes(required);
  };

  const canAccessGroup = (paths: string[]) => paths.some((p) => canAccess(p));

  const dashboardCards: [string, string][] = [
    ['Students', '/students'],
    ['Staff', '/teachers'],
    ['Hostel', '/hostel-menu'],
    ['Academy', '/academy-menu'],
    ['Accounts', '/fees'],
    ['Guardians', '/guardians'],
    ['Student Gate Pass', '/gate-pass'],
    ['Visiting Day Record / Permission', '/visits'],
    ['Student Deposit Fund', '/deposit-fund'],
    ['Asset Register', '/asset-register'],
    ['Activity Audit Log', '/audit-log'],
    ['Projector Display Control', '/display-control'],
    ['PA Announcement (Ahuja)', '/pa-announcement'],
    ...(userRole === 'super_admin' ? [['System Administration', '/system-admin'] as [string, string]] : []),
  ];

  const navigateToPath = (path: string) => {
    if (!canAccess(path)) {
      const msg = 'Access Restricted: You do not have permission for this module.';
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.alert(msg);
      } else {
        Alert.alert('Permission Denied', msg);
      }
      return;
    }
    if (path.includes('?')) {
      const [pathname, queryString] = path.split('?');
      const searchParams: Record<string, string> = {};
      const sp = new URLSearchParams(queryString);
      sp.forEach((val, key) => {
        searchParams[key] = val;
      });
      router.push({ pathname: pathname as any, params: searchParams });
    } else {
      router.push(path as any);
    }
  };

  const openMenu = (title: string, path: string) => {
    if (title === 'Staff') { setTeacherMenu(true); return; }
    if (title === 'Students') { setStudentMenu(true); return; }
    if (title === 'Hostel') { setHostelMenu(true); return; }
    if (title === 'Academy') { setAcademyMenu(true); return; }
    if (title === 'Accounts') { setAccountsMenu(true); return; }
    navigateToPath(path);
  };

  // Institutional overview data
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [stats, setStats] = useState<any>({
    studentDemographics: [],
    staffDistribution: [],
    gatePassSummary: [],
    staffAttendance: [],
    missingStudentDocs: [],
    missingStaffDocs: [],
    actionHistoryAudit: [],
    securityAlerts: [],
  });
  const [refreshCountdown, setRefreshCountdown] = useState(15 * 60); // 15 minutes auto-refresh

  // Format countdown seconds into MMm SSs (e.g. 15m 00s)
  const formatCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    if (m === 0) return `${s} sec`;
    return `${m}m ${s < 10 ? '0' : ''}${s}s`;
  };

  // Format timestamp into Asia/Kolkata (IST) time
  const formatKolkataTimestamp = (rawVal: any, fallback?: string): string => {
    if (rawVal) {
      try {
        const d = new Date(rawVal);
        if (!isNaN(d.getTime())) {
          const formatter = new Intl.DateTimeFormat('en-IN', {
            timeZone: 'Asia/Kolkata',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
          });
          const parts = formatter.formatToParts(d);
          const getPart = (t: string) => parts.find((p) => p.type === t)?.value || '';
          const day = getPart('day');
          const month = getPart('month');
          const year = getPart('year');
          const hour = getPart('hour');
          const minute = getPart('minute');
          const dayPeriod = (getPart('dayPeriod') || '').toUpperCase();
          if (day && month && year && hour && minute) {
            return `${day}/${month}/${year} ${hour}:${minute} ${dayPeriod}`.trim();
          }
          return formatter.format(d);
        }
      } catch { }
    }
    return fallback || String(rawVal || '-');
  };



  const loadCounter = async () => {
    try {
      const d = await api('/api/notices/admin-counter');
      setUnread(d.unread || 0);
    } catch { }
  };

  const loadOverview = async (silent = false) => {
    try {
      if (!silent) {
        setOverviewLoading(true);
      }
      const data = await api('/api/system-admin/dashboard-overview');
      if (data && data.success) {
        setStats(data);
      }
    } catch {
      // Graceful fallback to default demo numbers if offline or loading
    } finally {
      if (!silent) {
        setOverviewLoading(false);
      }
    }
  };

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentDateTime(
        now.toLocaleString('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        })
      );
    };
    updateTime();
    const clock = setInterval(updateTime, 60000);

    void getUser<any>().then((u) => {
      if (u) {
        setCurrentUser(u);
        setDashboardName(String(u.full_name || u.name || u.login_id || '').trim());
      }
    });
    void api('/api/me')
      .then((d) => {
        setRestricted(!!d.restricted);
        setPermissions(d.permissions || []);
        setUserRole(d.user?.role || '');
        if (d.user) setCurrentUser(d.user);
        setDashboardName(String(d.user?.full_name || d.user?.name || d.user?.login_id || '').trim());
        if (d.user?.role === 'super_admin') {
          setActiveTab('overview');
        } else {
          setActiveTab('cards');
        }
      })
      .catch(() => { });

    void api('/api/teachers/me/availability?date=' + new Date().toISOString().slice(0, 10))
      .then((res) => {
        if (res?.success) {
          setIsStaffUser(true);
          if (res.status) setAvailability(res.status);
        }
      })
      .catch(() => { });

    void loadCounter();
    void loadOverview(false);

    // Auto-refresh every 15 minutes (900 seconds) silently in background
    const timer = setInterval(() => {
      setRefreshCountdown((prev) => {
        if (prev <= 1) {
          void loadCounter();
          void loadOverview(true);
          return 15 * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => {
      clearInterval(timer);
      clearInterval(clock);
    };
  }, []);

  useEffect(() => {
    if (menu === 'staff' || menu === 'teachers') {
      setTeacherMenu(true);
    } else if (menu === 'students') {
      setStudentMenu(true);
    } else if (menu === 'hostel') {
      setHostelMenu(true);
    } else if (menu === 'academy') {
      setAcademyMenu(true);
    } else if (menu === 'accounts') {
      setAccountsMenu(true);
    }
  }, [menu]);

  const closeTeacherMenu = () => {
    setTeacherMenu(false);
    if (menu === 'staff' || menu === 'teachers') router.setParams({ menu: '' });
  };
  const closeStudentMenu = () => {
    setStudentMenu(false);
    if (menu === 'students') router.setParams({ menu: '' });
  };
  const closeHostelMenu = () => {
    setHostelMenu(false);
    if (menu === 'hostel') router.setParams({ menu: '' });
  };
  const closeAcademyMenu = () => {
    setAcademyMenu(false);
    if (menu === 'academy') router.setParams({ menu: '' });
  };
  const closeAccountsMenu = () => {
    setAccountsMenu(false);
    if (menu === 'accounts') router.setParams({ menu: '' });
  };

  const openNotifications = async () => {
    try {
      await api('/api/notices/read-all', { method: 'POST' });
      setUnread(0);
    } finally {
      router.push('/notices');
    }
  };

  const logout = async () => {
    await clearSession();
    router.replace('/');
  };

  // Demographics aggregates
  const demoList = stats.studentDemographics || [];
  const demoTotal = useMemo(() => {
    return demoList.reduce(
      (acc: any, row: any) => ({
        male: acc.male + Number(row.male || 0),
        female: acc.female + Number(row.female || 0),
        total: acc.total + Number(row.total || 0),
        orphan: acc.orphan + Number(row.orphan || 0),
        d_able: acc.d_able + Number(row.d_able || 0),
        general: acc.general + Number(row.general || 0),
        obc: acc.obc + Number(row.obc || 0),
        gate_pass: acc.gate_pass + Number(row.gate_pass ?? row.pass_out ?? 0),
        pass_out: acc.pass_out + Number(row.gate_pass ?? row.pass_out ?? 0),
        drop_out: acc.drop_out + Number(row.drop_out || 0),
      }),
      { male: 0, female: 0, total: 0, orphan: 0, d_able: 0, general: 0, obc: 0, gate_pass: 0, pass_out: 0, drop_out: 0 }
    );
  }, [demoList]);

  // Staff Distribution & Attendance aggregates
  const staffList = stats.staffDistribution || [];
  const staffTotal = useMemo(() => {
    return staffList.reduce(
      (acc: any, row: any) => ({
        male: acc.male + Number(row.male || 0),
        female: acc.female + Number(row.female || 0),
        total: acc.total + Number(row.total || 0),
        present: acc.present + Number(row.present || 0),
        absent: acc.absent + Number(row.absent || 0),
        leave: acc.leave + Number(row.leave || 0),
      }),
      { male: 0, female: 0, total: 0, present: 0, absent: 0, leave: 0 }
    );
  }, [staffList]);

  // Action History Audit list
  const auditList = stats.actionHistoryAudit || [];

  // Helper for document badge colors matching institutional look
  const getDocBadgeStyle = (name: string) => {
    const n = String(name || '').toLowerCase();
    if (n.includes('photo')) return { bg: '#fee2e2', color: '#b91c1c', border: '#fca5a5' };
    if (n.includes('aadhaar') || n.includes('aadhar')) return { bg: '#fef3c7', color: '#b45309', border: '#fcd34d' };
    if (n.includes('voter')) return { bg: '#ede9fe', color: '#6d28d9', border: '#c4b5fd' };
    if (n.includes('pan')) return { bg: '#e0f2fe', color: '#0369a1', border: '#7dd3fc' };
    if (n.includes('passbook') || n.includes('bank')) return { bg: '#dcfce7', color: '#15803d', border: '#86efac' };
    return { bg: '#fef3c7', color: '#b45309', border: '#fcd34d' };
  };

  // Missing Documents Modal State & Handlers
  const [missingDocsModal, setMissingDocsModal] = useState<'student' | 'staff' | null>(null);
  const [missingDocsSearch, setMissingDocsSearch] = useState('');
  const [missingDocsFilter, setMissingDocsFilter] = useState('All');
  const [missingDocsLoading, setMissingDocsLoading] = useState(false);
  const [missingDocsCache, setMissingDocsCache] = useState<{ student?: any[]; staff?: any[] }>({});

  const openMissingDocsModal = async (type: 'student' | 'staff') => {
    setMissingDocsModal(type);
    setMissingDocsSearch('');
    setMissingDocsFilter('All');

    const currentList = type === 'student' ? stats.missingStudentDocs : stats.missingStaffDocs;
    if (!currentList || currentList.length === 0) {
      setMissingDocsLoading(true);
    }

    try {
      const res = await api(`/api/system-admin/missing-documents?type=${type}`);
      if (res && res.success) {
        if (type === 'student' && Array.isArray(res.students)) {
          setMissingDocsCache((prev) => ({ ...prev, student: res.students }));
          setStats((prev: any) => ({ ...prev, missingStudentDocs: res.students }));
        } else if (type === 'staff' && Array.isArray(res.staff)) {
          setMissingDocsCache((prev) => ({ ...prev, staff: res.staff }));
          setStats((prev: any) => ({ ...prev, missingStaffDocs: res.staff }));
        }
      }
    } catch (err) {
      console.warn('Failed to fetch full missing documents:', err);
    } finally {
      setMissingDocsLoading(false);
    }
  };

  const closeMissingDocsModal = () => {
    setMissingDocsModal(null);
    setMissingDocsSearch('');
    setMissingDocsFilter('All');
  };

  const currentMissingItems = useMemo(() => {
    if (!missingDocsModal) return [];
    const sourceList = missingDocsModal === 'student'
      ? (missingDocsCache.student || stats.missingStudentDocs || [])
      : (missingDocsCache.staff || stats.missingStaffDocs || []);

    const q = missingDocsSearch.trim().toLowerCase();
    const filter = missingDocsFilter;

    return sourceList.filter((item: any) => {
      if (filter !== 'All') {
        const match = (item.missing || []).some(
          (m: string) => String(m).toLowerCase() === filter.toLowerCase()
        );
        if (!match) return false;
      }

      if (q) {
        if (missingDocsModal === 'student') {
          const str = `${item.registration_no || ''} ${item.student_name || ''} ${item.class_name || ''} ${(item.missing || []).join(' ')}`.toLowerCase();
          if (!str.includes(q)) return false;
        } else {
          const str = `${item.staff_id || ''} ${item.name || ''} ${item.designation || ''} ${(item.missing || []).join(' ')}`.toLowerCase();
          if (!str.includes(q)) return false;
        }
      }

      return true;
    });
  }, [missingDocsModal, missingDocsCache, stats.missingStudentDocs, stats.missingStaffDocs, missingDocsSearch, missingDocsFilter]);

  const getMissingFilterCount = (filterName: string) => {
    if (!missingDocsModal) return 0;
    const sourceList = missingDocsModal === 'student'
      ? (missingDocsCache.student || stats.missingStudentDocs || [])
      : (missingDocsCache.staff || stats.missingStaffDocs || []);

    if (filterName === 'All') return sourceList.length;
    return sourceList.filter((it: any) =>
      (it.missing || []).some((m: string) => String(m).toLowerCase() === filterName.toLowerCase())
    ).length;
  };

  return (
    <SafeAreaView style={s.page}>
      <AcademyHeader compact />

      {/* ============================================================== */}
      {/* TOP NAVIGATION BAR - MENUS AT THE VERY TOP                     */}
      {/* ============================================================== */}
      <View style={s.topNavWrapper}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.topNavScroll}
        >
          {canAccessGroup(['/students', '/student-entry', '/student-registration-form', '/daily-attendance', '/id-cards', '/documents', '/student-lifecycle', '/student-transfer', '/kanyashree', '/behavior', '/gate-pass', '/visits', '/guardians']) && (
            <TouchableOpacity style={s.navBtn} onPress={() => setStudentMenu(true)}>
              <Text style={s.navBtnIcon}>🎓</Text>
              <Text style={s.navBtnText}>Students ▾</Text>
            </TouchableOpacity>
          )}

          {canAccessGroup(['/teachers', '/teachers?mode=view', '/teachers?mode=add', '/teachers?mode=icard', '/staff-registration-form', '/teacher-attendance', '/staff-summary', '/teachers?action=gateman_sheet', '/service-staff', '/gateman']) && (
            <TouchableOpacity style={s.navBtn} onPress={() => setTeacherMenu(true)}>
              <Text style={s.navBtnIcon}>👥</Text>
              <Text style={s.navBtnText}>Staff ▾</Text>
            </TouchableOpacity>
          )}

          {canAccessGroup(['/hostel-menu', '/rooms', '/room-assignments', '/attendance', '/dining-stock', '/asset-register']) && (
            <TouchableOpacity style={s.navBtn} onPress={() => setHostelMenu(true)}>
              <Text style={s.navBtnIcon}>🏢</Text>
              <Text style={s.navBtnText}>Hostel ▾</Text>
            </TouchableOpacity>
          )}

          {canAccessGroup(['/marks', '/omr-evaluation', '/terminal-exams', '/class-results', '/routines', '/notices', '/library', '/illness', '/problems']) && (
            <TouchableOpacity style={s.navBtn} onPress={() => setAcademyMenu(true)}>
              <Text style={s.navBtnIcon}>📚</Text>
              <Text style={s.navBtnText}>Academy ▾</Text>
            </TouchableOpacity>
          )}

          {canAccessGroup(['/fees', '/fees?tab=fees_collection', '/fees?tab=receipt_payment', '/due-fees', '/bank-statement-matcher', '/deposit-fund']) && (
            <TouchableOpacity style={s.navBtn} onPress={() => setAccountsMenu(true)}>
              <Text style={s.navBtnIcon}>💳</Text>
              <Text style={s.navBtnText}>Accounts ▾</Text>
            </TouchableOpacity>
          )}

          {false && canAccess('/guardians') && (
            <TouchableOpacity style={s.navBtn} onPress={() => router.push('/guardians' as any)}>
              <Text style={s.navBtnIcon}>👨‍👩‍👧</Text>
              <Text style={s.navBtnText}>Guardians</Text>
            </TouchableOpacity>
          )}

          {false && canAccess('/visits') && (
            <TouchableOpacity style={s.navBtn} onPress={() => router.push('/visits' as any)}>
              <Text style={s.navBtnIcon}>🤝</Text>
              <Text style={s.navBtnText}>Visiting Day</Text>
            </TouchableOpacity>
          )}

          {canAccess('/audit-log') && (
            <TouchableOpacity style={s.navBtn} onPress={() => router.push('/audit-log' as any)}>
              <Text style={s.navBtnIcon}>📜</Text>
              <Text style={s.navBtnText}>Audit Log</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[s.navBtn, { borderColor: '#047857', backgroundColor: '#ecfdf5' }]}
            onPress={() => setPrayerModal(true)}
          >
            <Text style={s.navBtnIcon}>🕌</Text>
            <Text style={[s.navBtnText, { color: '#047857', fontWeight: '800' }]}>নামাজ</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[s.navBtn, { borderColor: '#1d4ed8', backgroundColor: '#eff6ff' }]}
            onPress={() => navigateToPath('/deposit-fund')}
          >
            <Text style={s.navBtnIcon}>💰</Text>
            <Text style={[s.navBtnText, { color: '#1d4ed8', fontWeight: '800' }]}>SDF</Text>
          </TouchableOpacity>

          {userRole === 'super_admin' && (
            <TouchableOpacity style={[s.navBtn, s.navBtnAdmin]} onPress={() => router.push('/system-admin' as any)}>
              <Text style={s.navBtnIcon}>⚙️</Text>
              <Text style={[s.navBtnText, { color: '#b91c1c' }]}>System Admin</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity style={[s.navBtn, s.navBtnLogout]} onPress={logout}>
            <Text style={s.navBtnIcon}>🚪</Text>
            <Text style={[s.navBtnText, { color: '#b91c1c' }]}>Logout</Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      <ScrollView contentContainerStyle={s.content}>
        {/* ============================================================== */}
        {/* INSTITUTIONAL WELCOME BANNER (MATCHING IMAGE 2)               */}
        {/* ============================================================== */}
        <View style={s.welcomeBanner}>
          <View style={s.welcomeLeft}>
            <Text style={s.welcomeUser}>
              Welcome, {dashboardName || 'User'}
            </Text>
            <Text style={s.welcomeSubtitle}>
              Last Login / IST: {currentDateTime || 'Today'}
            </Text>
          </View>

          <View style={s.welcomeRight}>
            <TouchableOpacity
              onPress={() => setAllMenusDrawer(true)}
              style={[s.searchPill, { backgroundColor: '#1e3a5f' }]}
            >
              <Text style={s.searchPillText}>☰ All Menus</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => router.push('/students?status=all' as any)}
              style={s.searchPill}
            >
              <Text style={s.searchPillText}>🔍 Student Search</Text>
            </TouchableOpacity>

            <TouchableOpacity onPress={openNotifications} style={s.notificationPill}>
              <Text style={s.notificationPillText}>🔔 Notifications</Text>
              {unread > 0 && (
                <View style={s.badge}>
                  <Text style={s.badgeText}>{unread > 99 ? '99+' : unread}</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {Array.isArray(stats.securityAlerts) && stats.securityAlerts.length > 0 && (
          <View
            style={{
              backgroundColor: '#fef2f2',
              borderColor: '#ef4444',
              borderWidth: 1.5,
              borderRadius: 12,
              padding: 14,
              marginBottom: 14,
            }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <Text style={{ fontSize: 15, fontWeight: '900', color: '#991b1b' }}>
                🚨 Security Alert: Untrusted Payment Link Blocked ({stats.securityAlerts.length})
              </Text>
              <TouchableOpacity
                onPress={() => router.push('/audit-log' as any)}
                style={{ backgroundColor: '#dc2626', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 }}
              >
                <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>View Audit Log →</Text>
              </TouchableOpacity>
            </View>
            {stats.securityAlerts.slice(0, 3).map((al: any) => (
              <Text key={al.id} style={{ fontSize: 12.5, color: '#7f1d1d', marginTop: 3 }}>
                • Reg: {al.registration_no || 'N/A'} | Blocked URL: {al.blocked_url || 'Unknown'} ({formatKolkataTimestamp(al.created_at)})
              </Text>
            ))}
          </View>
        )}

        {/* ============================================================== */}
        {/* MISSION STATUS (FOR NOORSABA, NASMIN, MASEMA & STAFF MEMBERS)  */}
        {/* ============================================================== */}
        {isKnownStaffAccount && (
          <View style={s.missionStatusCard}>
            <View style={s.missionStatusRow}>
              <View style={s.missionStatusInfo}>
                <Text style={s.missionStatusLabel}>Mission Status</Text>
                <Text style={s.missionStatusSub}>
                  {availability === 'Present' ? '🟢 IN / PRESENT' : '🔴 OUT / ABSENT'}
                </Text>
              </View>
              <View style={s.missionStatusButtons}>
                <TouchableOpacity
                  disabled={submittingAvailability}
                  style={[
                    s.missionStatusBtn,
                    availability === 'Present' ? s.missionStatusIn : s.missionStatusInactive,
                    submittingAvailability && { opacity: 0.6 },
                  ]}
                  onPress={() => handleSetAvailability('Present')}
                >
                  <Text
                    style={[
                      s.missionStatusBtnText,
                      availability === 'Present' ? s.missionStatusTextActive : s.missionStatusTextInactive,
                    ]}
                  >
                    {submittingAvailability ? 'CHECKING...' : 'IN / PRESENT'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={submittingAvailability}
                  style={[
                    s.missionStatusBtn,
                    availability === 'Absent' ? s.missionStatusOut : s.missionStatusInactive,
                    submittingAvailability && { opacity: 0.6 },
                  ]}
                  onPress={() => handleSetAvailability('Absent')}
                >
                  <Text
                    style={[
                      s.missionStatusBtnText,
                      availability === 'Absent' ? s.missionStatusTextActive : s.missionStatusTextInactive,
                    ]}
                  >
                    {submittingAvailability ? 'CHECKING...' : 'OUT / ABSENT'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={s.missionRoutineLink}
                  onPress={() => router.push('/teacher' as any)}
                >
                  <Text style={s.missionRoutineLinkText}>🎓 Routine / Dashboard →</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}

        {overviewLoading ? (
          <View style={s.loadingBox}>
            <ActivityIndicator size="large" color="#166534" />
            <Text style={s.loadingText}>Loading live institution records...</Text>
          </View>
        ) : (
          <>
            {/* ============================================================== */}
            {/* TWO-COLUMN INSTITUTIONAL DASHBOARD GRID (MATCHING IMAGE 2)     */}
            {/* ============================================================== */}
            <View style={s.dashboardGrid}>
              {/* ------------------------------------------------------------ */}
              {/* LEFT COLUMN: Student Demographics & Gate Pass                */}
              {/* ------------------------------------------------------------ */}
              <View style={s.gridColumn}>
                {/* Card 1: Student Demographics */}
                <View style={s.panelCard}>
                  <View style={s.panelHeader}>
                    <View style={s.panelHeaderLeft}>
                      <Text style={s.panelHeaderIcon}>👥</Text>
                      <Text style={s.panelTitle}>Student Demographics</Text>
                      <View style={s.sessionBadge}>
                        <Text style={s.sessionBadgeText}>Session 2026</Text>
                      </View>
                    </View>
                    <Text style={s.panelHeaderRight}>
                      Total Active: <Text style={s.boldNumber}>{demoTotal.total}</Text>
                    </Text>
                  </View>

                  <ScrollView horizontal showsHorizontalScrollIndicator={true}>
                    <View style={s.tableContainer}>
                      <View style={[s.tRow, s.tHeadRow]}>
                        <Text style={[s.tHeadCell, { width: 50 }]}>CLASS</Text>
                        <Text style={[s.tHeadCell, { width: 55 }]}>MALE</Text>
                        <Text style={[s.tHeadCell, { width: 65 }]}>FEMALE</Text>
                        <Text style={[s.tHeadCell, s.tHighlightHead, { width: 65 }]}>TOTAL</Text>
                        <Text style={[s.tHeadCell, { width: 65 }]}>ORPHAN</Text>
                        <Text style={[s.tHeadCell, { width: 65 }]}>D.ABLE</Text>
                        <TouchableOpacity
                          style={{ width: 75, justifyContent: 'center', alignItems: 'center' }}
                          onPress={() => router.push({ pathname: '/gate-pass', params: { tab: 'execute' } } as any)}
                        >
                          <Text style={[s.tHeadCell, { width: 75 }]}>GATE PASS</Text>
                        </TouchableOpacity>
                        <Text style={[s.tHeadCell, { width: 75 }]}>DROP OUT</Text>
                      </View>

                      {demoList.length === 0 ? (
                        <View style={s.emptyRow}>
                          <Text style={s.emptyText}>No student demographic records</Text>
                        </View>
                      ) : (
                        demoList.map((row: any, i: number) => (
                          <View key={row.class_name + i} style={[s.tRow, i % 2 === 1 && s.tRowZebra]}>
                            <Text style={[s.tCell, s.tClassCell, { width: 50 }]}>{row.class_name}</Text>
                            <Text style={[s.tCell, { width: 55 }]}>{row.male}</Text>
                            <Text style={[s.tCell, { width: 65 }]}>{row.female}</Text>
                            <Text style={[s.tCell, s.tHighlightCell, { width: 65 }]}>{row.total}</Text>
                            <Text style={[s.tCell, { width: 65 }]}>{row.orphan}</Text>
                            <Text style={[s.tCell, { width: 65 }]}>{row.d_able}</Text>
                            <TouchableOpacity
                              style={{ width: 75, justifyContent: 'center', alignItems: 'center' }}
                              onPress={() => router.push({ pathname: '/gate-pass', params: { tab: 'execute', ...(row.class_name ? { class_name: row.class_name } : {}) } } as any)}
                              disabled={!Number(row.gate_pass ?? row.pass_out ?? 0)}
                            >
                              <Text
                                style={[
                                  s.tCell,
                                  {
                                    width: 75,
                                    color: Number(row.gate_pass ?? row.pass_out ?? 0) > 0 ? '#b45309' : '#334155',
                                    fontWeight: Number(row.gate_pass ?? row.pass_out ?? 0) > 0 ? '800' : '500',
                                  },
                                ]}
                              >
                                {row.gate_pass ?? row.pass_out ?? 0}
                              </Text>
                            </TouchableOpacity>
                            <Text style={[s.tCell, { width: 75 }]}>{row.drop_out}</Text>
                          </View>
                        ))
                      )}

                      {/* Total Row */}
                      <View style={[s.tRow, s.tTotalRow]}>
                        <Text style={[s.tCell, s.tTotalLabel, { width: 50 }]}>Total</Text>
                        <Text style={[s.tCell, s.tTotalVal, { width: 55 }]}>{demoTotal.male}</Text>
                        <Text style={[s.tCell, s.tTotalVal, { width: 65 }]}>{demoTotal.female}</Text>
                        <Text style={[s.tCell, s.tTotalValHighlight, { width: 65 }]}>{demoTotal.total}</Text>
                        <Text style={[s.tCell, s.tTotalVal, { width: 65 }]}>{demoTotal.orphan}</Text>
                        <Text style={[s.tCell, s.tTotalVal, { width: 65 }]}>{demoTotal.d_able}</Text>
                        <TouchableOpacity
                          style={{ width: 75, justifyContent: 'center', alignItems: 'center' }}
                          onPress={() => router.push({ pathname: '/gate-pass', params: { tab: 'execute' } } as any)}
                          disabled={!Number(demoTotal.gate_pass ?? demoTotal.pass_out ?? 0)}
                        >
                          <Text
                            style={[
                              s.tCell,
                              s.tTotalVal,
                              {
                                width: 75,
                                color: Number(demoTotal.gate_pass ?? demoTotal.pass_out ?? 0) > 0 ? '#b45309' : undefined,
                                fontWeight: '800',
                              },
                            ]}
                          >
                            {demoTotal.gate_pass ?? demoTotal.pass_out ?? 0}
                          </Text>
                        </TouchableOpacity>
                        <Text style={[s.tCell, s.tTotalVal, { width: 75 }]}>{demoTotal.drop_out}</Text>
                      </View>
                    </View>
                  </ScrollView>
                </View>

                {/* Card 2: Student Documents Required */}
                <View style={s.panelCard}>
                  <View style={s.panelHeader}>
                    <View style={s.panelHeaderLeft}>
                      <Text style={s.panelHeaderIcon}>📁</Text>
                      <Text style={s.panelTitle}>Student Documents Required</Text>
                      {(stats.missingStudentDocs || []).length > 0 && (
                        <View style={[s.sessionBadge, { backgroundColor: '#fee2e2' }]}>
                          <Text style={[s.sessionBadgeText, { color: '#991b1b', fontWeight: '800' }]}>
                            {(stats.missingStudentDocs || []).length} Due
                          </Text>
                        </View>
                      )}
                    </View>
                    <TouchableOpacity onPress={() => openMissingDocsModal('student')}>
                      <Text style={s.viewAllLink}>
                        View All ({(stats.missingStudentDocs || []).length}) ›
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <View style={s.docList}>
                    {(stats.missingStudentDocs || []).length === 0 ? (
                      <Text style={s.allClearText}>✓ All student documents are complete</Text>
                    ) : (
                      (stats.missingStudentDocs || []).slice(0, 5).map((st: any) => (
                        <View key={st.id} style={s.docItemRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={s.docItemName}>
                              #{st.registration_no} - {st.student_name} ({st.class_name})
                            </Text>
                            <View style={s.missingPillContainer}>
                              {(st.missing || []).map((m: string) => {
                                const bStyle = getDocBadgeStyle(m);
                                return (
                                  <View key={m} style={[s.missingPill, { backgroundColor: bStyle.bg, borderColor: bStyle.border, borderWidth: 1 }]}>
                                    <Text style={[s.missingPillText, { color: bStyle.color, fontWeight: '700' }]}>{m}</Text>
                                  </View>
                                );
                              })}
                            </View>
                          </View>
                          <TouchableOpacity
                            style={s.docActionBtn}
                            onPress={() => router.push(`/documents?search=${st.registration_no}` as any)}
                          >
                            <Text style={s.docActionBtnText}>Upload</Text>
                          </TouchableOpacity>
                        </View>
                      ))
                    )}
                  </View>
                </View>
              </View>

              {/* ------------------------------------------------------------ */}
              {/* RIGHT COLUMN: Staff Distribution & Staff Attendance          */}
              {/* ------------------------------------------------------------ */}
              <View style={s.gridColumn}>
                {/* Card: Staff Distribution & Attendance */}
                <View style={s.panelCard}>
                  <View style={s.panelHeader}>
                    <View style={s.panelHeaderLeft}>
                      <Text style={s.panelHeaderIcon}>👥</Text>
                      <Text style={s.panelTitle}>Staff Distribution & Attendance</Text>
                      {stats.attendanceDate && (
                        <View style={[s.sessionBadge, { backgroundColor: '#e0e7ff' }]}>
                          <Text style={[s.sessionBadgeText, { color: '#3730a3' }]}>
                            {stats.attendanceDate}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text style={s.panelHeaderRight}>
                      Total: <Text style={s.boldNumber}>{staffTotal.total}</Text>
                    </Text>
                  </View>

                  <ScrollView horizontal showsHorizontalScrollIndicator={true}>
                    <View style={s.tableContainer}>
                      <View style={[s.tRow, s.tHeadRow]}>
                        <Text style={[s.tHeadCell, s.tLeftCell, { width: 140 }]}>STAFF ROLE</Text>
                        <Text style={[s.tHeadCell, { width: 50 }]}>MALE</Text>
                        <Text style={[s.tHeadCell, { width: 60 }]}>FEMALE</Text>
                        <Text style={[s.tHeadCell, s.tHighlightHead, { width: 60 }]}>TOTAL</Text>
                        <Text style={[s.tHeadCell, { width: 65 }]}>PRESENT</Text>
                        <Text style={[s.tHeadCell, { width: 65 }]}>ABSENT</Text>
                        <Text style={[s.tHeadCell, { width: 55 }]}>LEAVE</Text>
                      </View>

                      {staffList.length === 0 ? (
                        <View style={s.emptyRow}>
                          <Text style={s.emptyText}>No staff records</Text>
                        </View>
                      ) : (
                        staffList.map((row: any, i: number) => (
                          <View key={row.role + i} style={[s.tRow, i % 2 === 1 && s.tRowZebra]}>
                            <Text style={[s.tCell, s.tLeftCell, s.tRoleCell, { width: 140 }]}>{row.role}</Text>
                            <Text style={[s.tCell, { width: 50 }]}>{row.male}</Text>
                            <Text style={[s.tCell, { width: 60 }]}>{row.female}</Text>
                            <Text style={[s.tCell, s.tHighlightCell, { width: 60 }]}>{row.total}</Text>
                            <Text style={[s.tCell, { width: 65, color: '#15803d', fontWeight: '700' }]}>{row.present}</Text>
                            <Text style={[s.tCell, { width: 65, color: row.absent > 0 ? '#b91c1c' : '#64748b' }]}>{row.absent}</Text>
                            <Text style={[s.tCell, { width: 55 }]}>{row.leave}</Text>
                          </View>
                        ))
                      )}

                      {/* Total Row */}
                      <View style={[s.tRow, s.tTotalRow]}>
                        <Text style={[s.tCell, s.tLeftCell, s.tTotalLabel, { width: 140 }]}>Total</Text>
                        <Text style={[s.tCell, s.tTotalVal, { width: 50 }]}>{staffTotal.male}</Text>
                        <Text style={[s.tCell, s.tTotalVal, { width: 60 }]}>{staffTotal.female}</Text>
                        <Text style={[s.tCell, s.tTotalValHighlight, { width: 60 }]}>{staffTotal.total}</Text>
                        <Text style={[s.tCell, s.tTotalVal, { width: 65, color: '#15803d' }]}>{staffTotal.present}</Text>
                        <Text style={[s.tCell, s.tTotalVal, { width: 65, color: staffTotal.absent > 0 ? '#b91c1c' : '#1e293b' }]}>
                          {staffTotal.absent}
                        </Text>
                        <Text style={[s.tCell, s.tTotalVal, { width: 55 }]}>{staffTotal.leave}</Text>
                      </View>
                    </View>
                  </ScrollView>
                </View>

                {/* Card 6: Staff Documents Required */}
                <View style={s.panelCard}>
                  <View style={s.panelHeader}>
                    <View style={s.panelHeaderLeft}>
                      <Text style={s.panelHeaderIcon}>📁</Text>
                      <Text style={s.panelTitle}>Staff Documents Required</Text>
                      {(stats.missingStaffDocs || []).length > 0 && (
                        <View style={[s.sessionBadge, { backgroundColor: '#fee2e2' }]}>
                          <Text style={[s.sessionBadgeText, { color: '#991b1b', fontWeight: '800' }]}>
                            {(stats.missingStaffDocs || []).length} Due
                          </Text>
                        </View>
                      )}
                    </View>
                    <TouchableOpacity onPress={() => openMissingDocsModal('staff')}>
                      <Text style={s.viewAllLink}>
                        View All ({(stats.missingStaffDocs || []).length}) ›
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <View style={s.docList}>
                    {(stats.missingStaffDocs || []).length === 0 ? (
                      <Text style={s.allClearText}>✓ All staff profiles and documents are complete</Text>
                    ) : (
                      (stats.missingStaffDocs || []).slice(0, 5).map((st: any) => (
                        <View key={st.id} style={s.docItemRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={s.docItemName}>
                              #{st.staff_id} - {st.name} ({st.designation || 'Staff'})
                            </Text>
                            <View style={s.missingPillContainer}>
                              {(st.missing || []).map((m: string) => {
                                const bStyle = getDocBadgeStyle(m);
                                return (
                                  <View key={m} style={[s.missingPill, { backgroundColor: bStyle.bg, borderColor: bStyle.border, borderWidth: 1 }]}>
                                    <Text style={[s.missingPillText, { color: bStyle.color, fontWeight: '700' }]}>{m}</Text>
                                  </View>
                                );
                              })}
                            </View>
                          </View>
                          <TouchableOpacity
                            style={s.docActionBtn}
                            onPress={() => router.push(`/teachers?mode=documents&teacherId=${st.id}` as any)}
                          >
                            <Text style={s.docActionBtnText}>Upload</Text>
                          </TouchableOpacity>
                        </View>
                      ))
                    )}
                  </View>
                </View>
              </View>
            </View>

            {/* ============================================================== */}
            {/* FULL-WIDTH CARD: Action History Audit (MATCHING IMAGE)         */}
            {/* ============================================================== */}
            <View style={[s.panelCard, s.auditCardFullWidth]}>
              <View style={s.panelHeader}>
                <View style={s.panelHeaderLeft}>
                  <Text style={s.panelHeaderIcon}>🕒</Text>
                  <Text style={s.panelTitle}>Action History Audit</Text>
                  <View style={[s.sessionBadge, { backgroundColor: '#e0f2fe' }]}>
                    <Text style={[s.sessionBadgeText, { color: '#0369a1' }]}>Last 10 Activities</Text>
                  </View>
                </View>

                <View style={s.panelHeaderRightGroup}>
                  <View style={s.refreshBadge}>
                    <Text style={s.refreshBadgeText}>
                      Auto-refreshing in: <Text style={s.refreshSec}>{formatCountdown(refreshCountdown)}</Text>
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={s.refreshIconBtn}
                    onPress={() => {
                      setRefreshCountdown(15 * 60);
                      void loadOverview(true);
                    }}
                  >
                    <Text style={s.refreshIconText}>🔄</Text>
                  </TouchableOpacity>
                </View>
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={true}>
                <View style={s.tableContainer}>
                  <View style={[s.tRow, s.tHeadRow]}>
                    <Text style={[s.tHeadCell, { width: 50 }]}>S.L.</Text>
                    <Text style={[s.tHeadCell, { width: 90 }]}>TOKEN</Text>
                    <Text style={[s.tHeadCell, s.tLeftCell, { width: 170 }]}>INITIATOR</Text>
                    <Text style={[s.tHeadCell, s.tLeftCell, { width: 160 }]}>ACTION TYPE</Text>
                    <Text style={[s.tHeadCell, s.tLeftCell, { minWidth: 320, flex: 1 }]}>AUDIT DESCRIPTION</Text>
                    <Text style={[s.tHeadCell, { width: 160 }]}>TIMESTAMP</Text>
                    <Text style={[s.tHeadCell, { width: 130 }]}>IP ADDRESS</Text>
                    <Text style={[s.tHeadCell, s.tLeftCell, { width: 230 }]}>LOCATION</Text>
                  </View>

                  {auditList.length === 0 ? (
                    <View style={s.emptyRow}>
                      <Text style={s.emptyText}>No recent activity logs recorded</Text>
                    </View>
                  ) : (
                    auditList.map((row: any, i: number) => (
                      <View key={row.token + i} style={[s.tRow, i % 2 === 1 && s.tRowZebra]}>
                        <Text style={[s.tCell, { width: 50 }]}>{row.sl || i + 1}</Text>
                        <Text style={[s.tCell, s.tokenCell, { width: 90 }]}>{row.token}</Text>
                        <View style={[s.tCellBox, { width: 170, flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
                          <View style={s.initiatorBadge}>
                            <Text style={s.initiatorBadgeText}>{row.initiator_badge}</Text>
                          </View>
                          <Text style={s.initiatorName} numberOfLines={1}>
                            {row.initiator_name}
                          </Text>
                        </View>
                        <View style={[s.tCellBox, { width: 160, flexDirection: 'row', alignItems: 'center' }]}>
                          <View style={s.actionTypePill}>
                            <Text style={s.actionTypePillText}>
                              {row.icon ? `${row.icon} ` : ''}{row.action_type}
                            </Text>
                          </View>
                        </View>
                        <View style={[s.tCellBox, { minWidth: 320, flex: 1, paddingVertical: 6 }]}>
                          <Text style={s.auditDescriptionText}>
                            {row.audit_description}
                          </Text>
                        </View>
                        <Text style={[s.tCell, s.timestampCell, { width: 160 }]}>
                          {formatKolkataTimestamp(row.raw_time, row.timestamp)}
                        </Text>
                        <Text style={[s.tCell, s.ipCell, { width: 130 }]} numberOfLines={1}>
                          {row.ip_address || '127.0.0.1'}
                        </Text>
                        <TouchableOpacity
                          style={[s.tCellBox, { width: 230, flexDirection: 'row', alignItems: 'center', gap: 5 }]}
                          onPress={() => {
                            const url = row.maps_url || (row.location ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(String(row.location).replace(/\(GPS\)/g, '').trim())}` : null);
                            if (url) {
                              if (Platform.OS === 'web' && typeof window !== 'undefined') {
                                window.open(url, '_blank');
                              } else {
                                Linking.openURL(url).catch(() => {});
                              }
                            }
                          }}
                          activeOpacity={0.7}
                        >
                          <Text style={{ fontSize: row.is_gps ? 13 : 12 }}>
                            {row.is_gps ? '🎯' : String(row.location || '').includes('Campus') ? '🏫' : '📍'}
                          </Text>
                          <Text 
                            style={[
                              s.locationText,
                              row.is_gps && { color: '#047857', fontWeight: '800' },
                              String(row.location || '').includes('Campus') && { color: '#0369a1', fontWeight: '700' }
                            ]} 
                            numberOfLines={1}
                          >
                            {row.location || 'Memari Campus, West Bengal'}
                          </Text>
                          {row.is_gps && (
                            <View style={s.gpsBadge}>
                              <Text style={s.gpsBadgeText}>GPS</Text>
                            </View>
                          )}
                        </TouchableOpacity>
                      </View>
                    ))
                  )}
                </View>
              </ScrollView>

              <View style={s.auditFooterRow}>
                <TouchableOpacity onPress={() => router.push('/audit-log' as any)}>
                  <Text style={s.viewAllAuditLink}>View Complete Audit Log History ›</Text>
                </TouchableOpacity>
                <Text style={s.auditFooterCopy}>© 2023-2026 All Rights Reserved By Al-Ameen Mission Memari</Text>
              </View>
            </View>
          </>
        )}
      </ScrollView>

      {/* ============================================================== */}
      {/* MODALS FOR CATEGORIZED TOP MENUS                               */}
      {/* ============================================================== */}

      {/* Staff Menu Modal */}
      <Modal visible={teacherMenu} transparent animationType="fade" onRequestClose={closeTeacherMenu}>
        <View style={s.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeTeacherMenu} />
          <View style={s.teacherModal}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Staff Management</Text>
              <TouchableOpacity onPress={closeTeacherMenu}>
                <Text style={s.closeText}>×</Text>
              </TouchableOpacity>
            </View>
            <View style={s.modalGrid}>
              {[
                ['Teacher Dashboard', '/teacher'],
                ['View Staff', '/teachers?mode=view'],
                ['Add Staff', '/teachers?mode=add'],
                ['I-Card, Form & Download', '/teachers?mode=icard'],
                ['Staff Registration Form', '/staff-registration-form'],
                ['Staff Attendance', '/teacher-attendance'],
                ['Staff Summary', '/staff-summary'],
                ['Gateman Sheet (Excel)', '/teachers?action=gateman_sheet'],
                ['Gateman & Service Staff', '/service-staff'],
                ['Gateman Portal', '/gateman'],
              ].filter(([_, path]) => canAccess(path)).map(([label, path]) => (
                <AdminLink
                  path={path}
                  key={label}
                  style={s.modalItem}
                  onPress={() => {
                    setTeacherMenu(false);
                    navigateToPath(path);
                  }}
                >
                  <Text style={s.arrow}>›</Text>
                  <Text style={s.modalItemText}>{label}</Text>
                </AdminLink>
              ))}
            </View>
          </View>
        </View>
      </Modal>

      {/* Students Menu Modal */}
      <Modal visible={studentMenu} transparent animationType="fade" onRequestClose={closeStudentMenu}>
        <View style={s.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeStudentMenu} />
          <View style={s.teacherModal}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Student Management</Text>
              <TouchableOpacity onPress={closeStudentMenu}>
                <Text style={s.closeText}>×</Text>
              </TouchableOpacity>
            </View>
            <View style={s.modalGrid}>
              {[
                ['Student Details', '/students'],
                ['Student Entry', '/student-entry'],
                ['Student Registration Form', '/student-registration-form'],
                ['Daily Student Attendance', '/daily-attendance'],
                ['Student ID Cards & Form', '/id-cards'],
                ['Document Upload', '/documents'],
                ['Promotion / TC (Lifecycle)', '/student-lifecycle'],
                ['Excel & Bulk Documents', '/student-transfer'],
                ['Kanyashree Portal (K1/K2)', '/kanyashree'],
                ['Student Behavior', '/behavior'],
                ['Student Gate Pass', '/gate-pass'],
                ['Visit Permission', '/visits'],
                ['Guardians & Passwords', '/guardians'],
              ].filter(([_, path]) => canAccess(path)).map(([label, path]) => (
                <AdminLink
                  path={path}
                  key={label}
                  style={s.modalItem}
                  onPress={() => {
                    setStudentMenu(false);
                    navigateToPath(path);
                  }}
                >
                  <Text style={s.arrow}>›</Text>
                  <Text style={s.modalItemText}>{label}</Text>
                </AdminLink>
              ))}
            </View>
          </View>
        </View>
      </Modal>

      {/* Academy Menu Modal */}
      <Modal visible={academyMenu} transparent animationType="fade" onRequestClose={closeAcademyMenu}>
        <View style={s.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeAcademyMenu} />
          <View style={s.teacherModal}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Academic Management</Text>
              <TouchableOpacity onPress={closeAcademyMenu}>
                <Text style={s.closeText}>×</Text>
              </TouchableOpacity>
            </View>
            <View style={s.modalGrid}>
              {[
                ['Weekly Marks', '/marks'],
                ['OMR Exam & Evaluation', '/omr-evaluation'],
                ['Terminal Exam', '/terminal-exams'],
                ['Print Terminal Result', '/class-results'],
                ['Print Terminal Admit', '/terminal-admit'],
                ['Board Result Processing & Tabulation', '/board-results'],
                ['Teacher Routine', '/routines'],
                ['Projector Display Control', '/display-control'],
                ['Notice Board', '/notices'],
                ['Library Portal', '/library'],
              ].filter(([_, path]) => canAccess(path)).map(([label, path]) => (
                <AdminLink
                  path={path}
                  key={label}
                  style={s.modalItem}
                  onPress={() => {
                    setAcademyMenu(false);
                    navigateToPath(path);
                  }}
                >
                  <Text style={s.arrow}>›</Text>
                  <Text style={s.modalItemText}>{label}</Text>
                </AdminLink>
              ))}
            </View>
          </View>
        </View>
      </Modal>

      {/* Hostel Menu Modal */}
      <Modal visible={hostelMenu} transparent animationType="fade" onRequestClose={closeHostelMenu}>
        <View style={s.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeHostelMenu} />
          <View style={s.teacherModal}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Hostel Management</Text>
              <TouchableOpacity onPress={closeHostelMenu}>
                <Text style={s.closeText}>×</Text>
              </TouchableOpacity>
            </View>
            <View style={s.modalGrid}>
              {[
                ['Rooms', '/rooms'],
                ['Teacher Room Assignment', '/room-assignments'],
                ['Calling Schedule', '/calling-schedule'],
                ['PA Announcement (Ahuja)', '/pa-announcement'],
                ['Evening Room Attendance', '/attendance'],
                ['Dining Stock Inventory', '/dining-stock'],
                ['Asset Register', '/asset-register'],
                ['Student Behaviour', '/behavior'],
                ['Student Illness', '/illness'],
                ['Room Problems', '/problems'],
              ].filter(([_, path]) => canAccess(path)).map(([label, path]) => (
                <AdminLink
                  path={path}
                  key={label}
                  style={s.modalItem}
                  onPress={() => {
                    setHostelMenu(false);
                    navigateToPath(path);
                  }}
                >
                  <Text style={s.arrow}>›</Text>
                  <Text style={s.modalItemText}>{label}</Text>
                </AdminLink>
              ))}
            </View>
          </View>
        </View>
      </Modal>

      {/* Accounts Menu Modal */}
      <Modal visible={accountsMenu} transparent animationType="fade" onRequestClose={closeAccountsMenu}>
        <View style={s.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeAccountsMenu} />
          <View style={s.teacherModal}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>Accounts & Fees</Text>
              <TouchableOpacity onPress={closeAccountsMenu}>
                <Text style={s.closeText}>×</Text>
              </TouchableOpacity>
            </View>
            <View style={s.modalGrid}>
              {[
                ['Fee Collection', '/fees?tab=fees_collection'],
                ['Due Fees Tracker', '/due-fees'],
                ['Receipt & Payment', '/fees?tab=receipt_payment'],
                ['Bank Matcher', '/bank-statement-matcher'],
                ['Hostel Fees (Class-wise)', '/hostel-fees'],
                ['Daily Cash Book', '/daily-cashbook'],
                ['Student Deposit Fund', '/deposit-fund'],
              ].filter(([_, path]) => canAccess(path)).map(([label, path]) => (
                <AdminLink
                  path={path}
                  key={label}
                  style={s.modalItem}
                  onPress={() => {
                    setAccountsMenu(false);
                    navigateToPath(path);
                  }}
                >
                  <Text style={s.arrow}>›</Text>
                  <Text style={s.modalItemText}>{label}</Text>
                </AdminLink>
              ))}
            </View>
          </View>
        </View>
      </Modal>

      {/* All Menus Overview Modal */}
      <Modal visible={allMenusDrawer} transparent animationType="fade" onRequestClose={() => { setAllMenusDrawer(false); setMenuSearchQuery(''); }}>
        <View style={s.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => { setAllMenusDrawer(false); setMenuSearchQuery(''); }} />
          <View style={[s.teacherModal, { maxWidth: 960, maxHeight: '90%' }]}>
            <View style={[s.modalHeader, { flexWrap: 'wrap', gap: 10, alignItems: 'center' }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                <Text style={s.modalTitle}>All Institution Menus & Portals</Text>
              </View>

              {/* Menu Search Box */}
              <View style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: '#ffffff',
                borderRadius: 8,
                paddingHorizontal: 10,
                paddingVertical: Platform.OS === 'web' ? 5 : 2,
                borderWidth: 1.5,
                borderColor: '#cbd5e1',
                minWidth: 260,
                maxWidth: 380,
                flex: 1,
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 1 },
                shadowOpacity: 0.05,
                shadowRadius: 2,
                elevation: 1,
              }}>
                <Text style={{ marginRight: 6, fontSize: 13, color: '#64748b' }}>🔍</Text>
                <TextInput
                  value={menuSearchQuery}
                  onChangeText={setMenuSearchQuery}
                  placeholder="Search menu or portal..."
                  placeholderTextColor="#94a3b8"
                  style={{
                    flex: 1,
                    fontSize: 13,
                    fontWeight: '600',
                    color: '#0f172a',
                    padding: 0,
                    ...(Platform.OS === 'web' ? { outlineStyle: 'none' } : {}),
                  } as any}
                />
                {menuSearchQuery.trim().length > 0 && (
                  <TouchableOpacity onPress={() => setMenuSearchQuery('')} style={{ padding: 4 }}>
                    <Text style={{ fontSize: 13, color: '#64748b', fontWeight: 'bold' }}>✕</Text>
                  </TouchableOpacity>
                )}
              </View>

              <TouchableOpacity onPress={() => { setAllMenusDrawer(false); setMenuSearchQuery(''); }} style={{ padding: 4 }}>
                <Text style={s.closeText}>×</Text>
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={{ padding: 18, gap: 16 }}>
              {(() => {
                const q = menuSearchQuery.trim().toLowerCase();
                const allGroups = [
                  {
                    category: '🎓 Student Management',
                    items: [
                      ['Student Details', '/students'],
                      ['Student Entry', '/student-entry'],
                      ['Student Registration Form', '/student-registration-form'],
                      ['Daily Student Attendance', '/daily-attendance'],
                      ['Student ID Cards & Form', '/id-cards'],
                      ['Document Upload', '/documents'],
                      ['Promotion / TC (Lifecycle)', '/student-lifecycle'],
                      ['Excel & Bulk Documents', '/student-transfer'],
                      ['Kanyashree Portal (K1/K2)', '/kanyashree'],
                      ['Student Behavior', '/behavior'],
                      ['Student Gate Pass', '/gate-pass'],
                      ['Visit Permission', '/visits'],
                      ['Guardians & Passwords', '/guardians'],
                    ],
                  },
                  {
                    category: '👥 Staff & Administration',
                    items: [
                      ['View Staff', '/teachers?mode=view'],
                      ['Add Staff', '/teachers?mode=add'],
                      ['I-Card, Form & Download', '/teachers?mode=icard'],
                      ['Staff Registration Form', '/staff-registration-form'],
                      ['Staff Attendance', '/teacher-attendance'],
                      ['Staff Summary', '/staff-summary'],
                      ['Gateman Sheet (Excel)', '/teachers?action=gateman_sheet'],
                      ['Gateman & Service Staff', '/service-staff'],
                      ['Gateman Portal', '/gateman'],
                    ],
                  },
                  {
                    category: '📚 Academic & Examination',
                    items: [
                      ['Weekly Marks', '/marks'],
                      ['OMR Exam & Evaluation', '/omr-evaluation'],
                      ['Terminal Exam', '/terminal-exams'],
                      ['Print Terminal Result', '/class-results'],
                ['Print Terminal Admit', '/terminal-admit'],
                      ['Board Result Processing & Tabulation', '/board-results'],
                      ['Teacher Routine', '/routines'],
                      ['Notice Board', '/notices'],
                      ['Projector Display Control', '/display-control'],
                      ['Library Portal', '/library'],
                      ['Student Behaviour', '/behavior'],
                      ['Student Illness', '/illness'],
                      ['Room Problems', '/problems'],
                    ],
                  },
                  {
                    category: '🏢 Hostel & Mess',
                    items: [
                      ['Rooms List', '/rooms'],
                      ['Teacher Room Assignment', '/room-assignments'],
                      ['Calling Schedule', '/calling-schedule'],
                ['PA Announcement (Ahuja)', '/pa-announcement'],
                      ['Evening Room Attendance', '/attendance'],
                      ['Dining Stock Inventory', '/dining-stock'],
                      ['Asset Register', '/asset-register'],
                    ],
                  },
                  {
                    category: '💳 Accounts & Finance',
                    items: [
                      ['Fee Collection', '/fees?tab=fees_collection'],
                      ['Due Fees Tracker', '/due-fees'],
                      ['Receipt & Payment', '/fees?tab=receipt_payment'],
                      ['Bank Matcher', '/bank-statement-matcher'],
                      ['Hostel Fees (Class-wise)', '/hostel-fees'],
                      ['Daily Cash Book', '/daily-cashbook'],
                      ['Student Deposit Fund', '/deposit-fund'],
                    ],
                  },
                  {
                    category: '🚪 Gate Pass & Visitors',
                    items: [
                      ['Student Gate Pass', '/gate-pass'],
                      ['Visiting Day Record / Permission', '/visits'],
                      ['Guardians Directory', '/guardians'],
                    ],
                  },
                  {
                    category: '⚙️ Governance & System',
                    items: [
                      ['Asset Register', '/asset-register'],
                      ['Activity Audit Log', '/audit-log'],
                      ...(userRole === 'super_admin' ? [['System Administration', '/system-admin'] as [string, string]] : []),
                    ],
                  },
                ];

                const filtered = allGroups.map(grp => {
                  const visibleItems = grp.items.filter(([label, path]) => {
                    if (!canAccess(path)) return false;
                    if (!q) return true;
                    return label.toLowerCase().includes(q) || grp.category.toLowerCase().includes(q) || path.toLowerCase().includes(q);
                  });
                  return { ...grp, visibleItems };
                }).filter(grp => grp.visibleItems.length > 0);

                if (filtered.length === 0 && q) {
                  return (
                    <View style={{ alignItems: 'center', paddingVertical: 40, gap: 10 }}>
                      <Text style={{ fontSize: 32 }}>🔍</Text>
                      <Text style={{ fontSize: 16, fontWeight: '800', color: '#334155' }}>
                        No menus found matching "{menuSearchQuery}"
                      </Text>
                      <Text style={{ fontSize: 13, color: '#64748b' }}>
                        Try searching with another keyword (e.g. cash, exam, staff, hostel, fees, attendance)
                      </Text>
                      <TouchableOpacity
                        onPress={() => setMenuSearchQuery('')}
                        style={{ marginTop: 8, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: '#0f172a', borderRadius: 6 }}
                      >
                        <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 13 }}>Clear Search</Text>
                      </TouchableOpacity>
                    </View>
                  );
                }

                return filtered.map((grp) => (
                  <View key={grp.category} style={{ gap: 8 }}>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: '#0f172a', borderBottomWidth: 1, borderBottomColor: '#e2e8f0', paddingBottom: 4 }}>
                      {grp.category} {q ? `(${grp.visibleItems.length})` : ''}
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {grp.visibleItems.map(([label, path]) => (
                        <AdminLink
                          path={path}
                          key={label}
                          style={[s.modalItem, { minWidth: 200, width: '31%', minHeight: 48, paddingVertical: 8 }]}
                          onPress={() => {
                            setAllMenusDrawer(false);
                            setMenuSearchQuery('');
                            navigateToPath(path);
                          }}
                        >
                          <Text style={s.arrow}>›</Text>
                          <Text style={[s.modalItemText, { fontSize: 13 }]}>{label}</Text>
                        </AdminLink>
                      ))}
                    </View>
                  </View>
                ));
              })()}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* ============================================================== */}
      {/* MISSING DOCUMENTS DETAILS MODAL (Students & Staff)              */}
      {/* ============================================================== */}
      <Modal
        visible={!!missingDocsModal}
        transparent
        animationType="fade"
        onRequestClose={closeMissingDocsModal}
      >
        <View style={s.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeMissingDocsModal} />
          <View style={[s.teacherModal, { maxWidth: 840, maxHeight: '90%', display: 'flex', flexDirection: 'column' }]}>
            {/* Modal Header */}
            <View style={s.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, paddingRight: 8 }}>
                <Text style={{ fontSize: 20 }}>📁</Text>
                <Text style={s.modalTitle} numberOfLines={1}>
                  {missingDocsModal === 'student' ? 'Student Documents Required' : 'Staff Documents Required'}
                </Text>
                <View style={[s.sessionBadge, { backgroundColor: '#fee2e2' }]}>
                  <Text style={[s.sessionBadgeText, { color: '#991b1b', fontWeight: '800' }]}>
                    {getMissingFilterCount('All')} Pending
                  </Text>
                </View>
              </View>
              <TouchableOpacity onPress={closeMissingDocsModal} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Text style={s.closeText}>×</Text>
              </TouchableOpacity>
            </View>

            {/* Modal Controls: Search & Filter Chips */}
            <View style={s.missingDocsControls}>
              {/* Search Field */}
              <View style={s.missingDocsSearchBox}>
                <Text style={s.searchIcon}>🔍</Text>
                <TextInput
                  style={s.missingDocsSearchInput}
                  placeholder={missingDocsModal === 'student'
                    ? "Search student name, Reg ID, class, or missing doc..."
                    : "Search staff name, Staff ID, designation, or missing doc..."}
                  placeholderTextColor="#94a3b8"
                  value={missingDocsSearch}
                  onChangeText={setMissingDocsSearch}
                  autoCapitalize="none"
                />
                {!!missingDocsSearch && (
                  <TouchableOpacity onPress={() => setMissingDocsSearch('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Text style={s.searchClearText}>✕</Text>
                  </TouchableOpacity>
                )}
              </View>

              {/* Filter Pills */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.missingDocsChipsScroll}>
                {(missingDocsModal === 'student'
                  ? ['All', 'Photo', 'Aadhaar', 'Passbook']
                  : ['All', 'Photo', 'Aadhaar', 'Voter ID', 'Passbook', 'PAN Card']
                ).map((filterName) => {
                  const count = getMissingFilterCount(filterName);
                  const isSelected = missingDocsFilter === filterName;
                  return (
                    <TouchableOpacity
                      key={filterName}
                      onPress={() => setMissingDocsFilter(filterName)}
                      style={[
                        s.missingDocsChip,
                        isSelected && s.missingDocsChipActive,
                      ]}
                    >
                      <Text style={[
                        s.missingDocsChipText,
                        isSelected && s.missingDocsChipTextActive,
                      ]}>
                        {filterName} {count > 0 ? `(${count})` : ''}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            {/* Modal List of Missing Documents */}
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }}>
              {missingDocsLoading && currentMissingItems.length === 0 ? (
                <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                  <ActivityIndicator size="large" color="#0284c7" />
                  <Text style={{ marginTop: 12, color: '#64748b', fontSize: 13 }}>Loading documents list...</Text>
                </View>
              ) : currentMissingItems.length === 0 ? (
                <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                  <Text style={{ fontSize: 32, marginBottom: 8 }}>✓</Text>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: '#15803d' }}>
                    {missingDocsSearch || missingDocsFilter !== 'All'
                      ? 'No matching pending documents found'
                      : 'All documents are complete!'}
                  </Text>
                  <Text style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>
                    {missingDocsSearch || missingDocsFilter !== 'All'
                      ? 'Try adjusting your search query or document filter.'
                      : 'No pending or missing items in this category.'}
                  </Text>
                </View>
              ) : (
                <View style={{ gap: 8 }}>
                  {currentMissingItems.map((item: any, idx: number) => {
                    const isStudent = missingDocsModal === 'student';
                    const itemId = isStudent ? item.registration_no : item.staff_id;
                    const itemName = isStudent ? item.student_name : item.name;
                    const itemSub = isStudent ? item.class_name : (item.designation || 'Staff');
                    return (
                      <View key={`${item.id}-${idx}`} style={[s.docItemRow, { paddingVertical: 12, paddingHorizontal: 14, backgroundColor: idx % 2 === 0 ? '#ffffff' : '#f8fafc', borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0' }]}>
                        <View style={{ flex: 1, marginRight: 12 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                            <Text style={[s.docItemName, { fontSize: 13.5, color: '#0f172a' }]}>
                              #{itemId} - {itemName}
                            </Text>
                            <View style={{ backgroundColor: '#f1f5f9', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, borderWidth: 1, borderColor: '#cbd5e1' }}>
                              <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>
                                {itemSub}
                              </Text>
                            </View>
                          </View>
                          <View style={[s.missingPillContainer, { marginTop: 6 }]}>
                            {(item.missing || []).map((m: string) => {
                              const bStyle = getDocBadgeStyle(m);
                              return (
                                <View
                                  key={m}
                                  style={[
                                    s.missingPill,
                                    {
                                      backgroundColor: bStyle.bg,
                                      borderColor: bStyle.border,
                                      borderWidth: 1,
                                      paddingVertical: 3,
                                      paddingHorizontal: 8,
                                    },
                                  ]}
                                >
                                  <Text style={[s.missingPillText, { color: bStyle.color, fontWeight: '800', fontSize: 11 }]}>
                                    {m}
                                  </Text>
                                </View>
                              );
                            })}
                          </View>
                        </View>
                        <TouchableOpacity
                          style={[s.docActionBtn, { paddingVertical: 7, paddingHorizontal: 14 }]}
                          onPress={() => {
                            closeMissingDocsModal();
                            if (isStudent) {
                              router.push(`/documents?search=${item.registration_no}` as any);
                            } else {
                              router.push(`/teachers?mode=documents&teacherId=${item.id}` as any);
                            }
                          }}
                        >
                          <Text style={[s.docActionBtnText, { fontSize: 12 }]}>Upload</Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              )}
            </ScrollView>

            {/* Modal Footer */}
            <View style={{ padding: 12, borderTopWidth: 1, borderTopColor: '#e2e8f0', backgroundColor: '#f8fafc', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomLeftRadius: 14, borderBottomRightRadius: 14 }}>
              <Text style={{ fontSize: 12, color: '#64748b' }}>
                Showing {currentMissingItems.length} of {getMissingFilterCount('All')} total records
              </Text>
              <TouchableOpacity
                onPress={closeMissingDocsModal}
                style={{ paddingVertical: 6, paddingHorizontal: 14, backgroundColor: '#e2e8f0', borderRadius: 6 }}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Voice Calling Directory Modal */}
      <Modal
        visible={callingModal}
        transparent
        animationType="fade"
        onRequestClose={() => setCallingModal(false)}
      >
        <View style={s.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setCallingModal(false)} />
          <View style={[s.teacherModal, { maxWidth: 640, maxHeight: '88%', display: 'flex', flexDirection: 'column' }]}>
            {/* Header */}
            <View style={s.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <Text style={{ fontSize: 22 }}>📞</Text>
                <View>
                  <Text style={s.modalTitle}>Voice Calling (Agora HD)</Text>
                  <Text style={{ fontSize: 11, color: '#64748b', fontWeight: '600' }}>Direct encrypted voice calling across academy</Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setCallingModal(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Text style={s.closeText}>×</Text>
              </TouchableOpacity>
            </View>

            {/* Quick Access to Hostel Booth Calling Schedule */}
            <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
              <TouchableOpacity
                onPress={() => {
                  setCallingModal(false);
                  router.push('/calling-schedule' as any);
                }}
                style={{
                  backgroundColor: '#1e40af',
                  borderRadius: 8,
                  padding: 12,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  borderWidth: 1,
                  borderColor: '#1d4ed8',
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Text style={{ fontSize: 22 }}>☎️</Text>
                  <View>
                    <Text style={{ color: '#ffffff', fontWeight: '800', fontSize: 14 }}>
                      Hostel Student Calling Schedule & Booth
                    </Text>
                    <Text style={{ color: '#bfdbfe', fontSize: 11 }}>
                      হ্যান্ডসেট বুথ শিডিউল, ৮ মিনিটের লিমিট ও অভিভাবকের ফোন নম্বর ম্যানেজ করুন
                    </Text>
                  </View>
                </View>
                <Text style={{ color: '#ffffff', fontSize: 18, fontWeight: '900' }}>→</Text>
              </TouchableOpacity>
            </View>

            {/* Search Input */}
            <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#f1f5f9', borderRadius: 8, borderWidth: 1, borderColor: '#cbd5e1', paddingHorizontal: 10 }}>
                <Text style={{ fontSize: 16, marginRight: 6 }}>🔍</Text>
                <TextInput
                  placeholder="Search by name, ID or role..."
                  value={callingSearch}
                  onChangeText={(text) => openCallingModal(callingRoleFilter, text)}
                  style={{ flex: 1, height: 40, fontSize: 14, color: '#0f172a' }}
                />
                {callingSearch.length > 0 && (
                  <TouchableOpacity onPress={() => openCallingModal(callingRoleFilter, '')}>
                    <Text style={{ fontSize: 16, color: '#94a3b8', padding: 4 }}>✕</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* Filter Pills */}
            <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 16, paddingBottom: 10, flexWrap: 'wrap' }}>
              {[
                { key: 'all', label: 'All Users' },
                { key: 'teacher', label: 'Teachers' },
                { key: 'guardian', label: 'Guardians' },
                { key: 'gateman', label: 'Gateman' },
                { key: 'admin', label: 'Admins' },
              ].map((pill) => {
                const isActive = callingRoleFilter === pill.key;
                return (
                  <TouchableOpacity
                    key={pill.key}
                    onPress={() => openCallingModal(pill.key, callingSearch)}
                    style={{
                      paddingVertical: 5,
                      paddingHorizontal: 12,
                      borderRadius: 16,
                      backgroundColor: isActive ? '#0284c7' : '#f1f5f9',
                      borderWidth: 1,
                      borderColor: isActive ? '#0284c7' : '#e2e8f0',
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: isActive ? '#ffffff' : '#475569' }}>
                      {pill.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Contacts Scrollable List */}
            <ScrollView style={{ flex: 1, paddingHorizontal: 16 }} contentContainerStyle={{ paddingBottom: 16 }}>
              {callingLoading ? (
                <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                  <ActivityIndicator size="large" color="#0284c7" />
                  <Text style={{ marginTop: 10, fontSize: 13, color: '#64748b' }}>Loading directory...</Text>
                </View>
              ) : callingContacts.length === 0 ? (
                <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                  <Text style={{ fontSize: 32, marginBottom: 8 }}>📭</Text>
                  <Text style={{ fontSize: 14, fontWeight: '700', color: '#475569' }}>No contacts found</Text>
                  <Text style={{ fontSize: 12, color: '#94a3b8', marginTop: 4 }}>Try a different search term or filter.</Text>
                </View>
              ) : (
                callingContacts.map((contact) => (
                  <View
                    key={contact.id}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingVertical: 10,
                      paddingHorizontal: 12,
                      backgroundColor: '#ffffff',
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: '#e2e8f0',
                      marginBottom: 8,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1, paddingRight: 8 }}>
                      <View style={{
                        width: 40,
                        height: 40,
                        borderRadius: 20,
                        backgroundColor: '#e0f2fe',
                        borderWidth: 1,
                        borderColor: '#7dd3fc',
                        justifyContent: 'center',
                        alignItems: 'center',
                      }}>
                        <Text style={{ color: '#0369a1', fontWeight: '800', fontSize: 16 }}>
                          {(contact.full_name || 'U').slice(0, 1).toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        {contact.role === 'guardian' ? (
                          <>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <Text style={{ fontSize: 14, fontWeight: '800', color: '#0f172a' }} numberOfLines={1}>
                                🎓 {contact.student_name || 'Student'}
                              </Text>
                              <View style={{ backgroundColor: '#e0f2fe', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                                <Text style={{ fontSize: 11, fontWeight: '800', color: '#0284c7' }}>
                                  Reg: #{contact.registration_no || contact.login_id}
                                </Text>
                              </View>
                            </View>
                            <Text style={{ fontSize: 12, fontWeight: '600', color: '#334155', marginTop: 2 }}>
                              👤 Guardian: {contact.full_name}
                            </Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                              <Text style={{ fontSize: 11, color: '#64748b' }}>
                                Class: {contact.class_name || 'N/A'} {contact.roll_no ? `• Roll: ${contact.roll_no}` : ''}
                              </Text>
                              {contact.is_logged_in ? (
                                <Text style={{ fontSize: 11, color: '#16a34a', fontWeight: '700' }}>
                                  • 🟢 App Active
                                </Text>
                              ) : (
                                <Text style={{ fontSize: 11, color: '#94a3b8' }}>
                                  • 📱 App Registered
                                </Text>
                              )}
                            </View>
                          </>
                        ) : (
                          <>
                            <Text style={{ fontSize: 14, fontWeight: '800', color: '#0f172a' }} numberOfLines={1}>
                              {contact.full_name}
                            </Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                              <Text style={{ fontSize: 11, color: '#64748b', textTransform: 'capitalize' }}>
                                {contact.role || 'User'}
                              </Text>
                              {contact.login_id && (
                                <Text style={{ fontSize: 10, color: '#94a3b8' }}>
                                  • ID: {contact.login_id}
                                </Text>
                              )}
                            </View>
                          </>
                        )}
                      </View>
                    </View>

                    {/* Green Call Action Button */}
                    <TouchableOpacity
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        backgroundColor: '#10b981',
                        paddingVertical: 8,
                        paddingHorizontal: 14,
                        borderRadius: 20,
                        elevation: 2,
                      }}
                      onPress={() => {
                        setCallingModal(false);
                        const displayName = contact.role === 'guardian'
                          ? `${contact.full_name} (${contact.student_name || 'Reg ' + (contact.registration_no || contact.login_id)})`
                          : contact.full_name;
                        void initiateAudioCall(contact.id, displayName);
                      }}
                    >
                      <Text style={{ fontSize: 14, color: '#fff' }}>📞</Text>
                      <Text style={{ color: '#ffffff', fontWeight: '800', fontSize: 12 }}>Call</Text>
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </ScrollView>

            {/* Modal Footer */}
            <View style={{ padding: 12, borderTopWidth: 1, borderTopColor: '#e2e8f0', backgroundColor: '#f8fafc', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomLeftRadius: 14, borderBottomRightRadius: 14 }}>
              <Text style={{ fontSize: 11, color: '#64748b' }}>
                Powered by Agora RTC & CallKeep
              </Text>
              <TouchableOpacity
                onPress={() => setCallingModal(false)}
                style={{ paddingVertical: 6, paddingHorizontal: 14, backgroundColor: '#e2e8f0', borderRadius: 6 }}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Daily Hanafi Prayer Time Schedule Modal */}
      <PrayerTimeModal visible={prayerModal} onClose={() => setPrayerModal(false)} />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: '#f1f5f9',
  },
  content: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 36,
    maxWidth: 1440,
    width: '100%',
    alignSelf: 'center',
  },

  // ==========================================
  // TOP NAVIGATION BAR (MENUS AT THE VERY TOP)
  // ==========================================
  topNavWrapper: {
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#cbd5e1',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  topNavScroll: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  navBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    paddingVertical: 7,
    paddingHorizontal: 13,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 6,
  },
  navBtnAdmin: {
    backgroundColor: '#fef2f2',
    borderColor: '#fecaca',
  },
  navBtnLogout: {
    backgroundColor: '#fff1f2',
    borderColor: '#ffe4e6',
  },
  navBtnIcon: {
    fontSize: 14,
  },
  navBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },

  // ==========================================
  // INSTITUTIONAL WELCOME BANNER (IMAGE 2)
  // ==========================================
  welcomeBanner: {
    backgroundColor: '#3c7365', // Deep academic teal matching Image 2
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  welcomeLeft: {
    flex: 1,
    minWidth: 220,
  },
  welcomeUser: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  welcomeSubtitle: {
    color: '#d1fae5',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  welcomeRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  searchPill: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  searchPillText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800',
  },
  notificationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.22)',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
  },
  notificationPillText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800',
  },
  badge: {
    marginLeft: 6,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 4,
    borderRadius: 10,
    backgroundColor: '#ef4444',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '900',
  },

  // ==========================================
  // MISSION STATUS CARD (STAFF / TEACHERS)
  // ==========================================
  missionStatusCard: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#bbf7d0',
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginBottom: 14,
    shadowColor: '#166534',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  missionStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 10,
  },
  missionStatusInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  missionStatusLabel: {
    fontSize: 14,
    fontWeight: '900',
    color: '#166534',
  },
  missionStatusSub: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  missionStatusButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  missionStatusBtn: {
    paddingVertical: 7,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 100,
  },
  missionStatusIn: {
    backgroundColor: '#16a34a',
  },
  missionStatusOut: {
    backgroundColor: '#dc2626',
  },
  missionStatusInactive: {
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  missionStatusBtnText: {
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  missionStatusTextActive: {
    color: '#ffffff',
  },
  missionStatusTextInactive: {
    color: '#64748b',
  },
  missionRoutineLink: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
  },
  missionRoutineLinkText: {
    color: '#1d4ed8',
    fontSize: 12,
    fontWeight: '800',
  },

  loadingBox: {
    padding: 40,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    color: '#475569',
    fontSize: 14,
    fontWeight: '600',
  },

  // View Toggle Tabs
  viewToggleRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
    marginBottom: 14,
    flexWrap: 'wrap',
  },
  viewToggleBtn: {
    flex: 1,
    minWidth: 220,
    backgroundColor: '#ffffff',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  viewToggleBtnActive: {
    backgroundColor: '#0f172a',
    borderColor: '#0f172a',
  },
  viewToggleText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#334155',
  },
  viewToggleTextActive: {
    color: '#ffffff',
    fontWeight: '800',
  },

  // Office / Cards Dashboard
  cardsSection: {
    width: '100%',
    paddingBottom: 24,
  },
  cardsHeader: {
    marginBottom: 14,
    marginTop: 4,
  },
  cardsHeaderTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0f3a61',
  },
  cardGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 12,
  },
  dashboardCard: {
    width: '48%',
    backgroundColor: '#ffffff',
    minHeight: 70,
    paddingVertical: 16,
    paddingHorizontal: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 6,
  },
  dashboardCardText: {
    width: '100%',
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '700',
    color: '#0f3a61',
  },
  dashboardLogoutBtn: {
    backgroundColor: '#b91c1c',
    paddingVertical: 14,
    borderRadius: 10,
    marginTop: 14,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
  },
  dashboardLogoutText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
  },

  // ==========================================
  // DASHBOARD GRID (2 COLUMNS ON DESKTOP)
  // ==========================================
  dashboardGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
  },
  gridColumn: {
    flex: 1,
    minWidth: 320,
    gap: 14,
  },

  // ==========================================
  // PANEL CARDS & TABLES
  // ==========================================
  panelCard: {
    backgroundColor: '#ffffff',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  panelHeader: {
    backgroundColor: '#f8fafc',
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#cbd5e1',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  panelHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  panelHeaderIcon: {
    fontSize: 15,
  },
  panelTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#1e293b',
  },
  sessionBadge: {
    backgroundColor: '#dbeafe',
    paddingVertical: 2,
    paddingHorizontal: 7,
    borderRadius: 4,
  },
  sessionBadgeText: {
    color: '#1d4ed8',
    fontSize: 11,
    fontWeight: '800',
  },
  panelHeaderRight: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '600',
  },
  boldNumber: {
    fontWeight: '900',
    color: '#0f172a',
  },

  // Tables
  tableContainer: {
    width: '100%',
  },
  tRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    minHeight: 30,
    alignItems: 'center',
  },
  tRowZebra: {
    backgroundColor: '#fafafa',
  },
  tHeadRow: {
    backgroundColor: '#f1f5f9',
    borderBottomWidth: 1,
    borderBottomColor: '#cbd5e1',
  },
  tHeadCell: {
    paddingVertical: 6,
    paddingHorizontal: 6,
    fontSize: 11,
    fontWeight: '800',
    color: '#334155',
    textAlign: 'center',
    borderRightWidth: 1,
    borderRightColor: '#e2e8f0',
  },
  tHighlightHead: {
    backgroundColor: '#bbf7d0', // Light green
    color: '#14532d',
  },
  tCell: {
    paddingVertical: 5,
    paddingHorizontal: 6,
    fontSize: 12,
    color: '#1e293b',
    textAlign: 'center',
    borderRightWidth: 1,
    borderRightColor: '#f1f5f9',
  },
  tClassCell: {
    fontWeight: '800',
    color: '#0f172a',
  },
  tRoleCell: {
    fontWeight: '600',
    color: '#1e293b',
  },
  tLeftCell: {
    textAlign: 'left',
  },
  tHighlightCell: {
    backgroundColor: '#dcfce7',
    fontWeight: '800',
    color: '#166534',
  },
  tTotalRow: {
    backgroundColor: '#86efac', // Soft green matching total row of Image 2
    borderBottomWidth: 0,
  },
  tTotalLabel: {
    fontWeight: '900',
    color: '#14532d',
    fontSize: 12,
  },
  tTotalVal: {
    fontWeight: '800',
    color: '#14532d',
    fontSize: 12,
  },
  tTotalValHighlight: {
    fontWeight: '900',
    color: '#14532d',
    fontSize: 12,
    backgroundColor: '#4ade80',
  },
  emptyRow: {
    padding: 16,
    alignItems: 'center',
  },
  emptyText: {
    color: '#64748b',
    fontSize: 12,
  },

  // Documents list
  docList: {
    padding: 10,
    gap: 8,
  },
  allClearText: {
    color: '#166534',
    fontSize: 13,
    fontWeight: '700',
    padding: 8,
  },
  docItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: '#f8fafc',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 8,
  },
  docItemName: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
  },
  missingPillContainer: {
    flexDirection: 'row',
    gap: 5,
    marginTop: 4,
    flexWrap: 'wrap',
  },
  missingPill: {
    backgroundColor: '#fef3c7',
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 4,
  },
  missingPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#92400e',
  },
  docActionBtn: {
    backgroundColor: '#0284c7',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 5,
  },
  docActionBtnText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
  },
  viewAllLink: {
    color: '#0284c7',
    fontSize: 12,
    fontWeight: '800',
  },

  // Modal Styles
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  teacherModal: {
    width: '100%',
    maxWidth: 780,
    backgroundColor: '#fff',
    borderRadius: 14,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
  },
  modalHeader: {
    backgroundColor: '#11101d',
    paddingVertical: 16,
    paddingHorizontal: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '800',
  },
  closeText: {
    color: '#fff',
    fontSize: 28,
    lineHeight: 28,
  },
  modalGrid: {
    padding: 18,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  modalItem: {
    width: '48%',
    minWidth: 230,
    minHeight: 60,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  arrow: {
    color: '#0284c7',
    fontSize: 22,
    fontWeight: '900',
  },
  modalItemText: {
    color: '#0f172a',
    fontSize: 15,
    fontWeight: '700',
  },

  // Action History Audit Styles
  auditCardFullWidth: {
    width: '100%',
    marginTop: 14,
  },
  panelHeaderRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  refreshBadge: {
    backgroundColor: '#dcfce7',
    borderWidth: 1,
    borderColor: '#86efac',
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  refreshBadgeText: {
    fontSize: 11,
    color: '#166534',
    fontWeight: '700',
  },
  refreshSec: {
    fontWeight: '900',
    color: '#15803d',
  },
  refreshIconBtn: {
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  refreshIconText: {
    fontSize: 12,
  },
  tCellBox: {
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRightWidth: 1,
    borderRightColor: '#e2e8f0',
  },
  tokenCell: {
    color: '#0369a1',
    fontWeight: '800',
    fontSize: 12,
  },
  initiatorBadge: {
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  initiatorBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#475569',
  },
  initiatorName: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1e293b',
    flexShrink: 1,
  },
  actionTypePill: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  actionTypePillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#1e3a5f',
  },
  auditDescriptionText: {
    fontSize: 12,
    color: '#1e293b',
    fontWeight: '600',
  },
  timestampCell: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '700',
  },
  ipCell: {
    fontSize: 11,
    color: '#0369a1',
    fontWeight: '700',
    fontFamily: Platform.OS === 'web' ? 'monospace' : undefined,
  },
  locationText: {
    fontSize: 11,
    color: '#334155',
    fontWeight: '700',
    flexShrink: 1,
  },
  gpsBadge: {
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#a7f3d0',
    marginLeft: 3,
  },
  gpsBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#059669',
  },
  auditFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#f8fafc',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    flexWrap: 'wrap',
    gap: 8,
  },
  viewAllAuditLink: {
    color: '#0284c7',
    fontSize: 12,
    fontWeight: '800',
  },
  auditFooterCopy: {
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: '600',
  },

  // Missing Documents Modal Styles
  missingDocsControls: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    backgroundColor: '#f8fafc',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    gap: 10,
  },
  missingDocsSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  searchIcon: {
    fontSize: 14,
    marginRight: 6,
  },
  missingDocsSearchInput: {
    flex: 1,
    height: 36,
    fontSize: 13,
    color: '#0f172a',
    padding: 0,
  },
  searchClearText: {
    fontSize: 13,
    color: '#94a3b8',
    paddingHorizontal: 4,
    fontWeight: '700',
  },
  missingDocsChipsScroll: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  missingDocsChip: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: '#e2e8f0',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  missingDocsChipActive: {
    backgroundColor: '#0284c7',
    borderColor: '#0284c7',
  },
  missingDocsChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  missingDocsChipTextActive: {
    color: '#ffffff',
  },
});
