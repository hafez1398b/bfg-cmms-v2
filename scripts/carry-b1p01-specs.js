'use strict';

/**
 * Phase-2 step 1: carry the enriched technical specifications recorded on the
 * 30 legacy B1P01 nodes (docs §7 enrichment) onto their mirror-taxonomy
 * equivalents created by the phase-1 mirror (scripts/mirror-b1p01-taxonomy.js).
 *
 * After the mirror, the legacy rows are soft-archived with "-old" suffixed
 * codes and keep their ext.technicalSpecification / ext.structureNotes; the 82
 * fresh mirror nodes carry only MIRROR_NOTE. This script copies, per the
 * curated SPEC_CARRY_MAP below:
 * - technicalSpecification: FILLED only when the mirror node has none yet;
 *   a different non-empty value is a conflict and aborts the apply run.
 * - structureNotes: existing text (the mirror note) preserved verbatim; for
 *   each source legacy node a provenance block is appended:
 *     [انتقال مشخصات فاز ۲ 2026-12-26] مشخصات از گره قدیمی آرشیوشده
 *     B1P01.03.02.01-old «…» منتقل شد: (+ optional legacy spec text)
 *     <enrichment note from the [تکمیل دقیق …] marker onward>
 *   Blocks already present (same provenance tag) are skipped — idempotent.
 * - brand / inventoryCodeCandidate: filled only when empty; a different
 *   non-empty mirror value is a conflict (never silently overwritten).
 *
 * Duplicate legacy nodes (the old tree had parallel pump/powerpack/filter
 * subtrees) become note sources on the single mirror node, so nothing is
 * lost and the duplication remains visible for the phase-2 precise import.
 * The dosing-pump detail subtree (.01.06.xx) is carried onto the POLYOL pump
 * nodes, matching the seed attribution (DMP-028 -> polyol) and the recorded
 * pump-motor plate photo; the original notes keep the NEEDS_CONFIRMATION
 * wording about the polyol/iso pump assignment.
 *
 * Safety contract (same pattern as the enrichment/mirror scripts):
 * - Dry-run by default: READ ONLY transaction, prints the exact plan.
 * - --apply requires --backup <fresh local dump> (assertBackup gate, 24h)
 *   and --root-row-version <B1P01 row_version from the dry-run>.
 * - One transaction; per-row FOR UPDATE + row_version guard; any missing
 *   source/target or spec/brand/inventory conflict aborts before writes.
 * - Nothing is deleted, renamed or re-parented; PM plans, instruments,
 *   spare relations and history are untouched. Archived rows stay untouched.
 * - Production is never targeted by this runbook (Preview only).
 *
 * Usage (inside the Preview app container):
 *   node scripts/carry-b1p01-specs.js                                    # dry-run
 *   node scripts/carry-b1p01-specs.js --apply --backup backups/<dump> --root-row-version <n>
 */

const path = require('node:path');
const { ARCHIVED_CODE_SUFFIX } = require('./mirror-b1p01-taxonomy');
const { MARKER: ENRICH_MARKER } = require('./enrich-b1p01-b1p02');

const ROOT_CODE = 'B1P01';
const ROOT_ID = 'b1-eq-p01';
const CARRY_MARKER = '[انتقال مشخصات فاز ۲ 2026-12-26]';
const SOURCE_TAG = 'b1p01-spec-carry-2026-12-26';

// Curated legacy -> mirror carry map. Legacy codes are the PRE-suffix codes;
// the archived rows are read at `<code>-old`. `specFrom` supplies
// technicalSpecification (+ brand / inventoryCodeCandidate defaults).
// `notesFrom` entries are either a legacy code or { from, includeSpec } —
// includeSpec appends the legacy node's spec text inside the note block
// (used where the mirror node already takes its spec from another source).
const SPEC_CARRY_MAP = Object.freeze([
  // --- hydraulics (legacy .03 -> mirror .01) --------------------------------
  { to: 'B1P01.01.01', specFrom: 'B1P01.03.02.01', notesFrom: ['B1P01.03.02.01', 'B1P01.03.04'] },
  { to: 'B1P01.01.01.01', specFrom: 'B1P01.03.02.01', notesFrom: ['B1P01.03.02.01'] },
  {
    to: 'B1P01.01.02', specFrom: 'B1P01.03.02',
    notesFrom: ['B1P01.03.02', 'B1P01.03.01.07', { from: 'B1P01.03.02.02', includeSpec: true }]
  },
  { to: 'B1P01.01.02.01', specFrom: 'B1P01.03.07', notesFrom: ['B1P01.03.07'] },
  {
    to: 'B1P01.01.03', specFrom: 'B1P01.03.03',
    notesFrom: ['B1P01.03.03', 'B1P01.03.02.04', { from: 'B1P01.03.03.01', includeSpec: true }]
  },
  { to: 'B1P01.01.04', specFrom: 'B1P01.03.01.01', notesFrom: ['B1P01.03.01.01'] },
  { to: 'B1P01.01.05', specFrom: 'B1P01.03.01.02', notesFrom: ['B1P01.03.01.02'] },
  { to: 'B1P01.01.06', specFrom: 'B1P01.03.01.03', notesFrom: ['B1P01.03.01.03'] },
  { to: 'B1P01.01.09', specFrom: 'B1P01.03.01.04', notesFrom: ['B1P01.03.01.04'] },
  // --- tanks & dosing pumps (legacy .01 material side -> mirror .02/.03) ----
  { to: 'B1P01.02.01', specFrom: 'B1P01.01.01', notesFrom: ['B1P01.01.01'] },
  { to: 'B1P01.03.01', specFrom: 'B1P01.01.02', notesFrom: ['B1P01.01.02'] },
  {
    to: 'B1P01.02.02', specFrom: 'B1P01.01.06.01',
    notesFrom: ['B1P01.01.06.01', { from: 'B1P01.01.06', includeSpec: true }, { from: 'B1P01.01.06.03', includeSpec: true }]
  },
  { to: 'B1P01.03.02', specFrom: 'B1P01.01.06', notesFrom: ['B1P01.01.06'] },
  { to: 'B1P01.02.02.01', specFrom: 'B1P01.01.06.04', notesFrom: ['B1P01.01.06.04'] },
  { to: 'B1P01.02.02.02', specFrom: 'B1P01.01.06.05', notesFrom: ['B1P01.01.06.05'] },
  { to: 'B1P01.02.02.03', specFrom: 'B1P01.01.06.02', notesFrom: ['B1P01.01.06.02'] },
  { to: 'B1P01.02.03', specFrom: 'B1P01.01.03', notesFrom: ['B1P01.01.03'] },
  // --- head -------------------------------------------------------------------
  {
    to: 'B1P01.04.01', specFrom: 'B1P01.01.07',
    notesFrom: ['B1P01.01.07', { from: 'B1P01.01.05.01', includeSpec: true }]
  },
  // --- PT100 system (probe-to-tank assignment unconfirmed: carried to both) --
  {
    to: 'B1P01.02.01.03', specFrom: 'B1P01.02.01',
    notesFrom: ['B1P01.02.01', { from: 'B1P01.02.01.01', includeSpec: true }, { from: 'B1P01.02.01.02', includeSpec: true }]
  },
  {
    to: 'B1P01.03.01.03', specFrom: 'B1P01.02.01',
    notesFrom: ['B1P01.02.01', { from: 'B1P01.02.01.01', includeSpec: true }, { from: 'B1P01.02.01.02', includeSpec: true }]
  },
  // --- temperature / pressure instruments / pneumatics ------------------------
  { to: 'B1P01.06.03', specFrom: 'B1P01.02.02.01', notesFrom: ['B1P01.02.02.01'] },
  { to: 'B1P01.02.06', specFrom: 'B1P01.05.02', notesFrom: ['B1P01.05.02'] },
  { to: 'B1P01.03.06', specFrom: 'B1P01.05.02', notesFrom: ['B1P01.05.02'] },
  { to: 'B1P01.05.02', specFrom: 'B1P01.04.01.03', notesFrom: ['B1P01.04.01.03'] }
]);

function coded(code, message) {
  return Object.assign(new Error(message || code), { code });
}

function noteSource(entry) {
  return typeof entry === 'string'
    ? { from: entry, includeSpec: false }
    : { from: entry.from, includeSpec: Boolean(entry.includeSpec) };
}

// Every legacy code used anywhere in the map (spec or note source).
function usedLegacyCodes() {
  const codes = new Set();
  for (const target of SPEC_CARRY_MAP) {
    codes.add(target.specFrom);
    for (const entry of target.notesFrom) codes.add(noteSource(entry).from);
  }
  return [...codes];
}

function extOf(row) {
  if (!row || row.ext == null) return {};
  if (typeof row.ext === 'string') {
    try { const parsed = JSON.parse(row.ext); return parsed && typeof parsed === 'object' ? parsed : {}; }
    catch { return {}; }
  }
  return row.ext;
}

function provenanceTag(legacyCode) {
  return `از گره قدیمی آرشیوشده ${legacyCode}${ARCHIVED_CODE_SUFFIX}`;
}

// The enrichment note portion of a legacy node's structureNotes (from the
// [تکمیل دقیق …] marker onward); falls back to the whole trimmed notes.
function enrichmentNoteOf(ext) {
  const notes = ext && ext.structureNotes ? String(ext.structureNotes) : '';
  const at = notes.indexOf(ENRICH_MARKER);
  return (at >= 0 ? notes.slice(at) : notes).trim();
}

function carryNoteBlock(sourceEntry, sourceRow) {
  const { from, includeSpec } = sourceEntry;
  const ext = extOf(sourceRow);
  const lines = [`${CARRY_MARKER} مشخصات ${provenanceTag(from)} «${sourceRow.name || ''}» منتقل شد:`];
  if (includeSpec && ext.technicalSpecification) {
    lines.push(`مشخصات ثبت‌شده گره قدیمی: ${String(ext.technicalSpecification)}`);
  }
  const note = enrichmentNoteOf(ext);
  if (note) lines.push(note);
  return lines.join('\n');
}

// Pure planner. archivedByCode: Map legacyCode(no suffix) -> archived row.
// targetsByCode: Map mirror code -> active row. Returns { actions, conflicts,
// missing }; each action carries the full ext patch computed from CURRENT rows.
function buildCarryPlan({ archivedByCode, targetsByCode }) {
  const actions = []; const conflicts = []; const missing = [];
  for (const target of SPEC_CARRY_MAP) {
    const targetRow = targetsByCode.get(target.to);
    if (!targetRow) { missing.push({ code: target.to, kind: 'target' }); continue; }
    const specRow = archivedByCode.get(target.specFrom);
    if (!specRow) { missing.push({ code: target.specFrom, kind: 'source' }); continue; }
    const targetExt = extOf(targetRow);
    const patch = {};
    let conflict = null;

    const specSourceExt = extOf(specRow);
    const carriedSpec = specSourceExt.technicalSpecification ? String(specSourceExt.technicalSpecification) : '';
    const currentSpec = targetExt.technicalSpecification ? String(targetExt.technicalSpecification) : '';
    if (carriedSpec && !currentSpec) patch.technicalSpecification = carriedSpec;
    else if (carriedSpec && currentSpec !== carriedSpec) {
      conflict = `${target.to}: technicalSpecification already set to a different value (source ${target.specFrom}); refusing to overwrite`;
    }

    if (!conflict && specSourceExt.brand) {
      const brand = String(specSourceExt.brand);
      if (!targetExt.brand) patch.brand = brand;
      else if (String(targetExt.brand) !== brand) {
        conflict = `${target.to}: brand already "${targetExt.brand}" != source ${target.specFrom} brand "${brand}"; refusing to overwrite`;
      }
    }
    if (!conflict && specSourceExt.inventoryCodeCandidate) {
      const inv = String(specSourceExt.inventoryCodeCandidate);
      if (!targetExt.inventoryCodeCandidate) patch.inventoryCodeCandidate = inv;
      else if (String(targetExt.inventoryCodeCandidate) !== inv) {
        conflict = `${target.to}: inventoryCodeCandidate already "${targetExt.inventoryCodeCandidate}" != source ${target.specFrom} "${inv}"; refusing to overwrite`;
      }
    }

    const noteBlocks = [];
    if (!conflict) {
      const existingNotes = targetExt.structureNotes ? String(targetExt.structureNotes) : '';
      for (const rawEntry of target.notesFrom) {
        const entry = noteSource(rawEntry);
        const sourceRow = archivedByCode.get(entry.from);
        if (!sourceRow) { missing.push({ code: entry.from, kind: 'source' }); continue; }
        if (existingNotes.includes(provenanceTag(entry.from))) continue;
        noteBlocks.push(carryNoteBlock(entry, sourceRow));
      }
      if (noteBlocks.length) {
        patch.structureNotes = existingNotes
          ? `${existingNotes}\n${noteBlocks.join('\n')}`
          : noteBlocks.join('\n');
      }
    }

    if (conflict) { conflicts.push({ code: target.to, message: conflict }); continue; }
    if (Object.keys(patch).length) {
      actions.push({
        code: target.to,
        id: targetRow.id || null,
        rowVersion: targetRow.row_version != null ? Number(targetRow.row_version) : null,
        specFrom: target.specFrom,
        noteSources: target.notesFrom.map(raw => noteSource(raw).from),
        noteBlocksAppended: noteBlocks.length,
        patch
      });
    }
  }
  return { actions, conflicts, missing };
}

function planTotals(plan) {
  let noteBlocks = 0;
  for (const action of plan.actions) noteBlocks += action.noteBlocksAppended || 0;
  return {
    targets: SPEC_CARRY_MAP.length,
    actions: plan.actions.length,
    noteBlocks,
    conflicts: plan.conflicts.length,
    missing: plan.missing.length,
    alreadyApplied: plan.actions.length === 0 && plan.conflicts.length === 0 && plan.missing.length === 0
  };
}

// ---------------------------------------------------------------------------
// DB layer (Preview only). SQL mirrors scripts/enrich-b1p01-b1p02.js.
// ---------------------------------------------------------------------------
const ROOT_SQL =
  `SELECT id,code,name,type,parent,category_id,row_version,deleted_at,ext FROM assets
    WHERE upper(code)=upper($1) AND type='eq' AND deleted_at IS NULL ORDER BY id`;
const ARCHIVED_NODE_SQL =
  'SELECT id,code,parent,name,ext,row_version,deleted_at FROM assets WHERE code=$1 AND deleted_at IS NOT NULL ORDER BY id';
const ACTIVE_NODE_SQL =
  'SELECT id,code,parent,name,ext,row_version,deleted_at FROM assets WHERE code=$1 AND deleted_at IS NULL ORDER BY id';
const UPDATE_ASSET_SQL =
  `UPDATE assets SET ext=COALESCE(ext,'{}'::jsonb) || $1::jsonb,
     row_version=COALESCE(row_version,1)+1, updated_at=now()
   WHERE id=$2 AND row_version=$3 RETURNING id,code,row_version`;

async function fetchRoot(client, { forUpdate = false } = {}) {
  const { rows } = await client.query(forUpdate ? `${ROOT_SQL} FOR UPDATE` : ROOT_SQL, [ROOT_CODE]);
  if (rows.length !== 1) {
    throw coded('ROOT_EQUIPMENT_NOT_FOUND_OR_AMBIGUOUS', `${ROOT_CODE}: expected exactly 1 active equipment row, found ${rows.length}; aborting`);
  }
  if (String(rows[0].id) !== ROOT_ID) {
    throw coded('ROOT_ID_MISMATCH', `${ROOT_CODE}: live id ${rows[0].id} != expected ${ROOT_ID}; aborting`);
  }
  return rows[0];
}

async function fetchArchived(client, legacyCode) {
  const { rows } = await client.query(ARCHIVED_NODE_SQL, [`${legacyCode}${ARCHIVED_CODE_SUFFIX}`]);
  if (rows.length > 1) throw coded('ARCHIVED_NODE_AMBIGUOUS', `${legacyCode}${ARCHIVED_CODE_SUFFIX}: ${rows.length} archived rows share this code; resolve manually`);
  return rows[0] || null;
}

async function fetchActiveTarget(client, code, { forUpdate = false } = {}) {
  const sql = forUpdate ? `${ACTIVE_NODE_SQL} FOR UPDATE` : ACTIVE_NODE_SQL;
  const { rows } = await client.query(sql, [code]);
  if (rows.length > 1) throw coded('NODE_AMBIGUOUS', `${code}: ${rows.length} active asset rows share this code; resolve manually`);
  return rows[0] || null;
}

async function collectPlan(client, { forUpdate = false } = {}) {
  const root = await fetchRoot(client, { forUpdate });
  const archivedByCode = new Map();
  for (const legacyCode of usedLegacyCodes()) {
    const row = await fetchArchived(client, legacyCode);
    if (row) archivedByCode.set(legacyCode, row);
  }
  const targetsByCode = new Map();
  for (const target of SPEC_CARRY_MAP) {
    const row = await fetchActiveTarget(client, target.to, { forUpdate });
    if (row) targetsByCode.set(target.to, row);
  }
  const plan = buildCarryPlan({ archivedByCode, targetsByCode });
  return { root, archivedByCode, targetsByCode, plan };
}

async function applyPlan(client, { expectedRootRowVersion, actorId = 'system', actorName = 'system' } = {}) {
  // Summary counters are declared BEFORE the transaction block on purpose
  // (first mirror --apply failed with "renamed is not defined" when a counter
  // was scoped inside the block; the transaction rolled back safely).
  let nodesUpdated = 0;
  let specsFilled = 0;
  let noteBlocksAppended = 0;
  await client.query('BEGIN');
  try {
    const collected = await collectPlan(client, { forUpdate: true });
    const { plan } = collected;
    if (Number(collected.root.row_version) !== Number(expectedRootRowVersion)) {
      throw coded('ROOT_ROW_VERSION_MISMATCH',
        `${ROOT_CODE} row_version is ${collected.root.row_version}, expected ${expectedRootRowVersion} from the dry-run; aborting`);
    }
    if (plan.missing.length) {
      throw coded('CARRY_TARGET_MISSING',
        `missing: ${plan.missing.map(m => `${m.kind} ${m.code}`).join(', ')}; aborting`);
    }
    if (plan.conflicts.length) {
      throw coded('SPEC_CARRY_CONFLICT', plan.conflicts.map(c => c.message).join('; '));
    }

    for (const action of plan.actions) {
      const locked = collected.targetsByCode.get(action.code);
      const { rows } = await client.query(UPDATE_ASSET_SQL, [
        JSON.stringify(action.patch), locked.id, Number(locked.row_version)
      ]);
      if (!rows[0]) throw coded('ROW_VERSION_MISMATCH', `${action.code}: row_version changed concurrently; aborting`);
      nodesUpdated += 1;
      if (action.patch.technicalSpecification) specsFilled += 1;
      noteBlocksAppended += action.noteBlocksAppended || 0;
    }

    // In-transaction verification: every mapped target now carries its source
    // spec verbatim and every note source has its provenance block.
    for (const target of SPEC_CARRY_MAP) {
      const row = await fetchActiveTarget(client, target.to);
      const ext = extOf(row);
      const sourceSpec = String(extOf(collected.archivedByCode.get(target.specFrom)).technicalSpecification || '');
      if (sourceSpec && String(ext.technicalSpecification || '') !== sourceSpec) {
        throw coded('VERIFY_SPEC_MISMATCH', `${target.to}: carried specification does not match source ${target.specFrom}; aborting`);
      }
      const notes = ext.structureNotes ? String(ext.structureNotes) : '';
      for (const rawEntry of target.notesFrom) {
        const entry = noteSource(rawEntry);
        if (!notes.includes(provenanceTag(entry.from))) {
          throw coded('VERIFY_NOTE_MISSING', `${target.to}: provenance block for ${entry.from} missing after apply; aborting`);
        }
      }
    }

    const summary = {
      nodesUpdated, specsFilled, noteBlocksAppended,
      rootRowVersionBefore: Number(collected.root.row_version),
      targets: SPEC_CARRY_MAP.length
    };
    await client.query(
      `INSERT INTO audit_x(id,t,u,uid,role,action,mod,entity,note,before,after)
       VALUES($1,now(),$2,$3,'system','b1p01-spec-carry-phase2','assets',$4,$5,$6::jsonb,$7::jsonb)`,
      [
        `b1p01-spec-carry-phase2-${Date.now()}`, actorName, actorId, 'B1P01',
        'انتقال مشخصات فنی غنی‌شده گره‌های قدیمی آرشیوشده B1P01 به گره‌های آینه‌ای (فاز ۲ قدم ۱)؛ ردیف‌های آرشیوی دست‌نخورده، بدون حذف/تغییر نام/PM/ابزار/روابط قطعات',
        JSON.stringify({ rootRowVersion: summary.rootRowVersionBefore }),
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
  const args = { apply: false, backup: null, rootRowVersion: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') args.apply = true;
    else if (arg === '--backup') {
      args.backup = argv[++i] || null;
      if (!args.backup) throw coded('BACKUP_REQUIRED', '--backup needs a local backup file path');
    } else if (arg === '--root-row-version') {
      const value = argv[++i];
      if (!value || !/^\d+$/.test(value)) throw coded('ROOT_ROW_VERSION_REQUIRED', '--root-row-version needs a numeric value from the dry-run');
      args.rootRowVersion = Number(value);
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
    console.error('Usage: node scripts/carry-b1p01-specs.js [--apply --backup <path> --root-row-version <n>]');
    process.exitCode = 1;
    return;
  }
  if (args.help) {
    console.log('Carry enriched specs from archived B1P01 legacy nodes to mirror nodes (phase 2 step 1). Dry-run (read-only) unless --apply --backup <path> --root-row-version <n> is given.');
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
    if (args.rootRowVersion == null) {
      console.error('--root-row-version <n> from the dry-run is required for --apply');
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
        console.log(`DRY-RUN spec carry: B1P01 rowVersion=${collected.root.row_version}`);
        console.log(`  targets: ${totals.targets}; nodes to update: ${totals.actions}; note blocks to append: ${totals.noteBlocks}; conflicts: ${totals.conflicts}; missing: ${totals.missing}`);
        for (const action of collected.plan.actions) {
          console.log(`    ~ ${action.code} <- ${action.specFrom}-old (notes: ${action.noteSources.join(', ')}; fields: ${Object.keys(action.patch).join(', ')})`);
        }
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
    const summary = await applyPlan(client, { expectedRootRowVersion: args.rootRowVersion });
    console.log(`APPLIED spec carry: updated ${summary.nodesUpdated} mirror nodes, filled ${summary.specsFilled} specifications, appended ${summary.noteBlocksAppended} provenance note blocks`);
    console.log('VERIFY: re-run the dry-run (expect already-applied, 0 actions) and scripts/audit-injection-live.js --codes B1P01,B1P02.');
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error('B1P01 spec carry failed:', error.code || error.message || String(error));
    process.exitCode = 1;
  });
}

module.exports = {
  ROOT_CODE, ROOT_ID, CARRY_MARKER, SOURCE_TAG,
  SPEC_CARRY_MAP, usedLegacyCodes, provenanceTag, enrichmentNoteOf,
  buildCarryPlan, planTotals, collectPlan, applyPlan, parseArgs
};
