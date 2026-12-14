(function(root,factory){const lib=factory();if(typeof module==='object'&&module.exports)module.exports=lib;if(root?.document){root.BFGOrgHealth=lib;lib.install(root);}})(typeof window==='undefined'?null:window,function(){'use strict';
function normalize(x){
 const fallback={status:'unavailable',score:null,period:null,trend:[]};
 if(x?.format!=='BFG-ORG-HEALTH-1')return fallback;
 if(x.status!=='available')return {...fallback,status:['not_published','stale'].includes(x.status)?x.status:'unavailable'};
 const valid=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100,date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString().slice(0,10)===v;
 if(!valid(x.score)||!date(x.period?.start)||!date(x.period?.end)||x.period.start>=x.period.end||!Array.isArray(x.trend)||!x.trend.length||x.trend.length>6||x.trend.some((p,i)=>!valid(p.value)||!date(p.end)||(i>0&&p.end<=x.trend[i-1].end))||x.trend.at(-1).end!==x.period.end||x.trend.at(-1).value!==x.score)return fallback;
 return {status:'available',score:x.score,period:{start:x.period.start,end:x.period.end},trend:x.trend.map(p=>({end:p.end,value:p.value}))};
}
function markup(raw){
 const x=normalize(raw),ok=x.status==='available',format=v=>new Intl.NumberFormat('fa-IR',{maximumFractionDigits:1}).format(v),dt=v=>new Date(v+'T12:00:00Z').toLocaleDateString('fa-IR',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'});
 const msg=ok?'شاخص تجمیعی تأییدشده':x.status==='not_published'?'انتشار عمومی شاخص فعال نیست':x.status==='stale'?'نیازمند به‌روزرسانی شواهد':'شواهد یا اهداف تأییدشده کافی نیست';
 const points=x.trend.map((p,i)=>({x:x.trend.length===1?150:16+i*268/(x.trend.length-1),y:74-p.value*.6,value:p.value,end:p.end}));
 const line=points.map(p=>p.x+','+p.y).join(' ');
 return '<section class="bfg-health-card" dir="rtl" aria-label="سلامت کل سازمان"><header><span>سلامت عملیاتی سازمان</span><small>ORGANIZATIONAL HEALTH INDEX</small></header><div class="bfg-health-main"><div class="bfg-health-ring"><svg viewBox="0 0 160 160" aria-hidden="true"><circle cx="80" cy="80" r="67" class="bfg-health-ringbase"/>'+(ok&&x.score>0?'<circle cx="80" cy="80" r="67" class="bfg-health-ringvalue" pathLength="100" stroke-dasharray="'+x.score+' 100" transform="rotate(-90 80 80)"/>':'')+'</svg><div class="bfg-health-number"><b>'+(ok?format(x.score)+'٪':'—')+'</b><small>'+ (ok?'از ۱۰۰':'داده ناکافی')+'</small></div></div><div class="bfg-health-desc"><strong>'+msg+'</strong><p>'+(ok?'بازه: '+dt(x.period.start)+' تا قبل از '+dt(x.period.end):'بدون برآورد ساختگی؛ نتیجه پس از تکمیل و تأیید شواهد نمایش داده می‌شود.')+'</p><small>روش وزن‌دهی تعریف‌شده · فقط اطلاعات تجمیعی</small></div></div><div class="bfg-health-trend"><span>روند دوره‌های تأییدشده</span>'+(ok?'<svg viewBox="0 0 300 88" aria-hidden="true"><path class="bfg-health-grid" d="M16 14H284 M16 44H284 M16 74H284"/>'+(points.length>1?'<polyline class="bfg-health-line" points="'+line+'"/>':'')+points.map(p=>'<circle class="bfg-health-dot" cx="'+p.x+'" cy="'+p.y+'" r="3"/>').join('')+'</svg><div class="bfg-health-labels">'+points.map(p=>'<span>'+dt(p.end)+'<br><b>'+format(p.value)+'٪</b></span>').join('')+'</div>':'<div class="bfg-health-empty">هنوز روند معتبر قابل نمایش نیست</div>')+'</div></section>';
}
async function mount(host,fetcher,active=()=>true){
 if(!host||!active())return;
 host.innerHTML=markup(null);
 try{const x=await fetcher();if(host.isConnected&&active())host.innerHTML=markup(x);}catch(_){if(host.isConnected&&active())host.innerHTML=markup(null);}
}
function gaugeMarkup(raw){
 const x=normalize(raw),ok=x.status==='available',format=v=>new Intl.NumberFormat('fa-IR',{maximumFractionDigits:1}).format(v);
 const point=(v,r)=>[110+r*Math.cos(Math.PI+v*Math.PI/100),88+r*Math.sin(Math.PI+v*Math.PI/100)];
 const pt=p=>p.map(n=>n.toFixed(2)).join(' ');
 // No approved thresholds: neutral scale; only the measured needle is accent colored.
 const arcs=Array.from({length:25},(_,i)=>'<path d="M '+pt(point(i*4,74))+' A 74 74 0 0 1 '+pt(point(i*4+3.2,74))+'" class="bfg-gauge-segment"/>').join('');
 const ticks=[0,25,50,75,100].map(v=>'<path d="M '+pt(point(v,63))+' L '+pt(point(v,58))+'" class="bfg-gauge-tick"/>').join('');
 const needle=ok?'<g class="bfg-gauge-needle" transform="rotate('+((x.score-50)*1.8)+' 110 88)"><path d="M107 90 L110 35 L113 90 Z"/><circle cx="110" cy="88" r="4"/></g>':'';
 const msg=ok?'شاخص تجمیعی تأییدشده':x.status==='not_published'?'انتشار عمومی فعال نیست':x.status==='stale'?'نیازمند به‌روزرسانی':'داده ناکافی';
 return '<section class="bfg-login-gauge" dir="rtl" aria-label="سلامت کل سازمان: '+(ok?format(x.score)+' درصد':msg)+'"><h3>سلامت کل سازمان</h3><svg viewBox="0 0 220 124" aria-hidden="true">'+arcs+ticks+'<g class="bfg-gauge-labels"><text x="29" y="106">0</text><text x="110" y="10">50</text><text x="191" y="106">100</text></g>'+needle+'<text class="bfg-gauge-value" x="110" y="120">'+(ok?format(x.score)+'٪':'—')+'</text></svg><small>'+msg+'</small></section>';
}
function gaugesHTML(raw,mode='gauge'){
 const format=v=>new Intl.NumberFormat('fa-IR',{maximumFractionDigits:2}).format(v),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const specs=[['failures','تعداد خرابی ثبت‌شده','count','lower'],['equipment','سلامت تجهیزات','percent','higher'],['pm','انطباق اجرای PM','percent','higher'],['organization','سلامت کل سازمان','percent','higher']];
 const valid=(v,unit)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&(unit==='percent'?v<=100:Number.isInteger(v));
 const source=raw?.format==='BFG-AUDIT-GAUGES-1'&&Array.isArray(raw.metrics)?raw.metrics:[];
 const messages={accepted:'در حد پذیرش',warning:'هشدار',rejected:'خارج از پذیرش',unknown:'پذیرش احراز نشده'};
 const cards=specs.map(([key,label,unit,direction])=>{
  const rows=source.filter(x=>x.key===key),r=rows.length===1?rows[0]:{},v=valid(r.value,unit)?r.value:null,t=valid(r.target,unit)?r.target:null,w=valid(r.warning,unit)?r.warning:null;
  const limits=t!==null&&w!==null&&(direction==='lower'?w>=t:w<=t),complete=v!==null&&limits&&r.state!=='unknown';
  const state=complete?(direction==='lower'?(v<=t?'accepted':v<=w?'warning':'rejected'):(v>=t?'accepted':v>=w?'warning':'rejected')):'unknown';
  const peak=Math.max(1,v??0,t??0,w??0),max=unit==='percent'?100:Math.ceil(peak*1.15);
  const pct=n=>Math.max(0,Math.min(100,n/max*100));
  const point=(n,radius)=>[110+radius*Math.cos(Math.PI+n*Math.PI/100),88+radius*Math.sin(Math.PI+n*Math.PI/100)],pt=p=>p.map(x=>x.toFixed(2)).join(' ');
  const arc=(a,b,radius,cls)=>b>a?'<path d="M '+pt(point(a,radius))+' A '+radius+' '+radius+' 0 0 1 '+pt(point(b,radius))+'" class="'+cls+'"/>':'';
  const ranges=!complete?[[0,100,'unknown']]:direction==='lower'?[[0,pct(t),'accepted'],[pct(t),pct(w),'warning'],[pct(w),100,'rejected']]:[[0,pct(w),'rejected'],[pct(w),pct(t),'warning'],[pct(t),100,'accepted']];
  const arcs=arc(0,100,81,'bfg-lux-bezel')+arc(0,100,74,'bfg-lux-track')+ranges.map(([a,b,zone])=>arc(a,b,74,'bfg-gauge-segment '+zone)).join('')+Array.from({length:21},(_,i)=>'<path d="M '+pt(point(i*5,65))+' L '+pt(point(i*5,i%5===0?58:62))+'" class="bfg-lux-tick"/>').join('');
  const scale='<g class="bfg-lux-scale"><text x="36" y="101">0</text><text x="110" y="24">'+esc(format(max/2))+'</text><text x="184" y="101">'+esc(format(max))+'</text></g>';
  const needle=v!==null?'<g class="bfg-gauge-needle" transform="rotate('+((pct(v)-50)*1.8)+' 110 88)"><path class="bfg-lux-needle-tip" d="M108.3 91 L110 29 L111.7 91 L110 96 Z"/><circle class="bfg-lux-hub" cx="110" cy="88" r="5"/><circle class="bfg-lux-hub-core" cx="110" cy="88" r="2"/></g>':'';
  const marker=limits?'<path class="bfg-gauge-limit" d="M '+pt(point(pct(t),83))+' L '+pt(point(pct(t),64))+'"/>':'';
  const txt=v===null?'—':format(v)+(unit==='percent'?'٪':'');
  const target=t===null?'حد پذیرش مصوب موجود نیست':('حد پذیرش: '+(direction==='lower'?'حداکثر ':'حداقل ')+format(t)+(unit==='percent'?'٪':''));
  return '<section class="bfg-login-gauge bfg-audit-metric '+state+'" aria-label="'+esc(label+'؛ '+txt+'؛ '+target)+'"><h3>'+esc(label)+'</h3>'+(mode==='classic'?'<b class="bfg-audit-number">'+txt+'</b>':'<svg viewBox="0 0 220 132" aria-hidden="true">'+arcs+scale+marker+needle+'<text class="bfg-gauge-value" x="110" y="124">'+txt+'</text></svg>')+'<small>'+esc(target)+'</small><small>'+esc(v===null?'داده ناکافی':messages[state])+'</small></section>';
 }).join('');
 const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleDateString('fa-IR',{timeZone:'Asia/Tehran'}):null;
 const start=date(raw?.period?.start),end=date(raw?.period?.end);
 return '<div class="bfg-audit-gauges" dir="rtl">'+cards+'</div><p class="bfg-audit-note">'+(raw?.status==='not_published'?'انتشار عمومی شاخص‌ها فعال نیست':start&&end?'بازه گزارش: '+esc(start)+' تا قبل از '+esc(end)+'؛ سلامت تجهیزات بر اساس ارزیابی معتبر در پایان دوره.':'شواهد معتبر در دسترس نیست')+'</p>';
}
function auditEvidenceHTML(raw){
 const e=raw?.evidence;if(!e)return '<p>شواهد قابل بازخوانی نیست.</p>';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const groups=[['تجهیزات مبنا','rootIds'],['رخدادهای تأییدشده','failureIds'],['ارزیابی سلامت','healthIds'],['نوبت‌های PM سررسید','pmDueIds'],['نوبت‌های تکمیل‌شده','pmCompletedIds'],['نوبت‌های لغوشده','cancelledPmIds'],['دوره‌های کارکرد','periodIds']];
 return '<details><summary>شواهد محاسبه و شناسه رکوردها — ویژه ممیزی</summary><p>مرجع تصویب: '+esc(e.policyRef||'ثبت نشده')+' | مرجع پوشش: '+esc(e.coverageRef||'ثبت نشده')+'</p><p>پوشش خرابی: '+(e.coverage?'کامل':'تأیید نشده')+' | سلامت تجهیزات: '+(e.healthValid?'کامل':'ناکافی')+' | پوشش PM: '+(e.pmComplete?'تأیید شده':'تأیید نشده')+' | مدت تعمیر: '+(e.repairComplete?'کامل':'ناکافی')+'</p>'+groups.map(([label,key])=>{const ids=Array.isArray(e[key])?e[key]:[];return '<details><summary>'+esc(label)+' ('+ids.length+')</summary><div style="overflow-wrap:anywhere;max-height:180px;overflow:auto" dir="ltr">'+ids.map(esc).join('<br>')+'</div></details>';}).join('')+'</details>';
}
const MODE_KEY="bfg.login.appearance.v1";
function readMode(storage){
 try{return storage?.getItem(MODE_KEY)==='classic'?'classic':'gauge';}catch(_){return 'gauge';}
}
function saveMode(storage,mode){
 if(!['classic','gauge'].includes(mode))return false;
 try{storage.setItem(MODE_KEY,mode);return true;}catch(_){return false;}
}
function install(win){
 const doc=win.document,login=doc.getElementById('loginPage');if(!login)return;
 const hosts=[doc.getElementById('bfgOrgHealthLogin'),doc.getElementById('bfgOrgHealthMobile')].filter(Boolean);
 let storage;try{storage=win.localStorage;}catch(_){}
 let mode=readMode(storage),sequence=0;
 const paint=raw=>{for(const h of hosts)h.innerHTML=gaugesHTML(raw,mode);};
 const visible=()=>login.style.display!=='none'&&!login.hidden;
 async function load(){
   const request=++sequence;if(!visible())return;
   paint(null);
   try{const r=await win.fetch('/api/public/organization-gauges',{method:'GET',cache:'no-store',credentials:'omit'});if(!r.ok)throw Error('UNAVAILABLE');const x=await r.json();if(request===sequence&&visible())paint(x);}catch(_){if(request===sequence&&visible())paint(null);}
 }
 function sync(){
   login.dataset.bfgLoginAppearance=mode;
   for(const select of doc.querySelectorAll('[data-login-appearance]'))select.value=mode;
   if(visible())load();else sequence++;
 }
 function setMode(next){if(!['gauge','classic'].includes(next))return false;mode=next;const persisted=saveMode(storage,mode);sync();return persisted;}
 // Delegated listener works for dynamically rendered dashboard controls and login selector.
 doc.addEventListener('change',ev=>{const target=ev.target;if(!target?.matches?.('[data-login-appearance]'))return;const persisted=setMode(target.value);const msg=target.parentElement?.querySelector('[data-login-appearance-status]');if(msg)msg.textContent=persisted?'ذخیره شد؛ در ورود بعدی اعمال می‌شود.':'در این نشست اعمال شد؛ مرورگر اجازه ذخیره دائمی نداد.';});
 win.addEventListener('storage',ev=>{if(ev.key===MODE_KEY){mode=readMode(storage);sync();}});
 win.BFGLoginAppearance={getMode:()=>mode,setMode};
 sync();
 if(win.MutationObserver){let shown=visible();new win.MutationObserver(()=>{const next=visible();if(next&&!shown)sync();if(!next&&shown)sequence++;shown=next;}).observe(login,{attributes:true,attributeFilter:['style','hidden']});}
}
return {normalize,markup,mount,install,gaugeMarkup,readMode,saveMode,gaugesHTML,auditEvidenceHTML};});
