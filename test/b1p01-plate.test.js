'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  MARKER,
  PLATE,
  buildPlateActions,
  planTotals,
  parseArgs
} = require('../scripts/record-b1p01-plate');

function liveRoot(overrides = {}) {
  return {
    id: 'b1-eq-p01',
    code: 'B1P01',
    maker: 'DUT Korea',
    model: 'MAMIX 12/28',
    serial: null,
    year: '۱۳۹۴',
    row_version: 18,
    ext: {
      capacity: '۹۰۰ گرم/ثانیه',
      masterNotes: '[تکمیل دقیق 2026-12-25] یادداشت قبلی enrichment'
    },
    ...overrides
  };
}

test('fresh root: serial filled from plate, notes appended, capacity mismatch flagged not overwritten', () => {
  const plan = buildPlateActions(liveRoot());
  assert.deepEqual(plan.conflicts, []);
  assert.equal(plan.patch.serial, PLATE.serial);
  assert.equal(plan.patch.maker, undefined, 'maker already DUT Korea — untouched');
  assert.equal(plan.patch.year, undefined, 'year ۱۳۹۴ kept (consistent with plate 2015)');
  assert.deepEqual(plan.extPatch.manufacturerPlate, { ...PLATE });
  assert.equal(plan.extPatch.capacity, undefined, 'recorded capacity kept');
  assert.ok(plan.flags.some(f => f.startsWith('capacity:')), 'capacity discrepancy flagged');
  assert.ok(plan.flags.some(f => f.startsWith('year:')), 'year corroboration flagged');
  assert.ok(plan.extPatch.masterNotes.startsWith('[تکمیل دقیق 2026-12-25]'), 'existing masterNotes preserved first');
  assert.ok(plan.extPatch.masterNotes.includes(MARKER));
  assert.ok(plan.extPatch.masterNotes.includes(PLATE.serial));
  assert.ok(plan.extPatch.masterNotes.includes('35 Kg/Min'));
  assert.ok(plan.extPatch.masterNotes.includes('۹۰۰ گرم/ثانیه'), 'old capacity quoted in the flag note for audit trail');
  const totals = planTotals(plan);
  assert.equal(totals.alreadyApplied, false);
  assert.equal(totals.actions, 1);
});

test('already-recorded plate is a no-op (idempotent re-run)', () => {
  const root = liveRoot({
    serial: PLATE.serial,
    ext: {
      capacity: '۹۰۰ گرم/ثانیه',
      manufacturerPlate: { ...PLATE },
      masterNotes: `[تکمیل دقیق 2026-12-25] x\n${MARKER} خوانش مستقیم پلاک…`
    }
  });
  const plan = buildPlateActions(root);
  assert.deepEqual(plan.conflicts, []);
  assert.equal(planTotals(plan).alreadyApplied, true);
  assert.deepEqual(Object.keys(plan.patch), []);
  assert.deepEqual(Object.keys(plan.extPatch), []);
});

test('blocking conflicts: different live serial or different existing plate record', () => {
  const wrongSerial = buildPlateActions(liveRoot({ serial: 'OTHER-123' }));
  assert.ok(wrongSerial.conflicts.some(c => c.startsWith('serial:')));

  const wrongPlate = buildPlateActions(liveRoot({
    serial: PLATE.serial,
    ext: { capacity: '۹۰۰ گرم/ثانیه', manufacturerPlate: { ...PLATE, serial: 'OTHER-9' }, masterNotes: MARKER }
  }));
  assert.ok(wrongPlate.conflicts.some(c => c.startsWith('ext.manufacturerPlate:')));

  const wrongMaker = buildPlateActions(liveRoot({ maker: 'Someone Else' }));
  assert.ok(wrongMaker.conflicts.some(c => c.startsWith('maker:')));
});

test('empty capacity/year are filled from the plate', () => {
  const plan = buildPlateActions(liveRoot({
    year: null,
    ext: { masterNotes: '' }
  }));
  assert.equal(plan.patch.year, '2015');
  assert.equal(plan.extPatch.capacity, '35 Kg/Min');
  assert.ok(!plan.flags.some(f => f.startsWith('capacity:')));
  assert.ok(plan.extPatch.masterNotes.includes('در ext.capacity ثبت شد'));
});

test('applyPlan counter is declared before BEGIN (regression guard)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'record-b1p01-plate.js'), 'utf8');
  const beginAt = src.indexOf("await client.query('BEGIN')");
  assert.ok(beginAt > 0, 'BEGIN marker present');
  const declaredAt = src.indexOf('let updated = 0;');
  assert.ok(declaredAt > 0 && declaredAt < beginAt, 'updated must be declared before BEGIN');
});

test('CLI args: apply requires backup path and numeric root row version', () => {
  assert.deepEqual(parseArgs([]), { apply: false, backup: null, rootRowVersion: null });
  const args = parseArgs(['--apply', '--backup', 'backups/x.dump', '--root-row-version', '18']);
  assert.equal(args.apply, true);
  assert.equal(args.rootRowVersion, 18);
  assert.throws(() => parseArgs(['--root-row-version', 'abc']), /numeric value/);
  assert.throws(() => parseArgs(['--bogus']), /unknown argument/);
});
