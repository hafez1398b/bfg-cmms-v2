'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  HYDRAULIC_SUBSYSTEM_OLD_NAME,
  HYDRAULIC_SUBSYSTEM_NEW_NAME,
  buildTargetNodes,
  buildMirrorPlan,
  planTotals,
  normalizeDigits,
  parseArgs,
  extForMirror
} = require('../scripts/mirror-b1p01-taxonomy');
const { buildPlan } = require('../scripts/apply-b1p02-structure');

const legacyNodes = [
  { id: 'old-sub-01', code: 'B1P01.01', name: 'سیستم انتقال و دوزینگ مواد' },
  { id: 'old-tank-polyol', code: 'B1P01.01.01', name: 'مخزن پلیول' },
  { id: 'old-hyd', code: 'B1P01.03', name: 'سیستم هیدرولیک' },
  { id: 'old-oil', code: 'B1P01.03.07', name: 'روغن هیدرولیک' },
  { id: 'old-pump', code: 'B1P01.03.04', name: 'پمپ هیدرولیک' },
  { id: 'old-acc4', code: 'B1P01.03.01.01', name: 'آکومولاتور 4لیتری' },
  { id: 'old-acc2', code: 'B1P01.03.01.02', name: 'آکومولاتور 2لیتری' },
  { id: 'old-motor-sub', code: 'B1P01.08', name: 'موتور و گیربکس' }
];

const legacyRelations = [
  { assetId: 'b1-eq-p01', nodeCode: 'B1P01', itemId: 'item-head', itemCode: '502915' },
  { assetId: 'old-oil', nodeCode: 'B1P01.03.07', itemId: 'item-oil', itemCode: '503349' },
  { assetId: 'old-pump', nodeCode: 'B1P01.03.04', itemId: 'item-pump', itemCode: '۵۰۱۳۵۰' },
  { assetId: 'old-acc4', nodeCode: 'B1P01.03.01.01', itemId: 'item-acc4', itemCode: '۵۴۲۵۰۴' },
  { assetId: 'old-acc2', nodeCode: 'B1P01.03.01.02', itemId: 'item-acc2', itemCode: '۵۴۲۵۰۵' }
];

const oldHydraulicNode = { id: 'b1p02-sub-hyd', name: HYDRAULIC_SUBSYSTEM_OLD_NAME };

const legacyInstruments = [
  { id: 'ins-1', code: 'CAL-B1P01.02.01.01', name: 'PT100 پنج‌سانت', assetId: 'old-pt100' },
  { id: 'ins-2', code: 'CAL-B1P01.02.01.02', name: 'PT100 سی‌سانت', assetId: 'old-pt100' },
  { id: 'ins-3', code: 'FC-008', name: 'PT100 تکمیلی', assetId: 'old-pt100' },
  { id: 'ins-4', code: 'FC-009', name: 'PT100 تکمیلی', assetId: 'old-pt100' },
  { id: 'ins-5', code: 'CAL-B1P01.01.09.01', name: 'ترانسمیتر', assetId: 'old-flow' },
  { id: 'ins-6', code: 'CAL-B1P01.05.02.01', name: 'گیج', assetId: 'old-gauges' },
  { id: 'ins-7', code: 'CAL-B1P01.05.02.02', name: 'ترانسمیتر', assetId: 'old-gauges' },
  { id: 'ins-8', code: 'FC-027', name: 'فشارسنج MDI', assetId: 'old-gauges' },
  { id: 'ins-9', code: 'FC-028', name: 'فشارسنج Poly', assetId: 'old-gauges' },
  { id: 'ins-10', code: 'FC-029', name: 'فشارسنج ISO', assetId: 'old-gauges' },
  { id: 'ins-11', code: 'FC-030', name: 'فشارسنج بالا', assetId: 'old-gauges' },
  { id: 'ins-12', code: 'FC-031', name: 'فشارسنج بالا', assetId: 'old-gauges' },
  { id: 'ins-13', code: 'CAL-B1P01.04.02.02', name: 'گیج فشار', assetId: 'old-air' }
];

test('target nodes mirror B1P02 exactly except the hydraulic subsystem rename', () => {
  const targets = buildTargetNodes();
  assert.equal(targets.length, 82);
  assert.ok(targets.every(n => n.code.startsWith('B1P01.')));
  const source = buildPlan().nodes;
  const sourceBySuffix = new Map(source.map(n => [n.code.replace(/^B1P02\./, ''), n]));
  for (const node of targets) {
    const suffix = node.code.replace(/^B1P01\./, '');
    const expectedName = node.code === 'B1P01.01' ? HYDRAULIC_SUBSYSTEM_NEW_NAME : sourceBySuffix.get(suffix).name;
    assert.equal(node.name, expectedName, `${node.code} name mirrors B1P02`);
    assert.equal(node.kind, sourceBySuffix.get(suffix).kind, `${node.code} kind mirrors B1P02`);
  }
  const codes = new Set(targets.map(n => n.code));
  for (const node of targets) {
    assert.ok(node.parentCode === 'B1P01' || codes.has(node.parentCode), `${node.code} parent exists`);
  }
  const oil = targets.find(n => n.code === 'B1P01.01.02.01');
  assert.equal(extForMirror(oil).inventoryCodeCandidate, '503349');
  assert.ok(!/۴٫۵/.test(extForMirror(oil).structureNotes), 'superseded B1P02-era notes are not carried into the mirror');
});

test('full plan archives legacy, creates the mirror, remaps spares and renames B1P02.01', () => {
  const plan = buildMirrorPlan({
    activeNodes: legacyNodes, relations: legacyRelations,
    instruments: legacyInstruments, b1p02HydraulicNode: oldHydraulicNode
  });
  assert.equal(plan.state, 'full');
  assert.equal(plan.creates.length, 82);
  assert.equal(plan.archives.length, legacyNodes.length);
  assert.deepEqual(plan.remaps.map(r => r.toNodeCode),
    ['B1P01.01.02.01', 'B1P01.01.01', 'B1P01.01.04', 'B1P01.01.05']);
  assert.deepEqual(plan.missingRelations, []);
  assert.equal(plan.rename.action.to, HYDRAULIC_SUBSYSTEM_NEW_NAME);
  assert.deepEqual(plan.conflicts, []);
  // Archived codes must be suffixed: assets.code is globally UNIQUE.
  assert.equal(plan.archivedRenames.length, legacyNodes.length);
  assert.ok(plan.archivedRenames.every(r => r.toCode === `${r.fromCode}-old`));
  // Instruments attached to legacy nodes move by explicit per-code mapping.
  assert.equal(plan.instrumentRemaps.length, 13);
  assert.equal(plan.instrumentRemaps.find(r => r.instrumentCode === 'CAL-B1P01.01.09.01').toNodeCode, 'B1P01.08.01');
  assert.equal(plan.instrumentRemaps.find(r => r.instrumentCode === 'FC-027').toNodeCode, 'B1P01.03.06');
  assert.equal(plan.instrumentRemaps.find(r => r.instrumentCode === 'FC-008').toNodeCode, 'B1P01.03.01.03');
  const totals = planTotals(plan);
  assert.equal(totals.creates, 82);
  assert.equal(totals.remaps, 4);
  assert.equal(totals.instrumentRemaps, 13);
  assert.equal(totals.renamePending, true);
});

test('archived code suffix collision and unmapped instrument attachment conflict', () => {
  const colliding = buildMirrorPlan({
    activeNodes: legacyNodes,
    relations: legacyRelations,
    instruments: legacyInstruments,
    b1p02HydraulicNode: oldHydraulicNode,
    existingCodes: [...legacyNodes.map(n => n.code), 'B1P01.01-old']
  });
  assert.ok(colliding.conflicts.some(c => c.code === 'ARCHIVED_CODE_SUFFIX_COLLISION'));

  const unmapped = buildMirrorPlan({
    activeNodes: legacyNodes,
    relations: legacyRelations,
    instruments: [...legacyInstruments, { id: 'ins-x', code: 'XX-UNKNOWN', name: '؟', assetId: 'old-x' }],
    b1p02HydraulicNode: oldHydraulicNode
  });
  assert.ok(unmapped.conflicts.some(c => c.code === 'INSTRUMENT_ATTACHMENT_UNMAPPED'));
});

test('already-applied state is a no-op (idempotent re-run)', () => {
  const targets = buildTargetNodes();
  const activeNodes = targets.map(n => ({ id: `new-${n.code}`, code: n.code, name: n.name }));
  const plan = buildMirrorPlan({
    activeNodes,
    relations: [],
    instruments: [{ id: 'ins-m', code: 'FC-008', name: 'PT100', assetId: 'new-B1P01.03.01.03' }],
    b1p02HydraulicNode: { id: 'b1p02-sub-hyd', name: HYDRAULIC_SUBSYSTEM_NEW_NAME }
  });
  assert.equal(plan.state, 'already-applied');
  assert.equal(plan.creates.length, 0);
  assert.equal(plan.archives.length, 0);
  assert.equal(plan.rename.already, true);
  assert.deepEqual(plan.conflicts, []);
});

test('partial mirror state conflicts instead of guessing', () => {
  const targets = buildTargetNodes().slice(0, 3);
  const activeNodes = [
    ...targets.map(n => ({ id: `new-${n.code}`, code: n.code, name: n.name })),
    legacyNodes[0]
  ];
  const plan = buildMirrorPlan({ activeNodes, relations: [], b1p02HydraulicNode: oldHydraulicNode });
  assert.equal(plan.state, 'partial');
  assert.ok(plan.conflicts.some(c => c.code === 'PARTIAL_MIRROR_STATE'));
});

test('unmapped node-attached spare relations conflict; missing expected ones are reported', () => {
  const withExtra = buildMirrorPlan({
    activeNodes: legacyNodes,
    relations: [...legacyRelations, { assetId: 'x', nodeCode: 'B1P01.05.02', itemId: 'i9', itemCode: '999999' }],
    b1p02HydraulicNode: oldHydraulicNode
  });
  assert.ok(withExtra.conflicts.some(c => c.code === 'NODE_ATTACHED_SPARE_UNMAPPED'));

  const withoutOil = buildMirrorPlan({
    activeNodes: legacyNodes,
    relations: legacyRelations.filter(r => r.itemCode !== '503349'),
    b1p02HydraulicNode: oldHydraulicNode
  });
  assert.deepEqual(withoutOil.missingRelations, ['روغن هیدرولیک']);
  assert.equal(withoutOil.remaps.length, 3);
  assert.deepEqual(withoutOil.conflicts, []);
});

test('B1P02 hydraulic rename guards: unexpected name and missing node conflict', () => {
  const unexpected = buildMirrorPlan({
    activeNodes: legacyNodes, relations: legacyRelations,
    b1p02HydraulicNode: { id: 'x', name: 'نام دیگری' }
  });
  assert.ok(unexpected.conflicts.some(c => c.code === 'B1P02_HYDRAULIC_NAME_UNEXPECTED'));
  const missing = buildMirrorPlan({ activeNodes: legacyNodes, relations: legacyRelations, b1p02HydraulicNode: null });
  assert.ok(missing.conflicts.some(c => c.code === 'B1P02_HYDRAULIC_NODE_MISSING'));
});

test('digit normalization handles Persian and Arabic item codes', () => {
  assert.equal(normalizeDigits('۵۰۱۳۵۰'), '501350');
  assert.equal(normalizeDigits('٥٠١٣٥٠'), '501350');
  assert.equal(normalizeDigits('503349'), '503349');
});

test('applyPlan summary counters are declared outside the savepoint block (regression)', () => {
  // The first Preview --apply failed with "renamed is not defined": the
  // counter was declared inside the SAVEPOINT try block but read afterwards
  // for the summary. The transaction rolled back safely; keep the guard.
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'mirror-b1p01-taxonomy.js'), 'utf8');
  const savepointAt = src.indexOf("SAVEPOINT mirror_work");
  assert.ok(savepointAt > 0, 'savepoint marker present');
  for (const name of ['archived', 'archivedRenamed', 'created', 'remapped', 'instrumentsRemapped', 'renamed']) {
    const declaredAt = src.indexOf(`let ${name} = 0;`);
    assert.ok(declaredAt > 0 && declaredAt < savepointAt, `${name} must be declared before the savepoint block`);
  }
});

test('CLI args: apply requires backup path and numeric root row version', () => {
  assert.deepEqual(parseArgs([]), { apply: false, backup: null, rootRowVersion: null });
  const args = parseArgs(['--apply', '--backup', 'backups/x.dump', '--root-row-version', '17']);
  assert.equal(args.apply, true);
  assert.equal(args.backup, 'backups/x.dump');
  assert.equal(args.rootRowVersion, 17);
  assert.throws(() => parseArgs(['--root-row-version', 'abc']), /numeric value/);
  assert.throws(() => parseArgs(['--bogus']), /unknown argument/);
});
