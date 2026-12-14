'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('../server/audit-gauges-r4112'),C=require('../public/insights/organization-health-r4112');
const start='2026-11-01T00:00:00+03:30',end='2026-12-01T00:00:00+03:30',now=Date.parse('2026-12-14T12:00:00+03:30');
const p={approved:true,approvalRef:'synthetic approval',start:'2026-11-01',end:'2026-12-01',targets:{failures:5,equipment:85,pm:90,organization:80,em:5,mttr:2,mtbf:100},warning:{failures:8,equipment:75,pm:80,organization:70},healthModel:'approved-model',pmCoverageConfirmed:true,coverageRef:'synthetic evidence'};
const d={start,end,assets:Array.from({length:6},(_,i)=>({id:i?'a'+i:'a',scope:'B'+(i+1)})),failures:[],health:Array.from({length:6},(_,i)=>({id:'h'+i,equipment_id:i?'a'+i:'a',score:'92',status:'calculated',model_version:'approved-model',factors:{source:'test'},evidence_cutoff:end,calculated_at:end})),pm:[{id:'p',equipment_id:'a',status:'completed',provenance_status:'verified',completion_source:'work_order',completed_at:'2026-11-25T00:00:00Z',matching_orders:1,order_ends:['2026-11-25T00:00:00Z']}],periods:[],repairSummary:null};
const find=(r,k)=>r.metrics.find(x=>x.key===k);
test('audit metrics use database evidence, never turn missing coverage into accepted zero',()=>{
 const policy=S.policy({BFG_AUDIT_KPI_POLICY:JSON.stringify(p)},now);assert.ok(policy);
 const r=S.compute(d,policy,now);assert.equal(find(r,'failures').value,0);assert.equal(find(r,'failures').state,'unknown');assert.equal(find(r,'equipment').value,92);assert.equal(find(r,'equipment').state,'accepted');assert.equal(find(r,'pm').value,100);assert.equal(find(r,'organization').value,null);
 assert.equal(find(S.compute({...d,health:[]},policy,now),'equipment').value,null);
 assert.equal(find(S.compute({...d,pm:[{...d.pm[0],order_ends:['2026-11-24T00:00:00Z']}]},policy,now),'pm').value,null);
 assert.equal(find(S.compute(d,null,now),'pm').state,'unknown');
 assert.equal(S.policy({BFG_AUDIT_KPI_POLICY:JSON.stringify({...p,approved:false})},now),null);
 assert.equal('evidence' in S.publicProjection(r),false);
});
test('four gauges render real values, acceptance marker, missing data and classic view',()=>{
 const r=S.compute(d,S.policy({BFG_AUDIT_KPI_POLICY:JSON.stringify(p)},now),now);
 const h=C.gaugesHTML(r);assert.equal((h.match(/class="bfg-login-gauge bfg-audit-metric/g)||[]).length,4);assert.ok(h.includes('bfg-gauge-limit'));assert.ok(h.includes('داده ناکافی'));assert.ok(h.includes('۹۲٪'));assert.ok(!C.gaugesHTML(null).includes('class="bfg-gauge-needle"'));assert.ok(!C.gaugesHTML(r,'classic').includes('<svg'));assert.ok(C.auditEvidenceHTML(r).includes('synthetic approval'));
});
test('public endpoint disabled makes no database connection',async()=>{
 const r=await S.read({connect(){throw Error('must not connect');}},{},true);assert.equal(r.status,'not_published');assert.equal(r.metrics.every(x=>x.value===null),true);
});

test('full organization score requires all six factory scopes, reconciled actual periods and native repair evidence',()=>{
 const f={id:'f',equipment_id:'a',occurred_at:'2026-11-15T00:00:00Z',provenance_status:'verified',status:'resolved',failure_type:'emergency',downtime_minutes:60,row_version:'1'};
 const periods=d.assets.map((a,i)=>({id:'r'+i,asset_id:a.id,period_start:start,period_end:end,runtime_hours:'100',failure_count:i?0:1,event_snapshot:i?[]:[{id:'f',version:'1'}],live_events:i?[]:[f],source_ref:'source'}));
 const pp=S.policy({BFG_AUDIT_KPI_POLICY:JSON.stringify({...p,emTypes:['emergency'],otherTypes:['normal'],availabilityBasis:'runtime_plus_failure_downtime',availabilityCoverageConfirmed:true})},now);
 const rows={...d,failures:[f],periods,repairSummary:{repairSampleCount:1,confirmedEvents:1,mttrSampleHours:2}};
 let r=S.compute(rows,pp,now);assert.equal(find(r,'failures').state,'accepted');assert.ok(find(r,'organization').value>99);assert.equal(r.evidence.coverage,true);
 r=S.compute({...rows,assets:d.assets.slice(0,5)},pp,now);assert.equal(find(r,'organization').value,null);
 r=S.compute({...rows,periods:periods.slice(0,5)},pp,now);assert.equal(find(r,'organization').value,null);
 r=S.compute({...rows,periods:[{...periods[0],runtime_hours:'720'},...periods.slice(1)]},pp,now);assert.equal(find(r,'organization').value,null);
 r=S.compute({...rows,failures:[{...f,failure_type:null}]},pp,now);assert.equal(find(r,'organization').value,null);
 r=S.compute({...rows,periods:[{...periods[0],live_events:[{...f,row_version:'2'}]},...periods.slice(1)]},pp,now);assert.equal(find(r,'organization').value,null);
});
