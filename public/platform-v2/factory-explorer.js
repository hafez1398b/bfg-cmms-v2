(function(){
  'use strict';
  const root=window;
  const names={dash:'dashboard',equipment:'equipment',requests:'requests',wos:'work',pm:'pm',
    plan:'planning',costs:'costs',docs:'documents',cal:'calibration',projects:'projects',users:'personnel',tools:'tools',ptw:'permits'};
  const titles={dashboard:'داشبورد کارخانه',equipment:'تجهیزات و اجزای مرتبط',requests:'درخواست‌های کار',
    work:'دستورکارها',history:'سوابق دستورکارهای تکمیل‌شده',pm:'برنامه‌های نگهداری',
    planning:'برنامه‌ریزی کارخانه',inventory:'قطعات یدکی مرتبط با تجهیزات',costs:'هزینه‌های دستورکار',documents:'اسناد تجهیزات',calibration:'کالیبراسیون و بازرسی',projects:'پروژه‌های دارای پیوند تجهیز',personnel:'پرسنل دارای ارتباط ثبت‌شده با کارخانه',tools:'ابزارهای دارای انتساب قطعی',permits:'مجوزهای کار مرتبط'};
  const readOnlyViews=new Set(['projects','personnel','tools','permits']);
  const unresolvedPages=new Map([['contracts','قراردادها'],['hr','تقویم و مرخصی'],['reports','گزارش‌ساز'],['audit','ردپای ممیزی']]);
  const systemPages=new Set(['profile','chat','modules']);
  const states={open:'باز',assigned:'تخصیص‌یافته',seen:'مشاهده‌شده',doing:'در حال انجام',hold:'متوقف موقت',done:'انجام‌شده',closed:'بسته',cancel:'لغوشده'};
  const number=new Intl.NumberFormat('fa-IR');
  const date=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{timeZone:'Asia/Tehran',dateStyle:'medium'});
  const content=()=>document.getElementById('content');
  const nav=document.getElementById('factoryScopeBar');
  if(!nav)return;
  let selected=null,owner=null,sequence=0,slots=[],activePage=null;
  const filters=new Map(),lastPage=new Map();
  const node=(tag,text,cls)=>{
    const element=document.createElement(tag);
    if(text!=null)element.textContent=text;
    if(cls)element.className=cls;
    return element;
  };
  const button=(label,click)=>{
    const element=node('button',label,'btn btn-sm btn-ghost');
    element.type='button';element.addEventListener('click',click);return element;
  };
  const factoryLabel=value=>value?'بسپار '+number.format(value):'همه کارخانه‌ها';
  function paintBar(){
    nav.replaceChildren(node('span','کارخانه'));
    for(const value of [null,1,2,3,4,5,6]){
      const control=button(factoryLabel(value),()=>select(value));
      control.setAttribute('aria-pressed',String(selected===value));
      if(value&&!slots.find(slot=>slot.number===value)?.id)control.title='دادهٔ کارخانه پس از تعریف و تخصیص دسترسی نمایش داده می‌شود';
      nav.append(control);
    }
    if(activePage==='inv')nav.append(node('small','انبار مرکزی مشترک — مستقل از انتخاب کارخانه'));
    else if(selected&&systemPages.has(activePage))nav.append(node('small','تنظیمات یا ارتباطات سراسری سامانه؛ خارج از شاخص کارخانه'));
    else if(selected&&unresolvedPages.has(activePage))nav.append(node('small','انتساب کارخانه‌ای هنوز احراز نشده است'));
  }
  function syncUser(){
    const user=root.BFGBackend?.user;
    if(!user||user.id===owner)return;
    owner=user.id;selected=null;slots=[];filters.clear();lastPage.clear();paintBar();
    root.bfgApi('/api/factory-explorer/factories').then(({data})=>{
      if(owner!==user.id)return;
      slots=data;paintBar();
    }).catch(()=>{});
  }
  function select(value,refresh=true){
    if(refresh&&root.BFGWorkTray?.hasActive()&&!root.BFGWorkTray.minimize())return;
    syncUser();selected=value;
    paintBar();
    if(!refresh)return;
    const current=activePage||(typeof CUR==='string'?CUR:'dash');
    root.go(current);
  }
  async function openRecord(row){
    ++sequence;
    if(row.action==='work')return root.openWO(row.work_id||row.id);
    if(row.action==='pm')return root.openPM(row.id);
    if(row.action==='requests')return root.openReq(row.id);
    await root.eqv2OpenDetail(row.equipment_id||row.id);
    if(['structure','documents','calibration','spares'].includes(row.action))await root.eqv2DetailTab(row.action);
  }
  function displayDate(value){
    if(!value)return '—';
    const stamp=new Date(value);
    return Number.isFinite(+stamp)?date.format(stamp):'—';
  }
  function resultBlock(data,paginate){
    const result=node('div',null,'factory-result');
    if(data.unavailable){
      result.append(node('p',data.factory?.ambiguous?'چند کارخانه با این شماره ثبت شده‌اند. کد کارخانه باید مشخص شود.':
        'کارخانهٔ موردنظر هنوز تعریف نشده یا در محدودهٔ دسترسی شما نیست.'));
      return result;
    }
    for(const group of data.sections||[]){
      const section=node('section',null,'card factory-result-card');
      section.append(node('h3',titles[group.view]));
      if(group.denied){section.append(node('p','مجوز مشاهدهٔ این اطلاعات را ندارید.'));result.append(section);continue;}
      section.append(node('p',number.format(group.total)+' نتیجه'));
      if(!group.rows.length){section.append(node('p','رکوردی در این محدوده پیدا نشد.'));result.append(section);continue;}
      const table=node('table',null,'tbl'),head=node('thead'),header=node('tr'),body=node('tbody');
      const hasCost=group.view==='costs';
      const headings=hasCost?['شماره','شرح','تجهیز','نوع','تاریخ','مبلغ (ریال)','عملیات']:['کد / شماره','عنوان','تجهیز','نوع / وضعیت','تاریخ','عملیات'];
      headings.forEach(label=>header.append(node('th',label)));
      head.append(header);table.append(head,body);
      for(const row of group.rows){
        const tr=node('tr');
        const detail=[row.detail,states[row.status]||row.status].filter(Boolean).join(' · ');
        const fields=[row.code,row.title,row.equipment,detail||null,displayDate(row.at)];
        if(hasCost)fields.push(number.format(row.amount)+(row.demo?' · آزمایشی':''));
        fields.forEach(value=>tr.append(node('td',value??'—')));
        const action=node('td');
        if(row.action==='readonly')action.textContent='نمای خواندنی';else action.append(button('بازکردن',()=>openRecord(row)));
        tr.append(action);body.append(tr);
      }
      const scrolling=node('div',null,'factory-result-scroll');scrolling.append(table);section.append(scrolling);
      if(paginate&&group.offset>0)section.append(button('قبلی',()=>paginate(Math.max(0,group.offset-50))));
      if(paginate&&group.offset+group.rows.length<group.total)section.append(button('بعدی',()=>paginate(group.offset+50)));
      result.append(section);
    }
    return result;
  }
  function filterForm(view,filter,categories){
    const form=node('form',null,'factory-filters');
    function field(label,control){
      const wrapper=node('label',label);wrapper.append(control);form.append(wrapper);return control;
    }
    function options(key,label,items){
      const select=node('select');select.name=key;
      for(const [value,text] of [['','همه'],...items]){
        const option=node('option',text);option.value=value;select.append(option);
      }
      select.value=filter[key]||'';field(label,select);
    }
    const search=node('input');search.type='search';search.name='q';search.maxLength=150;search.value=filter.q||'';
    field('کد، نام یا شرح',search);
    if(!readOnlyViews.has(view))options('category','دستهٔ تجهیز',categories.map(value=>[value,value]));
    if(['work','history','costs','planning'].includes(view)){
      options('orderType','نوع دستورکار',[['PM','پیشگیرانه'],['EM','اضطراری'],['CM','اصلاحی'],['BD','خرابی']]);
    }
    if(view==='work')options('state','وضعیت',Object.entries(states));
    if(view==='pm')options('state','وضعیت',[['active','فعال'],['draft','پیش‌نویس']]);
    const apply=node('button','اعمال فیلتر','btn btn-sm btn-primary');apply.type='submit';
    form.append(apply,button('پاک‌کردن فیلتر',()=>{filters.delete(selected+':'+view);page(view);}));
    form.addEventListener('submit',event=>{
      event.preventDefault();filters.set(selected+':'+view,Object.fromEntries(new FormData(form)));page(view);
    });
    return form;
  }
  async function page(view,offset=0){
    const id=++sequence,factory=selected,host=content(),filter=filters.get(factory+':'+view)||{};
    host.replaceChildren(node('h2',titles[view]+' · '+factoryLabel(factory)),node('p','در حال دریافت داده‌های کارخانه…'));
    try{
      const {data}=await root.bfgApi('/api/factory-explorer/records?'+new URLSearchParams({view,factoryNo:factory||'',offset,...filter}));
      if(id!==sequence||factory!==selected)return;
      host.lastElementChild.replaceWith(resultBlock(data,view==='dashboard'?null:next=>page(view,next)));
      if(view==='dashboard'&&!data.unavailable){
        const report=node('section',null,'card');report.id='bfgR31Dashboard';report.setAttribute('dir','rtl');
        host.insertBefore(report,host.lastElementChild);
        report.append(node('p','در حال دریافت گزارش دوره‌ای…'));
        host.insertBefore(button('مرکز شاخص‌ها و پایش',()=>root.go('kpi')),host.lastElementChild);
        const totals=node('section',null,'card');totals.append(node('h3','آمار جاری — '+factoryLabel(factory)));
        const grid=node('div',null,'grid g4');
        for(const [view,label] of [['equipment','تجهیزات مستقل'],['pm','برنامه‌های PM'],['work','کل دستورکارها'],['requests','درخواست‌های کار']]){
          const g=(data.sections||[]).find(x=>x.view===view),c=node('div',null,'card kpi');
          c.append(node('div',label,'k-title'),node('div',g&&!g.denied&&Number.isInteger(g.total)?number.format(g.total):'داده ناکافی','k-val'));grid.append(c);
        }
        totals.append(grid,node('p','پوشش کارخانه‌های قابل دسترسی و دارای شناسه یکتا: '+number.format(data.coverage??0)+' از ۶.','muted'),node('p','موجودی مرکزی، سررسید کالیبراسیون و زمان توقف قابل انتساب به کارخانه هنوز مبنای کامل ندارند؛ آمار سراسری به جای آنها نمایش داده نمی‌شود.','muted'));
        host.insertBefore(totals,host.lastElementChild);

      }
      if(view!=='dashboard'&&!data.unavailable)host.insertBefore(filterForm(view,filter,data.categories||[]),host.lastElementChild);
      if(readOnlyViews.has(view)&&!data.unavailable)host.insertBefore(node('p','فقط پیوندهای ثبت‌شده و قابل اثبات نمایش داده می‌شوند؛ این نما جایگزین مدیریت سراسری نیست.','muted'),host.lastElementChild);
      if(view==='requests'&&!data.unavailable&&data.factory?.id&&root.can?.('requests','create'))host.insertBefore(button('＋ ثبت درخواست کار جدید',()=>root.openReqForm({factoryId:data.factory.id})),host.lastElementChild);
      if(view==='inventory'&&root.BFGMRO)host.insertBefore(button('بانک مرکزی قطعات یدکی / سلن',()=>root.go('inv')),host.firstChild);
    }catch(error){
      if(id===sequence)host.lastElementChild.textContent='دریافت اطلاعات کارخانه انجام نشد.';
    }
  }
  function independent(){
    ++sequence;
    const mount=node('div',null,'selene-mount');
    content().replaceChildren(mount);
    root.BFGSelene.mount(mount,{independent:true});
  }
  let priorityFilter=null;
  function openPriorityRequests(urgency=''){
    if(root.BFGBackend?.user?.role!=='admin'||!['','critical','high','normal'].includes(urgency))return;
    priorityFilter={urgency};root.go('requests');
  }
  async function priorityRequests(offset=0){
    const id=++sequence,factory=selected,host=content(),uid=root.BFGBackend?.user?.id,urgency=priorityFilter?.urgency||'';
    const labels={critical:'فوق‌العاده ضروری',high:'ضروری',normal:'عادی'};
    const statusLabels={new:'جدید',review:'در انتظار بررسی'};
    host.replaceChildren(node('h2','درخواست‌های تعمیرات و کار · '+factoryLabel(factory)));
    const controls=node('div',null,'factory-filters'),selectBox=node('select');
    for(const [value,label] of [['','تمام درخواست‌های در انتظار'],...Object.entries(labels)]){const opt=node('option',label);opt.value=value;selectBox.append(opt);}
    selectBox.value=urgency;selectBox.onchange=()=>openPriorityRequests(selectBox.value);
    controls.append(node('label','فوریت'),selectBox,button('تمام وضعیت‌ها و مدیریت درخواست‌ها',()=>{priorityFilter=null;root.go('requests');}),button('بازگشت به داشبورد',()=>root.go('dash')));
    host.append(controls,node('p','در حال دریافت درخواست‌های ثبت‌شده…'));
    try{
      const {data}=await root.bfgApi('/api/requests/dashboard-priority?'+new URLSearchParams({factoryNo:factory||'',urgency,offset}));
      if(id!==sequence||selected!==factory||root.BFGBackend?.user?.id!==uid)return;
      const section=node('section',null,'card factory-result-card');
      section.append(node('h3',number.format(data.total)+' درخواست در انتظار بررسی'));
      const table=node('table',null,'tbl'),thead=node('thead'),header=node('tr'),tbody=node('tbody');
      for(const label of ['شماره درخواست','شرح درخواست','تجهیز','فوریت','وضعیت','تاریخ ثبت','عملیات'])header.append(node('th',label));
      thead.append(header);table.append(thead,tbody);
      for(const row of data.rows){const tr=node('tr');for(const v of [row.code,row.title,row.equipment,labels[row.urgency]||row.urgency,statusLabels[row.status]||row.status,displayDate(row.at)])tr.append(node('td',v??'—'));const action=node('td');action.append(button('بازکردن درخواست',()=>root.openReq(row.id)));tr.append(action);tbody.append(tr);}
      const scroll=node('div',null,'factory-result-scroll');scroll.append(table);section.append(scroll);
      if(!data.rows.length)section.append(node('p','درخواست منطبق یافت نشد.'));
      if(offset>0)section.append(button('قبلی',()=>priorityRequests(Math.max(0,offset-50))));
      if(offset+data.rows.length<data.total)section.append(button('بعدی',()=>priorityRequests(offset+50)));
      host.lastElementChild.replaceWith(section);
    }catch(error){if(id===sequence)host.lastElementChild.textContent='دریافت درخواست‌ها انجام نشد؛ مجوز و اتصال سرور را بررسی کنید.';}
  }
  const navigate=root.go;
  root.go=function(target){
    if(root.BFGWorkTray?.hasActive()&&!root.BFGWorkTray.minimize())return;
    syncUser();++sequence;activePage=target;paintBar();
    if(target!=='requests')priorityFilter=null;
    if(target==='requests'&&priorityFilter&&root.BFGBackend?.user?.role==='admin'&&(!root.BFGModules?.allows||root.BFGModules.allows(target))){if(typeof CUR!=='undefined')CUR=target;if(typeof buildMenu==='function')buildMenu();document.getElementById('sidebar')?.classList.remove('open');root.scrollTo(0,0);return priorityRequests();}
    if(['dash','kpi'].includes(target)&&root.BFGControlR4102?.eligible()&&(!root.BFGModules?.allows||root.BFGModules.allows('dash'))&&(target!=='kpi'||!root.BFGModules?.allows||root.BFGModules.allows('kpi'))){activePage=target;return root.BFGControlR4102.open(selected,target);}
    if(target==='selene'||selected&&target==='ai')return independent();
    if(selected&&target==='kpi'){
      if(root.BFGModules?.allows&&!root.BFGModules.allows(target))return navigate.apply(this,arguments);
      if(typeof CUR!=='undefined')CUR=target;
      if(typeof buildMenu==='function')buildMenu();
      document.getElementById('sidebar')?.classList.remove('open');
      const report=node('section',null,'card');report.id='bfgR31Kpi';report.setAttribute('dir','rtl');
      const note=node('p','گزارش زنده سراسری در این نمای کارخانه نمایش داده نمی‌شود؛ سوابق زنده از داشبورد و ماژول‌های همین کارخانه قابل مشاهده است.','muted');
      content().replaceChildren(node('h2','مرکز شاخص‌ها و پایش · '+factoryLabel(selected)),report,note,button('بازگشت به داشبورد کارخانه',()=>root.go('dash')));
      root.scrollTo(0,0);return;
    }
    if(target==='inv')return navigate.apply(this,arguments);
    if(target==='plan'&&root.BFGBackend?.user?.role==='admin')return navigate.apply(this,arguments);
    if(selected&&unresolvedPages.has(target)){
      if(root.BFGModules?.allows&&!root.BFGModules.allows(target))return navigate.apply(this,arguments);
      if(typeof CUR!=='undefined')CUR=target;
      if(typeof buildMenu==='function')buildMenu();
      content().replaceChildren(node('h2',unresolvedPages.get(target)+' · '+factoryLabel(selected)),node('p','رابطه معتبر برای فیلتر این ماژول هنوز تکمیل نشده است؛ اطلاعات سایر کارخانه‌ها به عنوان داده کارخانه منتخب نمایش داده نمی‌شود.'),button('نمای همه کارخانه‌ها',()=>select(null)));
      return;
    }
    if((selected||target==='dash')&&Object.hasOwn(names,target)){
      if(root.BFGModules?.allows&&!root.BFGModules.allows(target))return navigate.apply(this,arguments);
      lastPage.set(selected,target);
      if(typeof CUR!=='undefined')CUR=target;
      if(typeof buildMenu==='function')buildMenu();
      document.getElementById('sidebar')?.classList.remove('open');
      root.scrollTo(0,0);
      return page(names[target]);
    }
    return navigate.apply(this,arguments);
  };
  async function ask(text,offset=0){
    const {data}=await root.bfgApi('/api/factory-explorer/ask',{method:'POST',
      body:JSON.stringify({text,offset,factoryNo:selected})});
    if(data.factory?.id&&data.factory.number!==selected)select(data.factory.number,false);
    return data;
  }
  root.BFGFactoryExplorer={ask,resultBlock,factoryLabel,select,openPriorityRequests,selection:()=>selected};
  paintBar();
  document.getElementById('openIndependentSelene')?.addEventListener('click',()=>root.go('selene'));
})();
