'use strict';

/**
 * Phase-2 step 2: split each tank agitator node into its electro-gearbox
 * components on BOTH injection machines.
 *
 * User-confirmed (2026-12-26): both material tanks (polyol + isocyanate) on
 * each machine have an electro-gearbox agitator ("روی مخازن الکترو گیربکس
 * همزن داریم"). The current taxonomy represents this with a single node
 * «همزن و محرک» per tank (B1P0x.02.01.01 polyol, B1P0x.03.01.01 isocyanate).
 * This script adds three children under each of the four agitator nodes:
 *   .01 الکتروموتور همزن مخزن …
 *   .02 گیربکس همزن مخزن …
 *   .03 شفت و پروانه همزن مخزن …
 * and appends a split-provenance note to each parent (name/spec untouched).
 *
 * Precise plate data (motor rating/speed, gear ratio, oil, shaft length,
 * impeller type) is NOT invented here: the notes state that the user
 * confirmed the agitators' existence and that exact data enters with the
 * phase-2 bulk precise-data import. For B1P01 the notes also reference the
 * legacy seed record «الکتروگیربکس 0.75KW 241دور» (archived node
 * B1P01.08.02.01-old) as an UNCONFIRMED candidate per tank.
 *
 * Safety contract (same pattern as the previous scripts):
 * - Dry-run by default: READ ONLY transaction, prints the exact plan.
 * - --apply requires --backup <fresh local dump> (assertBackup gate, 24h)
 *   and both root row versions (--root-row-version B1P01,
 *   --root2-row-version B1P02) from the dry-run.
 * - One transaction; FOR UPDATE locks + row_version guards; a partial split
 *   (some but not all children of a tank present), a child code that already
 *   exists (active with wrong parent/name, or archived), or an agitator
 *   parent whose live name is not exactly «همزن و محرک» aborts the run.
 * - Idempotent: a complete split re-plans to zero actions.
 * - Nothing is deleted, renamed or re-parented; PM plans, instruments,
 *   spare relations and history are untouched. Production never targeted.
 *
 * Usage (inside the Preview app container):
 *   node scripts/split-tank-agitators.js                         # dry-run
 *   node scripts/split-tank-agitators.js --apply --backup backups/<dump> \
 *     --root-row-version <B1P01 rv> --root2-row-version <B1P02 rv>
 */

const path = require('node:path');

const ROOTS = Object.freeze({ B1P01: 'b1-eq-p01', B1P02: 'b1-eq-p02' });
const SOURCE_TAG = 'tank-agitator-split-2026-12-26';
const PARENT_MARKER = '[تفکیک الکتروگیربکس همزن فاز ۲ 2026-12-26]';
const AGITATOR_PARENT_NAME = 'همزن و محرک';
const LEGACY_SEED_CANDIDATE_NOTE =
  'سوابق قدیمی دستگاه ۱: ردیف «الکتروگیربکس 0.75KW 241دور» (B1P01.08.02.01-old) و «روغن گیربکس» (B1P01.08.02.05-old) وجود دارد؛ انطباق آن‌ها با همزن این مخزن تأیید نشده و نیازمند برداشت پلاک است.';

const AGITATOR_PARENTS = Object.freeze([
  Object.freeze({ root: 'B1P01', tankLabel: 'پولیول', parentCode: 'B1P01.02.01.01' }),
  Object.freeze({ root: 'B1P01', tankLabel: 'ایزوسیانات', parentCode: 'B1P01.03.01.01' }),
  Object.freeze({ root: 'B1P02', tankLabel: 'پولیول', parentCode: 'B1P02.02.01.01' }),
  Object.freeze({ root: 'B1P02', tankLabel: 'ایزوسیانات', parentCode: 'B1P02.03.01.01' })
]);

const CHILD_DEFS = Object.freeze([
  Object.freeze({ suffix: '01', kind: 'motor', sortOrder: 1, componentType: 'الکتروموتور', nameTemplate: 'الکتروموتور همزن مخزن {tank}' }),
  Object.freeze({ suffix: '02', kind: 'gearbox', sortOrder: 2, componentType: 'گیربکس', nameTemplate: 'گیربکس همزن مخزن {tank}' }),
  Object.freeze({ suffix: '03', kind: 'shaft', sortOrder: 3, componentType: 'شفت و پروانه', nameTemplate: 'شفت و پروانه همزن مخزن {tank}' })
]);

const PARENT_COMPONENT_TYPE = 'مجموعه محرک همزن (الکتروگیربکس)';

// Honest technicalSpecification text: no confirmed plate data exists for the
// agitators in any source, so the field states exactly that (same pattern as
// the unconfirmed-accumulator node in the enrichment) instead of staying
// blank in the UI form.
function childSpec(kind, root, tankLabel) {
  const base = {
    motor: `الکتروموتور همزن مخزن ${tankLabel} — مشخصات پلاک (توان/دور/فریم) ثبت نشده است؛ نیازمند برداشت از پلاک. وجود الکتروگیربکس همزن روی مخازن توسط کاربر تأیید شده است (2026-12-26).`,
    gearbox: `گیربکس همزن مخزن ${tankLabel} — نسبت دور و روغن گیربکس ثبت نشده است؛ نیازمند تطبیق با پلاک/سازنده.`,
    shaft: `شفت و پروانه همزن مخزن ${tankLabel} — طول شفت، نوع پروانه و جنس قطعات در تماس با مواد ثبت نشده است؛ نیازمند اندازه‌گیری و ثبت در ورود داده فاز ۲.`
  }[kind];
  return root === 'B1P01' && kind !== 'shaft' ? `${base}\n${LEGACY_SEED_CANDIDATE_NOTE}` : base;
}

function coded(code, message) {
  return Object.assign(new Error(message || code), { code });
}

function childNote(kind, root, tankLabel) {
  const base = {
    motor: `الکتروموتور همزن مخزن ${tankLabel} — وجود الکتروگیربکس همزن روی هر دو مخزن توسط کاربر تأیید شده است (2026-12-26). توان/دور/فریم دقیق از روی پلاک در ورود داده فاز ۲ ثبت می‌شود.`,
    gearbox: `گیربکس همزن مخزن ${tankLabel} — جفت الکتروموتور همزن؛ نسبت دور و روغن گیربکس (کاندید قدیمی 85W90 در ردیف روغن گیربکس) نیازمند تطبیق با پلاک/سازنده است.`,
    shaft: `شفت همزن و پروانه داخل مخزن ${tankLabel} — طول شفت، نوع پروانه و جنس قطعات در تماس با مواد در ورود داده فاز ۲ ثبت می‌شود.`
  }[kind];
  return root === 'B1P01' && kind !== 'shaft' ? `${base}\n${LEGACY_SEED_CANDIDATE_NOTE}` : base;
}

// The 12 child node specs (4 agitators x motor/gearbox/shaft).
function buildChildNodes() {
  const nodes = [];
  for (const parent of AGITATOR_PARENTS) {
    for (const def of CHILD_DEFS) {
      nodes.push({
        code: `${parent.parentCode}.${def.suffix}`,
        parentCode: parent.parentCode,
        root: parent.root,
        tankLabel: parent.tankLabel,
        kind: def.kind,
        sortOrder: def.sortOrder,
        name: def.nameTemplate.replace('{tank}', parent.tankLabel),
        componentType: def.componentType,
        spec: childSpec(def.kind, parent.root, parent.tankLabel),
        note: childNote(def.kind, parent.root, parent.tankLabel)
      });
    }
  }
  return nodes;
}

function extForChild(node) {
  return {
    nodeKind: 'sub-component',
    structureKind: 'sub-component',
    source: SOURCE_TAG,
    componentType: node.componentType,
    technicalSpecification: node.spec,
    structureNotes: node.note
  };
}

function parentNoteText(parentCode, childCodes) {
  return `${PARENT_MARKER} این گره طبق تأیید کاربر (وجود الکتروگیربکس همزن روی مخازن) به سه زیرگره تفکیک شد: ${childCodes.join('، ')}. مشخصات دقیق پلاک‌ها در ورود داده فاز ۲ ثبت می‌شود.`;
}

function extOf(row) {
  if (!row || row.ext == null) return {};
  if (typeof row.ext === 'string') {
    try { const parsed = JSON.parse(row.ext); return parsed && typeof parsed === 'object' ? parsed : {}; }
    catch { return {}; }
  }
  return row.ext;
}

// Pure planner. parentsByCode: Map parentCode -> row (active).
// childrenByCode: Map childCode -> rows[] (ALL rows with that code, any status).
function buildSplitPlan({ parentsByCode, childrenByCode }) {
  const childNodes = buildChildNodes();
  const creates = []; const parentNoteActions = [];
  const conflicts = []; const missing = [];
  const childrenByParent = new Map();
  for (const node of childNodes) {
    if (!childrenByParent.has(node.parentCode)) childrenByParent.set(node.parentCode, []);
    childrenByParent.get(node.parentCode).push(node);
  }

  for (const parent of AGITATOR_PARENTS) {
    const parentRow = parentsByCode.get(parent.parentCode);
    if (!parentRow) { missing.push({ code: parent.parentCode, kind: 'parent' }); continue; }
    if (parentRow.name !== AGITATOR_PARENT_NAME) {
      conflicts.push({
        code: 'PARENT_NAME_UNEXPECTED',
        message: `${parent.parentCode}: live name "${parentRow.name}" != "${AGITATOR_PARENT_NAME}"; refusing to split an unexpected node`
      });
      continue;
    }
    const siblings = childrenByParent.get(parent.parentCode) || [];
    const present = [];
    let groupConflict = null;
    for (const node of siblings) {
      const rows = childrenByCode.get(node.code) || [];
      const active = rows.filter(r => !r.deleted_at);
      if (rows.length > active.length) {
        groupConflict = `${node.code}: code already exists on an archived row; refusing to reuse it`;
      } else if (active.length > 1) {
        groupConflict = `${node.code}: ${active.length} active rows share this code; resolve manually`;
      } else if (active.length === 1) {
        const row = active[0];
        if (String(row.parent) !== String(parentRow.id)) {
          groupConflict = `${node.code}: existing row is not under ${parent.parentCode}; refusing to guess`;
        } else if (row.name !== node.name) {
          groupConflict = `${node.code}: existing row name "${row.name}" != expected "${node.name}"; refusing to guess`;
        } else {
          present.push(node);
        }
      }
      if (groupConflict) break;
    }
    if (groupConflict) { conflicts.push({ code: 'CHILD_STATE_CONFLICT', message: groupConflict }); continue; }
    if (present.length > 0 && present.length < siblings.length) {
      conflicts.push({
        code: 'PARTIAL_AGITATOR_SPLIT',
        message: `${parent.parentCode}: ${present.length} of ${siblings.length} children already exist (${present.map(n => n.code).join(', ')}); partial state — resolve manually before applying`
      });
      continue;
    }
    if (present.length === 0) creates.push(...siblings);

    const ext = extOf(parentRow);
    const notes = ext.structureNotes ? String(ext.structureNotes) : '';
    const patch = {};
    if (!notes.includes(PARENT_MARKER)) {
      patch.structureNotes = notes
        ? `${notes}\n${parentNoteText(parent.parentCode, siblings.map(n => n.code))}`
        : parentNoteText(parent.parentCode, siblings.map(n => n.code));
    }
    if (!ext.componentType) patch.componentType = PARENT_COMPONENT_TYPE;
    if (Object.keys(patch).length) {
      parentNoteActions.push({
        code: parent.parentCode,
        id: parentRow.id || null,
        rowVersion: parentRow.row_version != null ? Number(parentRow.row_version) : null,
        patch
      });
    }
  }

  const state = conflicts.length || missing.length ? 'conflict'
    : (creates.length === 0 && parentNoteActions.length === 0 ? 'already-applied' : 'pending');
  return { creates, parentNoteActions, conflicts, missing, state };
}

function planTotals(plan) {
  return {
    parents: AGITATOR_PARENTS.length,
    creates: plan.creates.length,
    parentNotes: plan.parentNoteActions.length,
    conflicts: plan.conflicts.length,
    missing: plan.missing.length,
    alreadyApplied: plan.state === 'already-applied'
  };
}

// ---------------------------------------------------------------------------
// DB layer (Preview only). SQL mirrors scripts/mirror-b1p01-taxonomy.js.
// ---------------------------------------------------------------------------
const ROOT_SQL =
  `SELECT id,code,name,type,parent,category_id,row_version,deleted_at,ext FROM assets
    WHERE upper(code)=upper($1) AND type='eq' AND deleted_at IS NULL ORDER BY id`;
const PARENT_SQL =
  'SELECT id,code,parent,name,type,cls,status,crit,maker,model,serial,ext,category_id,row_version,deleted_at FROM assets WHERE code=$1 AND deleted_at IS NULL ORDER BY id';
const CHILDREN_SQL =
  `SELECT id,code,parent,name,deleted_at FROM assets
    WHERE code = ANY($1::text[]) ORDER BY code, deleted_at NULLS LAST, id`;
const INSERT_NODE_SQL =
  `INSERT INTO assets(id,parent,code,name,type,cls,status,crit,maker,model,serial,ext,category_id,sort_order,
     is_active,record_status,updated_by,updated_at)
   VALUES($1,$2,$3,$4,'eq',$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,true,'complete',NULL,now()) RETURNING id,code,parent,row_version`;
const UPDATE_PARENT_SQL =
  `UPDATE assets SET ext=COALESCE(ext,'{}'::jsonb) || $1::jsonb,
     row_version=COALESCE(row_version,1)+1, updated_at=now()
   WHERE id=$2 AND row_version=$3 RETURNING id,code,row_version`;
const VERIFY_CHILDREN_SQL =
  `SELECT count(*)::int total FROM assets
    WHERE code = ANY($1::text[]) AND deleted_at IS NULL AND parent = ANY($2::text[])`;

async function fetchRoot(client, rootCode, { forUpdate = false } = {}) {
  const { rows } = await client.query(forUpdate ? `${ROOT_SQL} FOR UPDATE` : ROOT_SQL, [rootCode]);
  if (rows.length !== 1) {
    throw coded('ROOT_EQUIPMENT_NOT_FOUND_OR_AMBIGUOUS', `${rootCode}: expected exactly 1 active equipment row, found ${rows.length}; aborting`);
  }
  if (String(rows[0].id) !== ROOTS[rootCode]) {
    throw coded('ROOT_ID_MISMATCH', `${rootCode}: live id ${rows[0].id} != expected ${ROOTS[rootCode]}; aborting`);
  }
  return rows[0];
}

async function fetchParent(client, code, { forUpdate = false } = {}) {
  const sql = forUpdate ? `${PARENT_SQL} FOR UPDATE` : PARENT_SQL;
  const { rows } = await client.query(sql, [code]);
  if (rows.length > 1) throw coded('PARENT_AMBIGUOUS', `${code}: ${rows.length} active rows share this code; resolve manually`);
  return rows[0] || null;
}

async function collectPlan(client, { forUpdate = false } = {}) {
  const roots = {};
  for (const rootCode of Object.keys(ROOTS)) roots[rootCode] = await fetchRoot(client, rootCode, { forUpdate });
  const parentsByCode = new Map();
  for (const parent of AGITATOR_PARENTS) {
    const row = await fetchParent(client, parent.parentCode, { forUpdate });
    if (row) parentsByCode.set(parent.parentCode, row);
  }
  const childCodes = buildChildNodes().map(n => n.code);
  const { rows: childRows } = await client.query(CHILDREN_SQL, [childCodes]);
  const childrenByCode = new Map();
  for (const row of childRows || []) {
    if (!childrenByCode.has(row.code)) childrenByCode.set(row.code, []);
    childrenByCode.get(row.code).push(row);
  }
  const plan = buildSplitPlan({ parentsByCode, childrenByCode });
  return { roots, parentsByCode, childrenByCode, plan };
}

async function applyPlan(client, { rootRowVersions, actorId = 'system', actorName = 'system' } = {}) {
  // Summary counters are declared BEFORE the transaction block on purpose
  // (first mirror --apply failed with "renamed is not defined" when a counter
  // was scoped inside the block; the transaction rolled back safely).
  let created = 0;
  let parentsNoted = 0;
  await client.query('BEGIN');
  try {
    const { v4: uuid } = require('uuid');
    const collected = await collectPlan(client, { forUpdate: true });
    const { plan } = collected;
    for (const rootCode of Object.keys(ROOTS)) {
      const expected = rootRowVersions ? rootRowVersions[rootCode] : null;
      if (expected == null || Number(collected.roots[rootCode].row_version) !== Number(expected)) {
        throw coded('ROOT_ROW_VERSION_MISMATCH',
          `${rootCode} row_version is ${collected.roots[rootCode].row_version}, expected ${expected} from the dry-run; aborting`);
      }
    }
    if (plan.missing.length) {
      throw coded('AGITATOR_PARENT_MISSING',
        `missing: ${plan.missing.map(m => `${m.kind} ${m.code}`).join(', ')}; aborting`);
    }
    if (plan.conflicts.length) {
      throw coded('AGITATOR_SPLIT_CONFLICT', plan.conflicts.map(c => `${c.code}: ${c.message}`).join('; '));
    }

    for (const node of plan.creates) {
      const parentRow = collected.parentsByCode.get(node.parentCode);
      const root = collected.roots[node.root];
      const { rows } = await client.query(INSERT_NODE_SQL, [
        uuid(), parentRow.id, node.code, node.name,
        parentRow.cls || null, parentRow.status || 'active', parentRow.crit || null,
        parentRow.maker || null, parentRow.model || null, parentRow.serial || null,
        JSON.stringify(extForChild(node)),
        parentRow.category_id || root.category_id || null, node.sortOrder
      ]);
      if (!rows[0]) throw coded('INSERT_FAILED', `${node.code}: insert returned no row`);
      created += 1;
    }

    for (const action of plan.parentNoteActions) {
      const locked = collected.parentsByCode.get(action.code);
      const { rows } = await client.query(UPDATE_PARENT_SQL, [
        JSON.stringify(action.patch), locked.id, Number(locked.row_version)
      ]);
      if (!rows[0]) throw coded('ROW_VERSION_MISMATCH', `${action.code}: row_version changed concurrently; aborting`);
      parentsNoted += 1;
    }

    // In-transaction verification: all 12 children active under their parents.
    const expected = buildChildNodes();
    const parentIds = expected.map(n => collected.parentsByCode.get(n.parentCode).id);
    const { rows: verifyRows } = await client.query(VERIFY_CHILDREN_SQL, [
      expected.map(n => n.code), [...new Set(parentIds)]
    ]);
    if (!verifyRows[0] || Number(verifyRows[0].total) !== expected.length) {
      throw coded('VERIFY_CHILD_COUNT_MISMATCH',
        `expected ${expected.length} agitator children after apply, found ${verifyRows[0] ? verifyRows[0].total : '?'}` );
    }

    const summary = {
      created, parentsNoted,
      rootRowVersionsBefore: {
        B1P01: Number(collected.roots.B1P01.row_version),
        B1P02: Number(collected.roots.B1P02.row_version)
      }
    };
    await client.query(
      `INSERT INTO audit_x(id,t,u,uid,role,action,mod,entity,note,before,after)
       VALUES($1,now(),$2,$3,'system','tank-agitator-split-phase2','assets',$4,$5,$6::jsonb,$7::jsonb)`,
      [
        `tank-agitator-split-phase2-${Date.now()}`, actorName, actorId, 'B1P01+B1P02',
        'تفکیک گره همزن و محرک هر مخزن به الکتروموتور/گیربکس/شفت و پروانه (تأیید کاربر: الکتروگیربکس همزن روی مخازن)؛ بدون حذف/تغییر نام/PM/ابزار/روابط',
        JSON.stringify({ rootRowVersions: summary.rootRowVersionsBefore }),
        JSON.stringify(summary)
      ]
    );
    await client.query('COMMIT');
    return summary;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

function parseArgs(argv) {
  const args = { apply: false, backup: null, rootRowVersion: null, root2RowVersion: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') args.apply = true;
    else if (arg === '--backup') {
      args.backup = argv[++i] || null;
      if (!args.backup) throw coded('BACKUP_REQUIRED', '--backup needs a local backup file path');
    } else if (arg === '--root-row-version' || arg === '--root2-row-version') {
      const value = argv[++i];
      if (!value || !/^\d+$/.test(value)) throw coded('ROOT_ROW_VERSION_REQUIRED', `${arg} needs a numeric value from the dry-run`);
      if (arg === '--root-row-version') args.rootRowVersion = Number(value);
      else args.root2RowVersion = Number(value);
    } else if (arg === '--help' || arg === '-h') args.help = true;
    else throw coded('UNKNOWN_ARGUMENT', `unknown argument: ${arg}`);
  }
  return args;
}

async function main() {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (error) {
    console.error(error.message);
    console.error('Usage: node scripts/split-tank-agitators.js [--apply --backup <path> --root-row-version <n> --root2-row-version <n>]');
    process.exitCode = 1;
    return;
  }
  if (args.help) {
    console.log('Split tank agitator nodes into motor/gearbox/shaft+propeller on B1P01+B1P02 (phase 2 step 2). Dry-run (read-only) unless --apply --backup <path> --root-row-version <n> --root2-row-version <n> is given.');
    return;
  }
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not configured. No plan possible.');
    process.exitCode = 1;
    return;
  }
  if (args.apply) {
    const { assertBackup } = require('../server/update-service');
    const backup = assertBackup(args.backup);
    console.log(`Backup verified: ${backup.storagePath} (${backup.bytes} bytes, sha256 ${backup.checksum.slice(0, 12)}…)`);
    if (args.rootRowVersion == null || args.root2RowVersion == null) {
      console.error('--root-row-version <B1P01 rv> and --root2-row-version <B1P02 rv> from the dry-run are required for --apply');
      process.exitCode = 1;
      return;
    }
  }
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    if (!args.apply) {
      await client.query('BEGIN TRANSACTION READ ONLY');
      try {
        const collected = await collectPlan(client);
        const totals = planTotals(collected.plan);
        console.log(`DRY-RUN agitator split: B1P01 rowVersion=${collected.roots.B1P01.row_version} B1P02 rowVersion=${collected.roots.B1P02.row_version}`);
        console.log(`  state: ${collected.plan.state}; agitator parents: ${totals.parents}; children to create: ${totals.creates}; parent notes to append: ${totals.parentNotes}; conflicts: ${totals.conflicts}; missing: ${totals.missing}`);
        for (const node of collected.plan.creates) console.log(`    + ${node.code} [${node.kind}] ${node.name} (under ${node.parentCode})`);
        for (const action of collected.plan.parentNoteActions) console.log(`    ~ note ${action.code}`);
        for (const conflict of collected.plan.conflicts) console.log(`  CONFLICT: ${conflict.code}: ${conflict.message}`);
        for (const item of collected.plan.missing) console.log(`  MISSING: ${item.kind} ${item.code}`);
        console.log(totals.alreadyApplied
          ? 'State: already-applied (0 actions). DRY-RUN complete: READ ONLY, no rows were written.'
          : 'DRY-RUN complete: READ ONLY, no rows were written.');
      } finally {
        await client.query('ROLLBACK').catch(() => {});
      }
      return;
    }
    const summary = await applyPlan(client, {
      rootRowVersions: { B1P01: args.rootRowVersion, B1P02: args.root2RowVersion }
    });
    console.log(`APPLIED agitator split: created ${summary.created} child nodes, appended split notes on ${summary.parentsNoted} agitator parents`);
    console.log('VERIFY: re-run the dry-run (expect already-applied, 0 creates) and scripts/audit-injection-live.js --codes B1P01,B1P02.');
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error('Tank agitator split failed:', error.code || error.message || String(error));
    process.exitCode = 1;
  });
}

module.exports = {
  ROOTS, SOURCE_TAG, PARENT_MARKER, AGITATOR_PARENT_NAME, PARENT_COMPONENT_TYPE,
  AGITATOR_PARENTS, CHILD_DEFS, buildChildNodes, extForChild, childSpec, parentNoteText,
  buildSplitPlan, planTotals, collectPlan, applyPlan, parseArgs
};
