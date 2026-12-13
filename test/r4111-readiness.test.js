'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('../scripts/check-r4111-readiness');
const base=Object.entries(S.required).flatMap(([table_name,cols])=>cols.map(column_name=>({table_name,column_name})));
const coverage=S.coverageColumns.map(column_name=>({table_name:'bfg_r4111_reliability_periods',column_name}));
const files=[{version:'025',filename:'025_r4111_reliability_coverage.sql',checksum:'expected'}];
test('readiness never authorizes full migration and detects missing or untracked structure',()=>{
 let r=S.assess(base,files,[]);assert.equal(r.prerequisitesReady,true);assert.equal(r.migrationState,'PENDING');assert.equal(r.fullMigrationApproval,false);assert.equal(r.supplierMigration,false);
 r=S.assess([...base,...coverage],files,[]);assert.equal(r.migrationState,'EXISTING_UNTRACKED');
 r=S.assess(base,files,[{version:'025',checksum:'expected'}]);assert.equal(r.migrationState,'LEDGER_WITHOUT_TABLE');
 r=S.assess([...base,...coverage],files,[{version:'025',checksum:'bad'}]);assert.equal(r.migrationState,'CHECKSUM_MISMATCH');
 r=S.assess(base.filter(x=>x.table_name!=='bfg_r4107_failure_reviews'),files,[]);assert.equal(r.prerequisitesReady,false);
});
test('readiness only issues read-only transaction and SELECTs',async()=>{
 const sql=[];const pool={connect:async()=>({query:async q=>{sql.push(q);return {rows:q.startsWith('SELECT')?base:[]};},release(){}})};
 const r=await S.inspect(pool,files);assert.equal(r.readOnly,true);assert.equal(r.ledgerAvailable,false);assert.equal(sql[0],'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');assert.equal(sql.at(-1),'ROLLBACK');assert.equal(sql.some(q=>/^(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|COMMIT)/i.test(q)),false);
});
