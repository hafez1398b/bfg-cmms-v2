'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {calculate,gauge,scopeMatch}=require('../public/insights/control-r4102');
const now=Date.parse('2026-12-15T10:00:00Z');
const at='2026-12-01T10:00:00Z';
const scopes=['B1','B2','BT','UNMAPPED'];
const evidence={rows:scopes.map((scope,i)=>({id:'w'+i,scope,type:'BD',status:'closed',provenanceStatus:'verified',confirmationStatus:'confirmed',times:{durationHours:[2,6,40,80][i],end:at}})),requests:[],equipment:scopes.map((scope,i)=>({id:'a'+i,scope,status:'active'})),failures:[],occurrences:scopes.map((scope,i)=>({id:'p'+i,scope}))};
const pm={items:scopes.map((scope,i)=>({id:'p'+i,status:i===1?'pending':'completed',dueAt:at,deadline:at,completedAt:i===1?null:at}))};
test('six factory aggregation excludes transport and unmapped',()=>{
 const m=calculate(evidence,pm,null,6,now);
 assert.equal(m.aggregate.total,2);
 assert.equal(m.aggregate.sample.meanHours,4);
 assert.equal(m.compliance,50);
 assert.equal(m.onTime,50);
 assert.equal(m.coverage.factories,2);
 assert.equal(m.coverage.excludedOrders,2);
});
test('factory switch isolates work orders and PM',()=>{
 const a=calculate(evidence,pm,1,6,now);
 const b=calculate(evidence,pm,2,6,now);
 assert.equal(a.aggregate.sample.meanHours,2);
 assert.equal(b.aggregate.sample.meanHours,6);
 assert.equal(a.compliance,100);
 assert.equal(b.compliance,0);
 assert.equal(scopeMatch({scope:'BT'},null),false);
});
test('missing evidence is never rendered as a zero reading or a needle',()=>{
 const html=gauge('MTBF',null,'missing','hours',null);
 assert.match(html,/داده ناکافی/);
 assert.doesNotMatch(html,/<line /);
 assert.doesNotMatch(gauge('MTTR',4,'sample','hours',null),/<line /);
 assert.match(gauge('PM',0,'sample'),/<line /);
 assert.match(gauge('PM',100,'sample'),/<line /);
});
test('PM missing source yields null',()=>{
 assert.equal(calculate(evidence,null,null,6,now).compliance,null);
});

const {pareto,requestCounts,metricCatalog,metricAnalysis}=require('../public/insights/control-r4102');
test('R4111 Pareto uses measured downtime only and cumulative total',()=>{const p=pareto([{assetId:'a',downtimeMinutes:30},{assetId:'a',downtimeMinutes:10},{assetId:'b',downtimeMinutes:60},{assetId:'c',downtimeMinutes:null}]);assert.equal(p.total,100);assert.equal(p.excluded,1);assert.deepEqual(p.rows.map(r=>[r.id,r.cumulative]),[['b',60],['a',100]]);});
test('R4111 request urgency counts preserve scope and pending state',()=>{const e={...evidence,requests:[{id:'r1',scope:'B1',status:'new',urgency:'critical'},{id:'r2',scope:'B2',status:'review',urgency:'high'},{id:'r3',scope:'B1',status:'wo',urgency:'critical'},{id:'r4',scope:'BT',status:'new',urgency:'critical'}]};assert.deepEqual(requestCounts(calculate(e,pm,null,6,now).pending),{all:2,critical:1,high:1,normal:0});assert.equal(requestCounts(calculate(e,pm,1,6,now).pending).all,1);});
test('R4111 KPI catalog preserves missing metrics and does not invent targets',()=>{const m=calculate(evidence,pm,null,6,now);const rows=metricCatalog(m);assert.equal(rows.length,28);assert.equal(new Set(rows.map(r=>r.id)).size,28);assert.equal(rows.find(r=>r.id==='PM Compliance').value,50);assert.equal(rows.find(r=>r.id==='MTBF').value,null);assert.match(metricAnalysis(rows.find(r=>r.id==='MTBF')), /اطلاعات کافی/);});
