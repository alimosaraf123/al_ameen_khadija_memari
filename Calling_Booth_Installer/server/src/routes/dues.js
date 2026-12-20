const express=require('express');const pool=require('../db');const {auth,allow}=require('../middleware/auth');const asyncHandler=require('../utils/asyncHandler');const router=express.Router();
const dueReminderService=require('../services/dueReminderService');
const schemaReady=pool.query('ALTER TABLE student_dues ADD COLUMN IF NOT EXISTS session_name VARCHAR(20)');

router.get('/reminder/status',auth,allow('super_admin','admin','office'),asyncHandler(async(req,res)=>{
  const data=await dueReminderService.getReminderStatusPayload();
  res.json({success:true,...data});
}));

router.put('/reminder/settings',auth,allow('super_admin','admin','office'),asyncHandler(async(req,res)=>{
  const hasEnabled=typeof req.body?.is_enabled==='boolean';
  const hasClasses=Array.isArray(req.body?.active_classes);
  const hasForceRun=typeof req.body?.force_run_now==='boolean';
  const hasSdfEnabled=typeof req.body?.sdf_enabled==='boolean';
  const hasSdfForceRun=typeof req.body?.sdf_force_run_now==='boolean';
  const hasSdfClasses=Array.isArray(req.body?.sdf_active_classes);
  const hasSdfMin=req.body?.sdf_min_amount!==undefined;
  const settings=await dueReminderService.setSettings({
    isEnabled:hasEnabled?req.body.is_enabled:undefined,
    activeClasses:hasClasses?req.body.active_classes:undefined,
    forceRunNow:hasForceRun?req.body.force_run_now:undefined,
    sdfEnabled:hasSdfEnabled?req.body.sdf_enabled:undefined,
    sdfForceRunNow:hasSdfForceRun?req.body.sdf_force_run_now:undefined,
    sdfActiveClasses:hasSdfClasses?req.body.sdf_active_classes:undefined,
    sdfMinAmount:hasSdfMin?req.body.sdf_min_amount:undefined,
    updatedBy:req.user?.username||req.user?.name||String(req.user?.userId||'admin')
  });
  res.json({success:true,settings});
}));

router.post('/reminder/sync',auth,allow('super_admin','admin','office'),asyncHandler(async(req,res)=>{
  const result=await dueReminderService.syncEligibleDueStudents();
  res.json({success:true,...result});
}));

router.post('/reminder/sdf/sync',auth,allow('super_admin','admin','office'),asyncHandler(async(req,res)=>{
  const result=await dueReminderService.syncEligibleSdfStudents({minAmount:req.body?.min_amount});
  res.json({success:true,...result});
}));

router.post('/reminder/sdf/test-call',auth,allow('super_admin','admin','office'),asyncHandler(async(req,res)=>{
  const {mobile,reg_no,student_name,sdf_due_amount}=req.body||{};
  const queued=await dueReminderService.queueSdfTestCall({
    mobile,
    regNo:reg_no,
    studentName:student_name,
    sdfDueAmount:sdf_due_amount,
    updatedBy:req.user?.username||req.user?.name||'admin'
  });
  res.json({success:true,queued});
}));

router.post('/reminder/calls/:id/retry',auth,allow('super_admin','admin','office'),asyncHandler(async(req,res)=>{
  const updated=await dueReminderService.resetCallForRetry(req.params.id);
  res.json({success:true,call:updated});
}));

router.post('/reminder/test-call',auth,allow('super_admin','admin','office'),asyncHandler(async(req,res)=>{
  const {mobile,reg_no,student_name,due_months}=req.body||{};
  const queued=await dueReminderService.queueTestCall({
    mobile,
    regNo:reg_no,
    studentName:student_name,
    dueMonths:due_months,
    updatedBy:req.user?.username||req.user?.name||'admin'
  });
  res.json({success:true,queued});
}));
router.get('/student/:id',auth,asyncHandler(async(req,res)=>{await schemaReady;const r=await pool.query(`SELECT * FROM student_dues WHERE student_id=$1 ORDER BY created_at DESC`,[req.params.id]);res.json({success:true,dues:r.rows});}));
router.get('/student/:id/summary',auth,allow('super_admin','admin'),asyncHandler(async(req,res)=>{
  await schemaReady;
  const student=(await pool.query(`SELECT id,registration_no,student_name,class_name,sdf_book_no FROM students WHERE id=$1`,[req.params.id])).rows[0];
  if(!student)return res.status(404).json({success:false,message:'Student not found'});
  const dues=(await pool.query(`SELECT id,due_title,amount,due_date,remarks,status,session_name FROM student_dues d WHERE student_id=$1 AND status='due' AND amount>0 AND NOT (due_title ILIKE 'Bus fare for the third-semester examination.' AND EXISTS (SELECT 1 FROM student_dues d2 WHERE d2.student_id=d.student_id AND d2.due_title ILIKE 'Bus fare for the 3rd semester examination' AND d2.amount=d.amount AND d2.due_date IS NOT DISTINCT FROM d.due_date)) ORDER BY due_date NULLS LAST,created_at`,[req.params.id])).rows;
  const isSdf=x=>Boolean(x.session_name)||/\bs\.?d\.?f\b|student development fund|bus fare|admission fee|registration fee/i.test(String(x.due_title||''));
  const monthlyDues=dues.filter(x=>/monthly|tuition|school fee|fees?/i.test(String(x.due_title||''))&&!isSdf(x));
  const sdfDues=dues.filter(isSdf);
  const tx=(await pool.query(`SELECT COALESCE(SUM(CASE WHEN transaction_type='deposit' THEN amount ELSE 0 END),0) total_deposit,COALESCE(SUM(CASE WHEN transaction_type='expense' THEN amount ELSE 0 END),0) total_expense FROM student_deposit_transactions WHERE student_id=$1`,[req.params.id])).rows[0];
  const transactions=(await pool.query(`SELECT id,student_id,transaction_date,transaction_type,amount,details,reference_no FROM student_deposit_transactions WHERE student_id=$1 ORDER BY transaction_date DESC,id DESC LIMIT 50`,[req.params.id])).rows;
  const totalDeposit=Number(tx.total_deposit||0),totalExpense=Number(tx.total_expense||0);
  const sdfDueEntries=sdfDues.reduce((n,x)=>n+Number(x.amount||0),0);
  res.json({success:true,student,monthly_dues:monthlyDues,monthly_due_total:monthlyDues.reduce((n,x)=>n+Number(x.amount||0),0),sdf_dues:sdfDues,transactions,sdf_due:sdfDueEntries+Math.max(0,totalExpense-totalDeposit),sdf_balance:totalDeposit-totalExpense-sdfDueEntries,total_deposit:totalDeposit,total_expense:totalExpense});
}));
router.post('/',auth,allow('super_admin','admin'),asyncHandler(async(req,res)=>{await schemaReady;const b=req.body;const r=await pool.query(`INSERT INTO student_dues(student_id,due_title,amount,due_date,status,remarks,entered_by,session_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[b.student_id,b.due_title,b.amount,b.due_date||null,b.status||'due',b.remarks||null,req.user.userId,b.session_name||null]);res.status(201).json({success:true,due:r.rows[0]});}));
router.post('/bulk',auth,allow('super_admin','admin'),asyncHandler(async(req,res)=>{await schemaReady;const b=req.body||{};const title=String(b.due_title||'').trim();const amount=Number(b.amount);const className=String(b.class_name||'*').trim();const normalizedClass=className.toLowerCase().replace(/\s+/g,'');const sessionName=String(b.session_name||'').trim()||null;if(!title||!Number.isFinite(amount)||amount<=0)return res.status(400).json({success:false,message:'Due title and a positive amount are required'});const dueDate=b.due_date||null;const sessionExpr=`CONCAT_WS('-', NULLIF(TRIM(COALESCE(s.session_from::text,'')),''), NULLIF(TRIM(COALESCE(s.session_to::text,'')),''))`;const students=(await pool.query(className==='*'?`SELECT s.id FROM students s WHERE s.is_active=TRUE AND ($1::text IS NULL OR ${sessionExpr}=$1::text)`:`SELECT s.id FROM students s WHERE s.is_active=TRUE AND LOWER(REPLACE(s.class_name,' ',''))=$1 AND ($2::text IS NULL OR ${sessionExpr}=$2::text)`,className==='*'?[sessionName]:[normalizedClass,sessionName])).rows;if(!students.length)return res.status(404).json({success:false,message:'No active students found for this class and session'});const result=await pool.query(`INSERT INTO student_dues(student_id,due_title,amount,due_date,status,remarks,entered_by,session_name) SELECT s.id,$1::text,$2::numeric,$3::date,'due',$4::text,$5::bigint,$6::text FROM students s WHERE s.is_active=TRUE AND ($6::text IS NULL OR ${sessionExpr}=$6::text) AND ($7::text='*' OR LOWER(REPLACE(s.class_name,' ',''))=$8::text) AND NOT EXISTS (SELECT 1 FROM student_dues d WHERE d.student_id=s.id AND d.due_title=$1::text AND d.due_date IS NOT DISTINCT FROM $3::date AND d.session_name IS NOT DISTINCT FROM $6::text AND d.status='due')`,[title,amount,dueDate,b.remarks||null,req.user.userId,sessionName,className,normalizedClass]);res.status(201).json({success:true,created:result.rowCount,skipped:students.length-result.rowCount,class_name:className,session_name:sessionName})}));
router.delete('/bulk',auth,allow('super_admin','admin'),asyncHandler(async(req,res)=>{await schemaReady;const b=req.body||{};const title=String(b.due_title||'').trim();const className=String(b.class_name||'*').trim();const normalizedClass=className.toLowerCase().replace(/\s+/g,'');const sessionName=String(b.session_name||'').trim()||null;const dueDate=b.due_date||null;if(!title)return res.status(400).json({success:false,message:'Due title is required to delete bulk dues'});const sessionExpr=`CONCAT_WS('-', NULLIF(TRIM(COALESCE(s.session_from::text,'')),''), NULLIF(TRIM(COALESCE(s.session_to::text,'')),''))`;const result=await pool.query(`DELETE FROM student_dues d USING students s WHERE d.student_id=s.id AND d.due_title=$1::text AND d.status='due' AND d.session_name IS NOT DISTINCT FROM $2::text AND ($2::text IS NULL OR ${sessionExpr}=$2::text) AND ($3::date IS NULL OR d.due_date IS NOT DISTINCT FROM $3::date) AND ($4::text='*' OR LOWER(REPLACE(s.class_name,' ',''))=$5::text) RETURNING d.id`,[title,sessionName,dueDate,className,normalizedClass]);res.json({success:true,deleted:result.rowCount});}));
router.delete('/:id',auth,allow('super_admin','admin'),asyncHandler(async(req,res)=>{await schemaReady;const result=await pool.query('DELETE FROM student_dues WHERE id=$1 RETURNING id,student_id,due_title,amount',[req.params.id]);if(!result.rowCount)return res.status(404).json({success:false,message:'Due entry not found'});res.json({success:true,deleted:result.rows[0]})}));
router.patch('/:id',auth,allow('super_admin','admin'),asyncHandler(async(req,res)=>{const b=req.body;const r=await pool.query(`UPDATE student_dues SET due_title=$1,amount=$2,due_date=$3,status=$4,remarks=$5,updated_at=NOW() WHERE id=$6 RETURNING *`,[b.due_title,b.amount,b.due_date||null,b.status||'due',b.remarks||null,req.params.id]);res.json({success:true,due:r.rows[0]});}));
module.exports=router;
