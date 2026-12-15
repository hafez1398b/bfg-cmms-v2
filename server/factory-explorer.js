'use strict';

const express=require('express');
const {coded}=require('./equipment-service');

const domainPermission={
  equipment:'equipment.view',history:'work_order.view',work:'work_order.view',
  pm:'pm.view',costs:'cost.view',requests:'request.view',documents:'equipment.view',
  calibration:'calibration.view',inventory:'inventory.view',planning:'equipment.view',dashboard:'equipment.view',
  projects:'projects.view',personnel:'users.view',tools:'tools.view',permits:'permits.view'
};
const digits='۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩';
function normalize(value){
  return String(value||'').normalize('NFKC').toLowerCase().replace(/[۰-۹٠-٩]/g,char=>String(digits.indexOf(char)%10))
    .replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\u200c\u200d]/g,' ').replace(/\s+/g,' ').trim();
}
function numberOf(value){
  const match=normalize(value).match(/(?:بسپار(?:\s*فوم)?\s*[-–—]?\s*|\bbes(?:e)?par\s*[-–—]?\s*|^(?:demo-)?(?:b|bf|factory[-_]?))([1-6])(?!\d)/i);
  return match?Number(match[1]):null;
}
const SUPPORTED=[1,2,3,4,5,6];
const viewModules={equipment:['equipment'],history:['work_orders'],work:['work_orders'],pm:['pm'],costs:['inventory','work_orders'],requests:['requests'],documents:['equipment'],calibration:['equipment'],inventory:['inventory','equipment'],planning:['work_orders','pm'],projects:['equipment'],personnel:['equipment'],tools:['equipment'],permits:['work_orders']};
const adminViews=new Set(['projects','personnel','tools','permits']);
function parseFactory(value){
  if(value==null||value==='')return null;
  if((typeof value!=='string'&&typeof value!=='number')||!(/^[1-6]$/).test(String(value)))throw coded(422,'FACTORY_INVALID');
  return Number(value);
}
const clean=value=>normalize(value).replace(/[^\p{L}\p{N}]/gu,'');
function intent(question){
  const text=normalize(question);
  const factoryNo=numberOf(text);
  const equipmentCodes=[...text.matchAll(/\bb[1-6][a-z]+\d+[a-z0-9-]*/g)].map(match=>match[0]);
  const orderType=/(?:\bem\b|اضطرار)/i.test(text)?'EM':/(?:\bpm\b|پیشگیرانه)/i.test(text)?'PM':null;
  const named=text.match(/(?:مربوط به|برای تجهیز|برای دستگاه|دستگاه)\s+([^،؟.]+)/)?.[1]
    ?.split(/\s+(?:رو|را|بسپار|همراه|به همراه|برام|برای من|بیار|بیاور|نمایش)\b|\s+(?:رو|را|بسپار|همراه|به همراه|برام|برای من|بیار|بیاور|نمایش)(?=\s|$)/u)[0]?.trim();
  const terms=/الکترو\s*موتور|موتور\s*برقی|\belectric\s+motor|\bmotors?\b/.test(text)?['الکتروموتور','موتورالکتریکی','موتوربرقی','electricmotor','motor']:
    /پمپ|\bpumps?\b/.test(text)?['پمپ','pump']:equipmentCodes.length?equipmentCodes:named?[named]:[];
  const category=/ماشین\s*آلات/.test(text)?'ماشینآلات':null;
  const views=[];
  if(/هزینه|\bcosts?\b/.test(text))views.push('costs');
  if(/سوابق|سابقه|تاریخچه|\bhistory\b/.test(text))views.push('history');
  if(/برنامه\s*(?:نگهداری|سرویس)|برنامه\s*(?:های\s*)?pm|\bpm\b/i.test(text)&&(!views.includes('costs')||/برنامه/.test(text)))views.push('pm');
  if(/دستور\s*کار/.test(text)&&!views.includes('history')&&!views.includes('costs'))views.push('work');
  if(/درخواست\s*کار/.test(text))views.push('requests');
  if(/چک\s*لیست|کالیبراسیون|بازرسی\s*ایمنی/.test(text)&&!views.length)views.push('calibration');
  if(/مدارک|اسناد|مستندات/.test(text))views.push('documents');
  if(/انبار|قطعات یدکی|موجودی/.test(text))views.push('inventory');
  if(/برنامه\s*ریزی|کارت\s*روزانه/.test(text)&&!views.length)views.push('planning');
  if(!views.length&&!(terms.length||category||/تجهیز|\bassets?\b/.test(text)))return null;
  if(!views.length||terms.length||category)views.unshift('equipment');
  return {factoryNo,terms,category,orderType,views};
}

const SCOPE=`WITH RECURSIVE lineage(id,parent,depth,path) AS (
  SELECT id,parent,0,ARRAY[id] FROM assets WHERE id=ANY($1::text[]) AND deleted_at IS NULL
  UNION ALL
  SELECT child.id,child.parent,l.depth+1,l.path||child.id
  FROM lineage l JOIN assets child ON child.parent=l.id
  WHERE child.deleted_at IS NULL AND l.depth<40 AND NOT child.id=ANY(l.path)
), eligible AS (
  SELECT a.*,c.name category_name
  FROM assets a LEFT JOIN asset_categories c ON c.id=a.category_id
  WHERE a.deleted_at IS NULL AND a.type='eq'
    AND ($1::text[] IS NULL OR c.factory_asset_id=ANY($1) OR (c.factory_asset_id IS NULL AND a.id IN(SELECT id FROM lineage)))
    AND ($2::boolean OR EXISTS(
      SELECT 1 FROM user_scopes s WHERE s.user_id=$3 AND
      (s.scope_type='company' OR s.scope_type='equipment' AND s.scope_id=a.id
      OR s.scope_type='factory' AND (
        s.scope_id=c.factory_asset_id OR c.factory_asset_id IS NULL AND s.scope_id=(
          WITH RECURSIVE parents(id,parent,kind,depth) AS (
            SELECT a.id,a.parent,a.ext->>'nodeKind',0
            UNION ALL SELECT p.id,p.parent,p.ext->>'nodeKind',parents.depth+1
            FROM parents JOIN assets p ON p.id=parents.parent WHERE parents.depth<40 AND p.deleted_at IS NULL
          ) SELECT id FROM parents WHERE kind='factory' ORDER BY depth LIMIT 1
        )
      ))))
), roots AS (
  SELECT a.* FROM eligible a
  WHERE COALESCE(NULLIF(a.ext->>'structureKind',''),NULLIF(a.ext->>'nodeKind',''),'equipment')
    NOT IN ('sub-equipment','subsystem','main-component','sub-component','sub','sys','panel')
    AND NOT EXISTS (SELECT 1 FROM assets p WHERE p.id=a.parent AND p.type='eq' AND p.deleted_at IS NULL)
), parts(root_id,id,name,code,depth,path) AS (
  SELECT a.id,p.id,p.name,p.code,1,ARRAY[a.id,p.id] FROM roots a JOIN eligible p ON p.parent=a.id
  WHERE p.type='eq' AND p.deleted_at IS NULL
  UNION ALL SELECT parts.root_id,p.id,p.name,p.code,parts.depth+1,parts.path||p.id FROM parts JOIN eligible p ON p.parent=parts.id
  WHERE p.type='eq' AND p.deleted_at IS NULL AND parts.depth<40 AND NOT p.id=ANY(parts.path)
), matched_parts AS (
  SELECT DISTINCT parts.root_id,parts.id,parts.name,parts.code FROM parts,unnest($5::text[]) word
  WHERE regexp_replace(translate(lower(concat_ws(' ',parts.name,parts.code)),'يىك','ییک'),'[[:space:]‌_-]','','g') ILIKE '%'||word||'%'
), matched_roots AS (
  SELECT a.* FROM roots a
  WHERE ($4::text IS NULL OR regexp_replace(translate(lower(COALESCE(a.category_name,a.cls,'')),'يىك','ییک'),'[[:space:]‌_-]','','g') ILIKE '%'||$4||'%')
  AND (cardinality($5::text[])=0 OR EXISTS (
    SELECT 1 FROM unnest($5::text[]) word
    WHERE regexp_replace(translate(lower(concat_ws(' ',a.name,a.code,a.cls,a.model)),'يىك','ییک'),'[[:space:]‌_-]','','g') ILIKE '%'||word||'%'
  ) OR a.id IN (SELECT root_id FROM matched_parts))
)`;

const statements={
  projects:`SELECT p.id,p.code,p.title,p.status AS detail,p.from_at::text AS at,NULL::text AS equipment,'readonly' AS action
    FROM projects p WHERE EXISTS(SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p.assets)='array' THEN p.assets ELSE '[]'::jsonb END) j(asset_id) JOIN eligible a ON a.id=j.asset_id)
    ORDER BY p.from_at DESC NULLS LAST,p.id`,
  personnel:`SELECT u.id,NULL::text AS code,u.name AS title,u.unit AS detail,NULL::text AS at,NULL::text AS equipment,'readonly' AS action
    FROM users u WHERE u.active=true AND (EXISTS(SELECT 1 FROM user_scopes s WHERE s.user_id=u.id AND
     ((s.scope_type='factory' AND s.scope_id=ANY($1::text[])) OR (s.scope_type='equipment' AND EXISTS(SELECT 1 FROM eligible a WHERE a.id=s.scope_id))))
     OR EXISTS(SELECT 1 FROM work_orders w JOIN eligible a ON a.id=w.asset_id WHERE w.assignee=u.id AND w.deleted_at IS NULL)
     OR EXISTS(SELECT 1 FROM pm_plans p JOIN eligible a ON a.id=p.asset_id WHERE p.owner=u.id AND p.deleted_at IS NULL))
    ORDER BY u.name,u.id`,
  tools:`SELECT t.id,t.code,t.name AS title,t.status AS detail,NULL::text AS at,NULL::text AS equipment,'readonly' AS action
    FROM tools t WHERE EXISTS(SELECT 1 FROM assets a WHERE a.id=ANY($1::text[]) AND t.factory IN(a.id,a.code,a.name))
    ORDER BY t.name,t.id`,
  permits:`SELECT p.id,p.no AS code,p.type AS title,p.status AS detail,p.from_at::text AS at,a.name AS equipment,'readonly' AS action
    FROM permits p JOIN work_orders w ON w.id=p.wo_id AND w.deleted_at IS NULL JOIN eligible a ON a.id=w.asset_id
    ORDER BY p.from_at DESC NULLS LAST,p.id`,
  equipment:`SELECT a.id,a.code,a.name AS title,a.category_name AS detail,NULL::text AS equipment_id,NULL::text AS equipment,'equipment' AS action FROM matched_roots a
    UNION ALL SELECT p.id,p.code,p.name,'جزء تجهیز',a.id,a.name,'structure' FROM matched_parts p JOIN matched_roots a ON a.id=p.root_id ORDER BY title,id`,
  history:`SELECT w.id,w.no AS code,w.descr AS title,w.type AS detail,w.times->>'end' AS at,a.name AS equipment,'work' AS action
    FROM work_orders w JOIN matched_roots a ON a.id=w.asset_id WHERE w.deleted_at IS NULL AND w.status IN('done','closed','completed')
    AND ($6::text IS NULL OR upper(w.type)=$6) ORDER BY w.created_at DESC NULLS LAST,w.id`,
  work:`SELECT w.id,w.no AS code,w.descr AS title,w.type AS detail,w.status,w.created_at::text AS at,a.name AS equipment,'work' AS action
    FROM work_orders w JOIN matched_roots a ON a.id=w.asset_id WHERE w.deleted_at IS NULL
    AND ($6::text IS NULL OR upper(w.type)=$6) ORDER BY w.created_at DESC NULLS LAST,w.id`,
  pm:`SELECT p.id,p.code,p.title,p.status AS detail,COALESCE(p.next_due_at,p.first_due_at)::text AS at,a.name AS equipment,'pm' AS action
    FROM pm_plans p JOIN matched_roots a ON a.id=p.asset_id WHERE p.deleted_at IS NULL AND p.archived_at IS NULL
    ORDER BY COALESCE(p.next_due_at,p.first_due_at) NULLS LAST,p.id`,
  costs:`SELECT c.id,w.no AS code,w.descr AS title,w.type AS detail,c.created_at::text AS at,a.name AS equipment,w.id AS work_id,
    (CASE c.direction WHEN 'credit' THEN -c.amount ELSE c.amount END)::float8 AS amount,
    (c.description LIKE 'DEMO-B1P01:%') AS demo,'work' AS action
    FROM work_order_costs c JOIN work_orders w ON w.id=c.work_order_id JOIN matched_roots a ON a.id=w.asset_id
    WHERE c.voided_at IS NULL AND ($6::text IS NULL OR upper(w.type)=$6) ORDER BY c.created_at DESC,c.id`,
  requests:`SELECT r.id,r.no AS code,r.descr AS title,r.status AS detail,r.created_at::text AS at,a.name AS equipment,'requests' AS action
    FROM requests r JOIN matched_roots a ON a.id=r.asset_id WHERE r.deleted_at IS NULL ORDER BY r.created_at DESC,r.id`,
  documents:`SELECT d.id,d.code,d.title,d.category AS detail,d.created_at::text AS at,a.name AS equipment,a.id AS equipment_id,'documents' AS action
    FROM dossier_documents d JOIN matched_roots a ON a.id=d.equipment_id ORDER BY d.created_at DESC,d.id`,
  calibration:`SELECT r.id,NULL AS code,r.details->>'title' AS title,r.details->>'result' AS detail,r.recorded_at::text AS at,
    a.name AS equipment,a.id AS equipment_id,'calibration' AS action
    FROM dossier_records r JOIN matched_roots a ON a.id=r.equipment_id WHERE r.kind='calibration' ORDER BY r.recorded_at DESC,r.id`,
  inventory:`SELECT DISTINCT a.id,i.code,i.name AS title,rel.relation_type AS detail,NULL::text AS at,a.name AS equipment,
    a.id AS equipment_id,'spares' AS action
    FROM asset_spare_parts rel LEFT JOIN parts p ON p.id=rel.asset_id
    JOIN matched_roots a ON a.id=COALESCE(p.root_id,rel.asset_id) JOIN items i ON i.id=rel.item_id
    WHERE rel.deleted_at IS NULL AND i.deleted_at IS NULL AND i.ext->'mro'->>'kind'='spare' ORDER BY title,a.id`,
  planning:`SELECT w.id,w.no AS code,w.descr AS title,w.type AS detail,
    COALESCE(w.times->>'plannedDate',w.due_at::date::text) AS at,a.name AS equipment,'work' AS action
    FROM work_orders w JOIN matched_roots a ON a.id=w.asset_id WHERE w.deleted_at IS NULL AND w.status NOT IN('cancel','cancelled','closed','done','completed')
    AND COALESCE(w.times->>'plannedDate',w.due_at::date::text) IS NOT NULL AND ($6::text IS NULL OR upper(w.type)=$6)
    UNION ALL SELECT p.id,p.code,p.title,'PM',COALESCE(p.next_due_at,p.first_due_at)::date::text,a.name,'pm'
    FROM pm_plans p JOIN matched_roots a ON a.id=p.asset_id WHERE p.deleted_at IS NULL AND p.archived_at IS NULL AND p.status='active'
    AND COALESCE(p.next_due_at,p.first_due_at) IS NOT NULL AND ($6::text IS NULL OR $6='PM') ORDER BY at,id`
};

async function factories(pool,user){
  const {rows}=await pool.query(`SELECT a.id,a.code,a.name
    FROM assets a WHERE a.deleted_at IS NULL AND (a.ext->>'nodeKind'='factory' OR a.cls='کارخانه')
    AND ($1::boolean OR EXISTS(SELECT 1 FROM user_scopes s WHERE s.user_id=$2 AND (s.scope_type='company'
      OR s.scope_type='factory' AND s.scope_id=a.id
      OR s.scope_type='equipment' AND EXISTS(SELECT 1 FROM assets e JOIN asset_categories c ON c.id=e.category_id
        WHERE e.id=s.scope_id AND c.factory_asset_id=a.id AND e.deleted_at IS NULL))))
    ORDER BY a.name,a.id`,[user.role==='admin',user.id]);
  return SUPPORTED.map(number=>{
    const matches=rows.filter(row=>(numberOf(row.name)||numberOf(row.code))===number);
    return {number,label:'بسپار '+number,id:matches.length===1?matches[0].id:null,ambiguous:matches.length>1};
  });
}

function createFactoryExplorer({pool,security,authenticateToken,moduleService}){
  const router=express.Router();
  router.use(authenticateToken);
  const send=handler=>async(req,res,next)=>{
    try{res.json({data:await handler(req)});}catch(error){next(error);}
  };
  async function records(user,filter,views,offset=0){
    const slots=await factories(pool,user);
    const factory=slots.find(slot=>slot.number===filter.factoryNo);
    if(filter.factoryNo&&!factory?.id)return {factory,sections:[],unavailable:true};
    const factoryIds=factory?.id?[factory.id]:(filter.sixFactories?slots.filter(s=>s.id).map(s=>s.id):null);
    const values=[factoryIds,user.role==='admin',user.id,filter.category||null,filter.terms.map(clean),filter.orderType||null];
    const sections=await Promise.all(views.map(async view=>{
      if(adminViews.has(view)&&user.role!=='admin')return {view,denied:true,rows:[]};
      if(!moduleService)return {view,denied:true,rows:[]};
      for(const moduleId of viewModules[view]||[])if(!await moduleService.isEnabled(pool,moduleId))return {view,denied:true,rows:[]};
      if(!await security.hasPermission(user,domainPermission[view])
        || view==='planning'&&(!await security.hasPermission(user,'work_order.view')||!await security.hasPermission(user,'pm.view')))return {view,denied:true,rows:[]};
      const params=statements[view].includes('$6')?values:values.slice(0,5);
      const q=filter.q||null, state=filter.state||null, row=offset;
      const {rows}=await pool.query(SCOPE+` SELECT result.*,count(*) OVER()::int AS total FROM (${statements[view]}) result
        WHERE ($${params.length+1}::text IS NULL OR strpos(lower(concat_ws(' ',result.code,result.title,result.equipment)),lower($${params.length+1}))>0)
          AND ($${params.length+2}::text IS NULL OR COALESCE(to_jsonb(result)->>'status',result.detail)=$${params.length+2})
        ORDER BY result.title NULLS LAST,result.id LIMIT 50 OFFSET ${params.length+3}`,[...params,q,state,row]);
      const total=rows[0]?.total||0;
      return {view,total,offset,rows:rows.map(({total,...row})=>row)};
    }));
    let categories=[];
    if(filter.withCategories){
      const result=await pool.query(SCOPE+` SELECT DISTINCT category_name FROM matched_roots
        WHERE category_name IS NOT NULL ORDER BY category_name`,[...values.slice(0,3),null,[]]);
      categories=result.rows.map(row=>row.category_name);
    }
    return {factory,sections,categories,coverage:slots.filter(s=>s.id).length};
  }
  router.get('/factories',security.authorize('equipment.view'),send(req=>factories(pool,req.user)));
  router.get('/records',security.authorize('equipment.view'),send(async req=>{
    const view=String(req.query.view||'equipment');
    if(!Object.hasOwn(statements,view)&&view!=='dashboard')throw coded(422,'FACTORY_VIEW_INVALID');
    const factoryNo=parseFactory(req.query.factoryNo);
    const offset=Number(req.query.offset)||0;
    if(!Number.isInteger(offset)||offset<0||offset>100000)throw coded(422,'FACTORY_PAGE_INVALID');
    const q=String(req.query.q||'').trim();
    const category=String(req.query.category||'');
    const state=String(req.query.state||'');
    const orderType=String(req.query.orderType||'');
    if(q.length>150||category.length>120||state.length>32||orderType&&!['PM','EM','CM','BD'].includes(orderType)){
      throw coded(422,'FACTORY_FILTER_INVALID');
    }
    const filter={factoryNo,terms:[],category:clean(category)||null,orderType:orderType||null,q,state,withCategories:view!=='dashboard',sixFactories:view==='dashboard'||adminViews.has(view)};
    return records(req.user,filter,view==='dashboard'?['equipment','pm','work','requests','costs']: [view],offset);
  }));
  router.post('/ask',security.authorize('equipment.view'),security.authorize('ai.use'),send(async req=>{
    const text=req.body?.text;
    if(typeof text!=='string'||text.length>1500)throw coded(422,'SELENE_QUERY_INVALID');
    const requested=intent(text);
    if(!requested)return {handled:false};
    const selected=parseFactory(req.body.factoryNo);
    const offset=Number(req.body.offset)||0;
    if(!Number.isInteger(offset)||offset<0||offset>100000)throw coded(422,'FACTORY_PAGE_INVALID');
    const filter={...requested,factoryNo:requested.factoryNo||selected};
    return {handled:true,...await records(req.user,filter,requested.views,offset)};
  }));
  router.use((error,req,res,next)=>{
    if(res.headersSent)return next(error);
    const status=Number(error.status)||500;
    res.status(status).json({error:status>=500?'FACTORY_QUERY_FAILED':error.code||error.message});
  });
  return router;
}

module.exports={createFactoryExplorer,intent,numberOf,parseFactory};
