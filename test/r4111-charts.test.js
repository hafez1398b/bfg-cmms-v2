'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('../public/insights/control-r4102');
test('charts distinguish missing, zero, positive, invalid and keep scaled values',()=>{
 const points=[{label:'A',value:null},{label:'B',value:0},{label:'C',value:0.25},{label:'D',value:1.25},{label:'E',value:NaN},{label:'F',value:-1},{label:'G',value:'3'}];
 const m=C.chartModel(points);
 assert.deepEqual(m.rows.map(x=>x.value),[null,0,0.25,1.25,null,null,null]);
 assert.equal(m.hasData,true);assert.ok(m.max>=1.25);assert.equal(m.ticks[0],0);assert.equal(m.ticks[4],m.max);
 const h=C.chartHTML('Test',points,'h');assert.ok(h.includes('data-value-state="missing"'));assert.ok(h.includes('data-value-state="zero"'));assert.equal((h.match(/class="r4111-bar /g)||[]).length,2);assert.ok(!/NaN|Infinity|height:0%/.test(h));
 assert.ok(C.chartHTML('Empty',[{label:'A',value:null}],'h').includes('r4111-empty'));assert.ok(!C.chartHTML('Zero',[{label:'A',value:0}],'count',true).includes('r4111-empty'));
 assert.equal(C.chartModel([{value:1.5}],true).rows[0].value,null);assert.ok(C.chartHTML('<x>',[{label:'<script>',value:1}],'h').includes('&lt;script&gt;'));
});
test('MTTR chart leaves months without verified repair samples blank',()=>{
 const d='2026-12-12T08:00:00+03:30',k=C.monthKey(d),p=C.repairTrend({rows:[{event:{occurred_at:d},minutes:60},{event:{occurred_at:d},minutes:120}]},[k-1,k,k+1]);assert.deepEqual(p.map(x=>x.value),[null,1.5,null]);assert.deepEqual(C.repairTrend(null,[k]).map(x=>x.value),[null]);
});
