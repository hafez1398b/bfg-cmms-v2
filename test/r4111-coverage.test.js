'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('../server/reliability-r4111');
const C=require('../public/insights/control-r4102');
const now=Date.parse('2026-12-14T12:00+03:30');
const v={assetId:'example',startAt:'2026-12-10T00:00+03:30',endAt:'2026-12-11T00:00+03:30',runtimeHours:12,failureCount:2,sourceRef:'synthetic only',attested:true};
test('R4111 requires attestation, exact times and bounded runtime',()=>{
 assert.equal(S.validatePeriod(v,now).runtimeHours,12);
 for(const patch of [{attested:false},{runtimeHours:25},{failureCount:1.5},{startAt:'2026-02-30T00:00+03:30'},{startAt:'2026-12-10T00:00'},{endAt:'2027-01-01T00:00+03:30'},{runtimeHours:0}])assert.throws(()=>S.validatePeriod({...v,...patch},now),e=>e.status===422);
});
test('R4111 invalidates stale or incomplete incident snapshots',()=>{
 const ev=[{id:'a',row_version:'1',status:'resolved',provenance_status:'verified'},{id:'b',row_version:'2',status:'verified',provenance_status:'verified'}],snap=S.snapshotEvents(ev);
 const p={id:'p',asset_id:'example',period_start:v.startAt,period_end:v.endAt,runtime_hours:12,failure_count:2,event_snapshot:snap};
 assert.equal(S.periodResult(p,ev).mtbfHours,6);
 assert.equal(S.periodResult(p,[{...ev[0],row_version:'2'},ev[1]]).valid,false);
 assert.equal(S.periodResult(p,ev.slice(0,1)).valid,false);
 assert.equal(S.snapshotEvents([ev[0],ev[0]]),null);
 const assets=[{id:'example',name:'test',scope:'B1'}],period=S.periodResult(p,ev),keys=[C.monthKey(v.startAt)],report={format:'BFG-R4111-COVERAGE-1',rows:[period]};
 assert.equal(C.coverageSummary(report,assets,keys,now).mtbf,6);
 assert.equal(C.coverageSummary({...report,rows:[period,{...period,id:'overlap'}]},assets,keys,now).mtbf,null);
 assert.equal(C.coverageSummary({...report,rows:[{...period,failureCount:0,mtbfHours:null}]},assets,keys,now).mtbf,null);
 assert.equal(C.coverageSummary(report,[],keys,now).mtbf,null);
});
test('R4111 denies non-admin or missing correction permission before connection',async()=>{
 const pool={connect:async()=>{throw Error('DB must not be accessed');}};
 await assert.rejects(S.getPeriods(pool,{role:'viewer'},{hasPermission:async()=>true}),e=>e.status===403);
 await assert.rejects(S.savePeriod(pool,{role:'admin'},{hasPermission:async(_u,p)=>p!=='work_order.correct'},v),e=>e.status===403);
});
