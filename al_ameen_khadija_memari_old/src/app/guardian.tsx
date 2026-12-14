import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import * as LocalAuthentication from 'expo-local-authentication';
import * as FileSystem from 'expo-file-system/legacy';
import * as WebBrowser from 'expo-web-browser';
import * as Sharing from 'expo-sharing';
import { GestureHandlerRootView, PanGestureHandler, PinchGestureHandler, State } from 'react-native-gesture-handler';
import { api, API_BASE } from '../lib/api';
import { clearSession, getToken } from '../lib/auth';
import ScrollNavigationButtons from '../components/ScrollNavigationButtons';
import {
  saveGuardianBiometricToken,
  hasGuardianBiometricToken,
  clearGuardianBiometricToken,
  getGuardianBiometricToken,
} from '../lib/guardianDevice';
import { Field, Button, Muted } from '../components/ui';
import PrayerTimeModal from '../components/PrayerTimeModal';
import { getDaySchedule } from '../lib/prayerSchedule';

type TabName = 'home' | 'result' | 'gatepass' | 'visits' | 'details' | 'documents' | 'library' | 'notifications' | 'settings';

const xmlText = (value: any) => String(value ?? '-').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const DOCUMENT_ORDER = ['photo','father_photo','mother_photo','visitor1_photo','visitor2_photo','birth_certificate','aadhaar','father_aadhaar','mother_aadhaar','father_voter','mother_voter','bank_passbook','ix_registration','mp_admit','mp_marksheet','transfer_certificate','admission_slip','xi_registration','hs_admit_3rd','hs_admit_4th','hs_marksheet','hs_certificate','signature','obc_certificate','ph_certificate','xi_admission_slip','xi_marksheet','other','other_2','other_3'];
const DOCUMENT_LABELS: Record<string,string> = {photo:'Student Photo',father_photo:'Father Photo',mother_photo:'Mother Photo',visitor1_photo:'Visitor 1 Photo',visitor2_photo:'Visitor 2 Photo',birth_certificate:'Birth Certificate',aadhaar:'Aadhaar Card',father_aadhaar:'Father Aadhaar',mother_aadhaar:'Mother Aadhaar',father_voter:'Father Voter',mother_voter:'Mother Voter',bank_passbook:'Bank Book',ix_registration:'MP Registration',mp_admit:'MP Admit',mp_marksheet:'MP Marksheet',transfer_certificate:'T.C.',admission_slip:'Admission Slip',xi_registration:'HS Registration',hs_admit_3rd:'3rd Semester Admit',hs_admit_4th:'4th Semester Admit',hs_marksheet:'HS Result',hs_certificate:'HS Certificate',signature:'Signature',obc_certificate:'OBC Certificate',ph_certificate:'P.H. Certificate',xi_admission_slip:'HS Admission Slip',xi_marksheet:'HS Marksheet',other:'Other Document',other_2:'Other Document 2',other_3:'Other Document 3'};
const documentLabel = (doc: any) => DOCUMENT_LABELS[String(doc.document_type || '').toLowerCase()] || doc.document_title || doc.document_type || 'Document';
const guardianPopup = (title: string, message: string) => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') window.alert(`${title}

${message}`);
  else Alert.alert(title, message);
};
const resultImageUri = (title: string, headers: string[], rows: string[][]) => {
  const width = Math.max(760, headers.length * 92);
  const rowHeight = 34;
  const height = 80 + (rows.length + 1) * rowHeight;
  const cells = [headers, ...rows].map((row, r) => row.map((cell, c) => `<rect x="${c * (width / headers.length)}" y="${r * rowHeight + 58}" width="${width / headers.length}" height="${rowHeight}" fill="${r === 0 ? '#dbeafe' : '#ffffff'}" stroke="#94a3b8"/><text x="${c * (width / headers.length) + width / headers.length / 2}" y="${r * rowHeight + 80}" text-anchor="middle" font-family="Arial" font-size="13" font-weight="${r === 0 ? '700' : '400'}" fill="#172b4d">${xmlText(cell)}</text>`).join('')).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#ffffff"/><text x="${width / 2}" y="28" text-anchor="middle" font-family="Arial" font-size="18" font-weight="700" fill="#174f75">${xmlText(title)}</text>${cells}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
};


export default function Guardian() {
  const params = useLocalSearchParams<{tab?: string}>();
  const [tab, setTab] = useState<TabName>('home');
  const [prayerModal, setPrayerModal] = useState(false);
  const prayerSchedule = React.useMemo(() => getDaySchedule(new Date()), []);
  useEffect(() => { if (params.tab === 'result' || params.tab === 'notifications') setTab(params.tab as TabName); }, [params.tab]);
  useEffect(() => {
    if (tab === 'notifications' || tab === 'result') {
      void import('../lib/pushNotifications').then(m => m.clearNotificationBadge()).catch(() => {});
    }
  }, [tab]);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [noticeBlink, setNoticeBlink] = useState(true);
  const [viewedNoticeIds, setViewedNoticeIds] = useState<Record<string, boolean>>({});
  const [student, setStudent] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [childData, setChildData] = useState<any>(null);
  const [terminalResults, setTerminalResults] = useState<any[]>([]);
  const [publishedTerminalResults, setPublishedTerminalResults] = useState<any[]>([]);
  const [selectedTerminalResult, setSelectedTerminalResult] = useState<any>(null);
  const [terminalResultLoadingId, setTerminalResultLoadingId] = useState<number | null>(null);
  const [depositData, setDepositData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [monthlyFeeData, setMonthlyFeeData] = useState<any>(null);
  const [monthlyFeeLoading, setMonthlyFeeLoading] = useState(false);
  const [monthlyFeeError, setMonthlyFeeError] = useState('');

  const [showPasswordPanel, setShowPasswordPanel] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [showMpinPanel, setShowMpinPanel] = useState(false);
  const [mpinPassword, setMpinPassword] = useState('');
  const [mpin, setMpin] = useState('');
  const [confirmMpin, setConfirmMpin] = useState('');
  const [savingMpin, setSavingMpin] = useState(false);

  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [documentPreviews, setDocumentPreviews] = useState<Record<string,string>>({});
  const [selectedDocument, setSelectedDocument] = useState<any>(null);
  const [selectedDocumentUri, setSelectedDocumentUri] = useState('');
  const [documentZoom, setDocumentZoom] = useState(1);
  const documentPinchScale = useRef(new Animated.Value(1)).current;
  const documentBaseZoom = useRef(1);
  const documentPanX = useRef(new Animated.Value(0)).current;
  const documentPanY = useRef(new Animated.Value(0)).current;
  const documentBasePanX = useRef(0);
  const documentBasePanY = useRef(0);
  const mainScrollRef = useRef<any>(null);
  const [visitorEntries, setVisitorEntries] = useState<any[]>([]);
  const [visitHistory, setVisitHistory] = useState<any[]>([]);
  const [libraryLoans, setLibraryLoans] = useState<any[]>([]);
  useEffect(() => { const timer = setInterval(() => setNoticeBlink(value => !value), 700); return () => clearInterval(timer); }, []);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    try {
      const raw = localStorage.getItem('guardian_viewed_notice_ids');
      if (raw) setViewedNoticeIds(JSON.parse(raw) || {});
    } catch {
      setViewedNoticeIds({});
    }
  }, []);

  const markNoticeViewed = (noticeId: any) => {
    const id = String(noticeId);
    const next = { ...viewedNoticeIds, [id]: true };
    setViewedNoticeIds(next);
    if (Platform.OS === 'web') {
      try { localStorage.setItem('guardian_viewed_notice_ids', JSON.stringify(next)); } catch { /* storage may be unavailable */ }
    }
    setTab('notifications');
  };
  useEffect(() => {
    let cancelled = false;
    const loadPreviews = async () => {
      const docs = childData?.documents || [];
      if (!docs.length) { setDocumentPreviews({}); return; }
      // Native Image cannot display browser blob URLs. Native previews are
      // downloaded on demand by openGuardianDocument instead.
      if (Platform.OS !== 'web') { setDocumentPreviews({}); return; }
      const token = await getToken();
      const entries = await Promise.all(docs.map(async (doc: any) => {
        if (!doc.view_endpoint) return [String(doc.id), ''] as const;
        try { const response = await fetch(API_BASE + doc.view_endpoint, { headers: { Authorization: 'Bearer ' + token } }); if (!response.ok) return [String(doc.id), ''] as const; const blob = await response.blob(); return [String(doc.id), URL.createObjectURL(blob)] as const; } catch { return [String(doc.id), ''] as const; }
      }));
      if (!cancelled) setDocumentPreviews(Object.fromEntries(entries));
    };
    void loadPreviews();
    return () => { cancelled = true; };
  }, [childData]);

  const isTrustedPaymentUrl = (rawUrl: string): boolean => {
    try {
      const u = new URL(rawUrl);
      return (
        u.protocol === 'https:' &&
        (u.hostname === 'alameenmission.net' || u.hostname === 'www.alameenmission.net') &&
        u.pathname.startsWith('/fee_payment')
      );
    } catch {
      return false;
    }
  };

  const openMonthlyFeePayment = async () => {
    if (!student?.id && !student?.registration_no) {
      return Alert.alert('Fee Payment', 'Student information is not available.');
    }

    const fallbackUrl = student?.registration_no
      ? 'https://alameenmission.net/fee_payment/?reg=' + encodeURIComponent(String(student.registration_no).trim())
      : '';

    try {
      let paymentUrl = fallbackUrl;
      if (!paymentUrl && student?.id) {
        const result = await api('/api/guardians/student/' + student.id + '/fee-payment-link');
        paymentUrl =
          result?.payment_url ||
          (result?.payment_path ? API_BASE + result.payment_path : '') ||
          '';
      }
      if (!paymentUrl) {
        throw new Error('Fee payment link could not be created.');
      }
      if (!isTrustedPaymentUrl(paymentUrl)) {
        void api('/api/guardians/security-alert', {
          method: 'POST',
          body: JSON.stringify({
            blocked_url: paymentUrl,
            registration_no: student?.registration_no,
            student_id: student?.id,
            reason: 'Untrusted payment URL blocked on Guardian panel',
          }),
        }).catch(() => {});
        throw new Error('Security Alert: Blocked untrusted payment URL. Only official alameenmission.net links are allowed.');
      }
      if (Platform.OS === 'web') await Linking.openURL(paymentUrl);
      else await WebBrowser.openBrowserAsync(paymentUrl);
    } catch (e: any) {
      Alert.alert('Fee Payment', e.message || 'Unable to open the fee payment page.');
    }
  };

  const openFeeReceipt = async () => {
    if (!student?.id) {
      return Alert.alert('Fee Receipt', 'Student information is not available.');
    }

    try {
      const result = await api('/api/guardians/student/' + student.id + '/fee-receipt-link');
      if (!result?.receipt_path) {
        throw new Error('Fee receipt link could not be created.');
      }
      if (Platform.OS === 'web') await Linking.openURL(API_BASE + result.receipt_path);
      else await WebBrowser.openBrowserAsync(API_BASE + result.receipt_path);
    } catch (e: any) {
      Alert.alert('Fee Receipt', e.message || 'Unable to open the fee receipt page.');
    }
  };
  const loadMonthlyFeeDue = async (studentId: number) => {
    try {
      setMonthlyFeeLoading(true);
      setMonthlyFeeError('');

      const result = await api(
        `/api/guardians/student/${studentId}/monthly-fee-due`
      );

      setMonthlyFeeData(result);
    } catch (e: any) {
      setMonthlyFeeData(null);
      setMonthlyFeeError(e.message || 'Monthly Fee Due পাওয়া যাচ্ছে না।');
    } finally {
      setMonthlyFeeLoading(false);
    }
  };

  const openTerminalResult = async (examId: number) => {
    try {
      setTerminalResultLoadingId(examId);
      const result = await api(`/api/terminal-exams/published/${examId}`);
      setSelectedTerminalResult(result);
    } catch (e: any) {
      Alert.alert('Terminal Result', e.message || 'Unable to load terminal result.');
    } finally {
      setTerminalResultLoadingId(null);
    }
  };

  const loadDashboard = async () => {
    try {
      setLoading(true);

      const home = await api('/api/guardians/home');
      const firstStudent = home?.students?.[0];

      if (!firstStudent) {
        setStudent(null);
        return;
      }

      setStudent(firstStudent);
      const studentId = firstStudent.id;
      // Weekly marks are loaded through the guardian-scoped child endpoint below.
      // Do not fetch class-wide terminal result payloads into the guardian app.
      setTerminalResults([]);

      const [profileResult, childResult, depositResult, visitorEntriesResult, visitHistoryResult, libraryResult, terminalResult] = await Promise.allSettled([
        api(`/api/guardians/student/${studentId}/profile`),
        api(`/api/guardians/student/${studentId}`),
        api(`/api/guardians/student/${studentId}/deposit-fund`),
        api(`/api/guardians/student/${studentId}/visitor-entries`),
        api(`/api/guardians/student/${studentId}/visit-history`),
        api(`/api/guardians/student/${studentId}/library-loans`),
        api('/api/terminal-exams/published'),
      ]);

      setProfile(profileResult.status === 'fulfilled' ? profileResult.value : null);
      setChildData(childResult.status === 'fulfilled' ? childResult.value : null);
      setDepositData(depositResult.status === 'fulfilled' ? depositResult.value : null);
      setVisitorEntries(visitorEntriesResult.status === 'fulfilled' ? (visitorEntriesResult.value.entries || []) : []);
      setVisitHistory(visitHistoryResult.status === 'fulfilled' ? (visitHistoryResult.value.visits || []) : []);
      setLibraryLoans(libraryResult.status === 'fulfilled' ? (libraryResult.value.loans || []) : []);
      setPublishedTerminalResults(terminalResult.status === 'fulfilled' ? (terminalResult.value.exams || []) : []);

      const failed = [profileResult, childResult, depositResult, visitorEntriesResult, visitHistoryResult, libraryResult, terminalResult].find(
        (result) => result.status === 'rejected'
      );
      if (failed?.status === 'rejected') {
        Alert.alert('Some information could not be loaded', failed.reason?.message || 'Please try again.');
      }

      loadMonthlyFeeDue(studentId);
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Unable to load Guardian Dashboard');
    } finally {
      setLoading(false);
    }
  };

  const checkBiometricStatus = async () => {
    try {
      const enabled = await hasGuardianBiometricToken();
      setBiometricEnabled(enabled);
    } catch (e) {
      console.log('Biometric status check failed', e);
    }
  };

  useEffect(() => {
    loadDashboard();
    checkBiometricStatus();
  }, []);

  const getPhotoUrl = () => {
    const photo = profile?.student?.photo_url || student?.photo_url;

    if (!photo) return null;
    if (String(photo).startsWith('http')) return String(photo);

    return `${API_BASE}${photo}`;
  };

  const changePassword = async () => {
    if (!currentPassword) {
      guardianPopup('Required', 'Enter the current or temporary password.');
      return;
    }

    if (newPassword.length < 6) {
      guardianPopup('Invalid password', 'New password must be at least 6 characters.');
      return;
    }

    if (newPassword !== confirmPassword) {
      guardianPopup('Password mismatch', 'New password and re-entered password do not match.');
      return;
    }

    try {
      setChangingPassword(true);

      await api('/api/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
          confirm_password: confirmPassword,
        }),
      });

      guardianPopup('Success', 'Password changed successfully.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowPasswordPanel(false);
    } catch (e: any) {
      guardianPopup('Password change failed', e.message || 'The current or temporary password is incorrect.');
    } finally {
      setChangingPassword(false);
    }
  };

  const saveMpin = async () => {
    if (!mpinPassword) {
      guardianPopup('Required', 'Current Password লিখুন।');
      return;
    }

    if (!/^\d{6}$/.test(mpin)) {
      guardianPopup('Invalid mPIN', 'mPIN ঠিক 6 সংখ্যার হতে হবে।');
      return;
    }

    if (mpin !== confirmMpin) {
      guardianPopup('mPIN mismatch', 'mPIN এবং Confirm mPIN একই নয়।');
      return;
    }

    try {
      setSavingMpin(true);

      await api('/api/set-mpin', {
        method: 'POST',
        body: JSON.stringify({
          current_password: mpinPassword,
          mpin,
        }),
      });

      guardianPopup('Success', 'mPIN saved successfully.');
      setMpinPassword('');
      setMpin('');
      setConfirmMpin('');
      setShowMpinPanel(false);
    } catch (e: any) {
      guardianPopup('Error', e.message);
    } finally {
      setSavingMpin(false);
    }
  };

  const enableFingerprint = async () => {
    if (Platform.OS === 'web') {
      Alert.alert('Mobile Only', 'Fingerprint Login mobile app-এ ব্যবহার করুন।');
      return;
    }

    try {
      setBiometricBusy(true);

      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      if (!hasHardware) {
        Alert.alert('Not Available', 'এই ফোনে biometric hardware পাওয়া যায়নি।');
        return;
      }

      const enrolled = await LocalAuthentication.isEnrolledAsync();
      if (!enrolled) {
        Alert.alert(
          'Fingerprint Not Set',
          'আগে ফোনের Settings থেকে Fingerprint সেট করুন।'
        );
        return;
      }

      const authResult = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Enable Fingerprint Login',
        cancelLabel: 'Cancel',
        fallbackLabel: 'Use Phone Security',
      });

      if (!authResult.success) return;

      const result = await api('/api/biometric/register', {
        method: 'POST',
        body: JSON.stringify({
          device_name: 'Guardian Mobile',
        }),
      });

      if (!result.device_token) {
        throw new Error('Device token was not received.');
      }

      await saveGuardianBiometricToken(result.device_token);
      setBiometricEnabled(true);
      Alert.alert('Success', 'Fingerprint Login enabled successfully.');
    } catch (e: any) {
      Alert.alert('Fingerprint Error', e.message || 'Unable to enable Fingerprint Login');
    } finally {
      setBiometricBusy(false);
    }
  };

  const disableFingerprint = async () => {
    try {
      setBiometricBusy(true);
      const deviceToken = await getGuardianBiometricToken();

      if (deviceToken) {
        try {
          await api('/api/biometric/revoke', {
            method: 'POST',
            body: JSON.stringify({
              device_token: deviceToken,
            }),
          });
        } catch (e) {
          console.log('Server revoke failed', e);
        }
      }

      await clearGuardianBiometricToken();
      setBiometricEnabled(false);
      Alert.alert('Disabled', 'Fingerprint Login disabled.');
    } finally {
      setBiometricBusy(false);
    }
  };

  const openGuardianDocument = async (doc: any, download = false, print = false) => {
    if (Platform.OS !== 'web') {
      try {
        let uri = documentPreviews[String(doc.id)] || '';
        // Always fetch a fresh, authenticated file for downloads. A preview
        // URI may be a browser blob URL and cannot be shared by Android.
        if (download) uri = '';
        if (!uri) {
          const token = await getToken();
          const endpoint = doc.view_endpoint;
          if (!endpoint) throw new Error('Document preview is unavailable.');
          const titleName = String(doc.document_title || doc.document_type || 'document').replace(/[^a-z0-9._-]+/gi, '_');
          const extension = /\.[a-z0-9]{2,5}$/i.test(titleName) ? '' : (String(doc.mime_type || '').includes('pdf') ? '.pdf' : '.jpg');
          const target = `${(FileSystem as any).cacheDirectory || ''}guardian-${doc.id}-${Date.now()}-${titleName}${extension}`;
          const result = await FileSystem.downloadAsync(API_BASE + endpoint, target, { headers: { Authorization: 'Bearer ' + token } });
          if (result.status < 200 || result.status >= 300) throw new Error('Document could not be opened.');
          uri = result.uri;
          if (download) {
            const saf = (FileSystem as any).StorageAccessFramework;
            if (saf?.requestDirectoryPermissionsAsync) {
              const picked = await saf.requestDirectoryPermissionsAsync();
              if (picked.granted) {
                const name = `${titleName}${extension}`;
                const target = await saf.createFileAsync(picked.directoryUri, name, doc.mime_type || 'application/octet-stream');
                const base64 = await FileSystem.readAsStringAsync(uri, { encoding: (FileSystem as any).EncodingType?.Base64 || 'base64' });
                await FileSystem.writeAsStringAsync(target, base64, { encoding: (FileSystem as any).EncodingType?.Base64 || 'base64' });
                Alert.alert('Download complete', 'File saved to the selected mobile folder.');
                return;
              }
            }
            if (String(doc.mime_type || '').startsWith('image/')) {
              const MediaLibrary = require('expo-media-library');
              const permission = await MediaLibrary.requestPermissionsAsync();
              if (permission.granted) {
                await MediaLibrary.saveToLibraryAsync(uri);
                Alert.alert('Download complete', 'Document saved to the phone gallery.');
                return;
              }
            }
            const canShare = await Sharing.isAvailableAsync();
            if (!canShare) throw new Error('This device cannot save or share downloaded documents.');
            await Sharing.shareAsync(uri, {
              dialogTitle: 'Save or share document',
              mimeType: doc.mime_type || 'application/octet-stream',
              UTI: doc.mime_type || 'public.data',
            });
            return;
          }
          setDocumentPreviews(current => ({ ...current, [String(doc.id)]: uri }));
        } else if (download) {
          const canShare = await Sharing.isAvailableAsync();
          if (!canShare) throw new Error('This device cannot save or share downloaded documents.');
          await Sharing.shareAsync(uri, { dialogTitle: 'Save or share document', mimeType: doc.mime_type || 'application/octet-stream', UTI: doc.mime_type || 'public.data' });
          return;
        }
        setSelectedDocument(doc);
        setSelectedDocumentUri(uri);
        documentBaseZoom.current = 1;
        setDocumentZoom(1);
        documentPinchScale.setValue(1);
        documentBasePanX.current = 0; documentBasePanY.current = 0;
        documentPanX.setValue(0); documentPanY.setValue(0);
      } catch (error: any) {
        Alert.alert('Document', error.message || 'Document could not be opened.');
      }
      return;
    }
    let opened: any = null;
    try {
      if (!download) opened = window.open('about:blank', '_blank');
      if (!download && !opened) throw new Error('Please allow pop-ups for this site and try again.');
      const token = await getToken();
      const endpoint = download ? doc.download_endpoint : doc.view_endpoint;
      if (!endpoint) throw new Error('Download is not allowed for this document.');
      const response = await fetch(API_BASE + endpoint, { headers: { Authorization: 'Bearer ' + token } });
      if (!response.ok) throw new Error('Document could not be opened.');
      const receivedBlob = await response.blob();
      const bytes = new Uint8Array(await receivedBlob.slice(0, 16).arrayBuffer());
      const signature = Array.from(bytes.slice(0, 5), byte => String.fromCharCode(byte)).join('');
      const detectedType = signature === '%PDF-' ? 'application/pdf'
        : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg'
        : bytes[0] === 0x89 && signature.slice(1, 4) === 'PNG' ? 'image/png'
        : signature.startsWith('GIF8') ? 'image/gif'
        : signature.startsWith('RIFF') && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP' ? 'image/webp'
        : receivedBlob.type;
      const blob = receivedBlob.slice(0, receivedBlob.size, detectedType);
      const url = URL.createObjectURL(blob);
      if (download) {
        const link = window.document.createElement('a');
        link.href = url; link.download = doc.document_title || doc.document_type || 'document';
        window.document.body.appendChild(link); link.click(); link.remove();
      } else if (opened && print) {
        const page = opened.document;
        page.title = 'Print Document';
        page.body.style.margin = '0';
        const button = page.createElement('button');
        button.textContent = 'Print';
        button.style.cssText = 'padding:12px 24px;margin:12px;cursor:pointer';
        const image = blob.type.startsWith('image/');
        const preview = page.createElement(image ? 'img' : 'iframe');
        preview.src = url;
        preview.style.cssText = image
          ? 'display:block;max-width:100%;height:auto;margin:auto'
          : 'width:100%;height:90vh;border:0';
        const printDocument = () => {
          try {
            if (image) { opened.focus(); opened.print(); }
            else { preview.contentWindow?.focus(); preview.contentWindow?.print(); }
          } catch {
            opened.location.href = url;
          }
        };
        button.onclick = printDocument;
        preview.onload = () => setTimeout(printDocument, 500);
        const style = page.createElement('style');
        style.textContent = '@media print { button { display:none } img { max-width:100%;max-height:95vh;object-fit:contain } }';
        page.head.appendChild(style);
        page.body.append(button, preview);
      } else if (opened) opened.location.href = url;
      // Keep the file available while its preview or print dialog is open.
      if (opened) {
        const cleanup = setInterval(() => {
          if (opened.closed) { clearInterval(cleanup); URL.revokeObjectURL(url); }
        }, 1000);
      } else setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (error: any) {
      if (opened) opened.close();
      window.alert(error.message || 'Document action failed.');
    }
  };

  const logout = async () => {
    try { await api('/api/logout', { method: 'POST' }); } catch {}
    await clearSession();
    router.replace('/');
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.loadingPage}>
        <Text>Loading...</Text>
      </SafeAreaView>
    );
  }

  if (!student) {
    return (
      <SafeAreaView style={styles.loadingPage}>
        <Text>No Student linked with this account.</Text>
      </SafeAreaView>
    );
  }

  const s = { ...student, ...childData?.student, ...profile?.student };
  const netBalance = Number(depositData?.summary?.net_balance || 0);
  const recentFundItems = [
    ...(depositData?.transactions || []).map((item: any) => ({ ...item, itemType: 'transaction', sortDate: String(item.transaction_date || item.created_at || '') })),
    ...(depositData?.sdf_dues || []).map((item: any) => ({ ...item, itemType: 'due', sortDate: String(item.due_date || item.created_at || '') })),
  ].sort((a: any, b: any) => String(b.sortDate).localeCompare(String(a.sortDate))).slice(0, 10);
  const notices = childData?.notices || [];
  const marks = terminalResults.length ? terminalResults : (childData?.marks || []);
  const documents = [...(childData?.documents || [])].sort((a: any, b: any) => {
    const ai = DOCUMENT_ORDER.indexOf(String(a.document_type || '').toLowerCase());
    const bi = DOCUMENT_ORDER.indexOf(String(b.document_type || '').toLowerCase());
    return (ai < 0 ? DOCUMENT_ORDER.length : ai) - (bi < 0 ? DOCUMENT_ORDER.length : bi);
  });
  const gatePasses = (childData?.gate_passes || []).filter((pass: any) => String(pass.status || '').toLowerCase() !== 'cancelled');
  const activeVisitNotices = notices.filter((notice: any) => String(notice.notice_type || '').toLowerCase() === 'visit' && !/cancelled|canceled/i.test(String(notice.notice_text || notice.message || '')));
  const photoUrl = getPhotoUrl();


  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.brandHeader}>
        <Image
          source={require('../../assets/images/al-ameen-logo.jpg')}
          style={styles.brandLogo}
          resizeMode="contain"
          accessibilityLabel="Al-Ameen Mission Academy Memari logo"
        />
        <View style={{ flex: 1 }}>
          <Text style={styles.brandName}>Al-Ameen Mission Academy Memari</Text>
          <Text style={styles.phoneContact}>{'\u260E'} 7479020073  |  {'\u260E'} 7479020091</Text>
        </View>
        <TouchableOpacity style={styles.prayerHeaderBtn} onPress={() => setPrayerModal(true)}>
          <Text style={styles.prayerHeaderBtnIcon}>🕌</Text>
          <Text style={styles.prayerHeaderBtnText}>নামাজ</Text>
        </TouchableOpacity>
      </View>
      {/* STUDENT HEADER */}
      <View style={styles.studentHeader}>
        {photoUrl ? (
          <Image source={{ uri: photoUrl }} style={styles.photo} />
        ) : (
          <View style={styles.photoPlaceholder}>
            <Text style={styles.photoText}>{String(s?.student_name || 'S').trim().charAt(0).toUpperCase()}</Text>
          </View>
        )}

        <View style={{ flex: 1 }}>
          <Text style={styles.studentName}>{s?.student_name || '-'}</Text>
          <Text style={styles.studentMeta}>
            Reg: {s?.registration_no || '-'} | Class: {s?.class_name || '-'}
          </Text>
        </View>
      </View>

      {/* MAIN TABS */}
      <View style={styles.menuWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator
          style={styles.tabBar}
          contentContainerStyle={styles.tabContent}
        >
          <Tab title="Home" active={tab === 'home'} onPress={() => { setTab('home'); setShowMoreMenu(false); }} />
          <Tab title="Result" active={tab === 'result'} onPress={() => { setTab('result'); setShowMoreMenu(false); }} />
          <Tab title="Library" active={tab === 'library'} onPress={() => { setTab('library'); setShowMoreMenu(false); }} />
          <Tab title="Gate Pass" active={tab === 'gatepass'} onPress={() => { setTab('gatepass'); setShowMoreMenu(false); }} />
          <TouchableOpacity
            style={[styles.tab, showMoreMenu && styles.tabActive]}
            onPress={() => setShowMoreMenu(value => !value)}
            activeOpacity={0.8}
          >
            <Text style={[styles.tabText, showMoreMenu && styles.tabTextActive]}>More...</Text>
          </TouchableOpacity>
        </ScrollView>
        <Modal visible={showMoreMenu} transparent animationType="fade" onRequestClose={() => setShowMoreMenu(false)}>
          <Pressable style={styles.moreModalBackdrop} onPress={() => setShowMoreMenu(false)}>
            <View style={styles.moreModal} onStartShouldSetResponder={() => true}>
              <View style={styles.moreModalHeader}>
                <Text style={styles.moreModalTitle}>More Menu</Text>
                <TouchableOpacity onPress={() => setShowMoreMenu(false)}><Text style={styles.moreModalClose}>X</Text></TouchableOpacity>
              </View>
              <Pressable style={[styles.moreModalItem, { backgroundColor: '#f0fdf4', borderColor: '#86efac' }]} onPress={() => { setShowMoreMenu(false); setPrayerModal(true); }}>
                <Text style={[styles.moreModalItemText, { color: '#166534', fontWeight: '800' }]}>🕌 নামাজের সময়সূচি (হানাফী)</Text>
              </Pressable>
              {[
                ['Visit Permission', 'visits'],
                ['Student Details', 'details'],
                ['Documents', 'documents'],
                ['Notifications', 'notifications'],
                ['Settings', 'settings'],
              ].map(([label, target]) => (
                <Pressable key={target} style={styles.moreModalItem} onPress={() => { setTab(target as TabName); setShowMoreMenu(false); }}>
                  <Text style={styles.moreModalItemText}>{label}</Text>
                </Pressable>
              ))}
              <Pressable style={[styles.moreModalItem, styles.moreModalLogout]} onPress={logout}>
                <Text style={[styles.moreModalItemText, styles.moreModalLogoutText]}>Logout</Text>
              </Pressable>
            </View>
          </Pressable>
        </Modal>
      </View>

      <ScrollView
        ref={mainScrollRef}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* HOME */}
        {tab === 'home' && (
          <>
            <Text style={styles.heading}>Latest Notifications</Text>
            {notices.length === 0 ? (
              <Card><Muted>No new notification.</Muted></Card>
            ) : <Card compact><View style={styles.latestNoticeContainer}>{notices.slice(0, 2).map((notice: any, index: number) => {
              const published = new Date(notice.published_at || notice.created_at || '').getTime();
              const noticeKey = notice.id || index;
              const isNew = Number.isFinite(published) && published > 0 && Date.now() - published <= 72 * 60 * 60 * 1000 && !viewedNoticeIds[String(noticeKey)];
              return <TouchableOpacity key={`home-notice-touch-${noticeKey}`} onPress={() => markNoticeViewed(noticeKey)} activeOpacity={0.8}><Card compact>
                <View style={styles.dashboardNoticeRow}>
                  <Text numberOfLines={1} ellipsizeMode="tail" style={styles.dashboardNoticeText}>{String(notice.title || notice.notice_title || 'Notice').replace(/[^\x20-\x7E]/g, '-')}{(notice.notice_text || notice.message) ? ' - ' + String(notice.notice_text || notice.message).replace(/[^\x20-\x7E]/g, '-') : ''}</Text>
                  {isNew && <Text style={[styles.newBadge, !noticeBlink && styles.newBadgeHidden]}>NEW</Text>}
                </View>
              </Card></TouchableOpacity>;
            })}</View></Card>}

            {/* MONTHLY FEES */}
            <Text style={styles.heading}>Monthly Fees</Text>

            <Card tone="fees">
              <Text style={[styles.settingsHelp, { fontWeight: '700', marginBottom: 12 }]}>
                Your payment details will be updated within 1-3 working days after the payment successfully done.
              </Text>
              {monthlyFeeLoading ? (
                <Text style={styles.settingsHelp}>Checking Monthly Fee Due...</Text>
              ) : monthlyFeeError ? (
                <Text style={styles.errorText}>{monthlyFeeError}</Text>
              ) : monthlyFeeData ? (
                <>
                  {monthlyFeeData?.monthly_dues?.length > 0 ? (
                    monthlyFeeData.monthly_dues.map((item: any, index: number) => (
                      <View key={index} style={styles.row}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.label}>{item.month_year}</Text>
                          {!!item.description && (
                            <Text style={styles.feeDescription}>{item.description}</Text>
                          )}
                        </View>

                        <Text style={[styles.value, styles.monthlyDueAmount]}>
                          Rs. {Number(item.amount || 0).toFixed(2)}
                        </Text>
                      </View>
                    ))
                  ) : (
                    <Text style={styles.noDueText}>No Monthly Fee Due</Text>
                  )}

                  <View style={styles.totalDueBox}>
                    <View style={styles.row}>
                      <Text style={styles.totalDueLabel}>Total Due</Text>
                      <Text
                        style={[
                          styles.totalDueValue,
                          Number(monthlyFeeData?.total_due || 0) > 0
                            ? styles.negative
                            : styles.positive,
                        ]}
                      >
                        Rs. {Number(monthlyFeeData?.total_due || 0).toFixed(2)}
                      </Text>
                    </View>
                  </View>
                </>
              ) : null}


              <TouchableOpacity
                style={styles.primaryLink}
                onPress={openMonthlyFeePayment}
              >
                <Text style={styles.primaryLinkText}>Pay Monthly Fees</Text>
              </TouchableOpacity>

              <View
                style={{
                  backgroundColor: '#f0fdf4',
                  borderColor: '#bbf7d0',
                  borderWidth: 1,
                  borderRadius: 8,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  marginBottom: 10,
                }}
              >
                <Text style={{ fontSize: 12, color: '#166534', fontWeight: '700', lineHeight: 17 }}>
                  🔒 নিরাপত্তা নির্দেশনা: পেমেন্ট করার আগে ব্রাউজারের লিংক অবশ্যই{' '}
                  <Text style={{ fontWeight: '900' }}>https://alameenmission.net</Text> এবং স্টুডেন্টের নাম ও Reg No. ({student.registration_no}) মিলিয়ে নিন।{'\n'}
                  🏦 <Text style={{ fontWeight: '900' }}>Banking name: ALAMEEN MISSION TRUST</Text> দেখাবে — এটি নিশ্চিত হয়ে পেমেন্ট করুন।
                </Text>
              </View>

              <TouchableOpacity
                style={styles.secondaryLink}
                onPress={openFeeReceipt}
              >
                <Text style={styles.secondaryLinkText}>Download Fee Receipt</Text>
              </TouchableOpacity>
              <Button
                title={monthlyFeeLoading ? 'Checking...' : 'Refresh Monthly Due'}
                onPress={() => loadMonthlyFeeDue(student.id)}
              />

            </Card>

            {/* DEPOSIT FUND */}
            <Text style={styles.heading}>Student Deposit Fund</Text>

            <View style={styles.fundBalanceBox}>
              <Text style={styles.fundLabel}>Current Fund Balance</Text>

              <Text
                style={[
                  styles.fundAmount,
                  netBalance > 0
                    ? styles.positive
                    : netBalance < 0
                    ? styles.negative
                    : styles.zero,
                ]}
              >
                {depositData
                  ? `${netBalance > 0 ? '+ ' : netBalance < 0 ? '- ' : ''}Rs. ${Math.abs(netBalance).toFixed(2)}`
                  : 'তথ্য পাওয়া যায়নি'}
              </Text>

              <Text style={styles.fundStatus}>
                {!depositData ? 'Fund-এর তথ্য লোড করা যায়নি' : netBalance > 0
                  ? 'Fund-এ টাকা জমা আছে'
                  : netBalance < 0
                  ? 'Fund-এ Due / ঘাটতি আছে'
                  : 'Fund Balance Zero'}
              </Text>
            </View>

            <Text style={styles.subHeading}>Recent Transactions</Text>

            {!recentFundItems.length ? (
              <Card>
                <Muted>{depositData ? 'No transaction yet.' : 'Transaction information unavailable.'}</Muted>
              </Card>
            ) : (
              recentFundItems.map((item: any) => (
                <View key={`${item.itemType}-${item.id}`} style={styles.transactionCard}>
                  <View style={styles.transactionTop}>
                    <Text style={styles.transactionDetails}>
                      {item.itemType === 'due'
                        ? item.due_title || 'SDF Due'
                        : item.details ||
                          (item.transaction_type === 'deposit' ? 'Deposit' : 'Expense')}
                    </Text>

                    <Text
                      style={[
                        styles.transactionAmount,
                        item.itemType === 'due' || item.transaction_type !== 'deposit'
                          ? styles.negative
                          : styles.positive,
                      ]}
                    >
                      {item.itemType === 'due' || item.transaction_type !== 'deposit' ? '- ' : '+ '}Rs.
                      {Number(item.amount || 0).toFixed(2)}
                    </Text>
                  </View>

                  <Text style={styles.dateText}>
                    {String(item.itemType === 'due' ? item.due_date : item.transaction_date || '').slice(0, 10)}
                  </Text>
                </View>
              ))
            )}
          </>
        )}

        {/* RESULT */}
        {tab === 'notifications' && (
          <>
            <Text style={styles.heading}>Notifications</Text>
            {notices.length === 0 ? (
              <Card tone="notice"><Muted>No new notification.</Muted></Card>
            ) : notices.map((notice: any, index: number) => (
              <Card key={notice.id || index} tone="notice">
                <Text style={styles.noticeTitle}>{notice.title || notice.notice_title || 'Notice'}</Text>
                {!!(notice.notice_text || notice.message || notice.content || notice.description) && (
                  <Text style={styles.noticeText}>{notice.notice_text || notice.message || notice.content || notice.description}</Text>
                )}
                {!!notice.attachment_url && (
                  String(notice.attachment_url).startsWith('terminal://exam/') ? (
                    <TouchableOpacity
                      style={{
                        marginTop: 10,
                        paddingVertical: 9,
                        paddingHorizontal: 16,
                        backgroundColor: '#1d4ed8',
                        borderRadius: 8,
                        alignSelf: 'flex-start',
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                      }}
                      onPress={() => {
                        const examId = Number(String(notice.attachment_url).replace('terminal://exam/', ''));
                        setTab('result');
                        if (examId) openTerminalResult(examId);
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 13 }}>
                        {terminalResultLoadingId === Number(String(notice.attachment_url).replace('terminal://exam/', '')) ? 'Loading Result...' : '📊 View Published Result'}
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity onPress={() => { const uri = /^https?:\/\//i.test(String(notice.attachment_url)) ? String(notice.attachment_url) : API_BASE + String(notice.attachment_url); setSelectedDocument({ document_title: notice.title || 'Notice attachment' }); setSelectedDocumentUri(uri); documentBaseZoom.current = 1; setDocumentZoom(1); documentPinchScale.setValue(1); }} activeOpacity={0.85}>
                      <Image
                        source={{ uri: /^https?:\/\//i.test(String(notice.attachment_url)) ? String(notice.attachment_url) : API_BASE + String(notice.attachment_url) }}
                        style={styles.noticeAttachment}
                        resizeMode="contain"
                        accessibilityLabel="Notice attachment"
                      />
                    </TouchableOpacity>
                  )
                )}
                {notice.notice_type !== 'gate_pass' && !!(notice.published_at || notice.created_at) && (
                  <Text style={styles.dateText}>{String(notice.published_at || notice.created_at).slice(0, 10)}</Text>
                )}
              </Card>
            ))}
          </>
        )}

        {tab === 'result' && (
          <>
            <Text style={styles.heading}>Published Result</Text>

            <View style={{ flexDirection: 'column-reverse' }}>
            <View>
            <Text style={styles.settingsHelp}>Terminal Exam Results</Text>
            {selectedTerminalResult ? (
              <Card>
                <TouchableOpacity onPress={() => setSelectedTerminalResult(null)}>
                  <Text style={styles.link}>← Back to results</Text>
                </TouchableOpacity>
                <Text style={styles.previewLabel}>Result Preview</Text>
                <Text style={styles.noticeTitle}>{selectedTerminalResult.exam?.exam_name || 'Terminal Exam'} - {selectedTerminalResult.exam?.class_name}</Text>
                <Text style={styles.noticeText}>Published {String(selectedTerminalResult.exam?.published_at || '').slice(0, 10)}</Text>
                {(() => {
                  const own = (selectedTerminalResult.students || []).find((item: any) => Number(item.id) === Number(student?.id));
                  const subjects = selectedTerminalResult.subjects || [];
                  const students = selectedTerminalResult.students || [];
                  const totalFor = (item: any) => subjects.reduce((sum: number, subject: any) => sum + (Number(item?.marks?.[subject.id]) || 0), 0);
                  const ownTotal = totalFor(own);
                  const rank = own ? 1 + students.filter((item: any) => totalFor(item) > ownTotal).length : '-';
                  const hasOral = subjects.some((subject: any) => Number(subject.oral_marks || 0) > 0);

                  const getHighestForSubject = (subject: any) => {
                    if (subject.highest_marks != null && subject.highest_marks !== '') {
                      const n = Number(subject.highest_marks);
                      if (!isNaN(n)) return n % 1 === 0 ? String(n) : n.toFixed(2);
                    }
                    let max: number | null = null;
                    for (const st of students) {
                      const val = st?.marks?.[subject.id];
                      if (val !== undefined && val !== null && val !== 'Absent') {
                        const num = Number(val);
                        if (!isNaN(num) && (max === null || num > max)) {
                          max = num;
                        }
                      }
                    }
                    return max !== null ? (max % 1 === 0 ? String(max) : max.toFixed(2)) : '-';
                  };

                  const tableHeaders = ['Subject', 'FM', 'HM', ...(hasOral ? ['OR/PR FM', 'OR/PR MO'] : []), 'Total', '%'];

                  return (
                    <ScrollView horizontal showsHorizontalScrollIndicator>
                      <View style={styles.terminalResultTable}>
                        <View style={[styles.weeklyRow, styles.weeklyHeader]}>
                          {tableHeaders.map(label => (
                            <Text key={label} style={[styles.weeklyCell, styles.terminalResultCell]}>{label}</Text>
                          ))}
                        </View>
                        {subjects.map((subject: any, index: number) => {
                          const value = own?.marks?.[subject.id];
                          const oral = own?.oral_obtained?.[subject.id];
                          const total = value === 'Absent' || value == null ? null : Number(value);
                          const percentage = total == null || !Number(subject.full_marks) ? '-' : `${((total / Number(subject.full_marks)) * 100).toFixed(2)}%`;
                          const highestMarks = getHighestForSubject(subject);
                          const fmNum = Number(subject.full_marks);
                          const formattedFm = !isNaN(fmNum) ? (fmNum % 1 === 0 ? String(fmNum) : fmNum.toFixed(2)) : (subject.full_marks ?? '-');

                          return (
                            <View key={subject.id} style={[styles.weeklyRow, index % 2 === 0 && styles.resultAltRow]}>
                              <Text style={[styles.weeklyCell, styles.terminalResultCell, { fontWeight: '700' }]}>{subject.subject_name}</Text>
                              <Text style={[styles.weeklyCell, styles.terminalResultCell]}>{formattedFm}</Text>
                              <Text style={[styles.weeklyCell, styles.terminalResultCell, { fontWeight: '700', color: '#15803d' }]}>{highestMarks}</Text>
                              {hasOral && <Text style={[styles.weeklyCell, styles.terminalResultCell]}>{subject.oral_marks ?? '-'}</Text>}
                              {hasOral && <Text style={[styles.weeklyCell, styles.terminalResultCell]}>{oral ?? '-'}</Text>}
                              <Text style={[styles.weeklyCell, styles.terminalResultCell, { fontWeight: '700', color: '#1e3a8a' }]}>{total ?? 'Absent'}</Text>
                              <Text style={[styles.weeklyCell, styles.terminalResultCell]}>{percentage}</Text>
                            </View>
                          );
                        })}
                        <Text style={styles.overallResultSummary}>
                          Overall Total: {ownTotal}  |  Overall Percentage: {subjects.reduce((sum: number, subject: any) => sum + Number(subject.full_marks || 0), 0) ? `${((ownTotal / subjects.reduce((sum: number, subject: any) => sum + Number(subject.full_marks || 0), 0)) * 100).toFixed(2)}%` : '-'}  |  Overall Rank: {rank !== '-' && students.length > 0 ? `${rank} / ${students.length}` : rank}
                        </Text>
                      </View>
                    </ScrollView>
                  );
                })()}
              </Card>
            ) : publishedTerminalResults.length === 0 ? (
              <Card><Muted>No published terminal result available.</Muted></Card>
            ) : (
              <ScrollView style={styles.terminalResultsContainer} nestedScrollEnabled>
                {[...publishedTerminalResults].sort((a: any, b: any) => String(b.published_at || '').localeCompare(String(a.published_at || '')) || Number(b.id) - Number(a.id)).map((exam: any) => (
                  <TouchableOpacity key={'guardian-terminal-result-' + exam.id} onPress={() => openTerminalResult(exam.id)} disabled={terminalResultLoadingId !== null} style={styles.card}>
                    <Text style={styles.noticeTitle}>{exam.exam_name || 'Terminal Exam'} - {exam.class_name}</Text>
                    <Text style={styles.noticeText}>{exam.subject_count || 0} subjects - Published {String(exam.published_at || '').slice(0, 10)}</Text>
                    <Text style={styles.link}>{terminalResultLoadingId === Number(exam.id) ? 'Loading...' : 'View terminal result'}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            </View>

            <View>
            <Text style={styles.settingsHelp}>Weekly Test Marks</Text>

            {marks.length === 0 ? (
              <Card>
                <Muted>No published result available.</Muted>
              </Card>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator persistentScrollbar>
                <View style={styles.weeklyTable}>
                  <Text style={styles.previewLabel}>Result Preview</Text>
                  <View style={[styles.weeklyRow, styles.weeklyHeader]}>
                    <Text style={[styles.weeklyCell, styles.weeklySl]}>Sl</Text>
                    <Text style={[styles.weeklyCell, styles.weeklyDate]}>Date</Text>
                    <Text style={[styles.weeklyCell, styles.weeklySubject]}>Sub</Text>
                    <Text style={styles.weeklyCell}>FM</Text>
                    <Text style={styles.weeklyCell}>HM</Text>
                    <Text style={styles.weeklyCell}>MO</Text>
                    <Text style={styles.weeklyCell}>Rank</Text>
                  </View>
                  {marks.map((mark: any, index: number) => (
                    <View key={mark.id || `${mark.exam_id}-${mark.subject_id}-${index}`} style={[styles.weeklyRow, index % 2 === 0 && styles.resultAltRow]}>
                      <Text style={[styles.weeklyCell, styles.weeklySl]}>{index + 1}</Text>
                      <Text style={[styles.weeklyCell, styles.weeklyDate]}>{String(mark.exam_date || '').slice(0, 10).split('-').reverse().join('-') || '-'}</Text>
                      <Text style={[styles.weeklyCell, styles.weeklySubject]}>{mark.subject_name || '-'}</Text>
                      <Text style={styles.weeklyCell}>{mark.full_marks ?? '-'}</Text>
                      <Text style={styles.weeklyCell}>{mark.highest_marks ?? '-'}</Text>
                      <Text style={styles.weeklyCell}>{mark.obtained_marks ?? 'Absent'}</Text>
                      <Text style={styles.weeklyCell}>{mark.obtained_marks == null ? '-' : `${mark.mark_rank}/${mark.ranked_count}`}</Text>
                    </View>
                  ))}
                </View>
              </ScrollView>
            )}
            </View>
            </View>
          </>
        )}

        {/* STUDENT DETAILS */}
        {tab === 'gatepass' && (
          <>
            <Text style={styles.heading}>Gate Pass Records</Text>
            {gatePasses.length===0?<Card><Muted>No Gate Pass record found.</Muted></Card>:<ScrollView horizontal showsHorizontalScrollIndicator persistentScrollbar><View style={styles.gateHistoryTable}>
              <View style={[styles.gateHistoryRow,styles.gateHistoryHeader]}>{['Gate pass token','Status','Departure date/time','Approved returned date','Actual return time','Delay / status'].map((label,index)=><Text key={label} style={[styles.gateHistoryCell, index===0&&styles.gateTokenCell, index===1&&styles.gateStatusCell, index===5&&styles.gateDelayCell]}>{label}</Text>)}</View>
              {gatePasses.map((pass:any,index:number)=>{const status=pass.status==='draft'?'Ready to Print':pass.status==='pending'?'Outside / Return Pending':pass.status==='returned'?'Returned':'Cancelled'; const departure=pass.departure_text||String(pass.departure_at||'').slice(0,16).replace('T',' '); const returnDate=pass.return_text||String(pass.expected_return_at||'').slice(0,16).replace('T',' ')||'-'; const delay=`${pass.return_delay_note||''}${pass.return_delay_days>0?` (${pass.return_delay_days} day${pass.return_delay_days===1?'':'s'} late)`:''}`.trim()||'-'; return <View key={pass.id} style={[styles.gateHistoryRow,index%2===1&&styles.gateHistoryAltRow]}><Text style={[styles.gateHistoryCell,styles.gateTokenCell,styles.gateHistoryStrong]}>{pass.token_no}</Text><Text style={[styles.gateHistoryCell,styles.gateStatusCell,pass.status==='returned'&&styles.gateReturned,pass.status==='cancelled'&&styles.gateCancelled]}>{status}</Text><Text style={styles.gateHistoryCell}>{departure}</Text><Text style={styles.gateHistoryCell}>{returnDate}</Text><Text style={styles.gateHistoryCell}>{pass.returned_text||'Not returned yet'}</Text><Text style={[styles.gateHistoryCell,styles.gateDelayCell]}>{delay}</Text></View>})}
            </View></ScrollView>}
          </>
        )}

        {tab === 'visits' && (
          <>
            <Text style={styles.heading}>Visiting Day Permission</Text>
            {activeVisitNotices.length === 0 ? (
              <Card tone="notice"><Muted>No visiting day permission notification.</Muted></Card>
            ) : activeVisitNotices.map((notice: any, index: number) => (
              <Card key={notice.id || index} tone="notice">
                <Text style={styles.noticeTitle}>{notice.title || 'Visit Permission Approved'}</Text>
                <Text style={styles.noticeText}>{notice.notice_text || notice.message || ''}</Text>
                <Text style={styles.dateText}>{String(notice.published_at || notice.created_at || '').slice(0, 16).replace('T', ' ')}</Text>
              </Card>
            ))}
            <Text style={styles.heading}>Permission History</Text>
            {visitHistory.length === 0 ? (
              <Card><Muted>No visit permission history found.</Muted></Card>
            ) : <ScrollView horizontal showsHorizontalScrollIndicator persistentScrollbar><View style={styles.visitHistoryTable}>
              <View style={[styles.visitHistoryRow, styles.visitHistoryHeader]}>{['Visitor','Status','Permission date/time','Duration','Entry','Completed'].map(label => <Text key={label} style={styles.visitHistoryCell}>{label}</Text>)}</View>
              {visitHistory.map((visit: any, index: number) => <View key={`visit-history-${visit.id}`} style={[styles.visitHistoryRow,index%2===1&&styles.visitHistoryAltRow]}>
                <Text style={[styles.visitHistoryCell,styles.visitHistoryStrong]}>{visit.visitor_name} ({visit.visitor_relation})</Text>
                <Text style={styles.visitHistoryCell}>{visit.status === 'completed' ? 'Completed' : 'Approved'}</Text>
                <Text style={styles.visitHistoryCell}>{visit.visit_text || '-'}</Text>
                <Text style={styles.visitHistoryCell}>{visit.duration_minutes} minutes</Text>
                <Text style={styles.visitHistoryCell}>{visit.entered_text || 'Not recorded'}{visit.entry_mode ? ` - ${visit.entry_mode === 'with_permission' ? 'With Permission' : 'Without Permission'}` : ''}</Text>
                <Text style={styles.visitHistoryCell}>{visit.completed_text || 'Not completed'}</Text>
              </View>)}
            </View></ScrollView>}
            <Text style={styles.heading}>Visitor Entry Records</Text>
            {visitorEntries.length === 0 ? (
              <Card><Muted>No visitor entry recorded.</Muted></Card>
            ) : visitorEntries.map((entry: any) => (
              <Card key={`visitor-entry-${entry.id}`}>
                <Text style={styles.noticeTitle}>{entry.visitor_name} ({entry.visitor_relation})</Text>
                <Text style={styles.noticeText}>{entry.entry_mode === 'with_permission' ? 'With Permission' : 'Without Permission'}</Text>
                <Text style={styles.dateText}>{new Date(entry.entered_at).toLocaleString()} � {entry.is_active ? 'Active' : 'Inactive'}</Text>
              </Card>
            ))}
          </>
        )}

        {tab === 'details' && (
          <>
            <Text style={styles.heading}>Student Details</Text>

            <Card>
              <Info label="Registration No" value={s.registration_no} />
              <Info label="Student Name" value={s.student_name} />
              <Info label="Class" value={s.class_name} />
              <Info label="Admission No" value={s.admission_no} />
              <Info
                label="Date of Birth"
                value={formatProfileDate(s.date_of_birth)}
              />
              <Info label="Gender" value={s.gender} />
              <Info label="Blood Group" value={s.blood_group} />
              <Info label="Mobile" value={s.mobile_number} />
              <Info label="WhatsApp" value={s.whatsapp_number} />
              <Info label="Email" value={s.email} />
              <Info label="Aadhaar No" value={s.aadhaar_no} />
              <Info label="Caste" value={s.caste_name} />
              <Info label="Disability" value={s.is_handicapped} />
              <Info label="Orphan" value={s.is_orphan} />
            </Card>

            <Text style={styles.subHeading}>Admission & Education</Text>
            <Card>
              <Info label="Admission Date" value={formatProfileDate(s.admission_date)} />
              <Info label="Session From" value={s.session_from} />
              <Info label="Session To" value={s.session_to} />
              <Info label="Student Type" value={s.student_type} />
              <Info label="Room Number" value={s.room_number} />
              <Info label="Monthly Fees" value={s.monthly_fees} />
              <Info label="School" value={s.admitted_school_name} />
              <Info label="Stream" value={s.stream} />
              <Info label="Previous Branch" value={s.previous_branch_name} />
              <Info label="Banglar Shiksha ID" value={s.banglarshiksha_id} />
              <Info label="Kanyashree ID" value={s.kanyashree_id} />
              <Info label="Kanyashree Status" value={s.kanyashree_status} />
              <Info label="Aikyashree ID" value={s.aikyashree_id} />
            </Card>

            <Text style={styles.subHeading}>Father</Text>
            <Card>
              <Info label="Name" value={s.father_name} />
              <Info label="Mobile" value={s.father_mobile} />
              <Info label="Occupation" value={s.father_occupation} />
              <Info label="Qualification" value={s.father_qualification} />
              <Info label="Aadhaar No" value={s.father_aadhaar_no} />
              <Info label="Annual Income" value={s.father_annual_income} />
            </Card>

            <Text style={styles.subHeading}>Mother</Text>
            <Card>
              <Info label="Name" value={s.mother_name} />
              <Info label="Mobile" value={s.mother_mobile} />
              <Info label="Occupation" value={s.mother_occupation} />
              <Info label="Qualification" value={s.mother_qualification} />
              <Info label="Aadhaar No" value={s.mother_aadhaar_no} />
              <Info label="Annual Income" value={s.mother_annual_income} />
            </Card>

            <Text style={styles.subHeading}>Guardian & Contact</Text>
            <Card>
              <Info label="Guardian Name" value={s.guardian_name} />
              <Info label="Guardian Mobile" value={s.guardian_mobile} />
              <Info label="Alternate Mobile" value={s.alternate_mobile} />
            </Card>

            <Text style={styles.subHeading}>Present Address</Text>
            <Card>
              <Info label="Address" value={s.address} />
              <AddressDetails data={{
                village: s.present_village || s.village,
                post_office: s.present_post_office || s.post_office,
                police_station: s.present_police_station || s.police_station,
                district: s.present_district || s.district,
                pin_code: s.present_pin_code || s.pin_code,
                block: s.present_block,
                state: s.present_state,
              }} />
            </Card>

            <Text style={styles.subHeading}>Permanent Address</Text>
            <Card>
              <AddressDetails data={{
                village: s.permanent_village,
                post_office: s.permanent_post_office,
                police_station: s.permanent_police_station,
                district: s.permanent_district,
                pin_code: s.permanent_pin_code,
                block: s.permanent_block,
                state: s.permanent_state,
              }} />
            </Card>

            <Text style={styles.subHeading}>Bank Details</Text>
            <Card>
              <Info label="Account No" value={s.bank_account_no} />
              <Info label="Bank" value={s.bank_name} />
              <Info label="IFSC Code" value={s.bank_ifsc_code} />
              <Info label="Branch" value={s.bank_branch_name} />
              <Info label="Branch Address" value={s.bank_branch_address} />
            </Card>

            <Text style={styles.subHeading}>Visitor 1</Text>
            <Card>
              <Info label="Name" value={profile?.visitor1?.visitor_name} />
              <Info label="Relation" value={profile?.visitor1?.relation} />
              <Info label="Mobile" value={profile?.visitor1?.mobile_number} />
              <Info label="Email" value={profile?.visitor1?.email} />
              <AddressDetails data={profile?.visitor1} />
            </Card>

            <Text style={styles.subHeading}>Visitor 2</Text>
            <Card>
              <Info label="Name" value={profile?.visitor2?.visitor_name} />
              <Info label="Relation" value={profile?.visitor2?.relation} />
              <Info label="Mobile" value={profile?.visitor2?.mobile_number} />
              <Info label="Email" value={profile?.visitor2?.email} />
              <AddressDetails data={profile?.visitor2} />
            </Card>
          </>
        )}

        {/* DOCUMENTS */}
        {tab === 'documents' && (
          <>
            <Text style={styles.heading}>Documents</Text>

            {documents.length === 0 ? (
              <Card><Muted>No document available.</Muted></Card>
            ) : (
              <View style={styles.documentGrid}>
                {documents.map((doc: any, index: number) => {
                  const title = documentLabel(doc);
                  const preview = documentPreviews[String(doc.id)] || (/^https?:\/\//i.test(String(doc.file_url || '')) ? String(doc.file_url) : '');
                  return <View key={doc.id || index} style={styles.documentCard}>
                    <Text style={styles.documentCardTitle}>{title.replace(/_/g, ' ')}</Text>
                    <View style={styles.documentPreview}>{preview ? <Image source={{uri: preview}} style={styles.documentPreviewImage} resizeMode="contain"/> : <Text style={styles.documentNoPreview}>Click View to open</Text>}</View>
                    <View style={styles.documentCardActions}>
                      <TouchableOpacity style={styles.documentEyeButton} onPress={() => openGuardianDocument(doc, false)}><Text style={styles.documentActionText}>View</Text></TouchableOpacity>
                      <TouchableOpacity style={styles.documentPrintButton} onPress={() => openGuardianDocument(doc, false, true)}><Text style={styles.documentActionText}>Print</Text></TouchableOpacity>
                      {doc.guardian_download_allowed && <TouchableOpacity style={styles.documentDownloadButton} onPress={() => openGuardianDocument(doc, true)}><Text style={styles.documentActionText}>Download</Text></TouchableOpacity>}
                    </View>

                  </View>;
                })}
              </View>
            )}


          </>
        )}

        <Modal visible={!!selectedDocument} transparent animationType="fade" onRequestClose={() => setSelectedDocument(null)}>
          <GestureHandlerRootView style={{ flex: 1 }}>
          <Pressable style={styles.documentViewerOverlay} onPress={() => setSelectedDocument(null)}>
            <Pressable style={styles.documentViewerCard} onPress={() => {}}>
              <View style={styles.documentViewerHeader}>
                <Text style={styles.documentViewerTitle}>{selectedDocument ? documentLabel(selectedDocument) : 'Document'}</Text>
                <View style={styles.documentViewerControls}>
                  <TouchableOpacity onPress={() => setDocumentZoom(value => Math.max(1, Number((value - 0.5).toFixed(1))))}><Text style={styles.documentZoomButton}>−</Text></TouchableOpacity>
                  <TouchableOpacity onPress={() => { documentBaseZoom.current = 1; setDocumentZoom(1); documentBasePanX.current = 0; documentBasePanY.current = 0; documentPanX.setValue(0); documentPanY.setValue(0); }}><Text style={styles.documentResetButton}>Reset</Text></TouchableOpacity>
                  <TouchableOpacity onPress={() => setDocumentZoom(value => Math.min(4, Number((value + 0.5).toFixed(1))))}><Text style={styles.documentZoomButton}>+</Text></TouchableOpacity>
                  <TouchableOpacity onPress={() => setSelectedDocument(null)}><Text style={styles.documentViewerClose}>×</Text></TouchableOpacity>
                </View>
              </View>
              {selectedDocumentUri ? <PinchGestureHandler onGestureEvent={Animated.event([{ nativeEvent: { scale: documentPinchScale } }], { useNativeDriver: true })} onHandlerStateChange={(event: any) => { if (event.nativeEvent.oldState === State.ACTIVE) { const next = Math.min(4, Math.max(1, documentBaseZoom.current * Number(event.nativeEvent.scale || 1))); documentBaseZoom.current = next; setDocumentZoom(next); documentPinchScale.setValue(1); } }}><PanGestureHandler onGestureEvent={Animated.event([{ nativeEvent: { translationX: documentPanX, translationY: documentPanY } }], { useNativeDriver: true })} onHandlerStateChange={(event: any) => { if (event.nativeEvent.state === State.BEGAN) { documentPanX.setOffset(documentBasePanX.current); documentPanY.setOffset(documentBasePanY.current); documentPanX.setValue(0); documentPanY.setValue(0); } if (event.nativeEvent.oldState === State.ACTIVE) { documentBasePanX.current += Number(event.nativeEvent.translationX || 0); documentBasePanY.current += Number(event.nativeEvent.translationY || 0); documentPanX.flattenOffset(); documentPanY.flattenOffset(); documentPanX.setValue(documentBasePanX.current); documentPanY.setValue(documentBasePanY.current); } }}><Animated.View style={styles.documentZoomArea}><Animated.Image source={{ uri: selectedDocumentUri }} style={[styles.documentViewerImage, { transform: [{ translateX: documentPanX }, { translateY: documentPanY }, { scale: Animated.multiply(documentPinchScale, documentZoom) }] }]} resizeMode="contain" /></Animated.View></PanGestureHandler></PinchGestureHandler> : <Muted>Loading document...</Muted>}
            </Pressable>
          </Pressable>
          </GestureHandlerRootView>
        </Modal>

        {/* LIBRARY */}
        {tab === 'library' && (
          <>
            <Text style={styles.heading}>Library Books</Text>
            <Card>
              {!libraryLoans.length ? <Muted>No library book issue or return record.</Muted> : libraryLoans.map((loan: any) => (
                <View key={loan.id} style={styles.transactionCard}>
                  <View style={styles.transactionTop}>
                    <Text style={styles.transactionDetails}>{loan.title || 'Library Book'}</Text>
                    <Text style={loan.returned_at ? styles.positive : styles.negative}>{loan.returned_at ? 'Returned' : 'Issued'}</Text>
                  </View>
                  <Text style={styles.dateText}>Book No: {loan.book_number || loan.accession_no || '-'}{loan.author ? `  |  ${loan.author}` : ''}</Text>
                  <Text style={styles.dateText}>Issued: {String(loan.issued_at || '').slice(0, 10)}  |  Due: {String(loan.due_date || '').slice(0, 10)}{loan.returned_at ? `  |  Returned: ${String(loan.returned_at).slice(0, 10)}` : ''}</Text>
                </View>
              ))}
            </Card>
          </>
        )}

        {/* SETTINGS */}
        {tab === 'settings' && (
          <>
            <Text style={styles.heading}>Settings</Text>

            {/* PASSWORD */}
            <Card>
              <Button
                title={
                  showPasswordPanel ? 'Close Change Password' : 'Change Password'
                }
                onPress={() => setShowPasswordPanel(!showPasswordPanel)}
              />

              {showPasswordPanel && (
                <View style={styles.settingsBox}>
                  <Text style={styles.fieldLabel}>Enter current / temporary password</Text>
                  <View style={styles.passwordRow}><Field placeholder="Current Password" value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry={!showCurrentPassword} style={styles.passwordField} /><TouchableOpacity onPress={() => setShowCurrentPassword(v => !v)} style={styles.eyeButton}><Text>{showCurrentPassword ? 'Hide' : 'Show'}</Text></TouchableOpacity></View>
                  <Text style={styles.fieldLabel}>Enter new password</Text>
                  <View style={styles.passwordRow}><Field placeholder="New Password" value={newPassword} onChangeText={setNewPassword} secureTextEntry={!showNewPassword} style={styles.passwordField} /><TouchableOpacity onPress={() => setShowNewPassword(v => !v)} style={styles.eyeButton}><Text>{showNewPassword ? 'Hide' : 'Show'}</Text></TouchableOpacity></View>
                  <Text style={styles.fieldLabel}>Re-enter new password</Text>
                  <View style={styles.passwordRow}><Field placeholder="Re-enter New Password" value={confirmPassword} onChangeText={setConfirmPassword} secureTextEntry={!showConfirmPassword} style={styles.passwordField} /><TouchableOpacity onPress={() => setShowConfirmPassword(v => !v)} style={styles.eyeButton}><Text>{showConfirmPassword ? 'Hide' : 'Show'}</Text></TouchableOpacity></View>
                  <Button
                    title={changingPassword ? 'Changing...' : 'Save New Password'}
                    onPress={changePassword}
                  />
                </View>
              )}
            </Card>

            {/* MPIN */}
            <Card>
              <Button
                title={showMpinPanel ? 'Close mPIN' : 'Set / Change mPIN'}
                onPress={() => setShowMpinPanel(!showMpinPanel)}
              />

              {showMpinPanel && (
                <View style={styles.settingsBox}>
                  <Text style={styles.fieldLabel}>Enter current password</Text>
                  <Field
                    placeholder="Current Password"
                    value={mpinPassword}
                    onChangeText={setMpinPassword}
                    secureTextEntry
                  />
                  <Text style={styles.fieldLabel}>Enter new 6-digit mPIN</Text>
                  <Field
                    placeholder="6 Digit mPIN"
                    value={mpin}
                    onChangeText={(value: string) =>
                      setMpin(value.replace(/\D/g, '').slice(0, 6))
                    }
                    keyboardType="numeric"
                    secureTextEntry
                    maxLength={6}
                  />
                  <Text style={styles.fieldLabel}>Re-enter 6-digit mPIN</Text>
                  <Field
                    placeholder="Confirm 6 Digit mPIN"
                    value={confirmMpin}
                    onChangeText={(value: string) =>
                      setConfirmMpin(value.replace(/\D/g, '').slice(0, 6))
                    }
                    keyboardType="numeric"
                    secureTextEntry
                    maxLength={6}
                  />
                  <Button
                    title={savingMpin ? 'Saving...' : 'Save mPIN'}
                    onPress={saveMpin}
                  />
                </View>
              )}
            </Card>

            {/* FINGERPRINT */}
            {Platform.OS !== 'web' && (
              <Card>
                <Text style={styles.settingsTitle}>Fingerprint Login</Text>
                <Text style={styles.settingsHelp}>
                  {biometricEnabled
                    ? 'Fingerprint Login এই device-এ চালু আছে।'
                    : 'Fingerprint Login এই device-এ বন্ধ আছে।'}
                </Text>

                {!biometricEnabled ? (
                  <Button
                    title={
                      biometricBusy ? 'Please wait...' : 'Enable Fingerprint Login'
                    }
                    onPress={enableFingerprint}
                  />
                ) : (
                  <Button
                    title={
                      biometricBusy ? 'Please wait...' : 'Disable Fingerprint Login'
                    }
                    onPress={disableFingerprint}
                  />
                )}
              </Card>
            )}
          </>
        )}
      </ScrollView>
      <ScrollNavigationButtons scrollRef={mainScrollRef} />
      <PrayerTimeModal visible={prayerModal} onClose={() => setPrayerModal(false)} />
    </SafeAreaView>
  );
}

function Tab({
  title,
  active,
  onPress,
}: {
  title: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      style={[styles.tab, active && styles.tabActive]}
      onPress={onPress}
    >
      <Text style={[styles.tabText, active && styles.tabTextActive]}>{title}</Text>
    </TouchableOpacity>
  );
}

function Card({ children, tone = 'default', compact = false }: {
  children: React.ReactNode;
  tone?: 'default' | 'notice' | 'fees';
  compact?: boolean;
}) {
  return (
    <View style={[styles.card, compact && styles.compactCard, tone === 'notice' && styles.noticeCard, tone === 'fees' && styles.feesCard]}>
      {children}
    </View>
  );
}

function formatProfileDate(value: unknown) {
  if (!value) return null;
  const date = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return date ? `${date[3]}-${date[2]}-${date[1]}` : String(value);
}

function AddressDetails({ data }: { data: any }) {
  return <>
    <Info label="Village" value={data?.village} />
    <Info label="Post Office" value={data?.post_office} />
    <Info label="Police Station" value={data?.police_station} />
    <Info label="Block" value={data?.block} />
    <Info label="District" value={data?.district} />
    <Info label="State" value={data?.state} />
    <Info label="PIN Code" value={data?.pin_code} />
  </>;
}

function Info({ label, value }: { label: string; value: any }) {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) {
    return null;
  }

  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>
        {typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  prayerHeaderBtn: {
    backgroundColor: '#047857',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  prayerHeaderBtnIcon: {
    fontSize: 14,
  },
  prayerHeaderBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '800',
  },
  prayerBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f0fdf4',
    borderWidth: 1.5,
    borderColor: '#86efac',
    borderRadius: 12,
    padding: 12,
    marginHorizontal: 12,
    marginVertical: 8,
    elevation: 2,
  },
  prayerBannerTitle: {
    fontSize: 13,
    fontWeight: '900',
    color: '#166534',
  },
  prayerBadge: {
    backgroundColor: '#dcfce7',
    color: '#15803d',
    fontSize: 10,
    fontWeight: '800',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  prayerBannerSub: {
    fontSize: 11,
    color: '#334155',
    fontWeight: '600',
    marginTop: 2,
  },
  prayerBannerBtn: {
    backgroundColor: '#059669',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 7,
  },
  prayerBannerBtnText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '800',
  },
  brandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
  },
  brandLogo: { width: 54, height: 56 },
  brandName: { color: '#166534', fontSize: 17, fontWeight: '800' },
  phoneContact: { color: '#000000', fontSize: 16, fontWeight: '900', marginTop: 5 },
  page: {
    flex: 1,
    backgroundColor: '#f4f3ff',
  },

  loadingPage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },

  studentHeader: {
    backgroundColor: '#4338ca',
    flexDirection: 'row',
    alignItems: 'center',
    padding: 22,
    gap: 13,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    marginBottom: 8,
  },

  photo: {
    width: 78,
    height: 78,
    borderRadius: 24,
    borderWidth: 3,
    borderColor: '#c7d2fe',
    backgroundColor: '#e9edf2',
  },

  photoPlaceholder: {
    width: 78,
    height: 78,
    borderRadius: 24,
    backgroundColor: '#e0e7ff',
    justifyContent: 'center',
    alignItems: 'center',
  },

  photoText: {
    color: '#4338ca',
    fontWeight: '700',
    fontSize: 32,
  },

  studentName: {
    fontSize: 20,
    fontWeight: '900',
    color: '#ffffff',
  },

  studentMeta: {
    marginTop: 3,
    color: '#e0e7ff',
    fontWeight: '600',
  },

  menuWrap: {
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#d9deea',
    paddingTop: 8,
  },

  menuTitle: {
    paddingHorizontal: 16,
    color: '#1f2f5c',
    fontSize: 14,
    fontWeight: '900',
  },

  menuHint: {
    paddingHorizontal: 16,
    marginTop: 2,
    color: '#667085',
    fontSize: 11,
  },

  tabBar: {
    height: 62,
    minHeight: 62,
    maxHeight: 62,
    flexGrow: 0,
    flexShrink: 0,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#d9deea',
    zIndex: 2,
  },

  moreModalBackdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.35)', justifyContent: 'center', alignItems: 'flex-start', paddingHorizontal: 12 },
  moreModal: { width: '86%', maxWidth: 360, alignSelf: 'flex-start', backgroundColor: '#ffffff', borderRadius: 16, padding: 14, elevation: 8 },
  moreModalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  moreModalTitle: { color: '#1f2f5c', fontSize: 18, fontWeight: '900' },
  moreModalClose: { color: '#b42318', fontSize: 16, fontWeight: '900', padding: 6 },
  moreModalItem: { paddingVertical: 13, paddingHorizontal: 14, borderRadius: 10, backgroundColor: '#eef4ff', marginTop: 7, borderLeftWidth: 4, borderLeftColor: '#4338ca' },
  moreModalItemText: { color: '#1f2f5c', fontWeight: '800', fontSize: 15 },
  moreModalLogout: { backgroundColor: '#fff1f2', borderLeftColor: '#c62828' },
  moreModalLogoutText: { color: '#c62828' },

  tabContent: {
    minHeight: 62,
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: 'center',
  },

  tab: {
    paddingVertical: 12,
    paddingHorizontal: 15,
    marginHorizontal: 2,
    borderRadius: 14,
    backgroundColor: '#ffffff',
  },

  tabActive: {
    backgroundColor: '#4338ca',
  },

  tabText: {
    color: '#667085',
    fontWeight: '700',
  },

  tabTextActive: {
    color: '#ffffff',
    fontWeight: '900',
  },

  link: {
    color: '#1768c5',
    fontWeight: '800',
  },

  logoutTab: {
    paddingVertical: 14,
    paddingHorizontal: 15,
    marginHorizontal: 2,
    borderRadius: 14,
    backgroundColor: '#ffe4e6',
  },

  logoutTabText: {
    color: '#c62828',
    fontWeight: '900',
  },

  content: {
    padding: 18,
    paddingBottom: 70,
    width: '100%',
    maxWidth: 960,
    alignSelf: 'center',
  },

  heading: {
    fontSize: 20,
    fontWeight: '900',
    marginTop: 10,
    marginBottom: 10,
    color: '#172b4d',
  },

  subHeading: {
    fontSize: 17,
    fontWeight: '800',
    marginTop: 16,
    marginBottom: 8,
  },

  noticeTitle: {
    fontSize: 16,
    fontWeight: '800',
  },

  resultSubjectRow: {
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    paddingVertical: 9,
  },

  previewLabel: {
    color: '#174f75',
    fontWeight: '900',
    fontSize: 13,
    marginBottom: 7,
  },

  resultImage: {
    width: '100%',
    minWidth: 760,
    height: 220,
    backgroundColor: '#fff',
    marginBottom: 10,
  },

  terminalResultTable: {
    minWidth: 540,
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },

  terminalResultsContainer: {
    maxHeight: 360,
    backgroundColor: '#ffffff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#dbe4ed',
    padding: 8,
  },

  terminalResultCell: {
    width: 95,
    textAlign: 'center',
  },

  visitHistoryTable:{minWidth:900,borderWidth:1,borderColor:'#cbd5e1',borderRadius:10,overflow:'hidden',backgroundColor:'#fff'},visitHistoryRow:{flexDirection:'row',borderBottomWidth:1,borderBottomColor:'#dbe3ec',minHeight:58},visitHistoryHeader:{backgroundColor:'#e7eef7'},visitHistoryAltRow:{backgroundColor:'#f8fafc'},visitHistoryCell:{width:155,padding:12,color:'#334155',fontSize:12},visitHistoryStrong:{fontWeight:'900',color:'#173b67'},
  noticeAttachment: { width: '100%', height: 260, marginTop: 10, backgroundColor: '#f8fafc', borderRadius: 8 },
  noticeText: {
    marginTop: 6,
    color: '#475467',
    lineHeight: 20,
  },

  overallResultSummary: {
    marginTop: 6,
    color: '#172b4d',
    fontSize: 18,
    fontWeight: '900',
  },

  latestNoticeContainer:{backgroundColor:'#fff',borderRadius:12,overflow:'hidden'},dashboardNoticeRow:{
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  dashboardNoticeText: {
    flex: 1,
    fontWeight: '800',
    color: '#172b4d',
  },

  newBadge: {
    backgroundColor: '#d92d20',
    color: '#fff',
    fontSize: 10,
    fontWeight: '900',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 5,
  },

  newBadgeHidden: {
    opacity: 0,
  },

  dateText: {
    marginTop: 5,
    color: '#64748b',
    fontSize: 12,
  },

  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    gap: 10,
  },

  label: {
    color: '#667085',
    fontWeight: '700',
  },

  value: {
    fontWeight: '800',
    textAlign: 'right',
    flex: 1,
  },

  errorText: {
    color: '#c62828',
    marginBottom: 10,
  },

  feeDescription: {
    color: '#667085',
    fontSize: 12,
    marginTop: 2,
  },

  monthlyDueAmount: {
    color: '#c62828',
    fontSize: 18,
  },

  noDueText: {
    color: '#137333',
    fontWeight: '800',
    marginBottom: 10,
  },

  totalDueBox: {
    borderTopWidth: 1,
    borderTopColor: '#e5e9ee',
    marginTop: 8,
    paddingTop: 10,
  },

  totalDueLabel: {
    fontWeight: '900',
    fontSize: 17,
  },

  totalDueValue: {
    fontWeight: '900',
    fontSize: 21,
  },

  primaryLink: {
    backgroundColor: '#047857',
    padding: 13,
    borderRadius: 9,
    marginTop: 10,
  },

  primaryLinkText: {
    color: '#fff',
    textAlign: 'center',
    fontWeight: '800',
  },

  secondaryLink: {
    borderWidth: 1,
    borderColor: '#c4b5fd',
    backgroundColor: '#ede9fe',
    padding: 13,
    borderRadius: 9,
    marginTop: 10,
  },

  secondaryLinkText: {
    color: '#5b21b6',
    textAlign: 'center',
    fontWeight: '800',
  },

  fundBalanceBox: {
    backgroundColor: '#d1fae5',
    borderWidth: 1,
    borderColor: '#6ee7b7',
    borderRadius: 22,
    padding: 26,
    alignItems: 'center',
  },

  fundLabel: {
    color: '#065f46',
    fontWeight: '700',
  },

  fundAmount: {
    fontSize: 30,
    fontWeight: '900',
    marginTop: 6,
  },

  fundStatus: {
    color: '#065f46',
    marginTop: 5,
  },

  positive: {
    color: '#137333',
  },

  negative: {
    color: '#c62828',
  },

  zero: {
    color: '#475467',
  },

  transactionCard: {
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#14b8a6',
  },

  transactionTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
  },

  transactionDetails: {
    flex: 1,
    fontWeight: '700',
  },

  transactionAmount: {
    fontWeight: '900',
  },

  resultExam: {
    fontSize: 17,
    fontWeight: '900',
    marginBottom: 5,
  },

  weeklyTable: {
    minWidth: 620,
    borderWidth: 1,
    borderColor: '#8b98a8',
    backgroundColor: '#fff',
  },

  weeklyRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#cbd5e1',
    minHeight: 42,
    alignItems: 'center',
  },

  weeklyHeader: {
    backgroundColor: '#e6eef7',
  },

  resultAltRow: {
    backgroundColor: '#eaf1df',
  },

  weeklyCell: {
    width: 78,
    paddingHorizontal: 8,
    paddingVertical: 8,
    textAlign: 'center',
    borderRightWidth: 1,
    borderRightColor: '#cbd5e1',
    fontWeight: '700',
  },

  weeklySl: { width: 44 },
  weeklyDate: { width: 112 },
  weeklySubject: { width: 120, textAlign: 'left' },

  infoRow: {
    flexDirection: 'row',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f2f5',
  },

  infoLabel: {
    width: 135,
    color: '#667085',
    fontWeight: '700',
  },

  infoValue: {
    flex: 1,
    fontWeight: '600',
  },

  documentTitle: {
    fontSize: 16,
    fontWeight: '800',
  },

  documentGrid:{flexDirection:'row',flexWrap:'wrap',gap:14},documentCard:{width:190,borderWidth:1,borderColor:'#b8bec6',borderRadius:8,overflow:'hidden',backgroundColor:'#fff'},documentCardTitle:{textAlign:'center',fontSize:13,color:'#174f75',paddingVertical:7},documentPreview:{height:140,marginHorizontal:10,alignItems:'center',justifyContent:'center',backgroundColor:'#fafafa'},documentPreviewImage:{width:'100%',height:'100%'},documentNoPreview:{color:'#667085'},documentCardActions:{flexDirection:'row',justifyContent:'center',gap:4,padding:5,backgroundColor:'#d9d9d9'},documentEyeButton:{backgroundColor:'#1769e8',paddingHorizontal:8,paddingVertical:6,borderRadius:5},documentPrintButton:{backgroundColor:'#16834f',paddingHorizontal:8,paddingVertical:6,borderRadius:5},documentActionText:{color:'#fff',fontWeight:'700',fontSize:11},documentActions:{flexDirection:'row',gap:8,marginTop:10},documentViewButton:{backgroundColor:'#1764a5',paddingHorizontal:14,paddingVertical:9,borderRadius:7},documentDownloadButton:{backgroundColor:'#16814d',paddingHorizontal:14,paddingVertical:9,borderRadius:7},documentButtonText:{color:'#fff',fontWeight:'800'},
  documentMeta: {
    color: '#667085',
    marginTop: 5,
  },

  settingsBox: {
    marginTop: 12,
  },

  settingsTitle: {
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 6,
  },

  settingsHelp: {
    color: '#667085',
    marginBottom: 12,
  },
  fieldLabel: {
    color: '#29445f',
    fontSize: 13,
    fontWeight: '800',
    marginBottom: 5,
    marginTop: 4,
  },
  passwordRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  passwordField: { flex: 1, marginBottom: 0 },
  eyeButton: { marginLeft: 8, minWidth: 54, paddingVertical: 12, paddingHorizontal: 8, alignItems: 'center', borderWidth: 1, borderColor: '#1764a5', borderRadius: 8 },
  card: { backgroundColor: '#ffffff', borderRadius: 18, padding: 18, marginBottom: 12, borderWidth: 1, borderColor: '#e0e7ff' },
  compactCard: { paddingVertical: 8, paddingHorizontal: 12, marginBottom: 4, borderRadius: 10 },
  gateHeader:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:10},gateStatus:{backgroundColor:'#fff0b8',color:'#7c5200',fontWeight:'800',fontSize:11,paddingHorizontal:9,paddingVertical:5,borderRadius:12},gateReturned:{backgroundColor:'#dcfce7',color:'#166534'},gateCancelled:{backgroundColor:'#fee2e2',color:'#991b1b'},
  gateHistoryTable:{minWidth:980,borderWidth:1,borderColor:'#cbd5e1',borderRadius:10,overflow:'hidden',backgroundColor:'#fff'},
  gateHistoryRow:{flexDirection:'row',borderBottomWidth:1,borderBottomColor:'#dbe2ea',minHeight:58,alignItems:'stretch'},
  gateHistoryHeader:{backgroundColor:'#dbeafe',minHeight:46},gateHistoryAltRow:{backgroundColor:'#f8fafc'},
  gateHistoryCell:{width:150,paddingHorizontal:10,paddingVertical:9,color:'#334155',fontSize:12,lineHeight:17,borderRightWidth:1,borderRightColor:'#e2e8f0',textAlignVertical:'center'},
  gateHistoryStrong:{fontWeight:'800',color:'#172b4d'},gateTokenCell:{width:145},gateStatusCell:{width:145,fontWeight:'800',color:'#7c5200'},gateDelayCell:{width:190},
    noticeCard: { backgroundColor: '#fffbeb', borderColor: '#fde68a', borderLeftWidth: 4, borderLeftColor: '#f59e0b' },
  feesCard: { backgroundColor: '#eff6ff', borderColor: '#bfdbfe' },
  documentViewerOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.82)', justifyContent: 'center', alignItems: 'center', padding: 12 },
  documentViewerCard: { width: '100%', height: '88%', backgroundColor: '#fff', borderRadius: 14, overflow: 'hidden' },
  documentViewerHeader: { minHeight: 54, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: '#dbe2ea' },
  documentViewerTitle: { flex: 1, fontSize: 17, fontWeight: '800', color: '#173b67' },
  documentViewerControls: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  documentZoomButton: { minWidth: 30, textAlign: 'center', fontSize: 22, lineHeight: 28, fontWeight: '900', color: '#1764a5', backgroundColor: '#e8f1fb', borderRadius: 6, paddingHorizontal: 5 },
  documentResetButton: { fontSize: 11, fontWeight: '800', color: '#1764a5', paddingHorizontal: 5 },
  documentViewerClose: { fontSize: 32, lineHeight: 34, color: '#173b67', paddingHorizontal: 6 },
  documentViewerImage: { flex: 1, width: '100%', backgroundColor: '#f4f6f8' },
  documentZoomArea: { flex: 1, width: '100%', overflow: 'hidden', backgroundColor: '#f4f6f8' },
});






