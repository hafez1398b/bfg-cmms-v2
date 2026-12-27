'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  ROOT_CODE, buildPlan, planTotals, collectDryRun, applyPlan, parseArgs
} = require('../scripts/apply-b1p02-structure');

test('final mapping: exactly 82 nodes (9 subsystems, 39 main, 34 sub) with unique codes', () => {
  const plan = buildPlan();
  const totals = planTotals(plan);
  assert.equal(ROOT_CODE, 'B1P02');
  assert.deepEqual(totals, {
    nodes: 82, subsystems: 9, mainComponents: 39, subComponents: 34,
    criticalItems: 15, plannedLinks: 16
  });
  const codes = new Set(plan.nodes.map(node => node.code));
  assert.equal(codes.size, 82);
  for (const node of plan.nodes) {
    const expectedKind = node.depth === 1 ? 'subsystem' : node.depth === 2 ? 'main-component' : 'sub-component';
    assert.equal(node.kind, expectedKind, `${node.code} kind`);
    assert.ok(node.parentCode === ROOT_CODE || codes.has(node.parentCode), `${node.code} parent`);
  }
});

test('confirmed amendments are encoded: one 70L power pack, ISO VG 68 oil, 4.5kW motor note, no DHV1625 node', () => {
  const plan = buildPlan();
  const byCode = new Map(plan.nodes.map(node => [node.code, node]));
  assert.match(byCode.get('B1P02.01.02').note, /۷۰ لیتری/);
  assert.equal(byCode.get('B1P02.01.02.01').oilGrade, 'ISO VG 68');
  assert.equal(byCode.get('B1P02.01.02.01').inv, '503349');
  assert.match(byCode.get('B1P02.01.01.01').note, /۴٫۵kW/);
  assert.match(byCode.get('B1P02.01.01').note, /L\/min/);
  assert.ok(!plan.nodes.some(node => /DHV1625/.test(node.name)), 'no installed DHV1625 node');
  for (const item of plan.items) {
    for (const nodeCode of item.nodeCodes) assert.ok(byCode.has(nodeCode), `${item.name} -> ${nodeCode}`);
    assert.equal(item.unit, 'عدد');
    assert.equal(item.minStock, 1);
  }
});

function mockClient({ foreignChildren = [], existingByCode = new Map(), existingItemsByName = new Map() } = {}) {
  const calls = [];
  let counter = 41;
  return {
    calls,
    async query(text, params = []) {
      calls.push({ text, params });
      if (/^(BEGIN|COMMIT|ROLLBACK)/.test(text)) return { rows: [] };
      if (text.includes('FOR UPDATE')) {
        return { rows: [{ id: 'b1-eq-p02', code: 'B1P02', name: 'دستگاه تزریق دو', category_id: 'b1-cat-1', row_version: 2 }] };
      }
      if (text.includes('upper(code)=upper($1)')) {
        return { rows: [{ id: 'b1-eq-p02', code: 'B1P02', name: 'دستگاه تزریق دو', category_id: 'b1-cat-1', row_version: 2 }] };
      }
      if (text.includes('count(*)::int total')) return { rows: [{ total: 82 }] };
      if (text.includes("WHERE parent=$1 AND type='eq'")) {
        return { rows: foreignChildren.map(code => ({ code })) };
      }
      if (text.includes('WHERE code=$1')) {
        const existing = existingByCode.get(params[0]);
        return { rows: existing ? [existing] : [] };
      }
      if (text.includes('INSERT INTO assets')) {
        return { rows: [{ id: `id-${params[2]}`, code: params[2], parent: params[1], row_version: 1 }] };
      }
      if (text.includes('row_version=COALESCE')) return { rows: [] };
      if (text.includes('FROM items WHERE name=$1')) {
        const existing = existingItemsByName.get(params[0]);
        return { rows: existing ? [existing] : [] };
      }
      if (text.includes('maintenance_counters')) {
        counter += 1;
        return { rows: [{ value: counter }] };
      }
      if (text.includes('INSERT INTO items')) {
        return { rows: [{ id: `item-${params[1]}`, code: params[1], name: params[2] }] };
      }
      if (text.includes('INSERT INTO asset_spare_parts')) {
        return { rows: [{ asset_id: params[0] }] };
      }
      if (text.includes('count(*)::int total')) return { rows: [{ total: 82 }] };
      if (text.includes('INSERT INTO audit_x')) return { rows: [] };
      throw new Error(`unexpected query in mock: ${text.slice(0, 80)}`);
    }
  };
}

test('collectDryRun is read-only in shape and reports creates vs existing', async () => {
  const plan = buildPlan();
  const client = mockClient();
  const dry = await collectDryRun(client, plan);
  assert.equal(dry.root.rowVersion, 2);
  assert.equal(dry.nodesToCreate.length, 82);
  assert.equal(dry.nodesExisting.length, 0);
  assert.equal(dry.itemsToCreate.length, 15);
  assert.equal(dry.itemsExisting.length, 0);
  const writes = client.calls.filter(call => /INSERT|UPDATE|DELETE/.test(call.text));
  assert.equal(writes.length, 0);
});

test('applyPlan creates 82 nodes, 15 items, 16 links in one transaction and bumps parents once each', async () => {
  const plan = buildPlan();
  const client = mockClient();
  const summary = await applyPlan(client, plan, { expectedRootRowVersion: 2 });
  assert.equal(summary.nodesCreated, 82);
  assert.equal(summary.nodesReused, 0);
  assert.equal(summary.itemsCreated, 15);
  assert.equal(summary.itemsReused, 0);
  assert.equal(summary.linksCreated, 16);
  const texts = client.calls.map(call => call.text);
  assert.ok(texts.some(text => text === 'BEGIN'));
  assert.ok(texts.some(text => text === 'COMMIT'));
  assert.ok(!texts.some(text => text === 'ROLLBACK'));
  assert.ok(!texts.some(text => /DELETE/.test(text)));
  // Auto codes follow the application convention SP-000042, SP-000043, …
  const itemCodes = client.calls.filter(call => call.text.includes('INSERT INTO items')).map(call => call.params[1]);
  assert.equal(itemCodes[0], 'SP-000042');
  assert.equal(new Set(itemCodes).size, 15);
});

test('applyPlan aborts on foreign children and on row-version mismatch (rollback, no commit)', async () => {
  const plan = buildPlan();
  const foreign = mockClient({ foreignChildren: ['B1P01.01'] });
  await assert.rejects(
    applyPlan(foreign, plan, { expectedRootRowVersion: 2 }),
    error => error.code === 'STRUCTURE_CONFLICT_EXISTING_TREE'
  );
  assert.ok(foreign.calls.some(call => call.text === 'ROLLBACK'));
  assert.ok(!foreign.calls.some(call => call.text === 'COMMIT'));

  const stale = mockClient();
  stale.query = ((original) => async (text, params) => {
    if (text.includes('FOR UPDATE')) {
      stale.calls.push({ text, params });
      return { rows: [{ id: 'b1-eq-p02', code: 'B1P02', name: 'دستگاه تزریق دو', category_id: 'b1-cat-1', row_version: 3 }] };
    }
    return original(text, params);
  })(stale.query);
  await assert.rejects(
    applyPlan(stale, plan, { expectedRootRowVersion: 2 }),
    error => error.code === 'ROW_VERSION_MISMATCH'
  );
  assert.ok(!stale.calls.some(call => call.text.includes('INSERT INTO assets')));
});

test('applyPlan reuses an existing matching node instead of duplicating it', async () => {
  const plan = buildPlan();
  const existingByCode = new Map([['B1P02.01', {
    id: 'existing-sub-01', code: 'B1P02.01', parent: 'b1-eq-p02', name: 'هیدرولیک هد',
    ext: { structureKind: 'subsystem' }, row_version: 1, deleted_at: null
  }]]);
  const client = mockClient({ existingByCode });
  const summary = await applyPlan(client, plan, { expectedRootRowVersion: 2 });
  assert.equal(summary.nodesReused, 1);
  assert.equal(summary.nodesCreated, 81);
  const insertsForSub01 = client.calls.filter(call => call.text.includes('INSERT INTO assets') && call.params[2] === 'B1P02.01');
  assert.equal(insertsForSub01.length, 0);
});

test('parseArgs: dry-run default, --apply gate, row-version validation', () => {
  assert.deepEqual(parseArgs([]), { apply: false, backup: null, rootRowVersion: null });
  assert.deepEqual(
    parseArgs(['--apply', '--backup', 'backups/x.dump', '--root-row-version', '2']),
    { apply: true, backup: 'backups/x.dump', rootRowVersion: 2 }
  );
  assert.throws(() => parseArgs(['--root-row-version', 'x']), error => error.code === 'ROOT_ROW_VERSION_INVALID');
  assert.throws(() => parseArgs(['--backup']), error => error.code === 'BACKUP_REQUIRED');
});
