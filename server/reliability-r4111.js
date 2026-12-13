'use strict';
const crypto=require('node:crypto');
const fail=(status,code)=>Object.assign(Error(code),{status,code});
function exactTime(v){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(v))throw fail(422,'EXACT_TIME_AND_OFFSET_REQUIRED');
  const ts=Date.parse(v),d=v.slice(0,10),[y,m,day]=d.split('-').map(Number);
  if(!Number.isFinite(ts)||y<1990||new Date(Date.UTC(y,m-1,day)).toISOString().slice(0,10)!==d)throw fail(422,'INVALID_PERIOD_TIME');
  return ts;
}
function validatePeriod(b,now=Date.now()){
  if(!b||typeof b.assetId!=='string'||!b.assetId.trim()||b.assetId.length>200||b.attested!==true||typeof b.sourceRef!=='string'||!b.sourceRef.trim()||b.sourceRef.length>1000)throw fail(422,'ATTESTATION_AND_SOURCE_REQUIRED');
  const start=exactTime(b.startAt),end=exactTime(b.endAt);
  if(end>now||end<=start||end-start>366*864e5||typeof b.runtimeHours!=='number'||!Number.isFinite(b.runtimeHours)||b.runtimeHours<0||b.runtimeHours>(end-start)/36e5||!Number.isInteger(b.failureCount)||b.failureCount<0||b.failureCount>100000||(!b.runtimeHours&&b.failureCount>0))throw fail(422,'INVALID_RELIABILITY_PERIOD');
  return {assetId:b.assetId,startAt:new Date(start).toISOString(),endAt:new Date(end).toISOString(),runtimeHours:b.runtimeHours,failureCount:b.failureCount,sourceRef:b.sourceRef.trim()};
}
function snapshotEvents(events){
  const validStatuses=new Set(['reported','under_review','diagnosed','action_planned','resolved','verified','closed','repaired','completed']);
  if(!Array.isArray(events)||events.some(e=>!e.id||e.provenance_status!=='verified'||!validStatuses.has(e.status)||!(/^\d+$/.test(String(e.row_version))))||new Set(events.map(e=>e.id)).size!==events.length)return null;
  return events.map(e=>({id:e.id,version:String(e.row_version)})).sort((a,b)=>a.id.localeCompare(b.id));
}
function periodResult(p,events){
  const fresh=snapshotEvents(events),stored=p.event_snapshot;
  const h=Number(p.runtime_hours),n=p.failure_count;
  const valid=fresh!==null&&Array.isArray(stored)&&Number.isInteger(n)&&n>=0&&fresh.length===n&&stored.length===n&&fresh.every((e,i)=>e.id===stored[i]?.id&&e.version===String(stored[i]?.version))&&Number.isFinite(h)&&h>=0&&(h>0||n===0);
  return {id:p.id,assetId:p.asset_id,startAt:p.period_start,endAt:p.period_end,runtimeHours:h,failureCount:n,sourceRef:p.source_ref,createdAt:p.created_at,valid,mtbfHours:valid&&n>0?h/n:null};
}
async function allowed(security,user,write=false){
  if(user?.role!=='admin'||!await security.hasPermission(user,'equipment.view')||!await security.hasPermission(user,'work_order.view')||(write&&!await security.hasPermission(user,'work_order.correct')))throw fail(403,'PERMISSION_DENIED');
}
const selectEvents="SELECT id::text AS id,row_version::text AS row_version,status,provenance_status FROM public.failures WHERE equipment_id=$1 AND deleted_at IS NULL AND status IS DISTINCT FROM 'cancelled' AND occurred_at >= $2::timestamptz AND occurred_at < $3::timestamptz ORDER BY id";
async function getPeriods(pool,user,security){
  await allowed(security,user);
  const c=await pool.connect();try{
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const result=await c.query("SELECT p.*,COALESCE((SELECT jsonb_agg(jsonb_build_object('id',f.id::text,'row_version',f.row_version::text,'status',f.status,'provenance_status',f.provenance_status) ORDER BY f.id) FROM public.failures f WHERE f.equipment_id=p.asset_id AND f.deleted_at IS NULL AND f.status IS DISTINCT FROM 'cancelled' AND f.occurred_at>=p.period_start AND f.occurred_at<p.period_end),'[]'::jsonb) AS live_events FROM public.bfg_r4111_reliability_periods p JOIN public.assets a ON a.id=p.asset_id AND a.deleted_at IS NULL WHERE p.voided_at IS NULL ORDER BY p.period_start,p.id");
    const rows=result.rows.map(p=>periodResult(p,p.live_events));
    await c.query('COMMIT');return {data:{format:'BFG-R4111-COVERAGE-1',asOf:new Date().toISOString(),rows}};
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
async function savePeriod(pool,user,security,body){
  await allowed(security,user,true);const p=validatePeriod(body);
  const c=await pool.connect();try{
    await c.query('BEGIN');
    await c.query("LOCK TABLE public.bfg_r4111_reliability_periods IN SHARE ROW EXCLUSIVE MODE");
    const asset=await c.query("SELECT a.id FROM public.assets a WHERE a.id=$1 AND a.deleted_at IS NULL AND a.type='eq' AND COALESCE(NULLIF(a.ext->>'structureKind',''),NULLIF(a.ext->>'nodeKind',''),'equipment') NOT IN ('sub-equipment','subsystem','main-component','sub-component','sub','sys','panel') AND NOT EXISTS (SELECT 1 FROM public.assets b WHERE b.id=a.parent AND b.type='eq' AND b.deleted_at IS NULL)",[p.assetId]);
    if(asset.rowCount!==1)throw fail(422,'ROOT_EQUIPMENT_REQUIRED');
    const overlap=await c.query("SELECT id FROM public.bfg_r4111_reliability_periods WHERE asset_id=$1 AND voided_at IS NULL AND period_start<$3::timestamptz AND period_end>$2::timestamptz LIMIT 1",[p.assetId,p.startAt,p.endAt]);
    if(overlap.rowCount)throw fail(409,'RELIABILITY_PERIOD_OVERLAP');
    const events=snapshotEvents((await c.query(selectEvents,[p.assetId,p.startAt,p.endAt])).rows);
    if(events===null||events.length!==p.failureCount)throw fail(409,'FAILURE_EVIDENCE_NOT_RECONCILED');
    const id=crypto.randomUUID();
    await c.query("INSERT INTO public.bfg_r4111_reliability_periods(id,asset_id,period_start,period_end,runtime_hours,failure_count,event_snapshot,source_ref,actor) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)",[id,p.assetId,p.startAt,p.endAt,p.runtimeHours,p.failureCount,JSON.stringify(events),p.sourceRef,String(user.id)]);
    await c.query("INSERT INTO public.audit_x(id,t,u,uid,role,action,mod,entity,note,after) VALUES($1,now(),$2,$2,'admin','create','reliability',$3,'R4111 manager-attested coverage',$4::jsonb)",['r4111-'+id,String(user.id),id,JSON.stringify({...p,eventIds:events.map(x=>x.id)})]);
    await c.query('COMMIT');return {data:{id,created:true}};
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
async function voidPeriod(pool,user,security,id,body){
  await allowed(security,user,true);
  if(typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)||typeof body?.reason!=='string'||!body.reason.trim()||body.reason.length>1000)throw fail(422,'VOID_REASON_REQUIRED');
  const c=await pool.connect();try{
    await c.query('BEGIN');
    await c.query("LOCK TABLE public.bfg_r4111_reliability_periods IN SHARE ROW EXCLUSIVE MODE");
    const r=await c.query("UPDATE public.bfg_r4111_reliability_periods SET voided_at=now(),voided_by=$2,void_reason=$3 WHERE id=$1 AND voided_at IS NULL RETURNING id",[id,String(user.id),body.reason.trim()]);
    if(r.rowCount!==1)throw fail(409,'COVERAGE_NOT_ACTIVE');
    await c.query("INSERT INTO public.audit_x(id,t,u,uid,role,action,mod,entity,note,after) VALUES($1,now(),$2,$2,'admin','void','reliability',$3,'R4111 coverage voided',$4::jsonb)",['r4111-void-'+crypto.randomUUID(),String(user.id),id,JSON.stringify({reason:body.reason.trim()})]);
    await c.query('COMMIT');return {data:{id,voided:true}};
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
module.exports={validatePeriod,snapshotEvents,periodResult,getPeriods,savePeriod,voidPeriod};
