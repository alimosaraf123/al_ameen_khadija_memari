import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
  Alert,
  ActivityIndicator,
  TextInput
} from 'react-native';
import { router } from 'expo-router';
import AcademyHeader from '../components/AcademyHeader';
import TopInstitutionNav from '../components/TopInstitutionNav';
import { API_BASE, getToken } from '../lib/api';

export default function BoardResultsProcessing() {
  const [portalUrl, setPortalUrl] = useState('https://wbresults.nic.in/highersecondary27/wbhsresult27.htm');
  const [httpMethod, setHttpMethod] = useState<'POST' | 'GET'>('POST');
  const [examTitle, setExamTitle] = useState('WBCHSE HS Examination 2027');
  const [excelFile, setExcelFile] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [resultsData, setResultsData] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'input' | 'tabulation' | 'scorecards'>('input');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: any) => {
    const file = e.target.files?.[0];
    if (file) {
      setExcelFile(file);
    }
  };

  const startProcessing = async () => {
    if (!portalUrl.trim()) {
      Alert.alert('Required', 'Please enter Result Portal URL');
      return;
    }
    if (!excelFile) {
      Alert.alert('Required', 'Please upload student Excel file with Roll/Registration No.');
      return;
    }

    setLoading(true);
    setProgressMsg('Uploading Excel and connecting to Result Portal...');
    try {
      const fd = new FormData();
      fd.append('portal_url', portalUrl.trim());
      fd.append('http_method', httpMethod);
      fd.append('excel_file', excelFile);

      const token = await getToken();
      const res = await fetch(`${API_BASE}/api/board-results/process`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`
        },
        body: fd
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Processing failed');
      }

      setResultsData(data.results || []);
      setActiveTab('tabulation');
      Alert.alert('Success', `Processed ${data.processed || 0} students successfully!`);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to process results');
    } finally {
      setLoading(false);
      setProgressMsg('');
    }
  };

  const downloadTabulationExcel = () => {
    if (!resultsData.length) return;
    try {
      // Build CSV format for universal Excel download
      let csv = 'Sl,AAM Reg,Candidate Name,Roll No,Registration No,Result,Total,Subjects & Marks\n';
      resultsData.forEach((item, idx) => {
        const s = item.student || {};
        const r = item.result?.data || {};
        const subs = (r.subjects || []).map((sub: any) => `${sub.subject}: ${sub.marks} (${sub.grade})`).join(' | ');
        const row = [
          idx + 1,
          `"${s.aamReg || ''}"`,
          `"${r.candidateName || s.name || ''}"`,
          `"${r.rollNo || s.roll || ''}"`,
          `"${r.regNo || s.reg || ''}"`,
          `"${r.resultStatus || 'PASS'}"`,
          `"${r.grandTotal || ''}"`,
          `"${subs}"`
        ];
        csv += row.join(',') + '\n';
      });

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.setAttribute('download', `${examTitle.replace(/\s+/g, '_')}_Tabulation.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (e: any) {
      Alert.alert('Error', 'Could not export Excel: ' + e.message);
    }
  };

  const printScorecards = () => {
    if (!resultsData.length) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      Alert.alert('Popup Blocked', 'Please allow popups to open print preview.');
      return;
    }

    let cardsHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>${examTitle} - Scorecards</title>
        <style>
          @page { size: A4 portrait; margin: 12mm; }
          body { font-family: Arial, sans-serif; margin: 0; padding: 0; background: #fff; color: #111; }
          .card { border: 2px solid #1e3a8a; border-radius: 8px; padding: 18px; margin-bottom: 30px; page-break-after: always; break-after: page; }
          .card:last-child { page-break-after: auto; break-after: auto; }
          .head { text-align: center; border-bottom: 2px solid #1e3a8a; padding-bottom: 12px; margin-bottom: 16px; }
          .head h2 { margin: 0; color: #1e3a8a; font-size: 20px; text-transform: uppercase; }
          .head h4 { margin: 6px 0 0; color: #334155; font-size: 14px; }
          .info-table, .marks-table { width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 13px; }
          .info-table td { padding: 6px 8px; }
          .marks-table th, .marks-table td { border: 1px solid #94a3b8; padding: 8px 10px; text-align: left; }
          .marks-table th { background: #f1f5f9; color: #0f172a; font-weight: bold; }
          .status { font-weight: bold; font-size: 15px; color: #15803d; }
          .status.fail { color: #b91c1c; }
          .footer { margin-top: 24px; display: flex; justify-content: space-between; font-weight: bold; font-size: 12px; }
        </style>
      </head>
      <body>
    `;

    resultsData.forEach((item, idx) => {
      const s = item.student || {};
      const r = item.result?.data || {};
      const subs = r.subjects || [];

      cardsHtml += `
        <div class="card">
          <div class="head">
            <h2>AL-AMEEN MISSION ACADEMY, MEMARI</h2>
            <h4>${examTitle}</h4>
            <div style="font-size: 12px; color: #64748b; margin-top: 4px;">Student Scorecard | Sl: ${idx + 1} | AAM Reg: ${s.aamReg || ''}</div>
          </div>
          <table class="info-table">
            <tr>
              <td width="20%"><b>Candidate Name:</b></td>
              <td width="35%">${r.candidateName || s.name || 'N/A'}</td>
              <td width="20%"><b>Roll No:</b></td>
              <td width="25%">${r.rollNo || s.roll || 'N/A'}</td>
            </tr>
            <tr>
              <td><b>Registration No:</b></td>
              <td>${r.regNo || s.reg || 'N/A'}</td>
              <td><b>Result Status:</b></td>
              <td><span class="status ${r.resultStatus === 'FAIL' ? 'fail' : ''}">${r.resultStatus || 'PASS'}</span></td>
            </tr>
          </table>

          <table class="marks-table">
            <thead>
              <tr>
                <th width="10%">#</th>
                <th width="50%">Subject Name</th>
                <th width="20%">Marks Obtained</th>
                <th width="20%">Grade</th>
              </tr>
            </thead>
            <tbody>
              ${subs.length > 0 ? subs.map((sub: any, sIdx: number) => `
                <tr>
                  <td>${sIdx + 1}</td>
                  <td><b>${sub.subject}</b></td>
                  <td>${sub.marks}</td>
                  <td>${sub.grade || '-'}</td>
                </tr>
              `).join('') : `
                <tr><td colspan="4" style="text-align:center;">Result details loaded directly from portal</td></tr>
              `}
            </tbody>
          </table>

          ${r.grandTotal ? `<div style="text-align: right; font-size: 15px; font-weight: bold; margin-top: 8px;">Grand Total: ${r.grandTotal}</div>` : ''}

          <div class="footer" style="margin-top: 40px;">
            <div>Date of Issue: ${new Date().toLocaleDateString('en-GB')}</div>
            <div>Prepared by: System</div>
            <div>Principal / Center In-charge</div>
          </div>
        </div>
      `;
    });

    cardsHtml += `
      <script>
        window.onload = function() { window.print(); };
      </script>
      </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(cardsHtml);
    printWindow.document.close();
  };

  return (
    <View style={s.page}>
      <AcademyHeader compact />
      <TopInstitutionNav activePath="/board-results" />

      <ScrollView contentContainerStyle={s.content}>
        <View style={s.headerBanner}>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>Board Result Processing & Tabulation</Text>
            <Text style={s.subtitle}>
              Automated portal result scraping, bulk scorecards generation & class tabulation
            </Text>
          </View>
          <TouchableOpacity style={s.backBtn} onPress={() => router.push('/superadmin' as any)}>
            <Text style={s.backBtnText}>← Dashboard</Text>
          </TouchableOpacity>
        </View>

        {/* Tab Buttons */}
        <View style={s.tabWrap}>
          <TouchableOpacity
            style={[s.tabBtn, activeTab === 'input' && s.activeTabBtn]}
            onPress={() => setActiveTab('input')}
          >
            <Text style={[s.tabText, activeTab === 'input' && s.activeTabText]}>1. Configuration & Upload</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[s.tabBtn, activeTab === 'tabulation' && s.activeTabBtn, !resultsData.length && { opacity: 0.5 }]}
            onPress={() => resultsData.length && setActiveTab('tabulation')}
            disabled={!resultsData.length}
          >
            <Text style={[s.tabText, activeTab === 'tabulation' && s.activeTabText]}>
              2. Tabulation Sheet ({resultsData.length})
            </Text>
          </TouchableOpacity>
        </View>

        {activeTab === 'input' && (
          <View style={s.card}>
            <Text style={s.cardHeading}>Board Result Portal & Student List</Text>

            <View style={s.formGroup}>
              <Text style={s.label}>Exam / Board Name:</Text>
              <TextInput
                style={s.input}
                value={examTitle}
                onChangeText={setExamTitle}
                placeholder="e.g. WBCHSE HS Examination 2027"
              />
            </View>

            <View style={s.formGroup}>
              <Text style={s.label}>Result Portal Website URL:</Text>
              <TextInput
                style={s.input}
                value={portalUrl}
                onChangeText={setPortalUrl}
                placeholder="https://wbresults.nic.in/..."
              />
              <Text style={s.hint}>The official result published website link where individual results are checked.</Text>
            </View>

            <View style={s.formGroup}>
              <Text style={s.label}>HTTP Request Method:</Text>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <TouchableOpacity
                  style={[s.methodBtn, httpMethod === 'POST' && s.activeMethodBtn]}
                  onPress={() => setHttpMethod('POST')}
                >
                  <Text style={[s.methodText, httpMethod === 'POST' && s.activeMethodText]}>POST Form Submit</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.methodBtn, httpMethod === 'GET' && s.activeMethodBtn]}
                  onPress={() => setHttpMethod('GET')}
                >
                  <Text style={[s.methodText, httpMethod === 'GET' && s.activeMethodText]}>GET Query Parameters</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={s.formGroup}>
              <Text style={s.label}>Upload Student Roll & Reg Excel File:</Text>
              {Platform.OS === 'web' && (
                <input
                  type="file"
                  accept=".xlsx, .xls, .csv"
                  onChange={handleFileChange}
                  style={{ padding: '8px 0', fontSize: '14px' }}
                />
              )}
              {excelFile && (
                <Text style={s.fileSuccess}>✓ Selected: {excelFile.name}</Text>
              )}
              <Text style={s.hint}>Excel should contain columns: "Roll No", "Registration No", "Candidate Name", "AAM Reg"</Text>
            </View>

            <TouchableOpacity
              style={[s.startBtn, (loading || !excelFile) && { opacity: 0.6 }]}
              onPress={startProcessing}
              disabled={loading || !excelFile}
            >
              {loading ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                  <ActivityIndicator color="#fff" />
                  <Text style={s.startBtnText}>{progressMsg || 'Processing...'}</Text>
                </View>
              ) : (
                <Text style={s.startBtnText}>Fetch Results & Generate Tabulation</Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {activeTab === 'tabulation' && (
          <View style={s.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
              <View>
                <Text style={s.cardHeading}>{examTitle}</Text>
                <Text style={s.subhead}>Total Candidates: {resultsData.length}</Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity style={s.actionBtnGreen} onPress={downloadTabulationExcel}>
                  <Text style={s.actionBtnText}>📥 Download Tabulation Excel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.actionBtnBlue} onPress={printScorecards}>
                  <Text style={s.actionBtnText}>🖨️ Print Individual Scorecards</Text>
                </TouchableOpacity>
              </View>
            </View>

            <ScrollView horizontal style={{ width: '100%' }}>
              <View>
                <View style={[s.tblRow, s.tblHead]}>
                  <Text style={[s.tblCell, { width: 50, fontWeight: 'bold' }]}>#</Text>
                  <Text style={[s.tblCell, { width: 90, fontWeight: 'bold' }]}>AAM Reg</Text>
                  <Text style={[s.tblCell, { width: 170, fontWeight: 'bold' }]}>Student Name</Text>
                  <Text style={[s.tblCell, { width: 120, fontWeight: 'bold' }]}>Roll No</Text>
                  <Text style={[s.tblCell, { width: 130, fontWeight: 'bold' }]}>Reg No</Text>
                  <Text style={[s.tblCell, { width: 90, fontWeight: 'bold' }]}>Status</Text>
                  <Text style={[s.tblCell, { width: 80, fontWeight: 'bold' }]}>Total</Text>
                  <Text style={[s.tblCell, { width: 320, fontWeight: 'bold' }]}>Subject Marks</Text>
                </View>

                {resultsData.map((item, idx) => {
                  const sStu = item.student || {};
                  const r = item.result?.data || {};
                  const isFail = r.resultStatus === 'FAIL';
                  const subs = (r.subjects || []).map((sub: any) => `${sub.subject}:${sub.marks}`).join(', ');

                  return (
                    <View key={idx} style={[s.tblRow, idx % 2 === 1 && s.tblRowAlt]}>
                      <Text style={[s.tblCell, { width: 50 }]}>{idx + 1}</Text>
                      <Text style={[s.tblCell, { width: 90 }]}>{sStu.aamReg || '-'}</Text>
                      <Text style={[s.tblCell, { width: 170, fontWeight: '600' }]}>{r.candidateName || sStu.name || 'N/A'}</Text>
                      <Text style={[s.tblCell, { width: 120 }]}>{r.rollNo || sStu.roll || '-'}</Text>
                      <Text style={[s.tblCell, { width: 130 }]}>{r.regNo || sStu.reg || '-'}</Text>
                      <Text style={[s.tblCell, { width: 90, color: isFail ? '#dc2626' : '#16a34a', fontWeight: 'bold' }]}>
                        {r.resultStatus || 'PASS'}
                      </Text>
                      <Text style={[s.tblCell, { width: 80, fontWeight: 'bold' }]}>{r.grandTotal || '-'}</Text>
                      <Text numberOfLines={1} style={[s.tblCell, { width: 320, color: '#475569' }]}>
                        {subs || (item.result?.success ? 'Result Found' : item.result?.error || 'N/A')}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f8fafc' },
  content: { padding: 16, maxWidth: 1200, alignSelf: 'center', width: '100%' },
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
  tabWrap: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  tabBtn: { paddingVertical: 10, paddingHorizontal: 16, backgroundColor: '#e2e8f0', borderRadius: 8 },
  activeTabBtn: { backgroundColor: '#1e3a8a' },
  tabText: { fontWeight: '700', color: '#475569', fontSize: 13 },
  activeTabText: { color: '#fff' },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 20, borderWidth: 1, borderColor: '#e2e8f0' },
  cardHeading: { fontSize: 17, fontWeight: '800', color: '#0f172a', marginBottom: 14 },
  subhead: { fontSize: 13, color: '#64748b' },
  formGroup: { marginBottom: 18 },
  label: { fontSize: 14, fontWeight: '700', color: '#334155', marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    backgroundColor: '#fff',
  },
  hint: { fontSize: 12, color: '#64748b', marginTop: 4 },
  methodBtn: { paddingVertical: 8, paddingHorizontal: 14, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 6 },
  activeMethodBtn: { backgroundColor: '#eff6ff', borderColor: '#2563eb' },
  methodText: { fontSize: 13, fontWeight: '600', color: '#475569' },
  activeMethodText: { color: '#2563eb', fontWeight: '800' },
  fileSuccess: { color: '#15803d', fontWeight: '700', fontSize: 13, marginTop: 4 },
  startBtn: { backgroundColor: '#1e3a8a', paddingVertical: 14, borderRadius: 8, alignItems: 'center', marginTop: 8 },
  startBtnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  actionBtnGreen: { backgroundColor: '#15803d', paddingVertical: 9, paddingHorizontal: 14, borderRadius: 8 },
  actionBtnBlue: { backgroundColor: '#0284c7', paddingVertical: 9, paddingHorizontal: 14, borderRadius: 8 },
  actionBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  tblRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#e2e8f0', paddingVertical: 9, alignItems: 'center' },
  tblHead: { backgroundColor: '#f8fafc', borderTopWidth: 1, borderTopColor: '#e2e8f0' },
  tblRowAlt: { backgroundColor: '#fcfcfd' },
  tblCell: { paddingHorizontal: 8, fontSize: 13, color: '#1e293b' },
});
