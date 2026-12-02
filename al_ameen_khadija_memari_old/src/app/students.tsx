import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import AcademyHeader from '../components/AcademyHeader';
import TopInstitutionNav from '../components/TopInstitutionNav';
import ScrollNavigationButtons from '../components/ScrollNavigationButtons';
import {
  ScrollView,
  Text,
  TextInput,
  Image,
  Modal,
  View,
  Alert,
  TouchableOpacity,
  StyleSheet,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import * as Print from 'expo-print';
import { File as ExpoFile } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import { router, useLocalSearchParams } from 'expo-router';
import StudentDirectory, { Select } from '../components/StudentDirectory';
import { STUDENT_CLASSES, isVisibleStudentClass } from '../lib/studentClasses';
import StudentMenu, { StudentMenuActions } from '../components/StudentMenu';
import DatePickerField from '../components/DatePickerField';
import { normalizeStudentClass } from '../lib/studentDirectory';

import { api, API_BASE } from '../lib/api';
import { getToken, getUser } from '../lib/auth';
import {
  Field,
  Button,
  H1,
} from '../components/ui';

const StudentFormContext = React.createContext<any>(null);
const PARENT_QUALIFICATIONS = ['Illiterate', 'Primary', 'Madhyamik', 'Higher Secondary', 'ITI', 'Diploma', 'Graduate', 'Post Graduate', 'Other'];
const PARENT_OCCUPATIONS = ['Farmer', 'Business', 'Daily Labourer', 'Private Service', 'Government Service', 'Teacher', 'Driver', 'Mason', 'Carpenter', 'Housewife', 'Unemployed', 'Other'];

const STUDENT_DOCUMENT_TYPES = [
  { key: 'birth_certificate', label: 'Date of Birth Certificate' },
  { key: 'aadhaar', label: 'Aadhaar Card' },
  { key: 'bank_passbook', label: 'Bank Passbook' },
  { key: 'obc_certificate', label: 'OBC Certificate' },
  { key: 'ix_registration', label: 'MP Registration' },
  { key: 'mp_admit', label: 'MP Admit' },
  { key: 'mp_marksheet', label: 'MP Marksheet' },
  { key: 'transfer_certificate', label: 'T.C.' },
  { key: 'xi_registration', label: 'HS Registration' },
  { key: 'hs_admit_3rd', label: 'HS Admit 3rd Semester' },
  { key: 'hs_admit_4th', label: 'HS Admit 4th Semester' },
  { key: 'xi_admission_slip', label: 'XI Admission Slip' },
  { key: 'signature', label: 'Signature' },
  { key: 'ph_certificate', label: 'PH Certificate' },
  { key: 'xi_marksheet', label: 'XI Marksheet' },
  { key: 'hs_marksheet', label: 'HS Marksheet' },
  { key: 'hs_certificate', label: 'HS Certificate' },
  { key: 'admission_slip', label: 'Admission Slip' },
  { key: 'other', label: 'Others' },
  { key: 'other_2', label: 'Others-2' },
  { key: 'other_3', label: 'Others-3' },
  { key: 'father_aadhaar', label: 'Father Aadhaar' },
  { key: 'mother_aadhaar', label: 'Mother Aadhaar' },
  { key: 'father_voter', label: 'Father Voter' },
  { key: 'mother_voter', label: 'Mother Voter' },
];

const TWO_SIDED_DOCUMENT_KEYS = new Set([
  'aadhaar',
  'father_aadhaar',
  'mother_aadhaar',
  'father_voter',
  'mother_voter',
  'bank_passbook',
  'obc_certificate',
  'ph_certificate',
  'mp_marksheet',
  'xi_marksheet',
  'hs_marksheet',
  'other',
  'other_2',
  'other_3',
]);

const LabeledField = ({
  label,
  field,
  value,
  onChangeText,
  ...inputProps
}: any) => {
  const ctx = React.useContext(StudentFormContext);

  const actualValue =
    value !== undefined
      ? value
      : field
        ? ctx?.form?.[field] ?? ''
        : '';

  const handleChange =
    onChangeText ||
    ((v: string) => {
      if (field) ctx?.update?.(field, v);
    });

  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Field
        placeholder={label}
        value={actualValue}
        onChangeText={handleChange}
        {...inputProps}
      />
    </View>
  );
};


const DigitField = ({ label, field, value, onChangeText, length }: any) => {
  const ctx = React.useContext(StudentFormContext);
  const current = String(value !== undefined ? value : ctx?.form?.[field] ?? '');
  const valid = current.length === length;
  const touched = current.length > 0;
  const change = onChangeText || ((next: string) => ctx?.update?.(field, next));
  return <View>
    <LabeledField label={label} field={field} value={value} keyboardType="numeric" maxLength={length}
      onChangeText={(next: string) => change(next.replace(/\D/g, '').slice(0, length))}
      style={touched ? { borderColor: valid ? '#16803a' : '#d92d20', borderWidth: 2 } : undefined} />
    {touched && <Text style={{ color: valid ? '#16803a' : '#d92d20', fontWeight: '700', marginTop: -7, marginBottom: 9 }}>
      {valid ? 'Valid' : current.length + '/' + length + ' digits'}
    </Text>}
  </View>;
};

const BLOOD_GROUPS = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const SESSION_OPTIONS = Array.from({ length: 25 }, (_, index) => 2018 + index).flatMap(year => [year + '-' + year, year + '-' + (year + 1)]);

const SectionTitle = ({ children }: any) => (
  <View style={styles.sectionHeader}>
    <Text style={styles.sectionHeaderText}>{children}</Text>
  </View>
);

const FormRow = ({ children, style }: any) => {
  const { width } = useWindowDimensions();
  const isTwoCol = width >= 640;
  return (
    <View style={[styles.formRow, !isTwoCol && styles.formRowMobile, style]}>
      {children}
    </View>
  );
};

const FormCol = ({ children, full = false, style }: any) => {
  const { width } = useWindowDimensions();
  const isTwoCol = width >= 640;
  if (!children && !isTwoCol) return null;
  return (
    <View style={[full || !isTwoCol ? styles.colFull : styles.colHalf, style]}>
      {children || null}
    </View>
  );
};

const EMPTY_FORM: any = {
  registration_no: '',
  admission_no: '',
  student_name: '',
  class_name: '',
  roll_no: '',
  room_number: '',

  admission_date: '',
  session_from: '',
  session_to: '',
  academic_session: '',
  monthly_fees: '',
  mobile_number: '',
  whatsapp_number: '',
  email: '',
  student_type: 'hostel',

  date_of_birth: '',
  gender: 'Female',
  aadhaar_no: '',
  caste_name: '',
  blood_group: '',
  admitted_school_name: '',
  stream: '',
  mp_reg_no: '',
  mp_roll_no: '',
  mp_marks: '',
  mp_board: '',
  mp_year: '',
  hs_reg_no: '',
  hs_roll_no: '',
  hs_marks: '',
  hs_board: '',
  hs_year: '',
  is_handicapped: false,
  is_orphan: false,
  previous_branch_name: '',
  banglarshiksha_id: '',
  apaar_id: '',
  kanyashree_id: '',
  pen_no: '',
  kanyashree_status: '',
  aikyashree_id: '',

  father_name: '',
  father_aadhaar_no: '',
  father_qualification: '',
  father_occupation: '',
  father_annual_income: '',
  father_mobile: '',

  mother_name: '',
  mother_aadhaar_no: '',
  mother_qualification: '',
  mother_occupation: '',
  mother_annual_income: '',
  mother_mobile: '',

  guardian_name: '',
  guardian_mobile: '',
  alternate_mobile: '',

  present_village: '',
  present_police_station: '',
  present_pin_code: '',
  present_post_office: '',
  present_block: '',
  present_district: '',
  present_state: 'WEST BENGAL',

  permanent_village: '',
  permanent_police_station: '',
  permanent_pin_code: '',
  permanent_post_office: '',
  permanent_block: '',
  permanent_district: '',
  permanent_state: 'WEST BENGAL',

  bank_account_no: '',
  bank_name: '',
  bank_ifsc_code: '',
  bank_branch_name: '',
  bank_branch_address: '',

  photo_url: '',
};

const EMPTY_VISITOR: any = {
  visitor_name: '',
  relation: '',
  mobile_number: '',
  aadhaar_no: '',
  email: '',
  village: '',
  police_station: '',
  pin_code: '',
  post_office: '',
  block: '',
  district: '',
  state: 'WEST BENGAL',
  address_source: 'custom',
};

const asText = (value: any) =>
  value === undefined || value === null ? '' : String(value);

const asDate = (value: any) =>
  value ? String(value).slice(0, 10) : '';

export default function Students({ initialScreen }: { initialScreen?: 'details' | 'entry' } = {}) {
  const params = useLocalSearchParams<{ screen?: string; mode?: string; status?: string; search?: string; year?: string; className?: string }>();

  const getInitialScreen = (): 'details' | 'entry' => {
    if (initialScreen) return initialScreen;
    if (params?.screen === 'entry' || params?.mode === 'entry' || params?.mode === 'add') {
      return 'entry';
    }
    if (typeof window !== 'undefined' && window.location?.search) {
      const sp = new URLSearchParams(window.location.search);
      const s = sp.get('screen') || sp.get('mode');
      if (s === 'entry' || s === 'add') return 'entry';
    }
    return 'details';
  };

  const [students, setStudents] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const detailsScrollRef = useRef<any>(null);
  const entryScrollRef = useRef<any>(null);
  const [editingId, setEditingId] = useState<any>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [screen, setScreen] = useState<'details' | 'entry'>(getInitialScreen);
  const [userRole, setUserRole] = useState<string>('');
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [entryDocuments, setEntryDocuments] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const [exitForm, setExitForm] = useState({ dropout_date: new Date().toISOString().slice(0, 10), dropout_reason: '' });
  const [exitClearance, setExitClearance] = useState<any>(null);
  const [exitBusy, setExitBusy] = useState(false);
  const [sameAsPresent, setSameAsPresent] = useState(false);
  const [ifscMessage, setIfscMessage] = useState('');
  const [scanningForm, setScanningForm] = useState(false);
  const [scanSource, setScanSource] = useState<'scanner' | 'upload' | ''>('');
  const [scanPhaseLabel, setScanPhaseLabel] = useState('');
  const [scanningDocKey, setScanningDocKey] = useState<string | null>(null);
  const [docScanError, setDocScanError] = useState('');
  const [previewDoc, setPreviewDoc] = useState<{ title: string; name: string; uri: string; isPdf: boolean } | null>(null);
  const [localScanners, setLocalScanners] = useState<{ id: string; name: string }[]>([]);
  const [selectedScannerId, setSelectedScannerId] = useState('');
  const [scanStatusMsg, setScanStatusMsg] = useState('');
  const [scanWarning, setScanWarning] = useState('');
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [showGeminiConfig, setShowGeminiConfig] = useState(false);
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [savingGeminiKey, setSavingGeminiKey] = useState(false);

  const { width: windowWidth } = useWindowDimensions();
  const isTwoCol = windowWidth >= 640;

  const [form, setForm] = useState<any>({ ...EMPTY_FORM });
  const [visitor1, setVisitor1] = useState<any>({ ...EMPTY_VISITOR });
  const [visitor2, setVisitor2] = useState<any>({ ...EMPTY_VISITOR });

  const typedReg = String(form.registration_no || '').trim().toLowerCase();
  const duplicateStudent = typedReg
    ? students.find(
      (s) =>
        String(s.registration_no || '').trim().toLowerCase() === typedReg &&
        String(s.id) !== String(editingId)
    )
    : null;

  const clearForm = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM });
    setVisitor1({ ...EMPTY_VISITOR });
    setVisitor2({ ...EMPTY_VISITOR });
    setEntryDocuments({});
    setExitClearance(null);
    setSameAsPresent(false);
    setIfscMessage('');
    setScanStatusMsg('');
    setScanWarning('');
    setExitForm({ dropout_date: new Date().toISOString().slice(0, 10), dropout_reason: '' });
  };

  useEffect(() => {
    if (screen !== 'entry') return;
    api('/api/students/scan-admission-form/status')
      .then((res: any) => setGeminiConfigured(Boolean(res?.gemini_configured)))
      .catch(() => {});
  }, [screen]);

  const handleSaveGeminiKey = async () => {
    if (!geminiKeyInput.trim()) return Alert.alert('API Key', 'Please enter a valid Gemini API Key.');
    setSavingGeminiKey(true);
    try {
      await api('/api/students/scan-admission-form/key', {
        method: 'POST',
        body: JSON.stringify({ api_key: geminiKeyInput.trim() }),
      });
      setGeminiConfigured(true);
      setGeminiKeyInput('');
      setShowGeminiConfig(false);
      Alert.alert('Saved', 'AI Handwriting Scanner Key saved! Now scan any Admission Form for high accuracy.');
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not save API Key.');
    } finally {
      setSavingGeminiKey(false);
    }
  };

  const uploadAssetForAdmissionScan = async (asset: any, sourceLabel?: string) => {
    setScanningForm(true);
    setScanPhaseLabel('Reading Form with AI...');
    setScanStatusMsg('');
    setScanWarning('');
    try {
      const body = new FormData();
      if (Platform.OS === 'web') {
        if (asset.file) {
          body.append('file', asset.file, asset.name || 'admission_form.jpg');
        } else if (asset.uri) {
          const fileRes = await fetch(asset.uri);
          body.append('file', await fileRes.blob(), asset.name || 'admission_form.jpg');
        } else {
          throw new Error('Could not read the selected file from browser.');
        }
      } else {
        const nativeFile = new ExpoFile(asset.uri);
        body.append('file', nativeFile as any);
      }

      const token = await getToken();
      const res = await fetch(`${API_BASE}/api/students/scan-admission-form`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.message || `Could not scan admission form (HTTP ${res.status})`);
      }

      const ext = data.extracted || {};
      let filledCount = 0;
      const nextForm: any = { ...form };
      Object.keys(EMPTY_FORM).forEach((k) => {
        if (ext[k] !== undefined && ext[k] !== '' && ext[k] !== false) {
          nextForm[k] = ext[k];
          filledCount++;
        }
      });
      if (ext.bank_branch_name) nextForm.bank_branch_name = ext.bank_branch_name;
      if (ext.bank_branch_address) nextForm.bank_branch_address = ext.bank_branch_address;
      setForm(nextForm);

      if (ext.visitor1 && Object.values(ext.visitor1).some((v) => Boolean(v))) {
        setVisitor1((prev: any) => ({ ...prev, ...ext.visitor1 }));
        filledCount += Object.values(ext.visitor1).filter(Boolean).length;
      }
      if (ext.visitor2 && Object.values(ext.visitor2).some((v) => Boolean(v))) {
        setVisitor2((prev: any) => ({ ...prev, ...ext.visitor2 }));
        filledCount += Object.values(ext.visitor2).filter(Boolean).length;
      }

      setEntryDocuments((old) => ({ ...old, other_3: asset }));
      setScanWarning(data.warning || '');
      const srcNote = sourceLabel ? ` from ${sourceLabel}` : '';
      setScanStatusMsg(
        `Scanned${srcNote} (${data.engine === 'gemini_vision' ? 'AI Vision' : 'Offline OCR'}): ${filledCount} fields auto-filled & file attached to Others-3! Please check spelling & correct any field before clicking Save.`
      );
    } catch (err: any) {
      const msg = err?.message || 'Could not read Admission Form.';
      setScanWarning(msg);
      Alert.alert('Scan Failed', msg);
    } finally {
      setScanningForm(false);
      setScanPhaseLabel('');
      setScanSource('');
    }
  };

  const handleScanAdmissionForm = async () => {
    try {
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const pickedFile = await new Promise<File | null>((resolve) => {
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = 'image/*,.pdf,application/pdf';
          input.style.display = 'none';
          let settled = false;
          const finish = (file: File | null) => {
            if (settled) return;
            settled = true;
            input.remove();
            resolve(file);
          };
          input.onchange = () => finish(input.files?.[0] || null);
          window.addEventListener('focus', () => setTimeout(() => finish(input.files?.[0] || null), 400), { once: true });
          document.body.appendChild(input);
          input.click();
        });
        if (!pickedFile) return;
        const asset = {
          file: pickedFile,
          uri: URL.createObjectURL(pickedFile),
          name: pickedFile.name || 'admission_form.jpg',
          mimeType: pickedFile.type || 'image/jpeg',
        };
        setScanSource('upload');
        await uploadAssetForAdmissionScan(asset);
        return;
      }
      const picked = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets?.[0]) return;
      setScanSource('upload');
      await uploadAssetForAdmissionScan(picked.assets[0]);
    } catch (err: any) {
      const msg = err?.message || 'Could not open selected file.';
      setScanWarning(msg);
      Alert.alert('Upload Failed', msg);
    }
  };

  const acquireFromLocalScanner = async (
    filePrefix: string,
    onPhase?: (phase: string) => void
  ): Promise<{ asset: any; scannerName: string }> => {
    const HELPER_URL = 'http://127.0.0.1:4789';
    onPhase?.('Checking Local Scanner...');

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    let health: any = null;
    try {
      const hRes = await fetch(`${HELPER_URL}/health`, { signal: ctrl.signal });
      health = await hRes.json();
    } catch {
      throw new Error(
        'Local Scanner Helper is not running on this PC. Open "scanner-helper\\Start-Scanner-Helper.bat" (or run "Install-AutoStart.bat" once) on this PC, then try Direct Scan again.'
      );
    } finally {
      clearTimeout(timer);
    }

    const scanners: { id: string; name: string }[] = Array.isArray(health?.scanners) ? health.scanners : [];
    setLocalScanners(scanners);
    if (scanners.length === 0 && !health?.naps2_available) {
      throw new Error('No scanner detected on this PC. Please power on the scanner and check USB/driver.');
    }

    const targetId =
      selectedScannerId && scanners.some((s) => s.id === selectedScannerId)
        ? selectedScannerId
        : scanners[0]?.id || '';
    if (targetId && !selectedScannerId) setSelectedScannerId(targetId);

    onPhase?.('Scanning from Hardware Scanner...');
    const scanRes = await fetch(`${HELPER_URL}/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: targetId, dpi: 200 }),
    });
    const scanData = await scanRes.json().catch(() => ({}));
    if (!scanRes.ok || !scanData?.success || !scanData?.dataUrl) {
      throw new Error(scanData?.message || 'Hardware scanner did not return an image.');
    }

    const b64Part = String(scanData.dataUrl).split(',')[1] || '';
    const bin = atob(b64Part);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const rawName = String(scanData.fileName || 'scanned.jpg');
    const fileName = `${filePrefix}_${rawName.replace(/^admission_form_/, '')}`;
    const mimeType = scanData.mimeType || 'image/jpeg';
    const blob = new Blob([bytes], { type: mimeType });
    const fileObj = typeof File !== 'undefined' ? new File([blob], fileName, { type: mimeType }) : blob;
    const objectUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(blob)
      : scanData.dataUrl;

    return {
      asset: { file: fileObj, uri: objectUrl, name: fileName, mimeType },
      scannerName: scanData.scannerName || 'Scanner',
    };
  };

  const handleDirectScannerScan = async () => {
    if (Platform.OS !== 'web') {
      await handleScanAdmissionForm();
      return;
    }
    setScanSource('scanner');
    setScanningForm(true);
    setScanPhaseLabel('Checking Local Scanner...');
    setScanStatusMsg('');
    setScanWarning('');

    try {
      const { asset, scannerName } = await acquireFromLocalScanner('admission_form', setScanPhaseLabel);
      await uploadAssetForAdmissionScan(asset, scannerName);
    } catch (err: any) {
      const msg = err?.message || 'Direct hardware scan failed.';
      setScanWarning(msg);
      Alert.alert('Direct Scan Error', msg);
      setScanningForm(false);
      setScanPhaseLabel('');
      setScanSource('');
    }
  };

  const mergeImageAssetsVertically = async (frontAsset: any, backAsset: any, outputPrefix: string) => {
    const loadImg = (asset: any) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const src = asset?.uri || (asset?.file ? URL.createObjectURL(asset.file) : '');
        if (!src) return reject(new Error('Invalid image for merging'));
        const img = new window.Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Could not load image to merge Front & Back'));
        img.src = src;
      });

    // Auto-trim empty white scanner bed around small cards (Aadhaar, Voter, etc.)
    const getContentBounds = (img: HTMLImageElement) => {
      const iw = img.naturalWidth || 1;
      const ih = img.naturalHeight || 1;
      const scale = Math.min(1, 400 / Math.max(iw, ih));
      const sw = Math.max(1, Math.round(iw * scale));
      const sh = Math.max(1, Math.round(ih * scale));
      const probe = document.createElement('canvas');
      probe.width = sw;
      probe.height = sh;
      const pctx = probe.getContext('2d');
      if (!pctx) return { sx: 0, sy: 0, sw: iw, sh: ih };
      pctx.drawImage(img, 0, 0, sw, sh);
      const { data } = pctx.getImageData(0, 0, sw, sh);

      const marginEdge = 3;
      const isDarkPixel = (idx: number) => data[idx] < 235 || data[idx + 1] < 235 || data[idx + 2] < 235;
      const minRowHits = Math.max(3, Math.floor(sw * 0.01));
      const minColHits = Math.max(3, Math.floor(sh * 0.01));

      let minY = sh, maxY = -1, minX = sw, maxX = -1;
      for (let y = marginEdge; y < sh - marginEdge; y++) {
        let hits = 0;
        for (let x = marginEdge; x < sw - marginEdge; x++) {
          if (isDarkPixel((y * sw + x) * 4)) hits++;
        }
        if (hits >= minRowHits) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
      for (let x = marginEdge; x < sw - marginEdge; x++) {
        let hits = 0;
        for (let y = marginEdge; y < sh - marginEdge; y++) {
          if (isDarkPixel((y * sw + x) * 4)) hits++;
        }
        if (hits >= minColHits) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }

      if (maxX <= minX || maxY <= minY) {
        return { sx: 0, sy: 0, sw: iw, sh: ih };
      }
      const pad = 24;
      const sx = Math.max(0, Math.floor(minX / scale) - pad);
      const sy = Math.max(0, Math.floor(minY / scale) - pad);
      const ex = Math.min(iw, Math.ceil((maxX + 1) / scale) + pad);
      const ey = Math.min(ih, Math.ceil((maxY + 1) / scale) + pad);
      const cw = ex - sx;
      const ch = ey - sy;
      if (cw < 100 || ch < 60) {
        return { sx: 0, sy: 0, sw: iw, sh: ih };
      }
      return { sx, sy, sw: cw, sh: ch };
    };

    const [img1, img2] = await Promise.all([loadImg(frontAsset), loadImg(backAsset)]);
    const c1 = getContentBounds(img1);
    const c2 = getContentBounds(img2);

    // Pack both Front & Back cleanly onto a high-definition portrait A4 page (2480 x 3508 @ 300 DPI)
    // Ensures small text, back-side address, and IDs remain crisp and legible while keeping file size ~500KB-800KB
    const A4_W = 2480;
    const A4_H = 3508;
    const padX = 110;
    const padY = 110;
    const gap = 80;
    const maxW = A4_W - padX * 2;
    const maxTotalH = A4_H - padY * 2 - gap;

    let w1 = Math.min(maxW, Math.max(c1.sw, Math.round(maxW * 0.90)));
    let h1 = Math.round((c1.sh / c1.sw) * w1);
    let w2 = Math.min(maxW, Math.max(c2.sw, Math.round(maxW * 0.90)));
    let h2 = Math.round((c2.sh / c2.sw) * w2);

    if (h1 + h2 > maxTotalH) {
      const fitScale = maxTotalH / (h1 + h2);
      w1 = Math.max(1, Math.round(w1 * fitScale));
      h1 = Math.max(1, Math.round(h1 * fitScale));
      w2 = Math.max(1, Math.round(w2 * fitScale));
      h2 = Math.max(1, Math.round(h2 * fitScale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = A4_W;
    canvas.height = A4_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not supported in this browser');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, A4_W, A4_H);

    const startY = Math.round((A4_H - (h1 + gap + h2)) / 2);
    const x1 = Math.round((A4_W - w1) / 2);
    const x2 = Math.round((A4_W - w2) / 2);

    ctx.drawImage(img1, c1.sx, c1.sy, c1.sw, c1.sh, x1, startY, w1, h1);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(padX, startY + h1 + Math.floor(gap / 2), maxW, 3);
    ctx.drawImage(img2, c2.sx, c2.sy, c2.sw, c2.sh, x2, startY + h1 + gap, w2, h2);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create merged image'))), 'image/jpeg', 0.90);
    });
    const fileName = `${outputPrefix}_front_back.jpg`;
    const fileObj = typeof File !== 'undefined' ? new File([blob], fileName, { type: 'image/jpeg' }) : blob;
    return {
      file: fileObj,
      uri: URL.createObjectURL(blob),
      name: fileName,
      mimeType: 'image/jpeg',
    };
  };

  const directScanEntryDocument = async (documentType: string, appendBack = false) => {
    if (Platform.OS !== 'web') {
      await chooseEntryDocument(documentType);
      return;
    }
    setDocScanError('');
    setScanningDocKey(appendBack ? `${documentType}:back` : documentType);
    try {
      const { asset } = await acquireFromLocalScanner(appendBack ? `${documentType}_back` : documentType);
      if (appendBack && entryDocuments[documentType]) {
        const merged = await mergeImageAssetsVertically(entryDocuments[documentType], asset, documentType);
        setEntryDocuments((old) => ({ ...old, [documentType]: merged }));
      } else {
        setEntryDocuments((old) => ({ ...old, [documentType]: asset }));
      }
    } catch (err: any) {
      const msg = err?.message || 'Direct hardware scan failed.';
      setDocScanError(msg);
      Alert.alert('Direct Scan Error', msg);
    } finally {
      setScanningDocKey(null);
    }
  };

  const viewEntryDocument = (label: string, asset: any) => {
    if (!asset) return;
    const uri = asset.uri || (Platform.OS === 'web' && asset.file ? URL.createObjectURL(asset.file) : '');
    if (!uri) {
      setDocScanError('Preview is not available for this selected file.');
      return;
    }
    const isPdf = /pdf/i.test(String(asset.mimeType || '')) || /\.pdf$/i.test(String(asset.name || ''));
    setPreviewDoc({
      title: label,
      name: asset.name || 'Document',
      uri,
      isPdf,
    });
  };

  useEffect(() => {
    void getUser<any>().then(u => setUserRole(String(u?.role || '')));
  }, []);

  useEffect(() => {
    if (initialScreen) {
      setScreen(initialScreen);
      if (initialScreen === 'entry') clearForm();
      return;
    }
    let target = params?.screen || params?.mode;
    if (!target && typeof window !== 'undefined' && window.location?.search) {
      const sp = new URLSearchParams(window.location.search);
      target = sp.get('screen') || sp.get('mode') || undefined;
    }

    if (target === 'entry' || target === 'add') {
      clearForm();
      setScreen('entry');
    } else if (target === 'details' || target === 'view') {
      setScreen('details');
    }
  }, [params?.screen, params?.mode, initialScreen]);

  const update = useCallback((key: string, value: any) => {
    setForm((old: any) => ({ ...old, [key]: value }));
  }, []);

  const formContextValue = useMemo(() => ({ form, update }), [form, update]);

  const updateVisitor = (no: 1 | 2, key: string, value: any) => {
    const setter = no === 1 ? setVisitor1 : setVisitor2;
    setter((old: any) => ({ ...old, [key]: value }));
  };

  const loadStudents = async () => {
    setListLoading(true);
    setListError('');
    try {
      const data = await api('/api/students?include_inactive=true');
      setStudents(data.students || []);
    } catch (e: any) {
      setListError(e.message || 'Unable to load students');
    } finally {
      setListLoading(false);
    }
  };

  const loadRooms = async () => {
    try {
      const data = await api('/api/rooms');
      setRooms(data.rooms || []);
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  useEffect(() => {
    loadStudents();
    loadRooms();
  }, []);


  const lookupPin = async (field: 'present_pin_code' | 'permanent_pin_code', value: string) => {
    const pin = String(value || '').replace(/\D/g, '').slice(0, 6); update(field, pin);
    if (pin.length !== 6) return;
    try { const response = await fetch('https://api.postalpincode.in/pincode/' + pin); const data = await response.json(); const offices = data?.[0]?.PostOffice || []; if (!offices.length) return; const office = offices[0]; const prefix = field.startsWith('present') ? 'present_' : 'permanent_'; setForm((old: any) => ({ ...old, [field]: pin, [prefix + 'post_office']: office.Name || old[prefix + 'post_office'], [prefix + 'block']: office.Block || old[prefix + 'block'], [prefix + 'police_station']: office.Block || old[prefix + 'police_station'], [prefix + 'district']: office.District || old[prefix + 'district'], [prefix + 'state']: office.State || old[prefix + 'state'] })); } catch { }
  };

  useEffect(() => {
    if (!sameAsPresent) return;
    setForm((old: any) => ({ ...old, permanent_village: old.present_village, permanent_police_station: old.present_police_station, permanent_pin_code: old.present_pin_code, permanent_post_office: old.present_post_office, permanent_block: old.present_block, permanent_district: old.present_district, permanent_state: old.present_state }));
  }, [sameAsPresent, form.present_village, form.present_police_station, form.present_pin_code, form.present_post_office, form.present_block, form.present_district, form.present_state]);

  useEffect(() => {
    const ifsc = String(form.bank_ifsc_code || '').trim().toUpperCase();
    if (ifsc.length !== 11) { setIfscMessage(ifsc ? 'IFSC must be 11 characters' : ''); return; }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) { setIfscMessage('Invalid IFSC format'); return; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setIfscMessage('Finding bank...');
      try { const data = await api('/api/students/bank/ifsc/' + encodeURIComponent(ifsc)); if (!cancelled) { setForm((old: any) => ({ ...old, bank_ifsc_code: ifsc, bank_name: data.bank_name || old.bank_name, bank_branch_name: data.branch_name || old.bank_branch_name, bank_branch_address: data.branch_address || old.bank_branch_address })); setIfscMessage('Bank details found. You may edit them manually.'); } }
      catch (error: any) { if (!cancelled) setIfscMessage(error.message || 'Bank not found; enter details manually'); }
    }, 450);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [form.bank_ifsc_code]);

  const chooseEntryDocument = async (documentType: string) => {
    const allowMultiple = Platform.OS === 'web' && TWO_SIDED_DOCUMENT_KEYS.has(documentType);
    const picked = await DocumentPicker.getDocumentAsync({
      type: ['image/*', 'application/pdf'],
      multiple: allowMultiple,
      copyToCacheDirectory: true,
    });
    if (picked.canceled || !picked.assets?.length) return;
    if (Platform.OS === 'web' && picked.assets.length >= 2) {
      const [first, second] = picked.assets;
      const isAnyPdf = [first, second].some(
        (a: any) => /pdf/i.test(String(a?.mimeType || '')) || /\.pdf$/i.test(String(a?.name || ''))
      );
      if (!isAnyPdf) {
        try {
          const merged = await mergeImageAssetsVertically(first, second, documentType);
          setEntryDocuments((old) => ({ ...old, [documentType]: merged }));
          return;
        } catch (err: any) {
          setDocScanError(err?.message || 'Could not merge Front & Back images');
        }
      }
    }
    setEntryDocuments((old) => ({ ...old, [documentType]: picked.assets[0] }));
  };

  const appendEntryFile = async (fd: FormData, asset: any) => {
    if (Platform.OS === 'web') {
      if (asset.file) {
        fd.append('file', asset.file, asset.name);
        return;
      }
      const response = await fetch(asset.uri);
      fd.append('file', await response.blob(), asset.name);
      return;
    }
    const nativeFile = new ExpoFile(asset.uri);
    fd.append('file', nativeFile as any);
  };

  const uploadEntryDocuments = async (studentId: number) => {
    const selections = Object.entries(entryDocuments);
    if (!selections.length) return 0;

    const current = await api('/api/documents/student/' + studentId);
    const existingDocuments = current.documents || [];
    const token = await getToken();

    for (const [documentType, asset] of selections) {
      const selectedAsset: any = asset;
      const definition = STUDENT_DOCUMENT_TYPES.find((item) => item.key === documentType);
      const existing = existingDocuments.find((item: any) => item.document_type === documentType || (documentType === 'hs_admit_3rd' && item.document_type === 'hs_admit'));
      const fd = new FormData();
      fd.append('document_title', definition?.label || selectedAsset.name);
      if (!existing) {
        fd.append('document_type', documentType);
        fd.append('guardian_visible', 'true');
        fd.append('guardian_download_allowed', 'true');
      }
      await appendEntryFile(fd, selectedAsset);

      const url = existing
        ? API_BASE + '/api/documents/' + existing.id + '/replace'
        : API_BASE + '/api/documents/student/' + studentId;
      const request = {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token },
        body: fd,
      };
      const response = Platform.OS === 'web'
        ? await fetch(url, request as any)
        : await expoFetch(url, request as any);
      if (!response.ok) {
        let message = 'Document upload failed';
        try {
          const data: any = await response.json();
          message = data.message || message;
        } catch { }
        throw new Error(message);
      }
    }
    return selections.length;
  };

  const choice = (
    label: string,
    selected: boolean,
    onPress: () => void
  ) => (
    <TouchableOpacity
      key={label}
      style={[styles.option, selected && styles.selectedOption]}
      onPress={onPress}
    >
      <Text style={selected ? styles.selectedText : styles.optionText}>
        {label}
      </Text>
    </TouchableOpacity>
  );

  const saveStudent = async () => {
    if (saving) return;
    if (!form.registration_no.trim()) {
      Alert.alert('Required', 'Registration Number is required');
      return;
    }

    if (!form.student_name.trim()) {
      Alert.alert('Required', 'Student Name is required');
      return;
    }
    const baseRequired = [
      ['Admission Date', form.admission_date], ['Class', form.class_name], ['Admission Session', form.academic_session],
      ['Date of Birth', form.date_of_birth], ['Father Name', form.father_name], ['Mother Name', form.mother_name],
    ];
    const addressRequired = [
      ['Present Village', form.present_village], ['Present Police Station', form.present_police_station], ['Present PIN Code', form.present_pin_code],
      ['Present Post Office', form.present_post_office], ['Present Block', form.present_block], ['Present District', form.present_district], ['Present State', form.present_state],
      ['Permanent Village', form.permanent_village], ['Permanent Police Station', form.permanent_police_station], ['Permanent PIN Code', form.permanent_pin_code],
      ['Permanent Post Office', form.permanent_post_office], ['Permanent Block', form.permanent_block], ['Permanent District', form.permanent_district], ['Permanent State', form.permanent_state],
    ];
    const requiredList = editingId !== null ? baseRequired : [...baseRequired, ...addressRequired];
    const requiredFields = requiredList.filter(([, value]) => !String(value || '').trim());
    if (requiredFields.length) {
      Alert.alert('Required', 'Complete these mandatory fields:\n' + requiredFields.map(([label]) => '• ' + label).join('\n'));
      return;
    }
    const invalidAadhaar = [['Student Aadhaar', form.aadhaar_no], ['Father Aadhaar', form.father_aadhaar_no], ['Mother Aadhaar', form.mother_aadhaar_no], ['Visitor-1 Aadhaar', visitor1.aadhaar_no], ['Visitor-2 Aadhaar', visitor2.aadhaar_no]].find(([, value]) => value && String(value).length !== 12);
    if (invalidAadhaar) { Alert.alert('Invalid Aadhaar', invalidAadhaar[0] + ' number must be exactly 12 digits.'); return; }
    const invalidMobile = [['Student Mobile', form.mobile_number], ['WhatsApp', form.whatsapp_number], ['Father Mobile', form.father_mobile], ['Mother Mobile', form.mother_mobile], ['Guardian Mobile', form.guardian_mobile], ['Alternate Mobile', form.alternate_mobile], ['Visitor-1 Mobile', visitor1.mobile_number], ['Visitor-2 Mobile', visitor2.mobile_number]].find(([, value]) => value && String(value).length !== 10);
    if (invalidMobile) { Alert.alert('Invalid Mobile Number', invalidMobile[0] + ' must be exactly 10 digits.'); return; }
    const sessionMatch = String(form.academic_session || '').trim().match(/^(\d{4})-(\d{4})$/);
    if (!sessionMatch) { Alert.alert('Invalid Session', 'Use session format 2026-2026 or 2026-2027.'); return; }

    if (duplicateStudent) {
      Alert.alert(
        'Duplicate Registration Number',
        `Registration Number "${form.registration_no.trim()}" is already assigned to:\n\n• Name: ${duplicateStudent.student_name}\n• Class: ${duplicateStudent.class_name || 'N/A'}\n• Session: ${duplicateStudent.session_from ? duplicateStudent.session_from + '-' + duplicateStudent.session_to : 'N/A'}\n\nUnder no circumstances can two students have the same Registration Number.`
      );
      return;
    }

    setSaving(true);
    let studentSaved = false;
    try {
      const { room_number, ...studentFields } = form;
      const selectedRoom = rooms.find((room) => String(room.room_name) === String(room_number));
      const body = {
        ...studentFields,
        session_from: sessionMatch[1],
        session_to: sessionMatch[2],
        registration_no: form.registration_no.trim(),
        room_id: selectedRoom?.id || null,
        school_reg_no: form.mp_reg_no || null,
        council_reg_no: form.hs_reg_no || null,
        visitor1,
        visitor2,
      };

      let studentId: number;
      if (editingId !== null) {
        await api('/api/students/' + editingId, {
          method: 'PUT',
          body: JSON.stringify(body),
        });
        studentId = Number(editingId);
      } else {
        const created = await api('/api/students', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        studentId = Number(created.student.id);
      }
      studentSaved = true;

      const uploaded = await uploadEntryDocuments(studentId);
      Alert.alert(
        'Success',
        (editingId !== null ? 'Student updated successfully' : 'Student added successfully') +
        (uploaded ? ' with ' + uploaded + ' document(s).' : '.')
      );

      clearForm();
      if (initialScreen === 'entry') {
        router.push('/students' as any);
      } else {
        setScreen('details');
      }
      await loadStudents();
    } catch (e: any) {
      Alert.alert(
        studentSaved ? 'Student saved' : 'Error',
        studentSaved
          ? 'Student data was saved, but document upload failed: ' + e.message
          : e.message
      );
      if (studentSaved) await loadStudents();
    } finally {
      setSaving(false);
    }
  };

  const startEdit = async (student: any) => {
    try {
      const data = await api(`/api/students/${student.id}`);
      const s = data.student;
      const next: any = { ...EMPTY_FORM };

      Object.keys(next).forEach((key) => {
        if (key === 'room_number') {
          next[key] = s.room_name || '';
        } else if (key === 'is_handicapped' || key === 'is_orphan') {
          next[key] = !!s[key];
        } else if (key === 'date_of_birth' || key === 'admission_date') {
          next[key] = asDate(s[key]);
        } else {
          next[key] = asText(s[key]);
        }
      });

      if (!next.student_type) next.student_type = 'hostel';
      if (!next.gender) next.gender = 'Female';
      if (!next.mp_reg_no && s.school_reg_no) next.mp_reg_no = asText(s.school_reg_no);
      if (!next.hs_reg_no && s.council_reg_no) next.hs_reg_no = asText(s.council_reg_no);

      const normalizeVisitor = (v: any) => {
        const out: any = { ...EMPTY_VISITOR };
        if (!v) return out;

        Object.keys(out).forEach((key) => {
          out[key] = asText(v[key]);
        });

        if (!out.address_source) out.address_source = 'custom';
        return out;
      };

      next.academic_session = s.session_from && s.session_to ? String(s.session_from) + '-' + String(s.session_to) : '';
      setEditingId(s.id);
      setForm(next);
      setExitBusy(true);
      try { const clearance = await api('/api/students/' + s.id + '/exit-clearance'); setExitClearance(clearance); if (clearance.exit) setExitForm({ dropout_date: String(clearance.exit.dropout_date).slice(0, 10), dropout_reason: clearance.exit.dropout_reason || '' }); } catch { } finally { setExitBusy(false) };
      setVisitor1(normalizeVisitor(s.visitor1));
      setVisitor2(normalizeVisitor(s.visitor2));
      setScreen('entry');
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  const deleteStudent = async (student: any) => {
    if (userRole !== 'super_admin') {
      Alert.alert('Permission Denied', 'Only Super Admin can deactivate or dropout students.');
      return;
    }

    const performDeactivate = async () => {
      try {
        await api('/api/students/' + student.id, { method: 'DELETE' });
        await loadStudents();
        if (Platform.OS === 'web') {
          window.alert(`Student ${student.student_name} marked as Inactive / Dropout successfully.`);
        } else {
          Alert.alert('Success', `Student ${student.student_name} marked as Inactive / Dropout successfully.`);
        }
      } catch (e: any) {
        Alert.alert('Error', e.message);
      }
    };

    if (Platform.OS === 'web') {
      const choice = window.confirm(
        `Are you sure you want to mark ${student.student_name} (Reg: ${student.registration_no}) as Inactive / Dropout?\n\nClick OK to confirm deactivation, or Cancel.`
      );
      if (choice) {
        void performDeactivate();
      }
      return;
    }

    Alert.alert(
      'Deactivate Student',
      `Are you sure you want to mark ${student.student_name} (Reg: ${student.registration_no}) as Inactive / Dropout?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Open Dropout & TC Form', onPress: () => void startEdit(student) },
        { text: 'Deactivate Now', style: 'destructive', onPress: () => void performDeactivate() },
      ]
    );
  };

  const refreshExitClearance = async (id = editingId) => { if (!id) return; setExitBusy(true); try { setExitClearance(await api('/api/students/' + id + '/exit-clearance')) } catch (e: any) { Alert.alert('Clearance', e.message) } finally { setExitBusy(false) } };
  const saveDropout = async () => {
    if (userRole !== 'super_admin') {
      Alert.alert('Permission Denied', 'Only Super Admin can mark student as dropout.');
      return;
    }
    if (!editingId) return;
    if (!exitForm.dropout_date || !exitForm.dropout_reason.trim()) return Alert.alert('Required', 'Dropout date and reason are required.');
    setExitBusy(true);
    try {
      await api('/api/students/' + editingId + '/dropout', { method: 'POST', body: JSON.stringify(exitForm) });
      await refreshExitClearance(editingId);
      await loadStudents();
      Alert.alert('Saved', 'Student marked as Dropout.')
    } catch (e: any) {
      Alert.alert('Dropout', e.message)
    } finally {
      setExitBusy(false)
    }
  };
  const issueAndPrintTc = async () => { if (!editingId) return; setExitBusy(true); try { const d = await api('/api/students/' + editingId + '/transfer-certificate', { method: 'POST' }); setExitClearance(d); const st = d.student, ex = d.exit, session = [st.session_from, st.session_to].filter(Boolean).join('-'), monthly = Number(d.monthly_fee_due_total || 0); const html = `<style>@page{size:A4;margin:18mm}body{font:15px Georgia,serif;color:#111}.sheet{border:2px solid #174c36;padding:28px;min-height:245mm}header{text-align:center;border-bottom:2px solid #174c36;padding-bottom:14px}h1{margin:6px;font-size:24px}h2{text-align:center;text-decoration:underline;margin:34px 0}.row{display:grid;grid-template-columns:190px 1fr;border-bottom:1px dotted #777;padding:10px 0}.note{margin-top:25px;padding:12px;border:1px solid #999}.sign{display:flex;justify-content:space-between;margin-top:70px}</style><div class="sheet"><header><h1>Al-Ameen Mission Academy Memari</h1><div>Memari, Purba Bardhaman - 713146</div></header><h2>TRANSFER CERTIFICATE</h2><div class="row"><b>Student Name</b><span>${st.student_name}</span></div><div class="row"><b>Registration No.</b><span>${st.registration_no}</span></div><div class="row"><b>Class</b><span>${st.class_name || '-'}</span></div><div class="row"><b>Academic Session</b><span>${session || '-'}</span></div><div class="row"><b>Guardian Name</b><span>${st.guardian_name || st.father_name || '-'}</span></div><div class="row"><b>Dropout Date</b><span>${String(ex.dropout_date).slice(0, 10)}</span></div><div class="row"><b>Reason</b><span>${ex.dropout_reason}</span></div><div class="note"><b>Monthly Fees Due:</b> ${monthly > 0 ? 'Rs. ' + monthly.toFixed(2) : 'No due'}${monthly > 0 ? '<br/>The outstanding monthly fees remain payable.' : ''}</div><div class="sign"><span>Prepared By</span><span>Guardian</span><span>Principal / Administrator</span></div></div>`; await Print.printAsync({ html }); } catch (e: any) { Alert.alert('TC cannot be issued', e.message) } finally { setExitBusy(false) } };

  const copyPresentToPermanent = () => {
    setForm((old: any) => ({
      ...old,
      permanent_village: old.present_village,
      permanent_police_station: old.present_police_station,
      permanent_pin_code: old.present_pin_code,
      permanent_post_office: old.present_post_office,
      permanent_block: old.present_block,
      permanent_district: old.present_district,
      permanent_state: old.present_state,
    }));
  };

  const copyAddressToVisitor = (
    no: 1 | 2,
    source: 'present' | 'permanent'
  ) => {
    const prefix = source === 'present' ? 'present_' : 'permanent_';

    const data = {
      village: form[`${prefix}village`],
      police_station: form[`${prefix}police_station`],
      pin_code: form[`${prefix}pin_code`],
      post_office: form[`${prefix}post_office`],
      block: form[`${prefix}block`],
      district: form[`${prefix}district`],
      state: form[`${prefix}state`],
      address_source: source,
    };

    const setter = no === 1 ? setVisitor1 : setVisitor2;
    setter((old: any) => ({ ...old, ...data }));
  };

  const renderVisitor = (no: 1 | 2, title: string, visitor: any) => (
    <View>
      <SectionTitle>{title}</SectionTitle>

      <FormRow>
        <FormCol>
          <LabeledField
            label="Name"
            value={visitor.visitor_name}
            onChangeText={(v: string) => updateVisitor(no, 'visitor_name', v)}
          />
        </FormCol>
        <FormCol>
          <LabeledField
            label="Relation"
            value={visitor.relation}
            onChangeText={(v: string) => updateVisitor(no, 'relation', v)}
          />
        </FormCol>
      </FormRow>

      <FormRow>
        <FormCol>
          <DigitField label="Mobile Number" value={visitor.mobile_number} length={10} onChangeText={(v: string) => updateVisitor(no, 'mobile_number', v)} />
        </FormCol>
        <FormCol>
          <DigitField label="Aadhaar Number" value={visitor.aadhaar_no} length={12} onChangeText={(v: string) => updateVisitor(no, 'aadhaar_no', v)} />
        </FormCol>
      </FormRow>

      <FormRow>
        <FormCol>
          <LabeledField
            label="Email ID"
            value={visitor.email}
            onChangeText={(v: string) => updateVisitor(no, 'email', v)}
          />
        </FormCol>
        <FormCol />
      </FormRow>

      <FormRow>
        <FormCol full>
          <View style={styles.fieldWrap}>
            <Text style={styles.fieldLabel}>Address source</Text>
            <View style={styles.options}>
              {choice(
                'Present Address',
                visitor.address_source === 'present',
                () => copyAddressToVisitor(no, 'present')
              )}
              {choice(
                'Permanent Address',
                visitor.address_source === 'permanent',
                () => copyAddressToVisitor(no, 'permanent')
              )}
              {choice(
                'Custom',
                visitor.address_source === 'custom',
                () => updateVisitor(no, 'address_source', 'custom')
              )}
            </View>
          </View>
        </FormCol>
      </FormRow>

      <FormRow>
        <FormCol>
          <LabeledField
            label="Village"
            value={visitor.village}
            onChangeText={(v: string) => updateVisitor(no, 'village', v)}
          />
        </FormCol>
        <FormCol>
          <LabeledField
            label="Police Station"
            value={visitor.police_station}
            onChangeText={(v: string) => updateVisitor(no, 'police_station', v)}
          />
        </FormCol>
      </FormRow>

      <FormRow>
        <FormCol>
          <LabeledField
            label="PIN Code"
            value={visitor.pin_code}
            onChangeText={(v: string) => updateVisitor(no, 'pin_code', v)}
          />
        </FormCol>
        <FormCol>
          <LabeledField
            label="Post Office"
            value={visitor.post_office}
            onChangeText={(v: string) => updateVisitor(no, 'post_office', v)}
          />
        </FormCol>
      </FormRow>

      <FormRow>
        <FormCol>
          <LabeledField
            label="Block"
            value={visitor.block}
            onChangeText={(v: string) => updateVisitor(no, 'block', v)}
          />
        </FormCol>
        <FormCol>
          <LabeledField
            label="District"
            value={visitor.district}
            onChangeText={(v: string) => updateVisitor(no, 'district', v)}
          />
        </FormCol>
      </FormRow>

      <FormRow>
        <FormCol>
          <LabeledField
            label="State"
            value={visitor.state}
            onChangeText={(v: string) => updateVisitor(no, 'state', v)}
          />
        </FormCol>
        <FormCol />
      </FormRow>
    </View>
  );

  const handleStudentMenuSelect = (path: string) => {
    setMenuOpen(false);
    if (path === '/students?screen=details' || path === '/students') {
      clearForm();
      if (initialScreen === 'entry') {
        router.push('/students' as any);
      } else {
        setScreen('details');
      }
    } else if (path === '/student-entry' || path === '/students?screen=entry') {
      clearForm();
      setScreen('entry');
    } else {
      router.push(path as any);
    }
  };

  if (screen === 'details') {
    return <SafeAreaView style={styles.container}>
      <ScrollView ref={detailsScrollRef} contentContainerStyle={styles.content}>
        <AcademyHeader />
        <TopInstitutionNav />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
          <H1>Students</H1>
          <StudentMenuActions
            onStudentEntry={() => {
              clearForm();
              setScreen('entry');
            }}
            onSelect={handleStudentMenuSelect}
          />
        </View>
        <StudentDirectory
          students={students}
          loading={listLoading}
          error={listError}
          onRefresh={loadStudents}
          onEdit={startEdit}
          onDeactivate={deleteStudent}
          canDeactivate={userRole === 'super_admin'}
          initialStatus={params?.status || 'all'}
          initialSearch={params?.search || ''}
          initialYear={params?.year || 'all'}
          initialClass={params?.className || 'all'}
        />
      </ScrollView>
      <ScrollNavigationButtons scrollRef={detailsScrollRef} />
      <StudentMenu
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        onSelect={handleStudentMenuSelect}
      />
    </SafeAreaView>;
  }

  return (
    <StudentFormContext.Provider value={formContextValue}>
      <SafeAreaView style={styles.container}>
        <ScrollView
          ref={entryScrollRef}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <AcademyHeader />
          <TopInstitutionNav />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
            <H1>{editingId !== null ? 'Edit Student' : 'Student Entry'}</H1>
            <StudentMenuActions
              onStudentEntry={() => {
                clearForm();
                setScreen('entry');
              }}
              onSelect={handleStudentMenuSelect}
            />
          </View>

          {editingId !== null && (
            <Text style={styles.editing}>Editing Student</Text>
          )}

          <View style={styles.scanCard}>
            <View style={styles.scanHeader}>
              <View style={{ flex: 1, minWidth: 220 }}>
                <Text style={styles.scanTitle}>Scan Admission Form (Auto-Fill)</Text>
                <Text style={styles.scanSub}>
                  Upload scanned form photo to auto-fill Student, Parent, Address, Visitor &amp; Bank fields. Review &amp; correct before Save.
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {Platform.OS === 'web' && (
                  <TouchableOpacity
                    disabled={scanningForm}
                    style={[styles.scanBtn, { backgroundColor: '#0f766e' }, scanningForm && { opacity: 0.6 }]}
                    onPress={handleDirectScannerScan}
                  >
                    <Text style={styles.scanBtnText}>
                      {scanningForm && scanSource === 'scanner' ? (scanPhaseLabel || 'Scanning...') : 'Direct Scan (Scanner)'}
                    </Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  disabled={scanningForm}
                  style={[styles.scanBtn, scanningForm && { opacity: 0.6 }]}
                  onPress={handleScanAdmissionForm}
                >
                  <Text style={styles.scanBtnText}>
                    {scanningForm && scanSource === 'upload' ? (scanPhaseLabel || 'Reading Form...') : (Platform.OS === 'web' ? 'Upload Form Image' : 'Scan / Upload Admission Form')}
                  </Text>
                </TouchableOpacity>
                {userRole === 'super_admin' && geminiConfigured === false && (
                  <TouchableOpacity
                    style={styles.scanKeyBtn}
                    onPress={() => setShowGeminiConfig((v) => !v)}
                  >
                    <Text style={styles.scanKeyBtnText}>Set AI Key</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {Platform.OS === 'web' && localScanners.length > 1 && (
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
                <Text style={{ fontSize: 12, color: '#334155', fontWeight: '700' }}>Scanner:</Text>
                {localScanners.map((sc) => (
                  <TouchableOpacity
                    key={sc.id}
                    onPress={() => setSelectedScannerId(sc.id)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                      borderRadius: 6,
                      borderWidth: 1,
                      borderColor: selectedScannerId === sc.id ? '#0f766e' : '#cbd5e1',
                      backgroundColor: selectedScannerId === sc.id ? '#ccfbf1' : '#fff',
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '600', color: selectedScannerId === sc.id ? '#0f766e' : '#334155' }}>
                      {sc.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {showGeminiConfig && userRole === 'super_admin' && (
              <View style={styles.scanKeyBox}>
                <Text style={{ fontSize: 12, color: '#334155', fontWeight: '600' }}>
                  Paste free Gemini API Key (from aistudio.google.com) for 98% handwritten accuracy:
                </Text>
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                  <TextInput
                    value={geminiKeyInput}
                    onChangeText={setGeminiKeyInput}
                    placeholder="AIzaSy..."
                    secureTextEntry
                    style={styles.scanKeyInput}
                  />
                  <TouchableOpacity
                    disabled={savingGeminiKey}
                    style={[styles.scanBtn, { backgroundColor: '#16a34a' }]}
                    onPress={handleSaveGeminiKey}
                  >
                    <Text style={styles.scanBtnText}>{savingGeminiKey ? 'Saving...' : 'Save Key'}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {!!scanStatusMsg && <Text style={styles.scanSuccess}>{scanStatusMsg}</Text>}
            {!!scanWarning && <Text style={styles.scanWarn}>{scanWarning}</Text>}
          </View>

          <SectionTitle>Student Necessary Details</SectionTitle>

          <FormRow>
            <FormCol>
              <View>
                <LabeledField
                  label="Registration No *"
                  field="registration_no"
                  placeholder="Enter Registration No"
                  style={
                    typedReg.length > 0
                      ? duplicateStudent
                        ? { borderColor: '#d92d20', borderWidth: 2 }
                        : { borderColor: '#16803a', borderWidth: 2 }
                      : undefined
                  }
                />
                {typedReg.length > 0 && (
                  <Text
                    style={{
                      color: duplicateStudent ? '#d92d20' : '#16803a',
                      fontWeight: '700',
                      fontSize: 12,
                      marginTop: -6,
                      marginBottom: 10,
                    }}
                  >
                    {duplicateStudent
                      ? `⚠️ Registration No (${form.registration_no}) is already used by: ${duplicateStudent.student_name} (${duplicateStudent.class_name || 'Class N/A'})`
                      : '✓ Registration No is available'}
                  </Text>
                )}
              </View>
            </FormCol>
            <FormCol>
              <LabeledField label="Monthly Fees" field="monthly_fees" />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="Student Name *" field="student_name" />
            </FormCol>
            <FormCol>
              <DigitField label="Mobile Number" field="mobile_number" length={10} onChangeText={(value: string) => setForm((old: any) => ({ ...old, mobile_number: value, whatsapp_number: value, father_mobile: value }))} />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="Admission No" field="admission_no" />
            </FormCol>
            <FormCol>
              <DatePickerField label="Admission Date *" value={form.admission_date} onChange={v => update('admission_date', v)} />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <DigitField label="WhatsApp Number" field="whatsapp_number" length={10} />
            </FormCol>
            <FormCol>
              <View style={styles.fieldWrap}>
                <Text style={styles.fieldLabel}>Class Name *</Text>
                <Select
                  label="Class Name"
                  value={normalizeStudentClass(form.class_name)}
                  onChange={value => update('class_name', value)}
                  style={styles.selectInput}
                  options={[
                    { value: '', label: 'Select Class' },
                    ...[...new Set([...STUDENT_CLASSES, ...(form.class_name ? [normalizeStudentClass(form.class_name)] : [])])]
                      .filter(isVisibleStudentClass).map(value => ({ value, label: value })),
                  ]}
                />
              </View>
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="Roll No" field="roll_no" />
            </FormCol>
            <FormCol>
              <LabeledField label="Email ID" field="email" />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <View style={styles.fieldWrap}>
                <Text style={styles.fieldLabel}>Admission Session *</Text>
                <Select label="Select Admission Session" value={form.academic_session} onChange={value => update('academic_session', value)} style={styles.selectInput} options={[{ value: '', label: 'Select Session' }, ...SESSION_OPTIONS.map(value => ({ value, label: value }))]} />
              </View>
            </FormCol>
            <FormCol>
              <View style={styles.fieldWrap}>
                <Text style={styles.fieldLabel}>Room No</Text>
                <Select label="Select Room" value={form.room_number} onChange={value => update('room_number', value)} style={styles.selectInput} searchable options={[{ value: '', label: 'Select Room' }, ...rooms.map(room => ({ value: String(room.room_name), label: String(room.room_name) }))]} />
              </View>
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <View style={styles.fieldWrap}>
                <Text style={styles.fieldLabel}>Student Type</Text>
                <View style={styles.options}>
                  {choice(
                    'Hostel',
                    form.student_type === 'hostel',
                    () => update('student_type', 'hostel')
                  )}
                  {choice(
                    'Day Scholar',
                    form.student_type === 'day_scholar',
                    () => update('student_type', 'day_scholar')
                  )}
                </View>
              </View>
            </FormCol>
            <FormCol />
          </FormRow>

          <SectionTitle>Student Information</SectionTitle>

          <FormRow>
            <FormCol>
              <DatePickerField label="Date of Birth *" value={form.date_of_birth} onChange={value => update('date_of_birth', value)} />
            </FormCol>
            <FormCol>
              <View style={styles.fieldWrap}>
                <Text style={styles.fieldLabel}>Gender</Text>
                <View style={styles.options}>
                  {['Male', 'Female', 'Other'].map((item) =>
                    choice(
                      item,
                      form.gender === item,
                      () => update('gender', item)
                    )
                  )}
                </View>
              </View>
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <DigitField label="Aadhaar No" field="aadhaar_no" length={12} />
            </FormCol>
            <FormCol>
              <LabeledField label="Caste Name" field="caste_name" />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <View style={styles.fieldWrap}>
                <Text style={styles.fieldLabel}>Blood Group</Text>
                <Select label="Select Blood Group" value={form.blood_group} onChange={value => update('blood_group', value)} style={styles.selectInput} options={BLOOD_GROUPS.map(value => ({ value, label: value || 'Select Blood Group' }))} />
              </View>
            </FormCol>
            <FormCol>
              <LabeledField label="Admitted School Name" field="admitted_school_name" />
              {!!form.admitted_school_name && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: -5, marginBottom: 10 }}>{[...new Set(students.map(item => String(item.admitted_school_name || '').trim()).filter(Boolean))].filter(name => name.toLowerCase().includes(String(form.admitted_school_name).toLowerCase()) && name !== form.admitted_school_name).slice(0, 6).map(name => <TouchableOpacity key={name} onPress={() => update('admitted_school_name', name)} style={{ paddingHorizontal: 10, paddingVertical: 7, backgroundColor: '#e8f1fb', borderRadius: 15 }}><Text>{name}</Text></TouchableOpacity>)}</View>}
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="Stream" field="stream" />
            </FormCol>
            <FormCol>
              <LabeledField label="MP Reg No" field="mp_reg_no" placeholder="Enter MP Reg No" />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="MP Roll No" field="mp_roll_no" placeholder="Enter MP Roll No" />
            </FormCol>
            <FormCol>
              <LabeledField label="MP Marks" field="mp_marks" placeholder="Enter MP Marks" />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="MP Board" field="mp_board" placeholder="Enter MP Board (e.g. WBBSE)" />
            </FormCol>
            <FormCol>
              <LabeledField label="MP Passing Year" field="mp_year" placeholder="Enter MP Year (e.g. 2025)" />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="HS Reg No" field="hs_reg_no" placeholder="Enter HS Reg No" />
            </FormCol>
            <FormCol>
              <LabeledField label="HS Roll No" field="hs_roll_no" placeholder="Enter HS Roll No" />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="HS Marks" field="hs_marks" placeholder="Enter HS Marks" />
            </FormCol>
            <FormCol>
              <LabeledField label="HS Board" field="hs_board" placeholder="Enter HS Board (e.g. WBCHSE)" />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="HS Passing Year" field="hs_year" placeholder="Enter HS Year (e.g. 2027)" />
            </FormCol>
            <FormCol />
          </FormRow>

          <FormRow>
            <FormCol>
              <View style={styles.fieldWrap}>
                <Text style={styles.fieldLabel}>Handicapped</Text>
                <View style={styles.options}>
                  {choice(
                    'Yes',
                    form.is_handicapped === true,
                    () => update('is_handicapped', true)
                  )}
                  {choice(
                    'No',
                    form.is_handicapped === false,
                    () => update('is_handicapped', false)
                  )}
                </View>
              </View>
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <View style={styles.fieldWrap}>
                <Text style={styles.fieldLabel}>Orphan</Text>
                <View style={styles.options}>
                  {choice(
                    'Yes',
                    form.is_orphan === true,
                    () => update('is_orphan', true)
                  )}
                  {choice(
                    'No',
                    form.is_orphan === false,
                    () => update('is_orphan', false)
                  )}
                </View>
              </View>
            </FormCol>
            <FormCol>
              <LabeledField
                label="Previous Branch Name"
                field="previous_branch_name"
              />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField
                label="Banglarshiksha ID"
                field="banglarshiksha_id"
              />
            </FormCol>
            <FormCol>
              <LabeledField label="APAAR ID" field="apaar_id" />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="Kanyashree ID" field="kanyashree_id" />
            </FormCol>
            <FormCol>
              <LabeledField label="PEN No" field="pen_no" />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField
                label="Kanyashree Status"
                field="kanyashree_status"
                placeholder="e.g. জমা হয়েছে / K1 Added (Date) / K2 Applied (Date)"
              />
            </FormCol>
            <FormCol>
              <LabeledField label="Aikyashree ID" field="aikyashree_id" />
            </FormCol>
          </FormRow>

          <SectionTitle>Parents Information</SectionTitle>

          <FormRow>
            <FormCol>
              <LabeledField label="Father Name *" field="father_name" />
            </FormCol>
            <FormCol>
              <DigitField label="Father Aadhaar No" field="father_aadhaar_no" length={12} />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <View style={styles.fieldWrap}>
                <Text style={styles.fieldLabel}>Father Qualification</Text>
                <Select label="Select Qualification" value={form.father_qualification} onChange={value => update('father_qualification', value)} style={styles.selectInput} options={PARENT_QUALIFICATIONS.map(value => ({ value, label: value }))} searchable />
              </View>
            </FormCol>
            <FormCol>
              <View style={styles.fieldWrap}>
                <Text style={styles.fieldLabel}>Father Occupation</Text>
                <Select label="Select Occupation" value={form.father_occupation} onChange={value => update('father_occupation', value)} style={styles.selectInput} options={PARENT_OCCUPATIONS.map(value => ({ value, label: value }))} searchable />
              </View>
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField
                label="Father Annual Income"
                field="father_annual_income"
              />
            </FormCol>
            <FormCol>
              <DigitField label="Father Mobile No" field="father_mobile" length={10} />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="Mother Name *" field="mother_name" />
            </FormCol>
            <FormCol>
              <DigitField label="Mother Aadhaar No" field="mother_aadhaar_no" length={12} />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <View style={styles.fieldWrap}>
                <Text style={styles.fieldLabel}>Mother Qualification</Text>
                <Select label="Select Qualification" value={form.mother_qualification} onChange={value => update('mother_qualification', value)} style={styles.selectInput} options={PARENT_QUALIFICATIONS.map(value => ({ value, label: value }))} searchable />
              </View>
            </FormCol>
            <FormCol>
              <View style={styles.fieldWrap}>
                <Text style={styles.fieldLabel}>Mother Occupation</Text>
                <Select label="Select Occupation" value={form.mother_occupation} onChange={value => update('mother_occupation', value)} style={styles.selectInput} options={PARENT_OCCUPATIONS.map(value => ({ value, label: value }))} searchable />
              </View>
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField
                label="Mother Annual Income"
                field="mother_annual_income"
              />
            </FormCol>
            <FormCol>
              <DigitField label="Mother Mobile No" field="mother_mobile" length={10} />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="Guardian Name" field="guardian_name" />
            </FormCol>
            <FormCol>
              <DigitField label="Guardian Mobile" field="guardian_mobile" length={10} />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <DigitField label="Alternate Mobile" field="alternate_mobile" length={10} />
            </FormCol>
            <FormCol />
          </FormRow>

          <SectionTitle>Address Details</SectionTitle>

          <Text style={styles.subSection}>Present Address (All fields mandatory)</Text>

          <FormRow>
            <FormCol>
              <LabeledField label="Village" field="present_village" />
            </FormCol>
            <FormCol>
              <LabeledField
                label="Police Station"
                field="present_police_station"
              />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="PIN Code" field="present_pin_code" onChangeText={(value: string) => lookupPin('present_pin_code', value)} keyboardType="number-pad" maxLength={6} />
            </FormCol>
            <FormCol>
              <LabeledField label="Post Office" field="present_post_office" />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="Block" field="present_block" />
            </FormCol>
            <FormCol>
              <LabeledField label="District" field="present_district" />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="State" field="present_state" />
            </FormCol>
            <FormCol />
          </FormRow>

          <Text style={styles.subSection}>Permanent Address (All fields mandatory)</Text>

          <TouchableOpacity style={styles.copyButton} onPress={() => { const next = !sameAsPresent; setSameAsPresent(next); if (next) copyPresentToPermanent(); }}><Text style={styles.copyButtonText}>{sameAsPresent ? '[x]' : '[ ]'} Same as Present Address</Text></TouchableOpacity>

          <FormRow>
            <FormCol>
              <LabeledField label="Village" field="permanent_village" />
            </FormCol>
            <FormCol>
              <LabeledField
                label="Police Station"
                field="permanent_police_station"
              />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="PIN Code" field="permanent_pin_code" onChangeText={(value: string) => lookupPin('permanent_pin_code', value)} keyboardType="number-pad" maxLength={6} />
            </FormCol>
            <FormCol>
              <LabeledField
                label="Post Office"
                field="permanent_post_office"
              />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="Block" field="permanent_block" />
            </FormCol>
            <FormCol>
              <LabeledField label="District" field="permanent_district" />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="State" field="permanent_state" />
            </FormCol>
            <FormCol />
          </FormRow>

          <SectionTitle>Student Account Details</SectionTitle>

          <FormRow>
            <FormCol>
              <LabeledField label="Account No" field="bank_account_no" keyboardType="numeric" />
            </FormCol>
            <FormCol>
              <LabeledField label="IFSC Code" field="bank_ifsc_code" maxLength={11} autoCapitalize="characters" onChangeText={(value: string) => update('bank_ifsc_code', value.replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 11))} />
              {!!ifscMessage && <Text style={{ color: ifscMessage.startsWith('Bank details found') ? '#16803a' : '#b54708', fontWeight: '700', marginTop: -7, marginBottom: 9 }}>{ifscMessage}</Text>}
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol>
              <LabeledField label="Bank Name (editable)" field="bank_name" />
            </FormCol>
            <FormCol>
              <LabeledField label="Branch Name (editable)" field="bank_branch_name" />
            </FormCol>
          </FormRow>

          <FormRow>
            <FormCol full>
              <LabeledField
                label="Branch Address"
                field="bank_branch_address"
              />
            </FormCol>
          </FormRow>

          {renderVisitor(1, 'Visitor-1 Information', visitor1)}
          {renderVisitor(2, 'Visitor-2 Information', visitor2)}

          <SectionTitle>Student Documents (Optional)</SectionTitle>
          <Text style={styles.documentHint}>
            Select an image/PDF or click Direct Scan on any row. It will upload when the student is saved.
          </Text>
          {!!docScanError && (
            <Text style={[styles.scanWarn, { marginBottom: 8 }]}>{docScanError}</Text>
          )}
          <View style={styles.documentGrid}>
            {STUDENT_DOCUMENT_TYPES.map((item) => {
              const selected = entryDocuments[item.key];
              const isRowScanning = scanningDocKey === item.key;
              const isBackScanning = scanningDocKey === `${item.key}:back`;
              const isAnyScanning = scanningForm || Boolean(scanningDocKey);
              const selectedIsPdf = Boolean(
                selected && (/pdf/i.test(String(selected.mimeType || '')) || /\.pdf$/i.test(String(selected.name || '')))
              );
              const canScanBack =
                Platform.OS === 'web' &&
                Boolean(selected) &&
                !selectedIsPdf &&
                TWO_SIDED_DOCUMENT_KEYS.has(item.key);
              return (
                <View key={item.key} style={[styles.documentCol, !isTwoCol && styles.documentColMobile]}>
                  <View style={styles.documentRow}>
                    <View style={styles.documentTextArea}>
                      <Text style={styles.documentLabel}>{item.label}</Text>
                      <Text numberOfLines={1} style={styles.documentFileName}>
                        {selected ? selected.name : 'No file selected'}
                      </Text>
                    </View>
                    {selected && (
                      <TouchableOpacity
                        style={styles.documentViewButton}
                        onPress={() => viewEntryDocument(item.label, selected)}
                        disabled={saving}
                      >
                        <Text style={styles.documentButtonText}>View</Text>
                      </TouchableOpacity>
                    )}
                    {canScanBack && (
                      <TouchableOpacity
                        style={[styles.documentScanBackButton, isAnyScanning && { opacity: 0.6 }]}
                        onPress={() => directScanEntryDocument(item.key, true)}
                        disabled={saving || isAnyScanning}
                      >
                        <Text style={styles.documentButtonText}>
                          {isBackScanning ? 'Scanning...' : '+ Scan Back'}
                        </Text>
                      </TouchableOpacity>
                    )}
                    {Platform.OS === 'web' && (
                      <TouchableOpacity
                        style={[styles.documentScanButton, isAnyScanning && { opacity: 0.6 }]}
                        onPress={() => directScanEntryDocument(item.key, false)}
                        disabled={saving || isAnyScanning}
                      >
                        <Text style={styles.documentButtonText}>
                          {isRowScanning ? 'Scanning...' : 'Direct Scan'}
                        </Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={[styles.documentButton, isAnyScanning && { opacity: 0.6 }]}
                      onPress={() => chooseEntryDocument(item.key)}
                      disabled={saving || isAnyScanning}
                    >
                      <Text style={styles.documentButtonText}>
                        {selected ? 'Change' : 'Choose'}
                      </Text>
                    </TouchableOpacity>
                    {selected && (
                      <TouchableOpacity
                        style={styles.documentRemove}
                        onPress={() => setEntryDocuments((old) => {
                          const next = { ...old };
                          delete next[item.key];
                          return next;
                        })}
                        disabled={saving}
                      >
                        <Text style={styles.documentRemoveText}>Remove</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })}
          </View>

          {editingId !== null && userRole === 'super_admin' && <View style={styles.exitPanel}><SectionTitle>Dropout & Transfer Certificate</SectionTitle><DatePickerField label="Dropout Date" value={exitForm.dropout_date} onChange={v => setExitForm(x => ({ ...x, dropout_date: v }))} /><LabeledField label="Reason for Dropout" value={exitForm.dropout_reason} onChangeText={(v: string) => setExitForm(x => ({ ...x, dropout_reason: v }))} /><TouchableOpacity disabled={exitBusy} style={styles.clearanceButton} onPress={() => refreshExitClearance()}><Text style={styles.actionText}>{exitBusy ? 'Checking...' : 'Check SDF, Library & Fees Clearance'}</Text></TouchableOpacity>{exitClearance && <View style={styles.clearanceBox}><Text style={exitClearance.sdf_dues?.length ? styles.blockedText : styles.clearText}>SDF: {exitClearance.sdf_dues?.length ? 'Due â€” TC blocked' : 'Clear'}</Text><Text style={exitClearance.library_dues?.length ? styles.blockedText : styles.clearText}>Library Book: {exitClearance.library_dues?.length ? 'Due â€” TC blocked' : 'Clear'}</Text><Text style={styles.feeDueText}>Monthly Fees Due: â‚¹{Number(exitClearance.monthly_fee_due_total || 0).toFixed(2)} (will be printed on TC)</Text></View>}<View style={styles.exitActions}><TouchableOpacity disabled={exitBusy} style={styles.dropoutButton} onPress={saveDropout}><Text style={styles.actionText}>Save Dropout</Text></TouchableOpacity><TouchableOpacity disabled={exitBusy || !exitClearance?.exit || exitClearance?.tc_blocked} style={[styles.tcButton, (exitBusy || !exitClearance?.exit || exitClearance?.tc_blocked) && styles.disabledButton]} onPress={issueAndPrintTc}><Text style={styles.actionText}>Preview / Print TC Form</Text></TouchableOpacity></View></View>}

          <View style={styles.saveArea}>
            <Button
              title={
                editingId !== null
                  ? 'Update Student'
                  : 'Add Student'
              }
              onPress={saveStudent}
              disabled={saving || Boolean(duplicateStudent)}
            />
            {Boolean(duplicateStudent) && (
              <Text style={{ color: '#d92d20', fontWeight: '700', textAlign: 'center', marginTop: 8 }}>
                Registration Number already exists. Two students cannot have the same Registration Number.
              </Text>
            )}
            {saving && (
              <Text style={styles.savingText}>Saving student and documents...</Text>
            )}

            {editingId !== null && (
              <TouchableOpacity
                style={styles.cancel}
                onPress={() => {
                  clearForm();
                  if (initialScreen === 'entry') {
                    router.push('/students' as any);
                  } else {
                    setScreen('details');
                  }
                }}
              >
                <Text style={styles.cancelText}>Cancel Edit</Text>
              </TouchableOpacity>
            )}
          </View>

        </ScrollView>
        <ScrollNavigationButtons scrollRef={entryScrollRef} />

        <Modal
          visible={Boolean(previewDoc)}
          transparent
          animationType="fade"
          onRequestClose={() => setPreviewDoc(null)}
        >
          <View style={styles.docModalBackdrop}>
            <View style={styles.docModalCard}>
              <View style={styles.docModalHeader}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={styles.docModalTitle}>{previewDoc?.title}</Text>
                  <Text numberOfLines={1} style={styles.docModalSub}>{previewDoc?.name}</Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {Platform.OS === 'web' && previewDoc?.uri && (
                    <TouchableOpacity
                      style={[styles.documentButton, { backgroundColor: '#0284c7' }]}
                      onPress={() => {
                        let targetUrl = previewDoc.uri;
                        if (targetUrl.startsWith('data:')) {
                          const [hdr, b64] = targetUrl.split(',');
                          const mime = (hdr.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
                          const bin = atob(b64 || '');
                          const arr = new Uint8Array(bin.length);
                          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
                          targetUrl = URL.createObjectURL(new Blob([arr], { type: mime }));
                        }
                        window.open(targetUrl, '_blank');
                      }}
                    >
                      <Text style={styles.documentButtonText}>Open Tab</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={[styles.documentButton, { backgroundColor: '#dc2626' }]}
                    onPress={() => setPreviewDoc(null)}
                  >
                    <Text style={styles.documentButtonText}>Close</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <View style={styles.docModalBody}>
                {previewDoc?.isPdf ? (
                  Platform.OS === 'web' ? (
                    React.createElement('iframe', {
                      src: previewDoc.uri,
                      title: previewDoc.name,
                      style: { width: '100%', height: '100%', border: 'none', backgroundColor: '#fff' },
                    })
                  ) : (
                    <Text style={{ color: '#334155', fontWeight: '600' }}>PDF attached: {previewDoc.name}</Text>
                  )
                ) : (
                  !!previewDoc?.uri && (
                    <Image
                      source={{ uri: previewDoc.uri }}
                      resizeMode="contain"
                      style={{ width: '100%', height: '100%' }}
                    />
                  )
                )}
              </View>
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </StudentFormContext.Provider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f3f6f9',
  },

  content: {
    padding: 14,
    paddingBottom: 60,
  },

  editing: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 10,
  },

  sectionHeader: {
    backgroundColor: '#d7d7d7',
    borderWidth: 1,
    borderColor: '#999',
    borderRadius: 7,
    paddingVertical: 9,
    paddingHorizontal: 10,
    marginTop: 18,
    marginBottom: 12,
  },

  sectionHeaderText: {
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
    color: '#111',
  },

  subSection: {
    fontSize: 17,
    fontWeight: '800',
    marginTop: 10,
    marginBottom: 8,
  },

  fieldWrap: {
    marginBottom: 2,
  },

  fieldLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#222',
    marginBottom: 4,
  },

  label: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 10,
    marginBottom: 8,
  },

  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },

  option: {
    borderWidth: 1,
    borderColor: '#aaa',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: '#fff',
  },

  selectedOption: {
    backgroundColor: '#1565c0',
    borderColor: '#1565c0',
  },

  optionText: {
    color: '#222',
    fontWeight: '600',
  },

  selectedText: {
    color: '#fff',
    fontWeight: '700',
  },

  copyButton: {
    borderWidth: 1,
    borderColor: '#1565c0',
    borderRadius: 9,
    paddingVertical: 11,
    paddingHorizontal: 12,
    marginBottom: 10,
    backgroundColor: '#fff',
  },

  copyButtonText: {
    color: '#1565c0',
    textAlign: 'center',
    fontWeight: '800',
  },

  dateBox: {
    minHeight: 54,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#cfd8dc',
    borderRadius: 10,
    paddingHorizontal: 14,
    justifyContent: 'center',
    marginBottom: 10,
  },

  dateText: {
    fontSize: 16,
    color: '#222',
  },

  datePlaceholder: {
    fontSize: 16,
    color: '#888',
  },

  exitPanel: { marginTop: 20, padding: 14, borderWidth: 1, borderColor: '#e0a800', borderRadius: 10, backgroundColor: '#fffaf0' },
  clearanceButton: { backgroundColor: '#1565c0', padding: 11, borderRadius: 8, marginVertical: 8 },
  clearanceBox: { padding: 11, borderWidth: 1, borderColor: '#d7e0e7', borderRadius: 8, backgroundColor: '#fff' },
  blockedText: { color: '#c62828', fontWeight: '800', marginVertical: 2 }, clearText: { color: '#198754', fontWeight: '800', marginVertical: 2 }, feeDueText: { color: '#7c4a03', fontWeight: '700', marginTop: 5 },
  exitActions: { flexDirection: 'row', gap: 9, marginTop: 10, flexWrap: 'wrap' }, dropoutButton: { flex: 1, minWidth: 150, backgroundColor: '#c62828', padding: 12, borderRadius: 8 }, tcButton: { flex: 1, minWidth: 190, backgroundColor: '#198754', padding: 12, borderRadius: 8 }, disabledButton: { opacity: .4 },
  saveArea: {
    marginTop: 24,
  },

  formRow: {
    flexDirection: 'row',
    marginHorizontal: -8,
  },
  formRowMobile: {
    flexDirection: 'column',
    marginHorizontal: 0,
  },
  colHalf: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 8,
  },
  colFull: {
    width: '100%',
    paddingHorizontal: 8,
  },
  selectInput: {
    borderWidth: 1,
    borderColor: '#ccd3da',
    backgroundColor: '#fff',
    borderRadius: 10,
    minHeight: 46,
    marginBottom: 10,
    justifyContent: 'center',
  },
  documentCol: {
    width: '50%',
    paddingHorizontal: 8,
    marginBottom: 8,
  },
  documentColMobile: {
    width: '100%',
    paddingHorizontal: 0,
    marginBottom: 8,
  },

  documentHint: {
    color: '#546e7a',
    marginBottom: 10,
  },

  documentGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -8,
  },

  documentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#d7e0e7',
    borderRadius: 9,
    padding: 10,
    backgroundColor: '#fff',
  },

  documentTextArea: {
    flex: 1,
    minWidth: 0,
  },

  documentLabel: {
    fontWeight: '700',
    color: '#263238',
  },

  documentFileName: {
    color: '#607d8b',
    fontSize: 12,
    marginTop: 3,
  },

  documentViewButton: {
    backgroundColor: '#0284c7',
    borderRadius: 7,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },

  documentScanBackButton: {
    backgroundColor: '#7c3aed',
    borderRadius: 7,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },

  documentScanButton: {
    backgroundColor: '#0f766e',
    borderRadius: 7,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },

  documentButton: {
    backgroundColor: '#1565c0',
    borderRadius: 7,
    paddingVertical: 8,
    paddingHorizontal: 11,
  },

  documentButtonText: {
    color: '#fff',
    fontWeight: '700',
  },

  documentRemove: {
    borderWidth: 1,
    borderColor: '#c62828',
    borderRadius: 7,
    paddingVertical: 7,
    paddingHorizontal: 8,
  },

  documentRemoveText: {
    color: '#c62828',
    fontWeight: '700',
    fontSize: 12,
  },

  savingText: {
    textAlign: 'center',
    color: '#1565c0',
    fontWeight: '700',
    marginTop: 8,
  },

  cancel: {
    padding: 12,
    borderWidth: 1,
    borderColor: '#777',
    borderRadius: 9,
    marginTop: 7,
  },

  cancelText: {
    textAlign: 'center',
    fontWeight: '700',
  },

  listTitle: {
    fontSize: 20,
    fontWeight: '800',
    marginTop: 32,
    marginBottom: 12,
  },

  studentName: {
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 5,
  },

  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },

  edit: {
    flex: 1,
    backgroundColor: '#1565c0',
    paddingVertical: 11,
    borderRadius: 9,
  },

  delete: {
    flex: 1,
    backgroundColor: '#c62828',
    paddingVertical: 11,
    borderRadius: 9,
  },

  actionText: {
    textAlign: 'center',
    color: '#fff',
    fontWeight: '700',
  },

  scanCard: {
    backgroundColor: '#eff6ff',
    borderWidth: 1.5,
    borderColor: '#93c5fd',
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
  },
  scanHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },
  scanTitle: { fontSize: 16, fontWeight: '800', color: '#1e3a8a' },
  scanSub: { fontSize: 12, color: '#475569', marginTop: 2 },
  scanBtn: {
    backgroundColor: '#1d4ed8',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
  },
  scanBtnText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  scanKeyBtn: {
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 8,
  },
  scanKeyBtnText: { color: '#1e293b', fontWeight: '700', fontSize: 12 },
  scanKeyBox: {
    marginTop: 10,
    backgroundColor: '#fff',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  scanKeyInput: {
    flex: 1,
    minWidth: 220,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: '#f8fafc',
  },
  scanSuccess: { color: '#15803d', fontWeight: '700', fontSize: 13, marginTop: 8 },
  scanWarn: { color: '#b45309', fontWeight: '700', fontSize: 12, marginTop: 4 },
  docModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  docModalCard: {
    width: '100%',
    maxWidth: 920,
    height: '86%',
    backgroundColor: '#fff',
    borderRadius: 12,
    overflow: 'hidden',
  },
  docModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
  },
  docModalTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  docModalSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  docModalBody: {
    flex: 1,
    padding: 12,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
