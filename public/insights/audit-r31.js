/* R3.1: historical manager-approved reports from authenticated dossier API. No browser-side persistence. */
(function(root,factory){'use strict';const lib=factory();if(typeof module==='object'&&module.exports)module.exports=lib;if(root&&root.document){root.BFGAuditR31=lib;lib.install(root);}})(typeof window==='undefined'?null:window,function(){
 'use strict';
 const config={B1:{asset:'b1-eq-p01',code:'BFG-AUDIT-R31-B1',scope:'بسپار ۱'},B3:{asset:'master-1405-1bc5126f854c3668530d3f96afc6d3cb',code:'BFG-AUDIT-R31-B3',scope:'بسپار ۳'}};
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const num=v=>typeof v==='number'&&Number.isFinite(v);
 const format=(v,d=2)=>num(v)?v.toLocaleString('fa-IR',{maximumFractionDigits:d}):'نامعلوم';
 function valid(report,plant){const c=config[plant];return !!(c&&report?.format==='BFG-AUDIT-R31'&&report.version===1&&report.scope===c.scope&&report.equipmentId===c.asset&&report.period==='فروردین تا پایان آبان ۱۴۰۵'&&Array.isArray(report.rows)&&report.rows.length===12&&report.rows.every(r=>typeof r.name==='string'&&typeof r.actual==='string')&&Array.isArray(report.groups)&&Array.isArray(report.electrical));}
 function metrics(report,plant){if(!valid(report,plant))throw Error('INVALID_REPORT');const i=report.inputs||{};const bounded=x=>num(x)&&x>=0&&x<=100?x:null;const r={pmExecuted:bounded(i.pmExecutedPct),pmOnTime:bounded(i.pmOnTimePct),mtbf:null,availability:null,mdt:null,mttr:null,oee:null};
  if(plant==='B1'&&num(i.netHours)&&i.netHours>0&&num(i.stopMinutes)&&i.stopMinutes>=0&&num(i.stopCount)&&i.stopCount>0){r.mtbf=i.netHours/i.stopCount;r.availability=100*i.netHours/(i.netHours+i.stopMinutes/60);r.mdt=i.stopMinutes/i.stopCount;}
  if(plant==='B3'&&num(i.stopMin)&&num(i.stopMax)&&i.stopMin>=0&&i.stopMax>=i.stopMin&&num(i.stopCount)&&i.stopCount>0)r.mdt=(i.stopMin+i.stopMax)/2/i.stopCount;
  return r;
 }
 async function fetchReport(plant,win=typeof window!=='undefined'?window:null){
  const c=config[plant];if(!c||!win||!win.BFGBackend?.user||!win.BFGRuntime?.isServerOnly?.())throw Error('AUTH_REQUIRED');
  const sessionId=win.BFGBackend.user.id;
  const base='/api/equipment/'+encodeURIComponent(c.asset)+'/dossier/documents';
  const response=await win.bfgApi(base);const rows=response?.data?.records;
  if(!Array.isArray(rows))throw Error('DOCUMENTS_UNAVAILABLE');
  const doc=rows.filter(x=>x.code===c.code&&x.version===1&&x.validity!=='obsolete').find(x=>x.equipment_id===c.asset);
  if(!doc||typeof doc.id!=='string')throw Error('REPORT_NOT_FOUND');
  const response2=await win.fetch(base+'/'+encodeURIComponent(doc.id)+'/download',{credentials:'same-origin',cache:'no-store'});
  if(!response2.ok)throw Error('REPORT_DOWNLOAD_FAILED');
  const text=await response2.text();if(text.length>2000000)throw Error('REPORT_TOO_LARGE');
  const report=JSON.parse(text);if(!valid(report,plant)||!win.BFGBackend?.user||win.BFGBackend.user.id!==sessionId)throw Error('INVALID_OR_SESSION_CHANGED');
  return report;
 }
 const card=(title,value,sub)=>`<div class="card kpi"><div class="k-title">${esc(title)}</div><div class="k-val" style="font-size:20px">${esc(value)}</div><div class="k-sub">${esc(sub)}</div></div>`;
 const val=(v,unit='')=>num(v)?format(v)+unit:'داده ناکافی';
 function reportHTML(r,plant,full){const m=metrics(r,plant);return `<section dir="rtl"><h3>${esc(r.scope)} — ${esc(r.period)}</h3><p class="muted">منبع: گزارش واحد استاندارد؛ اطلاعات اعلامی و برآوردی مورد تأیید مدیر فنی. این ارقام گزارش تاریخی هستند، نه شاخص لحظه‌ای یا کل کارخانه.</p><div class="grid g4" style="gap:10px">${card('اجرای کل PM',val(m.pmExecuted,'٪'),'اعلام مدیر؛ هدف ۱۰۰٪، پذیرش ۹۵٪')}${card('PM به‌موقع',val(m.pmOnTime,'٪'),'برآورد مدیریتی؛ هدف ۹۵٪، پذیرش ۹۰٪')}${card('دسترس‌پذیری فنی'+(plant==='B1'?' خط فوم':''),val(m.availability,'٪'),plant==='B1'?'مشروط به انطباق دوره ۶۴ نوبت':'کارکرد و توقف هم‌دوره موجود نیست')}${card('فاصله متوسط توقف (MTBF تقریبی)',val(m.mtbf,' ساعت'),plant==='B1'?'۷ توقف فیلتر؛ نه خرابی مستقل قطعی':'کارکرد متناظر کافی نیست')}${card('MDT',val(m.mdt,' دقیقه'),plant==='B1'?'زمان توقف اعلامی':'میانه دامنه ۱۵۵ تا ۱۸۰ دقیقه؛ ۷ توقف')}${card('MTTR','داده ناکافی','مدت تعمیر فعال با زمان توقف متفاوت است')}${card('OEE','داده ناکافی','سرعت و کیفیت واقعی هم‌دوره لازم است')}</div><p class="muted">${esc(r.inputs?.periodCaveat)} | ${esc(r.inputs?.pmSource)}</p>${full?'<div style="overflow-x:auto"><table><thead><tr><th>شاخص</th><th>فرمول</th><th>وضعیت فعلی</th><th>پذیرش</th><th>هدف</th><th>تحلیل و اقدام</th></tr></thead><tbody>'+r.rows.map(x=>`<tr><td>${esc(x.name)}</td><td style="white-space:pre-line">${esc(x.formula)}</td><td>${esc(x.actual)}</td><td>${esc(x.acceptance)}</td><td>${esc(x.target)}</td><td>${esc(x.analysis)}</td></tr>`).join('')+'</tbody></table></div>':''}</section>`;}
 function electricalHTML(rows){const panels=new Map();for(const r of rows){const key=r.panel_code_as_written||'کد نامشخص';if(!panels.has(key))panels.set(key,[]);panels.get(key).push(r);}return [...panels].map(([panel,entries])=>`<details class="card" style="margin:6px 0"><summary style="cursor:pointer">${esc(panel)} — ${format(entries.length,0)} ردیف مدار</summary>${entries.map(r=>{const correction=r.confirmed_correction||{},shared=r.shared_drive_reference||{};const label=correction.label||r.label_as_written||'—';let note=[];if(correction.material_grade&&num(correction.polyol_percent))note.push('گرید '+correction.material_grade+' — '+format(correction.polyol_percent)+'٪؛ عنوان منبع قدیمی است');if(num(correction.motor_power_kw))note.push('توان تأییدشده موتور: '+format(correction.motor_power_kw)+' kW');if(correction.label)note.push('لیبل صحیح: '+correction.label);if(correction.operational_state==='physical_spare_disconnected')note.push('رزرو فیزیکی؛ فاقد اتصال برق');if(correction.action)note.push(correction.failure+' — '+correction.action+'؛ تاریخ و رنج جدید نامشخص');if(correction.note)note.push(correction.note);if(shared.note)note.push('درایو مشترک '+shared.model+' — '+shared.note);return `<details style="margin:8px 0;padding:5px;border-bottom:1px solid var(--border)"><summary style="cursor:pointer">${esc(correction.name||r.connected_equipment)} · ${esc(label)}</summary>${note.length?'<p><b>اصلاحات تأییدشده:</b> '+esc(note.join(' | '))+'</p>':''}<p class="muted">مرجع: ${esc(r.sheet)}، ردیف ${esc(r.row)} — مقادیر زیر عین فایل تاریخی هستند؛ اصلاحات تأییدشده بالا اولویت دارند.</p><div style="overflow-x:auto"><table><tbody>${(r.fields||[]).map(f=>`<tr><th>${esc(f.heading||f.cell)}</th><td>${esc(f.value)}</td><td>${esc(f.cell)}</td></tr>`).join('')}</tbody></table></div>${r.review_note?'<p class="muted">یادداشت بررسی منبع: '+esc(r.review_note)+'</p>':''}</details>`;}).join('')}</details>`).join('');}
 function structureHTML(r){if(!valid(r,'B3'))throw Error('INVALID_STRUCTURE');return `<section class="card" dir="rtl"><h3>درخت مستند دستگاه تولید اسفنج — B3P1</h3><p>۸ گروه عملکردی؛ ${format(r.groups.reduce((n,g)=>n+g.items.length,0),0)} جزء مستند. این بخش از پرونده احراز هویت‌شده دستگاه دریافت می‌شود. هیچ تجهیز یا شناسه ساختاری جدید ایجاد نشده است؛ فقط B3P2 یک گره بومی موجود است. اجزای مستند هنوز هدف مستقل ثبت دستورکار، قطعه انبار یا کالیبراسیون نیستند.</p><div>${r.groups.map(g=>`<details class="card" style="margin:8px 0"><summary style="cursor:pointer;font-weight:700">${esc(g.name)}${g.existingNode?' — '+esc(g.existingNode.code):''} (${format(g.items.length,0)})</summary><p class="muted">${esc(g.provenance)}</p><table><thead><tr><th>جزء</th><th>بحرانیت</th><th>توضیحات</th></tr></thead><tbody>${g.items.map(x=>`<tr><td>${esc(x.name)}</td><td>${esc(x.criticality||'ثبت نشده')}</td><td>${esc(x.notes||'—')}</td></tr>`).join('')}</tbody></table></details>`).join('')}</div><h3>مدارهای برق و موتورهای متصل</h3><p class="muted">${format(r.electrical.length,0)} ردیف منطبق با شناسه مادر یا زیرسیستم فیلر؛ داده خام منبع از تأیید مدیر فنی جداست. سایر مدارهای مشترک هنوز تطبیق قطعی نشده‌اند.</p>${electricalHTML(r.electrical)}</section>`;}
 // R3.3: single scope from the native factory bar; no synthetic company totals.
 function scopePlants(selection){if(selection===null)return ['B1','B3'];return [1,3].includes(selection)?['B'+selection]:[];}
 // R3.4: shared period summary. Equal managerial declarations are not weighted corporate rates.
 function companySummary(reports){
   const available=scopePlants(null).filter(p=>valid(reports[p],p));
   const values=available.map(p=>metrics(reports[p],p));
   const common=k=>values.length===2&&num(values[0][k])&&values.every(x=>x[k]===values[0][k])?values[0][k]:null;
   return {format:'BFG-PUBLIC-KPI-SNAPSHOT-1',period:'فروردین تا پایان آبان ۱۴۰۵',coverage:available.length,totalFactories:6,pmExecutedCommon:common('pmExecuted'),pmOnTimeCommon:common('pmOnTime'),availability:null,mtbf:null,mttr:null,mdt:null,oee:null};
 }
 function companyHTML(r,login=false){
   const label=login?'خلاصه دوره‌ای مجاز شاخص‌های سازمان':'شاخص‌های مدیریتی کل سازمان';
   const note='پوشش گزارش: '+format(r.coverage,0)+' از '+format(r.totalFactories,0)+' کارخانه؛ شاخص تجمیعی کل مجموعه: داده ناکافی. درصدها میانگین‌گیری نمی‌شوند.';
   const common=(v)=>num(v)?val(v,'٪'):'داده ناکافی';
   const reported=[['اجرای PM اعلامی',common(r.pmExecutedCommon)],['PM به‌موقع برآوردی',common(r.pmOnTimeCommon)]];
   const items=['اجرای PM کل','PM به‌موقع کل','Availability کل','MTBF کل','MTTR کل','MDT کل','OEE کل'].map(k=>[k,'داده ناکافی']);
   if(login){const gauges=[['سلامت سازمان',null],['اجرای PM اعلامی',r.pmExecutedCommon],['PM به‌موقع برآوردی',r.pmOnTimeCommon]];return `<h3 style="font-size:13px;color:#d5b464;margin-top:14px">${esc(label)}</h3><p style="font-size:11px;color:#c1b79c">${esc(r.period)} | گزارش منتشرشده، غیرلحظه‌ای</p><div style="display:flex;gap:12px;flex-wrap:wrap">${gauges.map(([k,v])=>{const valid=num(v)&&v>=0&&v<=100;return `<div style="flex:0 1 152px;text-align:center;padding:8px;border:1px solid #b69a5538;border-radius:12px;background:#d5b46408"><svg viewBox="0 0 160 91" width="100%" role="img" aria-label="${esc(k+' '+common(v))}"><path d="M18 72 A62 62 0 0 1 142 72" fill="none" stroke="#b69a5538" stroke-width="8" stroke-linecap="round"/>${valid?`<path d="M18 72 A62 62 0 0 1 142 72" fill="none" stroke="#d5b464" stroke-width="8" pathLength="100" stroke-dasharray="${v} 100"/>`:''}<text x="80" y="58" text-anchor="middle" fill="#e5cd99" font-size="21" font-weight="bold">${esc(valid?common(v):'—')}</text></svg><span style="font-size:11px;color:#e5cd99">${esc(k)}</span>${valid?'':'<small style="display:block;color:#c1b79c;font-size:10px">داده ناکافی</small>'}</div>`;}).join('')}</div><p style="font-size:11px;color:#c1b79c;margin-top:8px">${esc(note)}</p>`;}
   return `<h3>${esc(label)} — شاخص محاسباتی</h3><p class="muted">${esc(note)}</p><div class="grid g4" style="gap:10px">${items.map(([k,v])=>card(k,v,'صورت و مخرج معتبر کل سازمان در دسترس نیست')).join('')}</div><h4>گزارش مدیریتی اعلامی مستقل — ${esc(r.period)}</h4><div class="grid g4" style="gap:10px">${reported.map(([k,v])=>card(k,v,'مقدار مشترک گزارش‌های موجود؛ نه نرخ تجمیعی')).join('')}${card('پوشش گزارش',format(r.coverage,0)+' از '+format(r.totalFactories,0),'کارخانه')}</div>`;
 }
 function scopeHTML(selection,reports,full){
   const label=selection===null?'همه کارخانه‌ها':('بسپار '+format(selection,0));
   const available=scopePlants(selection).filter(p=>valid(reports[p],p));
   const heading=`<h3>شاخص‌های نت و پایش — ${esc(label)}</h3><p class="muted">فروردین تا پایان آبان ۱۴۰۵ | گزارش تاریخی، مستقل از رخدادهای زنده سامانه</p>`;
   if(selection!==null&&!scopePlants(selection).length)return heading+'<p>برای این کارخانه گزارش دوره‌ای تأییدشده بارگذاری نشده است؛ داده ناکافی.</p>';
   let html=selection===null?companyHTML(companySummary(reports)):heading;
   if(selection===null){
     html+=`<p><b>پوشش گزارش: ${format(available.length,0)} از ۶ کارخانه</b> — شاخص تجمیعی کل مجموعه: داده ناکافی. برای محاسبه تجمیعی، صورت و مخرج معتبر و هم‌دوره هر کارخانه لازم است؛ درصدها میانگین‌گیری نمی‌شوند.</p>`;
     if(full)html+='<div class="grid g2">'+[1,2,3,4,5,6].map(n=>{const p='B'+n,r=reports[p];return `<div class="card"><h3>بسپار ${format(n,0)}</h3>${valid(r,p)?'<p>اجرای کل PM: '+val(metrics(r,p).pmExecuted,'٪')+' (اعلامی) | به‌موقع: '+val(metrics(r,p).pmOnTime,'٪')+' (برآوردی)</p>':'<p>'+([1,3].includes(n)?'گزارش دریافت نشد یا معتبر نیست':'گزارش دوره‌ای بارگذاری نشده')+'</p>'}<button type="button" class="btn btn-ghost" data-r33-factory="${n}">مشاهده داشبورد کارخانه</button></div>`;}).join('')+'</div>';
   }
   if(selection===null&&!full)return html+'<p class="muted">جزئیات هر کارخانه را با نوار بالایی یا مرکز شاخص‌ها مشاهده کنید.</p>';
   for(const p of scopePlants(selection)){
     const r=reports[p];
     if(!valid(r,p)){html+=`<p>${esc(config[p].scope)}: گزارش مجاز دریافت نشد؛ عددی جایگزین نمی‌شود.</p>`;continue;}
     html+=reportHTML(r,p,full);
     const m=metrics(r,p);
     html+=`<div class="card"><h3>پایش و تحلیل شواهد — ${esc(r.scope)}</h3><p class="muted">تحلیل قاعده‌محور برای بررسی سلن؛ پاسخ مدل مولد نیست.</p><p>${num(m.pmOnTime)?'تحقق به‌موقع PM: '+val(m.pmOnTime,'٪')+'؛ '+(m.pmOnTime<90?'کمتر از حد پذیرش ۹۰٪؛ بررسی برنامه‌ریزی و تأمین قطعات.':'مطابق حد پذیرش ثبت‌شده.'):'داده کافی برای تحلیل زمان‌بندی PM موجود نیست.'}</p>${full?'<ul>'+r.rows.filter(x=>x.analysis).map(x=>'<li><b>'+esc(x.name)+':</b> '+esc(x.analysis)+'</li>').join('')+'</ul>':''}<button type="button" class="btn btn-ghost" data-r33-page="pm" data-r33-scope="${p.slice(1)}">برنامه‌های PM</button> <button type="button" class="btn btn-ghost" data-r33-page="plan" data-r33-scope="${p.slice(1)}">برنامه‌ریزی</button> <button type="button" class="btn btn-ghost" data-r33-page="selene" data-r33-scope="${p.slice(1)}">باز کردن سلن</button></div>`;
   }
   return html;
 }
 // R4.3: authenticated historical operational evidence, independent of fixed audit report.
 const digits=s=>String(s??'').replace(/[۰-۹٠-٩]/g,c=>String('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩'.indexOf(c)%10));
 function persianYear(value){
   if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T/.test(value))return null;
   const date=new Date(value);if(!Number.isNaN(date.valueOf()))try{const y=new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',timeZone:'Asia/Tehran'}).formatToParts(date).find(p=>p.type==='year');if(y&&/^1[34]\d{2}$/.test(y.value))return +y.value;}catch(_){}return null;
 }
 function yearOf(w){
   const t=w.times||{}, labels=[w.originalJalaliDate,w.periodLabel,t.periodLabel,w.monthLabel];
   if(Number.isInteger(w.originalYear)&&w.originalYear>=1300&&w.originalYear<=1499)labels.push(String(w.originalYear));
   const years=new Set(labels.flatMap(v=>[...digits(v).matchAll(/(?:^|[^0-9])(1[34]\d{2})(?=$|[^0-9])/g)].map(m=>+m[1])));
   if(years.size===1)return [...years][0];if(years.size>1)return null;
   return persianYear(t.end||w.occurredAt||w.dueAt);
 }
 const scopeOf=(w,assetMap)=>w.scope||assetMap.get(w.assetId??w.asset_id)||'UNMAPPED';
 const closed=w=>['closed','done','completed'].includes(w.status);
 const type=w=>String(w.type||'').toUpperCase();
 const duration=w=>{
   const a=w.times?.durationHours,b=w.recordedDurationMinutes;
   const validA=num(a)&&a>0,validB=num(b)&&b>0;
   // Historical source time is a descriptive observation, not verified net repair time.
   if(w.times?.requiresConfirmation||w.confirmationStatus==='pending-confirmation'){
     return validB&&w.releaseSource==='BFG-R4.2'&&/^ACCESS-REVIEW-\d+$/.test(w.sourceRef||'')?{hours:b/60,source:'historical'}:null;
   }
   if(validA&&validB&&Math.abs(a-b/60)>1e-6)return null;
   if(validA)return {hours:a,source:'native'};
   if(validB)return {hours:b/60,source:'historical'};
   return null;
 };
 function summarizeHistory(rows,assetMap,selection,year='all',extra={}){
   const within=w=>selection===null||scopeOf(w,assetMap)==='B'+selection;
   const inYear=w=>year==='all'||yearOf(w)===Number(year);
   const scoped=rows.filter(within),selected=scoped.filter(inYear),completed=selected.filter(closed);
   const repairs=completed.filter(w=>['BD','CM','EM'].includes(type(w)));
   const bd=repairs.filter(w=>type(w)==='BD'),pm=completed.filter(w=>type(w)==='PM');
   const d=repairs.map(duration).filter(Boolean),pd=pm.map(duration).filter(Boolean);
   const sum=d.reduce((s,v)=>s+v.hours,0),ps=pd.reduce((s,v)=>s+v.hours,0);
   const pending=selected.filter(w=>(w.times?.requiresConfirmation||w.confirmationStatus==='pending-confirmation')&&num(w.times?.durationHours)&&w.times.durationHours>0);
   const pendingSum=pending.reduce((s,w)=>s+w.times.durationHours,0);
   const dt=repairs.filter(w=>num(w.times?.lineDowntimeMinutes)&&w.times.lineDowntimeMinutes>=0&&!w.times.requiresConfirmation&&w.confirmationStatus!=='pending-confirmation');
   const access=(extra.access||[]).filter(within).filter(inYear),fail=(extra.failures||[]).filter(within).filter(inYear),occ=(extra.occurrences||[]).filter(within).filter(inYear);
   const sourceLinked=access.filter(w=>w.linkedCount===1).length;
   const failureDurations=fail.filter(w=>w.provenanceStatus==='verified'&&num(w.downtimeMinutes)&&w.downtimeMinutes>=0);
   return {scopeCounts:Object.fromEntries(['B1','B2','B3','B4','B5','B6','BT','UNMAPPED'].map(k=>[k,selected.filter(w=>scopeOf(w,assetMap)===k).length])),total:selected.length,closed:completed.length,notClosed:selected.filter(w=>!closed(w)&&!['cancel','cancelled','canceled','archived','draft'].includes(w.status)).length,drafts:selected.filter(w=>w.status==='draft').length,bd:bd.length,cm:repairs.filter(w=>type(w)==='CM').length,em:repairs.filter(w=>type(w)==='EM').length,pm:pm.length,repairs:repairs.length,durationCount:d.length,durationHours:d.length?sum:null,durationMean:d.length?sum/d.length:null,pendingCount:pending.length,pendingHours:pending.length?pendingSum:null,historicalCount:d.filter(v=>v.source==='historical').length,pmDurationCount:pd.length,pmDurationHours:pd.length?ps:null,downtimeCount:dt.length,downtimeMinutes:dt.length?dt.reduce((s,w)=>s+w.times.lineDowntimeMinutes,0):null,unknownYear:scoped.filter(w=>yearOf(w)===null).length,unmapped:selected.filter(w=>scopeOf(w,assetMap)==='UNMAPPED').length,transport:selected.filter(w=>scopeOf(w,assetMap)==='BT').length,access:access.length,sourceLinked,sourceUnlinked:access.filter(w=>w.linkedCount===0).length,sourceDuplicate:access.filter(w=>w.linkedCount>1).length,failures:fail.length,failureDurationCount:failureDurations.length,failureDowntime:failureDurations.length?failureDurations.reduce((s,w)=>s+w.downtimeMinutes,0):null,occurrences:occ.length,completedOccurrences:occ.filter(w=>w.status==='completed').length};
 }
 async function fetchHistory(win){
   const req=await win.bfgApi('/api/work-orders?kpiEvidence=true'),d=req?.data;
   if(d?.format!=='BFG-HISTORY-EVIDENCE-44'||!['rows','access','failures','occurrences'].every(k=>Array.isArray(d[k])))throw Error('EVIDENCE_UNAVAILABLE');
   for(const [k,id] of [['rows','id'],['access','sourceId'],['failures','id'],['occurrences','id']])if(d[k].some(w=>w[id]==null)||new Set(d[k].map(w=>w[id])).size!==d[k].length)throw Error('DUPLICATE_EVIDENCE');
   return {...d,assetMap:new Map()};
 }
 function historyHTML(s,selection){
   const scope=selection===null?'کل سازمان — شامل ترابری و موارد فاقد انتساب':'بسپار '+format(selection,0);
   const items=[['کل دستورکارها',format(s.total,0),'شامل پیش‌نویس؛ نه تعداد خرابی'],['بسته‌شده',format(s.closed,0),'همه انواع'],['باز / در جریان',format(s.notClosed,0),'به‌جز پیش‌نویس و لغوشده'],['پیش‌نویس',format(s.drafts,0),'در شمار اجرا نیست'],['BD بسته‌شده',format(s.bd,0),'دستورکار خرابی؛ نه رخداد یکتا'],['CM بسته‌شده',format(s.cm,0),'دستورکار اصلاحی'],['EM بسته‌شده',format(s.em,0),'دستورکار اضطراری'],['PM بسته‌شده',format(s.pm,0),'تعداد دستورکار؛ نه درصد انطباق'],['میانگین مدت ثبت‌شده تعمیرات',val(s.durationMean,' ساعت'),'پوشش '+format(s.durationCount,0)+' از '+format(s.repairs,0)+'؛ MTTR خالص نیست'],['مجموع مدت ثبت‌شده تعمیرات',val(s.durationHours,' ساعت'),'شامل '+format(s.historicalCount,0)+' مدت از منشأ تاریخی؛ بدون دوباره‌شماری'],['مدت پیشنهادی/نیازمند تأیید نرم‌افزاری',val(s.pendingHours,' ساعت'),'پوشش '+format(s.pendingCount,0)+'؛ جدا از مدت ثبت‌شده'],['مدت ثبت‌شده PM',val(s.pmDurationHours,' ساعت'),'پوشش '+format(s.pmDurationCount,0)+' از '+format(s.pm,0)+' دستورکار بسته'],['توقف تولید ثبت‌شده در دستورکار',val(s.downtimeMinutes,' دقیقه'),'پوشش '+format(s.downtimeCount,0)+' دستورکار؛ جمع توقف یکتای خط نیست'],['رخداد خرابی بومی',format(s.failures,0),'مدت معتبر: '+format(s.failureDurationCount,0)+' رخداد؛ مجموع '+val(s.failureDowntime,' دقیقه')],['نوبت‌های PM ثبت‌شده',format(s.occurrences,0),'تکمیل‌شده: '+format(s.completedOccurrences,0)+'؛ نه درصد انطباق']];
   return `<p class="muted">${esc(scope)} | منبع: داده زنده سرور، همه سال‌ها. ${format(s.unknownYear,0)} دستورکار فاقد سال قطعی؛ فقط در همه سوابق.</p><div class="grid g4" style="gap:10px">${items.map(([t,v,n])=>card(t,v,n)).join('')}</div>${selection===null?`<h4>تطبیق تعداد دستورکارها بر اساس محدوده</h4><table class="tbl"><thead><tr><th>محدوده</th><th>تعداد</th></tr></thead><tbody>${Object.entries(s.scopeCounts||{}).map(([k,v])=>`<tr><td>${esc(k==='BT'?'ترابری':k==='UNMAPPED'?'فاقد انتساب':k)}</td><td>${format(v,0)}</td></tr>`).join('')}<tr><th>جمع</th><th>${format(s.total,0)}</th></tr></tbody></table>`:''}<h4>پوشش سوابق Access</h4><p>کل منبع: ${format(s.access,0)} | دارای پیوند یکتا به دستورکار: ${format(s.sourceLinked,0)} | بدون پیوند مستقیم: ${format(s.sourceUnlinked,0)} | پیوند چندگانه نیازمند بررسی: ${format(s.sourceDuplicate,0)}. ردیف‌های منبع دوباره به تعداد و مدت دستورکار اضافه نمی‌شوند؛ بدون پیوند ممکن است قبلاً در سوابق دیگری موجود باشند.</p>${selection===null?`<p class="muted">ترابری مشترک: ${format(s.transport,0)} | فاقد انتساب: ${format(s.unmapped,0)}؛ در شاخص کارخانه‌ای به هیچ کارخانه‌ای نسبت داده نمی‌شوند.</p>`:''}<p class="muted">زمان ثبت‌شده دستورکار معادل زمان خالص تعمیر نیست. MTBF، Availability و OEE نیازمند کارکرد و رخداد هم‌دوره‌اند. گزارش رسمی ۸ ماهه زیر مستقل است.</p>`;
 }
 // R4.5: cumulative evidence. Never sum counter snapshots or mix gross and net operating hours.
 function summarizeUsage(records,plans,selection,year='all'){
   if(!Array.isArray(records)||!Array.isArray(plans))throw Error('USAGE_UNAVAILABLE');
   if(new Set(records.map(r=>r.sourceKey)).size!==records.length||records.some(r=>!r.sourceKey||!num(r.value)||r.value<0))throw Error('USAGE_INVALID');
   const within=r=>selection===null||r.scope==='B'+selection;
   const scoped=records.filter(within),filtered=scoped.filter(r=>year==='all'||r.year===Number(year));
   const samples=scoped.filter(r=>r.groupKey==='B3-rate-sample'&&r.kind==='observation');
   const one=(rs,m)=>{const a=rs.filter(r=>r.metric===m);return a.length===1?a[0].value:null;};
   const sl=one(samples,'sample_length'),sh=one(samples,'gross_duration'),rate=num(sl)&&num(sh)&&sh>0?sl/sh:null;
   const metres=filtered.filter(r=>r.kind==='period_delta'&&r.metric==='production_length'&&r.unit==='m');
   // This release has only B3P1 production deltas. Do not mix future different equipment into its forecast.
   const b3=metres.filter(r=>r.assetCode==='B3P1');const length=b3.length?b3.reduce((s,r)=>s+r.value,0):null;
   const foam=filtered.filter(r=>r.groupKey==='B1-foam-filter-cohort'&&r.kind==='group_total');
   const fh=one(foam,'net_runtime'),fd=one(foam,'downtime'),fc=one(foam,'stop_count');
   const spongeStops=filtered.filter(r=>r.groupKey==='B3-stops-cohort'&&r.kind==='group_total');
   const min=one(spongeStops,'downtime_min'),max=one(spongeStops,'downtime_max'),cnt=one(spongeStops,'stop_count');
   const counters=filtered.filter(r=>r.kind==='counter_reading');
   const byAsset=new Map();for(const r of counters){const a=byAsset.get(r.assetId)||[];a.push(r);byAsset.set(r.assetId,a);}
   return {records:filtered,length,lengthCount:b3.length,rate,grossEstimate:num(length)&&num(rate)&&rate>0?length/rate:null,sampleHours:filtered.some(r=>r.groupKey==='B3-rate-sample')?sh:null,foamHours:fh,foamCount:fc,foamDowntime:fd,foamGap:num(fh)&&num(fc)&&fc>0?fh/fc:null,foamAvailability:num(fh)&&fh>0&&num(fd)?100*fh/(fh+fd/60):null,foamMDT:num(fd)&&num(fc)&&fc>0?fd/fc:null,spongeMDT:num(min)&&num(max)&&max>=min&&num(cnt)&&cnt>0?[(min/cnt),(max/cnt)]:null,counters:[...byAsset.values()],plans:plans.filter(within)};
 }
 // R4.6: calculate matching production-run cohorts, never combine historical unmatched denominators.
 function runMetrics(records,selection,year='all'){
   const groups=new Map();for(const r of records){if(r.assetCode!=='B3P1'||r.scope!=='B3'||r.kind!=='period_delta'||!/^B3-run-\d{4}-\d{2}-\d{2}$/.test(r.groupKey||'')||(selection!==null&&selection!==3)||(year!=='all'&&r.year!==Number(year)))continue;const g=groups.get(r.groupKey)||[];g.push(r);groups.set(r.groupKey,g);}
   let count=0,length=0,net=0,dt=0,stops=0,failures=0;const accepted=[];
   for(const [key,rs] of groups){const one=(m,u)=>{const x=rs.filter(r=>r.metric===m&&r.unit===u);return x.length===1&&num(x[0].value)&&x[0].value>=0?x[0].value:null;};const l=one('production_length','m'),h=one('net_runtime','h'),d=one('downtime','min'),c=one('stop_count','event'),f=one('failure_stop_count','event');if([l,h,d,c,f].some(x=>x===null)||l<=0||h<=0||h+d/60>24.000001||!Number.isInteger(c)||!Number.isInteger(f)||f>c||(c===0)!==(d===0))continue;count++;length+=l;net+=h;dt+=d;stops+=c;failures+=f;accepted.push({key,length:l});}
   return {count,rejected:groups.size-count,length,net,dt,stops,failures,accepted,availability:count?100*net/(net+dt/60):null,meanFailureStopGap:failures?net/failures:null,mdt:stops?dt/stops:null,rate:count?length/net:null};
 }
 function liveMeterStatus(records,plan){const b=plan.serviceBaseline;if(!b||b.source!=='manager-confirmed'||b.reportDate!=='2026-12-11'||b.metersSinceServiceAtConfirmation!==0||!num(plan.intervalMeters)||plan.intervalMeters<=0)return null;const runs=runMetrics(records,3);if(runs.rejected)return null;const used=runs.accepted.filter(r=>r.key.slice(7)>=b.reportDate).reduce((sum,r)=>sum+r.length,0);return {used,remaining:Math.max(0,plan.intervalMeters-used),overdue:Math.max(0,used-plan.intervalMeters),status:used>=plan.intervalMeters?'سررسید رسیده':used>=0.8*plan.intervalMeters?'نزدیک سررسید':'در محدوده ثبت‌شده',runs:runs.count};}
 function liveUsageHTML(records,plans,selection,year){if(selection!==null&&selection!==3)return '';const m=runMetrics(records,selection,year);const p=plans.filter(x=>x.scope==='B3').map(x=>[x,liveMeterStatus(records,x)]);return `<section dir="rtl"><h3>کارکرد ثبت‌شده بعد از مبنای سرویس — اسفنج</h3><p class="muted">فقط نوبت‌های ثبت‌شده جدید؛ نه MTBF کل کارخانه یا سازمان. نبود ثبت به معنی نبود تولید نیست.</p><div class="grid g4" style="gap:10px">${card('نوبت‌های هم‌دوره',format(m.count,0),'ناقص: '+format(m.rejected,0))}${card('کارکرد خالص',m.count?val(m.net,' ساعت'):'داده ناکافی','نوبت‌های ثبت‌شده')}${card('دسترس‌پذیری نمونه',val(m.availability,'٪'),'کارکرد ÷ (کارکرد + توقف ثبت‌شده)')}${card('فاصله متوسط توقف خرابی',val(m.meanFailureStopGap,' ساعت'),'فقط خرابی منجر به توقف؛ نه MTBF جامع')}${card('MDT',val(m.mdt,' دقیقه'),'توقف‌های همان نوبت‌ها')}${card('ظرفیت خالص مشاهده‌شده',val(m.rate,' متر/ساعت'),'متراژ ÷ ساعات خالص')}</div><h4>پایش PM متری — مستقل از فیلتر سال</h4><table><thead><tr><th>فعالیت</th><th>کارکرد پس از سرویس (متر)</th><th>باقی‌مانده (متر)</th><th>وضعیت</th></tr></thead><tbody>${p.map(([x,v])=>`<tr><td>${esc(x.code)} — ${esc(x.title)}</td><td>${v?format(v.used):'نامعلوم'}</td><td>${v?format(v.remaining):'نامعلوم'}</td><td>${v?esc(v.status)+(v.overdue?'؛ اضافه کارکرد '+format(v.overdue):''):'نیازمند مبنا'}</td></tr>`).join('')}</tbody></table><p class="muted">مبنا: تأیید ۲۵ آبان؛ فقط تولیدهای بعد از زمان اعلام. سررسید پیشنهادی است و هنوز دستورکار خودکار یا بازنشانی سرویس بعدی فعال نیست.</p></section>`;}
 function mountRunForm(section,win,load,isCurrent){const d=win.document,form=d.createElement('form');form.dir='rtl';form.className='card';form.innerHTML='<h4>ثبت نوبت جدید تولید اسفنج (B3P1)</h4><p>تاریخ میلادی، یک نوبت در هر روز، پس از اعلام مبنا در ۱۱ دسامبر ۲۰۲۶. ساعات خالص و توقف باید مربوط به همین نوبت باشند. مقادیر صفر را صریح وارد کنید.</p><label>تاریخ <input type="date" name="date" required min="2026-12-11"></label> <label>متراژ <input name="length" type="number" min="0.01" step="0.01" required></label> <label>ساعت خالص <input name="netHours" type="number" min="0.001" max="24" step="0.001" required></label> <label>توقف (دقیقه) <input name="downtimeMinutes" type="number" min="0" step="0.01" required></label> <label>تعداد توقف <input name="stopCount" type="number" min="0" step="1" required></label> <label>توقف ناشی از خرابی <input name="failureStops" type="number" min="0" step="1" required></label><p><label><input name="confirmed" type="checkbox" required> این نوبت واقعی است، بعد از مبنا رخ داده و قبلاً ثبت نشده است.</label></p><button type="submit" class="btn">ثبت نوبت</button><p aria-live="polite"></p>';const msg=form.lastElementChild,btn=form.querySelector('button');form.onsubmit=async e=>{e.preventDefault();if(!isCurrent()||!form.reportValidity())return;const f=form.elements,body={date:f.date.value,confirmed:f.confirmed.checked};for(const k of ['length','netHours','downtimeMinutes','stopCount','failureStops'])body[k]=Number(f[k].value);btn.disabled=true;try{const res=await win.bfgApi('/api/usage-runs',{method:'POST',body:JSON.stringify(body)});if(!isCurrent())return;msg.textContent=res.data?.duplicate?'این نوبت قبلاً ثبت شده است.':'نوبت ثبت شد.';form.reset();load();}catch(e){msg.textContent='ثبت انجام نشد: '+String(e.message||'خطا');}finally{btn.disabled=false;}};section.append(form);}
 function usageHTML(s){
   const items=[];if(s.length!==null){items.push(['تولید ثبت‌شده اسفنج',val(s.length,' متر'),format(s.lengthCount,0)+' نوبت/ماه دارای داده؛ نه کارکرد تمام عمر'],['کارکرد ناخالص معادل اسفنج',val(s.grossEstimate,' ساعت'),'برآورد از نرخ نمونه '+val(s.rate,' متر/ساعت')+'؛ ساعت واقعی یا خالص نیست']);}
   if(s.foamHours!==null)items.push(['کارکرد برآوردی خط فوم',val(s.foamHours,' ساعت'),'گروه ۶۴ نوبت؛ دوره دقیق احراز نشده'],['فاصله متوسط توقف فیلتر',val(s.foamGap,' ساعت'),'MTBF کل نیست'],['دسترس‌پذیری مشروط خط فوم',val(s.foamAvailability,'٪'),'فقط توقفات فیلتر گزارش‌شده'],['MDT فیلتر فوم',val(s.foamMDT,' دقیقه'),'مبنای گروه اعلامی']);
   if(s.spongeMDT)items.push(['MDT اسفنج (دامنه)',s.spongeMDT.map(x=>format(x)).join(' تا ')+' دقیقه','شامل پارگی کاغذ؛ کارکرد متناظر کامل نیست']);
   const counters=s.counters.map(rs=>`<tr><td>${esc(rs[0].assetCode)} — ${esc(rs[0].assetName)}</td><td>${rs.map(r=>`${esc(r.periodLabel)}: ${format(r.value)} ${esc(r.unit)}`).join(' | ')}</td></tr>`).join('');
   const plans=s.plans.map(r=>`<tr><td>${esc(r.code)}</td><td>${esc(r.title)}</td><td>${val(r.intervalMeters,' متر')}</td><td>${num(s.rate)&&s.rate>0&&num(r.intervalMeters)?val(r.intervalMeters/s.rate,' ساعت'):'نامعلوم'}</td><td>${r.serviceBaseline?.source==='manager-confirmed'&&r.serviceBaseline?.datePrecision==='day'?`انجام تأییدشده: ${esc(r.serviceBaseline.completionJalali)} | آخرین تولید: ${esc(r.serviceBaseline.lastProductionJalali)} | کارکرد از سرویس در زمان اعلام: ${val(r.serviceBaseline.metersSinceServiceAtConfirmation,' متر')} | باقی‌مانده در زمان اعلام: ${num(r.intervalMeters)&&num(r.serviceBaseline.metersSinceServiceAtConfirmation)?val(Math.max(0,r.intervalMeters-r.serviceBaseline.metersSinceServiceAtConfirmation),' متر'):'نامعلوم'}`:'مبنای آخرین سرویس ثبت نشده'}</td></tr>`).join('');
   return `<section dir="rtl"><h3>دفتر کارکرد تجمیعی و مبنای نگهداری</h3><p class="muted">داده ثبت‌شده در سرور؛ واحدها، دوره‌ها و ماهیت قرائت حفظ شده‌اند. شاخص تجمیعی کل سازمان فقط با ساعت خالص و خرابی هم‌دوره قابل محاسبه است؛ قرائت‌های کیلومتر و ساعت‌شمار به کارکرد تولید اضافه نمی‌شوند.</p>${items.length?`<div class="grid g4" style="gap:10px">${items.map(([a,b,c])=>card(a,b,c)).join('')}</div>`:'<p>کارکرد تولید برای محدوده/دوره انتخابی موجود نیست.</p>'}${counters?`<h4>قرائت تاریخی ترابری (نه کارکرد جاری)</h4><table><thead><tr><th>تجهیز</th><th>قرائت‌های منبع</th></tr></thead><tbody>${counters}</tbody></table>`:''}${plans?`<h4>برنامه‌های PM متری ثبت‌شده</h4><table><thead><tr><th>کد</th><th>فعالیت</th><th>حد متراژ</th><th>ساعت معادل برآوردی</th><th>وضعیت سررسید</th></tr></thead><tbody>${plans}</tbody></table><p>مقادیر باقی‌مانده مربوط به زمان تأیید مدیر هستند، نه قرائت زنده. برای محاسبه سررسید جاری، تولیدهای بعد از سرویس باید ثبت شوند؛ دستورکار خودکار هنوز فعال نیست.</p>`:''}<details><summary>جزئیات منشأ ${format(s.records.length,0)} رکورد کارکرد</summary><table><thead><tr><th>کد تجهیز</th><th>دوره</th><th>نوع</th><th>مقدار</th><th>منشأ / کیفیت</th></tr></thead><tbody>${s.records.map(r=>`<tr><td>${esc(r.assetCode)}</td><td>${esc(r.periodLabel)}</td><td>${esc(r.metric)}</td><td>${format(r.value)} ${esc(r.unit)}</td><td>${esc(r.sourceRef)} | ${esc(r.quality)} | ${esc(r.notes)}</td></tr>`).join('')}</tbody></table></details></section>`;
 }
 function mountHistory(host,win,selection,isCurrent){
   const d=win.document,section=d.createElement('section');section.className='card';section.dir='rtl';
   const h=d.createElement('h3');h.textContent='تحلیل زنده سوابق نگهداری — همه سال‌ها';section.append(h);
   const label=d.createElement('label');label.textContent='دوره سوابق: ';const select=d.createElement('select');select.disabled=true;label.append(select);section.append(label);
   const out=d.createElement('div');out.textContent='در حال دریافت سوابق از سرور…';section.append(out);host.prepend(section);
   const refresh=d.createElement('button');refresh.type='button';refresh.className='btn btn-ghost';refresh.textContent='تازه‌سازی سوابق';label.after(refresh);
   let seq=0,chosen='all';
   async function load(){const request=++seq;select.disabled=true;refresh.disabled=true;out.textContent='در حال دریافت سوابق از سرور…';try{const evidence=await fetchHistory(win);const {rows,assetMap}=evidence;if(!isCurrent()||request!==seq||!section.isConnected)return;
     const years=[...new Set([...Array.from({length:6},(_,i)=>1400+i),...[...rows,...evidence.access,...evidence.failures,...evidence.occurrences].map(yearOf).filter(x=>x!==null),...(evidence.usage||[]).map(r=>r.year).filter(Number.isInteger)])].sort((a,b)=>a-b);
     select.replaceChildren();for(const [v,t] of [['all','همه سوابق ثبت‌شده'],...years.map(y=>[String(y),format(y,0)])]){const opt=d.createElement('option');opt.value=v;opt.textContent=t;select.append(opt);}select.value=chosen;select.disabled=false;
     function render(){if(!isCurrent())return;chosen=select.value;out.innerHTML=historyHTML(summarizeHistory(rows,assetMap,selection,chosen,evidence),selection)+usageHTML(summarizeUsage(evidence.usage,evidence.meterPlans,selection,chosen))+liveUsageHTML(evidence.usage,evidence.meterPlans,selection,chosen);}select.onchange=render;render();
   }catch(e){if(isCurrent()&&request===seq&&section.isConnected)out.textContent='دریافت کامل شواهد تاریخی امکان‌پذیر نبود؛ محاسبه انجام نشد. دسترسی مدیر و نصب فایل سمت سرور را بررسی کنید.';}finally{if(isCurrent()&&request===seq&&section.isConnected)refresh.disabled=false;}}
   refresh.onclick=load;if(selection===3)mountRunForm(section,win,load,isCurrent);load();
 }

 function install(win){
   const doc=win.document;
   const published=doc.getElementById('bfgR34PublicKpi');const data=doc.getElementById('bfgR34PublicData');
   if(published&&data){try{const summary=JSON.parse(data.textContent);if(summary.format!=='BFG-PUBLIC-KPI-SNAPSHOT-1'||summary.totalFactories!==6||!Number.isInteger(summary.coverage)||summary.coverage<0||summary.coverage>6)throw Error('PUBLIC_SNAPSHOT_INVALID');published.innerHTML=companyHTML(summary,true);}catch(_){published.textContent='خلاصه شاخص‌های دوره‌ای در دسترس نیست.';}}
   const selection=()=>win.BFGFactoryExplorer?.selection?.()??null;
   const eligible=()=>win.BFGBackend?.user?.role==='admin'&&win.BFGRuntime?.isServerOnly?.()===true;
   const sessionKey=()=>eligible()?String(win.BFGBackend.user.id)+':'+String(selection()):'denied';
   const states=new WeakMap();
   function scan(){
     for(const id of ['bfgR31Dashboard','bfgR31Kpi']){
       const host=doc.getElementById(id);if(!host)continue;
       const key=sessionKey(),prior=states.get(host);if(prior?.key===key)continue;
       const state={key};states.set(host,state);
       if(!eligible()){host.textContent='گزارش دوره‌ای در این انتشار فقط با حساب مدیر سامانه و اتصال سرور قابل مشاهده است.';continue;}
       const selected=selection(),full=id==='bfgR31Kpi';
       host.textContent='در حال دریافت گزارش دوره‌ای مجاز…';
       Promise.allSettled(scopePlants(selected).map(p=>fetchReport(p,win))).then(results=>{
         if(!host.isConnected||states.get(host)!==state||sessionKey()!==key)return;
         const reports={};scopePlants(selected).forEach((p,i)=>{if(results[i].status==='fulfilled')reports[p]=results[i].value;});
         host.innerHTML=scopeHTML(selected,reports,full);
         mountHistory(host,win,selected,()=>host.isConnected&&states.get(host)===state&&sessionKey()===key);
         for(const b of host.querySelectorAll('[data-r33-factory]'))b.addEventListener('click',()=>{win.BFGFactoryExplorer.select(Number(b.dataset.r33Factory),false);win.go('dash');});
         for(const b of host.querySelectorAll('[data-r33-page]'))b.addEventListener('click',()=>{win.BFGFactoryExplorer.select(Number(b.dataset.r33Scope),false);win.go(b.dataset.r33Page);});
       });
     }
   }
   new win.MutationObserver(scan).observe(doc.body,{childList:true,subtree:true});scan();
 }

 return {valid,metrics,fetchReport,reportHTML,structureHTML,scopePlants,scopeHTML,companySummary,companyHTML,yearOf,summarizeHistory,fetchHistory,historyHTML,summarizeUsage,usageHTML,runMetrics,liveMeterStatus,install};
});
