'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname,'..');
const server = fs.readFileSync(path.join(root,'server/structure-suggestions.js'),'utf8');
const ui = fs.readFileSync(path.join(root,'public/equipment-v2/equipment-v2.js'),'utf8');
function slice(source,start,end){
  const a=source.indexOf(start),b=source.indexOf(end,a+1);
  assert.ok(a>=0&&b>a,'test anchors must match');
  return source.slice(a,b);
}
function searchContract(){
  return vm.runInNewContext(slice(server,'async function searchInventoryItems(', 'module.exports =')+';searchInventoryItems',{
    cleanText:value=>String(value??'').trim().slice(0,120)||null,
    coded:(status,code)=>Object.assign(new Error(code),{status})
  });
}
test('R4117 inventory search uses authorization, literal parameters, model and exact-code priority',async()=>{
  const search=searchContract();
  let calls=0;
  const pool={query:async(sql,args)=>{
    calls++;
    assert.match(sql,/i\.deleted_at IS NULL/);
    assert.match(sql,/strpos\(/);
    assert.match(sql,/i\.ext->>'model'/);
    assert.match(sql,/ORDER BY CASE WHEN/);
    assert.match(sql,/item_balances/);
    assert.ok(!sql.includes('ABC%_۱۲۳'));
    assert.equal(args[0],'ABC%_۱۲۳');
    assert.equal(args[1],100);
    return {rows:[{id:'item-id',code:'ABC',name:'Bearing',ext:{model:'6222'},available:'0'}]};
  }};
  await assert.rejects(search({pool,security:{hasPermission:async()=>false},user:{},query:'ABC%_۱۲۳'}),{status:403});
  assert.equal(calls,0);
  const rows=await search({pool,security:{hasPermission:async()=>true},user:{},query:'ABC%_۱۲۳',limit:999});
  assert.equal(rows[0].model,'6222');
  assert.equal(rows[0].available,0);
  assert.equal(rows[0].source,'inventory_master_data');
});
test('R4117 latest search wins; results do not select or commit a link',async()=>{
  const input={value:'old'},select={innerHTML:'',value:''},notice={textContent:''};
  const E={sparesItemResults:[]};const pending=[];
  const ctx={E,document:{getElementById:id=>({spareItemQuery:input,spareItemSelect:select,spareItemStatus:notice})[id]},
    R:()=>({inventoryItems:q=>new Promise(resolve=>pending.push({q,resolve}))}),
    spareItemOptions:()=>E.sparesItemResults.map(x=>x.id).join(','),
    spareSay:()=>assert.fail('unexpected error'),faText:String,clearTimeout,setTimeout};
  const search=vm.runInNewContext(slice(ui,'  function spareQueueSearch(', '  function spareFormError(')+';spareItemSearch',ctx);
  const old=search();input.value='new';const fresh=search();
  pending[1].resolve({data:[{id:'new'}]});await fresh;
  pending[0].resolve({data:[{id:'old'}]});await old;
  assert.equal(select.innerHTML,'new');
  assert.equal(select.value,'');
  input.value='';await search();assert.equal(select.innerHTML,'');
  assert.equal(pending.length,2);
});
test('R4117 outdated responses from closed or replaced modal do not update it',async()=>{
  let input={value:'bearing'};const select={innerHTML:'',value:''},notice={textContent:''},E={sparesItemResults:[]};
  let resolve;
  const search=vm.runInNewContext(slice(ui,'  function spareQueueSearch(', '  function spareFormError(')+';spareItemSearch',{
    E,document:{getElementById:id=>({spareItemQuery:input,spareItemSelect:select,spareItemStatus:notice})[id]},
    R:()=>({inventoryItems:()=>new Promise(r=>resolve=r)}),spareItemOptions:()=>E.sparesItemResults.map(x=>x.id).join(','),
    spareSay:()=>assert.fail('unexpected error'),faText:String,clearTimeout,setTimeout
  });
  const work=search();input={value:'bearing'};resolve({data:[{id:'obsolete'}]});await work;
  assert.equal(select.innerHTML,'');
});
