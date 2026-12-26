'use strict';

/**
 * Phase-1 base fix: make B1P01's structure/taxonomy EXACTLY mirror B1P02's
 * approved 82-node taxonomy (same codes with the B1P01 prefix, same kinds,
 * same names), and rename the B1P02 hydraulic subsystem from
 * «هیدرولیک هد» to «سیستم هیدرولیک و پاورپک» (the head is a process consumer
 * in the injection system, subsystem .04; the powerpack is a utility).
 *
 * How it works (one transaction, backup-gated, dry-run by default):
 * - The legacy B1P01 tree (159 active nodes, codes colliding with different
 *   meanings) is soft-archived (deleted_at set; rows are NOT deleted, so
 *   enriched specs/notes stay recoverable on the archived rows). Because
 *   assets.code has a global UNIQUE index (found in the first Preview
 *   dry-run), archived codes are suffixed with "-old" in the same
 *   transaction before the mirror inserts reuse the plain codes.
 * - The 82-node mirror tree is inserted under the B1P01 root.
 * - The four node-attached spare relations of B1P01 are re-pointed to their
 *   mirror equivalents (oil, hydraulic pump, both accumulators), and every
 *   calibration instrument attached to a legacy node (instruments.asset_id
 *   is a structure-node id) is re-pointed by explicit per-code mapping.
 *   PM plans and history/requests live at equipment level and are untouched.
 * - B1P02.01 is renamed (guarded by its exact current name).
 *
 * Explicitly NOT in phase 1 (deferred to the phase-2 precise-data import):
 * tank-agitator electro-gearbox detail split, head critical-item links on
 * B1P01, spec carry-over from archived legacy nodes, instrument code renames.
 *
 * Gates: --apply requires --backup <fresh local dump> (assertBackup, 24h)
 * and --root-row-version <B1P01 row_version from the dry-run>. A partial
 * mirror state, an unexpected B1P02.01 name, or an unmapped node-attached
 * spare relation aborts with a conflict before anything is written.
 * Production is never targeted by this script's runbook (Preview only).
 *
 * Usage:
 *   node scripts/mirror-b1p01-taxonomy.js                                        # dry-run (read-only)
 *   node scripts/mirror-b1p01-taxonomy.js --apply --backup <dump> --root-row-version <n>
 */

const path = require('path');
const { buildPlan } = require('./apply-b1p02-structure');

const TARGET_ROOT = 'B1P01';
const SOURCE_ROOT = 'B1P02';
const HYDRAULIC_SUBSYSTEM_CODE = 'B1P02.01';
const HYDRAULIC_SUBSYSTEM_OLD_NAME = 'هیدرولیک هد';
const HYDRAULIC_SUBSYSTEM_NEW_NAME = 'سیستم هیدرولیک و پاورپک';
const SOURCE_TAG = 'b1p01-taxonomy-mirror-2026-12-26';
const MIRROR_NOTE = 'گره آینه‌ای تاکسونومی B1P02 — همسان‌سازی ساختار دستگاه ۱ با دستگاه ۲ (فاز ۱: بیس ساختار؛ جزئیات داده در فاز ۲)';

const ARCHIVED_CODE_SUFFIX = '-old';

// Calibration instruments attached to legacy B1P01 nodes, by instrument code.
// instruments.asset_id is a structure-node id, so archiving the legacy tree
// would orphan these unless re-pointed. Assignments follow the enrichment
// circuit mapping (MDI/ISO -> iso pressure node, Poly -> polyol node,
// PT100 probes split the existing pair / created pair across the two tank
// PT100 nodes); phase 2 may correct individual assignments — the instrument
// codes/identities themselves never change here.
const INSTRUMENT_REMAPS_BY_CODE = Object.freeze({
  'CAL-B1P01.02.01.01': 'B1P01.02.01.03',
  'CAL-B1P01.02.01.02': 'B1P01.02.01.03',
  'FC-008': 'B1P01.03.01.03',
  'FC-009': 'B1P01.03.01.03',
  'CAL-B1P01.01.09.01': 'B1P01.08.01',
  'CAL-B1P01.05.02.01': 'B1P01.01.10',
  'CAL-B1P01.05.02.02': 'B1P01.02.06',
  'FC-027': 'B1P01.03.06',
  'FC-028': 'B1P01.02.06',
  'FC-029': 'B1P01.03.06',
  'FC-030': 'B1P01.02.06',
  'FC-031': 'B1P01.03.06',
  'CAL-B1P01.04.02.02': 'B1P01.05.01'
});

// Node-attached spare relations that must move to mirror equivalents.
// Item codes are matched digit-normalized (Persian/ASCII variants exist).
const SPARE_REMAPS = Object.freeze([
  Object.freeze({ fromNodeCode: 'B1P01.03.07', itemCode: '503349', toNodeCode: 'B1P01.01.02.01', label: 'روغن هیدرولیک' }),
  Object.freeze({ fromNodeCode: 'B1P01.03.04', itemCode: '501350', toNodeCode: 'B1P01.01.01', label: 'پمپ هیدرولیک' }),
  Object.freeze({ fromNodeCode: 'B1P01.03.01.01', itemCode: '542504', toNodeCode: 'B1P01.01.04', label: 'آکومولاتور ۴ لیتری' }),
  Object.freeze({ fromNodeCode: 'B1P01.03.01.02', itemCode: '542505', toNodeCode: 'B1P01.01.05', label: 'آکومولاتور ۲ لیتری' })
]);

function coded(code, message) {
  return Object.assign(new Error(message || code), { code });
}

function normalizeDigits(value) {
  return String(value == null ? '' : value)
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660));
}

// The exact B1P02 taxonomy with the B1P01 prefix and the hydraulic rename.
// Node notes from the B1P02 mapping are replaced by the mirror note (phase 1
// is structure only; some B1P02-era notes carry superseded values).
function buildTargetNodes() {
  const plan = buildPlan();
  const nodes = plan.nodes.map(node => {
    const code = node.code.replace(/^B1P02\./, 'B1P01.');
    const parentCode = node.parentCode === SOURCE_ROOT
      ? TARGET_ROOT
      : node.parentCode.replace(/^B1P02\./, 'B1P01.');
    const isHydraulicSubsystem = code === 'B1P01.01';
    return {
      ...node,
      code,
      parentCode,
      name: isHydraulicSubsystem ? HYDRAULIC_SUBSYSTEM_NEW_NAME : node.name,
      note: MIRROR_NOTE
    };
  });
  const codes = new Set(nodes.map(n => n.code));
  if (codes.size !== nodes.length) throw coded('PLAN_DUPLICATE_CODE', 'mirror plan contains duplicate codes');
  for (const node of nodes) {
    if (node.parentCode !== TARGET_ROOT && !codes.has(node.parentCode)) {
      throw coded('PLAN_BROKEN_PARENT', `${node.code} parent ${node.parentCode} missing from mirror plan`);
    }
  }
  return nodes;
}

function extForMirror(node) {
  const ext = {
    nodeKind: node.kind, structureKind: node.kind, source: SOURCE_TAG,
    structureNotes: MIRROR_NOTE
  };
  if (node.inv) ext.inventoryCodeCandidate = node.inv;
  if (node.oilGrade) ext.hydraulicOilGrade = node.oilGrade;
  return ext;
}

function isActiveNode(row) {
  return !row.deleted_at && !row.deletedAt;
}

// Pure planner. activeNodes: live B1P01 descendant rows (deleted_at null).
// relations: [{assetId,nodeCode,itemId,itemCode}] for the B1P01 tree (+root).
// instruments: [{id,code,name,assetId}] attached anywhere in the B1P01 tree.
// existingCodes: all codes already present under the B1P01 root (incl.
// archived rows) — used to prove the "-old" suffix cannot collide.
// b1p02HydraulicNode: {id,name} of B1P02.01 or null.
function buildMirrorPlan({
  activeNodes = [], relations = [], instruments = [],
  b1p02HydraulicNode = null, existingCodes = null
} = {}) {
  const targets = buildTargetNodes();
  const targetByCode = new Map(targets.map(n => [n.code, n]));
  const conflicts = [];

  const mirrorMatches = [];
  const legacy = [];
  for (const row of activeNodes) {
    const target = targetByCode.get(row.code);
    if (target && String(row.name) === target.name) mirrorMatches.push(row);
    else legacy.push(row);
  }

  let state;
  let creates = [];
  let archives = [];
  let archivedRenames = [];
  if (mirrorMatches.length === targets.length && legacy.length === 0) {
    state = 'already-applied';
  } else if (mirrorMatches.length > 0) {
    state = 'partial';
    conflicts.push({
      code: 'PARTIAL_MIRROR_STATE',
      message: `B1P01 already has ${mirrorMatches.length} mirror node(s) alongside ${legacy.length} legacy node(s); refusing to guess a partial state — resolve manually`
    });
  } else {
    state = 'full';
    creates = targets;
    archives = legacy;
    // assets.code is globally UNIQUE (even archived rows hold their code),
    // so archived legacy codes are suffixed before mirror inserts run.
    const taken = new Set(existingCodes || activeNodes.map(r => r.code));
    for (const target of targets) taken.add(target.code);
    for (const row of legacy) {
      const toCode = `${row.code}${ARCHIVED_CODE_SUFFIX}`;
      if (taken.has(toCode)) {
        conflicts.push({
          code: 'ARCHIVED_CODE_SUFFIX_COLLISION',
          message: `archived code ${toCode} (from ${row.code}) already exists; refusing to rename`
        });
      }
      archivedRenames.push({ id: row.id, fromCode: row.code, toCode });
    }
  }

  // Spare-relation remaps (only meaningful before archiving).
  const remaps = [];
  const missingRelations = [];
  if (state === 'full') {
    const nodeIdByCode = new Map(activeNodes.map(n => [n.code, n.id]));
    const covered = new Set();
    for (const spec of SPARE_REMAPS) {
      const hit = relations.find(rel =>
        rel.nodeCode === spec.fromNodeCode && normalizeDigits(rel.itemCode) === spec.itemCode);
      if (!hit) {
        missingRelations.push(spec.label);
        continue;
      }
      covered.add(`${hit.nodeCode}|${normalizeDigits(hit.itemCode)}`);
      remaps.push({
        label: spec.label,
        itemId: hit.itemId,
        itemCode: hit.itemCode,
        fromNodeCode: spec.fromNodeCode,
        fromNodeId: nodeIdByCode.get(spec.fromNodeCode) || hit.assetId,
        toNodeCode: spec.toNodeCode
      });
    }
    for (const rel of relations) {
      if (!rel.nodeCode || rel.nodeCode === TARGET_ROOT) continue; // root-attached: untouched
      const key = `${rel.nodeCode}|${normalizeDigits(rel.itemCode)}`;
      if (!covered.has(key)) {
        conflicts.push({
          code: 'NODE_ATTACHED_SPARE_UNMAPPED',
          message: `spare relation on node ${rel.nodeCode} (item ${rel.itemCode}) has no mirror mapping; refusing to orphan it`
        });
      }
    }
  }

  // Instrument re-pointing (instruments.asset_id is a structure-node id).
  const instrumentRemaps = [];
  if (state === 'full') {
    for (const instrument of instruments) {
      const toNodeCode = INSTRUMENT_REMAPS_BY_CODE[instrument.code];
      if (!toNodeCode) {
        conflicts.push({
          code: 'INSTRUMENT_ATTACHMENT_UNMAPPED',
          message: `instrument ${instrument.code} is attached to a legacy node but has no mirror mapping; refusing to orphan it`
        });
        continue;
      }
      instrumentRemaps.push({
        instrumentId: instrument.id,
        instrumentCode: instrument.code,
        fromNodeId: instrument.assetId,
        toNodeCode
      });
    }
  }

  // B1P02 hydraulic subsystem rename.
  let rename = null;
  if (!b1p02HydraulicNode) {
    conflicts.push({ code: 'B1P02_HYDRAULIC_NODE_MISSING', message: `${HYDRAULIC_SUBSYSTEM_CODE} node not found` });
  } else if (b1p02HydraulicNode.name === HYDRAULIC_SUBSYSTEM_NEW_NAME) {
    rename = { action: null, already: true };
  } else if (b1p02HydraulicNode.name === HYDRAULIC_SUBSYSTEM_OLD_NAME) {
    rename = {
      action: {
        id: b1p02HydraulicNode.id, code: HYDRAULIC_SUBSYSTEM_CODE,
        from: HYDRAULIC_SUBSYSTEM_OLD_NAME, to: HYDRAULIC_SUBSYSTEM_NEW_NAME
      },
      already: false
    };
  } else {
    conflicts.push({
      code: 'B1P02_HYDRAULIC_NAME_UNEXPECTED',
      message: `${HYDRAULIC_SUBSYSTEM_CODE} name is "${b1p02HydraulicNode.name}", neither the expected old nor new name`
    });
  }

  return {
    state, targets, creates, archives, archivedRenames,
    remaps, missingRelations, instrumentRemaps, rename, conflicts
  };
}

function planTotals(plan) {
  return {
    creates: (plan.creates || []).length,
    archives: (plan.archives || []).length,
    archivedRenames: (plan.archivedRenames || []).length,
    remaps: (plan.remaps || []).length,
    instrumentRemaps: (plan.instrumentRemaps || []).length,
    missingRelations: (plan.missingRelations || []).length,
    renamePending: Boolean(plan.rename && plan.rename.action),
    conflicts: (plan.conflicts || []).length
  };
}

// --- SQL (mirrors server/equipment-structure.js + apply-b1p02-structure.js) ---
const ROOT_SQL =
  `SELECT id,code,name,type,parent,category_id,row_version,deleted_at FROM assets
    WHERE upper(code)=upper($1) AND type='eq' AND deleted_at IS NULL ORDER BY id`;
const DESCENDANTS_SQL =
  `WITH RECURSIVE sub AS (
     SELECT id,parent,code,name,ext,row_version,deleted_at FROM assets
      WHERE parent=$1 AND type='eq'
     UNION ALL
     SELECT a.id,a.parent,a.code,a.name,a.ext,a.row_version,a.deleted_at FROM assets a
       JOIN sub ON a.parent=sub.id WHERE a.type='eq')
   SELECT * FROM sub`;
const ACTIVE_DESCENDANTS_SQL =
  `WITH RECURSIVE sub AS (
     SELECT id FROM assets WHERE parent=$1 AND type='eq' AND deleted_at IS NULL
     UNION ALL SELECT a.id FROM assets a JOIN sub ON a.parent=sub.id
       WHERE a.type='eq' AND a.deleted_at IS NULL)
   SELECT count(*)::int total FROM sub`;
const HYDRAULIC_NODE_SQL =
  `SELECT id,code,name,row_version FROM assets
    WHERE code=$1 AND type='eq' AND deleted_at IS NULL ORDER BY id`;
const RELATIONS_SQL =
  `SELECT r.asset_id, a.code AS node_code, r.item_id, i.code AS item_code
     FROM asset_spare_parts r
     JOIN assets a ON a.id=r.asset_id
     JOIN items i ON i.id=r.item_id
    WHERE r.asset_id = ANY($1::text[])`;
const PM_COUNT_SQL = 'SELECT count(*)::int total FROM pm_plans WHERE asset_id=$1 AND deleted_at IS NULL';
const INSTRUMENTS_SQL =
  `SELECT id,code,name,asset_id FROM instruments WHERE asset_id = ANY($1::text[]) ORDER BY code`;
const UNIQUE_INDEX_SQL =
  `SELECT indexdef FROM pg_indexes WHERE tablename='assets' AND indexdef ILIKE '%unique%'`;
const INSERT_NODE_SQL =
  `INSERT INTO assets(id,parent,code,name,type,cls,status,crit,maker,model,serial,ext,category_id,sort_order,
     is_active,record_status,updated_by,updated_at)
   VALUES($1,$2,$3,$4,'eq',$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,true,'complete',NULL,now()) RETURNING id,code,parent,row_version`;
const ARCHIVE_SQL =
  `UPDATE assets SET deleted_at=now(), is_active=false, updated_at=now(),
      row_version=COALESCE(row_version,1)+1
    WHERE id = ANY($1::text[]) AND deleted_at IS NULL`;
const ARCHIVED_CODE_RENAME_SQL =
  `UPDATE assets SET code = code || $1, updated_at=now() WHERE id = ANY($2::text[]) AND deleted_at IS NOT NULL`;
const REMAP_SQL = 'UPDATE asset_spare_parts SET asset_id=$1 WHERE asset_id=$2 AND item_id=$3';
const REMAP_INSTRUMENT_SQL = 'UPDATE instruments SET asset_id=$1 WHERE id=$2 AND asset_id=$3';
const ORPHAN_INSTRUMENTS_SQL =
  'SELECT count(*)::int total FROM instruments WHERE asset_id = ANY($1::text[])';
const RENAME_SQL =
  `UPDATE assets SET name=$1, updated_at=now(), row_version=COALESCE(row_version,1)+1
    WHERE id=$2 AND name=$3`;

async function fetchRoot(client, code, { forUpdate = false } = {}) {
  const { rows } = await client.query(forUpdate ? `${ROOT_SQL} FOR UPDATE` : ROOT_SQL, [code]);
  if (rows.length !== 1) {
    throw coded('ROOT_EQUIPMENT_NOT_FOUND_OR_AMBIGUOUS', `${code}: expected exactly 1 active equipment row, found ${rows.length}; aborting`);
  }
  return rows[0];
}

async function collectPlan(client) {
  const rootB1 = await fetchRoot(client, TARGET_ROOT);
  const rootB2 = await fetchRoot(client, SOURCE_ROOT);
  const { rows: descendants } = await client.query(DESCENDANTS_SQL, [rootB1.id]);
  const activeNodes = descendants.filter(isActiveNode);
  const archivedCount = descendants.length - activeNodes.length;
  const allIds = [rootB1.id, ...descendants.map(r => r.id)];
  const { rows: relRows } = await client.query(RELATIONS_SQL, [allIds]);
  const relations = relRows.map(r => ({
    assetId: r.asset_id, nodeCode: r.node_code, itemId: r.item_id, itemCode: r.item_code
  }));
  const { rows: hydRows } = await client.query(HYDRAULIC_NODE_SQL, [HYDRAULIC_SUBSYSTEM_CODE]);
  const b1p02HydraulicNode = hydRows[0] ? { id: hydRows[0].id, name: hydRows[0].name } : null;
  const { rows: pmRows } = await client.query(PM_COUNT_SQL, [rootB1.id]);
  const { rows: instRows } = await client.query(INSTRUMENTS_SQL, [allIds]);
  const instruments = instRows.map(r => ({
    id: r.id, code: r.code, name: r.name, assetId: r.asset_id
  }));
  const { rows: idxRows } = await client.query(UNIQUE_INDEX_SQL);
  const uniqueCodeIndexes = idxRows.map(r => r.indexdef).filter(d => /code/i.test(d));
  const enrichedArchivedToBe = activeNodes.filter(r =>
    r.ext && typeof r.ext === 'object' && r.ext.technicalSpecification).length;
  const plan = buildMirrorPlan({
    activeNodes,
    relations,
    instruments,
    b1p02HydraulicNode,
    existingCodes: descendants.map(r => r.code)
  });
  return {
    roots: {
      B1P01: { id: rootB1.id, rowVersion: Number(rootB1.row_version), categoryId: rootB1.category_id },
      B1P02: { id: rootB2.id, rowVersion: Number(rootB2.row_version) }
    },
    archivedBefore: archivedCount,
    pmCount: pmRows[0] ? pmRows[0].total : 0,
    instrumentCount: instruments.length,
    uniqueCodeIndexes,
    enrichedActiveNodes: enrichedArchivedToBe,
    plan,
    totals: planTotals(plan)
  };
}

async function applyPlan(client, { expectedRootRowVersion = null } = {}) {
  const { v4: uuid } = require('uuid');
  await client.query('BEGIN');
  try {
    const root = await fetchRoot(client, TARGET_ROOT, { forUpdate: true });
    if (expectedRootRowVersion == null) {
      throw coded('ROOT_ROW_VERSION_REQUIRED', '--root-row-version <n> from the dry-run is required for --apply');
    }
    if (Number(root.row_version) !== Number(expectedRootRowVersion)) {
      throw coded('ROW_VERSION_MISMATCH',
        `${TARGET_ROOT} row_version is ${root.row_version}, expected ${expectedRootRowVersion}; re-run the dry-run and re-approve`);
    }
    const collected = await collectPlan(client);
    const plan = collected.plan;
    if (plan.conflicts.length) {
      throw coded('MIRROR_PLAN_CONFLICTS',
        plan.conflicts.map(c => `${c.code}: ${c.message}`).join(' | '));
    }

    let archived = 0;
    let archivedRenamed = 0;
    let created = 0;
    let remapped = 0;
    let instrumentsRemapped = 0;
    await client.query('SAVEPOINT mirror_work');
    try {
      if (plan.archives.length) {
        const { rowCount } = await client.query(ARCHIVE_SQL, [plan.archives.map(r => r.id)]);
        archived = rowCount || 0;
        if (archived !== plan.archives.length) {
          throw coded('ARCHIVE_COUNT_MISMATCH', `archived ${archived} of ${plan.archives.length} legacy nodes`);
        }
      }
      // assets.code is globally UNIQUE, so archived codes must be suffixed
      // before the mirror inserts below reuse the plain codes.
      if (plan.archivedRenames && plan.archivedRenames.length) {
        const { rowCount } = await client.query(ARCHIVED_CODE_RENAME_SQL, [
          ARCHIVED_CODE_SUFFIX, plan.archivedRenames.map(r => r.id)
        ]);
        archivedRenamed = rowCount || 0;
        if (archivedRenamed !== plan.archivedRenames.length) {
          throw coded('ARCHIVED_CODE_RENAME_MISMATCH',
            `renamed ${archivedRenamed} of ${plan.archivedRenames.length} archived codes`);
        }
      }

      const idByCode = new Map([[TARGET_ROOT, root.id]]);
      for (const node of plan.creates) {
        const parentId = idByCode.get(node.parentCode);
        if (!parentId) throw coded('PLAN_PARENT_UNRESOLVED', `${node.code}: parent not created first`);
        const { rows } = await client.query(INSERT_NODE_SQL, [
          uuid(), parentId, node.code, node.name, null, 'active', null, null, null, null,
          JSON.stringify(extForMirror(node)), root.category_id || null, node.sortOrder || 0
        ]);
        idByCode.set(node.code, rows[0].id);
        created += 1;
      }

      for (const remap of plan.remaps) {
        const targetId = idByCode.get(remap.toNodeCode);
        if (!targetId) throw coded('REMAP_TARGET_UNRESOLVED', `${remap.toNodeCode} not created`);
        const { rowCount } = await client.query(REMAP_SQL, [targetId, remap.fromNodeId, remap.itemId]);
        if (rowCount !== 1) {
          throw coded('REMAP_FAILED', `${remap.label}: expected 1 relation moved from ${remap.fromNodeCode}, got ${rowCount}`);
        }
        remapped += 1;
      }

      for (const remap of plan.instrumentRemaps || []) {
        const targetId = idByCode.get(remap.toNodeCode);
        if (!targetId) throw coded('INSTRUMENT_REMAP_TARGET_UNRESOLVED', `${remap.toNodeCode} not created`);
        const { rowCount } = await client.query(REMAP_INSTRUMENT_SQL, [targetId, remap.instrumentId, remap.fromNodeId]);
        if (rowCount !== 1) {
          throw coded('INSTRUMENT_REMAP_FAILED',
            `${remap.instrumentCode}: expected 1 instrument moved, got ${rowCount}`);
        }
        instrumentsRemapped += 1;
      }

      let renamed = 0;
      if (plan.rename && plan.rename.action) {
        const { rowCount } = await client.query(RENAME_SQL, [
          HYDRAULIC_SUBSYSTEM_NEW_NAME, plan.rename.action.id, HYDRAULIC_SUBSYSTEM_OLD_NAME
        ]);
        if (rowCount !== 1) throw coded('RENAME_FAILED', `${HYDRAULIC_SUBSYSTEM_CODE} rename matched ${rowCount} rows`);
        renamed = 1;
      }

      if (plan.creates.length) {
        await client.query(
          'UPDATE assets SET row_version=COALESCE(row_version,1)+1, updated_at=now() WHERE id=$1',
          [root.id]);
      }
      await client.query('RELEASE SAVEPOINT mirror_work');
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT mirror_work').catch(() => {});
      throw error;
    }

    const { rows: counted } = await client.query(ACTIVE_DESCENDANTS_SQL, [root.id]);
    const expectedActive = plan.state === 'already-applied' ? plan.targets.length : plan.creates.length;
    if (counted[0].total !== expectedActive) {
      throw coded('VERIFY_FAILED',
        `${TARGET_ROOT} active descendants after mirror: ${counted[0].total}, expected ${expectedActive}`);
    }
    if (plan.archives.length) {
      const { rows: orphans } = await client.query(ORPHAN_INSTRUMENTS_SQL, [plan.archives.map(r => r.id)]);
      if (orphans[0].total !== 0) {
        throw coded('VERIFY_FAILED',
          `${orphans[0].total} instrument(s) still attached to archived legacy nodes`);
      }
    }

    const summary = {
      rootRowVersionBefore: Number(root.row_version),
      archived, archivedRenamed, created, remapped, instrumentsRemapped, renamed,
      missingRelations: plan.missingRelations
    };
    await client.query(
      `INSERT INTO audit_x(id,t,u,uid,role,action,mod,entity,note,before,after)
       VALUES($1,now(),$2,$3,'system','b1p01-taxonomy-mirror','assets',$4,$5,$6::jsonb,$7::jsonb)`,
      [
        `b1p01-taxonomy-mirror-${Date.now()}`, 'system', 'system', TARGET_ROOT,
        'همسان‌سازی ساختار B1P01 با تاکسونومی B1P02 (۸۲ گره) + اصلاح نام زیرسیستم هیدرولیک در B1P02؛ درخت قدیم B1P01 آرشیو نرم شد (بدون حذف ردیف)',
        JSON.stringify({ rootRowVersion: summary.rootRowVersionBefore, state: plan.state }),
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
    console.error('Usage: node scripts/mirror-b1p01-taxonomy.js [--apply --backup <path> --root-row-version <n>]');
    process.exitCode = 1;
    return;
  }
  if (args.help) {
    console.log('Mirror B1P01 taxonomy to B1P02 (phase 1 base). Dry-run (read-only) unless --apply --backup <path> --root-row-version <n> is given.');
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
        const { plan, totals } = collected;
        console.log(`DRY-RUN taxonomy mirror: B1P01 rowVersion=${collected.roots.B1P01.rowVersion} B1P02 rowVersion=${collected.roots.B1P02.rowVersion}`);
        console.log(`  state: ${plan.state}; legacy nodes to archive: ${totals.archives}; mirror nodes to create: ${totals.creates}`);
        console.log(`  spare relations to remap: ${totals.remaps}${totals.missingRelations ? ` (missing: ${plan.missingRelations.join(', ')})` : ''}; instruments to remap: ${totals.instrumentRemaps}; archived codes to suffix (-old): ${totals.archivedRenames}`);
        console.log(`  B1P02.01 rename: ${plan.rename && plan.rename.action ? `${plan.rename.action.from} -> ${plan.rename.action.to}` : 'none (already renamed or unavailable)'}`);
        console.log(`  asset-level data kept: PM plans=${collected.pmCount}, instruments=${collected.instrumentCount}; enriched legacy nodes to archive (specs stay on archived rows): ${collected.enrichedActiveNodes}; already-archived before: ${collected.archivedBefore}`);
        if (collected.uniqueCodeIndexes.length) {
          console.log(`  UNIQUE code index(es) on assets: ${collected.uniqueCodeIndexes.join(' | ')}`);
        }
        for (const node of plan.creates) console.log(`    + ${node.code} [${node.kind}] ${node.name}`);
        for (const remap of plan.remaps) {
          console.log(`    ~ spare ${remap.label} (${remap.itemCode}) ${remap.fromNodeCode} -> ${remap.toNodeCode}`);
        }
        for (const remap of plan.instrumentRemaps || []) {
          console.log(`    ~ instrument ${remap.instrumentCode} -> ${remap.toNodeCode}`);
        }
        if (plan.archives.length) {
          console.log(`    archive sample: ${plan.archives.slice(0, 5).map(r => r.code).join(', ')}${plan.archives.length > 5 ? ` … (+${plan.archives.length - 5})` : ''}`);
        }
        for (const conflict of plan.conflicts) console.log(`  CONFLICT: ${conflict.code}: ${conflict.message}`);
        console.log('DRY-RUN complete: READ ONLY, no rows were written.');
      } finally {
        await client.query('ROLLBACK').catch(() => {});
      }
      return;
    }
    const summary = await applyPlan(client, { expectedRootRowVersion: args.rootRowVersion });
    console.log(`APPLIED taxonomy mirror: archived ${summary.archived} legacy nodes (${summary.archivedRenamed} codes suffixed), created ${summary.created} mirror nodes, remapped ${summary.remapped} spare relations, remapped ${summary.instrumentsRemapped} instruments, renamed ${summary.renamed} subsystem(s)`);
    console.log('VERIFY: re-run the dry-run (expect state already-applied, 0 creates/archives) and scripts/audit-injection-live.js --codes B1P01,B1P02.');
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error('B1P01 taxonomy mirror failed:', error.code || error.message || String(error));
    process.exitCode = 1;
  });
}

module.exports = {
  TARGET_ROOT, SOURCE_ROOT,
  HYDRAULIC_SUBSYSTEM_CODE, HYDRAULIC_SUBSYSTEM_OLD_NAME, HYDRAULIC_SUBSYSTEM_NEW_NAME,
  SPARE_REMAPS, INSTRUMENT_REMAPS_BY_CODE, ARCHIVED_CODE_SUFFIX, MIRROR_NOTE,
  buildTargetNodes, buildMirrorPlan, planTotals, normalizeDigits,
  collectPlan, applyPlan, parseArgs, extForMirror
};
