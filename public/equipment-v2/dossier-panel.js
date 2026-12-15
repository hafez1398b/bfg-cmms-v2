'use strict';

(function(root){
  if(!root.customElements||root.customElements.get('bfg-dossier-panel'))return;
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const decisions={repair:'تعمیر',rebuild:'بازسازی',replace:'جایگزینی'};
  const lifecycleMoney={purchasePrice:'قیمت خرید',installationCost:'هزینهٔ نصب',productionLoss:'هزینهٔ توقف تولید',
    calibrationCost:'هزینهٔ کالیبراسیون',inspectionCost:'هزینهٔ بازرسی'};
  const labels={lifecycle:'هزینه و چرخهٔ عمر',documents:'آرشیو اسناد',measurement:'اندازه‌گیری و روند',calibration:'سوابق کالیبراسیون و بازرسی',risk:'ریسک و تحلیل FMEA'};
  const categories={manual:'دفترچه',catalog:'کاتالوگ',electrical:'نقشه برق',mechanical:'نقشه مکانیک',hydraulic:'نقشه هیدرولیک',
    pneumatic:'نقشه پنوماتیک',operation:'دستورالعمل بهره‌برداری',maintenance:'دستورالعمل تعمیر',safety:'ایمنی',standard:'استاندارد',
    certificate:'گواهی',nameplate:'پلاک',photo:'عکس تجهیز',other:'سایر'};
  const validities={unverified:'در انتظار بررسی',valid:'معتبر',obsolete:'منسوخ'};
  const results={passed:'قبول',failed:'رد',unverified:'تأیید نشده'};
  const riskStatus={open:'باز',mitigating:'در حال اصلاح',closed:'بسته'};
  const metrics=['دما','فشار','لرزش','صدا','جریان','ولتاژ','دور','نشتی','سطح روغن','وضعیت روانکاری','وضعیت ظاهری','خوردگی','وضعیت یاتاقان','وضعیت آب‌بندی'];
  const jalali=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{timeZone:'UTC',year:'numeric',month:'2-digit',day:'2-digit'});
  const todayFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'});
  const formatted=value=>value?jalali.format(new Date(String(value).slice(0,10)+'T00:00:00Z')):'—';
  const option=(value,label,selected)=>`<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(label)}</option>`;
  const choices=(values,selected)=>Object.entries(values).map(([value,label])=>option(value,label,selected)).join('');
  function field(key,label,value,{type='text',required=false,attrs=''}={}){
    return `<label class="eqv2-structure-field">${esc(label)}<input name="${key}" type="${type}" value="${esc(value)}" ${required?'required':''} ${attrs}></label>`;
  }
  const area=(key,label,value)=>`<label class="eqv2-structure-field">${esc(label)}<textarea name="${key}" rows="2">${esc(value)}</textarea></label>`;
  const select=(key,label,options)=>`<label class="eqv2-structure-field">${esc(label)}<select name="${key}">${options}</select></label>`;
  const errorText=error=>({
    CAL_TARGET_INVALID:'کد ابزار باید با گره انتخاب‌شده و رجیستری ابزار دقیق یکسان باشد.',
    CAL_MASTER_REQUIRED:'کد ابزار، کد مستر و توضیح تناسب دامنه و دقت الزامی است.',
    CAL_MASTER_INVALID:'مرجع مستر معتبر برای تاریخ آزمون یافت نشد یا دسترسی کافی نیست.',
    CAL_CERT_REQUIRED:'گواهی معتبر مربوط به همین ابزار، شماره گواهی و تاریخ اعتبار لازم است.',
    DOSSIER_DOCUMENT_VERSION_CONFLICT:'برای ثبت نسخهٔ جدید، آخرین نسخه را از فهرست انتخاب کنید.',
    DOSSIER_RECORD_VERSION_CONFLICT:'رکورد هم‌زمان تغییر کرده است. فهرست را تازه کنید.',
    DOSSIER_TARGET_INVALID:'جزء انتخاب‌شده در ساختار فعال تجهیز نیست.',
    DOSSIER_EVIDENCE_INVALID:'پیوست انتخاب‌شده با نوع رکورد سازگار نیست.',
    DOSSIER_MEASUREMENT_IN_RANGE:'برای اندازه‌گیری خارج از حدود مجاز می‌توان درخواست پیگیری ثبت کرد.',
    DOSSIER_LIMITS_INVALID:'حد پایین باید کوچک‌تر یا برابر حد بالا باشد.',
    DOSSIER_DATE_INVALID:'تاریخ شمسی معتبر وارد کنید.',
    DOSSIER_FIELDS_INVALID:'فیلدهای الزامی یا محدودهٔ مقادیر را بررسی کنید.',
    DOSSIER_DOCUMENT_NOT_FOUND:'سند پیدا نشد.',
    EQUIPMENT_PERMISSION_DENIED:'مجوز ثبت اطلاعات این بخش فعال نیست.',
    FILE_TOO_LARGE:'حجم فایل از حد مجاز بیشتر است.',
    FILE_TYPE_REJECTED:'نوع فایل یا محتوای آن مجاز نیست.',
    DANGEROUS_FILE_REJECTED:'این فایل قابل پذیرش نیست.',
    PERMISSION_DENIED:'مجوز دسترسی به این بخش را ندارید.'
  })[error.payload?.error||error.message]||'دریافت یا ذخیرهٔ اطلاعات پرونده انجام نشد.';
  const readFile=file=>new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onerror=reject;
    reader.onload=()=>resolve({name:file.name,base64:String(reader.result).split(',')[1]});
    reader.readAsDataURL(file);
  });

  class DossierPanel extends HTMLElement{
    connectedCallback(){this.load();}
    get kind(){return this.dataset.kind;}
    get base(){return '/api/equipment/'+encodeURIComponent(this.dataset.equipment)+'/dossier';}
    get endpoint(){return this.base+(['documents','lifecycle'].includes(this.kind)?'/'+this.kind:'/records/'+this.kind);}
    async load(){
      this.textContent='در حال دریافت اطلاعات پرونده…';
      try{
        const result=await root.bfgApi(this.endpoint);
        if(!this.isConnected)return;
        if(this.kind==='lifecycle'){this.renderLifecycle(result.data);return;}
        this.records=result.data.records;
        this.canEdit=result.data.canEdit;
        this.canRequest=result.data.canRequest;
        this.render();
      }catch(error){if(this.isConnected)this.textContent=errorText(error);}
    }
    renderLifecycle(data){
      const {details:d,canEdit,rowVersion}=data;
      const money=new Intl.NumberFormat('fa-IR');
      const lifespan=this.dataset.install;
      let elapsed=null;
      if(lifespan){
        const days=Date.now()-Date.parse(lifespan);
        if(Number.isFinite(days)&&days>=0)elapsed=money.format(Math.floor(days/86400000))+' روز';
      }
      const rows=[...Object.entries(lifecycleMoney).map(([key,label])=>[label,d[key]==null?null:money.format(d[key])+' ریال']),
        ['تاریخ خرید',formatted(d.purchaseDate)],['عمر مفید تخمینی',d.usefulLifeYears==null?null:money.format(d.usefulLifeYears)+' سال'],
        ['مدت بهره‌برداری',elapsed],['وضعیت اقتصادی',d.economicStatus],['تصمیم',decisions[d.decision]]];
      this.innerHTML=`<section class="eqv2-subsection"><div class="pm-toolbar"><h3>${labels.lifecycle}</h3>
        ${canEdit?'<button type="button" class="btn btn-sm btn-ghost" data-edit-lifecycle>ویرایش چرخهٔ عمر</button>':''}</div>
        <dl>${rows.map(([label,value])=>`<dt>${label}</dt><dd>${esc(value??'ثبت نشده')}</dd>`).join('')}</dl></section>`;
      this.querySelector('[data-edit-lifecycle]')?.addEventListener('click',()=>{
        const fields=Object.entries({...lifecycleMoney,usefulLifeYears:'عمر مفید تخمینی (سال)'})
          .map(([key,label])=>field(key,label+(key==='usefulLifeYears'?'':' (ریال)'),d[key],{type:'number',attrs:'min="0" step="any"'})).join('');
        root.modal(root.mhead(labels.lifecycle)+`<form class="m-body" id="eqv2LifecycleEditor"><div class="eqv2-structure-form">
          ${fields}${field('purchaseDate','تاریخ خرید (شمسی)',d.purchaseDate?formatted(d.purchaseDate):'')}
          ${field('economicStatus','وضعیت اقتصادی',d.economicStatus)}
          ${select('decision','تصمیم',option('','ثبت نشده')+choices(decisions,d.decision))}</div>
          <p role="alert"></p><button type="submit" class="btn btn-primary">ذخیره</button> <button type="button" class="btn btn-ghost" data-close>انصراف</button>
        </form>`,true);
        const form=document.getElementById('eqv2LifecycleEditor');
        form.querySelector('[data-close]').addEventListener('click',()=>root.closeModal());
        form.addEventListener('submit',async event=>{
          event.preventDefault();
          const submit=form.querySelector('[type="submit"]');submit.disabled=true;
          try{
            const input=Object.fromEntries(new FormData(form));input.rowVersion=rowVersion;
            for(const key of [...Object.keys(lifecycleMoney),'usefulLifeYears'])input[key]=input[key]===''?null:Number(input[key]);
            if(input.purchaseDate){
              input.purchaseDate=root.BFGMaintenance.pmUi.parseJalali(input.purchaseDate);
              if(!input.purchaseDate)throw new Error('DOSSIER_DATE_INVALID');
            }
            await root.bfgApi(this.endpoint,{method:'PATCH',body:JSON.stringify(input)});
            if(form.isConnected)root.closeModal();
            if(this.isConnected)await this.load();
          }catch(error){form.querySelector('[role="alert"]').textContent=errorText(error);}
          finally{submit.disabled=false;}
        });
      });
    }
    download(id,label='دانلود'){
      return `<a class="btn btn-sm btn-ghost" href="${this.base}/documents/${esc(encodeURIComponent(id))}/download">${esc(label)}</a>`;
    }
    render(){
      this.innerHTML=`<section class="eqv2-subsection eqv2-dossier-operations"><div class="pm-toolbar">
        <h3>${labels[this.kind]}</h3>${this.canEdit?'<button type="button" class="btn btn-sm btn-primary" data-new>ثبت جدید</button>':''}
        <button type="button" class="btn btn-sm btn-ghost" data-refresh>تازه‌سازی</button></div>
        ${this.kind==='documents'?'<label>جستجوی سند <input type="search" data-filter placeholder="عنوان، شماره، دسته یا فایل"></label>':''}
        <div data-records></div></section>`;
      this.querySelector('[data-new]')?.addEventListener('click',()=>this.editor());
      this.querySelector('[data-refresh]').addEventListener('click',()=>this.load());
      this.querySelector('[data-filter]')?.addEventListener('input',event=>this.paint(event.target.value));
      this.paint();
    }
    paint(filter=''){
      const target=this.querySelector('[data-records]');
      const query=filter.trim().toLocaleLowerCase('fa');
      const items=this.records.filter(item=>this.kind!=='documents'||[item.title,item.code,item.original_name,categories[item.category],item.target_name]
        .some(value=>String(value||'').toLocaleLowerCase('fa').includes(query)));
      target.innerHTML=items.length?`<div class="eqv2-record-list">${items.map(item=>this.card(item)).join('')}</div>`:'<p class="muted">رکوردی در این بخش ثبت نشده است.</p>';
      if(this.kind==='measurement'&&items.length){
        const series=new Map();
        for(const item of items){
          const key=JSON.stringify([item.target_id,item.details.metric,item.details.unit]);
          if(!series.has(key))series.set(key,[]);
          series.get(key).push(item);
        }
        const groups=[...series.values()];
        target.insertAdjacentHTML('afterbegin',`<label>روند پارامتر <select data-trend-series>${groups.map((group,index)=>{
          const first=group[0];
          return option(String(index),[first.details.metric,first.details.unit,first.target_name||'خود تجهیز'].join(' · '));
        }).join('')}</select></label><div data-trend></div>`);
        const input=target.querySelector('[data-trend-series]'),trend=target.querySelector('[data-trend]');
        const plot=()=>{trend.innerHTML=this.trend(groups[Number(input.value)]);};
        input.addEventListener('change',plot);plot();
      }
      if(this.kind==='calibration'&&items.length)target.insertAdjacentHTML('afterbegin',this.calibrationSummary(items));
      target.querySelectorAll('[data-request]').forEach(button=>button.addEventListener('click',()=>this.request(button)));
      target.querySelectorAll('[data-edit]').forEach(button=>button.addEventListener('click',()=>{
        const record=this.records.find(item=>item.id===button.dataset.edit);
        if(record)this.editor(record);
      }));
    }
    async request(button){
      if(!root.confirm('درخواست تعمیر برای این اندازه‌گیری ثبت شود؟'))return;
      button.disabled=true;
      try{
        const result=await root.bfgApi(this.endpoint+'/'+encodeURIComponent(button.dataset.request)+'/request',{method:'POST',body:'{}'});
        root.toast('درخواست '+result.data.no+' ثبت شد.');
        if(this.isConnected)await this.load();
      }catch(error){root.toast(errorText(error),1);}
      finally{button.disabled=false;}
    }
    calibrationSummary(items){
      const current=new Map();
      for(const item of items){
        const d=item.details,key=JSON.stringify([item.target_id,d.checkType,d.code||d.serial||d.title]);
        if(!current.has(key))current.set(key,item);
      }
      let valid=0,expired=0,needsReview=0,due=0;
      for(const {details} of current.values()){
        const today=todayFormat.format(new Date());
        if(details.nextDue&&details.nextDue<=today)due++;
        if(details.result==='passed'&&details.validUntil&&details.validUntil<today)expired++;
        else if(details.result==='passed'&&details.validUntil)valid++;
        else needsReview++;
      }
      return `<p class="muted">آخرین رکورد هر ابزار یا بازرسی · معتبر ${valid} · منقضی ${expired} · سررسیدشده ${due} · نیاز به بررسی ${needsReview}</p>`;
    }
    trend(items){
      const latest=items[0];
      const values=items.slice(0,20).reverse();
      if(values.length<2)return '<p class="muted">برای رسم روند حداقل دو اندازه‌گیری لازم است.</p>';
      const nums=values.map(item=>item.details.value);
      const min=Math.min(...nums),max=Math.max(...nums);
      const points=nums.map((value,index)=>[15+290*index/(nums.length-1),90-75*(value-min)/(max-min||1)]);
      return `<figure><figcaption>${esc(latest.details.metric)} · ${esc(latest.details.unit)} · ${values.length} اندازه‌گیری اخیر</figcaption>
        <svg class="eqv2-dossier-trend" viewBox="0 0 320 105" role="img" aria-label="نمودار روند اندازه‌گیری">
          <polyline points="${points.map(point=>point.join(',')).join(' ')}" fill="none" stroke="currentColor" stroke-width="2"></polyline>
          ${points.map(([x,y],index)=>`<circle cx="${x}" cy="${y}" r="3" fill="currentColor"><title>${esc(formatted(values[index].recorded_at))} · ${nums[index]}</title></circle>`).join('')}</svg></figure>`;
    }
    card(item){
      if(this.kind==='documents'){
        const latest=this.records.find(record=>record.code===item.code)?.id===item.id;
        return `<article><div><b>${esc(item.title)} · ${esc(item.code)}</b><span>نسخهٔ ${item.version} · ${esc(validities[item.validity])}</span></div>
          <p>${[categories[item.category],item.target_name,item.original_name,item.author,formatted(item.created_at)].filter(Boolean).map(esc).join(' · ')}</p>
          ${item.description?`<p>${esc(item.description)}</p>`:''}
          ${this.download(item.id)} ${latest&&this.canEdit?`<button class="btn btn-sm btn-ghost" data-edit="${esc(item.id)}">نسخهٔ جدید</button>`:''}</article>`;
      }
      const d=item.details;
      const detail=kindDetails[this.kind](d,item);
      return `<article><div><b>${esc(d.title||d.metric)}</b><span>${esc(formatted(item.recorded_at))}</span></div>
        ${detail.map(([label,value])=>value==null||value===''?'':`<p><b>${esc(label)}</b> ${esc(value)}</p>`).join('')}
        <p class="muted">${[item.target_name||'خود تجهیز',item.author].filter(Boolean).map(esc).join(' · ')}</p>
        ${item.evidence_id?this.download(item.evidence_id,item.evidence_title||'پیوست'):''}
        ${this.kind==='measurement'&&this.canRequest&&d.status==='outside_limits'&&!d.requestId?`<button class="btn btn-sm btn-ghost" data-request="${esc(item.id)}">ثبت درخواست پیگیری</button>`:''}
        ${this.kind==='risk'&&this.canEdit?`<button class="btn btn-sm btn-ghost" data-edit="${esc(item.id)}">ویرایش ریسک</button>`:''}</article>`;
    }

    async editor(existing){
      const kind=this.kind;
      try{
        const [tree,evidence,directory]=await Promise.all([
          root.bfgApi('/api/equipment/'+encodeURIComponent(this.dataset.equipment)+'/structure?depth=3').catch(()=>({data:{nodes:[]}})),
          kind==='documents'?null:root.bfgApi(this.base+'/documents'),
          kind==='risk'?root.bfgApi('/api/users/directory').catch(()=>({data:[]})):null
        ]);
        if(!this.isConnected)return;
        const targets=[];
        const collect=(nodes,depth)=>nodes.forEach(node=>{
          if(node.archived||node.validRelation===false)return;
          targets.push([node.id,'ـ '.repeat(depth)+(node.code?node.code+' — ':'')+node.name]);
          collect(node.children||[],depth+1);
        });
        collect(tree.data.nodes||[],0);
        if(existing?.target_id&&!targets.some(([id])=>id===existing.target_id))targets.push([existing.target_id,existing.target_name||'جزء ثبت‌شده']);
        const targetOptions=option('','خود تجهیز',existing?.target_id||this.dataset.target||'')+targets.map(([id,name])=>option(id,name,existing?.target_id||this.dataset.target)).join('');
        const d=existing?.details||{code:this.dataset.instrumentCode||'' ,title:this.dataset.instrumentName||'',method:this.dataset.instrumentCode?'external':null};
        const dateValue=formatted(existing?.recorded_at||todayFormat.format(new Date()));
        const evidenceOptions=option('','بدون پیوست',existing?.evidence_id||'')+(evidence?.data.records||[])
          .filter(item=>kind==='calibration'?item.category==='certificate':kind==='measurement'?item.media_type?.startsWith('image/'):true)
          .map(item=>option(item.id,item.title+' · نسخهٔ '+item.version,existing?.evidence_id)).join('');
        const fields=kind==='documents'?documentForm(existing):recordForm(kind,d,dateValue,directory?.data||[]);
        root.modal(root.mhead(labels[kind])+`<form id="eqv2DossierEditor" class="m-body" dir="rtl">
          <div class="eqv2-structure-form">${select('targetId','بخش مرتبط',targetOptions)}${fields}
            ${kind==='documents'?'':select('evidenceId','پیوست از آرشیو اسناد',evidenceOptions)}</div>
          <p role="alert"></p><div class="pm-toolbar"><button type="submit" class="btn btn-primary">ذخیره</button>
            <button type="button" class="btn btn-ghost" data-close>انصراف</button></div></form>`,true);
        const form=document.getElementById('eqv2DossierEditor');
        form.querySelector('[data-close]').addEventListener('click',()=>root.closeModal());
        form.addEventListener('submit',event=>{
          event.preventDefault();void this.submit(form,existing);
        });
      }catch(error){root.toast(errorText(error),1);}
    }
    async submit(form,existing){
      const button=form.querySelector('[type="submit"]');
      const alert=form.querySelector('[role="alert"]');
      alert.textContent='';button.disabled=true;
      try{
        const input=Object.fromEntries(new FormData(form));
        if(this.kind==='documents'){
          if(input.file.size>12*1024*1024)throw new Error('FILE_TOO_LARGE');
          if(input.file.name.toLowerCase().endsWith('.md')&&input.file.size>8*1024*1024)throw new Error('FILE_TOO_LARGE');
          input.file=await readFile(input.file);
          input.previousId=existing?.id||null;
        }else{
          for(const key of ['date','nextDue','validUntil'])if(input[key]){
            input[key]=root.BFGMaintenance?.pmUi?.parseJalali(input[key]);
            if(!input[key])throw new Error('DOSSIER_DATE_INVALID');
          }
          for(const key of ['value','min','max','severity','frequency','detectability'])if(key in input)input[key]=input[key]===''?null:Number(input[key]);
          if(existing)input.rowVersion=existing.row_version;
        }
        const edit=this.kind==='risk'&&existing;
        await root.bfgApi(this.endpoint+(edit?'/'+encodeURIComponent(existing.id):''),{method:edit?'PATCH':'POST',body:JSON.stringify(input)});
        if(form.isConnected)root.closeModal();
        if(this.isConnected)await this.load();
      }catch(error){alert.textContent=errorText(error);}
      finally{button.disabled=false;}
    }
  }
  const kindDetails={
    measurement:d=>[['ساعت ثبت (تهران)',d.time],['درخواست پیگیری',d.requestNo],['مقدار',d.value+' '+d.unit],['بازهٔ مجاز',[d.min,d.max].map(value=>value??'—').join(' تا ')],
      ['وضعیت',({outside_limits:'خارج از حدود',within_limits:'در حدود',unclassified:'حد هشدار ثبت نشده'})[d.status]],['توضیح',d.notes]],
    calibration:d=>[['نوع',d.checkType==='calibration'?'کالیبراسیون':'بازرسی ایمنی'],['کد / سریال',[d.code,d.serial].filter(Boolean).join(' / ')],
      ['روش',d.method==='internal'?'داخلی':d.method==='external'?'خارجی':'ثبت نشده'],['مستر',d.masterCode],['نتیجه',results[d.result]],['گواهی',d.certificateNo],['شرکت',d.provider],['استاندارد',d.standard],
      ['موعد بعدی',formatted(d.nextDue)],['اعتبار تا',formatted(d.validUntil)],['توضیح',d.notes]],
    risk:(d,item)=>[['امتیاز FMEA',d.score],['شدت / وقوع / تشخیص',[d.severity,d.frequency,d.detectability].join(' / ')],
      ['علت',d.cause],['اثر',d.effect],['پیامد تولید',d.productionImpact],['پیامد ایمنی',d.safetyImpact],['پیامد محیطی',d.environmentalImpact],
      ['کنترل فعلی',d.control],['اقدام اصلاحی',d.action],['فرصت',d.opportunity],['مسئول',item.owner_name],['وضعیت',riskStatus[d.status]]]
  };

  function documentForm(d){
    return field('code','شماره سند',d?.code,{required:true,attrs:d?'readonly':''})+
      field('title','عنوان',d?.title,{required:true})+
      select('category','نوع سند',choices(categories,d?.category))+
      select('validity','وضعیت اعتبار',choices(validities,d?.validity))+
      area('description','توضیحات',d?.description)+
      field('file','فایل',null,{type:'file',required:true,attrs:'accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.docx,.xlsx,.txt,.csv,.md"'});
  }

  function recordForm(kind,d,dateValue,directory){
    const required={required:true};
    const num=(key,label,needed=false,attrs='step="any"')=>field(key,label,d[key],{type:'number',required:needed,attrs});
    const dateField=field('date','تاریخ ثبت واقعه (شمسی)',dateValue,required);
    if(kind==='measurement')return dateField+field('time','ساعت اندازه‌گیری (تهران)',d.time,{type:'time'})+field('metric','پارامتر',d.metric,{...required,attrs:'list="dossierMetrics"'})+
      '<datalist id="dossierMetrics">'+metrics.map(metric=>option(metric,metric)).join('')+'</datalist>'+
      field('unit','واحد',d.unit,required)+num('value','مقدار اندازه‌گیری',true)+num('min','حد پایین')+num('max','حد بالا')+area('notes','توضیحات',d.notes);
    if(kind==='calibration')return dateField+field('title','نام ابزار / بازرسی',d.title,required)+
      select('checkType','نوع',choices({calibration:'کالیبراسیون',inspection:'بازرسی ایمنی'},d.checkType))+
      Object.entries({code:'کد',manufacturer:'سازنده',model:'مدل',serial:'سریال',range:'محدوده',accuracy:'دقت',unit:'واحد',
        standard:'استاندارد مرجع',provider:'شرکت کالیبراسیون',certificateNo:'شماره گواهی'}).map(([key,label])=>field(key,label,d[key])).join('')+
      field('validUntil','تاریخ اعتبار (شمسی)',d.validUntil?formatted(d.validUntil):'')+field('nextDue','موعد بعدی (شمسی)',d.nextDue?formatted(d.nextDue):'')+
      select('method','روش کالیبراسیون',option('','ثبت نشده')+choices({external:'خارجی',internal:'داخلی'},d.method))+field('masterCode','کد مستر برای کالیبراسیون داخلی',d.masterCode)+
      select('result','نتیجه',choices(results,d.result||'unverified'))+area('notes','توضیحات / تناسب دامنه و دقت مستر',d.notes);
    const people=option('','بدون تخصیص',d.ownerId||'')+directory.map(person=>option(person.id,person.name,d.ownerId)).join('');
    return dateField+field('title','حالت خرابی',d.title,required)+
      Object.entries({cause:'علت',effect:'اثر',productionImpact:'پیامد تولید',safetyImpact:'پیامد ایمنی',
        environmentalImpact:'پیامد زیست‌محیطی',control:'کنترل فعلی',action:'اقدام اصلاحی',opportunity:'فرصت بهبود'})
        .map(([key,label])=>area(key,label,d[key])).join('')+
      [['severity','شدت'],['frequency','وقوع'],['detectability','قابلیت تشخیص']].map(([key,label])=>num(key,label,true,'min="1" max="10" step="1"')).join('')+
      select('ownerId','مسئول پیگیری',people)+select('status','وضعیت',choices(riskStatus,d.status));
  }
  root.customElements.define('bfg-dossier-panel',DossierPanel);
})(window);

/* R4.10: authenticated read-only printable audit dossier. Existing QR passport unchanged. */
(function(root){
  'use strict';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const show=v=>v===null||v===undefined||v===''?'ثبت نشده':typeof v==='number'?v.toLocaleString('fa-IR',{maximumFractionDigits:2}):typeof v==='boolean'?(v?'بله':'خیر'):String(v);
  const date=v=>{if(!v)return 'ثبت نشده';const d=new Date(v);return Number.isFinite(+d)?new Intl.DateTimeFormat('fa-IR-u-ca-persian',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(d):'تاریخ نامعتبر';};
  const day=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`;};
  const active=()=>root.BFGBackend?.user?.role==='admin'&&root.BFGRuntime?.isServerOnly?.()===true;
  const table=(title,headers,rows,notice='')=>`<section><h2>${esc(title)}</h2>${notice?`<p class="note">${esc(notice)}</p>`:''}${rows===null?'<p class="warn">دریافت یا تأیید داده این بخش ممکن نشد؛ نتیجه نامعلوم است.</p>':rows.length?`<table><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${esc(show(v))}</td>`).join('')}</tr>`).join('')}</tbody></table>`:'<p class="note">در محدوده داده دریافتی رکوردی ثبت نشده است؛ به معنی نبود نیاز یا انطباق کامل نیست.</p>'}</section>`;
  const safeArray=v=>Array.isArray(v)?v:null;
  const asData=r=>r?.data;
  function flatten(tree,id){
    if(!tree||String(tree.rootEquipmentId||tree.root?.id)!==String(id)||!Array.isArray(tree.nodes)||tree.includeArchived===true)throw Error('STRUCTURE_SCOPE_INVALID');
    const seen=new Set([String(id)]),rows=[];
    function walk(nodes,parent,parentId,depth){if(nodes.length&&depth>64)throw Error('STRUCTURE_DEPTH');for(const n of nodes){if(!n?.id||seen.has(String(n.id))||n.archived===true||n.deletedAt||n.deleted_at||String(n.parentId)!==String(parentId)||String(n.rootEquipmentId)!==String(id))throw Error('STRUCTURE_INVALID');seen.add(String(n.id));rows.push({...n,reportParent:parent,reportDepth:depth});if(!Array.isArray(n.children)||Number(n.childCount)!==n.children.length)throw Error('STRUCTURE_INCOMPLETE');walk(n.children,n.code||n.name,n.id,depth+1);}}
    walk(tree.nodes,tree.root?.code||id,id,1);if(Number(tree.nodeCount)!==rows.length||tree.orphaned?.length)throw Error('STRUCTURE_INCOMPLETE');return {ids:seen,rows};
  }
  const scoped=(rows,ids)=>Array.isArray(rows)?rows.filter(r=>ids.has(String(r.assetId))):null;
  const labels={active:'فعال',draft:'پیش‌نویس',closed:'بسته',done:'انجام‌شده',completed:'تکمیل‌شده',open:'باز',assigned:'ارجاع‌شده',seen:'مشاهده‌شده',hold:'متوقف',cancel:'لغو',passed:'قبول',failed:'مردود',unverified:'تأیید نشده',valid:'معتبر',obsolete:'منسوخ',calendar:'تقویمی',meter:'متری',runtime:'ساعتی',hours:'ساعتی',master:'مستر',working:'کاری',internal:'داخلی',external:'خارجی',equipment:'تجهیز',subsystem:'زیرسیستم','main-component':'جزء اصلی','sub-component':'جزء فرعی',reported:'اعلامی',estimated:'برآوردی',measured:'اندازه‌گیری‌شده',period_delta:'کارکرد دوره',group_total:'جمع گروه',counter_reading:'قرائت شمارنده',observation:'مشاهده'};
  const label=v=>labels[v]||v;
  const keys=(obj,fields)=>fields.map(([k,t])=>[t,obj?.[k]]);
  function report(a,tree,b,h,records,api,printedAt){
    const {ids,rows:nodes}=flatten(tree,a.id);const plans=b?.pmAllowed===true?scoped(b.plans,ids):null,orders=b?.workAllowed===true?scoped(b.orders,ids):null,spares=b?.inventoryAllowed===true?scoped(b.spares,ids):null;
    // Exact PostgreSQL asset IDs only: no code or name based joins.
    const cal=b?.calAllowed===true?scoped(b.calibration,ids):null;
    const histories=scoped(h?.rows,ids),usage=scoped(h?.usage,ids),meters=scoped(h?.meterPlans,ids);
    const meterMap=new Map();if(usage&&meters&&api?.liveMeterStatus&&api?.runMetrics){for(const p of meters){const m=api.liveMeterStatus(usage,p),runs=api.runMetrics(usage,3).accepted.filter(r=>r.key.slice(7)>=p.serviceBaseline?.reportDate).length;meterMap.set(p.id,m?{...m,runs}:null);}}
    let summary=null;if(histories&&api?.summarizeHistory)summary=api.summarizeHistory(histories,new Map(),null,'all');
    const histById=new Map((histories||[]).map(r=>[r.id,r]));
    const ext=a.ext||{};
    const spec=[...keys(a,[['code','کد'],['name','نام'],['factory_name','کارخانه'],['location_name','محل'],['category_name','دسته'],['maker','سازنده'],['model','مدل'],['serial','سریال'],['year','سال ساخت'],['power','توان (واحد طبق ثبت)'],['crit','بحرانیت'],['status','وضعیت فنی'],['operational_status','وضعیت بهره‌برداری'],['responsible_name','مسئول'],['manufacturer_country','کشور سازنده'],['activity_type','نوع فعالیت'],['cls','کلاس'],['general_notes','ملاحظات عمومی']]),['تاریخ نصب',date(a.install_date||a.install)],...keys(ext,[['description','شرح عملکرد'],['technicalSpecification','مشخصات فنی'],['capacity','ظرفیت'],['panelCode','تابلو برق'],['refrigerant','مبرد'],['dailyOperatingHours','کارکرد روزانه (ساعت)'],['criticalityScore','امتیاز بحرانیت']])];
    const rowList=(kind,fn)=>Array.isArray(records[kind])?records[kind].map(fn):null;
    let triage=null;if(plans&&orders&&cal&&spares&&root.BFGSeleneTriage49?.triage){triage=root.BFGSeleneTriage49.triage({plans,orders,calibration:cal,spares},meterMap,printedAt).map(r=>[['فوری','پیشگیرانه','تکمیل اطلاعات'][r.level],r.code,r.title,r.reason]);}
    const sections=[table('۱. مشخصات پایه',['عنوان','مقدار'],spec),
      table('۲. ساختار بومی و مشخصات اجزا',['سطح / نوع','والد','کد','نام و مشخصات'],nodes.map(n=>[`${n.reportDepth} / ${label(n.nodeKind)}`,n.reportParent,n.code,[n.name,n.manufacturer||n.maker,n.model,n.serial,n.partNumber,n.technicalSpecification,n.structureNotes,n.conflict?'تعارض ساختاری؛ بررسی لازم':null].filter(Boolean).join(' | ')]),'فقط اجزای بایگانی‌نشده در درخت همین تجهیز؛ بدون ایجاد گره جدید.'),
      table('۲-الف. تشخیص‌های ساختاری',['کد تشخیص','توضیح'],safeArray(tree.diagnostics)?.map(d=>[d.code,d.message])??null,'تشخیص‌های بومی؛ بدون اصلاح خودکار.'),
      table('۳. برنامه‌های نگهداری پیشگیرانه',['کد / هدف','فعالیت','مبنا / وضعیت','تناوب','موعد / آخرین اجرا'],plans?.map(p=>[[p.code,p.target].filter(Boolean).join(' / '),p.title,[label(p.basis),label(p.status)].join(' / '),p.basis==='meter'?`${show(p.intervalMeters)} متر`:p.basis==='calendar'?`${show(p.intervalDays)} روز`:'مبنای تخصصی؛ مراجعه به برنامه',`${date(p.nextDue||p.firstDue)} / ${date(p.lastCompleted)}`])??null,'نبود موعد یا آخرین اجرا به معنی عدم انجام نیست.'),
      table('۴. دستورکارها و سوابق همه سال‌ها',['کد','شرح','نوع / وضعیت','زمان یا دوره منبع','مدت ثبت‌شده / مرجع و کیفیت'],orders?.map(w=>{const h=histById.get(w.id);const one=h&&api?.summarizeHistory?api.summarizeHistory([h],new Map(),null,'all'):null;const hours=one?.durationHours??one?.pmDurationHours;return [w.code,w.title,`${w.basis||'—'} / ${label(w.status)}`,h?.originalJalaliDate||h?.periodLabel||date(h?.times?.start)||'ثبت نشده',[hours!=null?show(hours)+' ساعت':null,h?.sourceRef,h?.provenanceStatus,h?.confirmationStatus].filter(Boolean).join(' | ')];})??null),
      table('۵. خلاصه عملکرد ثبت‌شده',['شاخص','مقدار'],summary? [['کل دستورکار',summary.total],['بسته‌شده',summary.closed],['PM بسته',summary.pm],['BD / CM / EM بسته',`${summary.bd} / ${summary.cm} / ${summary.em}`],['پوشش زمان تعمیر',`${summary.durationCount} از ${summary.repairs}`],['مجموع مدت ثبت‌شده تعمیر (ساعت)',summary.durationHours],['میانگین مدت ثبت‌شده تعمیر (ساعت)',summary.durationMean],['مدت ثبت‌شده PM (ساعت)',summary.pmDurationHours],['MTBF / MTTR خالص / OEE / دسترس‌پذیری','داده هم‌دوره و کافی برای تجهیز لازم است']]:null,'مدت دستورکار با زمان خالص تعمیر یا توقف یکتای تولید برابر نیست. شاخص کارخانه‌ای به تجهیز تعمیم داده نشده است.'),
      table('۵-الف. شاخص نوبت‌های تولید ثبت‌شده در محدوده همین تجهیز',['شاخص','مقدار'],usage&&api?.runMetrics?(()=>{const m=api.runMetrics(usage,null);return m.count?[['نوبت معتبر',m.count],['نوبت ناقص',m.rejected],['متراژ (متر)',m.length],['کارکرد خالص (ساعت)',m.net],['توقف (دقیقه)',m.dt],['دسترس‌پذیری نمونه (%)',m.availability],['فاصله متوسط توقف خرابی (ساعت)',m.meanFailureStopGap],['MDT (دقیقه)',m.mdt],['نرخ تولید (متر/ساعت)',m.rate]]:[];})():null,'فقط نوبت‌های دارای کارکرد و توقف هم‌دوره در دفتر ثبت تولید؛ شاخص جامع تجهیز یا کل کارخانه نیست.'),
      table('۶. قطعات یدکی مرتبط',['تجهیز','کد / قطعه','مقدار ارتباط','موجودی آزاد','حداقل'],spares?.map(r=>[r.equipmentCode,`${r.code} / ${r.title}`,`${show(r.required)} ${r.unit||''}`,Number(r.coverage)>0?r.available:'نامعلوم',r.minimum])??null,'موجودی آزاد به معنی رزرو قطعی برای این تجهیز نیست.'),
      table('۷. رجیستری ابزار و آخرین شواهد کالیبراسیون',['کد / ابزار','گره','نوع','نتیجه / تاریخ','گواهی / اعتبار'],cal?.map(r=>[`${r.code} / ${r.title}`,r.equipmentCode,label(r.basis),`${show(label(r.details?.result))} / ${date(r.recorded_at)}`,`${show(r.details?.certificateNo)} / ${date(r.details?.validUntil)} / ${show(label(r.certificate_validity))}`])??null,'پوشش رجیستری و شواهد باید جداگانه بررسی شوند. اعتبار زمانی به تنهایی تأیید صلاحیت مرجع نیست.'),
      table('۸. سوابق کالیبراسیون و بازرسی',['ابزار / هدف','تاریخ','نتیجه / روش','گواهی / مستر','اعتبار'],rowList('calibration',r=>[`${show(r.details?.title)} / ${show(r.target_name)}`,date(r.recorded_at),`${show(label(r.details?.result))} / ${show(label(r.details?.method))}`,`${show(r.details?.certificateNo)} / ${show(r.details?.masterCode)}`,date(r.details?.validUntil)]),'حداکثر ۵۰۰ رکورد طبق API بومی؛ گواهی ثبت‌نشده فرض نمی‌شود.'),
      table('۹. شواهد کارکرد تجمعی',['دوره','نوع / پارامتر','مقدار / واحد','کیفیت / مرجع'],usage?.map(r=>[r.periodLabel,`${label(r.kind)} / ${r.metric}`,`${show(r.value)} ${r.unit||''}`,`${show(label(r.quality))} / ${show(r.sourceRef)}`])??null,'قرائت شمارنده با کارکرد دوره جمع نمی‌شود؛ گروه‌ها و برآوردها مستقل هستند.'),
      table('۱۰. پایش سرویس متری',['فعالیت','آستانه (متر)','مبنا','کارکرد / باقی‌مانده','وضعیت'],meters?.map(p=>{const m=meterMap.get(p.id);return [p.code,p.intervalMeters,date(p.lastCompletedAt),m?.runs?`${show(m.used)} / ${show(m.remaining)}`:'نامعلوم',m?.runs?m.status:'نیازمند ثبت کارکرد یا مبنا'];})??null,'صفر رکورد تولید پس از اعلام، معادل صفر تولید واقعی نیست.'),
      table('۱۱. آرشیو اسناد، نقشه‌ها و تصاویر',['کد / عنوان','دسته / نسخه','اعتبار','نام فایل / هدف'],rowList('documents',r=>[`${r.code} / ${r.title}`,`${r.category} / ${r.version}`,label(r.validity),`${show(r.original_name)} / ${show(r.target_name)}`]),'فهرست اسناد (حداکثر ۱۰۰۰ نسخه طبق API)؛ اصل فایل در آرشیو بومی است و در این گزارش تکثیر نمی‌شود.'),
      table('۱۲. سوابق اندازه‌گیری',['پارامتر / هدف','تاریخ','مقدار','حدود / وضعیت'],rowList('measurement',r=>[`${show(r.details?.metric)} / ${show(r.target_name)}`,date(r.recorded_at),`${show(r.details?.value)} ${r.details?.unit||''}`,`${show(r.details?.min)} تا ${show(r.details?.max)} / ${show(r.details?.status)}`]),'حداکثر ۵۰۰ رکورد.'),
      table('۱۳. ریسک و اقدامات',['حالت خرابی / هدف','علت / اثر','اقدام','وضعیت'],rowList('risk',r=>[`${show(r.details?.title)} / ${show(r.target_name)}`,`${show(r.details?.cause)} / ${show(r.details?.effect)}`,r.details?.action,label(r.details?.status)]),'حداکثر ۵۰۰ رکورد.'),
      table('۱۴. اولویت‌های سلن',['اولویت','کد','شرح','دلیل'],triage,'تحلیل قاعده‌محور؛ پیشنهاد است، نه تشخیص قطعی و نه دستور اجرا.')];
    return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>شناسنامه جامع ${esc(a.code)}</title><style>@page{size:A4 portrait;margin:13mm}*{box-sizing:border-box}body{font-family:Tahoma,Arial,sans-serif;background:#fff;color:#17283a;font-size:10pt;line-height:1.55;margin:20px auto;max-width:900px;padding:0 12px}header{border-bottom:3px solid #244c63;padding:12px 0;margin-bottom:16px}h1{font-size:20pt;margin:0}h2{font-size:12pt;background:#e8eff3;padding:5px 8px;margin:14px 0 5px;break-after:avoid}p{margin:5px 0}table{width:100%;border-collapse:collapse;table-layout:fixed;margin:5px 0 10px}th,td{border:1px solid #b9c9d2;padding:5px;text-align:right;vertical-align:top;overflow-wrap:anywhere;white-space:pre-wrap}th{background:#dce7ed;font-size:9pt}td{font-size:9pt}thead{display:table-header-group}tr{break-inside:avoid}section{break-inside:auto}.note{font-size:9pt;color:#405263}.warn{color:#7a2c20;border:1px solid #b77967;padding:5px}.sign{margin-top:22px;border:1px solid #b9c9d2;padding:10px;break-inside:avoid}.actions{padding:10px;background:#edf2f4}button{padding:8px 18px;font:inherit;cursor:pointer}@media print{body{margin:0;padding:0;max-width:none}.actions{display:none}h2,th{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body><div class="actions"><button id="r410-print" type="button">چاپ / ذخیره PDF</button></div><header><p>بسپار فوم | مدیریت نگهداری و تعمیرات | R4.10</p><h1>شناسنامه جامع تجهیز — ${esc(a.name)}</h1><p>کد: ${esc(a.code)} · کارخانه: ${esc(show(a.factory_name))} · تاریخ استخراج: ${esc(date(printedAt))}</p><p class="note">گزارش خواندنی از APIهای مجاز در چند درخواست متوالی؛ تصویر لحظه‌ای تراکنشی واحد نیست. بخش فاقد شواهد یا ناموفق صریحاً مشخص شده است.</p></header>${sections.join('')}<div class="sign">بررسی‌کننده: ................................... &nbsp; تاریخ: ........................... &nbsp; امضا: ...........................<p class="note">نسخه چاپی، جایگزین رکورد معتبر و گواهینامه اصلی سامانه نیست.</p></div></body></html>`;
  }
  async function collect(id){
    if(!active())throw Error('ADMIN_SERVER_REQUIRED');
    const actor=root.BFGBackend.user.id;const url='/api/equipment/'+encodeURIComponent(id),get=async p=>asData(await root.bfgApi(p,{method:'GET'}));
    const [a,t]=await Promise.all([get(url),get(url+'/structure?depth=64')]);
    if(!a||String(a.id)!==String(id))throw Error('EQUIPMENT_SCOPE_INVALID');flatten(t,id);
    const tryGet=async f=>{try{return await f();}catch(_){return null;}};
    const [b,h,docs,cal,meas,risk]=await Promise.all([tryGet(async()=>{const x=await get('/api/planning/backlog?factoryNo=');return x?.format==='BFG-PLANNING-48'&&x.scope===null&&['plans','orders','calibration','spares'].every(k=>Array.isArray(x[k]))?x:null;}),tryGet(()=>root.BFGAuditR31.fetchHistory(root)),...['documents','records/calibration','records/measurement','records/risk'].map(p=>tryGet(async()=>safeArray((await get(url+'/dossier/'+p))?.records)))]);
    if(!active()||root.BFGBackend.user.id!==actor)throw Error('SESSION_CHANGED');return report(a,t,b,h,{documents:docs,calibration:cal,measurement:meas,risk},root.BFGAuditR31,day());
  }
  async function open(id){
    if(!active())return;
    const win=root.open('','_blank');if(!win){root.toast?.('پنجره چاپ مسدود شده است.',1);return;}
    win.opener=null;win.document.body.textContent='در حال دریافت شناسنامه جامع از سرور…';
    try{const html=await collect(id);if(win.closed)return;win.document.open();win.document.write(html);win.document.close();win.document.getElementById('r410-print')?.addEventListener('click',()=>win.print());win.focus();}catch(_){if(!win.closed)win.document.body.textContent='دریافت شناسنامه جامع ممکن نشد. اتصال، مجوز و ساختار تجهیز را بررسی کنید.';}
  }
  function mount(){const detail=document.querySelector('#eqv2Detail[data-equipment-id]'),actions=detail?.querySelector('.eqv2-detail-actions');if(!actions)return;const old=actions.querySelector('[data-r410-print]');if(!active()){old?.remove();return;}if(old)return;const btn=document.createElement('button');btn.type='button';btn.className='btn btn-sm btn-primary';btn.dataset.r410Print='1';btn.textContent='چاپ شناسنامه جامع ممیزی';btn.addEventListener('click',()=>{if(detail.isConnected)open(detail.dataset.equipmentId);});actions.appendChild(btn);}
  root.BFGAuditDossier410={flatten,report,scoped,collect};
  if(typeof document!=='undefined'&&typeof MutationObserver!=='undefined'){const start=()=>{new MutationObserver(mount).observe(document.body,{childList:true,subtree:true});mount();};if(document.body)start();else root.addEventListener('DOMContentLoaded',start,{once:true});}
})(window);
