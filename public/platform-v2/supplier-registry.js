/* Access Supplier Registry R4: authenticated admin-only UI; never writes to local storage. */
(function(root){
  'use strict';
  const kindLabels={unclassified:'نیازمند طبقه‌بندی',goods:'تأمین‌کننده کالا',service:'پیمانکار خدماتی',both:'کالا و خدمات',placeholder:'متفرقه / غیرمستقل'};
  const stateLabels={pending_review:'نیازمند بررسی',verified:'تأییدشده',confirmed:'ارتباط تأییدشده',rejected:'رد شده'};
  const matchLabels={unique_active:'تطبیق یکتای فعال',inactive_or_archived:'غیرفعال یا بایگانی',invalid_code:'کد نامعتبر',no_match:'فاقد تطبیق',ambiguous:'تطبیق چندگانه',needs_rematch:'نیازمند تطبیق مجدد'};
  const tableLabels={supplier:'شناسنامه منبع',WorkingField:'زمینه‌های تخصصی',SupplierFiledWorking:'ارتباط تخصص',RepresentativeSupplier:'نمایندگان',Tel:'شماره تماس','equipment supplier':'ارتباط تجهیز','Spare part supplier':'ارتباط قطعه',FailureSupplierTa:'سابقه خدمات',Failure:'سابقه خرابی منبع'};
  const allowed=()=>root.BFGBackend?.user?.role==='admin'&&typeof root.bfgApi==='function';
  let dialog=null,main=null,status=null,context=null,epoch=0;
  function el(tag,txt,cls){const node=document.createElement(tag);if(txt!==undefined&&txt!==null)node.textContent=String(txt);if(cls)node.className=cls;return node;}
  function add(parent,...children){children.forEach(child=>{if(child)parent.append(child);});return parent;}
  function button(txt,action,cls='btn btn-sm btn-ghost'){const b=el('button',txt,cls);b.type='button';b.addEventListener('click',action);return b;}
  function field(label,control){return add(el('label',null,'sr-field'),el('span',label),control);}
  function input(value,max=300){const v=el('input');v.value=value??'';v.maxLength=max;return v;}
  function area(value,max=4000){const v=el('textarea');v.value=value??'';v.maxLength=max;v.rows=2;return v;}
  function select(options,value){const s=el('select');Object.entries(options).forEach(([key,label])=>{const o=el('option',label);o.value=key;s.append(o);});s.value=value;return s;}
  function table(headers){const t=el('table',null,'sr-table'),thead=el('thead'),tr=el('tr'),body=el('tbody');headers.forEach(h=>tr.append(el('th',h)));add(t,add(thead,tr),body);return{node:add(el('div',null,'sr-scroll'),t),body};}
  function row(body,...values){const tr=el('tr');values.forEach(v=>{const td=el('td');if(v instanceof Node)td.append(v);else td.textContent=v===null||v===undefined||v===''?'—':String(v);tr.append(td);});body.append(tr);return tr;}
  function message(txt,error=false){if(!status)return;status.textContent=txt;status.className='sr-status'+(error?' sr-error':'');}
  function errorText(error){const c=error?.payload?.error||error?.message||'';return ({VERSION_CONFLICT:'اطلاعات تغییر کرده است؛ صفحه را دوباره باز کنید.',LINK_NOT_CONFIRMABLE:'این ارتباط قابل تأیید خودکار نیست.',CLASSIFICATION_REQUIRED:'ابتدا نوع تأمین‌کننده را تعیین کنید.',LINKED_CONTRACTOR_REQUIRES_SERVICE_KIND:'پیمانکار ثبت‌شده باید نوع خدماتی یا کالا و خدمات داشته باشد.',SUPPLIER_REGISTRY_FAILED:'دریافت اطلاعات از دیتابیس ناموفق بود. نصب ماژول را کنترل کنید.',SUPPLIER_ADMIN_REQUIRED:'دسترسی مدیر سیستم الزامی است.'})[c]||('عملیات انجام نشد: '+c);}
  function active(token){return allowed()&&dialog?.open&&token===epoch;}
  async function api(path,options){if(!allowed())throw Error('SUPPLIER_ADMIN_REQUIRED');return root.bfgApi('/api/suppliers'+path,options);}
  async function run(work){try{await work();}catch(e){if(dialog?.open)message(errorText(e),true);}}
  function rawDetails(title,value){const d=el('details',null,'sr-evidence');add(d,el('summary',title),el('pre',JSON.stringify(value,null,2)));return d;}
  function close(){if(dialog?.open)dialog.close();}
  function buildDialog(){
    if(dialog?.isConnected)return;
    dialog=el('dialog',null,'bfg-supplier-dialog');dialog.setAttribute('dir','rtl');dialog.setAttribute('aria-label','بانک پیمانکاران و تأمین‌کنندگان');
    const header=el('header',null,'sr-header');add(header,el('h2','بانک پیمانکاران و تأمین‌کنندگان'),button('بستن ×',close));
    status=el('div',null,'sr-status');status.setAttribute('role','status');main=el('main');add(dialog,header,status,main);document.body.append(dialog);
    dialog.addEventListener('close',()=>{epoch++;main.replaceChildren();message('');context=null;});
  }
  async function open(opts={}){if(!allowed())return;buildDialog();context={equipmentId:opts.equipmentId||null};if(!dialog.open)dialog.showModal();return run(loadList);}
  async function loadList(){
    const token=++epoch;message('در حال دریافت داده از سرور…');main.replaceChildren();
    const p=context?.equipmentId?'?equipmentId='+encodeURIComponent(context.equipmentId):'';
    const result=await api(p);if(!active(token))return;
    const records=result.data||[],links=result.links||[],source=result.sourceCounts||[];
    message(context?.equipmentId?'نمایش ارتباط‌های پیشنهادی مربوط به تجهیز؛ تأیید ارتباط فقط با بررسی مدیر.':'اطلاعات منبع Access؛ هیچ سابقه تعمیراتی به دستورکار یا KPI رسمی تبدیل نشده است.');
    const metrics=el('div',null,'sr-metrics');
    for(const [label,val] of [['شناسنامه',records.length],['پیمانکاران متصل',records.filter(r=>r.contractor_id).length],['ارتباط‌های دارای تطبیق فعال',links.filter(r=>r.match_state==='unique_active').reduce((n,r)=>n+Number(r.count),0)],['ارتباط‌های تأییدشده معتبر',links.filter(r=>r.match_state==='unique_active'&&r.review_state==='confirmed').reduce((n,r)=>n+Number(r.count),0)]])add(metrics,add(el('div',null,'sr-metric'),el('small',label),el('strong',val)));
    main.append(metrics);
    const bar=el('div',null,'sr-toolbar');const query=input('',300);query.placeholder='جست‌وجوی کد، نام، تخصص یا نام پیمانکار';query.setAttribute('aria-label','جست‌وجوی تأمین‌کننده');const kind=select({'':'همه گروه‌ها',...kindLabels},'');kind.setAttribute('aria-label','نوع تأمین‌کننده');
    add(bar,query,kind,button('تازه‌سازی',()=>run(loadList)),button('سوابق فاقد انتساب',()=>run(loadUnassigned)));
    if(context?.equipmentId)bar.append(button('همه تأمین‌کنندگان',()=>{context.equipmentId=null;run(loadList);}));
    main.append(bar);
    const t=table(['کد Access','نام مجموعه','نوع فعالیت','پیمانکار موجود','وضعیت شناسنامه','ارتباط معتبر / کل','عملیات']);main.append(t.node);
    function draw(){t.body.replaceChildren();const q=query.value.trim().toLocaleLowerCase('fa');const filtered=records.filter(r=>(!kind.value||r.kind===kind.value)&&(!q||[r.code,r.name,r.specialty,r.contractor_name].some(v=>String(v||'').toLocaleLowerCase('fa').includes(q))));for(const r of filtered){const rel=links.filter(l=>l.supplier_code===r.code);const n=rel.reduce((s,l)=>s+Number(l.count),0),valid=rel.filter(l=>l.match_state==='unique_active'&&l.review_state==='confirmed').reduce((s,l)=>s+Number(l.count),0);row(t.body,r.code,r.name,kindLabels[r.kind]||r.kind,r.contractor_name,stateLabels[r.review_state]||r.review_state,valid+' / '+n,button('مشاهده و بررسی',()=>run(()=>loadDetail(r.code))));}if(!filtered.length){const tr=row(t.body,'نتیجه‌ای یافت نشد.');tr.firstChild.colSpan=7;}}
    query.addEventListener('input',draw);kind.addEventListener('change',draw);draw();
    if(!context?.equipmentId)main.append(rawDetails('تعداد ردیف‌های منبع برای ممیزی',source.map(s=>({[tableLabels[s.source_table]||s.source_table]:s.count}))));
  }
  async function loadDetail(code){
    const token=++epoch;message('در حال دریافت شناسنامه…');main.replaceChildren();const result=await api('/'+encodeURIComponent(code));if(!active(token))return;
    const r=result.data,links=result.links||[],source=result.source||[];message('تغییرات فقط در بانک جدید ثبت می‌شوند؛ شناسنامه اصلی Access بدون تغییر حفظ می‌شود.');
    main.append(add(el('div',null,'sr-toolbar'),button('بازگشت به فهرست',()=>run(loadList)),el('h3',r.code+' — '+r.name)));
    const form=el('form',null,'sr-card');const fields=el('div',null,'sr-form');
    const name=input(r.name),specialty=area(r.specialty,2000),notes=area(r.notes),contact=input(r.contact_name),phone=input(r.phone,100),city=input(r.city),address=area(r.address,1000),email=input(r.email,300);
    name.required=true;const kinds=r.code==='30'?{placeholder:kindLabels.placeholder}:r.contractor_id?{service:kindLabels.service,both:kindLabels.both}:Object.fromEntries(Object.entries(kindLabels).filter(([k])=>k!=='placeholder'));
    const kind=select(kinds,r.kind),review=select({pending_review:stateLabels.pending_review,verified:stateLabels.verified},r.review_state);
    add(fields,field('نام مجموعه',name),field('نوع فعالیت',kind),field('وضعیت بررسی شناسنامه',review),field('زمینه تخصصی',specialty),field('نماینده اصلی (از منبع، نیازمند بررسی)',contact),field('شماره تماس',phone),field('شهر',city),field('نشانی',address),field('ایمیل',email),field('یادداشت بررسی',notes));
    const save=el('button','ثبت تغییرات','btn btn-primary');save.type='submit';add(form,el('h3','شناسنامه و اطلاعات تماس'),el('p',r.contractor_id?'پیمانکار مرتبط: '+(r.contractor_name||r.contractor_id):'پیمانکار عملیاتی مرتبط ثبت نشده است.'),fields,save);
    form.addEventListener('submit',e=>{e.preventDefault();save.disabled=true;run(async()=>{try{await api('/'+encodeURIComponent(code),{method:'PATCH',body:JSON.stringify({name:name.value,kind:kind.value,reviewState:review.value,specialty:specialty.value,notes:notes.value,contactName:contact.value,phone:phone.value,city:city.value,address:address.value,email:email.value,rowVersion:Number(r.row_version)})});if(active(token)){await loadDetail(code);message('شناسنامه با ثبت ردپای تغییرات ذخیره شد.');}}finally{save.disabled=false;}});});main.append(form);
    const linkCard=el('section',null,'sr-card');add(linkCard,el('h3','تجهیزات و قطعات تحت پوشش'),el('p','تطبیق کد، به‌تنهایی تأیید رابطه نیست. کدهای نامعتبر یا تجهیزات بایگانی‌شده قابل تأیید نیستند.'));
    const lt=table(['نوع','کد Access','مقصد فعلی','وضعیت تطبیق','ردیف‌های منبع','تصمیم بررسی','یادداشت و ثبت']);linkCard.append(lt.node);
    for(const l of links){const options={pending_review:stateLabels.pending_review,rejected:stateLabels.rejected};if(l.match_state==='unique_active'&&r.kind!=='placeholder')options.confirmed=stateLabels.confirmed;const current=Object.hasOwn(options,l.review_state)?l.review_state:'pending_review';const decision=select(options,current),note=area(l.notes),controls=el('div',null,'sr-inline');decision.setAttribute('aria-label','تصمیم برای '+l.source_target_code);note.setAttribute('aria-label','یادداشت ارتباط '+l.source_target_code);const b=button('ثبت',()=>{b.disabled=true;run(async()=>{try{await api('/links/'+encodeURIComponent(l.id),{method:'PATCH',body:JSON.stringify({reviewState:decision.value,notes:note.value,rowVersion:Number(l.row_version)})});if(active(token)){await loadDetail(code);message('تصمیم ارتباط ثبت شد.');}}finally{b.disabled=false;}});});add(controls,note,b);const target=el('div');target.append(el('span',l.target_name?`${l.target_code||''} — ${l.target_name}`:'—'));if(l.asset_id&&l.match_state==='unique_active'){const a=el('a',' پرونده تجهیز');a.href='/equipment/'+encodeURIComponent(l.asset_id);a.target='_blank';a.rel='noopener';target.append(a);}row(lt.body,l.target_kind==='equipment'?'تجهیز':'قطعه',l.source_target_code||'بدون کد',target,(matchLabels[l.match_state]||l.match_state)+(l.review_state==='confirmed'&&l.match_state!=='unique_active'?' — تأیید قبلی نامعتبر است':''),(l.source_keys||[]).join('، '),decision,controls);}
    if(!links.length){const tr=row(lt.body,'ارتباطی از Access ثبت نشده است.');tr.firstChild.colSpan=7;}
    main.append(linkCard);
    const contacts=source.filter(s=>['RepresentativeSupplier','Tel','SupplierFiledWorking'].includes(s.source_table)),services=source.filter(s=>s.source_table==='FailureSupplierTa');
    const history=el('section',null,'sr-card');add(history,el('h3','سوابق خدمات (منبع Access، تأیید نشده برای KPI)'),el('p','تاریخ و مبلغ دقیقاً از منبع؛ واحد مبلغ در فایل منبع تأیید نشده است.'));
    const ht=table(['شناسه منبع','شناسه خرابی','تاریخ شروع','شروع / پایان','مبلغ منبع','شرح ثبت‌شده']);history.append(ht.node);
    for(const s of services){const p=s.payload||{},f=s.historical_failure||{};row(ht.body,s.source_key,p.FailureID,p.DateStartwork,[p.timeStartWork,p.TimeFinishWork].filter(Boolean).join(' / '),p.SupplierCost,[f.discription,f.Repair].filter(Boolean).join(' — '));}
    if(!services.length){const tr=row(ht.body,'سابقه منتسب ثبت نشده است.');tr.firstChild.colSpan=6;}
    main.append(history,rawDetails('نمایندگان، شماره‌های تماس و تخصص‌های اصلی ('+contacts.length+')',contacts),rawDetails('شواهد کامل و دست‌نخورده Access ('+source.length+')',source));
  }
  async function loadUnassigned(){const token=++epoch;message('در حال دریافت سوابق فاقد انتساب…');main.replaceChildren();const r=await api('/unassigned');if(!active(token))return;message('این ردیف‌ها بدون انتساب معتبر حفظ شده‌اند و وارد سوابق عملیاتی نشده‌اند.');main.append(button('بازگشت به فهرست',()=>run(loadList)),rawDetails('سوابق فاقد انتساب ('+(r.data||[]).length+')',r.data||[]));main.querySelector('details').open=true;}
  function mountMenu(){const host=document.getElementById('sbMenu');if(!host||!allowed()||host.querySelector('[data-supplier-menu]'))return;const b=button('بانک تأمین‌کنندگان',()=>run(()=>open()),'sb-item');b.dataset.supplierMenu='1';const ic=el('span','📋','ic');b.prepend(ic);host.append(b);}
  if(typeof root.buildMenu==='function'){const original=root.buildMenu;root.buildMenu=function(...args){const result=original.apply(this,args);mountMenu();return result;};}
  document.addEventListener('click',event=>{const b=event.target?.closest?.('[data-supplier-asset]');if(b&&allowed()){event.preventDefault();run(()=>open({equipmentId:b.dataset.supplierAsset}));}});
  root.BFGSuppliers={allowed,open};mountMenu();
})(window);
