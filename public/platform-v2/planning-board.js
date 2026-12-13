'use strict';

(function(root){
  const dayMs=86400000;
  const views={day:'روزانه',week:'هفتگی',month:'ماهانه'};
  const kinds={pm_plan:'موعد PM',pm_occurrence:'نوبت PM',work_order:'دستورکار',manual:'برنامهٔ ثبت‌شده'};
  const statuses={scheduled:'برنامه‌ریزی‌شده',due:'سررسیدشده',overdue:'عقب‌افتاده',work_order_generated:'دستورکار صادر شده',
    in_progress:'در حال اجرا',completed:'تکمیل‌شده',cancelled:'لغوشده',skipped:'ردشده',planned:'برنامه‌ریزی‌شده',
    active:'فعال',draft:'پیش‌نویس',open:'باز',assigned:'تخصیص‌یافته',seen:'مشاهده‌شده',doing:'در حال اجرا',hold:'متوقف',
    done:'انجام‌شده',closed:'بسته‌شده',cancel:'لغوشده'};
  const faDate=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{timeZone:'UTC',weekday:'long',year:'numeric',month:'long',day:'numeric'});
  const numericDate=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{timeZone:'UTC',year:'numeric',month:'2-digit',day:'2-digit'});
  const monthDate=new Intl.DateTimeFormat('en-u-ca-persian-nu-latn',{timeZone:'UTC',year:'numeric',month:'numeric'});
  const todayDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'});
  const state={view:'day',date:todayDate.format(new Date()),kind:'',owner:'',items:[],capabilities:{},sequence:0};
  const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const utc=value=>new Date(value+'T00:00:00Z');
  const dateKey=value=>new Date(value).toISOString().slice(0,10);
  const addDays=(value,days)=>dateKey(utc(value).getTime()+days*dayMs);
  const parseLocal=value=>root.BFGMaintenance?.pmUi?.parseJalali(value);
  const active=()=>document.querySelector('#bfgPlanningBoard');
  const endpoint=path=>String(root.BFGRuntime?.state?.config?.apiBasePath||root.BFGBackend?.config?.apiBasePath||'/api').replace(/\/$/,'')+path;
  const call=(path,options)=>root.bfgApi(endpoint(path),options);
  const message=error=>{
    const code=error.payload?.error||error.message;
    const messages={PLANNING_RANGE_INVALID:'بازهٔ تقویم معتبر نیست.',PLANNING_DATE_INVALID:'تاریخ شمسی را بررسی کنید.',
      PLANNING_REASON_REQUIRED:'دلیل زمان‌بندی را وارد کنید.',PLANNING_WORK_ORDER_LOCKED:'این دستورکار شروع شده یا وضعیت آن تغییر کرده است.',
      VERSION_CONFLICT:'دستورکار هم‌زمان تغییر کرده است. اطلاعات را دوباره دریافت کنید.',
      PLANNING_CAPACITY_INVALID:'ظرفیت روزانه را به دقیقه وارد کنید.',
      PLANNING_PROPOSAL_CHANGED:'برنامه تغییر کرده است. دوباره تداخل‌ها را بررسی کنید.',
      PLANNING_TOO_MANY_ROWS:'تعداد رکورد زیاد است. نمای روزانه یا هفتگی را انتخاب کنید.',
      PERMISSION_DENIED:'مجوز مشاهده یا ویرایش این مورد را ندارید.'};
    return messages[code]||'عملیات برنامه‌ریزی در سرور انجام نشد.';
  };

  function bounds(view,date){
    if(view==='day')return {from:date,to:addDays(date,1)};
    if(view==='week'){
      const from=addDays(date,-((utc(date).getUTCDay()+1)%7));
      return {from,to:addDays(from,7)};
    }
    const parts=Object.fromEntries(monthDate.formatToParts(utc(date)).map(part=>[part.type,Number(part.value)]));
    const first=(year,month)=>parseLocal(year+'/'+month+'/1');
    const from=first(parts.year,parts.month);
    const to=parts.month===12?first(parts.year+1,1):first(parts.year,parts.month+1);
    return {from,to};
  }


  const scopeNo=()=>root.BFGBackend?.user?.role==='admin'?(root.BFGFactoryExplorer?.selection?.()??null):null;
  const scopeName=v=>v==='BT'?'ترابری':v==='UNMAPPED'?'فاقد انتساب':v||'—';
  const basisName=v=>({calendar:'تقویمی',meter:'متری',runtime:'ساعتی',hours:'ساعتی',event:'رخدادمحور',condition:'شرطی',manual:'دستی',production:'تولیدمحور',master:'مستر',working:'کاری'})[v]||v||'نامشخص';
  const dateLabel=v=>{if(!v)return 'فاقد تاریخ';const d=new Date(v);return Number.isFinite(+d)?numericDate.format(d):'تاریخ نامعتبر';};
  const fmt=v=>Number.isFinite(v)?v.toLocaleString('fa-IR',{maximumFractionDigits:2}):'نامعلوم';
  const isOpen=w=>!['done','closed','completed','cancel','cancelled','canceled','archived'].includes(w.status);
  function calState(r,today){const d=r.details||{};if(d.result==='failed')return 'مردود';if(!r.recorded_at||String(r.recorded_at).slice(0,10)>today||d.result!=='passed'||!d.certificateNo||!d.validUntil||!r.certificate_id||r.certificate_validity!=='valid')return 'نیازمند بررسی';if(d.validUntil<today)return 'منقضی';if(d.nextDue&&d.nextDue<=today)return 'سررسیدشده';return 'گواهی دارای اعتبار زمانی';}
  // R4.9: transparent, deterministic triage; no mutation and no model-generated facts.
  const dateOnly=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(v))return null;const d=v.slice(0,10),n=Date.parse(d+'T00:00:00Z');return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===d?d:null;};
  const numberOrNull=v=>v===null||v===undefined||v===''||typeof v==='boolean'?null:(Number.isFinite(Number(v))?Number(v):null);
  function triage(data,meterMap,day){
    if(!dateOnly(day))throw Error('INVALID_TODAY');
    const output=[];const add=(kind,r,level,reason)=>output.push({kind,id:r.id??null,code:r.code||'—',title:r.title||'—',equipment:r.equipmentCode||r.equipment||'—',scope:r.scope||'UNMAPPED',level,reason,record:r});
    const soon=addDays(day,7);
    for(const p of data.plans||[]){
      if(p.status!=='active')continue;
      if(p.basis==='meter'){
        const m=meterMap.get(p.id);
        if(!m||!m.runs)add('pm',p,2,'مبنای کارکرد یا ثبت تولید بعد از سرویس ناکافی؛ وضعیت قطعه نامعلوم');
        else if(m.status==='سررسید رسیده')add('pm',p,0,'کارکرد ثبت‌شده به حد سرویس رسیده؛ بررسی و تأیید قبل از اجرا');
        else if(m.status==='نزدیک سررسید')add('pm',p,1,'کارکرد ثبت‌شده حداقل ۸۰٪ آستانه است');
      }else if(p.basis==='calendar'){
        const due=dateOnly(p.nextDue||p.firstDue);
        if(!due)add('pm',p,2,'برنامه فعال بدون موعد معتبر؛ تعیین مبنا');
        else if(due<=day)add('pm',p,0,'موعد ثبت‌شده امروز یا گذشته است: '+due);
        else if(due<=soon)add('pm',p,1,'موعد ثبت‌شده در هفت روز آینده: '+due);
      }else add('pm',p,2,'برنامه غیرتقویمی؛ مبنای ساعتی/شرطی نیازمند بررسی');
    }
    const repairGroups=new Map();
    for(const w of data.orders||[]){
      if(w.scope==='UNMAPPED')add('mapping',w,2,'شناسه تجهیز یا انتساب کارخانه نامعتبر؛ بدون جابه‌جایی خودکار');
      if(isOpen(w)&&w.status!=='draft'){
        const due=dateOnly(w.nextDue||w.plannedDate);
        if(due&&due<day)add('work',w,0,'دستورکار باز با تاریخ گذشته: '+due);
        else if(String(w.basis).toUpperCase()==='EM')add('work',w,0,'دستورکار اضطراری باز؛ اولویت پیشنهادی بررسی');
        else if(w.unscheduled)add('work',w,2,'دستورکار باز بدون زمان‌بندی ثبت‌شده');
      }
      if(w.assetId&&w.scope!=='UNMAPPED'&&['closed','done','completed'].includes(w.status)&&['BD','CM','EM'].includes(String(w.basis).toUpperCase())){
        const g=repairGroups.get(w.assetId)||[];g.push(w);repairGroups.set(w.assetId,g);
      }
    }
    for(const g of repairGroups.values())if(g.length>=2){const r=g[0];add('repeat',{...r,id:null,code:r.equipmentCode||r.assetId,title:'بررسی سوابق تعمیراتی تجهیز'},1,`${g.length} دستورکار تعمیراتی بسته در همه سوابق؛ لزوماً خرابی تکراری یکسان نیست. بررسی علت و دوره لازم است.`);}
    for(const r of data.calibration||[]){const c=r.details?.result==='failed'?'مردود':(!dateOnly(r.recorded_at)||!dateOnly(r.details?.validUntil)||(r.details?.nextDue&&!dateOnly(r.details.nextDue)))?'نیازمند بررسی':calState(r,day);if(['مردود','منقضی','سررسیدشده'].includes(c))add('cal',r,0,'وضعیت ثبت‌شده: '+c+'؛ بررسی مسئول فنی');else if(c==='نیازمند بررسی')add('cal',r,2,'شواهد معتبر کالیبراسیون کامل نیست');else{const due=dateOnly(r.details?.nextDue)||dateOnly(r.details?.validUntil);if(due&&due<=soon)add('cal',r,1,'موعد یا اعتبار تا هفت روز آینده: '+due);}}
    for(const r of data.spares||[]){const v=numberOrNull(r.available),min=numberOrNull(r.minimum),req=numberOrNull(r.required),coverage=numberOrNull(r.coverage);if(!coverage||v===null)add('spare',r,2,'مانده معتبر در انبار فعال یافت نشد؛ موجودی نامعلوم');else if((min!==null&&v<min)||(req!==null&&v<req))add('spare',r,1,`موجودی آزاد ${v} ${r.unit||''}؛ حداقل ${min??'نامعلوم'}؛ مقدار ارتباط ${req??'نامعلوم'}؛ نه رزرو قطعی برای دستورکار`);}
    return output.sort((a,b)=>a.level-b.level||a.kind.localeCompare(b.kind)||String(a.code).localeCompare(String(b.code)));
  }
  root.BFGSeleneTriage49={triage};
  function renderTriage(host,rows,data,board,factory){
    const labels=['فوری برای بررسی','اولویت بررسی','تکمیل اطلاعات'];const kinds49={pm:'PM',work:'دستورکار',mapping:'انتساب',repeat:'سوابق تعمیر',cal:'کالیبراسیون',spare:'قطعه یدکی'};
    host.innerHTML=`<h3>سلن — اولویت‌بندی مستند فعالیت‌ها</h3><p class="muted">تحلیل قاعده‌محور از اطلاعات ثبت‌شده همین محدوده؛ نه تشخیص قطعی خرابی یا پیشنهاد مدل زبانی. هیچ دستورکاری خودکار ساخته نمی‌شود. پنجره هشدار موعد: ۷ روز. نبود ثبت، به معنی سلامت نیست.</p><div class="grid g4">${labels.map((l,i)=>`<div class="card kpi"><div class="k-title">${esc(l)}</div><div class="k-val">${fmt(rows.filter(r=>r.level===i).length)}</div></div>`).join('')}</div><p class="muted">پوشش: PM ${data.pmAllowed?'قابل مشاهده':'بدون مجوز'}؛ دستورکار ${data.workAllowed?'قابل مشاهده':'بدون مجوز'}؛ کالیبراسیون ${data.calAllowed?fmt(data.calibration.length)+' ابزار ثبت‌شده':'بدون مجوز'}؛ انبار ${data.inventoryAllowed?fmt((data.spares||[]).length)+' پیوند معتبر (نه تعداد قطعات یکتا)':'بدون مجوز'}. تعداد هشدارها تعداد سیگنال است، نه تعداد تجهیز یکتا.</p><div class="planning-controls"><label>اولویت <select data-r49-level><option value="all">همه</option>${labels.map((x,i)=>`<option value="${i}">${esc(x)}</option>`).join('')}</select></label><label>موضوع <select data-r49-kind><option value="all">همه</option>${Object.entries(kinds49).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join('')}</select></label></div><div data-r49-results></div>`;
    const level=host.querySelector('[data-r49-level]'),kind=host.querySelector('[data-r49-kind]'),results=host.querySelector('[data-r49-results]');let shown=[];
    function paint(){shown=rows.filter(r=>(level.value==='all'||String(r.level)===level.value)&&(kind.value==='all'||r.kind===kind.value));results.innerHTML=`<p>${fmt(shown.length)} سیگنال</p><div style="overflow:auto;max-height:440px"><table class="tbl"><thead><tr><th>اولویت</th><th>موضوع / کد</th><th>محدوده / تجهیز</th><th>شاهد و دلیل</th><th>اقدام</th></tr></thead><tbody>${shown.map((r,i)=>`<tr><td>${esc(labels[r.level])}</td><td>${esc(kinds49[r.kind])} · ${esc(r.code)} — ${esc(r.title)}</td><td>${esc(scopeName(r.scope))} · ${esc(r.equipment)}</td><td>${esc(r.reason)}</td><td>${['pm','work','mapping','cal'].includes(r.kind)?`<button type="button" class="btn btn-sm btn-ghost" data-r49-open="${i}">بررسی</button>`:'بررسی مسئول فنی'}</td></tr>`).join('')}</tbody></table></div>`;}
    level.onchange=kind.onchange=paint;results.onclick=async e=>{const b=e.target.closest('[data-r49-open]');if(!b||!board.isConnected||factory!==scopeNo())return;const r=shown[Number(b.dataset.r49Open)];if(!r)return;try{if(r.kind==='pm')return root.openPM(r.id);if(r.kind==='cal'){root.BFGFactoryExplorer?.select(null,false);return root.go('cal');}const {data}=await call('/planning/work-orders/'+encodeURIComponent(r.id));if(board.isConnected&&factory===scopeNo())root.BFGMaintenance.openWorkOrderRecord(data);}catch(err){root.toast(message(err),1);}};paint();
  }
  async function loadBacklog(board,seq,factory){
    const host=board.querySelector('[data-r48-backlog]');if(!host||root.BFGBackend?.user?.role!=='admin')return;
    host.textContent='در حال دریافت فهرست فعالیت‌ها…';
    try{
      const {data}=await call('/planning/backlog?'+new URLSearchParams({factoryNo:factory??''}));
      if(!board.isConnected||seq!==state.sequence||factory!==scopeNo())return;
      if(data?.format!=='BFG-PLANNING-48'||data.scope!==(factory===null?null:'B'+factory)||!['plans','orders','calibration','spares'].every(k=>Array.isArray(data[k])))throw Error('INVALID_BACKLOG');
      let meterMap=new Map();let meterMessage='';
      if(data.pmAllowed&&data.plans.some(p=>p.basis==='meter')){
        try{const h=await root.BFGAuditR31.fetchHistory(root);meterMap=new Map(h.meterPlans.map(p=>{const m=root.BFGAuditR31.liveMeterStatus(h.usage,p);const runs=root.BFGAuditR31.runMetrics(h.usage,3).accepted.filter(r=>r.key.slice(7)>=p.serviceBaseline?.reportDate).length;return [p.id,m?{...m,runs}:null];}));}catch(_){meterMessage='داده کارکرد متری دریافت نشد؛ سررسید نامعلوم است.';}
      }
      if(!board.isConnected||seq!==state.sequence||factory!==scopeNo())return;
      const plans=data.plans,orders=data.orders,cal=data.calibration,open=orders.filter(isOpen),undated=open.filter(w=>w.unscheduled),review=orders.filter(w=>w.scope==='UNMAPPED');
      const count=(label,n)=>`<div class="card kpi"><div class="k-title">${esc(label)}</div><div class="k-val">${esc(n)}</div></div>`;
      host.innerHTML=`<h3>مرکز عملیات نت — ${esc(factory===null?'کل سازمان (شامل ترابری و فاقد انتساب)':'بسپار '+factory)}</h3><p class="muted">فهرست زیر مستقل از بازه تقویم است. تاریخ فرضی یا دستورکار خودکار ایجاد نمی‌شود. برنامه فاقد موعد در این فهرست باقی می‌ماند.</p><div class="grid g4">${count('برنامه PM',data.pmAllowed?fmt(plans.length):'بدون مجوز')}${count('PM فعال',data.pmAllowed?fmt(plans.filter(p=>p.status==='active').length):'بدون مجوز')}${count('PM فاقد تاریخ ثبت‌شده',data.pmAllowed?fmt(plans.filter(p=>!p.firstDue&&!p.nextDue).length):'بدون مجوز')}${count('دستورکار باز / پیش‌نویس',data.workAllowed?fmt(open.length):'بدون مجوز')}${count('فاقد زمان‌بندی',data.workAllowed?fmt(undated.length):'بدون مجوز')}${count('ابزار دقیق ثبت‌شده',data.calAllowed?fmt(cal.length):'بدون مجوز')}</div>
      <p class="muted">${esc(meterMessage)} صفر ابزار ثبت‌شده به معنی انطباق کامل کالیبراسیون نیست. کالیبراسیون از بخش بومی قابل ثبت است.</p>
      <div class="planning-controls"><label>جستجو <input type="search" data-r48-search placeholder="کد، عنوان، تجهیز یا مسئول"></label><label>نوع فعالیت <select data-r48-kind><option value="pm">برنامه PM</option><option value="work">دستورکار باز / پیش‌نویس</option><option value="cal">کالیبراسیون</option>${factory===null?'<option value="review">دستورکار فاقد انتساب</option>':''}</select></label><label>وضعیت <select data-r48-filter><option value="all">همه</option><option value="undated">فاقد تاریخ / نیازمند مبنا</option><option value="active">فعال</option><option value="draft">پیش‌نویس</option></select></label><button type="button" class="btn btn-ghost" data-r48-reload>تازه‌سازی</button></div><div data-r48-results></div>`;
      const q=host.querySelector('[data-r48-search]'),k=host.querySelector('[data-r48-kind]'),f=host.querySelector('[data-r48-filter]'),results=host.querySelector('[data-r48-results]');
      const today=todayDate.formatToParts(new Date()).filter(x=>x.type!=='literal').reduce((a,x)=>(a[x.type]=x.value,a),{});const day=`${today.year}-${today.month}-${today.day}`;
      const triageHost=document.createElement('section');triageHost.className='card';host.prepend(triageHost);
      try{renderTriage(triageHost,triage(data,meterMap,day),data,board,factory);}catch(_){triageHost.textContent='تحلیل سلن در دسترس نیست؛ اطلاعات را دوباره دریافت کنید.';}
      let displayed=[];
      function paintList(){const kind=k.value,filter=f.value,needle=q.value.trim().toLowerCase();const source=kind==='pm'?plans:kind==='work'?open:kind==='cal'?cal:review;
        displayed=source.filter(r=>{const undated=kind==='pm'?!r.nextDue&&!r.firstDue:kind==='cal'?calState(r,day)==='نیازمند بررسی':r.unscheduled;return (!needle||[r.code,r.title,r.equipment,r.equipmentCode,r.owner,r.target].join(' ').toLowerCase().includes(needle))&&(filter==='all'||(filter==='undated'?undated:r.status===filter));});
        results.innerHTML=`<p>${fmt(displayed.length)} نتیجه ${kind==='review'?'— انتساب به کارخانه بدون تأیید شناسه انجام نمی‌شود.':''}</p><div style="overflow:auto;max-height:620px"><table class="tbl"><thead><tr>${['کد / عنوان','کارخانه / تجهیز','نوع / وضعیت','موعد / مبنا','مسئول','عملیات'].map(x=>'<th>'+x+'</th>').join('')}</tr></thead><tbody>${displayed.map((r,i)=>{const m=meterMap.get(r.id),due=kind==='pm'&&r.basis==='meter'?(m?`${m.status}؛ باقی‌مانده ${fmt(m.remaining)} متر`:'نیازمند مبنای کارکرد'):kind==='cal'?`${calState(r,day)}؛ ${dateLabel(r.details?.nextDue||r.details?.validUntil)}`:kind==='pm'&&r.basis!=='calendar'?('مبنای '+basisName(r.basis)+'؛ نیازمند بررسی'):dateLabel(kind==='work'?r.plannedDate||r.nextDue:r.nextDue||r.firstDue);return `<tr><td>${esc(r.code)} — ${esc(r.title)}</td><td>${esc(scopeName(r.scope))} · ${esc(r.equipmentCode||r.equipment||'فاقد تجهیز معتبر')}${r.target?' · '+esc(r.target):''}</td><td>${esc(basisName(r.basis))} · ${esc(statuses[r.status]||r.status||'')}</td><td>${esc(due)}</td><td>${esc(r.owner||'تعیین نشده')}</td><td>${kind==='cal'?'<button class="btn btn-sm btn-ghost" data-r48-cal>رجیستری سراسری کالیبراسیون</button>':`<button class="btn btn-sm btn-ghost" data-r48-open="${i}">بازکردن</button>${kind==='work'&&r.unscheduled&&r.canSchedule?` <button class="btn btn-sm btn-ghost" data-r48-schedule="${i}">زمان‌بندی</button>`:''}`}</td></tr>`;}).join('')}</tbody></table></div>`;
      }
      q.oninput=paintList;k.onchange=()=>{f.value='all';paintList();};f.onchange=paintList;host.querySelector('[data-r48-reload]').onclick=()=>refresh(board);
      results.onclick=async e=>{const btn=e.target.closest('button');if(!btn)return;if(btn.hasAttribute('data-r48-cal')){root.BFGFactoryExplorer?.select(null,false);return root.go('cal');}const r=displayed[Number(btn.dataset.r48Open??btn.dataset.r48Schedule)];if(!r||!board.isConnected||factory!==scopeNo())return;try{if(btn.hasAttribute('data-r48-schedule')&&k.value==='work'&&r.unscheduled&&r.canSchedule)return scheduleForm([{...r,equipmentName:r.equipment,rowVersion:Number(r.rowVersion)}]);if(k.value==='pm')return root.openPM(r.id);const {data}=await call('/planning/work-orders/'+encodeURIComponent(r.id));if(board.isConnected&&factory===scopeNo())root.BFGMaintenance.openWorkOrderRecord(data);}catch(err){root.toast(message(err),1);}};paintList();
    }catch(e){if(board.isConnected&&seq===state.sequence)host.textContent='فهرست فعالیت‌ها دریافت نشد؛ مجوز و ارتباط سرور را بررسی کنید.';}
  }

  function render(){
    return root.head('مرکز برنامه‌ریزی','برنامه‌ریزی')+`
      <section id="bfgPlanningBoard" dir="rtl">
        <div class="card planning-toolbar">
          <button type="button" class="btn btn-primary" data-board-new hidden>زمان‌بندی دستورکار</button>
          <button type="button" class="btn btn-ghost" data-board-optimize hidden>بهینه‌سازی با سلن</button>
          <div class="planning-controls">${Object.entries(views).map(([key,label])=>`<button type="button" class="btn btn-sm btn-ghost" data-board-view="${key}">${label}</button>`).join('')}</div>
          <div class="planning-controls">
            <button type="button" class="btn btn-sm btn-ghost" data-board-nav="-1">قبلی</button>
            <button type="button" class="btn btn-sm btn-ghost" data-board-today>امروز</button>
            <button type="button" class="btn btn-sm btn-ghost" data-board-nav="1">بعدی</button>
          </div>
          <form data-board-date-form class="planning-controls">
            <label>تاریخ شمسی <input name="date" inputmode="numeric" size="12" value="${esc(numericDate.format(utc(state.date)))}"></label>
            <button type="submit" class="btn btn-sm btn-ghost">نمایش</button>
          </form>
          <label>نوع <select data-board-type><option value="">همه</option><option value="pm">PM</option><option value="work_order">دستورکار</option><option value="manual">سایر برنامه‌ها</option></select></label>
          <label>مسئول <select data-board-owner><option value="">همه</option></select></label>
        </div>
        <p data-board-status role="status"></p>
        <div data-board-cards></div>
        ${root.BFGBackend?.user?.role==='admin'?'<section class="card" data-r48-backlog></section>':''}
      </section>`;
  }

  function card(item){
    const label=item.kind==='work_order'&&item.planId?'دستورکار PM':kinds[item.kind];
    const detail=[item.code,item.equipmentName,item.targetName,item.ownerName].filter(Boolean).map(esc).join(' · ');
    const stateLabel=statuses[item.status]||'وضعیت ثبت نشده';
    const variant=['overdue','cancel','cancelled'].includes(item.status)?'b-red':
      ['done','closed','completed'].includes(item.status)?'b-green':'b-blue';
    return `<article class="planning-card">
      <div class="planning-card-head"><span class="badge b-gray">${label}</span><span class="badge ${variant}">${stateLabel}</span></div>
      <h4>${esc(item.title)}</h4>${detail?`<p class="muted">${detail}</p>`:''}
      ${item.pmTitle?`<p class="muted">${esc(item.pmTitle)}</p>`:''}
      ${item.completedDate?`<p class="muted">روز انجام: ${esc(numericDate.format(utc(item.completedDate)))}${item.scheduledDate&&item.scheduledDate!==item.completedDate?' · برنامهٔ اولیه: '+esc(numericDate.format(utc(item.scheduledDate))):''}</p>`:''}
      ${item.deadlineDate&&item.deadlineDate!==item.date?`<p class="muted">سررسید: ${esc(numericDate.format(utc(item.deadlineDate)))}</p>`:''}
      <div class="planning-controls">
        ${item.kind==='work_order'?'<button type="button" class="btn btn-sm btn-ghost" data-board-action="work">دستورکار</button>':''}
        ${item.planId?'<button type="button" class="btn btn-sm btn-ghost" data-board-action="pm">جزئیات PM</button>':''}
        ${item.canSchedule?'<button type="button" class="btn btn-sm btn-ghost" data-board-action="move">جابه‌جایی روز</button>':''}
      </div>
    </article>`;
  }

  function paint(board){
    board.querySelectorAll('[data-board-view]').forEach(button=>{
      const selected=button.dataset.boardView===state.view;
      button.setAttribute('aria-pressed',String(selected));
      button.classList.toggle('btn-primary',selected);
      button.classList.toggle('btn-ghost',!selected);
    });
    const cards=board.querySelector('[data-board-cards]');
    const owners=new Map(state.items.filter(item=>item.ownerId).map(item=>[item.ownerId,item.ownerName||item.ownerId]));
    const select=board.querySelector('[data-board-owner]');
    select.innerHTML='<option value="">همه</option>'+Array.from(owners,([id,name])=>`<option value="${esc(id)}">${esc(name)}</option>`).join('');
    if(!owners.has(state.owner))state.owner='';
    select.value=state.owner;
    board.querySelector('[data-board-type]').value=state.kind;
    board.querySelector('[name="date"]').value=numericDate.format(utc(state.date));
    const {from,to}=bounds(state.view,state.date);
    const dayItems=new Map();
    state.items.forEach((item,index)=>{
      const hasType=state.kind==='pm'?item.kind.startsWith('pm_')||!!item.planId:!state.kind||state.kind===item.kind;
      if(!hasType||(state.owner&&item.ownerId!==state.owner))return;
      if(!dayItems.has(item.date))dayItems.set(item.date,[]);
      dayItems.get(item.date).push({item,index});
    });
    const grid=[];
    for(let date=from;date<to;date=addDays(date,1)){
      const entries=dayItems.get(date)||[];
      const label=esc(faDate.format(utc(date)));
      grid.push(`<section class="card planning-day"><header><h3>${state.view==='day'?label:`<button type="button" class="btn btn-sm btn-ghost" data-board-day="${date}">${label}</button>`}</h3></header>
        <div class="planning-day-cards">${entries.length?entries.map(({item,index})=>`<div data-board-item="${index}">${card(item)}</div>`).join(''):'<p class="muted">برنامه‌ای ثبت نشده است.</p>'}</div></section>`);
    }
    cards.className='planning-grid planning-'+state.view;
    cards.innerHTML=grid.join('');
  }

  async function refresh(board=active()){
    if(!board||!root.BFGBackend?.user)return;
    const sequence=++state.sequence, factory=scopeNo();
    void loadBacklog(board,sequence,factory);
    const status=board.querySelector('[data-board-status]');
    const cards=board.querySelector('[data-board-cards]');
    const actions=board.querySelectorAll('[data-board-new],[data-board-optimize]');
    status.textContent='در حال دریافت برنامه‌ها…';
    cards.innerHTML='';
    try{
      const params=new URLSearchParams(bounds(state.view,state.date));
      if(factory!==null)params.set('factoryNo',String(factory));
      const result=await call('/planning/board?'+params);
      if(!board.isConnected||sequence!==state.sequence||factory!==scopeNo())return;
      state.items=result.data.items;
      state.capabilities=result.data.capabilities;
      actions.forEach(button=>{button.hidden=!state.capabilities.scheduleWork||factory!==null;});
      status.textContent=factory===null?'':'تقویم بسپار '+factory+'؛ زمان‌بندی موردی از فهرست دستورکارها؛ برای بهینه‌سازی سراسری همه کارخانه‌ها را انتخاب کنید.';
      paint(board);
    }catch(error){
      if(board.isConnected&&sequence===state.sequence){
        actions.forEach(button=>{button.hidden=true;});
        status.textContent=message(error);
        const retry=document.createElement('button');retry.type='button';retry.className='btn btn-sm btn-ghost';
        retry.textContent='تلاش دوباره';retry.addEventListener('click',()=>refresh(board));status.append(' ',retry);
      }
    }
  }

  function openOptimizer(){
    const date=state.date;
    root.modal(root.mhead('بهینه‌سازی برنامه‌ریزی با سلن')+`<form id="bfgPlanningOptimizer" class="m-body">
      <label class="pm-form-field">ظرفیت روزانهٔ هر تکنسین (دقیقه)<input name="capacity" type="number" min="1" max="1440" required></label>
      <p class="muted">بار کارهای دارای تکنسین در هفت روز بررسی می‌شود. مدت نامعلوم نیاز به بررسی دستی دارد.</p>
      <button type="submit" class="btn btn-primary">بررسی تداخل</button>
      <div data-optimize-output aria-live="polite"></div>
    </form>`);
    const form=document.getElementById('bfgPlanningOptimizer');
    const output=form.querySelector('[data-optimize-output]');
    const submit=form.querySelector('[type="submit"]');
    async function analyze(capacity){
      output.textContent='در حال بررسی ظرفیت…';
      submit.disabled=true;
      try{
        const {data}=await call('/planning/optimize',{method:'POST',body:JSON.stringify({date,capacity})});
        const move=data.moves[0];
        output.innerHTML=data.conflicts.length?`<ul>${data.conflicts.map(conflict=>`<li>${esc(conflict.ownerName||'تکنسین')} ·
          ${esc(numericDate.format(utc(conflict.date)))} · ${esc(conflict.minutes)} دقیقه ثبت‌شده${conflict.unknown?' · مدت نامعلوم: '+esc(conflict.unknown):''}</li>`).join('')}</ul>`:'تداخل ظرفیت برای موارد قابل بررسی پیدا نشد.';
        if(move){
          output.insertAdjacentHTML('beforeend',`<p><b>${esc(move.code||move.title)}</b> · ${esc(numericDate.format(utc(move.date)))} ← ${esc(numericDate.format(utc(move.to)))}</p>
            <button type="button" class="btn btn-primary" data-optimize-apply>اعمال جابه‌جایی</button>`);
          const apply=output.querySelector('[data-optimize-apply]');
          apply.addEventListener('click',async()=>{
            apply.disabled=true;
            try{
              await call('/planning/optimize/apply',{method:'POST',body:JSON.stringify({date,capacity,id:move.id,to:move.to,rowVersion:move.rowVersion})});
              root.toast('روز اجرای دستورکار جابه‌جا شد.');
              await Promise.all([refresh(),analyze(capacity)]);
            }catch(error){output.textContent=message(error);}
          });
        }else if(data.conflicts.length){
          output.insertAdjacentHTML('beforeend','<p>برای این تداخل روز جایگزین قابل اعمال پیدا نشد.</p>');
        }
      }catch(error){output.textContent=message(error);}
      finally{submit.disabled=false;}
    }
    form.addEventListener('submit',event=>{event.preventDefault();void analyze(Number(form.elements.capacity.value));});
  }

  async function openUnscheduled(){
    try{
      const {data}=await call('/planning/unscheduled-work-orders');
      scheduleForm(data);
    }catch(error){root.toast(message(error),1);}
  }

  function scheduleForm(orders){
    if(!orders.length){root.toast('دستورکار بازی بدون تاریخ اجرا پیدا نشد.',1);return;}
    const markup=root.mhead('زمان‌بندی دستورکار')+`
      <form id="bfgPlanningSchedule" class="m-body">
        <label class="pm-form-field">دستورکار<select name="order" required>${orders.map((order,index)=>`<option value="${index}">${esc([order.code,order.title,order.equipmentName].filter(Boolean).join(' — '))}</option>`).join('')}</select></label>
        <label class="pm-form-field">روز اجرا (شمسی)<input name="date" required value="${esc(numericDate.format(utc(state.date)))}"></label>
        <label class="pm-form-field">دلیل<textarea name="reason" required maxlength="500"></textarea></label>
        <div role="alert"></div>
        <button type="submit" class="btn btn-primary">ثبت زمان‌بندی</button>
        <button type="button" class="btn btn-ghost" onclick="closeModal()">بستن</button>
      </form>`;
    root.modal(markup);
    const form=document.getElementById('bfgPlanningSchedule');
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const alert=form.querySelector('[role="alert"]');
      const date=parseLocal(form.elements.date.value);
      if(!date){alert.textContent=message({message:'PLANNING_DATE_INVALID'});return;}
      const order=orders[Number(form.elements.order.value)];
      const button=form.querySelector('[type="submit"]');
      button.disabled=true;
      try{
        await call('/planning/work-orders/'+encodeURIComponent(order.id)+'/schedule',{method:'POST',
          body:JSON.stringify({date,reason:form.elements.reason.value,rowVersion:order.rowVersion})});
        root.closeModal();
        state.date=date;state.view='day';state.kind='';state.owner='';
        await refresh();
      }catch(error){alert.textContent=message(error);}
      finally{button.disabled=false;}
    });
  }

  function bind(board){
    board.addEventListener('click',async event=>{
      const button=event.target.closest('button');
      if(!button||!board.contains(button))return;
      if(button.hasAttribute('data-board-new'))return scopeNo()===null?openUnscheduled():undefined;
      if(button.hasAttribute('data-board-optimize'))return scopeNo()===null?openOptimizer():undefined;
      const {boardView,boardNav,boardDay,boardAction}=button.dataset;
      if(boardView){state.view=boardView;return refresh(board);}
      if(boardDay){state.view='day';state.date=boardDay;return refresh(board);}
      if(button.hasAttribute('data-board-today')){state.date=todayDate.format(new Date());return refresh(board);}
      if(boardNav){
        const {from,to}=bounds(state.view,state.date);
        state.date=boardNav==='1'?to:addDays(from,-1);
        return refresh(board);
      }
      const item=state.items[Number(button.closest('[data-board-item]')?.dataset.boardItem)];
      if(!item||!boardAction)return;
      if(boardAction==='pm')return root.openPM(item.planId);
      if(boardAction==='move')return scheduleForm([item]);
      try{
        const {data}=await call('/planning/work-orders/'+encodeURIComponent(item.id));
        if(board.isConnected)root.BFGMaintenance.openWorkOrderRecord(data);
      }catch(error){root.toast(message(error),1);}
    });
    board.querySelector('[data-board-date-form]').addEventListener('submit',event=>{
      event.preventDefault();
      const date=parseLocal(event.target.elements.date.value);
      if(!date){root.toast(message({message:'PLANNING_DATE_INVALID'}),1);return;}
      state.date=date;void refresh(board);
    });
    board.addEventListener('change',event=>{
      if(event.target.matches('[data-board-type]'))state.kind=event.target.value;
      else if(event.target.matches('[data-board-owner]'))state.owner=event.target.value;
      else return;
      if(board.querySelector('[data-board-cards]').childElementCount)paint(board);
    });
  }

  const legacy=root.pgPlan;
  root.pgPlan=function(){
    if(!root.BFGRuntime?.isServerOnly())return legacy.apply(this,arguments);
    if(root.BFGModules&&typeof root.BFGModules.allows==='function'&&!root.BFGModules.allows('plan')){
      return root.head('مرکز برنامه‌ریزی','برنامه‌ریزی')+'<div class="card empty">دسترسی به مرکز برنامه‌ریزی فعال نیست.</div>';
    }
    queueMicrotask(()=>{
      const board=active();
      if(board&&!board.dataset.bound){board.dataset.bound='true';bind(board);void refresh(board);}
    });
    return render();
  };
  let updateTimer;
  root.addEventListener('bfg:domain-event',event=>{
    if(!active()||!['pm_plan','pm_occurrence','work_order','instrument','dossier_record'].includes(event.detail?.aggregateType))return;
    clearTimeout(updateTimer);updateTimer=setTimeout(()=>refresh(),200);
  });
})(window);
