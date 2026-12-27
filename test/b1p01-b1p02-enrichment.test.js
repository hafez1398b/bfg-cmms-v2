'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  MARKER, ROOTS, OIL_ITEM_CODE, ROOT_ENRICHMENTS, NODE_ENRICHMENTS, OIL_LINKS,
  INSTRUMENTS_CREATE, buildNodeActions, buildRootActions, buildInstrumentActions,
  planTotals, applyPlan, parseArgs
} = require('../scripts/enrich-b1p01-b1p02');

function blankNodesByCode() {
  const map = new Map();
  for (const target of NODE_ENRICHMENTS) {
    map.set(target.code, {
      id: `id-${target.code}`,
      code: target.code,
      name: target.renameFrom || `نام ${target.code}`,
      ext: {}
    });
  }
  return map;
}

function blankRootsByCode() {
  const wrongKeyParts = ['پمپ هیدرولیک ۲۷L/min (۵۰۱۳۵۰)', 'الکتروموتور ۴۰۵kW', 'پک هیدرولیک ۶۰L'];
  return new Map(Object.keys(ROOTS).map(code => [code, {
    id: ROOTS[code], code, name: code, row_version: code === 'B1P01' ? 16 : 3,
    ext: { keyParts: [...wrongKeyParts], masterNotes: '' }
  }]));
}

test('enrichment data integrity: unique targets, valid roots, instrument counts per calibration list', () => {
  const codes = NODE_ENRICHMENTS.map(t => t.code);
  assert.equal(new Set(codes).size, codes.length, 'node target codes unique');
  for (const target of NODE_ENRICHMENTS) assert.ok(ROOTS[target.root], `${target.code} root valid`);
  const instrumentCodes = INSTRUMENTS_CREATE.map(i => i.code);
  assert.equal(new Set(instrumentCodes).size, instrumentCodes.length, 'instrument codes unique');
  assert.equal(INSTRUMENTS_CREATE.filter(i => i.root === 'B1P01').length, 7, 'B1P01 creations: 2 PT100 + 5 digital');
  assert.equal(INSTRUMENTS_CREATE.filter(i => i.root === 'B1P02').length, 11, 'B1P02 creations: full calibration register');
  for (const instrument of INSTRUMENTS_CREATE) {
    assert.equal(instrument.periodDays, 365, `${instrument.code} yearly period`);
    assert.ok(codes.includes(instrument.attachCode), `${instrument.code} attaches to a targeted node ${instrument.attachCode}`);
  }
  assert.deepEqual(OIL_LINKS.map(l => l.nodeCode), ['B1P01.03.07', 'B1P02.01.02.01']);
  assert.equal(OIL_ITEM_CODE, '503349');
});

test('confirmed values are encoded with sources; wrong seed values are corrected, not asserted', () => {
  const byCode = new Map(NODE_ENRICHMENTS.map(t => [t.code, t]));
  assert.match(byCode.get('B1P01.03.02.01').renameFrom, /7\.5KW/);
  assert.match(byCode.get('B1P01.03.02.01').renameTo, /۵\.۵kW پلاک/);
  assert.match(byCode.get('B1P01.03.02.01').spec, /۲۷ لیتر بر دقیقه/);
  assert.match(byCode.get('B1P02.01.01.01').spec, /Hydro-Tek/);
  assert.match(byCode.get('B1P02.01.01.01').spec, /۵\.۵ kW/, 'nameplate power recorded');
  assert.match(byCode.get('B1P02.01.01.01').note, /نهایی تأیید کرد/, 'plate 5.5kW finally confirmed by user on 2026-12-26');
  assert.ok(!/تعارض/.test(byCode.get('B1P02.01.01.01').note), 'motor-power conflict resolved, no longer flagged');
  assert.match(byCode.get('B1P01.03.02.01').note, /نهایی تأیید کرد/, 'B1P01 hydraulic motor plate value finally confirmed');
  assert.ok(!/تعارض/.test(byCode.get('B1P01.03.02.01').note), 'B1P01 motor-power conflict resolved');
  assert.equal(byCode.get('B1P02.01.01.01').brand, 'Hydro-Tek');
  assert.match(byCode.get('B1P02.01.06').spec, /4WE 10 G-33\/CG24N9Z4/, 'directional valve plate model');
  assert.match(byCode.get('B1P01.03.02.04').spec, /SMP-08-25μ/, 'return filter plate model');
  assert.match(byCode.get('B1P02.01.08').spec, /SL115/, 'B1P02 cooler clamp from photo audit');
  assert.match(byCode.get('B1P01.03.02').spec, /DJC/, 'B1P01 cooler identified from photo audit');
  assert.match(byCode.get('B1P01.03.01.01').spec, /V4L/, 'accumulator volume stamped on shell');
  assert.match(byCode.get('B1P01.03.01.01').spec, /PS 350 bar/, 'accumulator working pressure from stamping');
  assert.match(byCode.get('B1P02.01.09').spec, /DN12/, 'installed hydraulic hose size from hose writing');
  assert.match(byCode.get('B1P01.03.01.04').note, /3\/4|۳\/۴/, 'B1P01 hose node-name size conflict flagged');
  assert.match(byCode.get('B1P01.01.06.01').spec, /۲۸٫۱/, 'DMP28 catalog displacement');
  assert.match(byCode.get('B1P01.01.06').spec, /۲۵۰ bar/, 'DMP catalog operating pressure');
  assert.equal(byCode.get('B1P01.01.06.01').invCandidate, '502579', 'polyol pump warehouse candidate from seed records');
  assert.match(byCode.get('B1P01.01.06.04').spec, /HSX1604282/, 'polyol pump motor type from nameplate');
  assert.match(byCode.get('B1P01.01.06.04').spec, /۱۵kW/, 'polyol pump motor power from nameplate');
  assert.match(byCode.get('B1P01.01.06.04').spec, /۱۴۶۰/, 'polyol pump motor rated speed from nameplate');
  assert.equal(byCode.get('B1P01.01.06.04').brand, 'Hyosung', 'polyol pump motor brand from nameplate');
  assert.match(byCode.get('B1P01.01.06.02').note, /2024-03-15/, 'seal failure history recorded');
  assert.match(byCode.get('B1P01.01.03').spec, /D-411B/, 'polyol filter catalog element reference');
  assert.match(byCode.get('B1P01.03.02.02').spec, /۷۰ لیتر/);
  assert.match(byCode.get('B1P02.01.02.01').spec, /ISO VG 68/);
  assert.match(byCode.get('B1P01.01.07').spec, /DHV1218-2K/);
  assert.match(byCode.get('B1P02.04.01').spec, /DHV1625-2K/);
  assert.match(byCode.get('B1P02.04.01').note, /MAMIX 12\/28-DV1218/, 'B1P02 model-name mismatch stays visible');
  assert.match(byCode.get('B1P01.01.06').note, /ردیف ۱۶/, '16-litre dosing row recorded in note');
  assert.ok(!NODE_ENRICHMENTS.some(t => /۷\.۵kW درست|22L\/min درست/.test(t.spec || '')));
});

test('buildNodeActions fills empty fields, renames the wrong pump name once, and is idempotent', () => {
  const nodes = blankNodesByCode();
  const first = buildNodeActions(nodes);
  assert.equal(first.missing.length, 0);
  assert.equal(first.conflicts.length, 0);
  assert.equal(first.actions.length, NODE_ENRICHMENTS.length, 'every target needs exactly one action on blank rows');
  const rename = first.actions.find(a => a.code === 'B1P01.03.02.01');
  assert.equal(rename.renameTo, 'پمپ هیدرولیک ۲۷L/min (۵.۵kW پلاک)');
  // Simulate applying the patches, then re-plan: must be a no-op.
  for (const action of first.actions) {
    const row = nodes.get(action.code);
    Object.assign(row.ext, action.patch);
    if (action.renameTo) row.name = action.renameTo;
  }
  const second = buildNodeActions(nodes);
  assert.equal(second.actions.length, 0, 'second planning pass is a no-op');
  assert.equal(second.conflicts.length, 0);
});

test('buildNodeActions never overwrites a different non-empty specification', () => {
  const nodes = blankNodesByCode();
  nodes.get('B1P01.03.02').ext.technicalSpecification = 'مقدار دیگری که از قبل در DB هست';
  const plan = buildNodeActions(nodes);
  assert.equal(plan.conflicts.length, 1);
  assert.equal(plan.conflicts[0].code, 'B1P01.03.02');
  assert.ok(!plan.actions.some(a => a.code === 'B1P01.03.02'), 'conflicting node produces no action');
});

test('buildNodeActions reports missing nodes and refuses unexpected renames', () => {
  const nodes = blankNodesByCode();
  nodes.delete('B1P02.01.01');
  nodes.get('B1P01.03.02.01').name = 'یک نام کاملاً متفاوت';
  const plan = buildNodeActions(nodes);
  assert.deepEqual(plan.missing, ['B1P02.01.01']);
  assert.ok(plan.conflicts.some(c => c.code === 'B1P01.03.02.01'));
});

test('root actions fix the wrong seed keyParts strings and append master notes once', () => {
  const roots = blankRootsByCode();
  const first = buildRootActions(roots);
  assert.equal(first.actions.length, 2);
  for (const action of first.actions) {
    assert.ok(action.patch.keyParts.includes('پک هیدرولیک ۷۰L'));
    assert.ok(action.patch.keyParts.includes('الکتروموتور ۵.۵kW (پلاک Hydro-Tek)'));
    assert.ok(!action.patch.keyParts.some(v => /۶۰L|۴۰۵kW/.test(v)));
    assert.match(action.patch.masterNotes, new RegExp(MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    Object.assign(roots.get(action.root).ext, action.patch);
  }
  const second = buildRootActions(roots);
  assert.equal(second.actions.length, 0, 'root enrichment is idempotent');
});

test('instrument actions skip existing codes and only fill null periods', () => {
  const existing = new Map([
    ['FC-027', { code: 'FC-027', period_days: 365 }],
    ['CAL-B1P01.02.01.01', { code: 'CAL-B1P01.02.01.01', period_days: null }],
    ['CAL-B1P01.05.02.01', { code: 'CAL-B1P01.05.02.01', period_days: 180 }]
  ]);
  const plan = buildInstrumentActions(existing);
  assert.ok(!plan.creates.some(i => i.code === 'FC-027'), 'existing FC-027 is not recreated');
  assert.equal(plan.creates.length, INSTRUMENTS_CREATE.length - 1);
  assert.deepEqual(plan.periodUpdates, ['CAL-B1P01.02.01.01'], 'only the null period is filled');
});

test('parseArgs: dry-run by default, backup gate only for --apply', () => {
  assert.deepEqual(parseArgs([]), { apply: false, backup: null });
  assert.deepEqual(parseArgs(['--apply', '--backup', 'backups/x.dump']), { apply: true, backup: 'backups/x.dump' });
  assert.throws(() => parseArgs(['--bogus']), /unknown argument/);
  assert.throws(() => parseArgs(['--backup']), /BACKUP_REQUIRED|--backup needs/);
});

function mockClient({ omitNode = null, conflictSpec = null } = {}) {
  const calls = [];
  const roots = blankRootsByCode();
  const nodes = blankNodesByCode();
  if (omitNode) nodes.delete(omitNode);
  if (conflictSpec) nodes.get(conflictSpec).ext.technicalSpecification = 'مقدار متعارض از پیش موجود';
  const existingInstruments = new Map([
    ['CAL-B1P01.02.01.01', { code: 'CAL-B1P01.02.01.01', period_days: null }],
    ['CAL-B1P01.02.01.02', { code: 'CAL-B1P01.02.01.02', period_days: null }],
    ['CAL-B1P01.05.02.01', { code: 'CAL-B1P01.05.02.01', period_days: null }],
    ['CAL-B1P01.05.02.02', { code: 'CAL-B1P01.05.02.02', period_days: null }]
  ]);
  return {
    calls,
    async query(text, params = []) {
      calls.push({ text, params });
      if (/^(BEGIN|COMMIT|ROLLBACK)/.test(text)) return { rows: [] };
      if (text.includes('INSERT INTO audit_x')) return { rows: [] };
      if (text.includes('upper(code)=upper($1)')) {
        const row = roots.get(params[0]);
        return { rows: row ? [{ ...row }] : [] };
      }
      if (text.includes('FROM instruments WHERE code = ANY')) {
        return { rows: [...existingInstruments.values()].filter(r => params[0].includes(r.code)) };
      }
      if (text.includes('INTO instruments')) return { rows: [{ id: params[0], code: params[1] }] };
      if (text.includes('UPDATE instruments SET period_days')) return { rows: [{ code: params[0] }] };
      if (text.includes('FROM items WHERE code=$1')) {
        return { rows: [{ id: 'item-oil', code: '503349', name: 'روغن هیدرولیک' }] };
      }
      if (text.includes('INTO asset_spare_parts')) return { rows: [{ asset_id: params[0] }] };
      if (text.includes('UPDATE assets SET')) return { rows: [{ id: params[2], code: 'x', row_version: params[3] + 1 }] };
      if (text.includes('WHERE code=$1')) {
        const row = nodes.get(params[0]);
        return { rows: row ? [{ ...row, ext: { ...row.ext } }] : [] };
      }
      throw new Error(`mockClient: unhandled SQL: ${text.slice(0, 80)}`);
    }
  };
}

test('applyPlan (mocked): one transaction updates nodes/roots, creates instruments, links oil once', async () => {
  const client = mockClient();
  const summary = await applyPlan(client);
  assert.equal(summary.instrumentsCreated, INSTRUMENTS_CREATE.length);
  assert.equal(summary.periodsUpdated, 4);
  assert.equal(summary.oilLinksCreated, 2);
  assert.equal(summary.nodesUpdated, 2 + NODE_ENRICHMENTS.length, 'two roots + every node target');
  assert.ok(client.calls.some(c => /^COMMIT/.test(c.text)));
  assert.ok(client.calls.some(c => c.text.includes('INSERT INTO audit_x')));
  assert.equal(client.calls.filter(c => c.text.includes('INTO instruments')).length, INSTRUMENTS_CREATE.length);
  assert.equal(client.calls.filter(c => c.text.includes('INTO asset_spare_parts')).length, 2);
});

test('applyPlan aborts and rolls back when a target node is missing on the live DB', async () => {
  const client = mockClient({ omitNode: 'B1P02.01.02.01' });
  await assert.rejects(() => applyPlan(client), err => err.code === 'TARGET_NODE_MISSING');
  assert.ok(client.calls.some(c => /^ROLLBACK/.test(c.text)));
  assert.ok(!client.calls.some(c => c.text.includes('UPDATE assets SET')), 'no writes before abort');
});

test('applyPlan aborts and rolls back on a conflicting existing specification', async () => {
  const client = mockClient({ conflictSpec: 'B1P01.03.02' });
  await assert.rejects(() => applyPlan(client), err => err.code === 'ENRICHMENT_CONFLICT');
  assert.ok(client.calls.some(c => /^ROLLBACK/.test(c.text)));
  assert.ok(!client.calls.some(c => c.text.includes('UPDATE assets SET')), 'no writes before abort');
});

test('planTotals reports the full scope', () => {
  const totals = planTotals({
    nodePlan: buildNodeActions(blankNodesByCode()),
    rootPlan: buildRootActions(blankRootsByCode()),
    instrumentPlan: buildInstrumentActions(new Map())
  });
  assert.equal(totals.instrumentCreates, 18);
  assert.equal(totals.oilLinks, 2);
  assert.equal(totals.conflicts, 0);
  assert.equal(totals.missingNodes, 0);
  assert.ok(totals.nodeTargets >= 35, 'broad node coverage');
  void ROOT_ENRICHMENTS;
});
