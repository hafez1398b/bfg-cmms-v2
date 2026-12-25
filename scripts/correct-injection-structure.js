'use strict';

/**
 * Complete the internal structure of the two foam injection machines
 * (B1P01 = دستگاه تزریق ۱, B1P02 = دستگاه تزریق ۲) from the key parts that
 * already exist on each equipment row (ext.keyParts).
 *
 * Why this exists: the seed/import stores the machines' key parts only as
 * the ext.keyParts text list, so GET /api/equipment/:id/structure truthfully
 * answers nodes: [] and the dossier "ساختار" tab stays empty. This script is
 * the reviewed correction that turns that existing, real data into canonical
 * structure rows, without inventing any part that is not already recorded:
 *
 *   depth 0  equipment        (existing B1P01 / B1P02 row, untouched)
 *   depth 1  subsystem        (هیدرولیک / دوزینگ و تزریق / پنوماتیک / برق و کنترل)
 *   depth 2  main-component   (one row per recorded key part)
 *
 * Safety contract:
 * - AUDIT FIRST: run scripts/audit-injection-live.js (or the PowerShell
 *   wrapper) against the live Preview database before any --apply. The
 *   B1P01 live tree already exists in the real database (159 nodes), so
 *   this script refuses to build a parallel tree over any root that
 *   already has structure children outside this plan.
 * - Dry-run by default. Writes happen only with --apply plus a verified,
 *   fresh, local backup file (--backup <path>, same rules as update:apply).
 * - Idempotent: structure codes are deterministic (B1P01-HYD, B1P01-HYD-01…).
 *   A second run reuses the existing rows and creates nothing. A code that
 *   already exists under a different parent fails closed — nothing is moved.
 * - Scope is exactly the requested equipment codes (default B1P01,B1P02).
 *   Missing, deleted, ambiguous or keyParts-less equipment aborts the run.
 * - ext.keyParts on the root is preserved verbatim; nothing is deleted and
 *   no other equipment is touched. One transaction + one audit_x row.
 *
 * Usage (from PowerShell on the Windows staging/production host, see
 * scripts/Correct-Injection-Structure.ps1):
 *   node scripts/correct-injection-structure.js                 # dry-run
 *   node scripts/correct-injection-structure.js --codes B1P01   # dry-run, one machine
 *   node scripts/correct-injection-structure.js --apply --backup <local-backup-path>
 */

const { Pool } = require('pg');
const { v4: uuid } = require('uuid');
const path = require('node:path');

const DEFAULT_CODES = Object.freeze(['B1P01', 'B1P02']);
const SOURCE = 'injection-structure-correction';

// Ordered keyword rules. The first subsystem whose keyword appears in the
// key-part text wins, so keep specific rules ahead of generic ones.
const SUBSYSTEMS = Object.freeze([
  Object.freeze({
    key: 'HYD', name: 'سیستم هیدرولیک', kind: 'subsystem',
    keywords: Object.freeze(['هیدرولیک', 'آکومولاتور', 'الکتروموتور'])
  }),
  Object.freeze({
    key: 'INJ', name: 'سیستم دوزینگ و تزریق', kind: 'subsystem',
    keywords: Object.freeze(['DMP', 'هد تزریق', 'کلگی', 'اکچویتور', 'تزریق'])
  }),
  Object.freeze({
    key: 'PNE', name: 'سیستم پنوماتیک', kind: 'subsystem',
    keywords: Object.freeze(['پنوماتیک', 'رگولاتور باد'])
  }),
  Object.freeze({
    key: 'ELT', name: 'سیستم برق و کنترل', kind: 'subsystem',
    keywords: Object.freeze(['تابلو برق', 'اینورتر', 'کنتاکتور', 'کلید حرارتی', 'رله', 'سنسور'])
  }),
  Object.freeze({
    key: 'GEN', name: 'متفرقه', kind: 'subsystem',
    keywords: Object.freeze([])
  })
]);
const FALLBACK_SUBSYSTEM = SUBSYSTEMS[SUBSYSTEMS.length - 1];

function coded(code, message) {
  return Object.assign(new Error(message || code), { code });
}

// Persian/Arabic digit shapes used by the imported seed data -> ASCII, so
// part numbers stay searchable against the inventory tables.
function toAsciiDigits(text) {
  return String(text).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660));
}

function classifyKeyPart(keyPartText) {
  const text = String(keyPartText || '');
  for (const subsystem of SUBSYSTEMS) {
    if (subsystem === FALLBACK_SUBSYSTEM) continue;
    if (subsystem.keywords.some(keyword => text.includes(keyword))) return subsystem;
  }
  return FALLBACK_SUBSYSTEM;
}

// "پمپ هیدرولیک ۲۷L/min (۵۰۱۳۵۰)" -> name "پمپ هیدرولیک ۲۷L/min", partNumber "501350"
// "اکچویتور ۵۴۲۵۰۸"                -> name "اکچویتور",                partNumber "542508"
// The original text is always preserved separately as keyPartText.
function parseKeyPart(keyPartText) {
  const original = String(keyPartText || '').trim();
  let name = original;
  let partNumber = null;
  const parenthesised = original.match(/\(([^()]*)\)\s*$/);
  if (parenthesised) {
    const digits = toAsciiDigits(parenthesised[1]).replace(/[^0-9]/g, '');
    if (digits) partNumber = digits;
    name = original.slice(0, parenthesised.index).trim();
  } else {
    const bare = original.match(/\s([0-9۰-۹٠-٩]{5,})\s*$/);
    if (bare) {
      partNumber = toAsciiDigits(bare[1]);
      name = original.slice(0, bare.index).trim();
    }
  }
  return { keyPartText: original, name: name || original, partNumber };
}

function keyPartsOf(row) {
  const ext = row && row.ext && typeof row.ext === 'object' && !Array.isArray(row.ext) ? row.ext : {};
  return Array.isArray(ext.keyParts) ? ext.keyParts.map(item => String(item)) : [];
}

// Pure plan builder: equipment row -> canonical structure to create/reuse.
function buildPlan(row) {
  const rootCode = String((row && row.code) || '').trim().toUpperCase();
  if (!rootCode) throw coded('ROOT_CODE_REQUIRED', 'equipment row has no code');
  const keyParts = keyPartsOf(row);
  if (!keyParts.length) {
    throw coded('KEYPARTS_EMPTY', `${rootCode} has no ext.keyParts to build a structure from; refusing to invent parts`);
  }
  const byKey = new Map();
  for (const text of keyParts) {
    const subsystem = classifyKeyPart(text);
    if (!byKey.has(subsystem.key)) {
      byKey.set(subsystem.key, {
        key: subsystem.key, code: `${rootCode}-${subsystem.key}`, name: subsystem.name,
        kind: 'subsystem', parentCode: rootCode, sortOrder: byKey.size + 1, components: []
      });
    }
    byKey.get(subsystem.key).components.push(parseKeyPart(text));
  }
  // Deterministic codes: subsystems in definition order as encountered in
  // canonical SUBSYSTEMS order, components sequential within their subsystem.
  const subsystems = SUBSYSTEMS.filter(item => byKey.has(item.key)).map(item => byKey.get(item.key));
  for (const subsystem of subsystems) {
    subsystem.sortOrder = subsystems.indexOf(subsystem) + 1;
    subsystem.components = subsystem.components.map((component, index) => ({
      ...component,
      code: `${subsystem.code}-${String(index + 1).padStart(2, '0')}`,
      kind: 'main-component',
      parentCode: subsystem.code,
      sortOrder: index + 1
    }));
  }
  return { rootId: String(row.id), rootCode, rootName: row.name || null, subsystems };
}

function planTotals(plan) {
  return plan.subsystems.reduce((sum, sub) => ({
    subsystems: sum.subsystems + 1, components: sum.components + sub.components.length
  }), { subsystems: 0, components: 0 });
}

// Mirror of server/equipment-structure.js createStructureNode INSERT columns.
// Param order: id,parent,code,name,type,cls,status,crit,maker,model,serial,ext,category_id,sort_order,is_active,record_status,updated_by
const INSERT_NODE_SQL =
  `INSERT INTO assets(id,parent,code,name,type,cls,status,crit,maker,model,serial,ext,category_id,sort_order,
     is_active,record_status,updated_by,updated_at)
   VALUES($1,$2,$3,$4,'eq',$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,true,'complete',$14,now()) RETURNING id,code,parent,row_version`;
const FIND_BY_CODE_SQL = 'SELECT id,code,parent,ext,row_version,deleted_at FROM assets WHERE code=$1';
const BUMP_VERSION_SQL = 'UPDATE assets SET row_version=COALESCE(row_version,1)+1 WHERE id=$1';

async function findByCode(client, code) {
  const { rows } = await client.query(FIND_BY_CODE_SQL, [code]);
  return rows[0] || null;
}

function assertUsableExisting(existing, expectedParentId, expectedKind, code) {
  if (existing.deleted_at) throw coded('STRUCTURE_CODE_CONFLICT', `${code} already exists but is deleted; refusing to reuse it`);
  if (String(existing.parent || '') !== String(expectedParentId)) {
    throw coded('STRUCTURE_CODE_CONFLICT', `${code} already exists under a different parent; refusing to move it`);
  }
  const ext = existing.ext && typeof existing.ext === 'object' ? existing.ext : {};
  const storedKind = ext.structureKind || ext.nodeKind || '';
  if (storedKind && storedKind !== expectedKind) {
    throw coded('STRUCTURE_CODE_CONFLICT', `${code} already exists with kind ${storedKind}, expected ${expectedKind}`);
  }
}

async function createNode(client, { parentId, code, name, kind, cls, categoryId, sortOrder, ext, actorId }) {
  const { rows } = await client.query(INSERT_NODE_SQL, [
    uuid(), parentId, code, name, cls || null, 'active', null, null, null, null,
    JSON.stringify(ext), categoryId || null, sortOrder || 0, actorId
  ]);
  return rows[0];
}

// Applies every plan in one transaction. `roots` = [{ row, plan }].
// Returns per-root { created, reused } counters. Idempotent by code.
async function applyCorrection(client, roots, { actorId = 'system', actorName = 'system' } = {}) {
  const results = [];
  await client.query('BEGIN');
  try {
    const readiness = await client.query("SELECT to_regclass('public.audit_x') AS audit_x");
    if (!readiness.rows[0] || !readiness.rows[0].audit_x) throw coded('AUDIT_UNAVAILABLE', 'audit_x table is missing');
    for (const { row, plan } of roots) {
      const result = {
        rootCode: plan.rootCode, rootId: plan.rootId,
        subsystemsCreated: 0, subsystemsReused: 0, componentsCreated: 0, componentsReused: 0,
        parentsBumped: new Set()
      };
      // Existing-tree guard: a live dossier tree built by hand or by an
      // earlier reviewed session (e.g. B1P01.01, B1P01.02, ...) must never
      // gain a second, parallel tree from this seed-based plan. Only the
      // exact subsystem codes of this plan may already hang under the root.
      const { rows: existingChildren } = await client.query(
        "SELECT code FROM assets WHERE parent=$1 AND type='eq' AND deleted_at IS NULL",
        [plan.rootId]
      );
      const plannedSubsystemCodes = new Set(plan.subsystems.map(item => item.code.toUpperCase()));
      const foreignChildren = existingChildren
        .map(row => row.code).filter(Boolean)
        .filter(code => !plannedSubsystemCodes.has(String(code).toUpperCase()));
      if (foreignChildren.length) {
        throw coded('STRUCTURE_CONFLICT_EXISTING_TREE',
          `${plan.rootCode} already has structure children (${foreignChildren.slice(0, 5).join(', ')}) outside this plan; refusing to build a parallel tree — reconcile against the live tree instead`);
      }
      for (const subsystem of plan.subsystems) {
        let subsystemId;
        const existingSub = await findByCode(client, subsystem.code);
        if (existingSub) {
          assertUsableExisting(existingSub, plan.rootId, 'subsystem', subsystem.code);
          subsystemId = existingSub.id;
          result.subsystemsReused += 1;
        } else {
          const created = await createNode(client, {
            parentId: plan.rootId, code: subsystem.code,
            name: `${plan.rootCode} — ${subsystem.name}`,
            kind: 'subsystem', cls: 'زیرسیستم تجهیز', categoryId: row.category_id,
            sortOrder: subsystem.sortOrder,
            ext: {
              nodeKind: 'subsystem', structureKind: 'subsystem', source: SOURCE,
              structureNotes: `تکمیل خودکار ساختار ${plan.rootCode} از روی ext.keyParts موجود`
            },
            actorId
          });
          subsystemId = created.id;
          result.subsystemsCreated += 1;
          result.parentsBumped.add(String(plan.rootId));
        }
        let componentSequence = 0;
        for (const component of subsystem.components) {
          componentSequence += 1;
          const existingComp = await findByCode(client, component.code);
          if (existingComp) {
            assertUsableExisting(existingComp, subsystemId, 'main-component', component.code);
            const ext = existingComp.ext && typeof existingComp.ext === 'object' ? existingComp.ext : {};
            if (ext.keyPartText && ext.keyPartText !== component.keyPartText) {
              throw coded('STRUCTURE_CODE_CONFLICT',
                `${component.code} already holds a different key part ("${ext.keyPartText}"); refusing to overwrite`);
            }
            result.componentsReused += 1;
          } else {
            await createNode(client, {
              parentId: subsystemId, code: component.code, name: component.name,
              kind: 'main-component', cls: 'قطعه اصلی زیرسیستم', categoryId: row.category_id,
              sortOrder: component.sortOrder,
              ext: {
                nodeKind: 'main-component', structureKind: 'main-component', source: SOURCE,
                keyPartText: component.keyPartText,
                ...(component.partNumber ? { partNumber: component.partNumber } : {}),
                structureNotes: 'از روی ext.keyParts تجهیز ریشه ساخته شده است'
              },
              actorId
            });
            result.componentsCreated += 1;
            result.parentsBumped.add(String(subsystemId));
          }
        }
      }
      // Mirror the API, which bumps the parent row_version on every create.
      for (const parentId of result.parentsBumped) await client.query(BUMP_VERSION_SQL, [parentId]);
      await client.query(
        `INSERT INTO audit_x(id,t,u,uid,role,action,mod,entity,note,before,after)
         VALUES($1,now(),$2,$3,'system','structure-correction','assets',$4,$5,$6::jsonb,$7::jsonb)`,
        [
          `injection-structure-correction-${Date.now()}-${plan.rootCode}`, actorName, actorId, plan.rootCode,
          'تکمیل ساختار دستگاه تزریق از روی keyParts موجود (ایدمپوتنت؛ بدون حذف یا جابه‌جایی)',
          JSON.stringify({ rootId: plan.rootId, totals: planTotals(plan) }),
          JSON.stringify({
            subsystemsCreated: result.subsystemsCreated, subsystemsReused: result.subsystemsReused,
            componentsCreated: result.componentsCreated, componentsReused: result.componentsReused
          })
        ]
      );
      results.push({ ...result, parentsBumped: undefined });
    }
    await client.query('COMMIT');
    return results;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

function parseArgs(argv) {
  const args = { codes: [...DEFAULT_CODES], apply: false, backup: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') args.apply = true;
    else if (arg === '--codes') {
      const value = argv[++i];
      if (!value) throw coded('CODES_REQUIRED', '--codes needs a comma-separated value');
      args.codes = value.split(',').map(item => item.trim().toUpperCase()).filter(Boolean);
    } else if (arg === '--backup') {
      args.backup = argv[++i] || null;
      if (!args.backup) throw coded('BACKUP_REQUIRED', '--backup needs a local backup file path');
    } else if (arg === '--help' || arg === '-h') args.help = true;
    else throw coded('UNKNOWN_ARGUMENT', `unknown argument: ${arg}`);
  }
  if (!args.codes.length) throw coded('CODES_REQUIRED', 'at least one equipment code is required');
  return args;
}

function printPlan(plan, { dryRun }) {
  const totals = planTotals(plan);
  console.log(`\n== ${plan.rootCode} — ${plan.rootName || ''} (id=${plan.rootId}) ==`);
  console.log(`  subsystems=${totals.subsystems} key-parts(main-components)=${totals.components}${dryRun ? ' [DRY-RUN — nothing will be written]' : ''}`);
  for (const subsystem of plan.subsystems) {
    console.log(`  [${subsystem.code}] ${subsystem.name} (${subsystem.components.length})`);
    for (const component of subsystem.components) {
      console.log(`      ${component.code}  ${component.name}${component.partNumber ? `  #${component.partNumber}` : ''}`);
    }
  }
}

async function fetchRoots(pool, codes) {
  const roots = [];
  for (const code of codes) {
    const { rows } = await pool.query(
      `SELECT id,code,name,parent,ext,category_id,row_version FROM assets
        WHERE upper(code)=upper($1) AND type='eq' AND deleted_at IS NULL ORDER BY id`,
      [code]
    );
    if (rows.length !== 1) {
      throw coded('ROOT_EQUIPMENT_NOT_FOUND_OR_AMBIGUOUS',
        `${code}: expected exactly 1 active equipment row, found ${rows.length}; aborting`);
    }
    roots.push({ row: rows[0], plan: buildPlan(rows[0]) });
  }
  return roots;
}

async function main() {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (error) {
    console.error(error.message);
    console.error('Usage: node scripts/correct-injection-structure.js [--codes B1P01,B1P02] [--apply --backup <local-backup-path>]');
    process.exitCode = 1;
    return;
  }
  if (args.help) {
    console.log('Completes B1P01/B1P02 structure from existing ext.keyParts. Dry-run unless --apply --backup <path> is given.');
    return;
  }
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not configured. No correction was possible.');
    process.exitCode = 1;
    return;
  }
  let backup = null;
  if (args.apply) {
    // Same fresh-local-backup gate as npm run update:apply.
    const { assertBackup } = require('../server/update-service');
    backup = assertBackup(args.backup);
    console.log(`Backup verified: ${backup.storagePath} (${backup.bytes} bytes, sha256 ${backup.checksum.slice(0, 12)}…)`);
  }
  const { Pool: PgPool } = require('pg');
  const pool = new PgPool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    const roots = await fetchRoots(client, args.codes);
    for (const { plan } of roots) printPlan(plan, { dryRun: !args.apply });
    if (!args.apply) {
      console.log('\nDRY-RUN complete: no rows were written. Re-run with --apply --backup <path> (PowerShell wrapper does this) to apply.');
      return;
    }
    const results = await applyCorrection(client, roots);
    for (const result of results) {
      console.log(`APPLIED ${result.rootCode}: subsystems +${result.subsystemsCreated} (reused ${result.subsystemsReused}), components +${result.componentsCreated} (reused ${result.componentsReused})`);
    }
    // Post-check: every recorded key part now exists as exactly one main-component.
    for (const { row, plan } of roots) {
      const totals = planTotals(plan);
      const { rows } = await client.query(
        `WITH RECURSIVE sub AS (
           SELECT id FROM assets WHERE parent=$1 AND type='eq' AND deleted_at IS NULL
           UNION ALL SELECT a.id FROM assets a JOIN sub ON a.parent=sub.id
             WHERE a.type='eq' AND a.deleted_at IS NULL)
         SELECT count(*)::int total FROM sub`,
        [row.id]
      );
      console.log(`VERIFY ${plan.rootCode}: structure rows under root = ${rows[0].total} (expected ${totals.subsystems + totals.components})`);
      if (rows[0].total < totals.subsystems + totals.components) {
        throw coded('VERIFY_FAILED', `${plan.rootCode} structure is still incomplete after apply`);
      }
    }
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error('Injection structure correction failed:', error.code || error.message || String(error));
    process.exitCode = 1;
  });
}

module.exports = {
  DEFAULT_CODES, SUBSYSTEMS, FALLBACK_SUBSYSTEM, SOURCE,
  toAsciiDigits, classifyKeyPart, parseKeyPart, keyPartsOf,
  buildPlan, planTotals, applyCorrection, parseArgs
};
