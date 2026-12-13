'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('../server/failure-review-r4107');
const id='11111111-1111-4111-8111-111111111111';
const payload={version:2,orderVersion:'5',eventVersion:'4',failureId:id,repairMinutes:75,evidence:'synthetic source',attested:true};
function mock(mode){
 const calls=[],order={id:'w',assetId:'eq',assetCode:'EQ',type:'BD',status:'closed',provenanceStatus:'verified',confirmationStatus:'confirmed',rowVersion:'5'},old={version:2,failure_id:id,decision:'linked'},event={id,equipment_id:'eq',occurred_at:'2025-01-01T10:00:00Z',provenance_status:'verified',status:'resolved',row_version:mode==='stale'?'5':'4'};
 const client={async query(sql,args=[]){calls.push({sql,args});let rows=[];if(sql.includes('FOR UPDATE OF w'))rows=[order];else if(sql.includes('SELECT * FROM public.bfg_r4107_failure_reviews'))rows=[old];else if(sql.includes('FROM public.failures WHERE id='))rows=[event];else if(sql.includes('SELECT order_id FROM ('))rows=mode==='duplicate'?[{order_id:'other'}]:[];else if(mode==='audit-error'&&sql.includes('INSERT INTO public.audit_x'))throw Error('synthetic audit error');return {rows};},release(){calls.push({sql:'RELEASE'});}};
 return {calls,pool:{connect:async()=>client}};
}
const user={id:'manager',role:'admin'},security={hasPermission:async()=>true};
test('repair amendment appends review and audit, never writes failures',async()=>{
 const {calls,pool}=mock('ok');const r=await S.amendRepair(pool,user,security,'w',payload);
 assert.equal(r.data.version,3);assert.equal(r.data.eventUnchanged,true);assert.equal(calls.filter(x=>x.sql.includes('INSERT INTO public.bfg_r4107_failure_reviews')).length,1);assert.equal(calls.filter(x=>x.sql.includes('INSERT INTO public.audit_x')).length,1);assert.equal(calls.some(x=>/^(INSERT INTO|UPDATE|DELETE FROM) public.failures/i.test(x.sql)),false);assert.equal(calls.some(x=>x.sql==='COMMIT'),true);
});
test('repair amendment rolls back on version conflict, duplicate or audit failure',async()=>{
 for(const mode of ['stale','duplicate','audit-error']){const {calls,pool}=mock(mode);await assert.rejects(S.amendRepair(pool,user,security,'w',payload));assert.equal(calls.some(x=>x.sql==='ROLLBACK'),true);assert.equal(calls.some(x=>x.sql==='COMMIT'),false);}
});
test('repair amendment requires explicit attestation and valid duration',()=>{
 for(const change of [{attested:false},{repairMinutes:0},{repairMinutes:NaN},{eventVersion:''},{evidence:''}])assert.throws(()=>S.validateRepairAmendment({...payload,...change}),e=>e.status===422);
});
