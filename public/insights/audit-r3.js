/* R3: evidence-based audit view. No static production data, no local data writes. */
(function(root,factory){'use strict';const lib=factory();if(typeof module==='object'&&module.exports)module.exports=lib;if(root&&root.document)lib.install(root);})(typeof window==='undefined'?null:window,function(){
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const finite=v=>typeof v==='number'&&Number.isFinite(v);
 const time=v=>typeof v==='string'&&v.trim()?Date.parse(v):NaN;
 const fmt=(v,suffix='')=>finite(v)?v.toLocaleString('fa-IR',{maximumFractionDigits:2})+suffix:'N/A';
 const validRange=(from,to)=>finite(time(from))&&finite(time(to))&&time(to)>time(from)&&time(to)-time(from)<=367*864e5;
 function summarize(orders,from,to){
   if(!Array.isArray(orders)||!validRange(from,to))throw Error('INVALID_REPORT_INPUT');
   const start=time(from),end=time(to);const closed=new Set(['closed','done','completed']);
   const repairs=orders.filter(w=>!w.deletedAt&&closed.has(w.status)&&['BD','EM','CM'].includes(String(w.type).toUpperCase())&&time(w.times?.end)>=start&&time(w.times?.end)<end);
   const breakdown=repairs.filter(w=>['BD','EM'].includes(String(w.type).toUpperCase()));
   // Repair work duration is not automatically production downtime. Legacy duration is reported separately.
   const duration=w=>{const a=time(w.times?.start),b=time(w.times?.end);return finite(a)&&finite(b)&&b>a?(b-a)/36e5:null;};
   const known=breakdown.map(duration).filter(finite);
   const knownLegacy=breakdown.filter(w=>duration(w)===null&&finite(w.times?.durationHours)&&w.times.durationHours>0).length;
   const causes=new Map();for(const w of breakdown){const c=String(w.confirmedRootCause||'علت تأیید نشده').trim()||'علت تأیید نشده';causes.set(c,(causes.get(c)||0)+1);}
   return {limited:orders.length>=500,completedRepairOrders:repairs.length,completedBreakdownOrders:breakdown.length,knownDurationCount:known.length,legacyDurationCount:knownLegacy,missingDurationCount:breakdown.length-known.length,meanElapsed:known.length?known.reduce((a,b)=>a+b,0)/known.length:null,causes:[...causes.entries()].sort((a,b)=>b[1]-a[1]),mtbf:null,availability:null,oee:null};
 }
 function pmSummary(data){
   const s=data?.summary;if(!s||!Array.isArray(data.items))return null;
   return {planned:s.planned,due:s.due,completed:s.completed,overdue:s.overdue,compliance:finite(s.compliance)&&s.compliance>=0&&s.compliance<=1?s.compliance*100:null,onTimeRate:finite(s.onTimeRate)&&s.onTimeRate>=0&&s.onTimeRate<=1?s.onTimeRate*100:null};
 }
 function install(root){
   const doc=root.document;
   const admin=()=>root.BFGBackend?.user?.role==='admin';
   const server=()=>root.BFGRuntime?.isServerOnly?.()===true;
   const card=(title,value,sub)=>`<div class="card kpi"><div class="k-title">${esc(title)}</div><div class="k-val" style="font-size:20px">${esc(value)}</div><div class="k-sub">${esc(sub)}</div></div>`;
   const dateInput=d=>d.toISOString().slice(0,10);
   async function loadKpi(host,form){
     const vals=new FormData(form),from=String(vals.get('from')||'')+'T00:00:00.000Z',to=String(vals.get('to')||'')+'T00:00:00.000Z';
     const target=host.querySelector('[data-r3-results]');const btn=form.querySelector('button');
     if(!validRange(from,to)){target.textContent='بازه نامعتبر؛ حداکثر ۳۶۷ روز و پایان بعد از شروع.';return;}
     btn.disabled=true;target.textContent='در حال دریافت داده از سرور…';
     try{
       const [p,w]=await Promise.allSettled([root.bfgApi('/api/pm-schedule?'+new URLSearchParams({from,to})),admin()?root.bfgApi('/api/work-orders'):Promise.reject(Error('ADMIN_REQUIRED'))]);
       if(!host.isConnected)return;
       const pm=p.status==='fulfilled'?pmSummary(p.value?.data):null;
       const wo=w.status==='fulfilled'&&Array.isArray(w.value?.data)?summarize(w.value.data,from,to):null;
       let html='<div class="card"><b>دامنه: داده‌های قابل دسترسی از API مرکزی؛ پایان بازه غیرشامل است.</b><p>سوابق پیش‌نویس و دستورکارهای بسته‌نشده در میانگین زمان تعمیر وارد نمی‌شوند. تعداد دستورکار اضطراری معادل تعداد رخداد خرابی نیست.</p></div>';
       html+='<h3>نگهداری پیشگیرانه — گزارش نوبت‌های ثبت‌شده</h3>';
       html+=pm?'<div class="grid g4">'+card('نوبت سررسیدشده',fmt(pm.due),'مخرج انطباق اجرا')+card('انطباق اجرا',fmt(pm.compliance,'٪'),'نوبت‌های سررسیدشده و تکمیل‌شده / سررسیدشده')+card('تحقق به‌موقع',fmt(pm.onTimeRate,'٪'),'تکمیل به‌موقع / همه نوبت‌های تکمیل‌شده')+card('عقب‌افتاده',fmt(pm.overdue),'مهلت گذشته و تکمیل‌نشده')+'</div>':'<p class="muted">گزارش PM دریافت نشد یا مجوز کافی نیست.</p>';
       html+='<h3>تعمیرات — دستورکارهای تکمیل‌شده در بازه</h3>';
       html+=wo?'<div class="grid g4">'+card('CM / EM / BD',fmt(wo.completedRepairOrders),'تعداد دستورکار اصلاحی و اضطراری')+card('EM / BD',fmt(wo.completedBreakdownOrders),'تعداد دستورکار اضطراری، نه رخداد خرابی')+card('میانگین زمان سپری‌شده',wo.limited?'N/A':fmt(wo.meanElapsed,' ساعت'),`${wo.knownDurationCount} دستورکار دارای شروع و پایان؛ ${wo.missingDurationCount} ناقص`)+card('پوشش زمان معتبر',fmt(wo.knownDurationCount),'مدت‌های اعلامی فاقد دو زمان: '+fmt(wo.legacyDurationCount))+'</div>'+(wo.limited?'<p>سقف ۵۰۰ رکورد API پر شده؛ گزارش جامع نیست و میانگین نمایش داده نمی‌شود.</p>':'')+'<div class="card"><h3>پارتو علت تأییدشده دستورکار اضطراری</h3><table><thead><tr><th>علت</th><th>تعداد</th></tr></thead><tbody>'+wo.causes.map(([c,n])=>`<tr><td>${esc(c)}</td><td>${fmt(n)}</td></tr>`).join('')+'</tbody></table></div>':'<p class="muted">گزارش دستورکار جامع تنها در دسترسی مدیر سامانه قابل نمایش است؛ یا دریافت ناموفق بود.</p>';
       html+='<h3>شاخص‌های نیازمند داده عملیاتی</h3><div class="grid g4">'+[['MTBF','کارکرد واقعی و شمارش رخدادهای خرابی'],['MTTR','زمان تعمیر فعال خرابی و تکمیل پوشش'],['MDT','زمان واقعی عدم دسترسی تجهیز'],['MTTF','داده عمر تجهیز غیرقابل تعمیر'],['Availability','زمان تولید برنامه‌ریزی‌شده و توقف واقعی'],['Reliability','مدل معتبر و مدت مأموریت'],['Maintainability','توزیع زمان تعمیر و مهلت هدف'],['Failure Rate','خرابی و ساعت مواجهه'],['OEE','دسترس‌پذیری، سرعت واقعی/هدف و کیفیت'],['PM Effectiveness','نرخ خرابی پایه و جاری هم‌سنخ'],['گردش انبار','مصرف دوره و متوسط ارزش موجودی']].map(([t,s])=>card(t,'N/A',s)).join('')+'</div>';
       html+='<div class="card"><h3>پایش و تحلیل شواهد — آماده برای بررسی سلن</h3><p>این تحلیل قاعده‌محور است، نه پاسخ مدل مولد. هیچ اقدام یا رکوردی خودکار ایجاد نمی‌شود.</p><ul>'+[
         pm&&pm.due===0?'نوبت سررسیدشده در بازه ثبت نشده؛ درصد اجرای واقعی قابل محاسبه نیست.':null,
         pm&&pm.overdue>0?'نوبت عقب‌افتاده: '+fmt(pm.overdue)+'؛ بررسی برنامه‌ریزی و تأمین قطعه.':null,
         wo&&wo.missingDurationCount>0?'ثبت زمان شروع و پایان '+fmt(wo.missingDurationCount)+' دستورکار ناقص را تکمیل کنید.':null,
         wo&&wo.causes.some(([c])=>c==='علت تأیید نشده')?'برای دستورکارهای بدون علت تأییدشده، تحلیل ریشه‌ای انجام شود.':null,
         'برای شاخص‌های تولید، داده کارکرد و توقف مستقل از مدت تعمیر ثبت شود.'
       ].filter(Boolean).map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul><button class="btn btn-ghost" onclick="go(\'pm\')">برنامه و سوابق PM</button> <button class="btn btn-ghost" onclick="go(\'plan\')">برنامه‌ریزی</button> <button class="btn btn-ghost" onclick="go(\'ai\')">سلن</button></div>';
       target.innerHTML=html;
     }catch(e){target.textContent='دریافت یا تحلیل گزارش ناموفق بود.';}finally{btn.disabled=false;}
   }
   function initKpi(host){
     if(host.dataset.r3Init)return;host.dataset.r3Init='1';
     if(!server()){host.textContent='این گزارش تنها در حالت متصل به سرور مرکزی فعال است.';return;}
     const now=new Date(),from=new Date(now.getTime()-30*864e5),to=new Date(now.getTime()+864e5);
     host.innerHTML=`<form class="card noprint" dir="rtl"><label>شروع بازه (میلادی) <input name="from" type="date" value="${dateInput(from)}" required></label> <label>پایان غیرشامل (میلادی) <input name="to" type="date" value="${dateInput(to)}" required></label> <button type="submit" class="btn btn-primary">محاسبه از سرور</button></form><div data-r3-results></div>`;
     const form=host.querySelector('form');form.addEventListener('submit',e=>{e.preventDefault();loadKpi(host,form);});loadKpi(host,form);
   }
   // Use existing authenticated dossier panels, including native certificate upload and target selection.
   root.pgCal=function(){return root.head('مرکز کالیبراسیون و ابزار دقیق','کالیبراسیون','<button class="btn btn-ghost" onclick="window.print()">چاپ / PDF</button>')+'<div id="bfgAuditCal"></div>';};
   function initCal(host){
     if(host.dataset.r3Init)return;host.dataset.r3Init='1';
     if(!server()){host.textContent='این ماژول فقط با اتصال سرور فعال است.';return;}
     if(!admin()){host.textContent='انتخاب مرکزی تجهیزات در این انتشار فقط برای مدیر سامانه فعال است. از پرونده مجاز تجهیز به کالیبراسیون دسترسی دارید.';return;}
     host.innerHTML='<div class="card"><p>ابزار دقیق از طریق تجهیز موجود و جزء ثبت‌شده در ساختار آن انتخاب می‌شود. از پنل اسناد، گواهینامه را بارگذاری و سپس در سابقه کالیبراسیون انتخاب کنید.</p><form><input name="q" placeholder="نام یا کد تجهیز" required> <button class="btn btn-primary">جستجو</button></form><div data-r3-search></div><div data-r3-panels></div><p class="muted">رجیستری ابزار و مستر در بالای صفحه؛ ثبت گواهینامه در پرونده بومی انجام می‌شود.</p></div>';
     const form=host.querySelector('form'),search=host.querySelector('[data-r3-search]'),panels=host.querySelector('[data-r3-panels]');

     const registry=doc.createElement('section');registry.className='card';host.prepend(registry);
     const endpoint='/api/equipment/calibration-registry';
     const status=(r,today)=>{const d=r.details||{};if(d.result==='failed')return 'مردود';if(!r.recorded_at||String(r.recorded_at).slice(0,10)>today||d.result!=='passed'||!d.certificateNo||!d.validUntil||r.certificate_validity!=='valid')return 'نیازمند بررسی';if(d.validUntil<today)return 'منقضی';if(d.nextDue&&d.nextDue<=today)return 'سررسیدشده';return 'گواهی دارای اعتبار زمانی';};
     const openInstrument=r=>{panels.replaceChildren();for(const [kind,title] of [['documents','گواهینامه و مستندات'],['calibration','سوابق کالیبراسیون']]){const h=doc.createElement('h3');h.textContent=title;const p=doc.createElement('bfg-dossier-panel');p.dataset.equipment=r.root_id;p.dataset.kind=kind;p.dataset.target=r.asset_id;p.dataset.instrumentCode=r.code;p.dataset.instrumentName=r.name;panels.append(h,p);}panels.scrollIntoView({block:'start'});};
     const register=async(c,role,period,accuracy,button)=>{button.disabled=true;try{await root.bfgApi(endpoint,{method:'POST',body:JSON.stringify({assetId:c.id,code:'CAL-'+c.code,name:c.name,role,periodDays:period?Number(period):null,accuracy:accuracy||null})});await refresh();}catch(e){root.alert('ثبت انجام نشد: '+String(e.payload?.error||e.message||'خطا'));}finally{button.disabled=false;}};
     async function refresh(){
       registry.textContent='دریافت رجیستری ابزار دقیق…';
       try{const {data}=await root.bfgApi(endpoint);if(!host.isConnected)return;
       const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
       const rows=data.instruments||[];registry.innerHTML='<h3>رجیستری بومی ابزار دقیق و مستر</h3><p>تعداد ابزار ثبت‌شده: '+rows.length+' · مستر: '+rows.filter(r=>r.type==='master').length+' · گواهی دارای اعتبار زمانی: '+rows.filter(r=>status(r,today)==='گواهی دارای اعتبار زمانی').length+'</p><p>عدم وجود گواهی یا سررسید، به معنای معتبر بودن ابزار نیست. اعتبار زمانی جایگزین ارزیابی دامنه، دقت و عدم قطعیت نیست.</p><div data-reg-list></div><h4>ابزارهای شناسایی‌شده در ساختار موجود</h4><div data-reg-candidates></div><h4>ثبت ابزار یا مستر از ساختار موجود</h4><form data-reg-manual><label>شناسه واقعی گره موجود <input name="id" required></label><label>کد گره <input name="code" required></label><label>نام ابزار <input name="name" required></label><label>نوع <select name="role"><option value="working">ابزار کاری</option><option value="master">مستر مرجع</option></select></label><label>دوره (روز، اختیاری) <input name="period" type="number" min="1" max="3650"></label><label>کلاس / دقت <input name="accuracy"></label><button class="btn btn-primary">ثبت در رجیستری</button></form><p class="muted">برای مستر فاقد گره موجود، ابتدا هویت و محل ابزار باید مشخص شود. هیچ تجهیزی ایجاد نمی‌شود.</p>';
       const list=registry.querySelector('[data-reg-list]');for(const r of rows){const line=doc.createElement('div');line.className='pm-toolbar';const t=doc.createElement('span');t.textContent=[r.code,r.name,r.root_code,r.type==='master'?'مستر':'کاری',status(r,today),r.details?.nextDue||'موعد ثبت نشده'].join(' · ');const b=doc.createElement('button');b.className='btn btn-ghost';b.textContent='پرونده و گواهی';b.onclick=()=>openInstrument(r);line.append(t,b);list.append(line);}
       const cand=registry.querySelector('[data-reg-candidates]');for(const c of data.candidates||[]){const line=doc.createElement('div');line.className='pm-toolbar';const t=doc.createElement('span');t.textContent=c.code+' — '+c.name;const b=doc.createElement('button');b.className='btn btn-ghost';b.textContent='تأیید و ثبت ابزار کاری';b.onclick=()=>register(c,'working',null,null,b);line.append(t,b);cand.append(line);}
       const mf=registry.querySelector('[data-reg-manual]');mf.onsubmit=e=>{e.preventDefault();const v=Object.fromEntries(new FormData(mf));register({id:v.id,code:v.code,name:v.name},v.role,v.period,v.accuracy,mf.querySelector('button'));};
       }catch(e){registry.textContent='دریافت رجیستری ناموفق یا غیرمجاز است.';}
     }
     refresh();

     form.addEventListener('submit',async e=>{e.preventDefault();const btn=form.querySelector('button');btn.disabled=true;search.textContent='در حال جستجو…';panels.replaceChildren();try{
       const q=String(new FormData(form).get('q')||'').trim();if(!q)throw Error('EMPTY');const response=await root.bfgApi('/api/equipment?limit=100&q='+encodeURIComponent(q));if(!host.isConnected)return;
       const rows=response?.data;if(!Array.isArray(rows))throw Error('RESPONSE');search.replaceChildren();if(!rows.length){search.textContent='تجهیز موجودی پیدا نشد.';return;}
       const select=doc.createElement('select');for(const row of rows){const o=doc.createElement('option');o.value=row.id;o.textContent=(row.code||'')+' — '+row.name;select.append(o);}const open=doc.createElement('button');open.type='button';open.className='btn btn-primary';open.textContent='باز کردن پرونده کالیبراسیون';search.append(select,open);
       open.addEventListener('click',()=>{panels.replaceChildren();for(const [kind,title] of [['documents','اسناد و گواهینامه‌ها'],['calibration','سوابق کالیبراسیون و بازرسی']]){const h=doc.createElement('h3');h.textContent=title;const panel=doc.createElement('bfg-dossier-panel');panel.dataset.equipment=select.value;panel.dataset.kind=kind;panels.append(h,panel);}});
     }catch(e){search.textContent='دریافت فهرست تجهیزات ناموفق یا غیرمجاز است.';}finally{btn.disabled=false;}});
   }
   function scan(){const k=doc.getElementById('bfgAuditKpi'),c=doc.getElementById('bfgAuditCal');if(k)initKpi(k);if(c)initCal(c);}
   new MutationObserver(scan).observe(doc.body,{childList:true,subtree:true});scan();
 }
 return {summarize,pmSummary,validRange,install};
});
