'use strict';

/**
 * Reviewed Apply for the B1P02 (دستگاه تزریق ۲, MAMIX 12/28-DV1218) structure.
 *
 * This script encodes the FINAL mapping approved by the user after the
 * read-only Preview audit (scripts/audit-injection-live.js): 9 subsystems,
 * 82 structure nodes (depth 1 subsystem / depth 2 main-component /
 * depth 3 sub-component), codes B1P02.01 … B1P02.09.01.02.
 *
 * User-confirmed amendments baked into the data below:
 * - Hydraulic oil (B1P02.01.02.01): ISO VG 68.
 * - Hydraulic power pack: ONE 70 L unit per machine (the 60 L seed value
 *   and the OEM-catalog "2 x 70 L" BOM quantity are not used).
 * - Hydraulic-pump motor power: user-corrected 4.5 kW (the OEM28 7.5 kW
 *   figure and the seed "405kW" text are both rejected; nameplate check
 *   still pending).
 * - Hydraulic pump recorded value "27 L" is kept verbatim; it is NOT
 *   converted to L/min without a manufacturer document.
 * - Installed mixing-head model/count is NOT asserted (catalog reference
 *   for DV1218 is 1218-2K; field verification pending). No separate
 *   DHV1625 node is created.
 *
 * Head critical-parts register: the 27 critical drawing references of the
 * DUT head-parts list are grouped into 15 warehouse item families. The
 * Preview warehouse control (Persian + English name search, 2026-12-25)
 * found NO existing item for any of those families, so this Apply creates
 * them for supply (stock 0, minimum 1, unit عدد) and links each one to its
 * head sub-component as a key-spare. Existing complete heads
 * (502915 DHV 1218-2K, 502914 DHV 1625-2K) and the hydraulic-oil candidate
 * (503349, grade to be confirmed by the warehouse) are NOT re-linked here;
 * their current root-level relations stay untouched.
 *
 * Safety contract:
 * - Dry-run by default: READ ONLY transaction, prints exactly what would
 *   be created/reused, writes nothing.
 * - --apply requires --backup <fresh local dump> (same gate as
 *   update:apply, max age 24h) and optionally --root-row-version <n>
 *   (from the dry-run) which aborts on any concurrent change.
 * - One transaction. Idempotent by structure code and by item name.
 *   Foreign children under the root abort the run (never a parallel tree).
 * - Scope is exactly B1P02. B1P01, Production (8080), PM plans, history
 *   and existing spare relations are never touched. Nothing is deleted.
 *
 * Usage (Preview 8082 only; run inside the Preview app container):
 *   node scripts/apply-b1p02-structure.js                # dry-run
 *   node scripts/apply-b1p02-structure.js --apply --backup backups/bfg-preview-preapply.dump --root-row-version 2
 */

const path = require('node:path');

const ROOT_CODE = 'B1P02';
const ROOT_ID = 'b1-eq-p02';
const SOURCE = 'b1p02-structure-apply';
const DEFAULT_NOTE = 'ایجادشده طبق mapping نهایی B1P02؛ مشخصات فنی فقط موارد تأییدشده درج شده است';

// ---------------------------------------------------------------------------
// Final approved mapping (82 nodes). inventoryCodeCandidate is traceability
// only — it never creates a spare relation by itself.
// ---------------------------------------------------------------------------
const RAW_SUBSYSTEMS = [
  {
    suffix: '01', name: 'هیدرولیک هد', mains: [
      {
        suffix: '01', name: 'پمپ هیدرولیک', inv: '501350',
        note: 'مقدار ثبت‌شده ۲۷L؛ بدون سند سازنده به L/min تبدیل نمی‌شود. شماره فنی و دبی واقعی: NEEDS_CONFIRMATION (پلاک).',
        subs: [
          { suffix: '01', name: 'الکتروموتور پمپ هیدرولیک', note: 'توان اصلاح‌شده طبق اعلام کاربر: ۴٫۵kW؛ مقدار ۷٫۵kW مرجع 28/28 و متن 405kW در seed رد شده‌اند؛ تأیید پلاک نهایی.' },
          { suffix: '02', name: 'کوپلینگ پمپ هیدرولیک' }
        ]
      },
      {
        suffix: '02', name: 'مخزن روغن / پاورپک',
        note: 'برای هر دستگاه یک واحد پاورپک ۷۰ لیتری (تأیید کاربر)؛ مقدار ۶۰L در seed کنار گذاشته شد.',
        subs: [
          {
            suffix: '01', name: 'روغن هیدرولیک', inv: '503349', oilGrade: 'ISO VG 68',
            note: 'روغن هیدرولیک ISO VG 68 (دستور کاربر). قلم انبار 503349 موجود است ولی گرید آن باید جداگانه توسط انبار تأیید شود؛ در این Apply لینک نشده است.'
          }
        ]
      },
      { suffix: '03', name: 'فیلتر هیدرولیک', inv: '545550' },
      { suffix: '04', name: 'آکومولاتور ۴ لیتری', inv: '542504' },
      { suffix: '05', name: 'آکومولاتور ۲ لیتری', inv: '542505' },
      { suffix: '06', name: 'شیر کنترل جهت هیدرولیک', inv: '542521' },
      { suffix: '07', name: 'شیر کنترل فشار / تخلیه' },
      { suffix: '08', name: 'خنک‌کن روغن' },
      { suffix: '09', name: 'شیلنگ و اتصالات هیدرولیک', inv: '502776' },
      { suffix: '10', name: 'گیج و سنسور فشار روغن' }
    ]
  },
  {
    suffix: '02', name: 'مدار پولیول', mains: [
      {
        suffix: '01', name: 'مخزن پولیول', subs: [
          { suffix: '01', name: 'همزن و محرک' },
          { suffix: '02', name: 'سنسور سطح' },
          { suffix: '03', name: 'سنسور دما PT100', inv: '502922' }
        ]
      },
      {
        suffix: '02', name: 'پمپ دوزینگ فشار بالای پولیول', inv: '502579', subs: [
          { suffix: '01', name: 'الکتروموتور پمپ دوزینگ' },
          { suffix: '02', name: 'کوپلینگ مغناطیسی' },
          { suffix: '03', name: 'کیت آب‌بندی/گسکت پمپ دوزینگ' }
        ]
      },
      { suffix: '03', name: 'فیلتر خودتمیزشونده مواد پولیول' },
      { suffix: '04', name: 'لوله و اتصالات فشار بالای مواد' },
      { suffix: '05', name: 'شیر بای‌پس/توزیع مسیر مواد' },
      { suffix: '06', name: 'ابزار اندازه‌گیری فشار مواد' }
    ]
  },
  {
    suffix: '03', name: 'مدار ایزوسیانات', mains: [
      {
        suffix: '01', name: 'مخزن ایزوسیانات', subs: [
          { suffix: '01', name: 'همزن و محرک' },
          { suffix: '02', name: 'سنسور سطح' },
          { suffix: '03', name: 'سنسور دما PT100', inv: '502922' }
        ]
      },
      {
        suffix: '02', name: 'پمپ دوزینگ فشار بالای ایزوسیانات', inv: '541048', subs: [
          { suffix: '01', name: 'الکتروموتور پمپ دوزینگ' },
          { suffix: '02', name: 'کوپلینگ مغناطیسی' },
          { suffix: '03', name: 'کیت آب‌بندی/گسکت پمپ دوزینگ' }
        ]
      },
      { suffix: '03', name: 'فیلتر خودتمیزشونده مواد ایزوسیانات' },
      { suffix: '04', name: 'لوله و اتصالات فشار بالای مواد' },
      { suffix: '05', name: 'شیر بای‌پس/توزیع مسیر مواد' },
      { suffix: '06', name: 'ابزار اندازه‌گیری فشار مواد' }
    ]
  },
  {
    suffix: '04', name: 'واحد هد اختلاط و تزریق', mains: [
      {
        suffix: '01', name: 'مجموعه هد اختلاط',
        note: 'مدل نصب‌شده و تعداد هد با پلاک تأیید شود (مرجع کاتالوگ DV1218: ‏1218-2K)؛ گره جداگانه DHV1625 ایجاد نشده است. قطعات حیاتی این مجموعه در رجیستر CRITICAL_HEAD_ITEMS ثبت و به‌عنوان key-spare لینک می‌شوند.',
        subs: [
          { suffix: '01', name: 'بدنه هد و محفظه اختلاط' },
          { suffix: '02', name: 'پیستون و سیلندر اختلاط M/C' },
          { suffix: '03', name: 'پیستون و سیلندر تمیزکننده' },
          { suffix: '04', name: 'نازل پولیول و سوزن' },
          { suffix: '05', name: 'نازل ایزوسیانات و سوزن' },
          { suffix: '06', name: 'کیت سیل، اورینگ، گِلاید رینگ، بک‌آپ رینگ و اسکرپر' },
          { suffix: '07', name: 'سنسور موقعیت پیستون تمیزکننده PX1' },
          { suffix: '08', name: 'سنسور موقعیت پیستون اختلاط PX2' },
          { suffix: '09', name: 'لوله خروجی هد' },
          { suffix: '10', name: 'Throttle adjuster و switch dog' }
        ]
      },
      { suffix: '02', name: 'بازوی نگهدارنده هد و اتصالات' }
    ]
  },
  {
    suffix: '05', name: 'پنوماتیک و بارگیری مواد', mains: [
      { suffix: '01', name: 'فیلتر رطوبت‌گیر، رگولاتور و روغن‌زن هوا', inv: '540892' },
      { suffix: '02', name: 'شیر و اکچویتور پنوماتیک', inv: '542508' },
      { suffix: '03', name: 'شیلنگ پنوماتیک', inv: '502773' },
      { suffix: '04', name: 'سامانه بارگیری مواد' }
    ]
  },
  {
    suffix: '06', name: 'کنترل دما و سیرکولاسیون', mains: [
      { suffix: '01', name: 'مبدل حرارتی / سیستم آب' },
      { suffix: '02', name: 'واحد پمپ دنده‌ای', note: 'مرجع کاتالوگ: Gear pump KF32 2.2kW 6P؛ تأیید نصب نهایی.' },
      { suffix: '03', name: 'گرمایش و کنترل دمای مواد' }
    ]
  },
  {
    suffix: '07', name: 'برق قدرت و تابلو کنترل', mains: [
      {
        suffix: '01', name: 'تابلو برق دستگاه', subs: [
          { suffix: '01', name: 'کلید اصلی و حفاظت مدار' },
          { suffix: '02', name: 'منبع تغذیه ۲۴ VDC' },
          { suffix: '03', name: 'کنتاکتورهای D12 / D18 / D32' },
          { suffix: '04', name: 'رله فرمان AHN12324', inv: '542519' },
          { suffix: '05', name: 'رله اضافه جریان و حفاظت موتور' },
          { suffix: '06', name: 'اینورتر ۵٫۵ kW', inv: '544437' },
          { suffix: '07', name: 'اینورتر ۷٫۵ kW', inv: '501165' },
          { suffix: '08', name: 'فن و فیلتر تهویه تابلو' }
        ]
      },
      {
        suffix: '02', name: 'PLC و I/O', subs: [
          { suffix: '01', name: 'I/O دیجیتال و آنالوگ/HSC' }
        ]
      },
      { suffix: '03', name: 'HMI و جعبه اپراتور' },
      { suffix: '04', name: 'مدار توقف اضطراری و اینترلاک' }
    ]
  },
  {
    suffix: '08', name: 'اندازه‌گیری فرایند و کنترل کیفیت', mains: [
      { suffix: '01', name: 'فلومتر جرمی' },
      { suffix: '02', name: 'کنترل نسبت اختلاط و وزن شات' }
    ]
  },
  {
    suffix: '09', name: 'شاسی، بازوها و اتصالات مکانیکی', mains: [
      { suffix: '01', name: 'شاسی و پایه‌ها' },
      { suffix: '02', name: 'حفاظ‌ها و نقاط دسترسی' }
    ]
  }
];

// 15 critical head-part families (27 DUT drawing references). Warehouse
// control on Preview (FA + EN name search) found no existing item for any
// of them, so Apply creates them for supply (unit عدد, min_stock 1) and
// links each to its head node. Multi-size families (Glyd/O-ring/back-up)
// are one family item each; sizes are split per position after measuring
// the removed parts — the drawing references stay in the item name/notes.
const CRITICAL_HEAD_ITEMS = Object.freeze([
  Object.freeze({ name: 'سیلندر تمیزکننده هد تزریق', refs: '05', nodeCodes: ['B1P02.04.01.03'] }),
  Object.freeze({ name: 'پیستون تمیزکننده هد تزریق', refs: '06', nodeCodes: ['B1P02.04.01.03'] }),
  Object.freeze({ name: 'سیلندر اختلاط (M/C) هد تزریق', refs: '26', nodeCodes: ['B1P02.04.01.02'] }),
  Object.freeze({ name: 'پیستون اختلاط (M/C) هد تزریق', refs: '28', nodeCodes: ['B1P02.04.01.02'] }),
  Object.freeze({ name: 'آب‌بند (Self seal) هد تزریق', refs: '09', nodeCodes: ['B1P02.04.01.06'] }),
  Object.freeze({ name: 'رینگ آب‌بندی گِلاید رینگ هد تزریق', refs: '15, 18, 32, 33, 72', nodeCodes: ['B1P02.04.01.06'] }),
  Object.freeze({ name: 'اورینگ هد تزریق', refs: '16, 34, 40, 48, 49, 52, 59, 74', nodeCodes: ['B1P02.04.01.06'] }),
  Object.freeze({ name: 'رینگ پشتیبان (Back-up ring) هد تزریق', refs: '17, 41', nodeCodes: ['B1P02.04.01.06'] }),
  Object.freeze({ name: 'رینگ راهنما (Wear ring) هد تزریق', refs: '19', nodeCodes: ['B1P02.04.01.06'] }),
  Object.freeze({ name: 'گردگیر (Scraper) هد تزریق', refs: '30', nodeCodes: ['B1P02.04.01.06'] }),
  Object.freeze({
    name: 'سنسور موقعیت پیستون هد (PX)', refs: '31', nodeCodes: ['B1P02.04.01.07', 'B1P02.04.01.08'],
    note: 'مدل سنسور برای PX1 و PX2 پس از تأیید قطعه فعلی جداگانه شود.'
  }),
  Object.freeze({ name: 'تنظیم‌کننده جریان (Throttle adjuster) هد تزریق', refs: '37', nodeCodes: ['B1P02.04.01.10'] }),
  Object.freeze({ name: 'نگهدارنده نازل هد تزریق', refs: '44', nodeCodes: ['B1P02.04.01'] }),
  Object.freeze({ name: 'سوزن نازل هد تزریق', refs: '46', nodeCodes: ['B1P02.04.01'] }),
  Object.freeze({ name: 'مخروط نازل (Nozzle cone) هد تزریق', refs: '47', nodeCodes: ['B1P02.04.01'] })
].map(item => Object.freeze({
  unit: 'عدد', minStock: 1, note: '', ...item
})));

function coded(code, message) {
  return Object.assign(new Error(message || code), { code });
}

function extFor(node) {
  const ext = {
    nodeKind: node.kind, structureKind: node.kind, source: SOURCE,
    structureNotes: node.note || DEFAULT_NOTE
  };
  if (node.inv) ext.inventoryCodeCandidate = node.inv;
  if (node.oilGrade) ext.hydraulicOilGrade = node.oilGrade;
  return ext;
}

// Pure plan builder: validates the mapping and flattens it to ordered nodes
// (parents always before children).
function buildPlan() {
  const nodes = [];
  for (const sub of RAW_SUBSYSTEMS) {
    const subCode = `${ROOT_CODE}.${sub.suffix}`;
    nodes.push({
      code: subCode, parentCode: ROOT_CODE, depth: 1, kind: 'subsystem',
      name: sub.name, sortOrder: Number(sub.suffix), note: sub.note || null, inv: sub.inv || null, oilGrade: null
    });
    for (const main of sub.mains || []) {
      const mainCode = `${subCode}.${main.suffix}`;
      nodes.push({
        code: mainCode, parentCode: subCode, depth: 2, kind: 'main-component',
        name: main.name, sortOrder: Number(main.suffix), note: main.note || null, inv: main.inv || null, oilGrade: null
      });
      for (const leaf of main.subs || []) {
        nodes.push({
          code: `${mainCode}.${leaf.suffix}`, parentCode: mainCode, depth: 3, kind: 'sub-component',
          name: leaf.name, sortOrder: Number(leaf.suffix), note: leaf.note || null, inv: leaf.inv || null, oilGrade: leaf.oilGrade || null
        });
      }
    }
  }
  const codes = new Set(nodes.map(node => node.code));
  if (codes.size !== nodes.length) throw coded('PLAN_DUPLICATE_CODE', 'mapping contains duplicate structure codes');
  for (const node of nodes) {
    if (node.parentCode !== ROOT_CODE && !codes.has(node.parentCode)) {
      throw coded('PLAN_BROKEN_PARENT', `${node.code} parent ${node.parentCode} is not in the plan`);
    }
  }
  for (const item of CRITICAL_HEAD_ITEMS) {
    for (const nodeCode of item.nodeCodes) {
      if (!codes.has(nodeCode)) throw coded('PLAN_ITEM_NODE_MISSING', `${item.name} links to unknown node ${nodeCode}`);
    }
  }
  return { rootCode: ROOT_CODE, nodes, items: CRITICAL_HEAD_ITEMS };
}

function planTotals(plan) {
  const byDepth = { 1: 0, 2: 0, 3: 0 };
  for (const node of plan.nodes) byDepth[node.depth] += 1;
  return {
    nodes: plan.nodes.length, subsystems: byDepth[1], mainComponents: byDepth[2],
    subComponents: byDepth[3], criticalItems: plan.items.length,
    plannedLinks: plan.items.reduce((sum, item) => sum + item.nodeCodes.length, 0)
  };
}

// Mirror of server/equipment-structure.js createStructureNode INSERT.
// updated_by stays NULL on purpose (no FK to a script actor).
const INSERT_NODE_SQL =
  `INSERT INTO assets(id,parent,code,name,type,cls,status,crit,maker,model,serial,ext,category_id,sort_order,
     is_active,record_status,updated_by,updated_at)
   VALUES($1,$2,$3,$4,'eq',$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,true,'complete',NULL,now()) RETURNING id,code,parent,row_version`;
const FIND_BY_CODE_SQL = 'SELECT id,code,parent,name,ext,row_version,deleted_at FROM assets WHERE code=$1';
const ROOT_SQL =
  `SELECT id,code,name,type,parent,category_id,row_version,deleted_at FROM assets
    WHERE upper(code)=upper($1) AND type='eq' AND deleted_at IS NULL ORDER BY id`;
const CHILDREN_SQL = "SELECT code FROM assets WHERE parent=$1 AND type='eq' AND deleted_at IS NULL";
const BUMP_VERSION_SQL = 'UPDATE assets SET row_version=COALESCE(row_version,1)+1 WHERE id=$1';
const DESCENDANTS_SQL =
  `WITH RECURSIVE sub AS (
     SELECT id FROM assets WHERE parent=$1 AND type='eq' AND deleted_at IS NULL
     UNION ALL SELECT a.id FROM assets a JOIN sub ON a.parent=sub.id
       WHERE a.type='eq' AND a.deleted_at IS NULL)
   SELECT count(*)::int total FROM sub`;
const FIND_ITEM_BY_NAME_SQL = 'SELECT id,code,name FROM items WHERE name=$1 AND deleted_at IS NULL ORDER BY id';
// Same counter convention as server/inventory-service.js nextNumber().
const NEXT_ITEM_CODE_SQL =
  `INSERT INTO maintenance_counters(name, value) VALUES('item', 1)
    ON CONFLICT(name) DO UPDATE SET value = maintenance_counters.value + 1
    RETURNING value`;
const INSERT_ITEM_SQL =
  `INSERT INTO items(id,code,name,unit,stock,min_stock,price,loc,cat)
   VALUES($1,$2,$3,$4,0,$5,0,NULL,'عمومی') RETURNING id,code,name`;
const INSERT_LINK_SQL =
  `INSERT INTO asset_spare_parts(asset_id,item_id,relation_type,quantity_required,notes)
   VALUES($1,$2,'key-spare',NULL,$3)
   ON CONFLICT(asset_id,item_id) DO NOTHING RETURNING asset_id`;

async function fetchRoot(client, { forUpdate = false } = {}) {
  const { rows } = await client.query(forUpdate ? `${ROOT_SQL} FOR UPDATE` : ROOT_SQL, [ROOT_CODE]);
  if (rows.length !== 1) {
    throw coded('ROOT_EQUIPMENT_NOT_FOUND_OR_AMBIGUOUS', `${ROOT_CODE}: expected exactly 1 active equipment row, found ${rows.length}; aborting`);
  }
  return rows[0];
}

function assertNoForeignChildren(children, plan) {
  const planned = new Set(plan.nodes.filter(node => node.depth === 1).map(node => node.code.toUpperCase()));
  const foreign = (children || []).map(row => row.code).filter(Boolean)
    .filter(code => !planned.has(String(code).toUpperCase()));
  if (foreign.length) {
    throw coded('STRUCTURE_CONFLICT_EXISTING_TREE',
      `${ROOT_CODE} already has structure children (${foreign.slice(0, 5).join(', ')}) outside this plan; refusing to build a parallel tree`);
  }
}

function assertUsableExisting(existing, expectedParentId, node) {
  if (existing.deleted_at) throw coded('STRUCTURE_CODE_CONFLICT', `${node.code} already exists but is deleted; refusing to reuse it`);
  if (String(existing.parent || '') !== String(expectedParentId)) {
    throw coded('STRUCTURE_CODE_CONFLICT', `${node.code} already exists under a different parent; refusing to move it`);
  }
  const ext = existing.ext && typeof existing.ext === 'object' ? existing.ext : {};
  const storedKind = ext.structureKind || ext.nodeKind || '';
  if (storedKind && storedKind !== node.kind) {
    throw coded('STRUCTURE_CODE_CONFLICT', `${node.code} already exists with kind ${storedKind}, expected ${node.kind}`);
  }
  if (existing.name && String(existing.name) !== node.name) {
    throw coded('STRUCTURE_CODE_CONFLICT', `${node.code} already holds a different name ("${existing.name}"); refusing to overwrite`);
  }
}

async function nextItemCode(client) {
  const { rows } = await client.query(NEXT_ITEM_CODE_SQL);
  return `SP-${String(rows[0].value).padStart(6, '0')}`;
}

// Read-only dry-run collection (call inside a READ ONLY transaction).
async function collectDryRun(client, plan) {
  const root = await fetchRoot(client);
  const { rows: children } = await client.query(CHILDREN_SQL, [root.id]);
  assertNoForeignChildren(children, plan);
  const existingCodes = new Set();
  for (const node of plan.nodes) {
    const { rows } = await client.query(FIND_BY_CODE_SQL, [node.code]);
    if (rows[0]) existingCodes.add(node.code);
  }
  const itemsToCreate = [];
  const itemsExisting = [];
  for (const item of plan.items) {
    const { rows } = await client.query(FIND_ITEM_BY_NAME_SQL, [item.name]);
    if (rows.length > 1) throw coded('ITEM_NAME_AMBIGUOUS', `${item.name}: ${rows.length} items share this exact name; resolve manually`);
    if (rows[0]) itemsExisting.push({ name: item.name, code: rows[0].code, id: rows[0].id });
    else itemsToCreate.push(item.name);
  }
  return {
    root: { id: root.id, code: root.code, name: root.name, rowVersion: Number(root.row_version) },
    nodesTotal: plan.nodes.length,
    nodesExisting: [...existingCodes],
    nodesToCreate: plan.nodes.map(node => node.code).filter(code => !existingCodes.has(code)),
    itemsExisting, itemsToCreate,
    plannedLinks: plan.items.reduce((sum, item) => sum + item.nodeCodes.length, 0)
  };
}

// Applies the full plan in one transaction. Idempotent by node code / item name.
async function applyPlan(client, plan, { actorId = 'system', actorName = 'system', expectedRootRowVersion = null } = {}) {
  const { v4: uuid } = require('uuid');
  await client.query('BEGIN');
  try {
    const root = await fetchRoot(client, { forUpdate: true });
    if (expectedRootRowVersion != null && Number(root.row_version) !== Number(expectedRootRowVersion)) {
      throw coded('ROW_VERSION_MISMATCH',
        `${ROOT_CODE} row_version is ${root.row_version}, expected ${expectedRootRowVersion}; re-run the dry-run and re-approve`);
    }
    const { rows: children } = await client.query(CHILDREN_SQL, [root.id]);
    assertNoForeignChildren(children, plan);

    const idByCode = new Map([[ROOT_CODE, root.id]]);
    const parentsToBump = new Set();
    let nodesCreated = 0; let nodesReused = 0;
    for (const node of plan.nodes) {
      const parentId = idByCode.get(node.parentCode);
      if (!parentId) throw coded('PLAN_PARENT_UNRESOLVED', `${node.code}: parent ${node.parentCode} was not created first`);
      const { rows: found } = await client.query(FIND_BY_CODE_SQL, [node.code]);
      const existing = found[0] || null;
      if (existing) {
        assertUsableExisting(existing, parentId, node);
        idByCode.set(node.code, existing.id);
        nodesReused += 1;
        continue;
      }
      const { rows } = await client.query(INSERT_NODE_SQL, [
        uuid(), parentId, node.code, node.name, null, 'active', null, null, null, null,
        JSON.stringify(extFor(node)), root.category_id || null, node.sortOrder || 0
      ]);
      idByCode.set(node.code, rows[0].id);
      nodesCreated += 1;
      parentsToBump.add(String(parentId));
    }

    let itemsCreated = 0; let itemsReused = 0; let linksCreated = 0;
    for (const item of plan.items) {
      const { rows: foundItems } = await client.query(FIND_ITEM_BY_NAME_SQL, [item.name]);
      if (foundItems.length > 1) throw coded('ITEM_NAME_AMBIGUOUS', `${item.name}: ${foundItems.length} items share this exact name; resolve manually`);
      let itemId;
      if (foundItems[0]) { itemId = foundItems[0].id; itemsReused += 1; }
      else {
        const code = await nextItemCode(client);
        const { rows: inserted } = await client.query(INSERT_ITEM_SQL, [
          uuid(), code, item.name, item.unit || 'عدد', item.minStock == null ? 0 : Number(item.minStock)
        ]);
        itemId = inserted[0].id;
        itemsCreated += 1;
      }
      for (const nodeCode of item.nodeCodes) {
        const note = `قطعه حیاتی هد — مرجع نقشه ${item.refs}${item.note ? `؛ ${item.note}` : ''} (mapping B1P02)`;
        const { rows: linked } = await client.query(INSERT_LINK_SQL, [idByCode.get(nodeCode), itemId, note]);
        linksCreated += linked.length;
      }
    }

    for (const parentId of parentsToBump) await client.query(BUMP_VERSION_SQL, [parentId]);

    const { rows: counted } = await client.query(DESCENDANTS_SQL, [root.id]);
    if (counted[0].total < plan.nodes.length) {
      throw coded('VERIFY_FAILED', `${ROOT_CODE} structure incomplete inside transaction: ${counted[0].total} < ${plan.nodes.length}`);
    }

    const summary = {
      rootId: root.id, rootRowVersionBefore: Number(root.row_version),
      nodesCreated, nodesReused, itemsCreated, itemsReused, linksCreated,
      parentsBumped: parentsToBump.size
    };
    await client.query(
      `INSERT INTO audit_x(id,t,u,uid,role,action,mod,entity,note,before,after)
       VALUES($1,now(),$2,$3,'system','b1p02-structure-apply','assets',$4,$5,$6::jsonb,$7::jsonb)`,
      [
        `b1p02-structure-apply-${Date.now()}`, actorName, actorId, ROOT_CODE,
        'اجرای mapping نهایی ساختار B1P02 (۸۲ گره) و ایجاد اقلام حیاتی هد برای تأمین؛ بدون حذف یا تغییر سوابق',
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
      if (!value || !/^\d+$/.test(value)) throw coded('ROOT_ROW_VERSION_INVALID', '--root-row-version needs a non-negative integer');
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
    console.error('Usage: node scripts/apply-b1p02-structure.js [--apply --backup <path> --root-row-version <n>]');
    process.exitCode = 1;
    return;
  }
  if (args.help) {
    console.log('Creates the approved 82-node B1P02 structure and 15 critical head-part items. Dry-run (read-only) unless --apply --backup <path> is given.');
    return;
  }
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not configured. No plan possible.');
    process.exitCode = 1;
    return;
  }
  let backup = null;
  if (args.apply) {
    const { assertBackup } = require('../server/update-service');
    backup = assertBackup(args.backup);
    console.log(`Backup verified: ${backup.storagePath} (${backup.bytes} bytes, sha256 ${backup.checksum.slice(0, 12)}…)`);
  }
  const plan = buildPlan();
  const totals = planTotals(plan);
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    if (!args.apply) {
      await client.query('BEGIN TRANSACTION READ ONLY');
      try {
        const dry = await collectDryRun(client, plan);
        console.log(`DRY-RUN B1P02: root=${dry.root.id} rowVersion=${dry.root.rowVersion} nodes=${totals.nodes} (subsystems ${totals.subsystems}, main ${totals.mainComponents}, sub ${totals.subComponents})`);
        console.log(`  structure nodes to create: ${dry.nodesToCreate.length}; already existing: ${dry.nodesExisting.length}`);
        console.log(`  critical head items to create: ${dry.itemsToCreate.length}; already existing: ${dry.itemsExisting.length}; planned links: ${dry.plannedLinks}`);
        for (const name of dry.itemsToCreate) console.log(`    + item: ${name}`);
        for (const item of dry.itemsExisting) console.log(`    = item exists: ${item.code} ${item.name}`);
        console.log('DRY-RUN complete: READ ONLY, no rows were written.');
      } finally {
        await client.query('ROLLBACK').catch(() => {});
      }
      return;
    }
    const summary = await applyPlan(client, plan, { expectedRootRowVersion: args.rootRowVersion });
    console.log(`APPLIED B1P02: nodes +${summary.nodesCreated} (reused ${summary.nodesReused}), items +${summary.itemsCreated} (reused ${summary.itemsReused}), links +${summary.linksCreated}`);
    const { rows } = await client.query(DESCENDANTS_SQL, [summary.rootId]);
    console.log(`VERIFY B1P02: structure rows under root = ${rows[0].total} (expected >= ${totals.nodes}); root rowVersion ${summary.rootRowVersionBefore} -> bumped ${summary.parentsBumped} parent(s)`);
    if (rows[0].total < totals.nodes) {
      console.error('VERIFY_FAILED: structure still incomplete after apply');
      process.exitCode = 1;
    }
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error('B1P02 structure apply failed:', error.code || error.message || String(error));
    process.exitCode = 1;
  });
}

module.exports = {
  ROOT_CODE, ROOT_ID, RAW_SUBSYSTEMS, CRITICAL_HEAD_ITEMS,
  buildPlan, planTotals, collectDryRun, applyPlan, parseArgs, extFor
};
