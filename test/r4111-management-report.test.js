'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('../public/insights/control-r4102');
const e=(id,assetId,downtimeMinutes)=>({id,assetId,equipmentName:assetId,scope:'B1',downtimeMinutes,provenanceStatus:'verified',status:'resolved'});
test('Pareto uses unique verified events and complete downtime, with exact denominator',()=>{
 const rows=[e('1','A',60),e('2','A',120),e('3','B',60),e('4',null,0)];
 let p=C.pareto(rows);assert.equal(p.total,4);assert.equal(p.rows[0].value,2);assert.equal(p.rows[0].share,50);assert.equal(p.rows.at(-1).cumulative,100);
 p=C.pareto(rows,'hours');assert.equal(p.total,4);assert.equal(p.rows[0].share,75);
 assert.equal(C.pareto([...rows,rows[0]]),null);
 assert.equal(C.pareto([e('1','A',null)],'hours').reason,'incomplete');
 assert.equal(C.pareto([e('1','A',0)],'hours').reason,'zero');
 assert.equal(C.pareto([]).reason,'empty');
 assert.equal(C.pareto([{...rows[0],provenanceStatus:'draft'}]),null);
 p=C.pareto(rows,'count',2);assert.equal(p.rows.length,2);assert.equal(p.rows[1].value,2);assert.equal(p.rows[1].cumulative,100);
});
test('factory comparison does not invent repair time or runtime',()=>{
 const m={scope:null,repair:null,coverageSummary:null,eq:[],verified:[e('1','A',60),e('2','A',null)]};
 const r=C.factoryComparison(m);assert.equal(r.length,8);assert.equal(r[0].events,2);assert.equal(r[0].stopHours,null);assert.equal(r[0].mttr,null);assert.equal(r[0].mtbf,null);assert.equal(r[1].events,0);assert.equal(C.factoryComparison({...m,scope:1}).length,0);
});
test('print report includes source range and no unescaped asset labels',()=>{
 const m={scope:1,trend:[{label:'آذر'}],verified:[e('1','<script>',60)],eq:[],repair:null,coverageSummary:null,reliabilityMonths:[],sourceAsOf:null};
 const h=C.printManagement(m);assert.ok(h.includes('بسپار 1'));assert.ok(h.includes('داده ناکافی'));assert.ok(h.includes('&lt;script&gt;'));assert.ok(!h.includes('<script>'));assert.ok(h.includes('تأییدکننده'));
});
