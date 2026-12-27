'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  PARENT_MARKER,
  PARENT_COMPONENT_TYPE,
  AGITATOR_PARENT_NAME,
  AGITATOR_PARENTS,
  buildChildNodes,
  extForChild,
  buildSplitPlan,
  planTotals,
  parseArgs
} = require('../scripts/split-tank-agitators');
const { buildTargetNodes } = require('../scripts/mirror-b1p01-taxonomy');

function parentRow(code, overrides = {}) {
  return {
    id: `id-${code}`,
    code,
    name: AGITATOR_PARENT_NAME,
    parent: 'id-tank',
    cls: null, status: 'active', crit: null,
    maker: null, model: null, serial: null,
    category_id: 'cat-1',
    row_version: 1,
    deleted_at: null,
    ext: { nodeKind: 'sub-component', structureNotes: 'گره آینه‌ای تاکسونومی B1P02' },
    ...overrides
  };
}

function freshMaps() {
  const parentsByCode = new Map(AGITATOR_PARENTS.map(p => [p.parentCode, parentRow(p.parentCode)]));
  return { parentsByCode, childrenByCode: new Map() };
}

function childRow(node, parentCode) {
  return {
    id: `id-${node.code}`,
    code: node.code,
    parent: `id-${parentCode}`,
    name: node.name,
    deleted_at: null
  };
}

function appliedMaps() {
  const { parentsByCode, childrenByCode } = freshMaps();
  for (const [code, row] of parentsByCode) {
    row.ext = {
      ...row.ext,
      componentType: PARENT_COMPONENT_TYPE,
      structureNotes: `${row.ext.structureNotes}\n${PARENT_MARKER} این گره تفکیک شد`
    };
  }
  for (const node of buildChildNodes()) {
    childrenByCode.set(node.code, [childRow(node, node.parentCode)]);
  }
  return { parentsByCode, childrenByCode };
}

test('child nodes: 12 nodes, motor/gearbox/shaft under the 4 agitator parents of both machines', () => {
  const nodes = buildChildNodes();
  assert.equal(nodes.length, 12);
  const taxonomy = new Set(buildTargetNodes().map(n => n.code.replace(/^B1P01\./, 'B1P0X.')));
  for (const parent of AGITATOR_PARENTS) {
    assert.ok(taxonomy.has(parent.parentCode.replace(/^B1P0[12]\./, 'B1P0X.')), `${parent.parentCode} is a mirror/B1P02 taxonomy node`);
  }
  for (const parent of AGITATOR_PARENTS) {
    const kids = nodes.filter(n => n.parentCode === parent.parentCode);
    assert.deepEqual(kids.map(n => n.kind), ['motor', 'gearbox', 'shaft']);
    assert.deepEqual(kids.map(n => n.code), [
      `${parent.parentCode}.01`, `${parent.parentCode}.02`, `${parent.parentCode}.03`
    ]);
    for (const kid of kids) assert.ok(kid.name.includes(parent.tankLabel), `${kid.name} names its tank`);
  }
  const b1p01Motor = nodes.find(n => n.code === 'B1P01.02.01.01.01');
  assert.ok(b1p01Motor.note.includes('0.75KW'), 'B1P01 motor note references the unconfirmed legacy seed candidate');
  assert.ok(!b1p01Motor.note.includes('تأیید شده است (2026-12-26). توان') || b1p01Motor.note.includes('تأیید نشده'), 'candidate wording stays unconfirmed');
  const b1p02Shaft = nodes.find(n => n.code === 'B1P02.03.01.01.03');
  assert.ok(!b1p02Shaft.note.includes('0.75KW'), 'B1P02 notes carry no B1P01 legacy candidate');
});

test('fresh plan: 12 creates + 4 parent note actions, no conflicts', () => {
  const plan = buildSplitPlan(freshMaps());
  assert.equal(plan.state, 'pending');
  assert.equal(plan.creates.length, 12);
  assert.equal(plan.parentNoteActions.length, 4);
  assert.deepEqual(plan.conflicts, []);
  assert.deepEqual(plan.missing, []);
  for (const action of plan.parentNoteActions) {
    assert.ok(action.patch.structureNotes.startsWith('گره آینه‌ای تاکسونومی B1P02'), 'existing note preserved first');
    assert.ok(action.patch.structureNotes.includes(PARENT_MARKER));
    assert.ok(action.patch.structureNotes.includes('.01.01.01') || action.patch.structureNotes.includes(`${action.code}.01`));
    assert.equal(action.patch.componentType, PARENT_COMPONENT_TYPE, 'parent componentType filled (classification, not invented data)');
  }
  // Children carry honest form fields: componentType classification + an
  // explicit "plate not recorded" specification (no invented ratings).
  const expectedTypes = { motor: 'الکتروموتور', gearbox: 'گیربکس', shaft: 'شفت و پروانه' };
  for (const node of buildChildNodes()) {
    const ext = extForChild(node);
    assert.equal(ext.componentType, expectedTypes[node.kind]);
    assert.ok(ext.technicalSpecification.includes('ثبت نشده'), `${node.code} spec states plate data is unrecorded`);
    assert.ok(!ext.technicalSpecification.includes('0.75') || node.root === 'B1P01', 'only B1P01 may reference the legacy seed candidate');
    assert.equal(ext.brand, undefined, 'no invented brand');
    assert.equal(ext.inventoryItemId, undefined, 'no invented stock link');
  }
  const totals = planTotals(plan);
  assert.equal(totals.alreadyApplied, false);
  assert.equal(totals.creates, 12);
});

test('already-applied split is a no-op (idempotent re-run)', () => {
  const plan = buildSplitPlan(appliedMaps());
  assert.equal(plan.state, 'already-applied');
  assert.equal(plan.creates.length, 0);
  assert.equal(plan.parentNoteActions.length, 0);
  assert.equal(planTotals(plan).alreadyApplied, true);
});

test('partial split and unexpected states conflict instead of guessing', () => {
  // partial: one child of one tank already exists
  const partial = freshMaps();
  const one = buildChildNodes().find(n => n.code === 'B1P01.02.01.01.01');
  partial.childrenByCode.set(one.code, [childRow(one, one.parentCode)]);
  const partialPlan = buildSplitPlan(partial);
  assert.ok(partialPlan.conflicts.some(c => c.code === 'PARTIAL_AGITATOR_SPLIT'));
  assert.ok(!partialPlan.creates.some(n => n.parentCode === 'B1P01.02.01.01'), 'partial group creates nothing');
  assert.equal(partialPlan.creates.length, 9, 'other three tanks still planned');

  // child code already used by an archived row
  const archived = freshMaps();
  const someNode = buildChildNodes()[0];
  archived.childrenByCode.set(someNode.code, [{ ...childRow(someNode, someNode.parentCode), deleted_at: '2026-01-01T00:00:00Z' }]);
  assert.ok(buildSplitPlan(archived).conflicts.some(c => c.code === 'CHILD_STATE_CONFLICT'));

  // existing child under a wrong parent
  const wrongParent = freshMaps();
  wrongParent.childrenByCode.set(someNode.code, [{ ...childRow(someNode, someNode.parentCode), parent: 'someone-else' }]);
  assert.ok(buildSplitPlan(wrongParent).conflicts.some(c => c.code === 'CHILD_STATE_CONFLICT'));

  // parent with an unexpected name
  const wrongName = freshMaps();
  wrongName.parentsByCode.get('B1P02.03.01.01').name = 'نام دیگر';
  const wrongNamePlan = buildSplitPlan(wrongName);
  assert.ok(wrongNamePlan.conflicts.some(c => c.code === 'PARENT_NAME_UNEXPECTED'));
  assert.ok(!wrongNamePlan.creates.some(n => n.parentCode === 'B1P02.03.01.01'));

  // missing parent
  const missing = freshMaps();
  missing.parentsByCode.delete('B1P01.03.01.01');
  const missingPlan = buildSplitPlan(missing);
  assert.ok(missingPlan.missing.some(m => m.code === 'B1P01.03.01.01' && m.kind === 'parent'));
});

test('applyPlan counters are declared before BEGIN (regression guard)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'split-tank-agitators.js'), 'utf8');
  const beginAt = src.indexOf("await client.query('BEGIN')");
  assert.ok(beginAt > 0, 'BEGIN marker present');
  for (const name of ['created', 'parentsNoted']) {
    const declaredAt = src.indexOf(`let ${name} = 0;`);
    assert.ok(declaredAt > 0 && declaredAt < beginAt, `${name} must be declared before BEGIN`);
  }
});

test('CLI args: apply requires backup path and both numeric root row versions', () => {
  assert.deepEqual(parseArgs([]), { apply: false, backup: null, rootRowVersion: null, root2RowVersion: null });
  const args = parseArgs(['--apply', '--backup', 'backups/x.dump', '--root-row-version', '18', '--root2-row-version', '5']);
  assert.equal(args.apply, true);
  assert.equal(args.rootRowVersion, 18);
  assert.equal(args.root2RowVersion, 5);
  assert.throws(() => parseArgs(['--root2-row-version', 'abc']), /numeric value/);
  assert.throws(() => parseArgs(['--bogus']), /unknown argument/);
});
