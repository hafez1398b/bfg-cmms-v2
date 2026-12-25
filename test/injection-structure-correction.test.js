'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const correction = require('../scripts/correct-injection-structure.js');

const seed = JSON.parse(fs.readFileSync(
  path.join(__dirname, '..', 'public/data/besepar1.seed.json'), 'utf8'));

function seedRoot(code) {
  const equipment = seed.equipment.find(item => item.code === code);
  assert.ok(equipment, `seed equipment ${code} must exist`);
  return {
    id: equipment.id, code: equipment.code, name: equipment.name,
    category_id: 'cat-production', ext: { keyParts: equipment.keyParts || [] }
  };
}

test('injection plan covers every recorded key part of B1P01 and B1P02 exactly once', () => {
  for (const code of ['B1P01', 'B1P02']) {
    const row = seedRoot(code);
    const plan = correction.buildPlan(row);
    const planned = plan.subsystems.flatMap(sub => sub.components.map(comp => comp.keyPartText)).sort();
    assert.deepEqual(planned, [...row.ext.keyParts].sort(), `${code} coverage must be exact`);
    assert.equal(plan.subsystems.some(sub => sub.key === 'GEN'), false, `${code} must not need the fallback subsystem`);
    const codes = plan.subsystems.flatMap(sub => [sub.code, ...sub.components.map(comp => comp.code)]);
    assert.equal(new Set(codes).size, codes.length, `${code} codes must be unique`);
    for (const sub of plan.subsystems) {
      assert.equal(sub.kind, 'subsystem');
      assert.equal(sub.parentCode, code);
      sub.components.forEach((comp, index) => {
        assert.equal(comp.kind, 'main-component');
        assert.equal(comp.parentCode, sub.code);
        assert.equal(comp.code, `${sub.code}-${String(index + 1).padStart(2, '0')}`);
      });
    }
  }
});

test('injection grouping splits B1P01 into hydraulic/dosing/pneumatic/electrical with real counts', () => {
  const plan = correction.buildPlan(seedRoot('B1P01'));
  const byKey = Object.fromEntries(plan.subsystems.map(sub => [sub.key, sub.components.length]));
  assert.deepEqual(byKey, { HYD: 7, INJ: 6, PNE: 2, ELT: 10 });
  const plan2 = correction.buildPlan(seedRoot('B1P02'));
  assert.deepEqual(Object.fromEntries(plan2.subsystems.map(sub => [sub.key, sub.components.length])),
    { HYD: 4, INJ: 5, PNE: 1, ELT: 3 });
});

test('key-part parsing extracts ASCII part numbers and keeps the original text', () => {
  assert.deepEqual(correction.parseKeyPart('پمپ هیدرولیک ۲۷L/min (۵۰۱۳۵۰)'), {
    keyPartText: 'پمپ هیدرولیک ۲۷L/min (۵۰۱۳۵۰)', name: 'پمپ هیدرولیک ۲۷L/min', partNumber: '501350'
  });
  assert.equal(correction.parseKeyPart('اکچویتور ۵۴۲۵۰۸').partNumber, '542508');
  assert.equal(correction.parseKeyPart('اکچویتور ۵۴۲۵۰۸').name, 'اکچویتور');
  assert.equal(correction.parseKeyPart('هد تزریق ۵۰۰g/s (۵۰۲۹۱۴)').partNumber, '502914');
  // The injection head and the DHV1625 head share a part number in the real
  // data; identity must come from the sequential code, never the part number.
  const plan = correction.buildPlan(seedRoot('B1P01'));
  const shared = plan.subsystems.flatMap(s => s.components).filter(c => c.partNumber === '502914');
  assert.equal(shared.length, 2);
  assert.notEqual(shared[0].code, shared[1].code);
});

test('plan refuses equipment without recorded key parts instead of inventing a structure', () => {
  const hasCode = code => error => error && error.code === code;
  assert.throws(
    () => correction.buildPlan({ id: 'x', code: 'B1P99', name: 'x', ext: { keyParts: [] } }),
    hasCode('KEYPARTS_EMPTY'));
  assert.throws(
    () => correction.buildPlan({ id: 'x', code: 'B1P99', name: 'x', ext: {} }),
    hasCode('KEYPARTS_EMPTY'));
});

// Minimal in-memory executor for exactly the statements applyCorrection
// issues. It records every call so idempotency and rollback are provable.
function fakeClient(initialRows = []) {
  const assets = new Map(initialRows.map(row => [row.id, { ...row }]));
  const audits = [];
  const calls = [];
  return {
    assets, audits, calls,
    async query(sql, params = []) {
      calls.push({ sql: String(sql).trim().slice(0, 60), params });
      const text = String(sql);
      if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(text)) return { rows: [] };
      if (text.includes("to_regclass('public.audit_x')")) return { rows: [{ audit_x: 'audit_x' }] };
      if (text.includes('FROM assets WHERE code=$1')) {
        const found = [...assets.values()].filter(row => row.code === params[0]);
        return { rows: found };
      }
      if (text.includes('WHERE parent=$1')) {
        const children = [...assets.values()]
          .filter(row => String(row.parent) === String(params[0]) && !row.deleted_at)
          .map(row => ({ code: row.code }));
        return { rows: children };
      }
      if (text.includes('INSERT INTO assets')) {
        const [id, parent, code, name, cls, status, , , , , ext, categoryId, sortOrder] =
          params;
        const row = {
          id, parent, code, name, cls, status, ext: JSON.parse(ext),
          category_id: categoryId, sort_order: sortOrder, row_version: 1, deleted_at: null
        };
        assets.set(id, row);
        return { rows: [{ id, code, parent, row_version: 1 }] };
      }
      if (text.includes('UPDATE assets SET row_version')) {
        const row = assets.get(params[0]);
        if (row) row.row_version += 1;
        return { rows: [] };
      }
      if (text.includes('INSERT INTO audit_x')) {
        audits.push(params);
        return { rows: [] };
      }
      throw new Error(`unexpected SQL in fake client: ${text.slice(0, 80)}`);
    }
  };
}

function rootsFor(codes) {
  return codes.map(code => {
    const row = seedRoot(code);
    return { row, plan: correction.buildPlan(row) };
  });
}

test('applyCorrection creates the full tree once and is a no-op on the second run', async () => {
  const roots = rootsFor(['B1P01', 'B1P02']);
  const client = fakeClient(roots.map(({ row }) => ({ ...row, parent: 'category-1', row_version: 4, deleted_at: null })));

  const first = await correction.applyCorrection(client, roots);
  assert.deepEqual(first.map(r => [r.subsystemsCreated, r.componentsCreated]),
    [[4, 25], [4, 13]]);
  assert.equal(client.assets.size, 2 + (4 + 25) + (4 + 13));
  assert.equal(client.audits.length, 2);

  // Every component hangs under its own machine's subsystem; no cross-links.
  const byCode = new Map([...client.assets.values()].map(row => [row.code, row]));
  for (const { plan } of roots) {
    for (const sub of plan.subsystems) {
      assert.equal(byCode.get(sub.code).parent, plan.rootId);
      assert.equal(byCode.get(sub.code).ext.structureKind, 'subsystem');
      for (const comp of sub.components) {
        const node = byCode.get(comp.code);
        assert.equal(node.parent, byCode.get(sub.code).id);
        assert.equal(node.ext.structureKind, 'main-component');
        assert.equal(node.ext.keyPartText, comp.keyPartText);
        if (comp.partNumber) assert.equal(node.ext.partNumber, comp.partNumber);
      }
    }
  }

  const sizeAfterFirst = client.assets.size;
  const second = await correction.applyCorrection(client, rootsFor(['B1P01', 'B1P02']));
  assert.deepEqual(second.map(r => [r.subsystemsCreated, r.componentsCreated, r.subsystemsReused, r.componentsReused]),
    [[0, 0, 4, 25], [0, 0, 4, 13]]);
  assert.equal(client.assets.size, sizeAfterFirst, 'second run must create nothing');
});

test('applyCorrection fails closed and rolls back when a code exists under another parent', async () => {
  const roots = rootsFor(['B1P01']);
  const conflict = {
    id: 'conflict-1', parent: 'someone-else', code: 'B1P01-HYD', name: 'pre-existing',
    ext: { nodeKind: 'subsystem', structureKind: 'subsystem' }, row_version: 1, deleted_at: null
  };
  const client = fakeClient([
    { ...roots[0].row, parent: 'category-1', row_version: 4, deleted_at: null }, conflict
  ]);
  await assert.rejects(correction.applyCorrection(client, roots),
    error => error && error.code === 'STRUCTURE_CODE_CONFLICT');
  assert.ok(client.calls.some(call => call.sql.startsWith('ROLLBACK')));
  assert.equal(client.audits.length, 0);
});

test('parseArgs defaults to both injection machines and stays dry-run without --apply', () => {
  assert.deepEqual(correction.parseArgs([]), { codes: ['B1P01', 'B1P02'], apply: false, backup: null });
  assert.deepEqual(correction.parseArgs(['--codes', 'b1p01']).codes, ['B1P01']);
  const applied = correction.parseArgs(['--apply', '--backup', 'x.dump']);
  assert.equal(applied.apply, true);
  assert.equal(applied.backup, 'x.dump');
});
