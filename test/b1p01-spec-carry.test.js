'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  CARRY_MARKER,
  SPEC_CARRY_MAP,
  usedLegacyCodes,
  provenanceTag,
  buildCarryPlan,
  planTotals,
  parseArgs
} = require('../scripts/carry-b1p01-specs');
const { NODE_ENRICHMENTS, MARKER: ENRICH_MARKER } = require('../scripts/enrich-b1p01-b1p02');
const { buildTargetNodes } = require('../scripts/mirror-b1p01-taxonomy');

const MIRROR_NOTE_TEXT = 'گره آینه‌ای تاکسونومی B1P02';

function archivedRow(code) {
  return {
    id: `arch-${code}`,
    code: `${code}-old`,
    name: `نام قدیمی ${code}`,
    deleted_at: '2026-12-26T00:00:00Z',
    row_version: 3,
    ext: {
      technicalSpecification: `SPEC-${code}`,
      structureNotes: `یادداشت اولیه\n${ENRICH_MARKER} NOTE-${code}`,
      ...(code === 'B1P01.03.02.01' ? { brand: 'Hydro-Tek' } : {}),
      ...(code === 'B1P01.03.07' ? { inventoryCodeCandidate: '503349' } : {})
    }
  };
}

function targetRow(code, extraExt = {}) {
  return {
    id: `mirror-${code}`,
    code,
    name: code,
    deleted_at: null,
    row_version: 1,
    ext: { nodeKind: 'x', structureNotes: MIRROR_NOTE_TEXT, ...extraExt }
  };
}

function fullMaps({ targetOverrides = {}, omitArchived = [], omitTargets = [] } = {}) {
  const archivedByCode = new Map();
  for (const code of usedLegacyCodes()) {
    if (!omitArchived.includes(code)) archivedByCode.set(code, archivedRow(code));
  }
  const targetsByCode = new Map();
  for (const target of SPEC_CARRY_MAP) {
    if (!omitTargets.includes(target.to)) {
      targetsByCode.set(target.to, targetRow(target.to, targetOverrides[target.to] || {}));
    }
  }
  return { archivedByCode, targetsByCode };
}

test('carry map covers exactly the 30 enriched legacy B1P01 codes, targets are mirror nodes', () => {
  const enriched = NODE_ENRICHMENTS.filter(n => n.root === 'B1P01').map(n => n.code).sort();
  assert.equal(enriched.length, 30);
  assert.deepEqual(usedLegacyCodes().slice().sort(), enriched);
  const taxonomy = new Set(buildTargetNodes().map(n => n.code));
  assert.equal(SPEC_CARRY_MAP.length, 24);
  const targets = SPEC_CARRY_MAP.map(t => t.to);
  assert.equal(new Set(targets).size, targets.length, 'no duplicate targets');
  for (const to of targets) assert.ok(taxonomy.has(to), `${to} exists in mirror taxonomy`);
  for (const target of SPEC_CARRY_MAP) {
    assert.ok(!target.to.endsWith('-old'));
    assert.ok(target.specFrom.startsWith('B1P01.'));
  }
});

test('planner fills empty specs, brands, inventory candidates and appends provenance notes', () => {
  const plan = buildCarryPlan(fullMaps());
  assert.deepEqual(plan.conflicts, []);
  assert.deepEqual(plan.missing, []);
  assert.equal(plan.actions.length, 24);

  const pump = plan.actions.find(a => a.code === 'B1P01.01.01');
  assert.equal(pump.patch.technicalSpecification, 'SPEC-B1P01.03.02.01');
  assert.equal(pump.patch.brand, 'Hydro-Tek');
  assert.ok(pump.patch.structureNotes.startsWith(MIRROR_NOTE_TEXT), 'mirror note preserved first');
  assert.ok(pump.patch.structureNotes.includes(provenanceTag('B1P01.03.02.01')));
  assert.ok(pump.patch.structureNotes.includes(provenanceTag('B1P01.03.04')), 'duplicate legacy pump note carried too');
  assert.ok(pump.patch.structureNotes.includes(`${ENRICH_MARKER} NOTE-B1P01.03.04`));
  assert.ok(!pump.patch.structureNotes.includes('یادداشت اولیه'), 'pre-enrichment note text is not duplicated');
  assert.ok(pump.patch.structureNotes.includes(CARRY_MARKER));

  const oil = plan.actions.find(a => a.code === 'B1P01.01.02.01');
  assert.equal(oil.patch.inventoryCodeCandidate, '503349');

  const totals = planTotals(plan);
  assert.equal(totals.targets, 24);
  assert.equal(totals.actions, 24);
  assert.equal(totals.alreadyApplied, false);
  // every notesFrom entry yields exactly one block on a fresh mirror tree
  const expectedBlocks = SPEC_CARRY_MAP.reduce((sum, t) => sum + t.notesFrom.length, 0);
  assert.equal(totals.noteBlocks, expectedBlocks);
});

test('includeSpec sources put the legacy spec inside the note block only', () => {
  const plan = buildCarryPlan(fullMaps());
  const powerpack = plan.actions.find(a => a.code === 'B1P01.01.02');
  assert.equal(powerpack.patch.technicalSpecification, 'SPEC-B1P01.03.02');
  assert.ok(powerpack.patch.structureNotes.includes(`مشخصات ثبت‌شده گره قدیمی: SPEC-B1P01.03.02.02`));
  const head = plan.actions.find(a => a.code === 'B1P01.04.01');
  assert.equal(head.patch.technicalSpecification, 'SPEC-B1P01.01.07');
  assert.ok(head.patch.structureNotes.includes('SPEC-B1P01.01.05.01'));
});

test('already-carried tree is a no-op (idempotent re-run)', () => {
  const maps = fullMaps();
  const first = buildCarryPlan(maps);
  for (const action of first.actions) {
    const row = maps.targetsByCode.get(action.code);
    row.ext = { ...row.ext, ...action.patch };
    row.row_version += 1;
  }
  const second = buildCarryPlan(maps);
  assert.deepEqual(second.actions, []);
  assert.deepEqual(second.conflicts, []);
  assert.equal(planTotals(second).alreadyApplied, true);
});

test('conflicting spec/brand/inventory on a mirror node aborts that target', () => {
  const plan = buildCarryPlan(fullMaps({
    targetOverrides: {
      'B1P01.01.04': { technicalSpecification: 'SPEC-OTHER' },
      'B1P01.01.02.01': { inventoryCodeCandidate: '999999' },
      'B1P01.01.01.01': { brand: 'OtherBrand' }
    }
  }));
  const conflictCodes = plan.conflicts.map(c => c.code).sort();
  assert.deepEqual(conflictCodes, ['B1P01.01.01.01', 'B1P01.01.02.01', 'B1P01.01.04']);
  assert.ok(!plan.actions.some(a => a.code === 'B1P01.01.04'));
  assert.equal(plan.actions.length, 21);
});

test('missing archived source or mirror target is reported, not guessed', () => {
  const plan = buildCarryPlan(fullMaps({
    omitArchived: ['B1P01.03.07'],
    omitTargets: ['B1P01.05.02']
  }));
  assert.ok(plan.missing.some(m => m.kind === 'source' && m.code === 'B1P01.03.07'));
  assert.ok(plan.missing.some(m => m.kind === 'target' && m.code === 'B1P01.05.02'));
  assert.ok(!plan.actions.some(a => a.code === 'B1P01.05.02'));
});

test('applyPlan counters are declared before BEGIN (regression guard)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'carry-b1p01-specs.js'), 'utf8');
  const beginAt = src.indexOf("await client.query('BEGIN')");
  assert.ok(beginAt > 0, 'BEGIN marker present');
  for (const name of ['nodesUpdated', 'specsFilled', 'noteBlocksAppended']) {
    const declaredAt = src.indexOf(`let ${name} = 0;`);
    assert.ok(declaredAt > 0 && declaredAt < beginAt, `${name} must be declared before BEGIN`);
  }
});

test('CLI args: apply requires backup path and numeric root row version', () => {
  assert.deepEqual(parseArgs([]), { apply: false, backup: null, rootRowVersion: null });
  const args = parseArgs(['--apply', '--backup', 'backups/x.dump', '--root-row-version', '18']);
  assert.equal(args.apply, true);
  assert.equal(args.backup, 'backups/x.dump');
  assert.equal(args.rootRowVersion, 18);
  assert.throws(() => parseArgs(['--root-row-version', 'abc']), /numeric value/);
  assert.throws(() => parseArgs(['--bogus']), /unknown argument/);
});
