'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const audit = require('../scripts/audit-injection-live.js');
const correction = require('../scripts/correct-injection-structure.js');

test('audit script is structurally read-only (no write statements outside comments)', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'scripts/audit-injection-live.js'), 'utf8');
  const codeOnly = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').map(line => line.replace(/\/\/.*$/, '')).join('\n');
  assert.doesNotMatch(codeOnly, /\bINSERT\s+INTO\b/i);
  assert.doesNotMatch(codeOnly, /\bUPDATE\s+\w+\s+SET\b/i);
  assert.doesNotMatch(codeOnly, /\bDELETE\s+FROM\b/i);
  assert.match(codeOnly, /BEGIN TRANSACTION READ ONLY/);
});

test('normalizedItemCode treats Persian and ASCII digit codes as one identity', () => {
  assert.equal(audit.normalizedItemCode('۵۴۵۵۵۰'), '545550');
  assert.equal(audit.normalizedItemCode('545550'), '545550');
  assert.equal(audit.normalizedItemCode('۵۰۲۹۲۲'), audit.normalizedItemCode('502922'));
});

test('summarizeSpares flags below-minimum stock and Persian/ASCII duplicate identities', () => {
  const rows = [
    { item_id: 'b1-item-11', code: '۵۴۵۵۵۰', name: 'فیلتر هیدرولیک', unit: 'عدد', relation_type: 'key-spare', target_code: 'B1P01', target_depth: 0, stock_on_hand: 0, min_stock: 2 },
    { item_id: 'ascii-twin', code: '545550', name: 'فيلتر هيدروليک', unit: 'عدد', relation_type: 'key-spare', target_code: 'B1P01', target_depth: 0, stock_on_hand: 3, min_stock: 0 },
    { item_id: 'b1-item-3', code: '۵۰۱۳۵۰', name: 'پمپ هیدرولیک', unit: 'عدد', relation_type: 'key-spare', target_code: 'B1P01.03.04', target_depth: 2, stock_on_hand: 0, min_stock: 1 }
  ];
  const summary = audit.summarizeSpares(rows);
  assert.equal(summary.relations, 3);
  assert.equal(summary.distinctItems, 3);
  assert.deepEqual(summary.belowMinimum.map(row => row.itemId).sort(), ['b1-item-11', 'b1-item-3']);
  assert.equal(summary.duplicateItemIdentities.length, 1);
  assert.equal(summary.duplicateItemIdentities[0].normalizedCode, '545550');
  assert.equal(summary.duplicateItemIdentities[0].items.length, 2);
  assert.equal(summary.byTargetDepth[2], 1);
});

test('summarizeStructure separates active/archived and lists subsystems', () => {
  const rows = [
    { id: 'root', depth: 0, type: 'eq', code: 'B1P01', deleted_at: null },
    { id: 's1', depth: 1, type: 'eq', code: 'B1P01.01', name: 'سیستم انتقال و دوزینگ مواد', deleted_at: null },
    { id: 's2', depth: 1, type: 'eq', code: 'B1P01-01', name: 'سیستم هیدرولیک', deleted_at: '2026-01-01', delete_reason: 'تکرار' },
    { id: 'c1', depth: 2, type: 'eq', code: 'B1P01.01.01', deleted_at: null }
  ];
  const summary = audit.summarizeStructure(rows);
  assert.deepEqual(
    { total: summary.total, active: summary.active, archived: summary.archived },
    { total: 4, active: 3, archived: 1 });
  assert.equal(summary.subsystems.length, 2);
  assert.equal(summary.subsystems[1].archived, true);
});

test('summarizePmPlans counts statuses and next-due coverage without inventing dates', () => {
  const summary = audit.summarizePmPlans([
    { id: 'p1', code: 'X-D', title: 'روزانه', status: 'active', interval_days: 1, last_run: '2026-10-11', next_due_at: null, checklist: ['a'], row_version: 6 },
    { id: 'p2', code: null, title: 'هفتگی', status: 'draft', interval_days: 7, last_run: null, next_due_at: null, checklist: '[]', row_version: 1 }
  ]);
  assert.equal(summary.total, 2);
  assert.deepEqual(summary.byStatus, { active: 1, draft: 1 });
  assert.equal(summary.withNextDue, 0);
  assert.equal(summary.plans[0].nextDueAt, null);
});

test('collectAudit only ever issues SELECT/WITH/BEGIN/COMMIT through the client', async () => {
  const calls = [];
  const rootRow = {
    id: 'b1-eq-p01', code: 'B1P01', name: 'دستگاه تزریق یک', type: 'eq', status: 'active',
    crit: 'A', maker: 'DUT Korea', model: 'MAMIX 12/28', parent: 'b1-cat-1',
    category_id: 'b1-cat-1', row_version: 16,
    ext: { nodeKind: 'equipment', structureKind: 'equipment', panelCode: 'B1P1E04', keyParts: ['a', 'b'], dailyInspection: [] },
    history: [{}, {}]
  };
  const client = {
    async query(sql, params = []) {
      const text = String(sql);
      calls.push(text);
      if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(text)) return { rows: [] };
      if (text.includes('FROM assets') && text.includes('upper(code)')) return { rows: [rootRow] };
      if (text.includes('WITH RECURSIVE structure')) {
        return { rows: [{ id: 's1', parent: 'b1-eq-p01', code: 'B1P01.01', name: 'سیستم هیدرولیک', type: 'eq', depth: 1, deleted_at: null }] };
      }
      if (text.includes('asset_spare_parts')) {
        return { rows: [{ target_id: 'b1-eq-p01', item_id: 'b1-item-11', relation_type: 'key-spare', code: '۵۴۵۵۵۰', name: 'فیلتر هیدرولیک', unit: 'عدد', target_code: 'B1P01', target_depth: 0, stock_on_hand: 0, min_stock: 2, relation_deleted_at: null, item_deleted_at: null }] };
      }
      if (text.includes('FROM pm_plans')) return { rows: [] };
      if (text.includes('FROM instruments')) return { rows: [] };
      if (text.includes('FROM work_orders')) return { rows: [{ work_orders: 34, requests: 20 }] };
      throw new Error(`unexpected SQL: ${text.slice(0, 80)}`);
    }
  };
  const report = await audit.collectAudit(client, ['B1P01']);
  assert.equal(report.mode, 'READ_ONLY');
  assert.equal(report.targets.B1P01.root.rowVersion, 16);
  assert.equal(report.targets.B1P01.root.keyPartsCount, 2);
  assert.equal(report.targets.B1P01.structure.active, 1);
  assert.equal(report.targets.B1P01.spares.relations, 1);
  assert.equal(report.targets.B1P01.counts.work_orders, 34);
  for (const sql of calls) {
    assert.match(sql, /^\s*(SELECT|WITH|BEGIN|COMMIT|ROLLBACK)\b/i, `write-shaped SQL slipped into audit: ${sql.slice(0, 60)}`);
  }
});

test('parseArgs defaults to both machines', () => {
  assert.deepEqual(audit.parseArgs([]), { codes: ['B1P01', 'B1P02'], out: null });
  assert.deepEqual(audit.parseArgs(['--codes', 'b1p02', '--out', 'x.json']),
    { codes: ['B1P02'], out: 'x.json' });
});

test('correction refuses a root that already has a foreign live structure tree', async () => {
  const seed = JSON.parse(fs.readFileSync(
    path.join(__dirname, '..', 'public/data/besepar1.seed.json'), 'utf8'));
  const equipment = seed.equipment.find(item => item.code === 'B1P01');
  const row = {
    id: equipment.id, code: equipment.code, name: equipment.name,
    category_id: 'cat-1', ext: { keyParts: equipment.keyParts || [] }
  };
  const plan = correction.buildPlan(row);
  const calls = [];
  const assets = new Map([
    [row.id, { ...row, parent: 'cat-1', row_version: 16, deleted_at: null }],
    // The real live B1P01 tree hangs under codes like B1P01.01 — not in this plan.
    ['live-sub', { id: 'live-sub', parent: row.id, code: 'B1P01.01', name: 'سیستم انتقال و دوزینگ مواد', ext: {}, row_version: 2, deleted_at: null }]
  ]);
  const client = {
    async query(sql, params = []) {
      const text = String(sql);
      calls.push(text);
      if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(text)) return { rows: [] };
      if (text.includes("to_regclass('public.audit_x')")) return { rows: [{ audit_x: 'audit_x' }] };
      if (text.includes('WHERE parent=$1')) {
        return { rows: [...assets.values()]
          .filter(item => String(item.parent) === String(params[0]) && !item.deleted_at)
          .map(item => ({ code: item.code })) };
      }
      throw new Error(`correction must not reach this SQL behind the guard: ${text.slice(0, 80)}`);
    }
  };
  await assert.rejects(
    correction.applyCorrection(client, [{ row, plan }]),
    error => error && error.code === 'STRUCTURE_CONFLICT_EXISTING_TREE');
  assert.ok(calls.some(sql => sql.startsWith('ROLLBACK')));
  assert.equal(assets.size, 2, 'guard must fire before creating anything');
});
