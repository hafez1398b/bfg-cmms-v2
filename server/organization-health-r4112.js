'use strict';
const WEIGHTS={"availability":30,"pmCompliance":25,"em":20,"mttr":15,"mtbf":10};
function day(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return null;const t=Date.parse(v+'T00:00:00+03:30');if(!Number.isFinite(t)||new Date(t+12600000).toISOString().slice(0,10)!==v)return null;return t;}
function score(s,now){
 if(!s||s.approved!==true||s.completeCoverage!==true||s.scope!=='organization'||s.formula!=='BFG-HEALTH-1'||typeof s.evidenceRef!=='string'||!s.evidenceRef.trim()||s.evidenceRef.length>1000)return null;
 const start=day(s.start),end=day(s.end);if(start===null||end===null||end<=start||end-start>366*864e5||end>now)return null;
 const v=s.values,t=s.targets,number=x=>typeof x==='number'&&Number.isFinite(x),pct=x=>number(x)&&x>=0&&x<=100,positive=x=>number(x)&&x>0;
 if(!v||!t||!pct(v.availability)||!pct(v.pmCompliance)||!Number.isInteger(v.em)||v.em<0||!positive(v.mttr)||!positive(v.mtbf)||!Number.isInteger(t.em)||t.em<=0||!positive(t.mttr)||!positive(t.mtbf))return null;
 const lower=(x,y)=>x===0?100:Math.min(100,100*y/x);
 const scores={availability:v.availability,pmCompliance:v.pmCompliance,em:lower(v.em,t.em),mttr:lower(v.mttr,t.mttr),mtbf:Math.min(100,100*v.mtbf/t.mtbf)};
 const value=Math.round(Object.keys(WEIGHTS).reduce((n,k)=>n+scores[k]*WEIGHTS[k]/100,0)*10)/10;
 return {start:s.start,end:s.end,value};
}
function snapshot(env,publicView,now=Date.now()){
 const empty={format:'BFG-ORG-HEALTH-1',status:'unavailable',score:null,period:null,trend:[]};
 if(publicView&&env.BFG_PUBLIC_HEALTH_ENABLED!=='true')return {...empty,status:'not_published'};
 const raw=env.BFG_HEALTH_APPROVED_SNAPSHOTS;
 if(typeof raw!=='string'||!raw||raw.length>64000)return empty;
 try{
  const data=JSON.parse(raw);if(!Array.isArray(data)||!data.length||data.length>24)return empty;
  const rows=data.map(x=>score(x,now));if(rows.some(x=>x===null))return empty;
  // Same approved target set and interval length for a meaningful trend. No silent mixing.
  const baseline=data[0].targets,days=day(rows[0].end)-day(rows[0].start);
  if(data.some((x,i)=>['em','mttr','mtbf'].some(k=>x.targets[k]!==baseline[k])||day(rows[i].end)-day(rows[i].start)!==days))return empty;
  rows.sort((a,b)=>a.start.localeCompare(b.start));if(rows.some((x,i)=>i>0&&x.start<rows[i-1].end))return empty;
  const latest=rows.at(-1);if(now-day(latest.end)>45*864e5)return {...empty,status:'stale'};
  return {format:empty.format,status:'available',score:latest.value,period:{start:latest.start,end:latest.end},trend:rows.slice(-6).map(x=>({end:x.end,value:x.value}))};
 }catch(_){return empty;}
}
module.exports={score,snapshot};
