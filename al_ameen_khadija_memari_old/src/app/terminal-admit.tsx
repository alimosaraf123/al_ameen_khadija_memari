import React, { useEffect, useMemo, useState } from 'react';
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
import { router } from 'expo-router';
import AcademyHeader from '../components/AcademyHeader';
import TopInstitutionNav from '../components/TopInstitutionNav';
import { api, imageUrl } from '../lib/api';

type TerminalExam = {
  id: number;
  exam_name: string;
  class_name: string;
  session_name?: string;
  status?: string;
};

type ExamSubject = {
  id: number;
  subject_name: string;
  full_marks: number;
  exam_date?: string | null;
};

type AdmitStudent = {
  id: number;
  registration_no: string;
  roll_no?: string;
  student_name: string;
  class_name: string;
  father_name?: string;
  guardian_name?: string;
  photo_url?: string;
  due_amount: number;
  due_count: number;
  due_titles: string[];
  admit_eligible: boolean;
};

function escapeHtml(val: any): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function TerminalAdmitPage() {
  const [exams, setExams] = useState<TerminalExam[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<number | null>(null);
  const [selectedExam, setSelectedExam] = useState<TerminalExam | null>(null);
  const [subjects, setSubjects] = useState<ExamSubject[]>([]);
  const [students, setStudents] = useState<AdmitStudent[]>([]);
  const [cutoffInfo, setCutoffInfo] = useState<{ current_month_label: string; cutoff_month_label: string } | null>(null);
  const [loadingExams, setLoadingExams] = useState(true);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'eligible' | 'due'>('all');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  useEffect(() => {
    (async () => {
      setLoadingExams(true);
      setErrorMsg('');
      try {
        const data = await api('/api/terminal-exams');
        if (data?.success && Array.isArray(data.exams)) {
          setExams(data.exams);
        }
      } catch (err: any) {
        setErrorMsg(err?.message || 'Could not load terminal exams');
      } finally {
        setLoadingExams(false);
      }
    })();
  }, []);

  const loadExamAdmits = async (examId: number) => {
    setSelectedExamId(examId);
    setLoadingStudents(true);
    setErrorMsg('');
    try {
      const data = await api(`/api/terminal-exams/${examId}/admit-eligibility`);
      if (!data?.success) {
        throw new Error(data?.message || 'Failed to load admit eligibility');
      }
      setSelectedExam(data.exam || null);
      setSubjects(Array.isArray(data.subjects) ? data.subjects : []);
      const loadedStudents: AdmitStudent[] = Array.isArray(data.students) ? data.students : [];
      setStudents(loadedStudents);
      setSelectedIds(loadedStudents.filter((s) => s.admit_eligible).map((s) => s.id));
      setCutoffInfo(data.cutoff || null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load students');
      setStudents([]);
    } finally {
      setLoadingStudents(false);
    }
  };

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((st) => {
      if (filterMode === 'eligible' && !st.admit_eligible) return false;
      if (filterMode === 'due' && st.admit_eligible) return false;
      if (!q) return true;
      return (
        String(st.student_name || '').toLowerCase().includes(q) ||
        String(st.registration_no || '').toLowerCase().includes(q) ||
        String(st.roll_no || '').toLowerCase().includes(q)
      );
    });
  }, [students, search, filterMode]);

  const eligibleStudents = useMemo(() => students.filter((s) => s.admit_eligible), [students]);
  const dueStudentsCount = students.length - eligibleStudents.length;
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedStudents = useMemo(
    () => eligibleStudents.filter((s) => selectedSet.has(s.id)),
    [eligibleStudents, selectedSet]
  );

  const toggleStudent = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllEligible = () => {
    if (selectedStudents.length === eligibleStudents.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(eligibleStudents.map((s) => s.id));
    }
  };

  const printAdmitCards = (targetStudents: AdmitStudent[]) => {
    if (!selectedExam || !targetStudents.length) {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.alert('No eligible student admits selected to print.');
      } else {
        Alert.alert('No Admits', 'No eligible student admits selected to print.');
      }
      return;
    }

    const origin = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : '';
    const logoUrl = `${origin}/al-ameen-logo.jpg`;

    const subjectRows = subjects.length
      ? `<table class="sched">
          <thead><tr><th>Subject</th><th>Exam Date</th></tr></thead>
          <tbody>
            ${subjects
              .map(
                (sub) =>
                  `<tr><td>${escapeHtml(sub.subject_name)}</td><td>${
                    sub.exam_date ? escapeHtml(String(sub.exam_date).slice(0, 10)) : '-'
                  }</td></tr>`
              )
              .join('')}
          </tbody>
        </table>`
      : '';

    const cardList = targetStudents.map((st, idx) => {
      const photoSrc = st.photo_url ? escapeHtml(imageUrl(st.photo_url)) : '';
      return `
        <div class="admit-card">
          <div class="admit-header">
            <img src="${escapeHtml(logoUrl)}" class="logo" onerror="this.style.display='none'" />
            <div class="inst">
              <h2>AL-AMEEN MISSION ACADEMY, MEMARI</h2>
              <div class="sub">Admit Card — ${escapeHtml(selectedExam.exam_name)}</div>
              <div class="meta">Class: <b>${escapeHtml(selectedExam.class_name)}</b>${
                selectedExam.session_name ? ` | Session: <b>${escapeHtml(selectedExam.session_name)}</b>` : ''
              }</div>
            </div>
            ${
              photoSrc
                ? `<img src="${photoSrc}" class="photo" onerror="this.style.display='none'" />`
                : `<div class="photo-box">Photo</div>`
            }
          </div>
          <table class="info">
            <tr>
              <td><b>Student Name:</b> ${escapeHtml(st.student_name)}</td>
              <td><b>AAM Reg. No:</b> ${escapeHtml(st.registration_no)}</td>
            </tr>
            <tr>
              <td><b>Class:</b> ${escapeHtml(st.class_name)}</td>
              <td><b>Roll No:</b> ${escapeHtml(st.roll_no || '-')}</td>
            </tr>
            <tr>
              <td><b>Guardian / Father:</b> ${escapeHtml(st.father_name || st.guardian_name || '-')}</td>
              <td><b>Admit Sl:</b> ${idx + 1}</td>
            </tr>
          </table>
          ${subjectRows}
          <div class="signs">
            <div>Signature of Student</div>
            <div>Accountant / Office Seal</div>
            <div>Principal / Head of Institution</div>
          </div>
        </div>
      `;
    });

    const pagesHtml: string[] = [];
    for (let i = 0; i < cardList.length; i += 2) {
      const pair = cardList.slice(i, i + 2).join('');
      pagesHtml.push(`<div class="a4-page">${pair}</div>`);
    }
    const cardsHtml = pagesHtml.join('');

    const html = `<!doctype html>
      <html>
      <head>
        <title>${escapeHtml(selectedExam.exam_name)} - Admit Cards</title>
        <style>
          @page { size: A4 portrait; margin: 8mm; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 0; color: #0f172a; background: #fff; }
          .a4-page {
            display: flex;
            flex-direction: column;
            gap: 8mm;
            page-break-after: always;
            break-after: page;
          }
          .a4-page:last-child { page-break-after: auto; break-after: auto; }
          .admit-card {
            border: 2px solid #1e3a8a;
            border-radius: 8px;
            padding: 12px 14px;
            box-sizing: border-box;
            height: 134mm;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            overflow: hidden;
          }
          .admit-header { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #1e3a8a; padding-bottom: 10px; margin-bottom: 10px; }
          .logo { width: 54px; height: 54px; object-fit: contain; border-radius: 50%; }
          .inst { flex: 1; text-align: center; }
          .inst h2 { margin: 0; font-size: 16px; color: #1e3a8a; letter-spacing: 0.4px; }
          .inst .sub { font-size: 13px; font-weight: bold; margin-top: 3px; color: #0f172a; }
          .inst .meta { font-size: 11px; color: #334155; margin-top: 3px; }
          .photo { width: 58px; height: 68px; object-fit: cover; border: 1px solid #94a3b8; border-radius: 4px; }
          .photo-box { width: 58px; height: 68px; border: 1px dashed #94a3b8; display: flex; align-items: center; justify-content: center; font-size: 10px; color: #64748b; }
          .info { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 10px; }
          .info td { padding: 4px 6px; border: 1px solid #cbd5e1; }
          .sched { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 14px; }
          .sched th, .sched td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; }
          .sched th { background: #f1f5f9; color: #1e293b; }
          .signs { display: flex; justify-content: space-between; margin-top: 26px; font-size: 11px; font-weight: bold; padding-top: 6px; }
          .signs div { border-top: 1px solid #475569; padding-top: 4px; min-width: 140px; text-align: center; }
        </style>
      </head>
      <body>${cardsHtml}<script>window.onload=function(){setTimeout(function(){window.print();},300);};<\/script></body>
      </html>`;

    const win = window.open('', '_blank');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      return;
    }

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => iframe.remove(), 2000);
      }, 500);
    } else {
      iframe.remove();
    }
  };

  return (
    <View style={s.page}>
      <AcademyHeader compact />
      <TopInstitutionNav />

      <ScrollView contentContainerStyle={s.content}>
        <View style={s.headerBanner}>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>Print Terminal Admit Card</Text>
            <Text style={s.subtitle}>
              Select a Terminal Exam to check monthly bill clearance (up to previous month) and print individual or batch admit cards.
            </Text>
          </View>
          <TouchableOpacity style={s.backBtn} onPress={() => router.push('/superadmin' as any)}>
            <Text style={s.backBtnText}>← Dashboard</Text>
          </TouchableOpacity>
        </View>

        <View style={s.card}>
          <Text style={s.cardHeading}>1. Select Terminal Exam</Text>
          {loadingExams ? (
            <ActivityIndicator color="#1e3a8a" style={{ marginVertical: 16 }} />
          ) : exams.length === 0 ? (
            <Text style={{ color: '#64748b' }}>No terminal exams found. Create one in Terminal Exam first.</Text>
          ) : Platform.OS === 'web' ? (
            <select
              value={selectedExamId ?? ''}
              onChange={(e: any) => {
                const id = Number(e.target.value);
                if (id > 0) loadExamAdmits(id);
              }}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                fontSize: 14,
                backgroundColor: '#fff',
              }}
            >
              <option value="">-- Select Terminal Exam --</option>
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.exam_name} — Class {ex.class_name} {ex.session_name ? `(${ex.session_name})` : ''}
                </option>
              ))}
            </select>
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {exams.map((ex) => (
                <TouchableOpacity
                  key={ex.id}
                  style={[s.examPill, selectedExamId === ex.id && s.examPillActive]}
                  onPress={() => loadExamAdmits(ex.id)}
                >
                  <Text style={[s.examPillText, selectedExamId === ex.id && s.examPillTextActive]}>
                    {ex.exam_name} ({ex.class_name})
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>

        {!!errorMsg && (
          <View style={s.errorBox}>
            <Text style={{ color: '#b91c1c', fontWeight: '700' }}>{errorMsg}</Text>
          </View>
        )}

        {loadingStudents && (
          <View style={s.card}>
            <ActivityIndicator color="#1e3a8a" />
            <Text style={{ textAlign: 'center', marginTop: 8, color: '#475569' }}>
              Checking monthly bill clearance up to previous month...
            </Text>
          </View>
        )}

        {!loadingStudents && selectedExam && (
          <View style={s.card}>
            <View style={s.summaryBar}>
              <View style={{ flex: 1 }}>
                <Text style={s.cardHeading}>
                  2. {selectedExam.exam_name} — Class {selectedExam.class_name}
                </Text>
                {cutoffInfo && (
                  <Text style={s.cutoffText}>
                    Running Month: {cutoffInfo.current_month_label} • Bill Clearance Required Up To:{' '}
                    <Text style={{ fontWeight: '800', color: '#1e3a8a' }}>{cutoffInfo.cutoff_month_label}</Text>
                  </Text>
                )}
                <Text style={{ fontSize: 13, color: '#475569', marginTop: 4 }}>
                  Total: {students.length} • Eligible: <Text style={{ color: '#15803d', fontWeight: '700' }}>{eligibleStudents.length}</Text> • Bill Due:{' '}
                  <Text style={{ color: '#dc2626', fontWeight: '700' }}>{dueStudentsCount}</Text>
                </Text>
              </View>

              <TouchableOpacity
                style={[s.printAllBtn, !selectedStudents.length && { opacity: 0.5 }]}
                onPress={() => printAdmitCards(selectedStudents)}
                disabled={!selectedStudents.length}
              >
                <Text style={s.btnText}>🖨️ Print Selected Admits ({selectedStudents.length})</Text>
              </TouchableOpacity>
            </View>

            <View style={s.filterRow}>
              <TextInput
                style={[s.input, { flex: 1, minWidth: 220 }]}
                value={search}
                onChangeText={setSearch}
                placeholder="Search by Student Name, AAM Reg No, or Roll..."
              />
              <TouchableOpacity
                style={[s.filterBtn, selectedStudents.length === eligibleStudents.length && eligibleStudents.length > 0 && s.filterBtnActive]}
                onPress={toggleSelectAllEligible}
                disabled={!eligibleStudents.length}
              >
                <Text style={[s.filterBtnText, selectedStudents.length === eligibleStudents.length && eligibleStudents.length > 0 && s.filterBtnTextActive]}>
                  {selectedStudents.length === eligibleStudents.length && eligibleStudents.length > 0 ? '☑ All Eligible Selected' : '☐ Select All Eligible'}
                </Text>
              </TouchableOpacity>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {(['all', 'eligible', 'due'] as const).map((mode) => (
                  <TouchableOpacity
                    key={mode}
                    style={[s.filterBtn, filterMode === mode && s.filterBtnActive]}
                    onPress={() => setFilterMode(mode)}
                  >
                    <Text style={[s.filterBtnText, filterMode === mode && s.filterBtnTextActive]}>
                      {mode === 'all' ? 'All' : mode === 'eligible' ? 'Eligible' : 'Bill Due'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {filteredStudents.map((st, idx) => {
              const isChecked = st.admit_eligible && selectedSet.has(st.id);
              return (
                <TouchableOpacity
                  key={st.id}
                  activeOpacity={st.admit_eligible ? 0.7 : 1}
                  onPress={() => st.admit_eligible && toggleStudent(st.id)}
                  style={[s.studentRow, !st.admit_eligible && s.studentRowDue]}
                >
                  <View style={[s.checkbox, isChecked && s.checkboxChecked, !st.admit_eligible && s.checkboxDisabled]}>
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>
                      {isChecked ? '✓' : ''}
                    </Text>
                  </View>

                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: '#0f172a' }}>
                      {idx + 1}. {st.student_name}{' '}
                      <Text style={{ fontWeight: '500', color: '#475569' }}>
                        (Reg: {st.registration_no}{st.roll_no ? ` • Roll: ${st.roll_no}` : ''})
                      </Text>
                    </Text>
                    {st.admit_eligible ? (
                      <Text style={{ fontSize: 12, color: '#15803d', fontWeight: '700', marginTop: 3 }}>
                        ✓ Bill Cleared up to {cutoffInfo?.cutoff_month_label || 'previous month'} — Admit Ready
                      </Text>
                    ) : (
                      <Text style={{ fontSize: 12, color: '#b91c1c', fontWeight: '700', marginTop: 3 }}>
                        ✕ Bill Due: ₹{st.due_amount.toFixed(0)} ({st.due_count} pending
                        {st.due_titles?.length ? `: ${st.due_titles.slice(0, 2).join(', ')}` : ''})
                      </Text>
                    )}
                  </View>

                  {!st.admit_eligible && (
                    <View style={s.dueBadge}>
                      <Text style={s.btnText}>Bill Due</Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}

            {filteredStudents.length === 0 && (
              <Text style={{ color: '#64748b', paddingVertical: 16 }}>No students match the selected filter.</Text>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f8fafc' },
  content: { padding: 16, maxWidth: 1150, alignSelf: 'center', width: '100%' },
  headerBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff',
    padding: 18,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 16,
    flexWrap: 'wrap',
    gap: 12,
  },
  title: { fontSize: 20, fontWeight: '800', color: '#1e3a8a' },
  subtitle: { fontSize: 13, color: '#64748b', marginTop: 4 },
  backBtn: { backgroundColor: '#f1f5f9', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  backBtnText: { color: '#334155', fontWeight: '700', fontSize: 13 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 18, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 16 },
  cardHeading: { fontSize: 16, fontWeight: '800', color: '#0f172a', marginBottom: 8 },
  errorBox: { backgroundColor: '#fef2f2', borderWidth: 1, borderColor: '#fecaca', padding: 12, borderRadius: 8, marginBottom: 16 },
  examPill: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#f8fafc' },
  examPillActive: { backgroundColor: '#1e3a8a', borderColor: '#1e3a8a' },
  examPillText: { fontSize: 13, fontWeight: '600', color: '#334155' },
  examPillTextActive: { color: '#fff' },
  summaryBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 14 },
  cutoffText: { fontSize: 13, color: '#334155', backgroundColor: '#eff6ff', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, alignSelf: 'flex-start' },
  printAllBtn: { backgroundColor: '#15803d', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8 },
  dueBadge: { backgroundColor: '#94a3b8', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: '#1e3a8a',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  checkboxChecked: { backgroundColor: '#1e3a8a', borderColor: '#1e3a8a' },
  checkboxDisabled: { backgroundColor: '#e2e8f0', borderColor: '#cbd5e1' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 14 },
  input: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, backgroundColor: '#fff' },
  filterBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: '#cbd5e1', backgroundColor: '#f8fafc' },
  filterBtnActive: { backgroundColor: '#1e3a8a', borderColor: '#1e3a8a' },
  filterBtnText: { fontSize: 13, fontWeight: '600', color: '#475569' },
  filterBtnTextActive: { color: '#fff' },
  studentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    marginBottom: 8,
    backgroundColor: '#fff',
  },
  studentRowDue: { backgroundColor: '#fef2f2', borderColor: '#fecaca' },
});
