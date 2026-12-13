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
