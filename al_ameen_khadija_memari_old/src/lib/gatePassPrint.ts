const escapeHtml=(value:any)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const money=(value:any)=>value!==null&&value!==undefined&&Number.isFinite(Number(value))?Number(value).toFixed(2):'Unavailable';

// Class V-IX Re-Admission 2027 Fee Table (Old Monthly 2026 -> New Monthly 2027, Yearly/Re-Admission 2027)
const RE_ADMISSION_2027_MAP: Record<number, { newMonthly: number; reAdmission: number }> = {
  13590: { newMonthly: 13890, reAdmission: 48840 },
  13090: { newMonthly: 13390, reAdmission: 47840 },
  12590: { newMonthly: 12890, reAdmission: 46840 },
  12090: { newMonthly: 12390, reAdmission: 45340 },
  11590: { newMonthly: 11890, reAdmission: 43340 },
  11090: { newMonthly: 11390, reAdmission: 41340 },
  10590: { newMonthly: 10890, reAdmission: 40340 },
  10090: { newMonthly: 10390, reAdmission: 39340 },
  9590:  { newMonthly: 9890,  reAdmission: 38440 },
  9090:  { newMonthly: 9390,  reAdmission: 37140 },
  8590:  { newMonthly: 8890,  reAdmission: 36440 },
  8090:  { newMonthly: 8390,  reAdmission: 35340 },
  7590:  { newMonthly: 7890,  reAdmission: 33340 },
  7090:  { newMonthly: 7390,  reAdmission: 31340 },
  6590:  { newMonthly: 6890,  reAdmission: 29540 },
  6090:  { newMonthly: 6390,  reAdmission: 27940 },
  5890:  { newMonthly: 6190,  reAdmission: 26240 },
  5590:  { newMonthly: 5890,  reAdmission: 24840 },
  5390:  { newMonthly: 5690,  reAdmission: 23540 },
  5090:  { newMonthly: 5390,  reAdmission: 22440 },
  4890:  { newMonthly: 5190,  reAdmission: 20940 },
  4590:  { newMonthly: 4890,  reAdmission: 19240 },
  4390:  { newMonthly: 4690,  reAdmission: 17740 },
  4090:  { newMonthly: 4390,  reAdmission: 16840 },
  3890:  { newMonthly: 4190,  reAdmission: 15840 },
  3590:  { newMonthly: 3890,  reAdmission: 15340 },
  3290:  { newMonthly: 3590,  reAdmission: 13840 },
  3090:  { newMonthly: 3390,  reAdmission: 11630 },
  2990:  { newMonthly: 3290,  reAdmission: 9630 },
  2790:  { newMonthly: 3090,  reAdmission: 8430 },
  2590:  { newMonthly: 2890,  reAdmission: 8430 },
  2290:  { newMonthly: 2590,  reAdmission: 7430 },
  1990:  { newMonthly: 2190,  reAdmission: 6140 },
  1890:  { newMonthly: 2090,  reAdmission: 5640 },
  1690:  { newMonthly: 1890,  reAdmission: 3640 },
  1590:  { newMonthly: 1790,  reAdmission: 3640 },
  1390:  { newMonthly: 1590,  reAdmission: 3640 },
  1190:  { newMonthly: 1390,  reAdmission: 3300 },
  990:   { newMonthly: 1190,  reAdmission: 3300 },
  790:   { newMonthly: 890,   reAdmission: 2090 },
  590:   { newMonthly: 590,   reAdmission: 1280 },
  390:   { newMonthly: 390,   reAdmission: 650 },
  0:     { newMonthly: 0,     reAdmission: 100 },
};

function isClassVToIX(className: any): boolean {
  const c = String(className ?? '').trim().toUpperCase().replace(/^CLASS\s*[-:]?\s*/, '');
  return ['V', 'VI', 'VII', 'VIII', 'IX', '5', '6', '7', '8', '9'].includes(c);
}

function getReAdmissionLine(pass: any): string {
  if (!isClassVToIX(pass?.class_name)) return '';
  if (pass?.monthly_fees === null || pass?.monthly_fees === undefined || !Number.isFinite(Number(pass.monthly_fees))) return '';
  const oldFee = Math.round(Number(pass.monthly_fees));
  const row = RE_ADMISSION_2027_MAP[oldFee];
  if (!row) {
    return `<div class="line full readmission"><b>Old Monthly Fees (2026):</b> Rs. ${money(oldFee)} &nbsp;|&nbsp; <b>New Monthly Fees (2027):</b> - &nbsp;|&nbsp; <b>Re-Admission:</b> -</div>`;
  }
  return `<div class="line full readmission"><b>Old Monthly Fees (2026):</b> Rs. ${money(oldFee)} &nbsp;|&nbsp; <b>New Monthly Fees (2027):</b> Rs. ${money(row.newMonthly)} &nbsp;|&nbsp; <b>Re-Admission:</b> Rs. ${money(row.reAdmission)}</div>`;
}

export function gatePassPrintHtml(pass:any,logo:string,photo:string){
 const e=escapeHtml;
 const line=(label:string,value:any)=>`<div class="line"><b>${e(label)}:</b> ${e(value||'-')}</div>`;
 const reAdmissionHtml=getReAdmissionLine(pass);
 const copy=(name:string)=>`<section><header><img class="logo" src="${e(logo)}" alt="Academy logo"/><div class="academy"><h2>Al-Ameen Mission Academy, Memari</h2><p>Memari, Purba Bardhaman - 713146</p><small>Run by: Al-Ameen Mission Trust, Khalatpur, Howrah</small></div>${photo?`<img class="student-photo" src="${e(photo)}" alt="Student photo"/>`:'<div class="student-photo empty"></div>'}</header><div class="copy">${name}</div><h3>Token No: <span>${e(pass.token_no)}</span></h3>${line('Name',pass.student_name)}${line('Registration No',pass.registration_no)}${line('Guardian Name',pass.guardian_name||pass.father_name)}<div class="line"><b>Class:</b> ${e(pass.class_name||'-')} &nbsp; <b>Room:</b> ${e(pass.room_name||'-')}</div><div class="line full"><b>Reason for Leave:</b> ${e(pass.reason||'-')}</div>${line('Departure Date',pass.departure_text)}${line('Return Date',pass.expected_return_text)}<div class="line full"><b>Last Payment:</b> ${pass.last_payment_date?`${e(pass.last_payment_date)} - Rs. ${money(pass.last_payment_amount)} (${pass.last_payment_type==='deposit'?'Deposit':'Withdrawal'})`:'No payment recorded'}</div><div class="line full warning"><b>If Not Return On Specified Day:</b> ${e(pass.late_note||'Have to be Paid as Fine Rs-300 Per Day')}</div><div class="line"><b>SDF Balance:</b> Rs. ${money(pass.sdf_balance)} &nbsp; <b>Due:</b> Rs. ${money(pass.sdf_due)}</div><div class="line"><b>Monthly Fees Due:</b> Rs. ${money(pass.monthly_fees_due)}</div>${reAdmissionHtml}<footer class="${name==='Office Copy'?'office-footer':'guardian-footer'}">${name==='Office Copy'?'<span>Student</span><span>Guardian</span>':''}<span class="officer">Officer In Charge</span></footer></section>`;
 return `<!doctype html><html><head><meta charset="utf-8"><title>Gate Pass ${e(pass.token_no)}</title><style>
 @page{size:A4 landscape;margin:0}
 *{box-sizing:border-box}html,body{width:297mm;height:210mm;margin:0;padding:0;color:#111;font:15px Arial,sans-serif}
 .sheet{width:297mm;min-height:210mm;height:auto;padding:25mm 5mm 5mm;display:grid;grid-template-columns:203.5mm;grid-template-rows:127.8mm 10mm 127.8mm;break-inside:avoid;page-break-inside:avoid}
 section{width:203.5mm;height:127.8mm;border:1px solid #222;border-right:2px solid #222!important;box-shadow:inset -1px 0 0 #222;padding:4.5mm 5mm;position:relative;display:block;min-width:0;overflow:hidden;break-inside:avoid}
 header{display:grid;grid-template-columns:18mm 1fr 22mm;gap:2mm;align-items:center;text-align:center;border-bottom:1px solid #aaa;padding:0 27mm 1mm 0;min-height:23mm;position:relative}
 .logo{width:16mm;height:18mm;object-fit:contain;display:block}.student-photo{width:22mm;height:24mm;object-fit:cover;border:1px solid #555;display:block;position:absolute;right:5mm;top:0;z-index:2}.empty{border:0}
 h2{font-size:25px;line-height:1.1;margin:0 0 2px}.academy p{font-size:15px;line-height:1.15;margin:0 0 2px}.academy small{font-size:11px;line-height:1.1;display:block}
 .copy{text-align:right;font-weight:bold;font-size:14px;margin:0.8mm 0}h3{font-size:18px;margin:0.8mm 0}h3 span{color:#c00}
 .line{display:inline-block;width:50%;vertical-align:top;padding:1.4mm 0;border-bottom:1px solid #ddd;line-height:1.2;font-size:16.5px;overflow-wrap:anywhere}.line.full{display:block;width:100%}
 .line.readmission{font-size:13.5px;padding:1.3mm 2mm;background:#f8fafc;border:1px solid #cbd5e1;margin-top:1.2mm;color:#0f172a}
 footer{position:absolute;left:5mm;right:5mm;bottom:3.5mm;padding-top:3mm;font-size:17px}footer span{border-top:1px dotted #222;padding-top:1mm}.warning{color:#a00;font-weight:700}.office-footer{display:grid;grid-template-columns:1fr 1fr 1fr}.office-footer span:nth-child(2){text-align:center}.office-footer .officer{text-align:right}.guardian-footer{display:flex}.guardian-footer .officer{margin-left:auto}
 .cut{width:203.5mm;height:10mm;display:flex;align-items:center;justify-content:center;border-top:1px dashed #777;border-bottom:1px dashed #777;font-size:11px;letter-spacing:1px}
 @media screen{body{background:#eee;padding:10px}.sheet{background:#fff;margin:auto}}
 @media print{html,body{width:297mm;height:210mm}.warning,.line.readmission{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
 </style></head><body><main class="sheet">${copy('Guardian Copy')}<div class="cut">CUT HERE</div>${copy('Office Copy')}</main></body></html>`;
}
export async function printImageDataUri(url:string){
 if(!url)return '';
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
 try{
  const response=await fetch(url,{signal:controller.signal});
  if(!response.ok)return url;
  const blob=await response.blob();
  return await new Promise<string>(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>resolve(url);reader.readAsDataURL(blob);});
 }catch{return url;}finally{clearTimeout(timer);}
}
export async function waitForPrintImages(doc:Document){
 await Promise.all(Array.from(doc.images).map(image=>new Promise<void>(resolve=>{
  const finish=()=>{clearTimeout(timer);image.onload=null;image.onerror=null;resolve();};
  const timer=setTimeout(finish,20000);
  if(image.complete){finish();return;}
  image.onload=finish;image.onerror=finish;
 })));
 await doc.fonts?.ready;
}
