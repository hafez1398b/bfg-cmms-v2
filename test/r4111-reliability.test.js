'use strict';
const test=require('node:test');
const {runReliability}=require('../public/insights/control-r4102');
function fixture(){
 const assetId='sample-foam',date='2026-12-12',key='B3-run-'+date,ts='2026-12-12T08:00:00+03:30',now=Date.parse('2026-12-14T12:00:00+03:30');
 const p=new Intl.DateTimeFormat('en-US-u-ca-persian',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(ts)),period=['year','month','day'].map(k=>p.find(x=>x.type===k).value).join('/');
 const usage=[['production_length',100,'m'],['net_runtime',8,'h'],['downtime',60,'min'],['stop_count',2,'event'],['failure_stop_count',1,'event']].map(([metric,value,unit])=>({sourceKey:key+'-'+metric,assetId,assetCode:'B3P1',scope:'B3',year:Number(period.slice(0,4)),periodLabel:period,groupKey:key,kind:'period_delta',quality:'reported',sourceRef:'synthetic test',metric,value,unit}));
 const failures=[{id:'sample-failure',assetId,occurredAt:ts,provenanceStatus:'verified',status:'resolved'}];
 return {e:{equipment:[{id:assetId,code:'B3P1',scope:'B3'}],usage,failures},now};
}
function cases(calc){
 const equal=(actual,expected,name)=>{if(!Object.is(actual,expected))throw Error(name+': '+actual+' != '+expected);};
 let checks=0;const check=(actual,expected,name)=>{equal(actual,expected,name);checks++;};
 let {e,now}=fixture();let r=calc(e,3,6,now);check(r.mtbfSampleHours,8,'matched period');check(r.officialMTBF,null,'official coverage unknown');check(r.reportedGapHours,8,'reported gap');check(r.rows.length,1,'one run');check(r.availability,100*8/9,'availability');
 check(calc(e,1,6,now),null,'other factory');
 e.failures=[];r=calc(e,null,6,now);check(r.mtbfSampleHours,null,'missing event');check(r.unmatched,1,'unmatched day');check(r.reportedGapHours,8,'reported retained');
 e.usage.find(x=>x.metric==='failure_stop_count').value=0;r=calc(e,3,6,now);check(r.mtbfSampleHours,null,'zero failures');check(r.reconciled,true,'zero reconciled');
 ({e,now}=fixture());e.usage.push({...e.usage[1]});r=calc(e,3,6,now);check(r.rejected,1,'duplicate measure');check(r.mtbfSampleHours,null,'duplicate blocks');
 ({e,now}=fixture());e.usage[1].quality='estimated';check(calc(e,3,6,now).rejected,1,'estimated excluded');
 ({e,now}=fixture());e.failures[0].provenanceStatus='unverified';check(calc(e,3,6,now).mtbfSampleHours,null,'unverified excluded');
 ({e,now}=fixture());e.failures.push({...e.failures[0]});check(calc(e,3,6,now).mtbfSampleHours,null,'duplicate event blocks');
 ({e,now}=fixture());e.usage[1].periodLabel='1405/01/01';check(calc(e,3,6,now).rejected,1,'period mismatch');
 ({e,now}=fixture());e.failures.push({...e.failures[0],id:'other-day',occurredAt:'2026-12-11T08:00:00+03:30'});r=calc(e,3,6,now);check(r.outsideEvents,1,'outside evidence disclosed');check(r.officialMTBF,null,'no extrapolation');
 return checks;
}
test('R4111 reconciles runtime and unique failure counts conservatively',()=>{cases(runReliability);});

test('R4111 MTTR pools unique verified repair events, not factory averages',()=>{
 const assert=require('node:assert/strict'),{repairSample}=require('../public/insights/control-r4102');
 const date='2026-12-12T08:00:00+03:30',asOf='2026-12-14T12:00:00+03:30';
 const model={format:'BFG-R4107-FAILURE-REVIEW-1',counts:{asOf},orders:[],reviews:[],events:[],assets:[{id:'s1',type:'site',code:'B1'},{id:'s2',type:'site',code:'B2'},{id:'a1',parent:'s1'},{id:'a2',parent:'s2'}]};
 for(const [i,minutes,asset] of [[1,120,'a1'],[2,60,'a2'],[3,30,'a2']]){
   const order={id:'o'+i,eligible:true,type:'BD',status:'closed',provenanceStatus:'verified',confirmationStatus:'confirmed',rowVersion:'3',assetId:asset};
   model.orders.push(order);
   model.events.push({id:'f'+i,status:i===1?'verified':'resolved',provenance_status:'verified',equipment_id:asset,occurred_at:date});
   model.reviews.push({order_id:order.id,decision:'confirmed',failure_id:'f'+i,repair_minutes:minutes,source_snapshot:{orderVersion:'3',event:{occurred_at:date}}});
 }
 assert.equal(repairSample(model).meanHours,210/60/3);
 assert.equal(repairSample(model,x=>x.scope==='B1').meanHours,2);
 assert.equal(repairSample(model,x=>x.scope==='B2').meanHours,0.75);
 const stale={...model,reviews:model.reviews.map((r,i)=>i===0?{...r,source_snapshot:{...r.source_snapshot,orderVersion:'2'}}:r)};
 assert.equal(repairSample(stale).count,2);
 const duplicate={...model,orders:[...model.orders,{...model.orders[0],id:'o4'}],reviews:[...model.reviews,{...model.reviews[0],order_id:'o4'}]};
 assert.equal(repairSample(duplicate).count,2);
 assert.equal(repairSample(duplicate).excluded,1);
 const noTime={...model,reviews:model.reviews.map(r=>({...r,repair_minutes:null}))};
 assert.equal(repairSample(noTime).meanHours,null);
 assert.equal(repairSample(noTime).withoutDuration,3);
});
