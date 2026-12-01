import React, { useState, useRef, useEffect, useCallback } from 'react';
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
import { API_BASE, api } from '../lib/api';
import { getToken } from '../lib/auth';

type SavedBatch = {
  id: number;
  exam_title: string;
  portal_url: string;
  http_method: string;
  total_students: number;
  fetched_count: number;
  created_by: string;
  created_at: string;
  updated_at: string;
};

type FieldMapping = {
  formField: string;
  label: string;
  placeholder: string;
  excelColumn: string;
  virtualField: string;
  fixedValue: string;
  transform: string;
};

export default function BoardResultsProcessing() {
  const [portalUrl, setPortalUrl] = useState('https://result.wb.gov.in/result-sem3.php');
  const [httpMethod, setHttpMethod] = useState<'POST' | 'GET'>('POST');
  const [examTitle, setExamTitle] = useState('WBCHSE HS Examination 2027');
  const [excelFile, setExcelFile] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [exportingXlsx, setExportingXlsx] = useState(false);
  const [savingBatch, setSavingBatch] = useState(false);
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [openingBatchId, setOpeningBatchId] = useState<number | null>(null);
  const [currentBatchId, setCurrentBatchId] = useState<number | null>(null);
  const [savedBatches, setSavedBatches] = useState<SavedBatch[]>([]);
  const [originalColumns, setOriginalColumns] = useState<string[]>([]);
  const [excelColumns, setExcelColumns] = useState<string[]>([]);
  const [inspectedPortal, setInspectedPortal] = useState<any>(null);
  const [fieldMappings, setFieldMappings] = useState<FieldMapping[]>([]);
  const [progressMsg, setProgressMsg] = useState('');
  const [processingError, setProcessingError] = useState('');
  const [processingSummary, setProcessingSummary] = useState('');
  const [resultsData, setResultsData] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'input' | 'tabulation' | 'saved'>('input');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadSavedBatches = useCallback(async () => {
    setLoadingBatches(true);
    try {
      const data = await api('/api/board-results/batches');
      if (data?.success && Array.isArray(data.batches)) {
        setSavedBatches(data.batches);
      }
    } catch {
      // Ignore initial load error if unauthenticated or offline
    } finally {
      setLoadingBatches(false);
    }
  }, []);

  useEffect(() => {
    loadSavedBatches();
  }, [loadSavedBatches]);

  const handleFileChange = (e: any) => {
    const file = e.target.files?.[0];
    if (file) {
      setExcelFile(file);
    }
  };

  const inspectPortal = async () => {
    if (inspecting) return;
    setProcessingError('');
    if (!portalUrl.trim()) {
      setProcessingError('Please enter Result Portal URL first.');
      return;
    }
    setInspecting(true);
    try {
      const fd = new FormData();
      fd.append('portal_url', portalUrl.trim());
      const selectedFile = Platform.OS === 'web' ? fileInputRef.current?.files?.[0] || excelFile : excelFile;
      if (selectedFile) {
        fd.append('excel_file', selectedFile);
      }
      const token = await getToken();
      if (!token) throw new Error('Your login session is missing. Please log in again.');
      const res = await fetch(`${API_BASE}/api/board-results/inspect-portal`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Could not inspect portal');
      }
      setInspectedPortal(data.portal || null);
      if (data.portal?.method) {
        setHttpMethod(data.portal.method === 'GET' ? 'GET' : 'POST');
      }
      if (Array.isArray(data.excelColumns)) {
        setExcelColumns(data.excelColumns);
      }
      if (Array.isArray(data.suggestedMappings)) {
        setFieldMappings(data.suggestedMappings);
      }
    } catch (err: any) {
      setProcessingError(err.message || 'Portal inspection failed');
    } finally {
      setInspecting(false);
    }
  };

  const updateMapping = (idx: number, patch: Partial<FieldMapping>) => {
    setFieldMappings((prev) => prev.map((m, i) => (i === idx ? { ...m, ...patch } : m)));
  };

  const startProcessing = async () => {
    if (loading) return;
    setProcessingError('');
    setProcessingSummary('');
    if (!portalUrl.trim()) {
      setProcessingError('Please enter Result Portal URL');
      return;
    }
    const selectedFile = Platform.OS === 'web' ? fileInputRef.current?.files?.[0] || excelFile : excelFile;
    if (!selectedFile) {
      setProcessingError('Please upload student Excel file.');
      return;
    }

    setLoading(true);
    setProgressMsg('Uploading Excel and connecting to Result Portal...');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 300000);
    try {
      const fd = new FormData();
      fd.append('portal_url', portalUrl.trim());
      fd.append('http_method', httpMethod);
      fd.append('exam_title', examTitle.trim() || 'WBCHSE HS Examination 2027');
      fd.append('excel_file', selectedFile);
      if (inspectedPortal?.actionUrl) {
        fd.append('action_url', inspectedPortal.actionUrl);
      }
      if (inspectedPortal?.hiddenFields) {
        fd.append('hidden_fields', JSON.stringify(inspectedPortal.hiddenFields));
      }
      if (fieldMappings.length > 0) {
        fd.append('field_mappings', JSON.stringify(fieldMappings));
      }

      const token = await getToken();
      if (!token) throw new Error('Your login session is missing. Please log in again.');
      const res = await fetch(`${API_BASE}/api/board-results/process`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`
        },
        body: fd,
        signal: controller.signal
      });

      if (res.status === 401) throw new Error('Your login session has expired. Please log in again.');
      if (res.status === 403) throw new Error('Your account does not have permission to fetch board results.');
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Processing failed');
      }

      setResultsData(data.results || []);
      setOriginalColumns(Array.isArray(data.originalColumns) ? data.originalColumns : []);
      setCurrentBatchId(data.batchId || null);
      setActiveTab('tabulation');
      const results = data.results || [];
      const fetched = results.filter((item: any) => item.result?.success).length;
      setProcessingSummary(
        `Processed ${results.length} students: ${fetched} fetched, ${results.length - fetched} failed.` +
        (data.saved ? ' Saved permanently to database.' : '')
      );
      loadSavedBatches();
    } catch (err: any) {
      setProcessingError(err.name === 'AbortError'
        ? 'The request timed out. Please try a smaller student list.'
        : err.message || 'Failed to process results');
    } finally {
      clearTimeout(timeout);
      setLoading(false);
      setProgressMsg('');
    }
  };

  const saveCurrentBatch = async () => {
    if (!resultsData.length || savingBatch) return;
    setSavingBatch(true);
    setProcessingError('');
    try {
      const data = await api('/api/board-results/save-tabulation', {
        method: 'POST',
        body: JSON.stringify({
          batchId: currentBatchId,
          examTitle: examTitle.trim() || 'WBCHSE HS Examination 2027',
          portalUrl: portalUrl.trim(),
          httpMethod,
          originalColumns,
          results: resultsData,
        }),
      });
      if (!data?.success) {
        throw new Error(data?.message || 'Failed to save results');
      }
      setCurrentBatchId(data.batch?.id || currentBatchId);
      setProcessingSummary(`Saved "${data.batch?.exam_title || examTitle}" permanently to database.`);
      loadSavedBatches();
    } catch (err: any) {
      Alert.alert('Save Error', err.message || 'Could not save batch');
    } finally {
      setSavingBatch(false);
    }
  };

  const openSavedBatch = async (batchId: number) => {
    setOpeningBatchId(batchId);
    setProcessingError('');
    try {
      const data = await api(`/api/board-results/batches/${batchId}`);
      if (!data?.success) {
        throw new Error(data?.message || 'Could not load saved batch');
      }
      setExamTitle(data.batch?.exam_title || 'Saved Board Results');
      setPortalUrl(data.batch?.portal_url || portalUrl);
      setHttpMethod((data.batch?.http_method === 'GET' ? 'GET' : 'POST'));
      setCurrentBatchId(data.batch?.id || batchId);
      setOriginalColumns(Array.isArray(data.originalColumns) ? data.originalColumns : []);
      setResultsData(data.results || []);
      const results = data.results || [];
      const fetched = results.filter((item: any) => item.result?.success).length;
      setProcessingSummary(`Loaded saved batch "${data.batch?.exam_title}" (${fetched}/${results.length} fetched).`);
      setActiveTab('tabulation');
    } catch (err: any) {
      Alert.alert('Load Error', err.message || 'Failed to load saved batch');
    } finally {
      setOpeningBatchId(null);
    }
  };

  const deleteSavedBatch = async (batch: SavedBatch) => {
    const confirmDelete = Platform.OS === 'web'
      ? window.confirm(`Delete saved batch "${batch.exam_title}"?`)
      : true;
    if (!confirmDelete) return;
    try {
      const data = await api(`/api/board-results/batches/${batch.id}`, { method: 'DELETE' });
      if (!data?.success) throw new Error(data?.message || 'Delete failed');
      if (currentBatchId === batch.id) setCurrentBatchId(null);
      loadSavedBatches();
    } catch (err: any) {
      Alert.alert('Delete Error', err.message || 'Could not delete batch');
    }
  };

  const showNotice = (title: string, message: string) => {
    setProcessingError(`${title}: ${message}`);
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.alert === 'function') {
      window.alert(`${title}\n\n${message}`);
    } else {
      Alert.alert(title, message);
    }
  };

  const downloadTabulationExcel = async () => {
    if (!resultsData.length || exportingXlsx) return;
    setExportingXlsx(true);
    setProcessingError('');
    try {
      const token = await getToken();
      if (!token) throw new Error('Your login session is missing. Please log in again.');
      const res = await fetch(`${API_BASE}/api/board-results/export-xlsx`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          examTitle: examTitle.trim() || 'Board_Result_Tabulation',
          originalColumns,
          results: resultsData,
        }),
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', `${examTitle.replace(/\s+/g, '_')}_Tabulation.xlsx`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        return;
      }

      // Fallback client-side CSV export if backend route is unavailable
      let csv = 'Sl,AAM Reg,Candidate Name,Roll No,Registration No,Result,Total,Subjects & Marks\n';
      resultsData.forEach((item, idx) => {
        const sStu = item.student || {};
        const r = item.result?.data || {};
        const statusText = item.result?.success ? (r.resultStatus || 'PASS') : (item.result?.error || 'Not Found');
        const subs = (r.subjects || []).map((sub: any) => `${sub.subject}: ${sub.marks}${sub.grade ? ` (${sub.grade})` : ''}`).join(' | ');
        csv += [
          idx + 1,
          `"${sStu.aamReg || ''}"`,
          `"${r.candidateName || sStu.name || ''}"`,
          `"${r.rollNo || sStu.roll || ''}"`,
          `"${r.regNo || sStu.reg || ''}"`,
          `"${statusText}"`,
          `"${r.grandTotal || ''}"`,
          `"${subs}"`,
        ].join(',') + '\n';
      });
      const csvBlob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const csvUrl = URL.createObjectURL(csvBlob);
      const link = document.createElement('a');
      link.href = csvUrl;
      link.setAttribute('download', `${examTitle.replace(/\s+/g, '_')}_Tabulation.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(csvUrl);
    } catch (e: any) {
      showNotice('Excel Export Error', e.message || 'Could not export Excel');
    } finally {
      setExportingXlsx(false);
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

  const printOfficialResults = () => {
    const pages = resultsData
      .map((item) => item.result?.rawHtml || item.result?.data?.rawHtml)
      .filter((html: any) => typeof html === 'string' && html.trim().length > 0 && /<body|<table|<div/i.test(html));
    if (!pages.length) {
      showNotice('No Result Pages', 'Official result page HTML পাওয়া যায়নি।');
      return;
    }

    let sharedHeadTags = '';
    const firstHtml = pages[0];
    const baseMatch = firstHtml.match(/<base[^>]*>/i)?.[0] || '';
    const linkMatches = firstHtml.match(/<link[^>]*rel=["']?stylesheet["']?[^>]*>/gi)?.join('') || '';
    sharedHeadTags = `${baseMatch}${linkMatches}`;

    const bodies = pages.map((html: string) => {
      const styles = html.match(/<style[\s\S]*?<\/style>/gi)?.join('') || '';
      const bodyMatch = html.match(/<body([^>]*)>([\s\S]*?)<\/body>/i);
      const bodyContent = bodyMatch ? bodyMatch[2] : html;
      return `<section class="official-result">${styles}${bodyContent}</section>`;
    }).join('');

    const fullDoc = `<!doctype html><html><head>${sharedHeadTags}<title>${examTitle} - Official Results</title><style>@page{margin:8mm}@media print{.official-result{page-break-after:always;break-after:page}.official-result:last-child{page-break-after:auto;break-after:auto}}body{margin:0;background:#fff}</style></head><body>${bodies}<script>window.onload=function(){setTimeout(function(){window.print();},350);};<\/script></body></html>`;

    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.open();
      printWindow.document.write(fullDoc);
      printWindow.document.close();
      return;
    }

    // Fallback to hidden iframe if browser blocked popup window
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(fullDoc);
      doc.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => iframe.remove(), 2000);
      }, 500);
    } else {
      iframe.remove();
      showNotice('Popup Blocked', 'Please allow popups to print official result pages.');
    }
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
          <TouchableOpacity
            style={[s.tabBtn, activeTab === 'saved' && s.activeTabBtn]}
            onPress={() => {
              setActiveTab('saved');
              loadSavedBatches();
            }}
          >
            <Text style={[s.tabText, activeTab === 'saved' && s.activeTabText]}>
              3. Saved Results ({savedBatches.length})
            </Text>
          </TouchableOpacity>
        </View>

        {!!processingSummary && <Text accessibilityRole="status" style={{ color: '#1e3a8a', padding: 14, marginBottom: 12 }}>{processingSummary}</Text>}
        {loading && <Text style={{ color: '#1e3a8a', padding: 14 }}>{progressMsg} Please keep this page open.</Text>}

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
              <Text style={s.label}>Upload Student Excel File (Roll / Reg / DOB / Any Columns):</Text>
              {Platform.OS === 'web' && (
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx, .xls, .csv"
                  onChange={handleFileChange}
                  style={{ padding: '8px 0', fontSize: '14px' }}
                />
              )}
              {excelFile && (
                <Text style={s.fileSuccess}>✓ Selected: {excelFile.name}</Text>
              )}
              <Text style={s.hint}>
                Supports Roll No, Roll + No, Registration No, Date of Birth (DOB), Student Name, AAM Reg — all original Excel columns will be preserved in the Tabulation (.xlsx) export.
              </Text>
            </View>

            <View style={s.formGroup}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <Text style={s.label}>Auto-Detect Portal Input Format (Optional / Custom Mapping):</Text>
                <TouchableOpacity
                  style={[s.actionBtnBlue, inspecting && { opacity: 0.6 }]}
                  onPress={inspectPortal}
                  disabled={inspecting}
                >
                  <Text style={s.actionBtnText}>
                    {inspecting ? 'Inspecting Portal...' : '🔍 Auto-Detect Portal Inputs'}
                  </Text>
                </TouchableOpacity>
              </View>
              <Text style={s.hint}>
                Even if the board changes input fields (e.g. Roll + DOB instead of Roll + Reg), click Auto-Detect to inspect the website form and map Excel columns automatically.
              </Text>

              {inspectedPortal && (
                <View style={s.mappingBox}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#0f172a', marginBottom: 4 }}>
                    Detected Form: {inspectedPortal.method} → {inspectedPortal.actionUrl}
                  </Text>
                  {inspectedPortal.hasCaptcha && (
                    <Text style={{ fontSize: 12, color: '#b91c1c', fontWeight: '700', marginBottom: 6 }}>
                      ⚠ Warning: This portal appears to have a CAPTCHA, which may block automated fetching.
                    </Text>
                  )}
                  {fieldMappings.length === 0 ? (
                    <Text style={{ fontSize: 12, color: '#475569' }}>
                      No visible form inputs detected on the page; standard Roll/Reg/DOB fallback parameters will be used.
                    </Text>
                  ) : (
                    fieldMappings.map((m, mIdx) => (
                      <View key={m.formField} style={s.mappingRow}>
                        <View style={{ minWidth: 160, flex: 1 }}>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: '#1e293b' }}>
                            {m.label} ({m.formField})
                          </Text>
                          {!!m.placeholder && (
                            <Text style={{ fontSize: 11, color: '#64748b' }}>Hint: {m.placeholder}</Text>
                          )}
                        </View>
                        {Platform.OS === 'web' && (
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, flex: 2, alignItems: 'center' }}>
                            <select
                              value={m.excelColumn || m.virtualField || ''}
                              onChange={(e: any) => {
                                const val = e.target.value;
                                if (val.startsWith('__')) {
                                  updateMapping(mIdx, { excelColumn: '', virtualField: val });
                                } else {
                                  updateMapping(mIdx, { excelColumn: val, virtualField: '' });
                                }
                              }}
                              style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                            >
                              <option value="">-- Select Excel Column --</option>
                              <option value="__ROLL_FULL__">[Auto] Full Roll</option>
                              <option value="__ROLL_PREFIX__">[Auto] Roll Prefix</option>
                              <option value="__ROLL_SUFFIX__">[Auto] Roll Number (Suffix)</option>
                              <option value="__REG__">[Auto] Registration No</option>
                              <option value="__DOB__">[Auto] Date of Birth (DOB)</option>
                              <option value="__NAME__">[Auto] Student Name</option>
                              {excelColumns.map((col) => (
                                <option key={col} value={col}>Excel: {col}</option>
                              ))}
                            </select>

                            <select
                              value={m.transform}
                              onChange={(e: any) => updateMapping(mIdx, { transform: e.target.value })}
                              style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                            >
                              <option value="raw">As-is</option>
                              <option value="dob_dd/mm/yyyy">DOB: DD/MM/YYYY</option>
                              <option value="dob_dd-mm-yyyy">DOB: DD-MM-YYYY</option>
                              <option value="dob_yyyy-mm-dd">DOB: YYYY-MM-DD</option>
                              <option value="dob_dd/mm/yy">DOB: DD/MM/YY</option>
                              <option value="dob_ddmmyyyy">DOB: DDMMYYYY</option>
                              <option value="dob_ddmmyy">DOB: DDMMYY</option>
                              <option value="roll_prefix_6">Roll First 6 Digits</option>
                              <option value="roll_suffix_4">Roll Last 4 Digits</option>
                            </select>

                            <input
                              type="text"
                              value={m.fixedValue}
                              onChange={(e: any) => updateMapping(mIdx, { fixedValue: e.target.value })}
                              placeholder="Or fixed value"
                              style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12, width: 120 }}
                            />
                          </View>
                        )}
                      </View>
                    ))
                  )}
                </View>
              )}
            </View>

            {Platform.OS === 'web' ? (
              <button
                type="button"
                onClick={startProcessing}
                disabled={loading}
                aria-busy={loading}
                style={{ width: '100%', minHeight: 48, padding: 14, border: 0, borderRadius: 8,
                  backgroundColor: '#1e3a8a', color: '#fff', fontSize: 15, fontWeight: 700,
                  cursor: loading ? 'wait' : 'pointer', opacity: loading ? 0.7 : 1 }}
              >
                {loading ? 'Fetching results… Please wait' : 'Fetch Results & Generate Tabulation'}
              </button>
            ) : <TouchableOpacity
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
            </TouchableOpacity>}
            {!!processingError && <Text accessibilityRole="alert" style={{ color: '#b91c1c', backgroundColor: '#fef2f2', padding: 14, marginTop: 12 }}>{processingError}</Text>}
          </View>
        )}

        {activeTab === 'tabulation' && (
          <View style={s.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
              <View>
                <Text style={s.cardHeading}>{examTitle}</Text>
                <Text style={s.subhead}>
                  Total Candidates: {resultsData.length}
                  {currentBatchId ? ` • Saved Permanently (ID #${currentBatchId})` : ''}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                <TouchableOpacity
                  style={[s.actionBtnIndigo, savingBatch && { opacity: 0.6 }]}
                  onPress={saveCurrentBatch}
                  disabled={savingBatch}
                >
                  <Text style={s.actionBtnText}>
                    {savingBatch ? 'Saving...' : currentBatchId ? '💾 Update Saved' : '💾 Save Permanently'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.actionBtnGreen, exportingXlsx && { opacity: 0.6 }]}
                  onPress={downloadTabulationExcel}
                  disabled={exportingXlsx}
                >
                  <Text style={s.actionBtnText}>
                    {exportingXlsx ? 'Preparing .xlsx...' : '📥 Download Tabulation (.xlsx)'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.actionBtnBlue} onPress={printOfficialResults}>
                  <Text style={s.actionBtnText}>🖨️ Print Official Board Pages (Unchanged)</Text>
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
                  const isOk = Boolean(item.result?.success);
                  const r = item.result?.data || {};
                  const statusText = isOk ? (r.resultStatus || 'PASS') : 'Not Found';
                  const isFail = !isOk || /fail|not found|supple/i.test(statusText);
                  const subs = (r.subjects || []).map((sub: any) => `${sub.subject}:${sub.marks}`).join(', ');

                  return (
                    <View key={idx} style={[s.tblRow, idx % 2 === 1 && s.tblRowAlt]}>
                      <Text style={[s.tblCell, { width: 50 }]}>{idx + 1}</Text>
                      <Text style={[s.tblCell, { width: 90 }]}>{sStu.aamReg || '-'}</Text>
                      <Text style={[s.tblCell, { width: 170, fontWeight: '600' }]}>{r.candidateName || sStu.name || 'N/A'}</Text>
                      <Text style={[s.tblCell, { width: 120 }]}>{r.rollNo || sStu.roll || '-'}</Text>
                      <Text style={[s.tblCell, { width: 130 }]}>{r.regNo || sStu.reg || '-'}</Text>
                      <Text style={[s.tblCell, { width: 90, color: isFail ? '#dc2626' : '#16a34a', fontWeight: 'bold' }]}>
                        {statusText}
                      </Text>
                      <Text style={[s.tblCell, { width: 80, fontWeight: 'bold' }]}>{r.grandTotal || '-'}</Text>
                      <Text numberOfLines={1} style={[s.tblCell, { width: 320, color: '#475569' }]}>
                        {subs || (isOk ? 'Result Found' : item.result?.error || 'N/A')}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        )}
        {activeTab === 'saved' && (
          <View style={s.card}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <View>
                <Text style={s.cardHeading}>Saved Board Results (Permanent Archive)</Text>
                <Text style={s.subhead}>
                  Open any saved exam batch to view tabulation, download Excel, or reprint official marksheets anytime.
                </Text>
              </View>
              <TouchableOpacity style={s.backBtn} onPress={loadSavedBatches}>
                <Text style={s.backBtnText}>↻ Refresh</Text>
              </TouchableOpacity>
            </View>

            {loadingBatches ? (
              <ActivityIndicator color="#1e3a8a" style={{ marginVertical: 20 }} />
            ) : savedBatches.length === 0 ? (
              <Text style={{ color: '#64748b', paddingVertical: 16 }}>
                No saved board result batches yet. Fetch results from Tab 1 and they will be saved here automatically.
              </Text>
            ) : (
              savedBatches.map((batch) => (
                <View key={batch.id} style={s.savedRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: '700', color: '#0f172a' }}>
                      {batch.exam_title}
                    </Text>
                    <Text style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
                      Fetched: {batch.fetched_count}/{batch.total_students} • Saved by: {batch.created_by || 'admin'} • Updated: {new Date(batch.updated_at).toLocaleString('en-IN')}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      style={[s.actionBtnBlue, openingBatchId === batch.id && { opacity: 0.6 }]}
                      onPress={() => openSavedBatch(batch.id)}
                      disabled={openingBatchId === batch.id}
                    >
                      <Text style={s.actionBtnText}>
                        {openingBatchId === batch.id ? 'Loading...' : 'Open & Print'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={s.actionBtnRed}
                      onPress={() => deleteSavedBatch(batch)}
                    >
                      <Text style={s.actionBtnText}>Delete</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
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
  actionBtnIndigo: { backgroundColor: '#4338ca', paddingVertical: 9, paddingHorizontal: 14, borderRadius: 8 },
  actionBtnGreen: { backgroundColor: '#15803d', paddingVertical: 9, paddingHorizontal: 14, borderRadius: 8 },
  actionBtnBlue: { backgroundColor: '#0284c7', paddingVertical: 9, paddingHorizontal: 14, borderRadius: 8 },
  actionBtnRed: { backgroundColor: '#dc2626', paddingVertical: 9, paddingHorizontal: 14, borderRadius: 8 },
  actionBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    marginBottom: 10,
    backgroundColor: '#f8fafc',
  },
  mappingBox: {
    marginTop: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    backgroundColor: '#f8fafc',
  },
  mappingRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  tblRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#e2e8f0', paddingVertical: 9, alignItems: 'center' },
  tblHead: { backgroundColor: '#f8fafc', borderTopWidth: 1, borderTopColor: '#e2e8f0' },
  tblRowAlt: { backgroundColor: '#fcfcfd' },
  tblCell: { paddingHorizontal: 8, fontSize: 13, color: '#1e293b' },
});
