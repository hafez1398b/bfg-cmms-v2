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
