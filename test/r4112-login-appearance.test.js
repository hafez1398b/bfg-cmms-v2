'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('../public/insights/organization-health-r4112');
function fixture(score){return {format:'BFG-ORG-HEALTH-1',status:'available',score,period:{start:'2026-11-01',end:'2026-12-01'},trend:[{end:'2026-12-01',value:score}]};}
test('gauge shows the correct needle at 0, 50 and 100 and no needle without valid data',()=>{
 for(const [score,angle] of [[0,-90],[50,0],[100,90]])assert.ok(C.gaugeMarkup(fixture(score)).includes('rotate('+angle+' 110 88)'));
 assert.ok(!C.gaugeMarkup(null).includes('class="bfg-gauge-needle"'));
 assert.ok(!C.gaugeMarkup(fixture(101)).includes('class="bfg-gauge-needle"'));
});
test('classic login setting is reversible and only a local display preference',()=>{
 const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
 assert.equal(C.readMode(storage),'gauge');assert.equal(C.saveMode(storage,'classic'),true);assert.equal(C.readMode(storage),'classic');assert.equal(C.saveMode(storage,'gauge'),true);assert.equal(C.readMode(storage),'gauge');assert.equal(C.saveMode(storage,'invalid'),false);assert.equal(data.size,1);
 const denied={getItem(){throw Error('denied');},setItem(){throw Error('denied');}};
 assert.equal(C.readMode(denied),'gauge');assert.equal(C.saveMode(denied,'classic'),false);
});
