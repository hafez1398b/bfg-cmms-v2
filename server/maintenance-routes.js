'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const filePolicy = require('./file-policy');
const service = require('./maintenance-service');

function readBody(req, max) {
  const declared = Number(req.get('content-length') || 0);
  if (declared > max) { req.resume(); return Promise.reject(filePolicy.coded(413, 'FILE_TOO_LARGE')); }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0, failed = false;
    const fail = error => { if (!failed) { failed = true; reject(error); } };
    req.on('data', chunk => {
      if (failed) return;
      size += chunk.length;
      if (size > max) { fail(filePolicy.coded(413, 'FILE_TOO_LARGE')); chunks.length = 0; req.resume(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => { if (!failed) resolve(Buffer.concat(chunks)); });
    req.on('error', fail);
  });
}

function safePath(root, storedName) {
  if (!/^[0-9a-f-]{36}\.[a-z0-9]{1,8}$/i.test(storedName)) throw filePolicy.coded(422, 'FILE_NAME_REJECTED');
  const base = path.resolve(root), full = path.resolve(base, storedName);
  if (!full.startsWith(base + path.sep)) throw filePolicy.coded(422, 'FILE_NAME_REJECTED');
  return full;
}

function createMaintenanceRouter({ pool, security, requestStorageDir, moduleService }) {
  const root = requestStorageDir || path.join(process.cwd(), 'storage', 'request-files');
  const router = express.Router();
  router.use(security.authenticateToken);

  function send(work) {
    return async (req, res) => {
      try {
        res.json(await work(req));
      } catch (error) {
        const status = error.status && error.status < 500 ? error.status : 500;
        if (status >= 500) console.error('maintenance api', error.code || 'db_error');
        const payload = { error:status < 500 ? (error.code || 'REQUEST_FAILED') : 'MAINTENANCE_REQUEST_FAILED' };
        if (status === 403 && error.permission) payload.permission = error.permission;
        if (error.code === 'PM_SCHEDULE_DATA_REQUIRED' && error.reason) payload.reason = error.reason;
        res.status(status).json(payload);
      }
    };
  }

  function routeError(status, code, permission) {
    const error = new Error(code);
    error.status = status;
    error.code = code;
    if (permission) error.permission = permission;
    return error;
  }

  function includeArchivedFrom(req) {
    const value = req.query.includeArchived;
    if (value === undefined || value === 'false') return false;
    if (value === 'true') return true;
    throw routeError(422, 'INCLUDE_ARCHIVED_INVALID');
  }

  async function requireArchivedPermission(req) {
    if (!await security.hasPermission(req.user, 'pm.restore')) {
      throw routeError(403, 'PERMISSION_DENIED', 'pm.restore');
    }
  }

  const requestWriter = security.authorize('request.create');
  const workOrderWriter = security.authorize('work_order.create');

  router.get('/requests/wizard-drafts', requestWriter, send(async req => ({ data: await service.listWizardDrafts(pool, req.user, 'request') })));
  router.post('/requests/wizard-drafts', requestWriter, send(async req => ({ data: await service.createWizardDraft(pool, req.user, { ...(req.body || {}), wizardType:'request' }) })));
  router.get('/requests/wizard-drafts/:id', requestWriter, send(async req => ({ data: await service.getWizardDraft(pool, req.user, req.params.id, 'request') })));
  router.patch('/requests/wizard-drafts/:id', requestWriter, send(async req => ({ data: await service.updateWizardDraft(pool, req.user, req.params.id, req.body || {}, 'request') })));
  router.post('/requests/wizard-drafts/:id/cancel', requestWriter, send(async req => ({ data: await service.cancelWizardDraft(pool, req.user, req.params.id, req.body || {}, 'request') })));
  router.post('/requests/wizard-drafts/:id/submit', requestWriter, send(async req => ({ data: await service.submitWizardDraft(pool, req.user, req.params.id, req.body || {}, 'request') })));

  router.get('/work-orders/wizard-drafts', workOrderWriter, send(async req => ({ data: await service.listWizardDrafts(pool, req.user, 'work_order') })));
  router.post('/work-orders/wizard-drafts', workOrderWriter, send(async req => ({ data: await service.createWizardDraft(pool, req.user, { ...(req.body || {}), wizardType:'work_order' }) })));
  router.get('/work-orders/wizard-drafts/:id', workOrderWriter, send(async req => ({ data: await service.getWizardDraft(pool, req.user, req.params.id, 'work_order') })));
  router.patch('/work-orders/wizard-drafts/:id', workOrderWriter, send(async req => ({ data: await service.updateWizardDraft(pool, req.user, req.params.id, req.body || {}, 'work_order') })));
  router.post('/work-orders/wizard-drafts/:id/cancel', workOrderWriter, send(async req => ({ data: await service.cancelWizardDraft(pool, req.user, req.params.id, req.body || {}, 'work_order') })));
  router.get('/work-orders/technician-suggestions', workOrderWriter, security.authorize('equipment.view'), send(async req => ({
    data:await service.technicianSuggestions(pool, req.user, req.query.equipmentId, req.query.workOrderType || '')
  })));
  router.post('/work-orders/wizard-drafts/:id/submit', workOrderWriter, async (req, res) => {
    try {
      const draft = await service.getWizardDraft(pool, req.user, req.params.id, 'work_order');
      const requestId = draft.draft && draft.draft.answers && draft.draft.answers.requestId;
      if (requestId && requestId !== '__none__' && !await security.hasPermission(req.user, 'request.triage')) {
        return res.status(403).json({ error:'PERMISSION_DENIED', permission:'request.triage' });
      }
      res.json({ data:await service.submitWizardDraft(pool, req.user, req.params.id, req.body || {}, 'work_order') });
    } catch (error) {
      const status = error.status && error.status < 500 ? error.status : 500;
      if (status >= 500) console.error('maintenance api', error.code || 'db_error');
      res.status(status).json({ error:status < 500 ? (error.code || 'REQUEST_FAILED') : 'MAINTENANCE_REQUEST_FAILED' });
    }
  });

  router.post('/work-orders/:id/permit', security.authorize('work_order.edit'), send(async req => ({ data:await service.linkWorkOrderPermit(pool, req.user, req.params.id, req.body || {}) })));

  router.get('/requests', security.authorize('request.view'), send(async req => ({ data: await service.listRequests(pool, req.query) })));
  // R4111: admin dashboard drill-down, same canonical lineage as KPI evidence.
  router.get('/requests/dashboard-priority', security.authorize('request.view'), send(async req => {
    if(req.user.role!=='admin')throw routeError(403,'PERMISSION_DENIED');
    const scope=String(req.query.factoryNo||'');const urgency=String(req.query.urgency||'');const offset=Number(req.query.offset||0);
    if((scope&&!/^[1-6]$/.test(scope))||(urgency&&!['critical','high','normal'].includes(urgency))||!Number.isInteger(offset)||offset<0||offset>100000)throw routeError(422,'REQUEST_FILTER_INVALID');
    const {rows}=await pool.query(`WITH RECURSIVE tree AS (
  SELECT id, CASE WHEN id='bfg-transport' THEN 'BT' ELSE code END AS factory, ARRAY[id]::text[] AS path
  FROM assets WHERE deleted_at IS NULL AND (id='bfg-transport' OR (type='site' AND code IN ('B1','B2','B3','B4','B5','B6')))
  UNION ALL SELECT a.id,t.factory,t.path||a.id FROM assets a JOIN tree t ON a.parent=t.id
  WHERE a.deleted_at IS NULL AND NOT a.id=ANY(t.path)
), scopes AS (SELECT id,CASE WHEN count(DISTINCT factory)=1 THEN min(factory) ELSE 'UNMAPPED' END AS scope FROM tree GROUP BY id)
    SELECT r.id,r.no AS code,r.descr AS title,r.status,r.urgency,r.type,r.created_at AS at,a.name AS equipment,coalesce(s.scope,'UNMAPPED') AS scope,count(*) OVER()::int AS total
    FROM requests r LEFT JOIN scopes s ON s.id=r.asset_id LEFT JOIN assets a ON a.id=r.asset_id
    WHERE r.deleted_at IS NULL AND r.status IN ('new','review') AND ($1::text IS NULL OR r.urgency=$1)
    AND ($2::text IS NULL AND s.scope IN ('B1','B2','B3','B4','B5','B6') OR s.scope=$2)
    ORDER BY CASE r.urgency WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,r.created_at DESC NULLS LAST,r.id LIMIT 50 OFFSET $3`,[urgency||null,scope?'B'+scope:null,offset]);
    return {data:{total:rows[0]?.total||0,offset,rows:rows.map(({total,...row})=>row)}};
  }));
  router.get('/requests/:id', security.authorize('request.view'), send(async req => ({ data: await service.getRequest(pool, req.params.id) })));
  router.post('/requests', security.authorize('request.create'), send(async req => {
    const data = await service.createRequest(pool, req.user, req.body || {});
    return { data };
  }));
  router.patch('/requests/:id', security.authorize('request.edit'), send(async req => ({ data: await service.updateRequest(pool, req.user, req.params.id, req.body || {}) })));
  router.post('/requests/:id/transition', security.authorize('request.triage'), send(async req => ({ data: await service.transitionRequest(pool, req.user, req.params.id, req.body || {}) })));
  router.post('/requests/:id/approve', security.authorize('request.triage'), send(async req => ({ data: await service.approveRequest(pool, req.user, req.params.id, req.body || {}) })));
  router.post('/requests/:id/archive', security.authorize('request.archive'), send(async req => ({ data: await service.archiveRequest(pool, req.user, req.params.id, req.body || {}) })));
  router.post('/requests/:id/corrections', security.authorize('request.correct'), send(async req => ({ data: await service.correctRecord(pool, req.user, 'request', req.params.id, req.body || {}) })));
  router.get('/requests/:id/attachments', security.authorize('request.view'), send(async req => ({ data:await service.listRequestFiles(pool, req.params.id) })));
  router.post('/requests/:id/attachments', requestWriter, async (req, res) => {
    let stored = null;
    try {
      const uploadToken = String(req.get('x-upload-token') || '').trim() || null;
      if (uploadToken && !/^[0-9a-f-]{36}$/i.test(uploadToken)) throw filePolicy.coded(422, 'UPLOAD_TOKEN_INVALID');
      if (uploadToken) {
        const existing = await service.getRequestFileByUploadToken(pool, req.user, req.params.id, uploadToken);
        if (existing) return res.json({ data:existing, alreadyUploaded:true });
      }
      let fileName = req.get('x-file-name') || '';
      try { fileName = decodeURIComponent(fileName); } catch (_) { throw filePolicy.coded(422, 'FILE_NAME_REJECTED'); }
      const buffer = await readBody(req, filePolicy.MAX_BYTES);
      const checked = filePolicy.validate({ name:fileName, buffer });
      const id = crypto.randomUUID();
      checked.id = id;
      checked.storedName = `${id}.${checked.ext}`;
      await fs.promises.mkdir(root, { recursive:true });
      stored = safePath(root, checked.storedName);
      await fs.promises.writeFile(stored, checked.buffer, { flag:'wx' });
      const data = await service.saveRequestFile(pool, req.user, req.params.id, checked, uploadToken);
      if (data.id !== id) { await fs.promises.unlink(stored).catch(() => {}); stored = null; }
      res.status(201).json({ data });
    } catch (error) {
      if (stored) await fs.promises.unlink(stored).catch(() => {});
      const status = error.status && error.status < 500 ? error.status : 500;
      if (status >= 500) console.error('request attachment upload', error.code || 'db_error');
      res.status(status).json({ error:status < 500 ? (error.code || 'REQUEST_FAILED') : 'REQUEST_ATTACHMENT_UPLOAD_FAILED' });
    }
  });
  router.get('/requests/:id/attachments/:fileId', security.authorize('request.view'), async (req, res) => {
    try {
      const row = await service.getRequestFile(pool, req.params.id, req.params.fileId);
      const full = safePath(root, row.stored_name);
      const inline = String(row.media_type || '').startsWith('image/');
      const ascii = String(row.original_name).replace(/[^\x20-\x7e]/g, '_') || 'file';
      res.setHeader('X-Content-Type-Options','nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'");
      res.setHeader('Cache-Control','private, no-store');
      res.setHeader('Content-Type',row.media_type);
      res.setHeader('Content-Disposition',`${inline ? 'inline' : 'attachment'}; filename=\"${ascii}\"; filename*=UTF-8''${encodeURIComponent(row.original_name)}`);
      fs.createReadStream(full).on('error',() => { if (!res.headersSent) res.status(404).json({ error:'FILE_NOT_FOUND' }); }).pipe(res);
    } catch (error) {
      const status = error.status && error.status < 500 ? error.status : 500;
      if (!res.headersSent) res.status(status).json({ error:status < 500 ? (error.code || 'REQUEST_FAILED') : 'REQUEST_ATTACHMENT_READ_FAILED' });
    }
  });


  // R4.6: authenticated append-only production evidence for existing B3P1.
  router.post('/usage-runs', security.authorize('pm.edit'), send(async req => {
    if(req.user.role !== 'admin') throw routeError(403,'PERMISSION_DENIED');
    const b=req.body||{}, date=b.date, length=b.length, net=b.netHours, downtime=b.downtimeMinutes, stops=b.stopCount, failures=b.failureStops;
    const validNum=(x,lo,hi)=>typeof x==='number'&&Number.isFinite(x)&&x>=lo&&x<=hi;
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    const ymd=['year','month','day'].map(k=>today.find(p=>p.type===k).value).join('-');
    if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<'2026-12-11'||date>ymd||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||b.confirmed!==true||!validNum(length,0.01,1000000)||!validNum(net,0.001,24)||!validNum(downtime,0,1440)||net+downtime/60>24.000001||!Number.isInteger(stops)||!validNum(stops,0,10000)||!Number.isInteger(failures)||!validNum(failures,0,stops)||(stops===0&&downtime!==0)||(stops>0&&downtime===0))throw routeError(422,'INVALID_PRODUCTION_RUN');
    const parts=new Intl.DateTimeFormat('en-US-u-ca-persian',{timeZone:'UTC',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(date));
    const year=Number(parts.find(p=>p.type==='year').value), jalali=['year','month','day'].map(k=>parts.find(p=>p.type===k).value).join('/');
    const asset='master-1405-1bc5126f854c3668530d3f96afc6d3cb', group='B3-run-'+date;
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      await client.query('LOCK TABLE public.bfg_usage_evidence IN SHARE ROW EXCLUSIVE MODE');
      const found=await client.query("SELECT id FROM assets WHERE id=$1 AND code='B3P1' AND deleted_at IS NULL",[asset]);
      if(found.rowCount!==1)throw routeError(409,'ASSET_MAPPING_CHANGED');
      const baseline=await client.query("SELECT count(*)::int AS n FROM pm_plans WHERE asset_id=$1 AND deleted_at IS NULL AND ext->'usageServiceBaseline'->>'reportDate'='2026-12-11'",[asset]);
      if(baseline.rows[0].n<5)throw routeError(409,'SERVICE_BASELINE_REQUIRED');
      const existing=await client.query('SELECT metric,value::float8 AS value FROM public.bfg_usage_evidence WHERE group_key=$1',[group]);
      const vals=[['production_length',length,'m'],['net_runtime',net,'h'],['downtime',downtime,'min'],['stop_count',stops,'event'],['failure_stop_count',failures,'event']];
      if(existing.rowCount){if(existing.rowCount===vals.length&&vals.every(([m,v])=>existing.rows.some(x=>x.metric===m&&Math.abs(x.value-v)<1e-8))){await client.query('COMMIT');return {data:{groupKey:group,duplicate:true}};}throw routeError(409,'RUN_DATE_ALREADY_RECORDED');}
      for(const [metric,value,unit] of vals)await client.query(`INSERT INTO public.bfg_usage_evidence(source_key,asset_id,asset_code,period_year,period_label,kind,metric,value,unit,quality,source_ref,notes,group_key) VALUES($1,$2,'B3P1',$3,$4,'period_delta',$5,$6,$7,'reported',$8,$9,$10)`,[group+'-'+metric,asset,year,jalali,metric,value,unit,'R4.6 manager entry '+String(req.user.id), 'نوبت تولید ثبت‌شده پس از تأیید مبنای سرویس؛ یک نوبت در هر روز؛ زمان موردنیاز = کارکرد خالص + توقف ثبت‌شده',group]);
      await client.query(`INSERT INTO audit_x(id,t,u,uid,role,action,mod,entity,note,after) VALUES($1,now(),$2,$2,'admin','create','bfg_usage_evidence',$3,'R4.6 production run', $4::jsonb)`,['audit-8082-r46-'+group,String(req.user.id),asset,JSON.stringify({group,date,jalali,length,net,downtime,stops,failures})]);
      await client.query('COMMIT');return {data:{groupKey:group,duplicate:false}};
    }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
  }));

  // R4.4: admin-only read-only historical evidence; existing list API is unchanged.
  router.get('/work-orders', security.authorize('work_order.view'), send(async req => {
    if (req.query.kpiEvidence !== 'true') return { data: await service.listWorkOrders(pool, req.query) };
    if (req.user.role !== 'admin') throw routeError(403, 'PERMISSION_DENIED');
    const result = await pool.query(`WITH RECURSIVE tree AS (
  SELECT id, CASE WHEN id='bfg-transport' THEN 'BT' ELSE code END AS factory, ARRAY[id]::text[] AS path
  FROM assets WHERE deleted_at IS NULL AND (id='bfg-transport' OR (type='site' AND code IN ('B1','B2','B3','B4','B5','B6')))
  UNION ALL SELECT a.id,t.factory,t.path||a.id FROM assets a JOIN tree t ON a.parent=t.id
  WHERE a.deleted_at IS NULL AND NOT a.id=ANY(t.path)
), scopes AS (SELECT id,CASE WHEN count(DISTINCT factory)=1 THEN min(factory) ELSE 'UNMAPPED' END AS scope FROM tree GROUP BY id),
wo AS (SELECT w.id,w.asset_id AS "assetId",w.type,w.status,w.times,w.no AS code,w.descr AS title,w.priority,w.assignee,w.due_at AS "dueAt",w.ptw,w.req_id AS "requestId",(SELECT a.name FROM assets a WHERE a.id=w.asset_id) AS "equipmentName",(SELECT u.name FROM users u WHERE u.id=w.assignee) AS "ownerName",w.period_label AS "periodLabel",w.confirmation_status AS "confirmationStatus",w.provenance_status AS "provenanceStatus",w.source_ref AS "sourceRef",w.source_metadata->>'originalJalaliDate' AS "originalJalaliDate",w.source_metadata->'original'->'year' AS "originalYear",w.source_metadata->'recordedDurationMinutes' AS "recordedDurationMinutes",w.source_metadata->>'releaseSource' AS "releaseSource",coalesce(s.scope,'UNMAPPED') AS scope FROM work_orders w LEFT JOIN scopes s ON s.id=w.asset_id WHERE w.deleted_at IS NULL),
ar AS (SELECT r.source_id AS "sourceId",r.factory_code AS scope,r.event_date_jalali AS "periodLabel",r.event_month_jalali AS "monthLabel",r.review_state AS "reviewState",r.source_status AS "sourceStatus",r.kpi_eligible AS "kpiEligible",(SELECT count(*)::int FROM wo WHERE "sourceRef"='ACCESS-REVIEW-'||r.source_id::text) AS "linkedCount" FROM access_history_kpi_review r),
fr AS (SELECT f.id,f.equipment_id AS "assetId",(SELECT a.name FROM assets a WHERE a.id=f.equipment_id) AS "equipmentName",f.occurred_at AS "occurredAt",f.downtime_minutes AS "downtimeMinutes",f.provenance_status AS "provenanceStatus",f.status,coalesce(s.scope,'UNMAPPED') AS scope FROM failures f LEFT JOIN scopes s ON s.id=f.equipment_id WHERE f.deleted_at IS NULL),
po AS (SELECT p.id,p.due_at AS "dueAt",p.completed_at AS "completedAt",p.status,p.provenance_status AS "provenanceStatus",coalesce(s.scope,'UNMAPPED') AS scope FROM pm_occurrences p LEFT JOIN scopes s ON s.id=p.equipment_id)
SELECT jsonb_build_object('format','BFG-HISTORY-EVIDENCE-44','asOf',statement_timestamp(),
'rows',(SELECT coalesce(jsonb_agg(to_jsonb(wo) ORDER BY id),'[]'::jsonb) FROM wo),
'requests',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'code',r.no,'title',r.descr,'assetId',r.asset_id,'equipmentName',a.name,'status',r.status,'urgency',r.urgency,'impact',r.impact,'scope',coalesce(s.scope,'UNMAPPED')) ORDER BY r.id),'[]'::jsonb) FROM requests r LEFT JOIN scopes s ON s.id=r.asset_id LEFT JOIN assets a ON a.id=r.asset_id WHERE r.deleted_at IS NULL),
'equipment',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'code',a.code,'status',a.status,'scope',coalesce(s.scope,'UNMAPPED')) ORDER BY a.id),'[]'::jsonb) FROM assets a LEFT JOIN scopes s ON s.id=a.id WHERE a.deleted_at IS NULL AND a.type='eq' AND COALESCE(NULLIF(a.ext->>'structureKind',''),NULLIF(a.ext->>'nodeKind',''),'equipment') NOT IN ('sub-equipment','subsystem','main-component','sub-component','sub','sys','panel') AND NOT EXISTS (SELECT 1 FROM assets p WHERE p.id=a.parent AND p.type='eq' AND p.deleted_at IS NULL)),
'access',(SELECT coalesce(jsonb_agg(to_jsonb(ar) ORDER BY "sourceId"),'[]'::jsonb) FROM ar),
'failures',(SELECT coalesce(jsonb_agg(to_jsonb(fr) ORDER BY id),'[]'::jsonb) FROM fr),
'occurrences',(SELECT coalesce(jsonb_agg(to_jsonb(po) ORDER BY id),'[]'::jsonb) FROM po),
'usage',(SELECT coalesce(jsonb_agg(jsonb_build_object('sourceKey',u.source_key,'assetId',u.asset_id,'assetCode',a.code,'assetName',a.name,'scope',coalesce(s.scope,'UNMAPPED'),'year',u.period_year,'periodLabel',u.period_label,'kind',u.kind,'metric',u.metric,'value',u.value,'unit',u.unit,'quality',u.quality,'sourceRef',u.source_ref,'notes',u.notes,'groupKey',u.group_key) ORDER BY u.period_year,u.source_key),'[]'::jsonb) FROM public.bfg_usage_evidence u JOIN assets a ON a.id=u.asset_id AND a.deleted_at IS NULL LEFT JOIN scopes s ON s.id=u.asset_id),
'meterPlans',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'assetId',p.asset_id,'scope',coalesce(s.scope,'UNMAPPED'),'code',p.code,'title',p.title,'intervalMeters',p.ext->'intervalMeters','targetNodeId',p.ext->>'targetNodeId','status',p.status,'serviceBaseline',p.ext->'usageServiceBaseline','lastCompletedAt',p.last_completed_at) ORDER BY p.id),'[]'::jsonb) FROM pm_plans p LEFT JOIN scopes s ON s.id=p.asset_id WHERE p.deleted_at IS NULL AND p.schedule_basis='meter')) AS data`);
    return { data: result.rows[0].data };
  }));
  router.get('/work-orders/:id', security.authorize('work_order.view'), send(async req => ({ data: await service.getWorkOrder(pool, req.params.id) })));
  router.post('/work-orders', security.authorize('work_order.create'), send(async req => ({ data: await service.createWorkOrder(pool, req.user, req.body || {}) })));
  router.patch('/work-orders/:id', security.authorize('work_order.edit'), send(async req => ({ data: await service.updateWorkOrder(pool, req.user, req.params.id, req.body || {}) })));
  router.post('/work-orders/:id/transition', send(async req => {
    const status = String((req.body || {}).status || '');
    const permission = status === 'closed' ? 'work_order.close' : (['seen', 'doing', 'hold', 'done'].includes(status) ? 'work_order.execute' : 'work_order.edit');
    if (!await security.hasPermission(req.user, permission)) {
      const error = new Error('PERMISSION_DENIED');
      error.status = 403;
      error.code = 'PERMISSION_DENIED';
      throw error;
    }
    if (status === 'done' && req.body?.report?.createDefectRequest === true
        && !await security.hasPermission(req.user, 'request.create')) {
      throw routeError(403, 'PERMISSION_DENIED', 'request.create');
    }
    return { data: await service.transitionWorkOrder(pool, req.user, req.params.id, req.body || {}) };
  }));
  router.post('/work-orders/:id/archive', security.authorize('work_order.archive'), send(async req => ({ data: await service.archiveWorkOrder(pool, req.user, req.params.id, req.body || {}) })));
  router.post('/work-orders/:id/cancel', security.authorize('work_order.cancel'), send(async req => ({ data: await service.cancelWorkOrder(pool, req.user, req.params.id, req.body || {}) })));
  router.post('/work-orders/:id/corrections', security.authorize('work_order.correct'), send(async req => ({ data: await service.correctRecord(pool, req.user, 'work_order', req.params.id, req.body || {}) })));

  async function planningAccess(req) {
    const [canViewPm,canViewWork,edit,pmEnabled,workEnabled] = await Promise.all([
      ...['pm.view','work_order.view','work_order.edit'].map(permission => security.hasPermission(req.user,permission)),
      moduleService ? moduleService.isEnabled(pool,'pm') : true,
      moduleService ? moduleService.isEnabled(pool,'work_orders') : true
    ]);
    const pm = canViewPm && pmEnabled;
    const work = canViewWork && workEnabled;
    const manual = req.user.role === 'admin' && await security.hasPermission(req.user, 'planning.view');
    if (!pm && !work && !manual) throw routeError(403, 'PERMISSION_DENIED');
    return { pm,work,manual,scheduleWork:work&&edit };
  }


  // R4.8: canonical factory scope, shared with the historical KPI query.
  const r48ScopeSql = `WITH RECURSIVE tree AS (
  SELECT id, CASE WHEN id='bfg-transport' THEN 'BT' ELSE code END AS factory, ARRAY[id]::text[] AS path
  FROM assets WHERE deleted_at IS NULL AND (id='bfg-transport' OR (type='site' AND code IN ('B1','B2','B3','B4','B5','B6')))
  UNION ALL SELECT a.id,t.factory,t.path||a.id FROM assets a JOIN tree t ON a.parent=t.id
  WHERE a.deleted_at IS NULL AND NOT a.id=ANY(t.path)
), scopes AS (SELECT id,CASE WHEN count(DISTINCT factory)=1 THEN min(factory) ELSE 'UNMAPPED' END AS scope FROM tree GROUP BY id)`;
  function r48Factory(req) {
    const v=String(req.query.factoryNo??'');
    if(v==='')return null;
    if(!/^[1-6]$/.test(v))throw routeError(422,'FACTORY_INVALID');
    if(req.user.role!=='admin')throw routeError(403,'PERMISSION_DENIED');
    return 'B'+v;
  }
  router.get('/planning/backlog', send(async req => {
    if(req.user.role!=='admin')throw routeError(403,'PERMISSION_DENIED');
    const access=await planningAccess(req),factory=r48Factory(req);
    const cal=await security.hasPermission(req.user,'calibration.view') && await security.hasPermission(req.user,'equipment.view');
    const inventory=await security.hasPermission(req.user,'inventory.view') && await security.hasPermission(req.user,'equipment.view');
    const {rows:[result]}=await pool.query(r48ScopeSql+`,
      plans AS (SELECT p.id,p.asset_id AS "assetId",p.code,p.title,p.status,p.schedule_basis AS basis,p.first_due_at AS "firstDue",p.next_due_at AS "nextDue",p.last_completed_at AS "lastCompleted",p.interval_days AS "intervalDays",p.ext->'intervalMeters' AS "intervalMeters",p.ext->'usageServiceBaseline' AS "serviceBaseline",coalesce(s.scope,'UNMAPPED') AS scope,a.name AS equipment,a.code AS "equipmentCode",t.name AS target,u.name AS owner,p.estimated_duration_minutes AS minutes,p.ext->>'targetNodeId' AS "targetId"
       FROM pm_plans p LEFT JOIN assets a ON a.id=p.asset_id AND a.deleted_at IS NULL LEFT JOIN scopes s ON s.id=p.asset_id LEFT JOIN assets t ON t.id=p.ext->>'targetNodeId' AND t.deleted_at IS NULL LEFT JOIN users u ON u.id=p.owner
       WHERE $2::boolean AND p.deleted_at IS NULL AND p.archived_at IS NULL AND ($1::text IS NULL OR s.scope=$1)),
      orders AS (SELECT w.id,w.asset_id AS "assetId",w.priority,w.failure_type AS "failureType",w.no AS code,w.descr AS title,w.status,w.type AS basis,coalesce(s.scope,'UNMAPPED') AS scope,a.name AS equipment,a.code AS "equipmentCode",u.name AS owner,w.due_at AS "nextDue",w.times->>'plannedDate' AS "plannedDate",w.row_version AS "rowVersion",($5::boolean AND a.id IS NOT NULL AND w.status IN ('draft','open','assigned','seen','hold') AND coalesce(w.times->>'start','')='') AS "canSchedule",(w.due_at IS NULL AND coalesce(w.times->>'plannedDate','')='' AND NOT EXISTS(SELECT 1 FROM plan_events e WHERE e.wo_id=w.id AND e.date IS NOT NULL AND coalesce(e.status,'') NOT IN ('cancel','cancelled'))) AS unscheduled
       FROM work_orders w LEFT JOIN assets a ON a.id=w.asset_id AND a.deleted_at IS NULL LEFT JOIN scopes s ON s.id=w.asset_id LEFT JOIN users u ON u.id=w.assignee
       WHERE $3::boolean AND w.deleted_at IS NULL AND ($1::text IS NULL OR s.scope=$1)),
      cal AS (SELECT i.id,i.asset_id AS "assetId",i.code,i.name AS title,i.type AS basis,i.period_days AS "periodDays",coalesce(s.scope,'UNMAPPED') AS scope,a.name AS equipment,a.code AS "equipmentCode",r.recorded_at::text AS recorded_at,r.details,d.validity AS certificate_validity,d.id AS certificate_id
        FROM instruments i JOIN assets a ON a.id=i.asset_id AND a.deleted_at IS NULL LEFT JOIN scopes s ON s.id=i.asset_id
        LEFT JOIN LATERAL (SELECT rr.* FROM dossier_records rr WHERE rr.kind='calibration' AND coalesce(rr.target_id,rr.equipment_id)=i.asset_id AND rr.details->>'code'=i.code AND rr.details->>'checkType'='calibration' ORDER BY rr.recorded_at DESC,rr.created_at DESC LIMIT 1) r ON true
        LEFT JOIN dossier_documents d ON d.id=r.evidence_id AND coalesce(d.target_id,d.equipment_id)=i.asset_id AND d.category='certificate' AND NOT EXISTS(SELECT 1 FROM dossier_documents newer WHERE newer.equipment_id=d.equipment_id AND newer.code=d.code AND newer.version>d.version)
        WHERE $4::boolean AND ($1::text IS NULL OR s.scope=$1)),
      spares AS (SELECT rel.asset_id AS "assetId",i.id AS "itemId",i.code,i.name AS title,i.unit,a.code AS "equipmentCode",a.name AS equipment,coalesce(s.scope,'UNMAPPED') AS scope,rel.quantity_required AS "required",i.min_stock AS "minimum",stock.available,stock.coverage
        FROM asset_spare_parts rel JOIN items i ON i.id=rel.item_id AND i.deleted_at IS NULL JOIN assets a ON a.id=rel.asset_id AND a.deleted_at IS NULL LEFT JOIN scopes s ON s.id=a.id
        LEFT JOIN LATERAL (SELECT sum(b.on_hand-b.reserved) AS available,count(*) AS coverage FROM item_balances b JOIN storage_locations l ON l.id=b.location_id AND l.deleted_at IS NULL JOIN warehouses w ON w.id=l.warehouse_id AND w.deleted_at IS NULL AND w.active=true WHERE b.item_id=i.id) stock ON true
        WHERE $6::boolean AND rel.deleted_at IS NULL AND ($1::text IS NULL OR s.scope=$1))
      SELECT jsonb_build_object('format','BFG-PLANNING-48','scope',$1::text,'pmAllowed',$2::boolean,'workAllowed',$3::boolean,'calAllowed',$4::boolean,
       'plans',(SELECT coalesce(jsonb_agg(to_jsonb(plans) ORDER BY code,id),'[]'::jsonb) FROM plans),
       'orders',(SELECT coalesce(jsonb_agg(to_jsonb(orders) ORDER BY code,id),'[]'::jsonb) FROM orders),
       'calibration',(SELECT coalesce(jsonb_agg(to_jsonb(cal) ORDER BY code,id),'[]'::jsonb) FROM cal),
       'inventoryAllowed',$6::boolean,'spares',(SELECT coalesce(jsonb_agg(to_jsonb(spares) ORDER BY code,"assetId"),'[]'::jsonb) FROM spares)) AS data`,[factory,access.pm,access.work,cal,access.scheduleWork,inventory]);
    return {data:result.data};
  }));

  router.get('/planning/board', send(async req => {
    const factory=r48Factory(req);
    const result=await service.planningBoard(pool,req.user,req.query,await planningAccess(req));
    if(factory){
      const {rows}=await pool.query(r48ScopeSql+' SELECT id FROM scopes WHERE scope=$1',[factory]);
      const ids=new Set(rows.map(r=>r.id));
      result.items=result.items.filter(r=>ids.has(r.equipmentId));
    }
    return {data:result};
  }));
  router.post('/planning/optimize', send(async req => {
    const access=await planningAccess(req);
    if(!access.scheduleWork)throw routeError(403,'PERMISSION_DENIED','work_order.edit');
    return {data:await service.planningOptimization(pool,req.user,req.body||{},access)};
  }));
  router.post('/planning/optimize/apply', send(async req => {
    const access=await planningAccess(req);
    if(!access.scheduleWork)throw routeError(403,'PERMISSION_DENIED','work_order.edit');
    return {data:await service.applyPlanningOptimization(pool,req.user,req.body||{},access)};
  }));
  router.get('/planning/unscheduled-work-orders', security.authorize('work_order.view'), security.authorize('work_order.edit'), send(async req => ({
    data:await service.unscheduledWorkOrders(pool, req.user)
  })));
  router.get('/planning/work-orders/:id', security.authorize('work_order.view'), send(async req => ({
    data:await service.planningWorkOrder(pool, req.user, req.params.id)
  })));
  router.post('/planning/work-orders/:id/schedule', security.authorize('work_order.view'), security.authorize('work_order.edit'), send(async req => ({
    data:await service.scheduleWorkOrder(pool, req.user, req.params.id, req.body || {})
  })));
  router.get('/pm-schedule', security.authorize('pm.view'), send(async req => {
    const [includeCosts,includeParts] = await Promise.all([
      security.hasPermission(req.user, 'cost.view'), security.hasPermission(req.user, 'inventory.view')
    ]);
    return { data:await service.pmScheduleReport(pool, req.user, { ...req.query, includeCosts, includeParts }) };
  }));
  router.post('/pm-plans/:id/reschedule', security.authorize('pm.schedule'), send(async req => ({
    data:await service.reschedulePmPlan(pool, req.user, req.params.id, req.body || {})
  })));
  router.get('/pm-plans', security.authorize('pm.view'), send(async req => {
    const includeArchived = includeArchivedFrom(req);
    if (includeArchived) await requireArchivedPermission(req);
    return { data:await service.listPmPlans(pool, req.user, { assetId:req.query.assetId || null, includeArchived }) };
  }));
  router.get('/pm-plans/:id', security.authorize('pm.view'), send(async req => {
    const includeArchived = includeArchivedFrom(req);
    if (includeArchived) await requireArchivedPermission(req);
    return { data:await service.getPmPlan(pool, req.user, req.params.id, { includeArchived }) };
  }));
  async function pmWriteInput(req) {
    const body = req.body || {};
    if (Object.hasOwn(body, 'requiredParts') && !await security.hasPermission(req.user, 'inventory.view')) {
      throw routeError(403, 'PERMISSION_DENIED', 'inventory.view');
    }
    return body;
  }
  router.post('/pm-plans', security.authorize('pm.create'), send(async req => ({ data:await service.createPmPlan(pool, req.user, await pmWriteInput(req)) })));
  router.patch('/pm-plans/:id', security.authorize('pm.edit'), send(async req => ({ data:await service.updatePmPlan(pool, req.user, req.params.id, await pmWriteInput(req)) })));
  router.post('/pm-plans/:id/archive', security.authorize('pm.archive'), send(async req => {
    const body = req.body || {};
    return { data:await service.archivePmPlan(pool, req.user, req.params.id, { rowVersion:body.rowVersion, reason:body.reason }) };
  }));
  router.post('/pm-plans/:id/restore', security.authorize('pm.restore'), send(async req => ({
    data:await service.restorePmPlan(pool, req.user, req.params.id, { rowVersion:(req.body || {}).rowVersion })
  })));
  router.post('/pm-plans/:id/cancel', security.authorize('pm.cancel'), send(async req => ({ data:await service.cancelPmPlan(pool, req.user, req.params.id, req.body || {}) })));
  router.post('/pm-plans/:id/generate-work-order', security.authorize('pm.generate'), send(async req => {
    const body=req.body||{};
    if(Object.hasOwn(body,'assignee')&&(req.user.role!=='admin'||!await security.hasPermission(req.user,'work_order.create')))throw routeError(403,'PERMISSION_DENIED','work_order.create');
    return {data:await service.generatePmWorkOrder(pool,req.user,req.params.id,body)};
  }));
  router.post('/pm-plans/:id/corrections', security.authorize('pm.correct'), send(async req => ({ data:await service.correctRecord(pool, req.user, 'pm_plan', req.params.id, req.body || {}) })));

  router.get('/pm-plans/:id/parts-readiness', security.authorize('pm.view'), security.authorize('inventory.view'), send(async req => ({
    data:await service.pmPartsReadiness(pool, req.user, req.params.id)
  })));
  router.get('/pm-plans/:id/due', security.authorize('pm.schedule'), send(async req => {
    const includeArchived = includeArchivedFrom(req);
    if (includeArchived) await requireArchivedPermission(req);
    return { data:await service.getPmDue(pool, req.user, req.params.id,
      { evaluatedAt:req.query.evaluatedAt }, { includeArchived }) };
  }));
  router.get('/pm-plans/:id/occurrences', security.authorize('pm.view'), send(async req => {
    const includeArchived = includeArchivedFrom(req);
    if (includeArchived) await requireArchivedPermission(req);
    return { data:await service.listPmOccurrences(pool, req.user, req.params.id, { includeArchived }) };
  }));
  router.get('/pm-plans/:id/occurrences/:occurrenceId', security.authorize('pm.view'), send(async req => {
    const includeArchived = includeArchivedFrom(req);
    if (includeArchived) await requireArchivedPermission(req);
    return { data:await service.getPmOccurrence(pool, req.user, req.params.id, req.params.occurrenceId, { includeArchived }) };
  }));
  router.post('/pm-plans/:id/occurrences', security.authorize('pm.schedule'), send(async req => {
    const body = req.body || {};
    return { data:await service.createPmOccurrence(pool, req.user, req.params.id, {
      rowVersion:body.rowVersion, evaluatedAt:body.evaluatedAt, periodKey:body.periodKey
    }) };
  }));
  router.patch('/pm-plans/:id/occurrences/:occurrenceId/due-status', security.authorize('pm.schedule'), send(async req => {
    const body = req.body || {};
    return { data:await service.updatePmOccurrenceDueStatus(pool, req.user, req.params.id, req.params.occurrenceId, {
      rowVersion:body.rowVersion, evaluatedAt:body.evaluatedAt
    }) };
  }));

  const historyR4104 = require('./history-r4104');
  router.use('/maintenance/history-r4104', (req,res,next)=>{res.set('Cache-Control','private, no-store');next();});
  router.get('/maintenance/history-r4104', send(req=>historyR4104.report(pool,req.user,security)));
  router.get('/maintenance/history-r4104/:id/revisions', send(req=>historyR4104.revisions(pool,req.user,security,req.params.id)));
  router.post('/maintenance/history-r4104/:id/corrections', send(req=>historyR4104.correct(pool,req.user,security,req.params.id,req.body||{})));

  const failureReviewR4107=require('./failure-review-r4107');
  router.use('/maintenance/failure-review-r4107',(req,res,next)=>{res.set('Cache-Control','private, no-store');next();});
  router.get('/maintenance/failure-review-r4107',send(req=>failureReviewR4107.report(pool,req.user,security)));
  router.get('/maintenance/failure-review-r4107/:id/revisions',send(req=>failureReviewR4107.revisions(pool,req.user,security,req.params.id)));
  router.post('/maintenance/failure-review-r4107/:id/review',send(req=>failureReviewR4107.save(pool,req.user,security,req.params.id,req.body||{})));

  router.get('/maintenance/equipment/:id/links', security.authorize('equipment.view'), send(async req => ({ data: await service.equipmentLinks(pool, req.params.id) })));
  return router;
}

module.exports = { createMaintenanceRouter };
