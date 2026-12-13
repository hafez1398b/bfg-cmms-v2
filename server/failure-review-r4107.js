'use strict';
const crypto=require('node:crypto');
const T='public.bfg_r4107_failure_reviews';
const schema=`CREATE TABLE IF NOT EXISTS ${T} (
 order_id text NOT NULL REFERENCES public.work_orders(id), version integer NOT NULL CHECK(version>0),
 decision text NOT NULL CHECK(decision IN ('pending','excluded','confirmed','linked')),
 failure_id uuid REFERENCES public.failures(id), repair_minutes numeric CHECK(repair_minutes>0 AND repair_minutes<=5256000),
 evidence text NOT NULL CHECK(length(evidence)>0 AND length(evidence)<=4000), actor text NOT NULL,
 source_snapshot jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(order_id,version), CHECK((decision IN ('confirmed','linked'))=(failure_id IS NOT NULL)),
 CHECK(decision='confirmed' OR repair_minutes IS NULL));`;
const fail=(status,code)=>Object.assign(Error(code),{status,code});
async function allowed(security,user,write=false){if(user?.role!=='admin'||!await security.hasPermission(user,'equipment.view')||!await security.hasPermission(user,'work_order.view')||(write&&!await security.hasPermission(user,'work_order.correct')))throw fail(403,'PERMISSION_DENIED');}
const orderSelect=`SELECT w.id,w.no,w.type,w.status,w.asset_id AS "assetId",w.descr AS title,w.req_id AS "requestId",w.confirmation_status AS "confirmationStatus",w.provenance_status AS "provenanceStatus",w.row_version::text AS "rowVersion",w.times,w.source_metadata->>'originalJalaliDate' AS "originalJalaliDate",w.source_metadata->>'recordedDurationMinutes' AS "recordedDurationMinutes",w.source_metadata->>'releaseSource' AS "releaseSource",w.confirmed_root_cause AS "rootCause",w.performed_action AS "performedAction",a.code AS "assetCode",a.name AS "assetName",a.deleted_at AS "assetDeleted" FROM public.work_orders w LEFT JOIN public.assets a ON a.id=w.asset_id WHERE w.deleted_at IS NULL AND w.type IN ('BD','CM','EM')`;
const eligible=o=>!!o&&o.type==='BD'&&o.status==='closed'&&o.provenanceStatus==='verified'&&o.confirmationStatus==='confirmed'&&!!o.assetCode&&!o.assetDeleted;
function duration(o){const v=o?.times?.durationHours;return typeof v==='number'&&Number.isFinite(v)&&v>0?v*60:null;}
function iso(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/.test(v))throw fail(422,'EXACT_TIME_AND_OFFSET_REQUIRED');const t=Date.parse(v);if(!Number.isFinite(t)||t>Date.now()||t<Date.UTC(1990,0,1))throw fail(422,'INVALID_FAILURE_TIME');const [y,m,d]=v.slice(0,10).split('-').map(Number);if(new Date(Date.UTC(y,m-1,d)).toISOString().slice(0,10)!==v.slice(0,10))throw fail(422,'INVALID_FAILURE_TIME');return new Date(t).toISOString();}
function validate(b){if(!b||!['pending','excluded','confirmed','linked'].includes(b.decision)||!Number.isInteger(b.version)||b.version<0||typeof b.orderVersion!=='string'||!/^\d+$/.test(b.orderVersion)||typeof b.evidence!=='string'||!b.evidence.trim()||b.evidence.length>4000)throw fail(422,'INVALID_REVIEW');const v={decision:b.decision,version:b.version,orderVersion:b.orderVersion,evidence:b.evidence.trim()};if(b.decision==='confirmed'||b.decision==='linked'){if(b.attested!==true)throw fail(422,'MANAGER_ATTESTATION_REQUIRED');if(b.decision==='confirmed'){v.occurredAt=iso(b.occurredAt);v.repairMinutes=b.repairMinutes==null?null:b.repairMinutes;v.downtimeMinutes=b.downtimeMinutes==null?null:b.downtimeMinutes;if(v.repairMinutes!==null&&(!Number.isFinite(v.repairMinutes)||v.repairMinutes<=0||v.repairMinutes>5256000)||v.downtimeMinutes!==null&&(!Number.isInteger(v.downtimeMinutes)||v.downtimeMinutes<0||v.downtimeMinutes>5256000))throw fail(422,'INVALID_DURATION');v.cause=typeof b.cause==='string'?b.cause.trim():'';if(v.cause.length>2000)throw fail(422,'INVALID_CAUSE');}else{if(typeof b.failureId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(b.failureId))throw fail(422,'INVALID_FAILURE_ID');v.failureId=b.failureId;}}return v;}
// Only accept a known terminal status explicitly present in the native CHECK.
// Never loosen the native constraint or substitute an open/in-progress status.
function terminalFailureStatus(definition){
  if(typeof definition!=='string'||! /\bstatus\b/i.test(definition)||! /(?:\bIN\s*\(|=\s*ANY\s*\()/i.test(definition)||/\bNOT\b|<>|!=/i.test(definition))throw fail(409,'FAILURE_STATUS_CONSTRAINT_UNRECOGNIZED');
  const values=new Set([...definition.matchAll(/'([a-z_]+)'/g)].map(m=>m[1]));
  const terminal=['resolved','closed','repaired','completed'].find(x=>values.has(x));
  if(!terminal)throw fail(409,'NO_SUPPORTED_TERMINAL_FAILURE_STATUS: '+definition);
  return terminal;
}
async function nativeFailureStatus(q){
  const rows=await q(`SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='public.failures'::regclass AND conname='failures_status_check' AND contype='c'`);
  if(rows.length!==1)throw fail(409,'FAILURE_STATUS_CONSTRAINT_MISSING_OR_AMBIGUOUS');
  return terminalFailureStatus(rows[0].definition);
}
const latest=`SELECT DISTINCT ON(order_id) order_id,version,decision,failure_id,repair_minutes,evidence,actor,source_snapshot,created_at FROM ${T} ORDER BY order_id,version DESC`;
function validRepairEvidence(o,e,r,asOf){
 if(!o||!e||!r||!Number.isFinite(asOf))return false;
 const snap=r.source_snapshot?.event,when=Date.parse(e.occurred_at);
 return o.type==='BD'&&o.status==='closed'&&o.provenanceStatus==='verified'&&o.confirmationStatus==='confirmed'&&e.provenance_status==='verified'&&['resolved','verified','closed','repaired','completed'].includes(e.status)&&e.equipment_id===o.assetId&&r.source_snapshot?.orderVersion===o.rowVersion&&Number.isFinite(when)&&when<=asOf&&Number.isFinite(Date.parse(snap?.occurred_at))&&when===Date.parse(snap.occurred_at)&&(!snap.id||snap.id===e.id)&&(!snap.equipment_id||snap.equipment_id===e.equipment_id)&&(snap.row_version==null||String(snap.row_version)===String(e.row_version));
}
function summarize(orders,reviews,events,asOf=Date.now()){
 const candidates=orders.filter(eligible),ds=candidates.map(duration).filter(v=>v!==null);
 const eventMap=new Map(events.map(x=>[x.id,x])),eligibleMap=new Map(candidates.map(x=>[x.id,x])),groups=new Map();
 for(const r of reviews){if(r.decision!=='confirmed'||!r.failure_id)continue;const g=groups.get(r.failure_id)||[];g.push(r);groups.set(r.failure_id,g);}
 const accepted=[];let excluded=0,withoutDuration=0;
 for(const [id,g] of groups){if(g.length!==1||!validRepairEvidence(eligibleMap.get(g[0].order_id),eventMap.get(id),g[0],asOf)){excluded++;continue;}accepted.push(g[0]);}
 const repair=accepted.map(r=>r.repair_minutes==null?null:Number(r.repair_minutes)).filter(x=>{const ok=Number.isFinite(x)&&x>0&&x<=5256000;if(!ok)withoutDuration++;return ok;});
 return {candidates:candidates.length,durationOrders:ds.length,durationMinutes:ds.reduce((a,b)=>a+b,0),meanOrderHours:ds.length?ds.reduce((a,b)=>a+b,0)/ds.length/60:null,reviewed:reviews.length,confirmedEvents:accepted.length,repairSampleCount:repair.length,repairSampleHours:repair.reduce((a,b)=>a+b,0)/60,mttrSampleHours:repair.length?repair.reduce((a,b)=>a+b,0)/repair.length/60:null,excluded,withoutDuration,MTBF:null};
}
async function report(pool,user,security){await allowed(security,user);const c=await pool.connect();try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const q=async(s,a=[])=>(await c.query(s,a)).rows;const orders=await q(orderSelect+' ORDER BY w.no,w.id');const reviews=await q(latest);const events=await q(`SELECT id,failure_no,equipment_id,occurred_at,downtime_minutes,cause,status,provenance_status,row_version::text FROM public.failures WHERE deleted_at IS NULL ORDER BY occurred_at DESC`);const assets=await q('SELECT id,code,name,parent,type FROM public.assets WHERE deleted_at IS NULL');const counts=(await q('SELECT (SELECT count(*)::int FROM public.pm_occurrences) occurrences,(SELECT count(*)::int FROM public.pm_plans WHERE deleted_at IS NULL AND archived_at IS NULL AND status=\'active\' AND owner IS NULL) "activeWithoutOwner",statement_timestamp() "asOf"'))[0];await c.query('COMMIT');return {data:{format:'BFG-R4107-FAILURE-REVIEW-1',orders:orders.map(o=>({...o,eligible:eligible(o),recordedRepairMinutes:duration(o)})),reviews,events,assets,counts,summary:summarize(orders,reviews,events,Date.parse(counts.asOf))}};}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
async function revisions(pool,user,security,id){await allowed(security,user);return {data:(await pool.query(`SELECT version,decision,failure_id,repair_minutes,evidence,actor,source_snapshot,created_at FROM ${T} WHERE order_id=$1 ORDER BY version DESC`,[id])).rows};}
async function save(pool,user,security,id,b){await allowed(security,user,true);const v=validate(b);const c=await pool.connect();try{await c.query('BEGIN');await c.query("SET LOCAL lock_timeout='5s'");const q=async(s,a=[])=>(await c.query(s,a)).rows;const o=(await q(orderSelect+' AND w.id=$1 FOR UPDATE OF w',[id]))[0];if(!o)throw fail(404,'ORDER_NOT_FOUND');if(o.rowVersion!==v.orderVersion)throw fail(409,'ORDER_VERSION_CHANGED');const old=(await q(`SELECT * FROM ${T} WHERE order_id=$1 ORDER BY version DESC LIMIT 1`,[id]))[0];if((old?.version||0)!==v.version)throw fail(409,'REVIEW_VERSION_CHANGED');if(old?.failure_id)throw fail(409,'EVENT_ALREADY_LINKED_REQUIRES_CONTROLLED_CORRECTION');let fid=null;let event=null;if(v.decision==='confirmed'||v.decision==='linked'){if(!eligible(o))throw fail(422,'ORDER_NOT_ELIGIBLE');await q('SELECT pg_advisory_xact_lock(hashtext($1))',['R4107:'+o.assetId]);if(v.decision==='linked'){event=(await q(`SELECT id,failure_no,equipment_id,occurred_at,downtime_minutes,cause,status,provenance_status FROM public.failures WHERE id=$1 AND equipment_id=$2 AND deleted_at IS NULL AND provenance_status='verified' AND status<>'cancelled' FOR UPDATE`,[v.failureId,o.assetId]))[0];if(!event)throw fail(422,'EXISTING_EVENT_NOT_ELIGIBLE');fid=event.id;}else{const dup=await q('SELECT id FROM public.failures WHERE equipment_id=$1 AND occurred_at=$2 AND deleted_at IS NULL',[o.assetId,v.occurredAt]);if(dup.length)throw fail(409,'EVENT_EXISTS_USE_LINK');const terminalStatus=await nativeFailureStatus(q);fid=crypto.randomUUID();const no='R4107-'+crypto.createHash('sha256').update(id).digest('hex').slice(0,20);event=(await q(`INSERT INTO public.failures(id,failure_no,equipment_id,occurred_at,description,symptoms,cause,downtime_minutes,technician_report,status,provenance_status,created_by,updated_by) VALUES($1,$2,$3,$4,$5,'[]'::jsonb,$6,$7,$8,$10,'verified',$9,$9) RETURNING id,failure_no,equipment_id,occurred_at,downtime_minutes,cause,status,provenance_status,row_version::text`,[fid,no,o.assetId,v.occurredAt,o.title,v.cause||null,v.downtimeMinutes,v.evidence,String(user.id),terminalStatus]))[0];if(event.id!==fid||event.status!==terminalStatus)throw Error('EVENT_INSERT_MISMATCH');}}
const snap={orderVersion:o.rowVersion,orderNo:o.no,assetId:o.assetId,requestId:o.requestId,title:o.title,times:o.times,originalJalaliDate:o.originalJalaliDate,recordedDurationMinutes:o.recordedDurationMinutes,rootCause:o.rootCause,performedAction:o.performedAction,event};const version=v.version+1;await q(`INSERT INTO ${T}(order_id,version,decision,failure_id,repair_minutes,evidence,actor,source_snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,[id,version,v.decision,fid,v.decision==='confirmed'?v.repairMinutes:null,v.evidence,String(user.id),JSON.stringify(snap)]);await q(`INSERT INTO public.audit_x(id,t,u,uid,role,action,mod,entity,note,after) VALUES($1,now(),$2,$2,'admin','create','failure_review',$3,$4,$5::jsonb)`,['audit-r4107-'+crypto.randomUUID(),String(user.id),id,v.evidence,JSON.stringify({version,decision:v.decision,failureId:fid,repairMinutes:v.repairMinutes??null})]);await c.query('COMMIT');return {data:{orderId:id,version,decision:v.decision,failureId:fid}};}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
function validateRepairAmendment(b){
 if(!b||b.attested!==true||!Number.isInteger(b.version)||b.version<1||typeof b.orderVersion!=='string'||!/^\d+$/.test(b.orderVersion)||typeof b.eventVersion!=='string'||!/^\d+$/.test(b.eventVersion)||typeof b.failureId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(b.failureId)||typeof b.repairMinutes!=='number'||!Number.isFinite(b.repairMinutes)||b.repairMinutes<=0||b.repairMinutes>5256000||typeof b.evidence!=='string'||!b.evidence.trim()||b.evidence.length>4000)throw fail(422,'INVALID_REPAIR_AMENDMENT');
 return {version:b.version,orderVersion:b.orderVersion,eventVersion:b.eventVersion,failureId:b.failureId,repairMinutes:b.repairMinutes,evidence:b.evidence.trim()};
}
async function amendRepair(pool,user,security,id,body){
 await allowed(security,user,true);const v=validateRepairAmendment(body);
 const c=await pool.connect();try{
   await c.query('BEGIN');await c.query("SET LOCAL lock_timeout='5s'");
   const q=async(s,a=[])=>(await c.query(s,a)).rows;
   const o=(await q(orderSelect+' AND w.id=$1 FOR UPDATE OF w',[id]))[0];
   if(!o)throw fail(404,'ORDER_NOT_FOUND');
   if(!eligible(o))throw fail(422,'ORDER_NOT_ELIGIBLE');
   if(o.rowVersion!==v.orderVersion)throw fail(409,'ORDER_VERSION_CHANGED');
   const old=(await q(`SELECT * FROM ${T} WHERE order_id=$1 ORDER BY version DESC LIMIT 1`,[id]))[0];
   if(!old||old.version!==v.version||old.failure_id!==v.failureId||!['confirmed','linked'].includes(old.decision))throw fail(409,'REVIEW_VERSION_CHANGED');
   await q('SELECT pg_advisory_xact_lock(hashtext($1))',['R4107:'+o.assetId]);
   const event=(await q("SELECT id,failure_no,equipment_id,occurred_at,downtime_minutes,cause,status,provenance_status,row_version::text FROM public.failures WHERE id=$1 AND equipment_id=$2 AND deleted_at IS NULL FOR UPDATE",[v.failureId,o.assetId]))[0];
   if(!event||event.provenance_status!=='verified'||!['resolved','verified','closed','repaired','completed'].includes(event.status)||!Number.isFinite(Date.parse(event.occurred_at))||Date.parse(event.occurred_at)>Date.now())throw fail(422,'EXISTING_EVENT_NOT_ELIGIBLE');
   if(String(event.row_version)!==v.eventVersion)throw fail(409,'EVENT_VERSION_CHANGED');
   const others=await q(`SELECT order_id FROM (SELECT DISTINCT ON(order_id) order_id,decision,failure_id FROM ${T} WHERE order_id<>$1 ORDER BY order_id,version DESC) r WHERE decision='confirmed' AND failure_id=$2`,[id,v.failureId]);
   if(others.length)throw fail(409,'REPAIR_ALREADY_CONFIRMED_ON_OTHER_ORDER');
   const snap={orderVersion:o.rowVersion,orderNo:o.no,assetId:o.assetId,requestId:o.requestId,title:o.title,times:o.times,originalJalaliDate:o.originalJalaliDate,recordedDurationMinutes:o.recordedDurationMinutes,rootCause:o.rootCause,performedAction:o.performedAction,event,amendsVersion:old.version};
   const version=old.version+1;
   await q(`INSERT INTO ${T}(order_id,version,decision,failure_id,repair_minutes,evidence,actor,source_snapshot) VALUES($1,$2,'confirmed',$3,$4,$5,$6,$7::jsonb)`,[id,version,event.id,v.repairMinutes,v.evidence,String(user.id),JSON.stringify(snap)]);
   await q(`INSERT INTO public.audit_x(id,t,u,uid,role,action,mod,entity,note,before,after) VALUES($1,now(),$2,$2,'admin','correct','failure_review',$3,$4,$5::jsonb,$6::jsonb)`,['audit-r4111-'+crypto.randomUUID(),String(user.id),id,v.evidence,JSON.stringify({version:old.version,decision:old.decision,repairMinutes:old.repair_minutes}),JSON.stringify({version,decision:'confirmed',failureId:event.id,repairMinutes:v.repairMinutes,eventVersion:v.eventVersion})]);
   await c.query('COMMIT');return {data:{orderId:id,version,decision:'confirmed',failureId:event.id,repairMinutes:v.repairMinutes,eventUnchanged:true}};
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
module.exports={validateRepairAmendment,amendRepair,terminalFailureStatus,nativeFailureStatus,schema,eligible,duration,validate,summarize,report,revisions,save,orderSelect};
