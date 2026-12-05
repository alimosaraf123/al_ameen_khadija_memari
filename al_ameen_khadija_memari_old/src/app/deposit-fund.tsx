import React, {
  useEffect,
  useMemo,
  useState,
} from 'react';

import {
  Alert,
  Image,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import {
  SafeAreaView,
} from 'react-native-safe-area-context';

import {api, API_BASE} from '../lib/api';
import {getUser} from '../lib/auth';
import {router} from 'expo-router';
import {useLocalSearchParams} from 'expo-router';
import AcademyHeader from '../components/AcademyHeader';
import DatePickerField from '../components/DatePickerField';

import {
  Field,
  Button,
  Card,
  H1,
  Muted,
} from '../components/ui';


type Student = {
  id: number;
  registration_no?: string;
  student_name?: string;
  class_name?: string;
  roll_no?: string;
  father_name?: string;
  whatsapp_number?: string;
  guardian_mobile?: string;
  father_mobile?: string;
  mother_mobile?: string;
  mobile_number?: string;
  photo_url?: string;
};


export default function DepositFund() {

  const [students, setStudents] =
    useState<Student[]>([]);

  const [search, setSearch] =
    useState('');
  const [showStudentPicker, setShowStudentPicker] = useState(false);
  const [highlightedStudentIndex, setHighlightedStudentIndex] = useState(0);

  const [
    selectedStudent,
    setSelectedStudent
  ] = useState<Student | null>(null);

  const [
    fundData,
    setFundData
  ] = useState<any>(null);

  const [
    transactionType,
    setTransactionType
  ] = useState<
    'deposit' | 'expense'
  >('expense');

  const [amount, setAmount] =
    useState('');

  const [details, setDetails] =
    useState('Cash');

  const [paymentMode, setPaymentMode] = useState<'cash'>('cash');

  const [sdfBookNo, setSdfBookNo] = useState('');
  const [bookNoEditing, setBookNoEditing] = useState(true);

  const [
    referenceNo,
    setReferenceNo
  ] = useState('');

  const [billNumber, setBillNumber] = useState('');

  const [
    saving,
    setSaving
  ] = useState(false);

  const [dashboard, setDashboard] = useState<any>(null);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [statement, setStatement] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<'statement' | 'transactions'>('transactions');
  const [userRole, setUserRole] = useState('');
  const {tab} = useLocalSearchParams<{tab?: string}>();

  useEffect(() => {
    if (tab === 'daybook') setActiveTab('statement');
  }, [tab]);


  // =====================================
  // LOAD STUDENTS
  // =====================================

  const loadStudents =
    async () => {

      try {

        const data =
          await api(
            '/api/students'
          );

        setStudents(
          data.students || []
        );

      } catch (e: any) {

        Alert.alert(
          'Error',
          e.message
        );

      }

    };


  useEffect(() => {
    loadStudents();
    void getUser<any>().then(user => setUserRole(String(user?.role || '')));
    api('/api/guardians/admin/deposit-fund-report').then(setDashboard).catch(() => {});
  }, []);

  const deleteDueItem = async (item: any) => {
    if (userRole !== 'super_admin' || !selectedStudent?.id) return;
    const label = `Due: ${item.due_title || 'SDF Due'} ₹${Number(item.amount || 0).toFixed(2)}`;
    const confirmed = Platform.OS === 'web'
      ? window.confirm(`Delete this SDF due permanently?\n${label}`)
      : await new Promise<boolean>(resolve => Alert.alert('Delete SDF due', `Delete permanently?\n${label}`, [{text: 'Cancel', style: 'cancel', onPress: () => resolve(false)}, {text: 'Delete', style: 'destructive', onPress: () => resolve(true)}]));
    if (!confirmed) return;
    try {
      await api(`/api/dues/${item.id}`, {method: 'DELETE'});
      const refreshed = await api(`/api/guardians/admin/student/${selectedStudent.id}/deposit-fund`);
      setFundData(refreshed);
      if (statement) await searchStatement();
      if (Platform.OS === 'web') window.alert('SDF due entry deleted.');
      else Alert.alert('Deleted', 'SDF due entry deleted.');
    } catch (e: any) {
      if (Platform.OS === 'web') window.alert(`Delete failed\n${e.message}`);
      else Alert.alert('Delete failed', e.message);
    }
  };

  const deleteTransaction = async (item: any) => {
    if (userRole !== 'super_admin' || !selectedStudent?.id) return;
    const label = `${item.transaction_type === 'deposit' ? 'Advance/Deposit' : 'Withdrawal'} ₹${Number(item.amount || 0).toFixed(2)} on ${String(item.transaction_date || '').slice(0, 10)}`;
    const confirmed = Platform.OS === 'web'
      ? window.confirm(`Delete this SDF transaction permanently?\n${label}`)
      : await new Promise<boolean>(resolve => Alert.alert('Delete SDF transaction', `Delete permanently?\n${label}`, [{text: 'Cancel', style: 'cancel', onPress: () => resolve(false)}, {text: 'Delete', style: 'destructive', onPress: () => resolve(true)}]));
    if (!confirmed) return;
    try {
      await api(`/api/guardians/admin/student/${selectedStudent.id}/deposit-fund/${item.id}`, {method: 'DELETE'});
      const refreshed = await api(`/api/guardians/admin/student/${selectedStudent.id}/deposit-fund`);
      setFundData(refreshed);
      if (statement) await searchStatement();
      if (Platform.OS === 'web') window.alert('SDF transaction deleted.');
      else Alert.alert('Deleted', 'SDF transaction deleted.');
    } catch (e: any) {
      if (Platform.OS === 'web') window.alert(`Delete failed\n${e.message}`);
      else Alert.alert('Delete failed', e.message);
    }
  };

  const totalSdfDue = Number(dashboard?.summary?.total_due || 0);
  const totalSdfAdvance = Number(dashboard?.summary?.total_positive_balance || 0);
  const selectedNetBalance = Number(fundData?.summary?.net_balance || 0);
  const aggregateSdfBalance = totalSdfAdvance - totalSdfDue;

  const searchStatement = async () => {
    if (!selectedStudent && !fromDate.trim() && !toDate.trim()) return Alert.alert('Required', 'Select a student or enter a date range.');
    try {
      const query = new URLSearchParams();
      if (selectedStudent?.registration_no) query.set('registration_no', String(selectedStudent.registration_no));
      if (fromDate.trim()) query.set('from_date', fromDate.trim());
      if (toDate.trim()) query.set('to_date', toDate.trim());
      setStatement(await api('/api/guardians/admin/deposit-fund-statement?' + query.toString()));
    } catch (e: any) { Alert.alert('Statement', e.message); }
  };

  const getStatementRows = () => [...(statement?.transactions || []).map((x:any) => ({...x, statementType: x.transaction_type === 'deposit' ? 'Deposit' : 'Withdrawal', deposit: x.transaction_type === 'deposit' ? Number(x.amount || 0) : 0, withdrawal: x.transaction_type === 'expense' ? Number(x.amount || 0) : 0})), ...(statement?.due_entries || []).map((x:any) => ({...x, statementType: 'Due', deposit: 0, withdrawal: Number(x.amount || 0), running_balance: ''}))].sort((a:any,b:any) => String(a.transaction_date || '').localeCompare(String(b.transaction_date || '')) || Number(a.id || 0) - Number(b.id || 0));
  const formatStatementDate = (value:any) => { const text = String(value || '').slice(0, 10); const parts = text.split('-'); return parts.length === 3 && parts[0].length === 4 ? `${parts[2]}-${parts[1]}-${parts[0]}` : (text || 'All'); };
  const getStatementTotals = () => getStatementRows().reduce((total:any, row:any) => ({deposit: total.deposit + Number(row.deposit || 0), withdrawal: total.withdrawal + Number(row.withdrawal || 0), balance: total.balance + Number(row.deposit || 0) - Number(row.withdrawal || 0)}), {deposit: 0, withdrawal: 0, balance: 0});

  const printStatement = () => {
    if (Platform.OS !== 'web' || !statement) return Alert.alert('Print', 'Statement print is available on web.');
    const esc = (v:any) => String(v ?? '').replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c] || c));
    const rows = getStatementRows().map((x:any) => `<tr><td>${esc(x.registration_no)}</td><td>${esc(x.student_name)}</td><td>${esc(String(x.transaction_date || '').slice(0,10))}</td><td>${esc(x.statementType)}</td><td>${x.deposit ? Number(x.deposit).toFixed(2) : ''}</td><td>${x.withdrawal ? Number(x.withdrawal).toFixed(2) : ''}</td><td>${x.running_balance === '' ? '' : Number(x.running_balance || 0).toFixed(2)}</td><td>${esc(x.details)}</td></tr>`).join('');
    const totals = getStatementTotals();
    const w = window.open('', '_blank'); if (!w) return;
    const signed = Number(statement.summary?.balance || 0); const sign = signed > 0 ? '+' : signed < 0 ? '-' : '';
    w.document.write(`<html><head><title>Deposit Fund Statement</title><style>body{font-family:Arial;padding:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:7px;text-align:left}th{background:#f1f5f9}h2{margin-bottom:4px}.range{font-weight:700;margin:8px 0}.summary{margin:12px 0}</style></head><body><h2>Student Deposit Fund Statement</h2><div class=range>Download Range: ${esc(formatStatementDate(statement.from_date || fromDate))} to ${esc(formatStatementDate(statement.to_date || toDate))}</div><div>Student: ${esc(statement.student?.student_name || 'All students')} | Registration: ${esc(statement.student?.registration_no || statement.registration_no || 'All')}</div><div class=summary>Balance: ${sign}₹${Math.abs(signed).toFixed(2)}</div><table><thead><tr><th>Reg.</th><th>Student</th><th>Date</th><th>Type</th><th>Deposit</th><th>Withdrawal</th><th>Balance</th><th>Details</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><th colspan="4">Total</th><th>${totals.deposit.toFixed(2)}</th><th>${totals.withdrawal.toFixed(2)}</th><th>${totals.balance.toFixed(2)}</th><th></th></tr></tfoot></table></body></html>`); w.document.close(); setTimeout(() => w.print(), 300);
  };

  const downloadStatementExcel = () => {
    if (Platform.OS !== 'web' || !statement) return Alert.alert('Excel', 'Excel download is available on web.');
    const esc = (v:any) => String(v ?? '').replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c] || c));
    const rows = getStatementRows().map((x:any) => `<tr><td>${esc(x.registration_no)}</td><td>${esc(x.student_name)}</td><td>${esc(String(x.transaction_date || '').slice(0,10))}</td><td>${esc(x.statementType)}</td><td>${x.deposit ? Number(x.deposit).toFixed(2) : ''}</td><td>${x.withdrawal ? Number(x.withdrawal).toFixed(2) : ''}</td><td>${x.running_balance === '' ? '' : Number(x.running_balance || 0).toFixed(2)}</td><td>${esc(x.details)}</td></tr>`).join('');
    const totals = getStatementTotals();
    const html = `<html><head><meta charset="UTF-8"><style>table{border-collapse:collapse}th,td{border:1px solid #999;padding:6px;text-align:left}th{background:#eaf0f6}.range{font-weight:700;margin:8px 0}</style></head><body><h2>Student Deposit Fund Statement</h2><div class="range">Download Range: ${esc(formatStatementDate(statement.from_date || fromDate))} to ${esc(formatStatementDate(statement.to_date || toDate))}</div><table><thead><tr><th>Reg.</th><th>Student</th><th>Date</th><th>Type</th><th>Deposit</th><th>Withdrawal</th><th>Balance</th><th>Details</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><th colspan="4">Total</th><th>${totals.deposit.toFixed(2)}</th><th>${totals.withdrawal.toFixed(2)}</th><th>${totals.balance.toFixed(2)}</th><th></th></tr></tfoot></table></body></html>`;
    const blob = new Blob([html], {type: 'application/vnd.ms-excel;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sdf-statement-${statement.registration_no || 'all'}-${new Date().toISOString().slice(0,10)}.xls`;
    link.click();
    URL.revokeObjectURL(url);
  };


  // =====================================
  // SEARCH STUDENTS
  // =====================================

  const filteredStudents =
    useMemo(() => {

      const q =
        search
          .trim()
          .toLowerCase();


      if (!q) {
        return showStudentPicker ? students.slice(0, 50) : [];
      }


      return students
        .filter((student) => {

          const fields = [

            student.registration_no,

            student.student_name,

            student.class_name,

            student.roll_no,

            student.father_name,

          ];


          return fields.some(
            (value) =>
              String(value || '')
                .toLowerCase()
                .includes(q)
          );

        })
        .slice(0, 30);

    }, [
      search,
      students,
      showStudentPicker,
    ]);

  const moveStudentWithKey = (event: any) => {
    const key = event?.key || event?.nativeEvent?.key;
    if (!filteredStudents.length) return;
    if (key === 'ArrowDown') {
      event.preventDefault?.();
      setHighlightedStudentIndex(index => Math.min(index + 1, filteredStudents.length - 1));
    } else if (key === 'ArrowUp') {
      event.preventDefault?.();
      setHighlightedStudentIndex(index => Math.max(index - 1, 0));
    } else if (key === 'Enter') {
      event.preventDefault?.();
      void selectStudent(filteredStudents[highlightedStudentIndex] || filteredStudents[0]);
    }
  };


  // =====================================
  // LOAD FUND
  // =====================================

  const loadFund =
    async (
      studentId: number
    ) => {

      try {

        const data =
          await api(
            `/api/guardians/admin/student/${studentId}/deposit-fund`
          );

        setFundData(data);
        setSdfBookNo(String(data.student?.sdf_book_no || ''));
        setBookNoEditing(!String(data.student?.sdf_book_no || '').trim());

      } catch (e: any) {

        Alert.alert(
          'Error',
          e.message
        );

      }

    };


  // =====================================
  // SELECT STUDENT
  // =====================================

  const selectStudent =
    async (
      student: Student
    ) => {

      setSelectedStudent(
        student
      );

      setSearch('');

      setAmount('');

      setTransactionType('expense');

      setDetails('Cash');

      setReferenceNo('');

      await loadFund(
        student.id
      );

    };

  const openStatementStudent = async (row: any) => {
    const found = students.find((item) => String(item.registration_no) === String(row.registration_no));
    if (!found) return Alert.alert('Student', 'Student account could not be found.');
    setActiveTab('transactions');
    await selectStudent(found);
  };


  // =====================================
  // SAVE TRANSACTION
  // =====================================

  const saveSdfBookNo = async () => {
    if (!selectedStudent) return;
    try {
      await api(`/api/guardians/admin/student/${selectedStudent.id}/deposit-fund-book`, {
        method: 'PATCH',
        body: JSON.stringify({ sdf_page_no: sdfBookNo.trim() }),
      });
      setFundData((current: any) => current ? { ...current, student: { ...current.student, sdf_book_no: sdfBookNo.trim() } } : current);
      setBookNoEditing(false);
      Alert.alert('Saved', 'SDF Page No. updated successfully.');
    } catch (e: any) {
      Alert.alert('SDF Page No.', e.message || 'Could not update SDF Page No.');
    }
  };

  const saveTransaction =
    async () => {

      if (!selectedStudent) {
        return;
      }


      const numericAmount =
        Number(amount);


      if (
        !numericAmount ||
        numericAmount <= 0
      ) {

        Alert.alert(
          'Invalid Amount',
          'Enter a valid amount.'
        );

        return;

      }


      if (!details.trim()) {

        Alert.alert(
          'Required',
          'Enter details or purpose.'
        );

        return;

      }


      try {

        setSaving(true);


        await api(
          `/api/guardians/admin/student/${selectedStudent.id}/deposit-fund`,
          {

            method: 'POST',

            body:
              JSON.stringify({

                transaction_type:
                  transactionType,

                amount:
                  numericAmount,

                details:
                  details.trim(),

                reference_no:
                  referenceNo.trim() ||
                  null,

                payment_mode:
                  transactionType === 'deposit' ? paymentMode : null,

                bill_number:
                  transactionType === 'deposit' ? billNumber.trim() || null : null,

              }),

          }
        );


        Alert.alert(
          'Success',
          transactionType ===
            'deposit'

            ? 'Deposit added successfully.'

            : 'Withdrawal added successfully.'
        );


        setAmount('');

        setDetails('Cash');

        setPaymentMode('cash');

        setReferenceNo('');

        setBillNumber('');


        await loadFund(
          selectedStudent.id
        );


      } catch (e: any) {

        Alert.alert(
          'Error',
          e.message
        );


      } finally {

        setSaving(false);

      }

    };

  const sendDueReminder = async () => {
    if (!selectedStudent) return;
    const rawMobile = String(
      selectedStudent.whatsapp_number ||
      selectedStudent.guardian_mobile ||
      selectedStudent.father_mobile ||
      selectedStudent.mother_mobile ||
      selectedStudent.mobile_number ||
      ''
    ).trim();
    let mobile = rawMobile.replace(/\D/g, '');
    if (mobile.length === 10) mobile = `91${mobile}`;
    if (mobile.length < 12) {
      Alert.alert('WhatsApp Number Missing', 'WhatsApp/guardian mobile number was not found for this student.');
      return;
    }
    const due = Math.abs(Number(fundData?.summary?.net_balance || 0));
    const message = `Al-Ameen Mission\nMemari Khadija Campus\n\nStudent Deposit Fund Reminder\nAssalamualaikum, Dear\nStudent: ${selectedStudent.student_name || '-'}\nRegistration No: ${selectedStudent.registration_no || '-'}\nClass: ${selectedStudent.class_name || '-'}\n\nDeposit Fund Due: ₹${due.toFixed(2)}\n\nPlease arrange to pay the required 'Student Deposit Fund' amount in cash only.\n(If you have already made the payment, please ignore this message.)\n\nThank you.`;
    try {
      await Linking.openURL(`https://wa.me/${mobile}?text=${encodeURIComponent(message)}`);
    } catch {
      Alert.alert('WhatsApp Error', 'Unable to open WhatsApp.');
    }
  };

  // Show outstanding SDF dues and cash transactions in one chronological history.
  const historyItems = [
    ...(fundData?.sdf_dues || []).map((item: any) => ({
      ...item,
      historyType: 'due',
      historyDate: item.due_date || item.created_at || '',
    })),
    ...(fundData?.transactions || []).map((item: any) => ({
      ...item,
      historyType: 'transaction',
      historyDate: item.transaction_date || item.created_at || '',
    })),
  ].sort((a: any, b: any) => {
    const byDate = String(b.historyDate).localeCompare(String(a.historyDate));
    return byDate || Number(b.id || 0) - Number(a.id || 0);
  });


  const statementTotals = getStatementTotals();
  const combinedDue = (statement?.balances || []).reduce((sum:any, row:any) => sum + Math.max(0, -Number(row.balance || 0)), 0);
  const combinedDeposit = (statement?.balances || []).reduce((sum:any, row:any) => sum + Math.max(0, Number(row.balance || 0)), 0);

  return (

    <SafeAreaView
      style={styles.page}
    >

      <ScrollView

        contentContainerStyle={
          styles.content
        }

        keyboardShouldPersistTaps="handled"

      >
        <AcademyHeader extraActions={<TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/superadmin')} style={styles.headerBack}><Text style={styles.headerBackText}>Back</Text></TouchableOpacity>} />

        <H1>
          Student Deposit Fund
        </H1>
        <View style={styles.tabRow}>
          <TouchableOpacity onPress={() => setActiveTab('transactions')} style={[styles.tabButton, activeTab === 'transactions' && styles.tabActive]}>
            <Text style={styles.tabText}>Deposit / Withdrawal</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setActiveTab('statement')} style={[styles.tabButton, activeTab === 'statement' && styles.tabActive]}>
            <Text style={styles.tabText}>Statement</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" onPress={() => router.push('/dues' as any)} style={styles.tabButton}>
            <Text style={styles.tabText}>Bulk SDF Due Entry</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" onPress={() => router.replace('/deposit-fund-report' as any)} style={styles.tabButton}>
            <Text style={styles.tabText}>Due Reminder</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.studentSearchRow}>
          <View style={styles.studentSearchInput}>
            <Field placeholder="Registration No / Student Name" value={search} onChangeText={(value: string) => { setSearch(value); setHighlightedStudentIndex(0); }} onKeyDown={moveStudentWithKey} onKeyPress={moveStudentWithKey} onSubmitEditing={() => { if (filteredStudents[highlightedStudentIndex]) void selectStudent(filteredStudents[highlightedStudentIndex]); }} returnKeyType="search" />
          </View>
          <TouchableOpacity style={styles.changeStudentTop} onPress={() => { if (filteredStudents[0]) void selectStudent(filteredStudents[0]); else setShowStudentPicker(true); }}>
            <Text style={styles.changeStudentTopText}>{selectedStudent ? 'Change Student' : 'Select Student'}</Text>
          </TouchableOpacity>
        </View>

        {activeTab === 'statement' && (
          <Card>
          <Text style={styles.heading}>Date Statement / Print</Text>
          <Text style={styles.help}>Select a student above, or enter a date range to see all students' transactions.</Text>
          <View style={styles.dateRow}><DatePickerField label="From Date" value={fromDate} onChange={setFromDate} /><DatePickerField label="To Date" value={toDate} onChange={setToDate} /></View>
          <Button title="View Statement" onPress={searchStatement} />
          {statement && <>
            <View style={styles.statementSummaryBox}>
              <View style={styles.statementSummaryItem}><Text style={styles.statementSummaryLabel}>Total Deposit</Text><Text style={styles.statementDepositValue}>{'\u20B9'}{combinedDeposit.toFixed(2)}</Text></View>
              <View style={styles.statementSummaryItem}><Text style={styles.statementSummaryLabel}>Total Due (Combined)</Text><Text style={styles.statementWithdrawalValue}>{'\u20B9'}{combinedDue.toFixed(2)}</Text></View><View style={styles.statementSummaryItem}><Text style={styles.statementSummaryLabel}>Total Transactions</Text><Text style={styles.statementDepositValue}>{'\u20B9'}{(combinedDeposit+combinedDue).toFixed(2)}</Text></View>
              <View style={styles.statementBalanceBox}>
                <Text style={combinedDeposit - combinedDue >= 0 ? styles.statementAdvanceLabel : styles.statementDueLabel}>
                  {combinedDeposit - combinedDue >= 0 ? 'SDF Advance' : 'SDF Due'}
                </Text>
                <Text style={combinedDeposit - combinedDue >= 0 ? styles.statementAdvanceValue : styles.statementDueValue}>
                  {combinedDeposit - combinedDue < 0 ? '-' : '+'}{'\u20B9'}{Math.abs(combinedDeposit - combinedDue).toFixed(2)}
                </Text>
              </View>
            </View>
            {Platform.OS==='web'&&<ScrollView horizontal style={{marginTop:12}}><View style={{minWidth:1015,borderWidth:1,borderColor:'#b8c9db'}}><View style={{flexDirection:'row',backgroundColor:'#d8f2fa'}}>{['#','T. ID','Date','Reg.','Class','Name','Particulars','Withdrawal','Deposit','Balance','Remarks','Exe. By'].map((h,i)=><Text key={h} style={[styles.statementTableHead,{width:[35,60,90,65,55,130,150,85,85,85,90,60][i]}]}>{h}</Text>)}</View>{getStatementRows().map((item:any,i:number)=><View key={String(item.id)+'-'+i} style={{flexDirection:'row',backgroundColor:i%2?'#f5f5f5':'#fff'}}><Text style={[styles.statementTableCell,{width:35}]}>{i+1}</Text><Text style={[styles.statementTableCell,{width:60}]}>{item.id||'-'}</Text><Text style={[styles.statementTableCell,{width:90}]}>{String(item.transaction_date||'').slice(0,10)}</Text><Text style={[styles.statementTableCell,{width:65}]}>{item.registration_no||'-'}</Text><Text style={[styles.statementTableCell,{width:55}]}>{item.class_name||'-'}</Text><Text style={[styles.statementTableCell,{width:130}]}>{item.student_name||'-'}</Text><Text style={[styles.statementTableCell,{width:150}]}>{item.statementType==='Due'?(item.due_title||item.details||'Due'):(item.details|| (item.transaction_type==='deposit'?'Cash/Deposited By Self':'Cash/Withdrawal By Self'))}</Text><Text style={[styles.statementTableCell,{width:85}]}>{item.withdrawal?Number(item.withdrawal).toFixed(2):'-'}</Text><Text style={[styles.statementTableCell,{width:85}]}>{item.deposit?Number(item.deposit).toFixed(2):'-'}</Text><Text style={[styles.statementTableCell,{width:85}]}>{item.running_balance===''?'':Number(item.running_balance||0).toFixed(2)}</Text><Text style={[styles.statementTableCell,{width:90}]}>{item.remarks||'-'}</Text><Text style={[styles.statementTableCell,{width:60}]}>{item.created_by||'-'}</Text></View>)}</View></ScrollView>}<Text style={styles.statementHistoryTitle}>Transaction History</Text>
            {(statement.transactions || []).map((item:any) => <View key={item.id} style={styles.statementTransaction}>
              <View style={styles.transactionTop}><Text style={styles.transactionType}>ID: {item.id}</Text><Text style={item.transaction_type === 'deposit' ? styles.depositAmount : styles.expenseAmount}>{item.transaction_type === 'deposit' ? '+' : '-'} {'\u20B9'}{Number(item.amount || 0).toFixed(2)}</Text></View>
              <Text style={styles.transactionDetails}>{String(item.transaction_date || '').slice(0, 10)} · Reg. {item.registration_no || '-'} · {item.details || '-'}</Text>
              {!!item.reference_no && <Text style={styles.transactionMeta}>Reference: {item.reference_no}</Text>}
              <Text style={styles.balanceText}>Balance after transaction: {'\u20B9'}{Number(item.running_balance || 0).toFixed(2)}</Text>
              {userRole === 'super_admin' && String(selectedStudent?.id || '') === String(item.student_id || '') && <TouchableOpacity onPress={() => void deleteTransaction(item)} style={styles.deleteTransactionButton}><Text style={styles.deleteTransactionText}>Delete Transaction</Text></TouchableOpacity>}
            </View>)}
            {!!(statement.due_entries || []).length && <>
              <Text style={styles.statementHistoryTitle}>Due Entries</Text>
              {(statement.due_entries || []).map((item:any) => <View key={`due-${item.id}`} style={styles.statementTransaction}>
                <View style={styles.transactionTop}><Text style={styles.transactionType}>Due</Text><Text style={styles.expenseAmount}>- {'\u20B9'}{Number(item.amount || 0).toFixed(2)}</Text></View>
                <Text style={styles.transactionDetails}>{String(item.transaction_date || '').slice(0, 10)} · Reg. {item.registration_no || '-'} · {item.details || 'SDF Due'}</Text>
                <Text style={styles.transactionMeta}>Class: {item.class_name || '-'}</Text>
              </View>)}
            </>}
            {(() => { const totals = statementTotals; return <View style={styles.statementTotalsRow}>
              <Text style={styles.statementTotalsLabel}>Total</Text>
              <Text style={styles.statementTotalsValue}>Deposit: {'\u20B9'}{totals.deposit.toFixed(2)}</Text>
              <Text style={styles.statementTotalsValue}>Due (Combined): {'\u20B9'}{totals.withdrawal.toFixed(2)}</Text><Text style={styles.statementTotalsValue}>Total Transactions: {'\u20B9'}{(totals.deposit+totals.withdrawal).toFixed(2)}</Text>
              <Text style={[styles.statementTotalsValue, totals.balance < 0 ? styles.statementDueValue : styles.statementAdvanceValue]}>Balance: {totals.balance < 0 ? '-' : '+'}{'\u20B9'}{Math.abs(totals.balance).toFixed(2)}</Text>
            </View>; })()}
            <Text style={styles.dashboardText}>Present Balance: {statementTotals.balance > 0 ? '+' : statementTotals.balance < 0 ? '-' : ''}{'\u20B9'}{Math.abs(combinedDeposit - combinedDue).toFixed(2)}</Text>
            {(statement.balances || []).filter((row:any) => Number(row.balance || 0) !== 0).map((row:any) => <TouchableOpacity key={row.registration_no} accessibilityRole="button" onPress={() => { void openStatementStudent(row); }} style={styles.statementRow}><Text style={styles.statementName}>{row.student_name} · Reg. {row.registration_no}</Text><Text>Balance: {Number(row.balance || 0) > 0 ? '+' : '-'}₹{Math.abs(Number(row.balance || 0)).toFixed(2)}</Text><Text style={styles.statementLink}>Open student account</Text></TouchableOpacity>)}
            <Button title="Download Excel" onPress={downloadStatementExcel} />
            <Button title="Print Statement" onPress={printStatement} />
          </>}
          </Card>
        )}


        {activeTab === 'transactions' && (
          <>




        {/* =================================
            STUDENT SEARCH
        ================================= */}

        {(!selectedStudent || search.trim()) && (

          <>

            {filteredStudents.map(
              (student, index) => (

                <TouchableOpacity

                  key={student.id}

                  style={[styles.studentCard, index === highlightedStudentIndex && styles.highlightedStudentCard]}

                  onPress={() =>
                    selectStudent(
                      student
                    )
                  }

                >

                  <Text
                    style={
                      styles.studentName
                    }
                  >
                    {
                      student.student_name
                    }
                  </Text>


                  <Text
                    style={
                      styles.studentMeta
                    }
                  >

                    Reg:{' '}
                    {
                      student.registration_no ||
                      '-'
                    }

                    {'   '}

                    Class:{' '}
                    {
                      student.class_name ||
                      '-'
                    }

                    {'   '}

                    Roll:{' '}
                    {
                      student.roll_no ||
                      '-'
                    }

                  </Text>

                </TouchableOpacity>

              )
            )}


            {!!search.trim() &&
              filteredStudents.length ===
                0 && (

                <Muted>
                  No matching student found
                </Muted>

              )}

          </>

        )}


        {/* =================================
            SELECTED STUDENT
        ================================= */}

        {selectedStudent && (

          <>

            <Card>
              <View style={styles.studentCardInner}>

              <Text
                style={
                  styles.studentName
                }
              >
                {
                  selectedStudent
                    .student_name
                }
                {'  ·  SDF Page No: '}
                <Text style={sdfBookNo.trim() ? styles.savedBookNo : undefined}>{sdfBookNo || '-'}</Text>
              </Text>

              <View style={styles.bookNoRow}>
                <Field
                  placeholder="SDF Page No."
                  value={sdfBookNo}
                  onChangeText={setSdfBookNo}
                  onSubmitEditing={() => bookNoEditing ? saveSdfBookNo() : setBookNoEditing(true)}
                  returnKeyType="done"
                  style={styles.bookNoInput}
                />
              </View>
              <Text style={styles.studentMeta}>Registration No: {selectedStudent.registration_no || '-'}</Text>
              <Text style={styles.studentMeta}>Class: {selectedStudent.class_name || '-'}   Roll: {selectedStudent.roll_no || '-'}</Text>
  
<View style={styles.netBalanceBox}>

  {(fundData?.student?.photo_url || selectedStudent?.photo_url) ? (
    <Image source={{uri: /^http/.test(String(fundData?.student?.photo_url || selectedStudent?.photo_url)) ? String(fundData?.student?.photo_url || selectedStudent?.photo_url) : API_BASE + String(fundData?.student?.photo_url || selectedStudent?.photo_url)}} style={styles.balanceStudentPhoto} />
  ) : null}

  <Text style={styles.netBalanceLabel}>
    Current Fund Balance
  </Text>

  <Text
    style={[
      styles.netBalanceValue,

      Number(
        fundData?.summary?.net_balance || 0
      ) > 0
        ? styles.positiveBalance
        : Number(
            fundData?.summary?.net_balance || 0
          ) < 0
        ? styles.negativeBalance
        : styles.zeroBalance,
    ]}
  >

    {Number(
      fundData?.summary?.net_balance || 0
    ) > 0
      ? '+ '
      : Number(
          fundData?.summary?.net_balance || 0
        ) < 0
      ? '- '
      : ''}

    ₹
    {Math.abs(
      Number(
        fundData?.summary?.net_balance || 0
      )
    ).toFixed(2)}

  </Text>

      <Text style={styles.netBalanceStatus} numberOfLines={1}>

    {Number(
      fundData?.summary?.net_balance || 0
    ) > 0
      ? 'Fund balance'
      : Number(
          fundData?.summary?.net_balance || 0
        ) < 0
      ? 'Fund shortfall / due'
      : 'Fund Balance Zero'}

  </Text>

  {Number(fundData?.summary?.net_balance || 0) < 0 && (
    <TouchableOpacity style={styles.whatsappButton} onPress={sendDueReminder}>
      <Text style={styles.whatsappText}>WhatsApp</Text>
    </TouchableOpacity>
  )}

</View>
              </View>
            </Card>


            {/* ===============================
                ADD TRANSACTION
            =============================== */}

            <Text
              style={styles.transactionHeading}
            >
              Add Transaction
            </Text>


            <Card>

              <View
                style={
                  styles.typeRow
                }
              >

                <TouchableOpacity

                  style={[
                    styles.typeButton,

                    transactionType ===
                      'deposit' &&
                      styles.typeSelected
                  ]}

                  onPress={() =>
                    setTransactionType(
                      'deposit'
                    )
                  }

                >

                  <Text
                    style={[
                      styles.typeText,

                      transactionType ===
                        'deposit' &&
                        styles.typeSelectedText
                    ]}
                  >
                    Deposit
                  </Text>

                </TouchableOpacity>


                <TouchableOpacity

                  style={[
                    styles.typeButton,

                    transactionType ===
                      'expense' &&
                      styles.typeSelected
                  ]}

                  onPress={() =>
                    setTransactionType(
                      'expense'
                    )
                  }

                >

                  <Text
                    style={[
                      styles.typeText,

                      transactionType ===
                        'expense' &&
                        styles.typeSelectedText
                    ]}
                  >
                    Withdrawal
                  </Text>

                </TouchableOpacity>

              </View>


              {transactionType === 'deposit' && <View style={styles.paymentModeRow}>
                <Text style={styles.paymentModeLabel}>Payment Mode</Text>
                <View style={[styles.paymentModeButton, styles.paymentModeSelected]}>
                  <Text style={[styles.paymentModeText, styles.paymentModeSelectedText]}>Cash</Text>
                </View>
              </View>}


              <Field

                placeholder="Amount"

                value={amount}

                onChangeText={(value: string) =>
                  setAmount(
                    value.replace(
                      /[^0-9.]/g,
                      ''
                    )
                  )
                }

                keyboardType="decimal-pad"
                onSubmitEditing={saveTransaction}
                returnKeyType="done"

              />
              )}


              {Platform.OS === 'web' ? (
                <input
                  type="text"
                  spellCheck={true}
                  lang="en"
                  value={details}
                  onChange={(e: any) => setDetails(e.target.value)}
                  placeholder={transactionType === 'deposit' ? 'Details (e.g. Guardian Deposit)' : 'Withdrawal Details (e.g. Medicine)'}
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    border: '1px solid #cbd5e1',
                    borderRadius: 8,
                    padding: '11px 12px',
                    fontSize: 14,
                    marginBottom: 10,
                    backgroundColor: '#fff',
                  }}
                />
              ) : (
                <Field
                  spellCheck={true}
                  autoCorrect={true}
                  placeholder={
                  transactionType ===
                    'deposit'

                    ? 'Details (e.g. Guardian Deposit)'

                    : 'Withdrawal Details (e.g. Medicine)'
                }

                value={details}

                onChangeText={
                  setDetails
                }

                onSubmitEditing={saveTransaction}
                returnKeyType="done"

              />
              )}


              <Field

                placeholder="Reference No (Optional)"

                value={
                  referenceNo
                }

                onChangeText={
                  setReferenceNo
                }

                onSubmitEditing={saveTransaction}
                returnKeyType="done"

              />
              )}


              {transactionType === 'deposit' && <Field
                placeholder="Bill Number (Optional)"
                value={billNumber}
                onChangeText={setBillNumber}
                onSubmitEditing={saveTransaction}
                returnKeyType="done"
              />}


              <Button

                title={
                  saving
                    ? 'Saving...'

                    : transactionType ===
                        'deposit'

                    ? 'Add Deposit'

                    : 'Add Withdrawal'
                }

                onPress={
                  saveTransaction
                }

              />

            </Card>


            {/* ===============================
                TRANSACTION HISTORY
            =============================== */}

            <Text
              style={styles.heading}
            >
              Transaction History
            </Text>

            {historyItems.map((item: any) => item.historyType === 'due' ? (
              <View key={`due-${item.id}`} style={styles.transactionCard}>
                <View style={styles.transactionTop}>
                  <Text style={styles.transactionType}>Due</Text>
                  <Text style={styles.expenseAmount}>- ₹{Number(item.amount || 0).toFixed(2)}</Text>
                </View>
                <Text style={styles.transactionDetails}>{item.due_title || 'SDF Due'}{item.session_name ? ` · Session ${item.session_name}` : ''}</Text>
                <Text style={styles.transactionMeta}>Due date: {item.due_date ? String(item.due_date).slice(0, 10) : '-'}</Text>
                {userRole === 'super_admin' && <TouchableOpacity onPress={() => void deleteDueItem(item)} style={styles.deleteTransactionButton}><Text style={styles.deleteTransactionText}>Delete Transaction</Text></TouchableOpacity>}
              </View>
            ) : (
              <View key={`transaction-${item.id}`} style={styles.transactionCard}>
                <View style={styles.transactionTop}>
                  <Text style={styles.transactionType}>
                    {item.transaction_type === 'deposit' ? 'Deposit' : 'Withdrawal'}
                  </Text>
                  <Text style={item.transaction_type === 'deposit' ? styles.depositAmount : styles.expenseAmount}>
                    {item.transaction_type === 'deposit' ? '+ ' : '- '}<Text style={styles.currency}>₹</Text>{Number(item.amount || 0).toFixed(2)}
                  </Text>
                </View>
                <Text style={styles.transactionDetails}>{item.details || '-'}</Text>
                <Text style={styles.transactionMeta}>Date: {String(item.transaction_date || '').slice(0, 10)}</Text>
                {!!item.reference_no && <Text style={styles.transactionMeta}>Ref: {item.reference_no}</Text>}
                {userRole === 'super_admin' && <TouchableOpacity onPress={() => void deleteTransaction(item)} style={styles.deleteTransactionButton}><Text style={styles.deleteTransactionText}>Delete Transaction</Text></TouchableOpacity>}
                <Text style={styles.balanceText}>Balance after transaction: <Text style={styles.currency}>₹</Text>{Number(item.running_balance || 0).toFixed(2)}</Text>
              </View>
            ))}


            {!historyItems.length && (

              <Muted>
                No transactions yet.
              </Muted>

            )}

          </>
        )}

          </>
        )}


      </ScrollView>

    </SafeAreaView>

  );

}


const styles =
  StyleSheet.create({
netBalanceBox: {
  position: 'absolute',
  right: 320,
  top: 4,
  width: 190,
  backgroundColor: '#f8fafc',
  borderRadius: 9,
  padding: 8,
  alignItems: 'center',
},

balanceStudentPhoto: {
  position: 'absolute',
  left: -500,
  top: -20,
  width: 100,
  height: 100,
  borderRadius: 10,
  resizeMode: 'cover',
},

netBalanceLabel: {
  color: '#667085',
  fontWeight: '700',
  marginBottom: 3,
  fontSize: 12,
},

netBalanceValue: {
  fontSize: 22,
  fontWeight: '900',
},

positiveBalance: {
  color: '#137333',
},

negativeBalance: {
  color: '#c62828',
},

zeroBalance: {
  color: '#475467',
},

netBalanceStatus: {
  marginTop: 3,
  fontSize: 12,
  color: '#667085',
  textAlign: 'center',
},

whatsappButton: {
  position: 'absolute',
  left: 200,
  top: 0,
  width: 72,
  minHeight: 64,
  backgroundColor: '#25D366',
  paddingHorizontal: 6,
  paddingVertical: 7,
  borderRadius: 8,
  alignItems: 'center',
  justifyContent: 'center',
},

whatsappText: {
  color: '#fff',
  fontWeight: '800',
  fontSize: 11,
  textAlign: 'center',
},
    page: {
      flex: 1,
      backgroundColor:
        '#f3f6f9',
    },

  headerBack: {
    marginLeft: 'auto',
      backgroundColor: '#e5eef8',
      paddingHorizontal: 13,
      paddingVertical: 9,
      borderRadius: 7,
    },
    headerBackText: { color: '#1764a5', fontWeight: '800' },

    backButton: {
      alignSelf: 'flex-start',
      backgroundColor: '#e5eef8',
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 7,
      marginBottom: 6,
    },

    backText: {
      color: '#1764a5',
      fontWeight: '800',
    },

    content: {
      padding: 16,
      paddingBottom: 70,
    },

    help: {
      color: '#667085',
      marginTop: 5,
      marginBottom: 15,
    },

    dashboardText: {
      fontSize: 16,
      fontWeight: '800',
      marginVertical: 3,
    },

    sdfSummary: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 18,
      marginVertical: 14,
      paddingHorizontal: 4,
    },
    sdfSummaryCard: {
      flex: 1,
      minWidth: 180,
      backgroundColor: '#fff',
      borderRadius: 10,
      padding: 12,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-start',
      gap: 18,
    },
    sdfLabel: {
      color: '#667085',
      fontWeight: '700',
    },
    sdfDue: {
      fontSize: 18,
      fontWeight: '900',
      color: '#c62828',
    },
    sdfAdvance: {
      fontSize: 18,
      fontWeight: '900',
      color: '#087f5b',
    },

    statementRow: {
      borderTopWidth: 1,
      borderTopColor: '#e5e7eb',
      paddingVertical: 7,
    },

    statementName: {
      fontWeight: '800',
    },

    statementLink: {
      color: '#1768c5',
      fontWeight: '800',
      marginTop: 3,
    },

    statementTableHead:{padding:5,borderRightWidth:1,borderBottomWidth:1,borderColor:'#9fb4ca',fontWeight:'900',color:'#173f68'},statementTableCell:{padding:5,borderRightWidth:1,borderBottomWidth:1,borderColor:'#d5dee8',fontSize:12},statementHistoryTitle: {
      fontSize: 17,
      fontWeight: '900',
      marginTop: 12,
      marginBottom: 8,
    },

    statementTransaction: {
      backgroundColor: '#fff',
      borderTopWidth: 1,
      borderTopColor: '#e5e7eb',
      paddingVertical: 10,
    },

    statementTotalsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 10,
      marginTop: 8,
      padding: 12,
      backgroundColor: '#eef4fa',
      borderWidth: 1,
      borderColor: '#9fb4c8',
      borderRadius: 6,
    },

    statementTotalsLabel: {
      fontWeight: '900',
      minWidth: 70,
    },

    statementTotalsValue: {
      fontWeight: '900',
      color: '#173d6b',
    },

    statementSummaryBox: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
      marginTop: 12,
      marginBottom: 8,
    },

    statementSummaryItem: {
      flex: 1,
      minWidth: 170,
      backgroundColor: '#f8fafc',
      borderRadius: 8,
      padding: 10,
    },

    statementSummaryLabel: {
      color: '#52677d',
      fontWeight: '700',
    },

    statementDepositValue: {
      color: '#087f5b',
      fontWeight: '900',
      fontSize: 18,
      marginTop: 4,
    },

    statementWithdrawalValue: {
      color: '#c62828',
      fontWeight: '900',
      fontSize: 18,
      marginTop: 4,
    },

    statementBalanceBox: {
      flex: 1,
      minWidth: 190,
      padding: 10,
    },

    statementAdvanceLabel: {
      color: '#087f23',
      fontWeight: '900',
    },

    statementDueLabel: {
      color: '#c62828',
      fontWeight: '900',
    },

    statementAdvanceValue: {
      color: '#087f23',
      fontWeight: '900',
      fontSize: 22,
      marginTop: 3,
    },

    statementDueValue: {
      color: '#c62828',
      fontWeight: '900',
      fontSize: 22,
      marginTop: 3,
    },

    dateRow: {
      flexDirection: 'row',
      gap: 8,
    },

    tabRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
    tabButton: { backgroundColor: '#e5eef8', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 7 },
    tabActive: { backgroundColor: '#1768c5' },
    tabText: { color: '#173d6b', fontWeight: '800' },

    transactionHeading: {
      fontSize: 19,
      fontWeight: '800',
      marginTop: 0,
      marginBottom: 6,
    },

    heading: {
      fontSize: 19,
      fontWeight: '800',
      marginTop: 20,
      marginBottom: 10,
    },

    studentCard: {
      backgroundColor: '#fff',
      padding: 14,
      borderRadius: 10,
      marginBottom: 8,
      borderWidth: 1,
      borderColor: '#d7dde2',
    },

    highlightedStudentCard: {
      borderColor: '#1768c5',
      backgroundColor: '#eaf3ff',
    },

    studentName: {
      fontSize: 18,
      fontWeight: '800',
    },

    studentCardInner: {
      position: 'relative',
      paddingTop: 2,
      paddingRight: 180,
      minHeight: 72,
      paddingBottom: 2,
    },

    savedBookNo: {
      color: '#087f23',
      fontWeight: '900',
    },

    bookNoRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      position: 'absolute',
      right: 0,
      top: 0,
    },

    bookNoInput: {
      width: 64,
      paddingVertical: 7,
      paddingHorizontal: 8,
      marginBottom: 0,
      fontSize: 14,
    },

    bookNoSave: {
      backgroundColor: '#1565c0',
      borderRadius: 8,
      paddingVertical: 8,
      paddingHorizontal: 10,
    },

    bookNoSaveText: {
      color: '#fff',
      fontWeight: '800',
      fontSize: 12,
    },

    studentMeta: {
      color: '#667085',
      marginTop: 5,
    },

    studentSearchRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginBottom: 8, maxWidth: 900 },
    studentSearchInput: { width: 680 },
    changeStudentTop: { backgroundColor: '#1768c5', paddingHorizontal: 14, paddingVertical: 11, borderRadius: 7, marginBottom: 8 },
    changeStudentTopText: { color: '#fff', fontWeight: '800' },

    changeStudent: {
      marginTop: 14,
      padding: 10,
      borderWidth: 1,
      borderColor: '#1565c0',
      borderRadius: 8,
    },

    changeStudentText: {
      textAlign: 'center',
      color: '#087f23',
      fontWeight: '700',
    },

    summaryRow: {
      flexDirection: 'row',
      gap: 10,
      marginBottom: 10,
    },

    summaryBox: {
      flex: 1,
      backgroundColor: '#fff',
      borderRadius: 12,
      padding: 15,
    },

    summaryLabel: {
      color: '#667085',
      marginBottom: 5,
    },

    summaryValue: {
      fontSize: 22,
      fontWeight: '900',
    },

    smallSummaryValue: {
      fontSize: 18,
      fontWeight: '800',
    },

    typeRow: {
      flexDirection: 'row',
      gap: 10,
      marginBottom: 14,
    },

    paymentModeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 12,
    },

    paymentModeLabel: {
      fontWeight: '800',
      color: '#334155',
      marginRight: 4,
    },

    paymentModeButton: {
      borderWidth: 1,
      borderColor: '#94a3b8',
      borderRadius: 7,
      paddingHorizontal: 12,
      paddingVertical: 8,
      backgroundColor: '#fff',
    },

    paymentModeSelected: {
      backgroundColor: '#1769c2',
      borderColor: '#1769c2',
    },

    paymentModeText: {
      color: '#334155',
      fontWeight: '800',
    },

    paymentModeSelectedText: {
      color: '#fff',
    },

    typeButton: {
      flex: 1,
      padding: 12,
      borderWidth: 1,
      borderColor: '#1565c0',
      borderRadius: 9,
    },

    typeSelected: {
      backgroundColor: '#1565c0',
    },

    typeText: {
      textAlign: 'center',
      color: '#087f23',
      fontWeight: '800',
    },

    typeSelectedText: {
      color: '#fff',
    },

    transactionCard: {
      backgroundColor: '#fff',
      padding: 14,
      borderRadius: 10,
      marginBottom: 9,
    },

    transactionTop: {
      flexDirection: 'row',
      justifyContent:
        'space-between',
      alignItems: 'center',
    },

    transactionType: {
      fontWeight: '800',
      fontSize: 16,
    },

    depositAmount: {
      fontWeight: '900',
      fontSize: 17,
      color: '#137333',
    },

    expenseAmount: {
      fontWeight: '900',
      fontSize: 17,
      color: '#c62828',
    },

    transactionDetails: {
      marginTop: 7,
      fontWeight: '600',
    },

    transactionMeta: {
      color: '#667085',
      marginTop: 4,
      fontSize: 13,
    },

    balanceText: {
      marginTop: 7,
      fontWeight: '700',
    },

    deleteTransactionButton: {
      alignSelf: 'flex-start',
      marginTop: 8,
      backgroundColor: '#b42318',
      paddingVertical: 7,
      paddingHorizontal: 10,
      borderRadius: 6,
    },

    deleteTransactionText: {
      color: '#fff',
      fontWeight: '800',
      fontSize: 12,
    },

    currency: {
      fontFamily: 'Arial',
    },

  });
