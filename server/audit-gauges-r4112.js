'use strict';
const {periodResult}=require('./reliability-r4111');
const {summarize}=require('./failure-review-r4107');
const DAY=86400000;
const definitions=[
 ['failures','تعداد خرابی ثبت‌شده','count','lower'],
 ['equipment','سلامت تجهیزات','percent','higher'],
 ['pm','انطباق اجرای PM','percent','higher'],
 ['organization','سلامت کل سازمان','percent','higher']
];
function policy(env,now){
 try{
 const p=JSON.parse(env.BFG_AUDIT_KPI_POLICY||'null');
 if(!p||p.approved!==true||typeof p.approvalRef!=='string'||!p.approvalRef.trim()||p.approvalRef.length>1000)return null;
 const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString().slice(0,10)===x;
 if(!date(p.start)||!date(p.end))return null;
 const start=Date.parse(p.start+'T00:00:00+03:30'),end=Date.parse(p.end+'T00:00:00+03:30');
 if(end<=start||end-start>366*DAY||end>now||now-end>45*DAY)return null;
 const t=p.targets||{},w=p.warning||{},num=x=>typeof x==='number'&&Number.isFinite(x),pct=x=>num(x)&&x>=0&&x<=100;
 if(!Number.isInteger(t.failures)||t.failures<0||!Number.isInteger(w.failures)||w.failures<t.failures||!['equipment','pm','organization'].every(k=>pct(t[k])&&pct(w[k])&&w[k]<=t[k]))return null;
 return {...p,startAt:new Date(start).toISOString(),endAt:new Date(end).toISOString()};
 }catch(_){return null;}
}
function empty(status='unavailable'){
 return {format:'BFG-AUDIT-GAUGES-1',status,asOf:null,period:null,metrics:definitions.map(([key,label,unit,direction])=>({key,label,unit,direction,value:null,target:null,warning:null,state:'unknown',reason:'NO_EVIDENCE'}))};
}
function compute(d,p,now){
 const start=Date.parse(d.start),end=Date.parse(d.end),roots=new Set(d.assets.map(a=>a.id)),unique=(a,k='id')=>a.every(x=>typeof x[k]==='string'&&x[k])&&new Set(a.map(x=>x[k])).size===a.length;
 const failures=d.failures.filter(f=>f.provenance_status==='verified'&&f.status!=='cancelled');
 const eventsValid=unique(d.failures)&&d.failures.every(f=>f.provenance_status==='verified'&&roots.has(f.equipment_id)&&Date.parse(f.occurred_at)>=start&&Date.parse(f.occurred_at)<end);
 const factorySet=new Set(d.assets.map(a=>a.scope));
 const rootValid=roots.size>0&&unique(d.assets)&&['B1','B2','B3','B4','B5','B6'].every(x=>factorySet.has(x))&&!factorySet.has('UNMAPPED')&&d.assets.every(a=>['B1','B2','B3','B4','B5','B6','BT'].includes(a.scope));
 // Complete, contiguous manager-attested runtime coverage of every current root equipment.
 const periods=d.periods||[],byAsset=new Map(),eventIds=new Set();let runtime=0,coverage=rootValid&&eventsValid&&typeof p?.coverageRef==='string'&&p.coverageRef.trim().length>0;
 for(const r of periods){
   const v=periodResult(r,r.live_events),s=Date.parse(r.period_start),e=Date.parse(r.period_end);
   if(!roots.has(r.asset_id)||!v.valid||!Number.isFinite(s)||!Number.isFinite(e)||s<start||e>end||e<=s||v.runtimeHours>(e-s)/36e5||!r.source_ref){coverage=false;continue;}
   const a=byAsset.get(r.asset_id)||[];a.push([s,e]);byAsset.set(r.asset_id,a);runtime+=v.runtimeHours;
   for(const event of r.event_snapshot){if(eventIds.has(event.id))coverage=false;eventIds.add(event.id);}
 }
 for(const id of roots){let cursor=start;for(const [s,e] of (byAsset.get(id)||[]).sort((a,b)=>a[0]-b[0])){if(s!==cursor)coverage=false;cursor=e;}if(cursor!==end)coverage=false;}
 if(eventIds.size!==failures.length||failures.some(f=>!eventIds.has(f.id)))coverage=false;
 const health=d.health.filter(h=>roots.has(h.equipment_id));
 const validHealth=h=>h.status==='calculated'&&h.score!=null&&h.score!==''&&Number.isFinite(Number(h.score))&&Number(h.score)>=0&&Number(h.score)<=100&&typeof p?.healthModel==='string'&&p.healthModel!==''&&h.model_version===p.healthModel&&h.factors&&typeof h.factors==='object'&&Object.keys(h.factors).length>0&&Number.isFinite(Date.parse(h.evidence_cutoff))&&Date.parse(h.evidence_cutoff)>=end-30*DAY&&Date.parse(h.evidence_cutoff)<=end&&Date.parse(h.calculated_at)<=end&&Date.parse(h.calculated_at)>=Date.parse(h.evidence_cutoff);
 const healthValid=rootValid&&health.length===roots.size&&unique(health,'equipment_id')&&health.every(validHealth);
 const hval=healthValid?health.reduce((n,h)=>n+Number(h.score),0)/roots.size:null;
 // Denominator = all due occurrences except explicitly cancelled. Skipped remains non-completed.
 const due=d.pm.filter(o=>o.status!=='cancelled');
 const completed=due.filter(o=>o.status==='completed');
 const pmValid=unique(d.pm)&&due.length>0&&due.every(o=>o.provenance_status==='verified'&&roots.has(o.equipment_id)&&['scheduled','due','overdue','work_order_generated','in_progress','completed','skipped'].includes(o.status))&&completed.every(o=>o.completion_source==='work_order'&&Number.isFinite(Date.parse(o.completed_at))&&Date.parse(o.completed_at)<end&&o.matching_orders===1&&Array.isArray(o.order_ends)&&o.order_ends.length===1&&Date.parse(o.order_ends[0])===Date.parse(o.completed_at));
 const pmval=pmValid?100*completed.length/due.length:null;
 // Acceptance needs explicit schedule completeness; a generated subset is not a full PM denominator.
 const pmComplete=rootValid&&pmValid&&p?.pmCoverageConfirmed===true&&typeof p.coverageRef==='string'&&p.coverageRef.trim().length>0;
 const repairs=d.repairSummary||{};
 const repairComplete=coverage&&failures.length>0&&repairs.repairSampleCount===failures.length&&repairs.confirmedEvents===failures.length&&repairs.mttrSampleHours>0;
 const knownDowntime=failures.every(f=>Number.isInteger(f.downtime_minutes)&&f.downtime_minutes>=0);
 const down=knownDowntime?failures.reduce((n,f)=>n+f.downtime_minutes/60,0):null;
 const elapsed=(end-start)/36e5;const physicallyPossible=knownDowntime&&runtime+down<=roots.size*elapsed&&[...roots].every(id=>periods.filter(r=>r.asset_id===id).reduce((n,r)=>n+Number(r.runtime_hours),0)+failures.filter(f=>f.equipment_id===id).reduce((n,f)=>n+f.downtime_minutes/60,0)<=elapsed);
 const availability=coverage&&physicallyPossible&&runtime+down>0&&p?.availabilityBasis==='runtime_plus_failure_downtime'&&p?.availabilityCoverageConfirmed===true?100*runtime/(runtime+down):null;
 const emTypes=p?.emTypes,otherTypes=p?.otherTypes;
 const classified=Array.isArray(emTypes)&&emTypes.length>0&&Array.isArray(otherTypes)&&[...emTypes,...otherTypes].every(x=>typeof x==='string'&&x.length>0)&&new Set([...emTypes,...otherTypes]).size===emTypes.length+otherTypes.length&&failures.every(f=>emTypes.includes(f.failure_type)||otherTypes.includes(f.failure_type));
 const em=classified?failures.filter(f=>emTypes.includes(f.failure_type)).length:null,mtbf=coverage&&failures.length>0&&runtime>0?runtime/failures.length:null;
 const t=p?.targets||{},positive=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
 const lower=(v,target)=>v===0?100:Math.min(100,100*target/v);
 const organization=availability!==null&&pmComplete&&repairComplete&&classified&&mtbf!==null&&positive(t.em)&&positive(t.mttr)&&positive(t.mtbf)?(30*availability+25*pmval+20*lower(em,t.em)+15*lower(repairs.mttrSampleHours,t.mttr)+10*Math.min(100,100*mtbf/t.mtbf))/100:null;
 const inputs={
 failures:[unique(d.failures)?failures.length:null,coverage,'FAILURE_COVERAGE_UNCONFIRMED'],
 equipment:[hval,healthValid,'HEALTH_MODEL_OR_COVERAGE_MISSING'],
 pm:[pmval,pmComplete,'PM_COMPLETION_OR_COVERAGE_UNCONFIRMED'],
 organization:[organization===null?null:Math.round(organization*100)/100,organization!==null,'ORGANIZATION_COMPONENTS_INCOMPLETE']
 };
 const metrics=definitions.map(([key,label,unit,direction])=>{
  const [value,complete,reason]=inputs[key],target=p?.targets[key]??null,warning=p?.warning[key]??null;
  const state=value===null||!complete||target===null?'unknown':direction==='lower'?(value<=target?'accepted':value<=warning?'warning':'rejected'):(value>=target?'accepted':value>=warning?'warning':'rejected');
  return {key,label,unit,direction,value,target,warning,state,reason:value===null||!complete?reason:target===null?'TARGET_UNAPPROVED':null};
 });
 return {format:'BFG-AUDIT-GAUGES-1',status:'available',asOf:new Date(now).toISOString(),period:{start:d.start,end:d.end},metrics,
 evidence:{policyRef:p?.approvalRef??null,coverageRef:p?.coverageRef??null,rootIds:[...roots],factoryCoverage:[...factorySet],failureIds:failures.map(f=>f.id),healthIds:health.map(h=>h.id),pmDueIds:due.map(o=>o.id),pmCompletedIds:completed.map(o=>o.id),cancelledPmIds:d.pm.filter(o=>o.status==='cancelled').map(o=>o.id),periodIds:periods.map(r=>r.id),coverage,healthValid,pmComplete,repairComplete,availability,em,mtbf,runtime,repairSampleCount:repairs.repairSampleCount??null}};
}
function publicProjection(r){const {evidence,...out}=r;return out;}
async function read(pool,env,publicView=false){
 if(publicView&&env.BFG_PUBLIC_HEALTH_ENABLED!=='true')return empty('not_published');
 let c;try{
 c=await pool.connect();await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await c.query("SET LOCAL statement_timeout='5s'");
 const q=async(s,a=[]) => (await c.query(s,a)).rows;
 const now=Date.parse((await q('SELECT statement_timestamp() AS now'))[0].now),p=policy(env,now);
 // Without approved period, display only recorded observations for the last 30 complete Tehran days, no acceptance color.
 const today=Math.floor((now+12600000)/DAY)*DAY-12600000;
 const start=p?.startAt||new Date(today-30*DAY).toISOString(),end=p?.endAt||new Date(today).toISOString(),args=[start,end];
 const assets=await q("WITH RECURSIVE tree AS (SELECT id,CASE WHEN id='bfg-transport' THEN 'BT' ELSE code END scope,ARRAY[id]::text[] path FROM public.assets WHERE deleted_at IS NULL AND (id='bfg-transport' OR (type='site' AND code IN ('B1','B2','B3','B4','B5','B6'))) UNION ALL SELECT a.id,t.scope,t.path||a.id FROM public.assets a JOIN tree t ON a.parent=t.id WHERE a.deleted_at IS NULL AND NOT a.id=ANY(t.path)),scopes AS (SELECT id,CASE WHEN count(DISTINCT scope)=1 THEN min(scope) ELSE 'UNMAPPED' END scope FROM tree GROUP BY id) SELECT a.id,coalesce(s.scope,'UNMAPPED') AS scope FROM public.assets a LEFT JOIN scopes s ON s.id=a.id WHERE a.deleted_at IS NULL AND a.type='eq' AND COALESCE(NULLIF(a.ext->>'structureKind',''),NULLIF(a.ext->>'nodeKind',''),'equipment') NOT IN ('sub-equipment','subsystem','main-component','sub-component','sub','sys','panel') AND NOT EXISTS (SELECT 1 FROM public.assets b WHERE b.id=a.parent AND b.type='eq' AND b.deleted_at IS NULL)");
 const failures=await q("SELECT id::text,equipment_id,occurred_at,provenance_status,status,failure_type,downtime_minutes,row_version::text FROM public.failures WHERE deleted_at IS NULL AND status IS DISTINCT FROM 'cancelled' AND occurred_at >= $1 AND occurred_at < $2 ORDER BY id",args);
 const health=await q("SELECT DISTINCT ON(equipment_id) id::text,equipment_id,score,status,factors,model_version,evidence_cutoff,calculated_at FROM public.equipment_health_snapshots WHERE evidence_cutoff <= $1 AND calculated_at <= $1 ORDER BY equipment_id,evidence_cutoff DESC,calculated_at DESC,id",[end]);
 const pm=await q("SELECT o.id,o.equipment_id,o.status,o.provenance_status,o.completed_at,o.completion_source,(SELECT count(*)::int FROM public.work_orders w WHERE w.occurrence_id=o.id AND w.asset_id=o.equipment_id AND w.deleted_at IS NULL AND w.type='PM' AND w.status='closed' AND w.provenance_status='verified' AND w.confirmation_status='confirmed' ) matching_orders FROM public.pm_occurrences o WHERE o.due_at >= $1 AND o.due_at < $2 ORDER BY o.id",args);
 const exists=(await q("SELECT to_regclass('public.bfg_r4111_reliability_periods') periods,to_regclass('public.bfg_r4107_failure_reviews') reviews"))[0];
 const periods=exists.periods?await q("SELECT p.*,COALESCE((SELECT jsonb_agg(jsonb_build_object('id',f.id::text,'row_version',f.row_version::text,'status',f.status,'provenance_status',f.provenance_status) ORDER BY f.id) FROM public.failures f WHERE f.equipment_id=p.asset_id AND f.deleted_at IS NULL AND f.status IS DISTINCT FROM 'cancelled' AND f.occurred_at>=p.period_start AND f.occurred_at<p.period_end),'[]'::jsonb) AS live_events FROM public.bfg_r4111_reliability_periods p WHERE p.voided_at IS NULL AND p.period_start<$2 AND p.period_end>$1 ORDER BY p.period_start,p.id",args):[];
 let repairSummary=null;
 if(exists.reviews){
 const reviews=await q("SELECT DISTINCT ON(order_id) order_id,decision,failure_id,repair_minutes,source_snapshot FROM public.bfg_r4107_failure_reviews ORDER BY order_id,version DESC");
 const orders=await q("SELECT w.id,w.type,w.status,w.asset_id AS \"assetId\",w.provenance_status AS \"provenanceStatus\",w.confirmation_status AS \"confirmationStatus\",w.row_version::text AS \"rowVersion\",w.times,a.code AS \"assetCode\",a.deleted_at AS \"assetDeleted\" FROM public.work_orders w JOIN public.assets a ON a.id=w.asset_id WHERE w.deleted_at IS NULL AND w.type='BD'");
 repairSummary=summarize(orders,reviews.filter(r=>failures.some(f=>f.id===r.failure_id)),failures,end);
 }
 const result=compute({start,end,assets,failures,health,pm,periods,repairSummary},p,now);await c.query('ROLLBACK');return publicView?publicProjection(result):result;
 }catch(_){if(c)await c.query('ROLLBACK').catch(()=>{});return empty();}finally{c?.release();}
}
function oldShape(r){const v=r.metrics.find(x=>x.key==='organization')?.value??null;return {format:'BFG-ORG-HEALTH-1',status:v===null?(r.status==='not_published'?'not_published':'unavailable'):'available',score:v,period:v===null?null:{start:new Date(Date.parse(r.period.start)+12600000).toISOString().slice(0,10),end:new Date(Date.parse(r.period.end)+12600000).toISOString().slice(0,10)},trend:v===null?[]:[{end:new Date(Date.parse(r.period.end)+12600000).toISOString().slice(0,10),value:v}]};}
module.exports={policy,compute,read,empty,publicProjection,oldShape};
