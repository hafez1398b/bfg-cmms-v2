'use strict';
const { randomUUID } = require('node:crypto');

const KINDS = new Set(['unclassified','goods','service','both','placeholder']);
const STATES = new Set(['pending_review','verified']);
const LINK_STATES = new Set(['pending_review','confirmed','rejected']);
function fail(status, code) { const e = new Error(code); e.status=status; e.code=code; throw e; }
function version(v) { if (!Number.isSafeInteger(v) || v < 1) fail(422,'ROW_VERSION_REQUIRED'); return v; }
function text(v, max, required=false) { if (typeof v !== 'string' || v.length > max || (required && !v.trim())) fail(422,'INVALID_TEXT'); return v.trim(); }
function code(v) { if (!/^[0-9]{2}$/.test(v)) fail(422,'INVALID_SUPPLIER_CODE'); return v; }
function id(v) { if (!/^(equipment|part)-[0-9a-f]{32}$/.test(v)) fail(422,'INVALID_LINK_ID'); return v; }
function object(v) { if (!v || typeof v !== 'object' || Array.isArray(v)) fail(422,'INVALID_BODY'); return v; }
function registryPatch(body, before) {
  object(body); version(body.rowVersion);
  if (!KINDS.has(body.kind) || !STATES.has(body.reviewState)) fail(422,'INVALID_CLASSIFICATION');
  if ((before.code==='30') !== (body.kind==='placeholder')) fail(422,'PLACEHOLDER_PROTECTED');
  if (before.contractor_id && !['service','both'].includes(body.kind)) fail(422,'LINKED_CONTRACTOR_REQUIRES_SERVICE_KIND');
  if (body.reviewState==='verified' && body.kind==='unclassified') fail(422,'CLASSIFICATION_REQUIRED');
  return [text(body.name,300,true),text(body.specialty,2000),body.kind,body.reviewState,text(body.notes,4000),text(body.contactName,300),text(body.phone,100),text(body.city,300),text(body.address,1000),text(body.email,300)];
}
function linkPatch(body, before) {
  object(body); version(body.rowVersion);
  if (!LINK_STATES.has(body.reviewState)) fail(422,'INVALID_REVIEW_STATE');
  const note=text(body.notes,4000,body.reviewState==='rejected');
  if (body.reviewState==='confirmed' && (before.match_state!=='unique_active' || before.supplier_kind==='placeholder')) fail(409,'LINK_NOT_CONFIRMABLE');
  return [body.reviewState,note];
}
function adminOnly(req,res,next) { if (req.user?.role!=='admin') return res.status(403).json({error:'SUPPLIER_ADMIN_REQUIRED'}); next(); }
async function tx(pool,fn) {
  const client=await pool.connect();
  try { await client.query('BEGIN'); const value=await fn(client); await client.query('COMMIT'); return value; }
  catch(e) { await client.query('ROLLBACK').catch(()=>{}); throw e; }
  finally { client.release(); }
}
async function audit(client,user,entity,action,before,after) {
  await client.query(`INSERT INTO audit_x(id,t,u,uid,role,action,mod,entity,note,before,after)
   VALUES($1,now(),$2,$3,$4,$5,'supplier_registry',$6,$7,$8,$9)`,[randomUUID(),user.name||user.id,user.id,user.role,action,entity,'Supplier registry review',JSON.stringify(before),JSON.stringify(after)]);
}
const BASE_SELECT=`SELECT r.code,r.name,r.specialty,r.kind,r.contractor_id,r.review_state,r.notes,r.row_version,r.updated_at,r.contact_name,r.phone,r.city,r.address,r.email,
 c.name AS contractor_name,c.field AS contractor_field
 FROM bfg_supplier_registry r LEFT JOIN contractors c ON c.id=r.contractor_id`;
function createSupplierHandlers(pool) {
  async function list(req) {
    const filter=req.query.equipmentId===undefined?null:text(req.query.equipmentId,300,true);
    const {rows}=await pool.query(`${BASE_SELECT}
      WHERE ($1::text IS NULL OR EXISTS (SELECT 1 FROM bfg_supplier_links l WHERE l.supplier_code=r.code AND l.asset_id=$1)) ORDER BY r.code`,[filter]);
    const {rows:links}=await pool.query(`SELECT supplier_code,target_kind,match_state,review_state,count(*)::int AS count
      FROM bfg_supplier_link_status WHERE ($1::text IS NULL OR asset_id=$1)
      GROUP BY supplier_code,target_kind,match_state,review_state ORDER BY supplier_code`,[filter]);
    const {rows:counts}=await pool.query(`SELECT source_table,count(*)::int AS count FROM bfg_supplier_source_rows GROUP BY source_table ORDER BY source_table`);
    return {data:rows,links,sourceCounts:counts};
  }
  async function detail(req) {
    const c=code(req.params.code);
    const {rows:[row]}=await pool.query(`${BASE_SELECT} WHERE r.code=$1`,[c]);
    if (!row) fail(404,'SUPPLIER_NOT_FOUND');
    const {rows:links}=await pool.query(`SELECT * FROM bfg_supplier_link_status WHERE supplier_code=$1 ORDER BY target_kind,source_target_code,id`,[c]);
    const {rows:source}=await pool.query(`SELECT s.source_table,s.source_key,s.payload,s.source_export_sha256,
       CASE WHEN s.source_table='SupplierFiledWorking' THEN w.payload END AS specialty,
       CASE WHEN s.source_table='FailureSupplierTa' THEN f.payload END AS historical_failure
       FROM bfg_supplier_source_rows s
       LEFT JOIN bfg_supplier_source_rows w ON s.source_table='SupplierFiledWorking' AND w.source_table='WorkingField' AND w.source_key=s.payload->>'FieldWorkingID'
       LEFT JOIN bfg_supplier_source_rows f ON s.source_table='FailureSupplierTa' AND f.source_table='Failure' AND f.source_key=s.payload->>'FailureID'
       WHERE s.supplier_code=$1 ORDER BY s.source_table,s.source_key`,[c]);
    return {data:row,links,source};
  }
  async function unassigned() {
    const {rows}=await pool.query(`SELECT source_table,source_key,payload,source_export_sha256 FROM bfg_supplier_source_rows
       WHERE supplier_code IS NULL AND source_table NOT IN ('WorkingField','Failure') ORDER BY source_table,source_key`);
    return {data:rows};
  }
  async function update(req) {
    const c=code(req.params.code);
    return tx(pool,async client=>{
      const {rows:[before]}=await client.query(`SELECT code,name,specialty,kind,review_state,notes,row_version,contractor_id,contact_name,phone,city,address,email FROM bfg_supplier_registry WHERE code=$1 FOR UPDATE`,[c]);
      if(!before) fail(404,'SUPPLIER_NOT_FOUND');
      const values=registryPatch(req.body,before);
      if(Number(before.row_version)!==req.body.rowVersion) fail(409,'VERSION_CONFLICT');
      const {rows:[after]}=await client.query(`UPDATE bfg_supplier_registry SET name=$2,specialty=$3,kind=$4,review_state=$5,notes=$6,contact_name=$7,phone=$8,city=$9,address=$10,email=$11,updated_by=$12,updated_at=now(),row_version=row_version+1
       WHERE code=$1 AND row_version=$13 RETURNING code,name,specialty,kind,review_state,notes,row_version,contractor_id,contact_name,phone,city,address,email`,[c,...values,req.user.id,req.body.rowVersion]);
      if(!after) fail(409,'VERSION_CONFLICT');
      await audit(client,req.user,c,'supplier_review',before,after); return {data:after};
    });
  }
  async function reviewLink(req) {
    const key=id(req.params.id);
    return tx(pool,async client=>{
      const {rows:[lock]}=await client.query('SELECT id FROM bfg_supplier_links WHERE id=$1 FOR UPDATE',[key]);
      if(!lock) fail(404,'LINK_NOT_FOUND');
      const {rows:[before]}=await client.query('SELECT * FROM bfg_supplier_link_status WHERE id=$1',[key]);
      if(!before) fail(404,'LINK_NOT_FOUND');
      const values=linkPatch(req.body,before);
      if(Number(before.row_version)!==req.body.rowVersion) fail(409,'VERSION_CONFLICT');
      if(req.body.reviewState==='confirmed') {
        const check=before.target_kind==='equipment'
          ? await client.query('SELECT id FROM assets WHERE id=$1 AND is_active AND deleted_at IS NULL AND upper(btrim(code))=upper($2) FOR SHARE',[before.asset_id,before.source_target_code])
          : await client.query('SELECT id FROM items WHERE id=$1 AND deleted_at IS NULL AND upper(btrim(code))=upper($2) FOR SHARE',[before.item_id,before.source_target_code]);
        if(!check.rows[0]) fail(409,'LINK_TARGET_CHANGED');
      }
      const {rows:[after]}=await client.query(`UPDATE bfg_supplier_links SET review_state=$2,notes=$3,updated_by=$4,updated_at=now(),row_version=row_version+1
        WHERE id=$1 AND row_version=$5 RETURNING id,supplier_code,target_kind,asset_id,item_id,review_state,notes,row_version`,[key,...values,req.user.id,req.body.rowVersion]);
      if(!after) fail(409,'VERSION_CONFLICT');
      await audit(client,req.user,key,'supplier_link_review',before,after);return {data:after};
    });
  }
  return {list,detail,unassigned,update,reviewLink};
}
function createSupplierRouter({pool,security}) {
  const router=require('express').Router();
  const h=createSupplierHandlers(pool);
  router.use(security.authenticateToken,adminOnly,security.authorize('projects.view'));
  router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  const send=work=>async(req,res)=>{try {res.json(await work(req));}catch(e){const status=e.status&&e.status<500?e.status:500;if(status===500)console.error('supplier registry',String(e.code||'DB_ERROR'));res.status(status).json({error:status<500?e.code:'SUPPLIER_REGISTRY_FAILED'});}};
  router.get('/',send(h.list));
  router.get('/unassigned',send(h.unassigned));
  router.get('/:code',send(h.detail));
  router.patch('/:code',send(h.update));
  router.patch('/links/:id',send(h.reviewLink));
  return router;
}
module.exports={createSupplierRouter,createSupplierHandlers,adminOnly,registryPatch,linkPatch};
