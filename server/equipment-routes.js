'use strict';

const express = require('express');
const { v4: uuid } = require('uuid');
const {
  requireEquipment, canEquipment, listParams, validateCreate, validateEquipmentPatch, coded
} = require('./equipment-service');
const { createEquipment, completeEquipment } = require('./equipment-commands');
const { createEquipmentIntakeRouter } = require('./equipment-intake-routes');
const { createSeleneActionRouter } = require('./selene-action-routes');
const structure = require('./equipment-structure');
const { review } = require('./structure-review');
const { adviseStructure } = require('./structure-advisor');
const suggestions = require('./structure-suggestions');
const spares = require('./equipment-spares');
const sparesSuggestions = require('./spares-suggestions');
const dossier = require('./dossier-records');

function createEquipmentRouter({ pool, io, authenticateToken, aiRegistry, security, requestStorageDir }) {
  const router = express.Router();
  router.use(authenticateToken);
  const emit = payload => io?.emit('equipment-changed', payload);

  // R4.7: native instrument registry. Central registry follows the existing administrator policy.
  const instrumentCandidates = [{"id": "6e447d6a-e008-4f28-98ea-9ae86f8db4c0", "code": "B1P01.04.02.02", "name": "گیج فشار"}, {"id": "9deb29df-1a1a-438b-947a-63d01301b4bb", "code": "B1P01.02.01.02", "name": "PT100 سی‌سانت"}, {"id": "a54c5191-b9fe-4704-baae-18adf2531487", "code": "B1P01.01.09.01", "name": "ترانسمیتر"}, {"id": "aa76157c-9d25-4d41-85ed-a65698731354", "code": "B1P01.05.02.01", "name": "گیج"}, {"id": "f52465c3-a987-4c46-87c2-f4b72ccce9d8", "code": "B1P01.05.02.02", "name": "ترانسمیتر"}, {"id": "f7a0f213-443c-4ce4-9d04-485adac4f8e0", "code": "B1P01.02.01.01", "name": "PT100 پنج‌سانت"}];
  async function calAccess(req,write=false){
    if(req.user?.role!=='admin')throw coded(403,'PERMISSION_DENIED');
    await structure.assertPermission({pool,security,user:req.user},'calibration.view');
    await structure.assertPermission({pool,security,user:req.user},'equipment.view');
    if(write&&!canEquipment(req.user,'edit'))throw coded(403,'EQUIPMENT_PERMISSION_DENIED');
  }
  router.get('/calibration-registry',async(req,res,next)=>{
    try{
      await calAccess(req);
      const {rows}=await pool.query(`SELECT i.*,a.name AS target_name,a.code AS target_code,r.id AS record_id,r.recorded_at::text AS recorded_at,r.details,
        d.validity AS certificate_validity,d.id AS certificate_id
        FROM instruments i JOIN assets a ON a.id=i.asset_id AND a.deleted_at IS NULL
        LEFT JOIN LATERAL (SELECT rr.* FROM dossier_records rr WHERE rr.kind='calibration' AND COALESCE(rr.target_id,rr.equipment_id)=i.asset_id
          AND rr.details->>'code'=i.code AND rr.details->>'checkType'='calibration' ORDER BY rr.recorded_at DESC,rr.created_at DESC LIMIT 1) r ON true
        LEFT JOIN dossier_documents d ON d.id=r.evidence_id AND COALESCE(d.target_id,d.equipment_id)=i.asset_id AND d.category='certificate'
          AND NOT EXISTS(SELECT 1 FROM dossier_documents newer WHERE newer.equipment_id=d.equipment_id AND newer.code=d.code AND newer.version>d.version)
        ORDER BY i.code`);
      const result=[];
      for(const row of rows){const root=await structure.rootForAsset(pool,req.user,row.asset_id);result.push({...row,root_id:root.id,root_code:root.code,root_name:root.name});}
      const candidates=[];
      for(const c of instrumentCandidates){const {rows:[a]}=await pool.query('SELECT id,code,name FROM assets WHERE id=$1 AND code=$2 AND deleted_at IS NULL',[c.id,c.code]);if(a&&!result.some(i=>i.asset_id===a.id))candidates.push(a);}
      res.json({data:{instruments:result,candidates}});
    }catch(error){next(error);}
  });
  router.post('/calibration-registry',async(req,res,next)=>{
    let client;
    try{
      await calAccess(req,true);
      const {assetId,code,name,role,periodDays,accuracy}=req.body||{};
      if(typeof assetId!=='string'||typeof code!=='string'||!/^[-A-Za-z0-9_.]{1,100}$/.test(code)||typeof name!=='string'||!name.trim()||name.length>200||!['working','master'].includes(role)||
        (periodDays!=null&&(!Number.isInteger(periodDays)||periodDays<1||periodDays>3650))||(accuracy!=null&&(typeof accuracy!=='string'||accuracy.length>120)))throw coded(422,'CAL_REGISTRY_INVALID');
      client=await pool.connect();await client.query('BEGIN');
      const {rows:[target]}=await client.query("SELECT id,code,name FROM assets WHERE id=$1 AND deleted_at IS NULL AND type='eq' FOR UPDATE",[assetId]);
      if(!target||!target.code||code!=='CAL-'+target.code)throw coded(422,'CAL_TARGET_INVALID');
      const root=await structure.rootForAsset(client,req.user,assetId);
      if(assetId!==root.id){const depth=await structure.structureDepth(client,root.id,assetId);if(depth==null||depth<1||depth>3)throw coded(422,'CAL_TARGET_INVALID');}
      const {rows:[existing]}=await client.query('SELECT id FROM instruments WHERE asset_id=$1 OR code=$2',[assetId,code]);
      if(existing)throw coded(409,'CAL_DUPLICATE');
      const id=uuid();const {rows:[saved]}=await client.query('INSERT INTO instruments(id,code,name,asset_id,period_days,last_cal,type,cls) VALUES($1,$2,$3,$4,$5,NULL,$6,$7) RETURNING *',[id,code,name.trim(),assetId,periodDays??null,role,accuracy||null]);
      await audit(client,req,'register-instrument',id,null,saved,'R47 existing asset '+assetId);
      await client.query('COMMIT');res.status(201).json({data:saved});
    }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});next(error);}finally{if(client)client.release();}
  });


  async function structurePermission(req, res, permission) {
    try {
      if (await structure.hasPermission({ pool, security, user: req.user, permission })) return true;
      res.status(403).json({ error: 'PERMISSION_DENIED', permission });
      return false;
    } catch (error) {
      res.status(500).json({ error: 'PERMISSION_CHECK_FAILED' });
      return false;
    }
  }

  async function audit(client, req, action, id, before, after, note = '') {
    await client.query(
      `INSERT INTO audit_x(id,t,u,uid,role,action,mod,entity,note,before,after)
       VALUES($1,now(),$2,$3,$4,$5,'equipment-v2',$6,$7,$8,$9)`,
      [uuid(), req.user.name || req.user.username, req.user.id, req.user.role, action, id,
        note, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null]
    );
  }

  router.get('/feature', requireEquipment('view'), async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT key,enabled,rollout_percent,allowed_roles,metadata
         FROM feature_flags WHERE key='equipment_v2'`
      );
      res.json(rows[0] || { key: 'equipment_v2', enabled: false, rollout_percent: 0, allowed_roles: [] });
    } catch (error) { next(error); }
  });

  router.get('/filters', requireEquipment('view'), async (_req, res, next) => {
    try {
      const [factories, categories, locations, responsibleUsers] = await Promise.all([
        pool.query(
          `SELECT id,code,name FROM assets
           WHERE deleted_at IS NULL AND (ext->>'nodeKind'='factory' OR cls='کارخانه')
           ORDER BY sort_order,name`
        ),
        pool.query(
          `SELECT c.id,c.code,c.name,c.factory_asset_id
           FROM asset_categories c ORDER BY c.sort_order,c.name`
        ),
        pool.query(
          `SELECT location.id,location.parent,location.code,location.name,
             COALESCE(location.ext->>'nodeKind','location') node_kind,factory.id factory_id
           FROM assets location
           LEFT JOIN LATERAL(
             WITH RECURSIVE ancestry(id,parent,kind,depth) AS (
               SELECT root.id,root.parent,root.ext->>'nodeKind',0 FROM assets root WHERE root.id=location.id
               UNION ALL
               SELECT parent_asset.id,parent_asset.parent,parent_asset.ext->>'nodeKind',ancestry.depth+1
               FROM assets parent_asset JOIN ancestry ON ancestry.parent=parent_asset.id
               WHERE parent_asset.deleted_at IS NULL AND ancestry.depth<64
             ) SELECT id FROM ancestry WHERE kind='factory' ORDER BY depth DESC LIMIT 1
           ) factory ON true
           WHERE location.deleted_at IS NULL AND location.type<>'eq'
             AND COALESCE(location.ext->>'nodeKind','location') IN ('location','area','line','unit')
           ORDER BY location.sort_order,location.name`
        ),
        pool.query('SELECT id,name,role FROM users WHERE active IS TRUE ORDER BY name')
      ]);
      res.json({
        factories: factories.rows,
        categories: categories.rows.map(row => ({ ...row, factory_id: row.factory_asset_id })),
        locations: locations.rows,
        responsibleUsers: responsibleUsers.rows
      });
    } catch (error) { next(error); }
  });

  router.get('/', requireEquipment('view'), async (req, res, next) => {
    try {
      const params = listParams(req.query);
      // Flat registry: only equipment roots; descendants remain in the dossier.
      const internalKinds = "('sub-equipment','subsystem','main-component','sub-component','sub','sys','panel')";
      const effectiveStructureKind = "COALESCE(NULLIF(a.ext->>'structureKind',''),NULLIF(a.ext->>'nodeKind',''),'equipment')";
      const where = [
        `a.type='eq'`,
        `a.deleted_at IS NULL`,
        `(( ${effectiveStructureKind} NOT IN ${internalKinds}
          AND NOT EXISTS (SELECT 1 FROM assets structural_parent WHERE structural_parent.id=a.parent AND structural_parent.type='eq' AND structural_parent.deleted_at IS NULL))
          OR (a.cls='زیرتجهیز' AND EXISTS (SELECT 1 FROM assets registry_parent WHERE registry_parent.id=a.parent AND registry_parent.type='eq' AND registry_parent.deleted_at IS NULL
          AND COALESCE(NULLIF(registry_parent.ext->>'structureKind',''),NULLIF(registry_parent.ext->>'nodeKind',''),'equipment') NOT IN ${internalKinds})))`
      ];
      const values = [];
      const add = (sql, value) => {
        values.push(value);
        where.push(sql.replace('?', `$${values.length}`));
      };
      if (params.q) {
        values.push(params.q);
        const index = values.length;
        where.push(`(a.code ILIKE '%'||$${index}||'%' OR a.name ILIKE '%'||$${index}||'%'
          OR COALESCE(a.serial,'') ILIKE '%'||$${index}||'%'
          OR COALESCE(a.model,'') ILIKE '%'||$${index}||'%'
          OR COALESCE(a.maker,'') ILIKE '%'||$${index}||'%')`);
      }
      if (params.factoryId) add('COALESCE(c.factory_asset_id,ancestry_factory.id)=?', params.factoryId);
      if (params.categoryId) add('a.category_id=?', params.categoryId);
      if (params.status) add('a.status=?', params.status);
      if (params.criticality) add('a.crit=?', params.criticality);

      const from = `FROM assets a
        LEFT JOIN asset_categories c ON c.id=a.category_id
        LEFT JOIN LATERAL(
          WITH RECURSIVE ancestry(id,parent,kind,depth) AS (
            SELECT root.id,root.parent,root.ext->>'nodeKind',0 FROM assets root WHERE root.id=a.id
            UNION ALL
            SELECT parent_asset.id,parent_asset.parent,parent_asset.ext->>'nodeKind',ancestry.depth+1
            FROM assets parent_asset JOIN ancestry ON ancestry.parent=parent_asset.id
            WHERE parent_asset.deleted_at IS NULL AND ancestry.depth<64
          ) SELECT id FROM ancestry WHERE kind='factory' ORDER BY depth DESC LIMIT 1
        ) ancestry_factory ON true
        LEFT JOIN assets f ON f.id=COALESCE(c.factory_asset_id,ancestry_factory.id)
        LEFT JOIN assets loc ON loc.id=a.parent
        LEFT JOIN users responsible ON responsible.id=a.responsible_user_id`;
      const count = await pool.query(
        `SELECT count(*)::int total ${from} WHERE ${where.join(' AND ')}`,
        values
      );
      const total = count.rows[0]?.total || 0;
      const queryValues = [...values, params.limit, params.offset];
      const limitIndex = queryValues.length - 1;
      const offsetIndex = queryValues.length;
      const { rows } = await pool.query(
        `SELECT a.id,a.code,a.name,a.parent,a.cls,a.status,a.crit,a.maker,a.model,a.serial,a.year,
          a.install,a.install_date,a.power,a.hours,a.health_score,a.is_active,a.sort_order,a.row_version,a.updated_at,
          a.activity_type,a.manufacturer_country,a.operational_status,a.responsible_user_id,
          responsible.name responsible_name,a.general_notes,a.record_status,
          a.ext->>'nodeKind' AS node_kind,c.id category_id,c.name category_name,
          f.id factory_id,f.name factory_name,
          COALESCE(NULLIF(a.ext->>'locationDescription',''),loc.name) location_name,
          lp.last_run,CASE WHEN lp.last_run IS NOT NULL AND lp.interval_days IS NOT NULL
            THEN lp.last_run+(lp.interval_days||' days')::interval END next_pm,
          (SELECT count(*)::int FROM work_orders w WHERE w.asset_id=a.id AND w.deleted_at IS NULL
            AND w.status NOT IN ('closed','cancel','done','completed')) open_wo,
          NULL::numeric maintenance_cost
         ${from}
         LEFT JOIN LATERAL(
           SELECT p.last_run,p.interval_days FROM pm_plans p
           WHERE p.asset_id=a.id AND p.status='active' AND p.deleted_at IS NULL
           ORDER BY p.last_run DESC NULLS LAST LIMIT 1
         ) lp ON true
         WHERE ${where.join(' AND ')} ORDER BY CASE WHEN f.id ~ '^b[1-6]-site$' THEN substring(f.id from 2 for 1)::int WHEN upper(f.code) ~ '^B[1-6]$' THEN substring(f.code from 2 for 1)::int WHEN f.id='bfg-transport' THEN 90 ELSE 99 END, f.name NULLS LAST,f.id NULLS LAST,
           CASE upper(right(c.code, 6)) WHEN 'CAT-01' THEN 1 WHEN 'CAT-02' THEN 2 WHEN 'CAT-03' THEN 3 WHEN 'CAT-07' THEN 4 WHEN 'CAT-05' THEN 5 WHEN 'CAT-10' THEN 6 WHEN 'CAT-04' THEN 7 WHEN 'CAT-06' THEN 13 WHEN 'CAT-09' THEN 11 WHEN 'CAT-08' THEN 12 ELSE CASE WHEN c.name LIKE '%تأسیسات%' OR c.name LIKE '%تاسیسات%' THEN 8 WHEN c.name LIKE '%تهویه%' THEN 9 WHEN c.name LIKE '%انبار%' THEN 10 WHEN c.name LIKE '%آزمایشگاه%' THEN 11 ELSE 99 END END,c.sort_order NULLS LAST,c.name NULLS LAST,c.id NULLS LAST,
           ${params.sort} ${params.direction} NULLS LAST,a.code,a.id
         LIMIT $${limitIndex} OFFSET $${offsetIndex}`,
        queryValues
      );
      res.json({
        data: rows,
        pagination: { page: params.page, limit: params.limit, total, pages: Math.ceil(total / params.limit) },
        source: 'postgresql'
      });
    } catch (error) { next(error); }
  });

  // Kept as a compatibility/data endpoint only; the Equipment UI has no Tree mode or route.
  router.get('/tree', requireEquipment('view'), async (req, res, next) => {
    try {
      const parent = req.query.parentId || null;
      const query = String(req.query.q || '').trim().slice(0, 120);
      const values = [parent];
      const where = ['a.deleted_at IS NULL'];
      if (query) {
        values.push(query);
        where.push(`(a.code ILIKE '%'||$${values.length}||'%' OR a.name ILIKE '%'||$${values.length}||'%')`);
      } else {
        where.push('(($1::text IS NULL AND a.parent IS NULL) OR a.parent=$1)');
      }
      const filters = [];
      for (const [column, value] of [
        ['dc.factory_asset_id', req.query.factoryId], ['d.category_id', req.query.categoryId],
        ['d.status', req.query.status], ['d.crit', req.query.criticality]
      ]) {
        if (value) { values.push(value); filters.push(`${column}=$${values.length}`); }
      }
      if (filters.length) {
        where.push(`EXISTS(WITH RECURSIVE descendants AS (
          SELECT x.id,x.parent,x.type,x.category_id,x.status,x.crit FROM assets x WHERE x.id=a.id AND x.deleted_at IS NULL
          UNION ALL
          SELECT ch.id,ch.parent,ch.type,ch.category_id,ch.status,ch.crit FROM assets ch
            JOIN descendants d0 ON ch.parent=d0.id WHERE ch.deleted_at IS NULL
        ) SELECT 1 FROM descendants d LEFT JOIN asset_categories dc ON dc.id=d.category_id
          WHERE d.type='eq' AND ${filters.join(' AND ')} LIMIT 1)`);
      }
      const { rows } = await pool.query(
        `SELECT a.id,a.parent,a.code,a.name,a.type,a.cls,a.status,a.crit,a.is_active,a.sort_order,a.row_version,a.ext,
          (SELECT count(*)::int FROM assets ch WHERE ch.parent=a.id AND ch.deleted_at IS NULL) child_count
         FROM assets a WHERE ${where.join(' AND ')} ORDER BY a.sort_order,a.name`, values
      );
      res.json({ data: rows, parentId: parent, source: 'postgresql' });
    } catch (error) { next(error); }
  });

  router.use('/import', createEquipmentIntakeRouter({
    pool, security, registry: aiRegistry || { providers: {}, candidates() { return []; } }
  }));
  router.use('/actions', createSeleneActionRouter({ pool, io, security }));

  // The structure dossier is always addressed by the real PostgreSQL assets.id that the
  // equipment list returns. Addressing by the unique equipment code is opt-in and explicit
  // through ?by=code, validated and permission-checked like any other read.
  async function resolveStructureRootId(req, res) {
    const mode = String(req.query.by || 'id').toLowerCase();
    if (mode !== 'id' && mode !== 'code') {
      res.status(422).json({ error: 'EQUIPMENT_ID_INVALID' });
      return null;
    }
    const identifier = String(req.params.id == null ? '' : req.params.id).trim();
    if (!identifier || identifier.length > 200) {
      res.status(404).json({ error: 'EQUIPMENT_NOT_FOUND' });
      return null;
    }
    if (mode === 'id') return identifier;
    const { rows } = await pool.query(
      `SELECT id FROM assets a
       WHERE a.code=$1 AND a.type='eq' AND a.deleted_at IS NULL
         AND (COALESCE(NULLIF(a.ext->>'nodeKind',''),'equipment') IN ('equipment','sub-equipment')
           OR (a.cls='زیرتجهیز' AND EXISTS(SELECT 1 FROM assets structural_parent
             WHERE structural_parent.id=a.parent AND structural_parent.type='eq' AND structural_parent.deleted_at IS NULL
               AND COALESCE(NULLIF(structural_parent.ext->>'nodeKind',''),'equipment') NOT IN ('sub-equipment','subsystem','main-component','sub-component','sub','sys','panel'))))
       LIMIT 1`,
      [identifier]
    );
    if (!rows[0]) {
      res.status(404).json({ error: 'EQUIPMENT_NOT_FOUND' });
      return null;
    }
    return String(rows[0].id);
  }

  router.get('/:id/structure', async (req, res, next) => {
    try {
      if (!(await structurePermission(req, res, 'equipment.structure.view'))) return;
      const rootEquipmentId = await resolveStructureRootId(req, res);
      if (!rootEquipmentId) return;
      const canArchive = await structure.hasPermission({ pool, security, user: req.user, permission: 'equipment.structure.archive' });
      const includeArchived = req.query.includeArchived === 'true' && canArchive;
      const depthInput=req.query.depth==null?64:Number(req.query.depth);
      if(!Number.isInteger(depthInput)||depthInput<1)return res.status(422).json({error:'STRUCTURE_DEPTH_INVALID'});
      const data = await structure.getStructure({
        pool, security, user: req.user, rootEquipmentId, includeArchived, depth:Math.min(64,depthInput)
      });
      res.json({ data, source: 'postgresql' });
    } catch (error) { next(error); }
  });

  router.get('/inventory-items', async (req, res, next) => {
    try {
      const data = await suggestions.searchInventoryItems({
        pool, security, user: req.user, query: req.query.q, limit: req.query.limit
      });
      res.json({ data, source: 'inventory_master_data' });
    } catch (error) { next(error); }
  });

  for (const stage of ['analyze','confirm']) {
    router.post(`/:id/structure/review/${stage}`, async (req,res,next) => {
      try {
        const data = await review({pool,user:req.user,id:req.params.id,input:req.body||{},execute:stage==='confirm',requestStorageDir});
        res.json({data});
      } catch (error) { next(error); }
    });
  }

  router.post('/:id/structure/advisor', async (req, res, next) => {
    try {
      const rootEquipmentId = await resolveStructureRootId(req, res);
      if (!rootEquipmentId) return;
      const data = await adviseStructure({ pool, security, user: req.user, registry: aiRegistry, rootEquipmentId, input: req.body || {} });
      res.json({ data });
    } catch (error) {
      if (['NO_CAPABLE_PROVIDER', 'STRUCTURE_ADVISOR_FAILED', 'STRUCTURE_ADVISOR_RESPONSE_INVALID'].includes(error.code)) {
        return res.status(error.status).json({ error: error.code });
      }
      next(error);
    }
  });

  router.post('/:id/structure/suggestions', (_req,res) => res.status(410).json({error:'STRUCTURE_REVIEW_REQUIRED'}));

  // Mission D4 / Phase 3: critical spare parts of the dossier. Links always reference real
  // inventory items; stock and last purchase are read-only ledger facts. Writes are
  // transactional, permission-checked, audited and published through event_outbox.
  async function spareWrite(res, next, operation) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await operation(client);
      await client.query('COMMIT');
      res.status(result.statusCode || 200).json(result.body);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      next(error);
    } finally { client.release(); }
  }

  router.get('/:id/spares', async (req, res, next) => {
    try {
      const data = await spares.listSpares({
        pool, security, user: req.user, equipmentId: req.params.id,
        includeArchived: req.query.includeArchived === 'true'
      });
      res.json({ data, source: 'postgresql' });
    } catch (error) { next(error); }
  });

  router.post('/:id/spares', async (req, res, next) => {
    await spareWrite(res, next, async client => {
      const data = await spares.linkSparePart({
        client, pool, security, user: req.user, equipmentId: req.params.id, input: req.body || {}
      });
      return { statusCode: 201, body: { data, committed: true, source: 'postgresql' } };
    });
  });

  router.patch('/:id/spares/:itemId', async (req, res, next) => {
    await spareWrite(res, next, async client => {
      const data = await spares.updateSparePart({
        client, pool, security, user: req.user, equipmentId: req.params.id,
        itemId: req.params.itemId, input: req.body || {}
      });
      return { body: { data, committed: true, source: 'postgresql' } };
    });
  });

  router.delete('/:id/spares/:itemId', async (req, res, next) => {
    await spareWrite(res, next, async client => {
      const result = await spares.archiveSparePart({
        client, pool, security, user: req.user, equipmentId: req.params.id,
        itemId: req.params.itemId, input: req.body || {}
      });
      return { body: { ...result, source: 'postgresql' } };
    });
  });

  router.post('/:id/spares/:itemId/restore', async (req, res, next) => {
    await spareWrite(res, next, async client => {
      const result = await spares.restoreSparePart({
        client, pool, security, user: req.user, equipmentId: req.params.id,
        itemId: req.params.itemId, input: req.body || {}
      });
      return { body: { ...result, source: 'postgresql' } };
    });
  });

  // Selene only drafts spare-part link proposals here; the write happens exclusively through
  // the controlled action executor after explicit user confirmation.
  router.post('/:id/spares/suggestions', async (req, res, next) => {
    try {
      const data = await sparesSuggestions.suggestSpares({
        pool, registry: aiRegistry, security, user: req.user, rootEquipmentId: req.params.id
      });
      res.status(201).json({ data, source: 'postgresql' });
    } catch (error) { next(error); }
  });

  const dossierContext=req=>({pool,security,user:req.user,equipmentId:req.params.id});
  router.get('/:id/dossier/lifecycle', async (req,res,next)=>{
    try{res.json({data:await dossier.lifecycle(dossierContext(req))});}catch(error){next(error);}
  });
  router.patch('/:id/dossier/lifecycle', async (req,res,next)=>{
    try{res.json({data:await dossier.lifecycle(dossierContext(req),req.body||{})});}catch(error){next(error);}
  });
  router.get('/:id/dossier/documents', async (req,res,next)=>{
    try{res.json({data:await dossier.listDocuments(dossierContext(req))});}catch(error){next(error);}
  });
  router.post('/:id/dossier/documents', async (req,res,next)=>{
    try{res.status(201).json({data:await dossier.uploadDocument(dossierContext(req),req.body||{})});}catch(error){next(error);}
  });
  router.get('/:id/dossier/documents/:documentId/download', async (req,res,next)=>{
    try{
      const file=await dossier.downloadDocument(dossierContext(req),req.params.documentId);
      const encoded=encodeURIComponent(file.original_name).replace(/['()*]/g,char=>'%'+char.charCodeAt(0).toString(16).toUpperCase());
      res.setHeader('Content-Disposition',`attachment; filename="dossier-document"; filename*=UTF-8''${encoded}`);
      res.setHeader('Content-Type',file.media_type);
      res.setHeader('X-Content-Type-Options','nosniff');
      res.setHeader('Cache-Control','private, no-store');
      res.send(file.body);
    }catch(error){next(error);}
  });
  router.get('/:id/dossier/records/:kind', async (req,res,next)=>{
    try{res.json({data:await dossier.listRecords(dossierContext(req),req.params.kind)});}catch(error){next(error);}
  });
  router.post('/:id/dossier/records/:kind', async (req,res,next)=>{
    try{res.status(201).json({data:await dossier.saveRecord(dossierContext(req),req.params.kind,req.body||{})});}catch(error){next(error);}
  });
  router.post('/:id/dossier/records/measurement/:recordId/request', async (req,res,next)=>{
    try{res.json({data:await dossier.requestFromMeasurement(dossierContext(req),req.params.recordId)});}catch(error){next(error);}
  });
  router.patch('/:id/dossier/records/:kind/:recordId', async (req,res,next)=>{
    try{res.json({data:await dossier.saveRecord(dossierContext(req),req.params.kind,req.body||{},req.params.recordId)});}catch(error){next(error);}
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT a.*,c.name category_name,COALESCE(c.factory_asset_id,ancestry_factory.id) factory_id,f.name factory_name,
          p.name parent_name,COALESCE(NULLIF(a.ext->>'locationDescription',''),p.name) location_name,
          responsible.name responsible_name,
          (SELECT max(pm_last.last_run) FROM pm_plans pm_last
            WHERE pm_last.asset_id=a.id AND pm_last.status='active' AND pm_last.deleted_at IS NULL) last_run,
          (SELECT count(*)::int FROM work_orders w WHERE w.asset_id=a.id AND w.deleted_at IS NULL) wo_count,
          (SELECT count(*)::int FROM work_orders w WHERE w.asset_id=a.id AND w.deleted_at IS NULL
            AND w.status NOT IN('closed','cancel','done','completed')) open_wo,
          COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'id',pm.id,'title',pm.title,'interval_days',pm.interval_days,'last_run',COALESCE(pm.last_completed_at,pm.last_run),
            'status',pm.status,'checklist',pm.checklist,'code',COALESCE(pm.code,pm.ext->>'code',pm.source_ref),
            'owner_role',COALESCE(pm.ext->>'ownerRole',pm.spec),'owner_name',(SELECT name FROM users WHERE id=pm.owner),
            'next_due_at',COALESCE(pm.next_due_at,pm.first_due_at),'consumable',pm.ext->>'consumable',
            'safety_requirements',pm.safety_requirements,'loto_required',pm.loto_required,'row_version',pm.row_version
          ) ORDER BY pm.title) FROM pm_plans pm WHERE pm.asset_id=a.id AND pm.deleted_at IS NULL),'[]'::jsonb) pm_plans,
          COALESCE((SELECT jsonb_agg(to_jsonb(w) ORDER BY w.created_at DESC) FROM work_orders w
            WHERE w.asset_id=a.id AND w.deleted_at IS NULL),'[]'::jsonb) work_orders,
          COALESCE((SELECT jsonb_agg(to_jsonb(w)||jsonb_build_object('technician_name',technician.name) ORDER BY w.created_at DESC) FROM work_orders w
            LEFT JOIN users technician ON technician.id=w.assignee WHERE w.asset_id=a.id AND w.deleted_at IS NULL AND w.status IN('closed','done','completed')),'[]'::jsonb) maintenance_history,
          COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC) FROM requests r
            WHERE r.asset_id=a.id AND r.deleted_at IS NULL),'[]'::jsonb) requests,
          COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'id',i.id,'code',i.code,'name',i.name,'unit',i.unit,'stock',i.stock,
            'minimum',i.min_stock,'price',i.price,'relation_type',rel.relation_type,
            'quantity_required',rel.quantity_required,'notes',rel.notes,'row_version',rel.row_version
          ) ORDER BY i.name) FROM asset_spare_parts rel JOIN items i ON i.id=rel.item_id
            WHERE rel.asset_id=a.id AND rel.deleted_at IS NULL AND i.deleted_at IS NULL),'[]'::jsonb) spare_parts,
          '[]'::jsonb children,
          COALESCE((SELECT jsonb_agg(jsonb_build_object(
            'id',n.id,'code',n.code,'name',n.name,'period_days',n.period_days,
            'last_cal',n.last_cal,'type',n.type,'cls',n.cls
          ) ORDER BY n.name) FROM instruments n WHERE n.asset_id IN (WITH RECURSIVE instrument_tree(id,depth,seen) AS (SELECT a.id,0,ARRAY[a.id]::text[] UNION ALL SELECT child.id,t.depth+1,t.seen||child.id FROM assets child JOIN instrument_tree t ON child.parent=t.id WHERE child.deleted_at IS NULL AND child.type='eq' AND t.depth<3 AND NOT child.id=ANY(t.seen)) SELECT id FROM instrument_tree)),'[]'::jsonb) calibration_instruments,
          COALESCE((SELECT jsonb_agg(to_jsonb(failure) ORDER BY failure.occurred_at DESC)
            FROM failures failure WHERE failure.equipment_id=a.id AND failure.deleted_at IS NULL),'[]'::jsonb) failures,
          COALESCE((SELECT jsonb_agg(
            to_jsonb(execution)||jsonb_build_object('template_title',template.title,'technician_name',technician.name,'answers',
              COALESCE((SELECT jsonb_agg(to_jsonb(answer) ORDER BY answer.item_key)
                FROM checklist_results answer WHERE answer.execution_id=execution.id),'[]'::jsonb))
            ORDER BY execution.started_at DESC)
            FROM checklist_executions execution LEFT JOIN checklist_templates template ON template.id=execution.template_id
            LEFT JOIN users technician ON technician.id=execution.started_by
            WHERE execution.equipment_id=a.id),'[]'::jsonb) checklist_executions,
          (WITH RECURSIVE ancestry AS (
             SELECT a.id,a.parent,a.code,a.name,a.type,a.ext,0 AS depth
             UNION ALL SELECT p.id,p.parent,p.code,p.name,p.type,p.ext,ancestry.depth+1
               FROM assets p JOIN ancestry ON p.id=ancestry.parent WHERE ancestry.depth<64
           ) SELECT jsonb_agg(jsonb_build_object('id',id,'parent',parent,'code',code,'name',name,
             'type',type,'nodeKind',ext->>'nodeKind','depth',depth) ORDER BY depth DESC) FROM ancestry) AS path,
          COALESCE(a.ext->'documents','[]'::jsonb) documents,
          COALESCE(a.ext->'instructions','[]'::jsonb) instructions,a.history movements
         FROM assets a
         LEFT JOIN asset_categories c ON c.id=a.category_id
         LEFT JOIN LATERAL(
           WITH RECURSIVE factory_chain(id,parent,kind,depth) AS (
             SELECT root.id,root.parent,root.ext->>'nodeKind',0 FROM assets root WHERE root.id=a.id
             UNION ALL
             SELECT parent_asset.id,parent_asset.parent,parent_asset.ext->>'nodeKind',factory_chain.depth+1
             FROM assets parent_asset JOIN factory_chain ON factory_chain.parent=parent_asset.id
             WHERE parent_asset.deleted_at IS NULL AND factory_chain.depth<64
           ) SELECT id FROM factory_chain WHERE kind='factory' ORDER BY depth DESC LIMIT 1
         ) ancestry_factory ON true
         LEFT JOIN assets f ON f.id=COALESCE(c.factory_asset_id,ancestry_factory.id)
         LEFT JOIN assets p ON p.id=a.parent
         LEFT JOIN users responsible ON responsible.id=a.responsible_user_id
         WHERE (a.id=$1 OR lower(a.code)=lower($1)) AND a.deleted_at IS NULL
           AND a.type='eq' AND ((COALESCE(NULLIF(a.ext->>'structureKind',''),NULLIF(a.ext->>'nodeKind',''),'equipment') NOT IN ('sub-equipment','subsystem','main-component','sub-component','sub','sys','panel')
           AND NOT EXISTS(SELECT 1 FROM assets structural_parent WHERE structural_parent.id=a.parent
             AND structural_parent.type='eq' AND structural_parent.deleted_at IS NULL))
           OR (a.cls='زیرتجهیز' AND EXISTS (SELECT 1 FROM assets registry_parent WHERE registry_parent.id=a.parent AND registry_parent.type='eq' AND registry_parent.deleted_at IS NULL
             AND COALESCE(NULLIF(registry_parent.ext->>'structureKind',''),NULLIF(registry_parent.ext->>'nodeKind',''),'equipment') NOT IN ('sub-equipment','subsystem','main-component','sub-component','sub','sys','panel'))))
           AND EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role=$2 AND rp.granted AND rp.permission IN ('*','equipment.view'))
           AND ($2='admin' OR EXISTS (SELECT 1 FROM user_scopes scope WHERE scope.user_id=$3 AND
             (scope.scope_type='company' OR (scope.scope_type='equipment' AND scope.scope_id=a.id)
              OR (scope.scope_type='factory' AND scope.scope_id=COALESCE(c.factory_asset_id,ancestry_factory.id)))))`,
        [req.params.id, req.user.role, req.user.id]
      );
      if (!rows[0]) return res.sendStatus(404);
      const data = rows[0];
      data.risks = data.ext?.risks || [];
      const [canSeeParts,canSeeCosts]=await Promise.all(['inventory.view','cost.view'].map(permission=>
        structure.hasPermission({pool,security,user:req.user,permission})));
      const [parts,costs]=await Promise.all([
        canSeeParts?pool.query(`SELECT w.id AS wo_id,w.no AS wo_no,i.id AS item_id,i.code AS item_code,i.name AS item_name,i.unit,
          (l.qty-COALESCE(reversed.qty,0))::float8 AS qty,l.created_at AS at,${canSeeCosts?'l.unit_cost':'NULL'} AS unit_price
          FROM inventory_ledger l JOIN items i ON i.id=l.item_id JOIN work_orders w ON w.id=l.work_order_id
          LEFT JOIN LATERAL (SELECT SUM(r.qty) AS qty FROM inventory_ledger r WHERE r.reverses_entry_id=l.id AND r.movement='return') reversed ON true
          WHERE l.equipment_id=$1 AND l.movement='consume' AND l.qty>COALESCE(reversed.qty,0) ORDER BY l.created_at DESC`,[data.id]):{rows:[]},
        canSeeCosts?pool.query(`SELECT w.id AS wo_id,w.no AS wo_no,c.created_at AS at,c.kind,w.type AS work_type,c.description,(c.description LIKE 'DEMO-B1P01:%') AS demo,
          (CASE c.direction WHEN 'credit' THEN -c.amount ELSE c.amount END)::float8 AS amount
          FROM work_order_costs c JOIN work_orders w ON w.id=c.work_order_id
          WHERE COALESCE(c.equipment_id,w.asset_id)=$1 AND c.voided_at IS NULL ORDER BY c.created_at DESC`,[data.id]):{rows:[]}
      ]);
      data.consumed_parts=parts.rows;
      data.cost_entries=costs.rows;
      data.downtimes = [];
      for (const workOrder of data.work_orders || []) {
        const duration = workOrder.times?.durationHours == null ? null : Number(workOrder.times.durationHours);
        if (Number.isFinite(duration)) data.downtimes.push({
          wo_id: workOrder.id, wo_no: workOrder.no, start: workOrder.times?.start || null,
          end: workOrder.times?.end || null, hours: duration, reason: workOrder.descr || ''
        });
      }
      data.maintenance_cost = data.cost_entries.length
        ? data.cost_entries.reduce((sum, row) => sum + row.amount, 0)
        : null;
      data.rca = (data.maintenance_history || []).map(workOrder => ({
        wo_id: workOrder.id, wo_no: workOrder.no, at: workOrder.times?.end || workOrder.created_at || null,
        root_cause: workOrder.report?.rootCause || workOrder.report?.rca || null,
        action: workOrder.report?.correctiveAction || null
      })).filter(row => row.root_cause);
      res.json({ data, source: 'postgresql' });
    } catch (error) { next(error); }
  });

  router.post('/', async (req, res, next) => {
    const body = req.body || {};
    const structureRequest = structure.isStructureKind(body.nodeKind)
      || body.nodeKind === 'sub-equipment'
      || Object.prototype.hasOwnProperty.call(body, 'structureKind')
      || Object.prototype.hasOwnProperty.call(body, 'rootEquipmentId')
      || Object.prototype.hasOwnProperty.call(body, 'equipmentId')
      || Object.prototype.hasOwnProperty.call(body, 'parentRowVersion')
      || Object.prototype.hasOwnProperty.call(body, 'parent_row_version')
      || Object.prototype.hasOwnProperty.call(body, 'parentId');
    const internalNode = structureRequest;
    if (internalNode) {
      if (!(await structurePermission(req, res, 'equipment.structure.create'))) return;
      const errors = structure.validateStructureInput(body, { requireParentVersion: true });
      if (errors.length) return res.status(422).json({ error: 'VALIDATION_ERROR', fields: errors });
    } else {
      if (!canEquipment(req.user, 'create')) return res.status(403).json({ error: 'EQUIPMENT_PERMISSION_DENIED', permission: 'Equipment.create' });
      const errors = validateCreate(body);
      if (errors.length) return res.status(422).json({ error: 'VALIDATION_ERROR', fields: errors });
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (internalNode && body.addCriticalSpare === true) await spares.lockRoot(client, body.rootEquipmentId || body.equipmentId);
      const row = internalNode
        ? await structure.createStructureNode({
          client, pool, security, user: req.user,
          rootEquipmentId: body.rootEquipmentId || body.equipmentId,
          input: body
        })
        : await createEquipment(client, req.user, body);
      const idempotentReplay=internalNode&&row&&row.idempotentReplay===true;
      if (internalNode && body.addCriticalSpare === true && !idempotentReplay) {
        await spares.markStructureSpareCritical({ client, pool, security, user: req.user, equipmentId: row.rootEquipmentId, node: row });
      }
      const responseData=idempotentReplay?Object.fromEntries(Object.entries(row).filter(([key])=>key!=='idempotentReplay')):row;
      await client.query('COMMIT');
      if (!internalNode) emit({ action: 'create', id: row.id });
      res.status(201).json({ data: responseData, committed: true, ...(idempotentReplay?{idempotentReplay:true}:{}) });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      next(error);
    } finally { client.release(); }
  });

  router.patch('/:id', async (req, res, next) => {
    const body = req.body || {};
    const rowVersion = Number(body.rowVersion ?? body.row_version);
    if (!Number.isInteger(rowVersion) || rowVersion < 1) return res.status(422).json({ error: 'ROW_VERSION_REQUIRED' });
    try {
      const target = await pool.query('SELECT id,type,ext FROM assets WHERE id=$1 AND deleted_at IS NULL', [req.params.id]);
      if (!target.rows[0]) return res.sendStatus(404);
      const internalNode = await structure.isStructureRecord(pool, target.rows[0]);
      if (internalNode) {
        if (!(await structurePermission(req, res, 'equipment.structure.update'))) return;
      } else if (!canEquipment(req.user, 'edit')) return res.status(403).json({ error: 'EQUIPMENT_PERMISSION_DENIED', permission: 'Equipment.edit' });
      if (!internalNode) {
        const errors = validateEquipmentPatch(body);
        if (errors.length) return res.status(422).json({ error: 'VALIDATION_ERROR', fields: errors });
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        if (internalNode && body.addCriticalSpare === true) await spares.lockRoot(client, body.rootEquipmentId);
        const row = internalNode
          ? await structure.updateStructureNode({ client, pool, security, user: req.user, id: req.params.id, input: body })
          : await completeEquipment(client, req.user, req.params.id, body, rowVersion);
        if (internalNode && body.addCriticalSpare === true) {
          await spares.markStructureSpareCritical({ client, pool, security, user: req.user, equipmentId: row.rootEquipmentId, node: row });
        }
        await client.query('COMMIT');
        if (!internalNode) emit({ action: 'edit', id: req.params.id });
        res.json({ data: row, committed: true });
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        next(error);
      } finally { client.release(); }
    } catch (error) { next(error); }
  });

  router.post('/:id/move', async (req, res, next) => {
    try {
      const target = await pool.query('SELECT id,type,ext FROM assets WHERE id=$1 AND deleted_at IS NULL', [req.params.id]);
      if (!target.rows[0]) return res.sendStatus(404);
      const internalNode = await structure.isStructureRecord(pool, target.rows[0]);
      if (!internalNode && !canEquipment(req.user, 'move')) return res.status(403).json({ error: 'EQUIPMENT_PERMISSION_DENIED', permission: 'Equipment.move' });
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        let row;
        if (internalNode) {
          row = await structure.moveStructureNode({ client, pool, security, user: req.user, id: req.params.id, input: req.body || {} });
        } else {
          const { parentId = null, sortOrder = 0, rowVersion } = req.body || {};
          if (!Number.isInteger(Number(rowVersion)) || Number(rowVersion) < 1) throw Object.assign(new Error('ROW_VERSION_REQUIRED'), { status: 422, code: 'ROW_VERSION_REQUIRED' });
          const old = await client.query('SELECT * FROM assets WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [req.params.id]);
          if (!old.rows[0]) throw Object.assign(new Error('EQUIPMENT_NOT_FOUND'), { status: 404, code: 'EQUIPMENT_NOT_FOUND' });
          if (Number(rowVersion) !== Number(old.rows[0].row_version)) throw Object.assign(new Error('VERSION_CONFLICT'), { status: 409, code: 'VERSION_CONFLICT' });
          if (parentId === req.params.id) throw Object.assign(new Error('TREE_CYCLE'), { status: 422, code: 'TREE_CYCLE' });
          if (parentId) {
            const parent = await client.query('SELECT id FROM assets WHERE id=$1 AND deleted_at IS NULL', [parentId]);
            if (!parent.rows[0]) throw Object.assign(new Error('PARENT_NOT_FOUND'), { status: 422, code: 'PARENT_NOT_FOUND' });
            const cycle = await client.query(
              `WITH RECURSIVE descendants(id) AS (
                 SELECT id FROM assets WHERE parent=$1 AND deleted_at IS NULL
                 UNION ALL SELECT a.id FROM assets a JOIN descendants d ON a.parent=d.id WHERE a.deleted_at IS NULL
               ) SELECT 1 FROM descendants WHERE id=$2 LIMIT 1`, [req.params.id, parentId]
            );
            if (cycle.rows[0]) throw Object.assign(new Error('TREE_CYCLE'), { status: 422, code: 'TREE_CYCLE' });
          }
          const updated = await client.query(
            `UPDATE assets SET parent=$2,sort_order=$3,updated_by=$4,row_version=row_version+1,updated_at=now()
             WHERE id=$1 AND row_version=$5 RETURNING *`,
            [req.params.id, parentId, Number(sortOrder) || 0, req.user.id, rowVersion]
          );
          row = updated.rows[0];
          await audit(client, req, 'move', req.params.id, old.rows[0], row, req.body.reason || '');
        }
        await client.query('COMMIT');
        if (!internalNode) emit({ action: 'move', id: req.params.id });
        res.json({ data: row, committed: true });
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        next(error);
      } finally { client.release(); }
    } catch (error) { next(error); }
  });

  router.delete('/:id', async (req, res, next) => {
    const reason = String(req.body?.reason || '').trim();
    const rowVersion = Number(req.body?.rowVersion ?? req.body?.row_version);
    if (!reason) return res.status(422).json({ error: 'ARCHIVE_REASON_REQUIRED' });
    if (!Number.isInteger(rowVersion) || rowVersion < 1) return res.status(422).json({ error: 'ROW_VERSION_REQUIRED' });
    try {
      const target = await pool.query('SELECT id,type,ext FROM assets WHERE id=$1 AND deleted_at IS NULL', [req.params.id]);
      if (!target.rows[0]) return res.sendStatus(404);
      const internalNode = await structure.isStructureRecord(pool, target.rows[0]);
      if (internalNode) {
        if (!(await structurePermission(req, res, 'equipment.structure.archive'))) return;
      } else if (!canEquipment(req.user, 'delete')) return res.status(403).json({ error: 'EQUIPMENT_PERMISSION_DENIED', permission: 'Equipment.delete' });
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        if (internalNode) {
          const data = await structure.archiveStructureNode({ client, pool, security, user: req.user, id: req.params.id, input: { reason, rowVersion } });
          await client.query('COMMIT');
          return res.json({ data, historyPreserved: true, archived: true });
        }
        const old = await client.query('SELECT * FROM assets WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [req.params.id]);
        if (!old.rows[0]) { await client.query('ROLLBACK'); return res.sendStatus(404); }
        if (Number(old.rows[0].row_version) !== rowVersion) {
          await client.query('ROLLBACK');
          return res.status(409).json({ error: 'VERSION_CONFLICT', current: old.rows[0].row_version });
        }
        const children = await client.query('SELECT count(*)::int count FROM assets WHERE parent=$1 AND deleted_at IS NULL', [req.params.id]);
        if (children.rows[0].count) {
          await client.query('ROLLBACK');
          return res.status(409).json({ error: 'HAS_ACTIVE_CHILDREN', count: children.rows[0].count });
        }
        const archived = await client.query(
          `UPDATE assets SET is_active=false,status='stopped',deleted_at=now(),deleted_by=$2,
            delete_reason=$3,updated_by=$2,row_version=row_version+1,updated_at=now()
           WHERE id=$1 AND row_version=$4 AND deleted_at IS NULL RETURNING *`,
          [req.params.id, req.user.id, reason, rowVersion]
        );
        if (!archived.rows[0]) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'VERSION_CONFLICT' }); }
        await audit(client, req, 'soft-delete', req.params.id, old.rows[0], archived.rows[0], reason);
        await client.query('COMMIT');
        emit({ action: 'soft-delete', id: req.params.id });
        res.json({ data: archived.rows[0], historyPreserved: true });
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        next(error);
      } finally { client.release(); }
    } catch (error) { next(error); }
  });

  router.post('/:id/restore', async (req, res, next) => {
    try {
      if (!(await structurePermission(req, res, 'equipment.structure.archive'))) return;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const data = await structure.restoreStructureNode({ client, pool, security, user: req.user, id: req.params.id, input: req.body || {} });
        await client.query('COMMIT');
        res.json({ data, restored: true, historyPreserved: true, committed: true });
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        next(error);
      } finally { client.release(); }
    } catch (error) { next(error); }
  });

  router.use((error, req, res, _next) => {
    const routePattern = req.route && req.route.path ? String(req.route.path) : '/';
    const method = String(req.method || 'UNKNOWN').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 10) || 'UNKNOWN';
    const routeName = `${method} ${String(req.baseUrl || '')}${routePattern}`.slice(0, 240);
    const postgresCode = typeof error.code === 'string' && /^[0-9A-Z]{5}$/.test(error.code) ? error.code : 'unknown';
    const position = /^\d{1,9}$/.test(String(error.position || '')) ? String(error.position) : 'unknown';
    // Do not print error.message, SQL text, query values, connection data, or secrets.
    if (postgresCode !== 'unknown') {
      console.error(`[equipment-api] route=${routeName} postgres_code=${postgresCode} position=${position}`);
    }
    if (error.code === '23505') return res.status(409).json({ error: 'DUPLICATE_CODE' });
    const status = Number(error.status) || 500;
    if (status >= 500) return res.status(500).json({ error: 'EQUIPMENT_API_ERROR' });
    res.status(status).json({ error: error.code || 'EQUIPMENT_API_ERROR' });
  });
  return router;
}

module.exports = { createEquipmentRouter };
