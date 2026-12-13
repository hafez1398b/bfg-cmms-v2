'use strict';
const path=require('node:path');
const required={
  "assets": [
    "id",
    "parent",
    "type",
    "ext",
    "deleted_at",
    "code",
    "name"
  ],
  "failures": [
    "id",
    "equipment_id",
    "occurred_at",
    "status",
    "provenance_status",
    "row_version",
    "deleted_at",
    "downtime_minutes"
  ],
  "work_orders": [
    "id",
    "asset_id",
    "type",
    "status",
    "confirmation_status",
    "provenance_status",
    "row_version",
    "times",
    "deleted_at",
    "source_metadata"
  ],
  "bfg_r4107_failure_reviews": [
    "order_id",
    "version",
    "decision",
    "failure_id",
    "repair_minutes",
    "source_snapshot",
    "evidence",
    "actor",
    "created_at"
  ],
  "bfg_usage_evidence": [
    "source_key",
    "asset_id",
    "period_year",
    "period_label",
    "kind",
    "metric",
    "value",
    "unit",
    "quality",
    "source_ref",
    "notes",
    "group_key"
  ],
  "access_history_kpi_review": [
    "source_id",
    "factory_code",
    "event_date_jalali",
    "event_month_jalali",
    "review_state",
    "source_status",
    "kpi_eligible"
  ],
  "bfg_r4104_history": [
    "id",
    "source",
    "mapping"
  ],
  "bfg_r4104_history_revisions": [
    "id",
    "history_id",
    "version",
    "effective"
  ],
  "bfg_supplier_registry": [
    "code",
    "name"
  ],
  "bfg_supplier_links": [
    "id",
    "supplier_code"
  ],
  "bfg_supplier_source_rows": [
    "source_table",
    "source_key"
  ],
  "audit_x": [
    "id",
    "t",
    "u",
    "uid",
    "role",
    "action",
    "mod",
    "entity",
    "note",
    "before",
    "after"
  ],
  "pm_occurrences": [
    "id",
    "equipment_id",
    "due_at",
    "completed_at",
    "status",
    "provenance_status"
  ],
  "pm_plans": [
    "id",
    "asset_id",
    "owner",
    "status",
    "archived_at",
    "deleted_at"
  ]
};
const coverageColumns=["id","asset_id","period_start","period_end","runtime_hours","failure_count","event_snapshot","source_ref","actor","created_at","voided_at","voided_by","void_reason"];
function assess(columns,files,ledger){
 const found=new Map();for(const x of columns){const a=found.get(x.table_name)||new Set();a.add(x.column_name);found.set(x.table_name,a);}
 const missing=[];for(const [table,cols] of Object.entries(required)){if(!found.has(table)){missing.push(table);continue;}for(const c of cols)if(!found.get(table).has(c))missing.push(table+'.'+c);}
 const p=found.get('bfg_r4111_reliability_periods'),migration=files.find(f=>f.version==='025'),applied=ledger?.find(f=>f.version==='025');
 const coverageMissing=p?coverageColumns.filter(c=>!p.has(c)):[];
 const migrationState=!migration?'FILE_MISSING':applied&&applied.checksum!==migration.checksum?'CHECKSUM_MISMATCH':applied&&!p?'LEDGER_WITHOUT_TABLE':p&&coverageMissing.length?'TABLE_INCOMPLETE':p&&!applied?'EXISTING_UNTRACKED':p?'PRESENT_COLUMNS_MATCH':'PENDING';
 const mismatched=(ledger||[]).filter(l=>files.some(f=>f.version===l.version&&f.checksum!==l.checksum)).map(x=>x.version);
 const pending=files.filter(f=>!ledger?.some(l=>l.version===f.version)).map(x=>x.version);
 const supplierMigration=files.some(f=>f.filename==='024_supplier_registry.sql');
 return {readOnly:true,missingPrerequisites:missing,coverageMissing,migrationState,supplierMigration,ledgerAvailable:ledger!==null,checksumMismatches:mismatched,pendingVersions:pending,prerequisitesReady:missing.length===0,targetedMigrationReviewReady:missing.length===0&&migrationState==='PENDING'&&ledger!==null&&mismatched.length===0,fullMigrationApproval:false};
}
async function inspect(pool,files){
 const c=await pool.connect();try{
 await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 const columns=(await c.query("SELECT table_name,column_name FROM information_schema.columns WHERE table_schema='public'")).rows;
 const ledgerColumns=new Set(columns.filter(x=>x.table_name==='schema_migrations').map(x=>x.column_name));
 const ledger=['version','checksum'].every(k=>ledgerColumns.has(k))?(await c.query('SELECT version,checksum FROM public.schema_migrations ORDER BY version')).rows:null;
 const result=assess(columns,files,ledger);
 await c.query('ROLLBACK');return result;
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
async function main(){
 if(!process.env.DATABASE_URL)throw Object.assign(Error('DATABASE_URL_REQUIRED'),{code:'DATABASE_URL_REQUIRED'});
 const {Pool}=require('pg');
 const {listMigrationFiles}=require('../server/update-service');
 const pool=new Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000,statement_timeout:10000});
 try{const r=await inspect(pool,listMigrationFiles(path.join(__dirname,'..','migrations')));console.log('R4111_READINESS='+JSON.stringify(r));if(!r.prerequisitesReady||!['PENDING','PRESENT_COLUMNS_MATCH'].includes(r.migrationState)||r.checksumMismatches.length||!r.ledgerAvailable||!r.supplierMigration)process.exitCode=2;}
 finally{await pool.end();}
}
if(require.main===module)main().catch(e=>{console.error('R4111_READINESS_ERROR='+(/^[A-Z0-9_]{1,60}$/.test(e?.code||'')?e.code:'CHECK_FAILED'));process.exitCode=1;});
module.exports={assess,inspect,required,coverageColumns};
