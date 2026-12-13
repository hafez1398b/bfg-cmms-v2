(function(root){'use strict';
let sequence=0;
async function ask(text){
 const input=document.getElementById('aiQ'),host=document.getElementById('aiAnswer');if(!input||!host)return;
 const q=String(text??input.value).trim();if(!q)return;input.value=q;
 const id=++sequence,lib=root.BFGMaintenanceReports;host.replaceChildren();
 if(!lib?.active()){host.textContent='گزارش زنده در این نشست در دسترس نیست؛ با حساب مدیر Backend وارد شوید. هیچ داده فرضی نمایش داده نمی‌شود.';return;}
 if(root.BFGFailureReview?.matches(q)){host.textContent='مرکز بازنگری و رهگیری خرابی از داده زنده باز می‌شود.';try{await root.BFGFailureReview.open(q);}catch(e){host.textContent='دریافت گزارش ناموفق: '+String(e.message);}return;}
 if(!lib.parse(q)){host.textContent='نوع گزارش شناخته نشد. از دکمه‌های گزارش استفاده کنید یا گفتگوی مستقل سلن را باز کنید. هیچ عددی حدس زده نمی‌شود.';return;}
 host.textContent='در حال دریافت داده از سرور…';
 try{const model=await lib.load(q);if(id!==sequence||!host.isConnected)return;host.replaceChildren();const pop=document.createElement('button');pop.type='button';pop.className='btn btn-sm btn-ghost';pop.textContent='نمایش در پنجره جداگانه';pop.onclick=()=>{try{lib.popup(model);}catch(e){host.textContent='نشست معتبر نیست؛ دوباره گزارش بگیرید.';}};const body=document.createElement('div');host.append(pop,body);lib.render(body,model);}
 catch(e){if(id===sequence&&host.isConnected)host.textContent='دریافت گزارش ناموفق بود. '+String(e?.payload?.error||e?.message||'REQUEST_FAILED');}
}
root.BFGReportCenter={ask};root.aiAsk=()=>ask();
})(window);
