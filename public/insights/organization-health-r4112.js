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
function install(win){
 const host=win.document.getElementById('bfgOrgHealthLogin');
 if(!host)return;
 const load=()=>mount(host,async()=>{const r=await win.fetch('/api/public/organization-health',{method:'GET',cache:'no-store',credentials:'omit'});if(!r.ok)throw Error('UNAVAILABLE');return r.json();});
 load();
 // Refresh when logout exposes the existing login screen again; never persist metrics locally.
 const login=win.document.getElementById('loginPage');if(login&&win.MutationObserver){let shown=login.style.display!=='none';new win.MutationObserver(()=>{const next=login.style.display!=='none';if(next&&!shown)load();shown=next;}).observe(login,{attributes:true,attributeFilter:['style','hidden']});}
}
return {normalize,markup,mount,install};});
