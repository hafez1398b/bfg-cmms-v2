'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('../public/insights/control-r4102');
const S=require('../server/failure-review-r4107');
const now=Date.parse('2026-12-14T12:00:00+03:30'),date='2026-12-12T08:00:00+03:30';
function fixture(){
 const o={id:'o',eligible:true,assetId:'eq',assetCode:'EQ',type:'BD',status:'closed',provenanceStatus:'verified',confirmationStatus:'confirmed',rowVersion:'3',times:{durationHours:2}};
 const e={id:'f',equipment_id:'eq',occurred_at:date,status:'resolved',provenance_status:'verified',row_version:'1'};
 const r={order_id:'o',decision:'confirmed',failure_id:'f',repair_minutes:120,source_snapshot:{orderVersion:'3',event:{...e}}};
 return {format:'BFG-R4107-FAILURE-REVIEW-1',counts:{asOf:new Date(now).toISOString()},orders:[o],reviews:[r],events:[e],assets:[{id:'site',type:'site',code:'B1'},{id:'eq',parent:'site'}]};
}
test('server summary and UI reject stale and duplicate repair evidence consistently',()=>{
 for(const mode of ['valid','stale','duplicate','open','missing-duration','legacy']){
   const m=fixture();let expected=1;
   if(mode==='stale'){m.events[0].row_version='2';expected=0;}
   if(mode==='duplicate'){m.orders.push({...m.orders[0],id:'o2'});m.reviews.push({...m.reviews[0],order_id:'o2'});expected=0;}
   if(mode==='open'){m.events[0].status='reported';expected=0;}
   if(mode==='missing-duration'){m.reviews[0].repair_minutes=null;expected=0;}
   if(mode==='legacy')delete m.reviews[0].source_snapshot.event.row_version;
   const b=S.summarize(m.orders,m.reviews,m.events,now),u=C.repairSample(m);
   assert.equal(b.repairSampleCount,expected);assert.equal(u.count,expected);assert.equal(b.mttrSampleHours,u.meanHours);
   assert.equal(C.reviewProgress(m,1).remaining,mode==='duplicate'?2:expected?0:1);
 }
 const m=fixture();m.reviews=[];assert.equal(C.reviewProgress(m,1).remaining,1);assert.equal(C.reviewProgress(m,2).total,0);
});
test('MTBF monthly totals never allocate multi-month periods or overlapping invalid evidence',()=>{
 const keys=C.months(now,3),equipment=[{id:'eq',scope:'B1'},{id:'eq2',scope:'B1'}];
 const p={id:'p',assetId:'eq',startAt:'2026-12-10T00:00:00+03:30',endAt:'2026-12-11T00:00:00+03:30',runtimeHours:12,failureCount:2,valid:true};
 const q={id:'q',assetId:'eq',startAt:'2026-11-18T00:00:00+03:30',endAt:'2026-11-24T00:00:00+03:30',runtimeHours:24,failureCount:1,valid:true};
 const get=rows=>C.coverageSummary({format:'BFG-R4111-COVERAGE-1',rows},equipment,keys,now);
 let r=get([p,q]);assert.equal(r.mtbf,12);assert.equal(r.crossMonth,1);assert.equal(r.monthly.reduce((n,x)=>n+x.hours,0),12);assert.equal(r.assetCoverage,50);
 r=get([p,{...p,id:'bad',valid:false}]);assert.equal(r.mtbf,null);assert.equal(r.overlapping,2);
 r=get([{...p,runtimeHours:25}]);assert.equal(r.mtbf,null);
 r=get([{...p,failureCount:0}]);assert.equal(r.mtbf,null);assert.equal(r.hours,12);
});
