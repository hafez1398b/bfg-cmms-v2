(function(){
  'use strict';
  const root=window,modalRoot=document.getElementById('modalRoot'),tray=document.getElementById('workTray');
  if(!modalRoot||!tray)return;
  const parked=new Map();
  let active=null,owner=null;
  const button=(label,handler)=>{
    const control=document.createElement('button');
    control.type='button';control.className='btn btn-sm btn-ghost';control.textContent=label;
    control.addEventListener('click',handler);return control;
  };
  const explorer=()=>root.BFGFactoryExplorer;
  const account=()=>root.BFGBackend?.user?.id||null;
  function render(){
    tray.replaceChildren();
    tray.hidden=!parked.size;
    for(const [panel,item] of parked){
      const row=document.createElement('span');
      row.className='work-tray-item';
      row.append(button(explorer().factoryLabel(item.factory)+' · '+item.title+(item.dirty?' · ذخیره‌نشده':''),()=>restore(panel)),
        button('بستن',()=>{
          if(item.dirty&&!root.confirm('تغییرات این گزارش ذخیره نشده است. بسته شود؟'))return;
          parked.delete(panel);render();
        }));
      tray.append(row);
    }
  }
  function resetUser(){
    const identity=account();
    if(owner===identity)return;
    owner=identity;parked.clear();active=null;render();
  }
  function minimize(){
    resetUser();
    if(!active?.panel.isConnected)return false;
    if(active.panel.querySelector('#recBtn')&&typeof REC!=='undefined'&&REC.active){
      root.toast?.('پیش از جمع‌کردن فرم، ضبط صدا را متوقف کنید.',1);
      return false;
    }
    const item=active;
    parked.set(item.panel,item);item.panel.remove();active=null;
    document.body.classList.remove('work-tray-active');
    render();return true;
  }
  async function restore(panel){
    resetUser();
    const item=parked.get(panel);
    if(!item||modalRoot.firstElementChild&&!minimize())return;
    parked.delete(panel);
    explorer().select(item.factory,false);
    await root.go('wos');
    // Opening another form while the list loads takes precedence.
    if(modalRoot.firstElementChild||account()!==owner){
      if(account()===owner)parked.set(panel,item);
      render();return;
    }
    active=item;modalRoot.append(panel);render();
  }
  function observe(){
    resetUser();
    const panel=modalRoot.firstElementChild;
    const modal=panel?.querySelector('.modal'),heading=modal?.querySelector('.m-head h3');
    const title=heading?.textContent.trim()||'';
    const report=!!modal?.querySelector('#rpText');
    const workOrder=/^دستورکار\s/.test(title);
    if(!owner||!explorer()||!panel||(!report&&!workOrder)){
      active=null;document.body.classList.remove('work-tray-active');return;
    }
    document.body.classList.add('work-tray-active');
    if(active?.panel===panel)return;
    active={panel,title,factory:explorer().selection(),dirty:report&&Boolean(modal.querySelector('#rpText')?.value)};
    const item=active;
    modal.querySelector('.m-head').insertBefore(button('جمع‌کردن',minimize),modal.querySelector('.m-head .x'));
    if(report){
      const markDirty=()=>{item.dirty=true;};
      modal.addEventListener('input',markDirty);
      modal.addEventListener('change',markDirty);
      for(const control of modal.querySelectorAll('.m-head .x,.m-foot button[onclick^="openWO"]')){
        control.addEventListener('click',event=>{
          if(item.dirty&&!root.confirm('تغییرات این گزارش ذخیره نشده است. بسته شود؟')){
            event.preventDefault();event.stopImmediatePropagation();
          }
        },true);
      }
      panel.addEventListener('click',event=>{
        if(event.target===panel&&item.dirty&&!root.confirm('تغییرات این گزارش ذخیره نشده است. بسته شود؟')){
          event.preventDefault();event.stopImmediatePropagation();
        }
      },true);
    }
  }
  new MutationObserver(observe).observe(modalRoot,{childList:true});
  const app=document.getElementById('app');
  if(app)new MutationObserver(()=>{if(app.hidden||app.style.display==='none'){owner=null;parked.clear();active=null;render();}}).observe(app,{attributes:true,attributeFilter:['style','hidden']});
  root.BFGWorkTray={minimize,hasActive:()=>!!active?.panel.isConnected};
})();
