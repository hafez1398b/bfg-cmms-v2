'use strict';

const {randomUUID,createHash}=require('node:crypto');
const {coded,canEquipment}=require('./equipment-service');
const structure=require('./equipment-structure');
const files=require('./file-policy');
const {validateImportFile}=require('./import-file-policy');

const {createRequestInTransaction}=require('./maintenance-service');

const KINDS=new Set(['measurement','calibration','risk']);
const CATEGORIES=new Set(['manual','catalog','electrical','mechanical','hydraulic','pneumatic','operation','maintenance','safety','standard','certificate','nameplate','photo','other']);
const UUID=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const DOCUMENT_FIELDS=`d.id,d.equipment_id,d.target_id,d.code,d.version,d.title,d.category,d.description,d.validity,
  d.original_name,d.media_type,d.sha256,octet_length(d.body) AS byte_size,d.created_at`;

function text(value,max,required=false){
  if(value==null||value===''){if(required)throw coded(422,'DOSSIER_FIELDS_INVALID');return null;}
  if(typeof value!=='string'||value.trim().length>max||(!value.trim()&&required))throw coded(422,'DOSSIER_FIELDS_INVALID');
  return value.trim()||null;
}
function numeric(value,required=false){
  if(value==null||value===''){if(required)throw coded(422,'DOSSIER_FIELDS_INVALID');return null;}
  if(typeof value!=='number'||!Number.isFinite(value))throw coded(422,'DOSSIER_FIELDS_INVALID');
  return value;
}
function choice(value,choices){
  if(!choices.includes(value))throw coded(422,'DOSSIER_FIELDS_INVALID');
  return value;
}
function date(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw coded(422,'DOSSIER_DATE_INVALID');
  const parsed=Date.parse(value+'T00:00:00Z');
  if(!Number.isFinite(parsed)||new Date(parsed).toISOString().slice(0,10)!==value)throw coded(422,'DOSSIER_DATE_INVALID');
  return value;
}
function riskFields(input){
  const scale=key=>{
    const value=numeric(input[key],true);
    if(!Number.isInteger(value)||value<1||value>10)throw coded(422,'DOSSIER_FIELDS_INVALID');
    return value;
  };
  const severity=scale('severity'),frequency=scale('frequency'),detectability=scale('detectability');
  return {title:text(input.title,240,true),cause:text(input.cause,2000),effect:text(input.effect,2000),
    productionImpact:text(input.productionImpact,1000),safetyImpact:text(input.safetyImpact,1000),
    environmentalImpact:text(input.environmentalImpact,1000),severity,frequency,detectability,score:severity*frequency*detectability,
    control:text(input.control,2000),action:text(input.action,2000),opportunity:text(input.opportunity,2000),
    ownerId:text(input.ownerId,200),status:choice(input.status,['open','mitigating','closed'])};
}
function measurementFields(input){
  const value=numeric(input.value,true),min=numeric(input.min),max=numeric(input.max);
  if(min!=null&&max!=null&&min>max)throw coded(422,'DOSSIER_LIMITS_INVALID');
  const time=text(input.time,5);
  if(time&&!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))throw coded(422,'DOSSIER_FIELDS_INVALID');
  return {time,metric:text(input.metric,120,true),unit:text(input.unit,40,true),value,min,max,
    status:(min!=null&&value<min)||(max!=null&&value>max)?'outside_limits':min==null&&max==null?'unclassified':'within_limits',
    notes:text(input.notes,2000)};
}
function calibrationFields(input,recorded){
  const nextDue=input.nextDue?date(input.nextDue):null,validUntil=input.validUntil?date(input.validUntil):null;
  if((nextDue&&nextDue<recorded)||(validUntil&&validUntil<recorded))throw coded(422,'DOSSIER_DATE_INVALID');
  return {title:text(input.title,240,true),code:text(input.code,120),checkType:choice(input.checkType,['calibration','inspection']),
    manufacturer:text(input.manufacturer,160),model:text(input.model,160),serial:text(input.serial,160),
    range:text(input.range,120),accuracy:text(input.accuracy,120),unit:text(input.unit,40),standard:text(input.standard,200),
    provider:text(input.provider,200),certificateNo:text(input.certificateNo,120),nextDue,validUntil,
    result:choice(input.result,['passed','failed','unverified']),notes:text(input.notes,2000),
    method:input.method?choice(input.method,['internal','external']):null,masterCode:text(input.masterCode,120)};
}
function normalizeRecord(kind,input){
  if(!KINDS.has(kind))throw coded(404,'DOSSIER_KIND_INVALID');
  const recorded=date(input.date);
  const details=kind==='risk'?riskFields(input):kind==='measurement'?measurementFields(input):calibrationFields(input,recorded);
  return {recorded,details};
}

async function rootScope(client,context,{write=false,lock=false}={}){
  const {pool,security,user,equipmentId}=context;
  await structure.assertPermission({pool,security,user},'equipment.view');
  if(write&&!canEquipment(user,'edit'))throw coded(403,'EQUIPMENT_PERMISSION_DENIED');
  if(lock){
    const {rows}=await client.query('SELECT id FROM assets WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[equipmentId]);
    if(!rows.length)throw coded(404,'EQUIPMENT_NOT_FOUND');
  }
  const root=await structure.rootEquipmentById(client,equipmentId);
  await structure.assertEquipmentScope(client,user,root.id,root.factory_id);
  return root.id;
}

async function targetOf(client,root,targetId){
  const id=text(targetId,200);
  if(!id||id===root)return null;
  const depth=await structure.structureDepth(client,root,id);
  if(depth==null||depth<1||depth>3)throw coded(422,'DOSSIER_TARGET_INVALID');
  return id;
}

async function transaction(pool,callback){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const result=await callback(client);
    await client.query('COMMIT');
    return result;
  }catch(error){
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
  }finally{client.release();}
}
async function log(client,context,action,id,before,after){
  const u=context.user;
  await client.query(`INSERT INTO audit_x(id,t,u,uid,role,action,mod,entity,note,before,after)
    VALUES($1,now(),$2,$3,$4,$5,'equipment_dossier',$6,$7,$8,$9)`,
    [randomUUID(),u.name||u.username,u.id,u.role,action,id,context.equipmentId,before?JSON.stringify(before):null,JSON.stringify(after)]);
}

function readFile(input){
  const {name,base64}=input||{};
  if(typeof name!=='string'||typeof base64!=='string'||!base64||
    base64.length>Math.ceil(files.MAX_BYTES/3)*4||base64.length%4||!(/^[A-Za-z0-9+/]+={0,2}$/).test(base64))throw coded(422,'FILE_TYPE_REJECTED');
  const buffer=Buffer.from(base64,'base64');
  if(name.toLowerCase().endsWith('.md')){
    const result=validateImportFile({name,buffer});
    return {...result,mediaType:'text/markdown',sha256:createHash('sha256').update(buffer).digest('hex')};
  }
  return files.validate({name,buffer});
}

async function listDocuments(context){
  const id=await rootScope(context.pool,context);
  const {rows}=await context.pool.query(`SELECT ${DOCUMENT_FIELDS},u.name AS author,a.name AS target_name
    FROM dossier_documents d LEFT JOIN users u ON u.id=d.created_by LEFT JOIN assets a ON a.id=d.target_id
    WHERE d.equipment_id=$1 ORDER BY d.code,d.version DESC LIMIT 1000`,[id]);
  return {records:rows,canEdit:canEquipment(context.user,'edit')};
}

async function uploadDocument(context,input){
  const code=text(input.code,120,true).toUpperCase();
  const title=text(input.title,240,true),description=text(input.description,2000);
  const category=choice(input.category,[...CATEGORIES]),validity=choice(input.validity,['unverified','valid','obsolete']);
  await rootScope(context.pool,context,{write:true});
  const file=readFile(input.file);
  return transaction(context.pool,async client=>{
    const root=await rootScope(client,context,{write:true,lock:true});
    const target=await targetOf(client,root,input.targetId);
    const {rows:[previous]}=await client.query(
      'SELECT id,version,target_id FROM dossier_documents WHERE equipment_id=$1 AND code=$2 ORDER BY version DESC LIMIT 1',[root,code]);
    if((previous?.id||null)!==(input.previousId||null)||previous&&previous.target_id!==target)throw coded(409,'DOSSIER_DOCUMENT_VERSION_CONFLICT');
    const id=randomUUID(),version=(previous?.version||0)+1;
    await client.query(`INSERT INTO dossier_documents(id,equipment_id,target_id,code,version,title,category,description,validity,original_name,media_type,sha256,body,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [id,root,target,code,version,title,category,description,validity,file.originalName,file.mediaType,file.sha256,file.buffer,context.user.id]);
    const result={id,code,version,title,category,validity,target_id:target};
    await log(client,context,'upload-document',id,previous,result);
    return result;
  });
}

async function downloadDocument(context,id){
  const root=await rootScope(context.pool,context);
  if(!UUID.test(id))throw coded(404,'DOSSIER_DOCUMENT_NOT_FOUND');
  const {rows:[doc]}=await context.pool.query(
    'SELECT original_name,media_type,body FROM dossier_documents WHERE equipment_id=$1 AND id=$2',[root,id]);
  if(!doc)throw coded(404,'DOSSIER_DOCUMENT_NOT_FOUND');
  return doc;
}

async function listRecords(context,kind){
  if(!KINDS.has(kind))throw coded(404,'DOSSIER_KIND_INVALID');
  const root=await rootScope(context.pool,context);
  const {rows}=await context.pool.query(`SELECT r.*,a.name AS target_name,u.name AS author,
    owner.name AS owner_name,d.title AS evidence_title FROM dossier_records r
    LEFT JOIN assets a ON a.id=r.target_id LEFT JOIN users u ON u.id=r.created_by
    LEFT JOIN users owner ON owner.id=r.details->>'ownerId'
    LEFT JOIN dossier_documents d ON d.id=r.evidence_id
    WHERE r.equipment_id=$1 AND r.kind=$2 ORDER BY r.recorded_at DESC,r.details->>'time' DESC NULLS LAST,r.created_at DESC LIMIT 500`,[root,kind]);
  const canRequest=kind==='measurement'&&await structure.hasPermission({...context,permission:'request.create'});
  return {records:rows,canEdit:canEquipment(context.user,'edit'),canRequest};
}

async function saveRecord(context,kind,input,id=null){
  if(id&&(!UUID.test(id)||kind!=='risk'))throw coded(404,'DOSSIER_RECORD_NOT_FOUND');
  const {recorded,details}=normalizeRecord(kind,input);
  return transaction(context.pool,async client=>{
    const root=await rootScope(client,context,{write:true,lock:true});
    const target=await targetOf(client,root,input.targetId);
    const evidence=text(input.evidenceId,36);
    if(evidence){
      if(!UUID.test(evidence))throw coded(422,'DOSSIER_EVIDENCE_INVALID');
      const {rows:[doc]}=await client.query('SELECT category,media_type FROM dossier_documents WHERE equipment_id=$1 AND id=$2',[root,evidence]);
      if(!doc||(kind==='calibration'&&doc.category!=='certificate')||(kind==='measurement'&&!doc.media_type.startsWith('image/'))) {
        throw coded(422,'DOSSIER_EVIDENCE_INVALID');
      }
    }
    if(kind==='calibration'&&details.method==='internal'){
      if(!details.code||!details.masterCode||!details.notes)throw coded(422,'CAL_MASTER_REQUIRED');
      const {rows:[instrument]}=await client.query('SELECT id FROM instruments WHERE code=$1 AND asset_id=$2',[details.code,target||root]);
      const {rows:[master]}=await client.query("SELECT i.id,i.asset_id,i.code FROM instruments i JOIN assets a ON a.id=i.asset_id AND a.deleted_at IS NULL WHERE i.code=$1 AND i.type='master'",[details.masterCode]);
      if(!instrument||!master||master.asset_id===(target||root))throw coded(422,'CAL_MASTER_INVALID');
      await structure.rootForAsset(client,context.user,master.asset_id);
      const {rows:[reference]}=await client.query(`SELECT r.id,r.recorded_at::text,r.details,d.id AS certificate_id,d.validity
        FROM dossier_records r LEFT JOIN dossier_documents d ON d.id=r.evidence_id AND d.category='certificate' AND COALESCE(d.target_id,d.equipment_id)=$1 AND d.equipment_id=r.equipment_id
        AND NOT EXISTS(SELECT 1 FROM dossier_documents newer WHERE newer.equipment_id=d.equipment_id AND newer.code=d.code AND newer.version>d.version)
        WHERE COALESCE(r.target_id,r.equipment_id)=$1 AND r.kind='calibration' AND r.details->>'code'=$2 AND r.details->>'checkType'='calibration' AND r.recorded_at < ($3::date + interval '1 day')
        ORDER BY r.recorded_at DESC,r.created_at DESC LIMIT 1`,[master.asset_id,master.code,recorded]);
      if(!reference||reference.details.result!=='passed'||reference.validity!=='valid'||!reference.details.validUntil||reference.details.validUntil<recorded||!reference.details.certificateNo||reference.details.method!=='external')throw coded(422,'CAL_MASTER_INVALID');
      details.masterRecordId=reference.id;details.masterCertificateId=reference.certificate_id;
    }
    if(kind==='calibration'&&details.method!=='internal'&&details.masterCode)throw coded(422,'CAL_MASTER_INVALID');
    if(kind==='calibration'&&details.method){const {rows:[registered]}=await client.query('SELECT id FROM instruments WHERE code=$1 AND asset_id=$2',[details.code,target||root]);if(!registered)throw coded(422,'CAL_TARGET_INVALID');}
    if(kind==='calibration'&&details.method&&details.result==='passed'&&(!evidence||!details.certificateNo||!details.validUntil))throw coded(422,'CAL_CERT_REQUIRED');
    if(kind==='calibration'&&details.method&&evidence){const {rows:[doc]}=await client.query("SELECT d.target_id,d.validity FROM dossier_documents d WHERE d.id=$1 AND d.equipment_id=$2 AND d.category='certificate' AND NOT EXISTS(SELECT 1 FROM dossier_documents newer WHERE newer.equipment_id=d.equipment_id AND newer.code=d.code AND newer.version>d.version)",[evidence,root]);if(!doc||doc.target_id!==target||(details.result==='passed'&&doc.validity!=='valid'))throw coded(422,'CAL_CERT_REQUIRED');}
    if(details.ownerId){
      const {rows}=await client.query('SELECT id FROM users WHERE id=$1 AND active=true',[details.ownerId]);
      if(!rows.length)throw coded(422,'DOSSIER_FIELDS_INVALID');
    }
    let previous=null,saved;
    if(id){
      const {rows}=await client.query('SELECT * FROM dossier_records WHERE equipment_id=$1 AND kind=$2 AND id=$3 FOR UPDATE',[root,kind,id]);
      previous=rows[0];
      if(!previous)throw coded(404,'DOSSIER_RECORD_NOT_FOUND');
      if(previous.row_version!==Number(input.rowVersion))throw coded(409,'DOSSIER_RECORD_VERSION_CONFLICT');
      ({rows:[saved]}=await client.query(`UPDATE dossier_records SET target_id=$2,recorded_at=$3,evidence_id=$4,
        details=$5,row_version=row_version+1,updated_at=now(),updated_by=$6 WHERE id=$1 RETURNING *`,
        [id,target,recorded,evidence,JSON.stringify(details),context.user.id]));
    }else{
      ({rows:[saved]}=await client.query(`INSERT INTO dossier_records(id,equipment_id,target_id,kind,recorded_at,evidence_id,details,created_by,updated_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING *`,[randomUUID(),root,target,kind,recorded,evidence,JSON.stringify(details),context.user.id]));
    }
    if(kind==='calibration'&&details.method&&details.result==='passed'){await client.query('UPDATE instruments SET last_cal=$1 WHERE asset_id=$2 AND code=$3 AND (last_cal IS NULL OR last_cal<$1)',[recorded,target||root,details.code]);}
    await log(client,context,id?'update-record':'create-record',saved.id,previous,saved);
    return saved;
  });
}

async function requestFromMeasurement(context,id){
  if(!UUID.test(id))throw coded(404,'DOSSIER_RECORD_NOT_FOUND');
  await structure.assertPermission(context,'request.create');
  return transaction(context.pool,async client=>{
    const root=await rootScope(client,context);
    const {rows:[record]}=await client.query(
      "SELECT * FROM dossier_records WHERE equipment_id=$1 AND kind='measurement' AND id=$2 FOR UPDATE",[root,id]);
    if(!record)throw coded(404,'DOSSIER_RECORD_NOT_FOUND');
    const d=record.details;
    if(d.requestId)return {id:d.requestId,no:d.requestNo};
    if(d.status!=='outside_limits')throw coded(422,'DOSSIER_MEASUREMENT_IN_RANGE');
    const request=await createRequestInTransaction(client,context.user,{
      assetId:root,type:'repair',
      descr:`پیگیری پایش وضعیت — ${d.metric}: ${d.value} ${d.unit}، خارج از حدود مجاز ${d.min??'—'} تا ${d.max??'—'}`,
      form:{source:'dossier_measurement',measurementId:id,targetId:record.target_id,evidenceId:record.evidence_id}
    });
    const details={...d,requestId:request.id,requestNo:request.no};
    await client.query('UPDATE dossier_records SET details=$2,row_version=row_version+1,updated_at=now(),updated_by=$3 WHERE id=$1',
      [id,JSON.stringify(details),context.user.id]);
    await log(client,context,'link-measurement-request',id,d,details);
    return {id:request.id,no:request.no};
  });
}

async function lifecycle(context,input){
  if(input)await structure.assertPermission(context,'cost.create');
  else await structure.assertPermission(context,'cost.view');
  async function read(client,root){
    const {rows:[record]}=await client.query('SELECT details,row_version FROM dossier_lifecycle WHERE equipment_id=$1',[root]);
    return {details:record?.details||{},rowVersion:record?.row_version||0};
  }
  if(!input){
    const root=await rootScope(context.pool,context);
    const current=await read(context.pool,root);
    const canEdit=canEquipment(context.user,'edit')&&await structure.hasPermission({...context,permission:'cost.create'});
    return {...current,canEdit};
  }
  const amounts=['purchasePrice','installationCost','productionLoss','calibrationCost','inspectionCost','usefulLifeYears'];
  const details=Object.fromEntries(amounts.map(key=>{
    const value=numeric(input[key]);
    if(value!=null&&(value<0||value>1e15))throw coded(422,'DOSSIER_FIELDS_INVALID');
    return [key,value];
  }));
  details.purchaseDate=input.purchaseDate?date(input.purchaseDate):null;
  details.economicStatus=text(input.economicStatus,200);
  details.decision=input.decision?choice(input.decision,['repair','rebuild','replace']):null;
  return transaction(context.pool,async client=>{
    const root=await rootScope(client,context,{write:true,lock:true});
    const current=await read(client,root);
    if(current.rowVersion!==Number(input.rowVersion))throw coded(409,'DOSSIER_RECORD_VERSION_CONFLICT');
    const {rows:[saved]}=await client.query(`INSERT INTO dossier_lifecycle(equipment_id,details) VALUES($1,$2)
      ON CONFLICT(equipment_id) DO UPDATE SET details=excluded.details,row_version=dossier_lifecycle.row_version+1,
      updated_at=now() RETURNING row_version`,[root,JSON.stringify(details)]);
    await log(client,context,'update-lifecycle',root,current.details,details);
    return {details,rowVersion:Number(saved.row_version),canEdit:true};
  });
}

module.exports={lifecycle,requestFromMeasurement,listDocuments,uploadDocument,downloadDocument,listRecords,saveRecord,normalizeRecord};
