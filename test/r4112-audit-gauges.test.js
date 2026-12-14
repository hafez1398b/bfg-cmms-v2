'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('../server/audit-gauges-r4112'),C=require('../public/insights/organization-health-r4112');
const start='2026-11-01T00:00:00+03:30',end='2026-12-01T00:00:00+03:30',now=Date.parse('2026-12-14T12:00:00+03:30');
const p={approved:true,approvalRef:'synthetic approval',start:'2026-11-01',end:'2026-12-01',targets:{failures:5,equipment:85,pm:90,organization:80,em:5,mttr:2,mtbf:100},warning:{failures:8,equipment:75,pm:80,organization:70},healthModel:'approved-model',pmCoverageConfirmed:true,coverageRef:'synthetic evidence'};
const d={start,end,assets:[{id:'a'}],failures:[],health:[{id:'h',equipment_id:'a',score:'92',status:'calculated',model_version:'approved-model',factors:{source:'test'},evidence_cutoff:end,calculated_at:end}],pm:[{id:'p',equipment_id:'a',status:'completed',provenance_status:'verified',completion_source:'work_order',completed_at:'2026-11-25T00:00:00Z',matching_orders:1,order_ends:['2026-11-25T00:00:00Z']}],periods:[],repairSummary:null};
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
