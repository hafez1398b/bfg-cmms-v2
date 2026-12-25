'use strict';

/**
 * Read-only live audit for the foam injection machines (B1P01 / B1P02).
 *
 * This is the PowerShell-runnable replacement for eyeballing a stale seed:
 * it connects to PostgreSQL with a READ ONLY transaction and SELECTs only,
 * then prints one JSON report per equipment code covering the live root row,
 * the internal structure tree, critical-spare relations joined to real
 * warehouse items, PM plans, calibration instruments, and history counts.
 *
 * Nothing in this file writes: every statement is a SELECT / WITH, the
 * transaction is opened READ ONLY, and the summarizers are pure functions
 * (unit-tested in test/injection-live-audit.test.js).
 *
 * Usage (Preview 8082 database only — point DATABASE_URL at Preview):
 *   node scripts/audit-injection-live.js
 *   node scripts/audit-injection-live.js --codes B1P01
 *   node scripts/audit-injection-live.js --out backups/injection-audit.json
 * or via PowerShell: scripts/Audit-Injection-Preview.ps1 -ConfirmPreview
 */

const path = require('node:path');

const DEFAULT_CODES = Object.freeze(['B1P01', 'B1P02']);

const ROOT_SQL =
  `SELECT id,code,name,type,cls,status,crit,maker,model,serial,year,install,
          power,parent,category_id,row_version,deleted_at,ext,history
     FROM assets
    WHERE upper(code)=upper($1) AND type='eq' AND deleted_at IS NULL
    ORDER BY id`;

const STRUCTURE_SQL =
  `WITH RECURSIVE structure AS (
     SELECT a.id,a.parent,a.code,a.name,a.type,a.cls,a.status,a.ext,a.row_version,
            a.deleted_at,0 AS depth,ARRAY[a.id]::text[] AS path,false AS cycle
       FROM assets a WHERE a.id=$1
     UNION ALL
     SELECT child.id,child.parent,child.code,child.name,child.type,child.cls,child.status,
            child.ext,child.row_version,child.deleted_at,structure.depth+1,
            structure.path||child.id,child.id=ANY(structure.path)
       FROM assets child JOIN structure ON child.parent=structure.id
      WHERE child.type='eq' AND structure.depth<64 AND NOT structure.cycle
   )
   SELECT structure.*,parent.code AS parent_code
     FROM structure
     LEFT JOIN assets parent ON parent.id=structure.parent
    ORDER BY structure.depth,structure.code,structure.id`;

// Relation targets are dossier nodes (root at depth 0, components below).
// Stock comes from the inventory ledger balances when those tables exist;
// the caller falls back to items.stock otherwise (see collectSpares).
const SPARES_SQL_WITH_BALANCES =
  `WITH RECURSIVE dossier_nodes AS (
     SELECT a.id,a.parent,a.code,a.name,0 AS depth,ARRAY[a.id]::text[] AS path
       FROM assets a WHERE a.id=$1 AND a.deleted_at IS NULL
     UNION ALL
     SELECT child.id,child.parent,child.code,child.name,dossier_nodes.depth+1,
            dossier_nodes.path||child.id
       FROM assets child JOIN dossier_nodes ON child.parent=dossier_nodes.id
      WHERE child.type='eq' AND child.deleted_at IS NULL
        AND dossier_nodes.depth<3 AND NOT child.id=ANY(dossier_nodes.path)
   )
   SELECT rel.asset_id AS target_id,rel.item_id,rel.relation_type,
          rel.quantity_required,rel.row_version AS relation_row_version,
          rel.deleted_at AS relation_deleted_at,
          node.code AS target_code,node.name AS target_name,node.depth AS target_depth,
          i.code,i.name,i.unit,i.part_type,i.min_stock,
          i.deleted_at AS item_deleted_at,
          COALESCE(availability.on_hand,i.stock) AS stock_on_hand,
          availability.reserved AS stock_reserved,
          availability.available AS stock_available
     FROM asset_spare_parts rel
     JOIN items i ON i.id=rel.item_id
     JOIN dossier_nodes node ON node.id=rel.asset_id
     LEFT JOIN LATERAL (
       SELECT COALESCE(SUM(CASE WHEN location.id IS NOT NULL AND warehouse.id IS NOT NULL
              THEN balance.on_hand-balance.reserved ELSE 0 END),0) AS available,
              COALESCE(SUM(CASE WHEN location.id IS NOT NULL AND warehouse.id IS NOT NULL
              THEN balance.on_hand ELSE 0 END),0) AS on_hand,
              COALESCE(SUM(CASE WHEN location.id IS NOT NULL AND warehouse.id IS NOT NULL
              THEN balance.reserved ELSE 0 END),0) AS reserved
         FROM item_balances balance
         LEFT JOIN storage_locations location ON location.id=balance.location_id
              AND location.deleted_at IS NULL
         LEFT JOIN warehouses warehouse ON warehouse.id=location.warehouse_id
              AND warehouse.deleted_at IS NULL AND warehouse.active=true
        WHERE balance.item_id=i.id
     ) availability ON true
    ORDER BY node.depth,i.code,i.name`;

const SPARES_SQL_LEGACY =
  `WITH RECURSIVE dossier_nodes AS (
     SELECT a.id,a.parent,a.code,a.name,0 AS depth,ARRAY[a.id]::text[] AS path
       FROM assets a WHERE a.id=$1 AND a.deleted_at IS NULL
     UNION ALL
     SELECT child.id,child.parent,child.code,child.name,dossier_nodes.depth+1,
            dossier_nodes.path||child.id
       FROM assets child JOIN dossier_nodes ON child.parent=dossier_nodes.id
      WHERE child.type='eq' AND child.deleted_at IS NULL
        AND dossier_nodes.depth<3 AND NOT child.id=ANY(dossier_nodes.path)
   )
   SELECT rel.asset_id AS target_id,rel.item_id,rel.relation_type,
          rel.quantity_required,rel.row_version AS relation_row_version,
          rel.deleted_at AS relation_deleted_at,
          node.code AS target_code,node.name AS target_name,node.depth AS target_depth,
          i.code,i.name,i.unit,i.part_type,i.min_stock,
          i.deleted_at AS item_deleted_at,
          i.stock AS stock_on_hand,NULL::numeric AS stock_reserved,NULL::numeric AS stock_available
     FROM asset_spare_parts rel
     JOIN items i ON i.id=rel.item_id
     JOIN dossier_nodes node ON node.id=rel.asset_id
    ORDER BY node.depth,i.code,i.name`;

function coded(code, message) {
  return Object.assign(new Error(message || code), { code });
}

function toAsciiDigits(text) {
  return String(text == null ? '' : text)
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660));
}

// Warehouse codes that differ only by digit script (۵۴۵۵۵۰ vs 545550) are
// the same identity for audit purposes; group by the digit-only form.
function normalizedItemCode(code) {
  const digits = toAsciiDigits(code).replace(/[^0-9]/g, '');
  return digits || toAsciiDigits(code).trim().toUpperCase();
}

function numberOrNull(value) {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function extOf(row) {
  if (row && row.ext && typeof row.ext === 'object' && !Array.isArray(row.ext)) return row.ext;
  if (row && typeof row.ext === 'string') {
    try {
      const parsed = JSON.parse(row.ext);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_) { return {}; }
  }
  return {};
}

function summarizeRoot(row) {
  const ext = extOf(row);
  const history = Array.isArray(row.history) ? row.history
    : (typeof row.history === 'string' ? safeJsonArray(row.history) : []);
  return {
    id: String(row.id), code: row.code || null, name: row.name || null,
    type: row.type || null, status: row.status || null, crit: row.crit || null,
    maker: row.maker || null, model: row.model || null, serial: row.serial || null,
    parent: row.parent || null, categoryId: row.category_id || null,
    rowVersion: numberOrNull(row.row_version),
    nodeKind: ext.nodeKind || null, structureKind: ext.structureKind || null,
    panelCode: ext.panelCode || null,
    keyPartsCount: Array.isArray(ext.keyParts) ? ext.keyParts.length : 0,
    dailyInspectionCount: Array.isArray(ext.dailyInspection) ? ext.dailyInspection.length : 0,
    historyCount: history.length
  };
}

function safeJsonArray(text) {
  try { const parsed = JSON.parse(text); return Array.isArray(parsed) ? parsed : []; }
  catch (_) { return []; }
}

function summarizeStructure(rows) {
  const list = rows || [];
  const byDepth = {};
  const subsystems = [];
  let active = 0;
  let archived = 0;
  for (const row of list) {
    const depth = Number(row.depth);
    const isArchived = !!row.deleted_at;
    if (isArchived) archived += 1; else active += 1;
    const key = `${depth}:${row.type || '?'}`;
    byDepth[key] = (byDepth[key] || 0) + 1;
    if (depth === 1) {
      subsystems.push({
        id: String(row.id), code: row.code || null, name: row.name || null,
        archived: isArchived, deleteReason: row.delete_reason || null
      });
    }
  }
  return { total: list.length, active, archived, byDepth, subsystems };
}

function summarizeSpares(rows) {
  const list = (rows || []).filter(row => !row.relation_deleted_at);
  const belowMinimum = [];
  const byNormalizedCode = new Map();
  const byTargetDepth = {};
  for (const row of list) {
    const depth = Number(row.target_depth);
    byTargetDepth[depth] = (byTargetDepth[depth] || 0) + 1;
    const normalized = normalizedItemCode(row.code);
    if (!byNormalizedCode.has(normalized)) byNormalizedCode.set(normalized, new Map());
    byNormalizedCode.get(normalized).set(String(row.item_id), {
      itemId: String(row.item_id), code: row.code || null, name: row.name || null
    });
    const stock = numberOrNull(row.stock_on_hand);
    const minimum = numberOrNull(row.min_stock);
    if (stock != null && minimum != null && stock < minimum) {
      belowMinimum.push({
        itemId: String(row.item_id), code: row.code || null, name: row.name || null,
        unit: row.unit || null, stockOnHand: stock, minStock: minimum,
        targetCode: row.target_code || null
      });
    }
  }
  const duplicateItemIdentities = [...byNormalizedCode.entries()]
    .filter(([, items]) => items.size > 1)
    .map(([normalizedCode, items]) => ({ normalizedCode, items: [...items.values()] }))
    .sort((a, b) => a.normalizedCode.localeCompare(b.normalizedCode));
  return {
    relations: list.length,
    byTargetDepth,
    distinctItems: new Set(list.map(row => String(row.item_id))).size,
    belowMinimum,
    duplicateItemIdentities,
    relationsDetail: list.map(row => ({
      itemId: String(row.item_id), code: row.code || null, name: row.name || null,
      unit: row.unit || null, relationType: row.relation_type || null,
      targetId: String(row.target_id), targetCode: row.target_code || null,
      targetDepth: numberOrNull(row.target_depth),
      stockOnHand: numberOrNull(row.stock_on_hand), minStock: numberOrNull(row.min_stock),
      itemArchived: !!row.item_deleted_at
    }))
  };
}

function summarizePmPlans(rows) {
  const list = rows || [];
  const byStatus = {};
  let withNextDue = 0;
  for (const plan of list) {
    const status = plan.status || '(none)';
    byStatus[status] = (byStatus[status] || 0) + 1;
    if (plan.next_due_at) withNextDue += 1;
  }
  return {
    total: list.length,
    byStatus,
    active: list.filter(plan => plan.status === 'active').length,
    withNextDue,
    plans: list.map(plan => ({
      id: String(plan.id), code: plan.code || null, title: plan.title || null,
      status: plan.status || null, intervalDays: numberOrNull(plan.interval_days),
      lastRun: plan.last_run || null, nextDueAt: plan.next_due_at || null,
      checklistCount: Array.isArray(plan.checklist) ? plan.checklist.length
        : (typeof plan.checklist === 'string' ? safeJsonArray(plan.checklist).length : 0),
      rowVersion: numberOrNull(plan.row_version)
    }))
  };
}

function summarizeInstruments(rows) {
  const list = rows || [];
  return {
    total: list.length,
    withoutCalibrationDate: list.filter(row => !row.last_cal).length,
    withoutPeriod: list.filter(row => row.period_days == null).length,
    instruments: list.map(row => ({
      id: String(row.id), code: row.code || null, name: row.name || null,
      type: row.type || null, lastCal: row.last_cal || null,
      periodDays: numberOrNull(row.period_days), assetId: row.asset_id || null
    }))
  };
}

async function collectSpares(client, rootId) {
  try {
    const { rows } = await client.query(SPARES_SQL_WITH_BALANCES, [rootId]);
    return { rows, stockSource: 'item_balances' };
  } catch (error) {
    if (!/item_balances|warehouses|storage_locations/i.test(String(error.message || error.code || ''))) throw error;
    const { rows } = await client.query(SPARES_SQL_LEGACY, [rootId]);
    return { rows, stockSource: 'items.stock (ledger tables unavailable)' };
  }
}

async function collectAudit(client, codes) {
  const report = { generatedAt: new Date().toISOString(), mode: 'READ_ONLY', targets: {} };
  for (const code of codes) {
    const rootResult = await client.query(ROOT_SQL, [code]);
    if (rootResult.rows.length !== 1) {
      report.targets[code] = {
        error: 'ROOT_EQUIPMENT_NOT_FOUND_OR_AMBIGUOUS', matches: rootResult.rows.length
      };
      continue;
    }
    const root = rootResult.rows[0];
    const [structureResult, spares, pmResult, instrumentsResult, countsResult] = await Promise.all([
      client.query(STRUCTURE_SQL, [root.id]),
      collectSpares(client, root.id),
      client.query('SELECT * FROM pm_plans WHERE asset_id=$1 ORDER BY interval_days NULLS LAST,title', [root.id]),
      client.query('SELECT * FROM instruments WHERE asset_id=$1 ORDER BY code', [root.id]),
      client.query(
        `SELECT (SELECT count(*)::int FROM work_orders WHERE asset_id=$1) AS work_orders,
                (SELECT count(*)::int FROM requests WHERE asset_id=$1) AS requests`,
        [root.id])
    ]);
    report.targets[code] = {
      root: summarizeRoot(root),
      structure: summarizeStructure(structureResult.rows),
      spares: { stockSource: spares.stockSource, ...summarizeSpares(spares.rows) },
      pmPlans: summarizePmPlans(pmResult.rows),
      instruments: summarizeInstruments(instrumentsResult.rows),
      counts: countsResult.rows[0] || {}
    };
  }
  return report;
}

function parseArgs(argv) {
  const args = { codes: [...DEFAULT_CODES], out: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--codes') {
      const value = argv[++i];
      if (!value) throw coded('CODES_REQUIRED', '--codes needs a comma-separated value');
      args.codes = value.split(',').map(item => item.trim().toUpperCase()).filter(Boolean);
    } else if (arg === '--out') {
      args.out = argv[++i] || null;
      if (!args.out) throw coded('OUT_REQUIRED', '--out needs a file path');
    } else if (arg === '--help' || arg === '-h') args.help = true;
    else throw coded('UNKNOWN_ARGUMENT', `unknown argument: ${arg}`);
  }
  if (!args.codes.length) throw coded('CODES_REQUIRED', 'at least one equipment code is required');
  return args;
}

async function main() {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (error) {
    console.error(error.message);
    console.error('Usage: node scripts/audit-injection-live.js [--codes B1P01,B1P02] [--out <file>]');
    process.exitCode = 1;
    return;
  }
  if (args.help) {
    console.log('Read-only live audit for B1P01/B1P02 (SELECT only, READ ONLY transaction).');
    return;
  }
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not configured. Point it at the Preview database (.env) and re-run.');
    process.exitCode = 1;
    return;
  }
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    await client.query('BEGIN TRANSACTION READ ONLY');
    try {
      const report = await collectAudit(client, args.codes);
      await client.query('COMMIT');
      const json = `${JSON.stringify(report, null, 2)}\n`;
      if (args.out) {
        const fs = require('node:fs');
        const resolved = path.resolve(args.out);
        fs.mkdirSync(path.dirname(resolved), { recursive: true });
        fs.writeFileSync(resolved, json, { mode: 0o600 });
        console.error(`Audit report written: ${resolved}`);
      }
      process.stdout.write(json);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    }
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error('Injection live audit failed:', error.code || error.message || String(error));
    process.exitCode = 1;
  });
}

module.exports = {
  DEFAULT_CODES, ROOT_SQL, STRUCTURE_SQL,
  normalizedItemCode, summarizeRoot, summarizeStructure, summarizeSpares,
  summarizePmPlans, summarizeInstruments, collectAudit, parseArgs
};
