'use strict';

/**
 * Phase-2 precise-data entry, machine 1 first: record the manufacturer plate
 * of B1P01 (DUT Korea) read from the plate photo taken 2026-12-26.
 *
 * Plate transcription (verbatim):
 *   DUT — Solution for polyurethane
 *   Model:        High pressure foam injecton   [sic — plate spelling]
 *   Serial No.:   F-00150915-926
 *   Capacity:     35 (Kg/Min)
 *   Date:         2015
 *   Dut korea:    173 Hwajeohsandan 1-Ro Gangseo-Gu Busan Republic of Korea, 46741
 *   Tel:          +82-51-202-0526
 *   Fax:          +82-51-202-0647
 *   E-mail:       webmaster@dutkorea.com
 * The wide machine photo from the same day is suitable for attaching to the
 * equipment dossier (شناسنامه) via the UI documents tab.
 *
 * What this script does (root row B1P01 only):
 * - serial: FILLED from the plate when empty (live value is null). A
 *   different non-empty serial is a blocking conflict.
 * - maker: filled only when empty (expected already "DUT Korea"); a
 *   different non-empty maker is a blocking conflict.
 * - year: filled with 2015 only when empty (live value is ۱۳۹۴, consistent
 *   with the plate date; a present value is never overwritten).
 * - model column: NOT changed — the plate model text is generic
 *   ("High pressure foam injecton") while the recorded model is the
 *   commercial "MAMIX 12/28"; the plate text is kept verbatim in the note.
 * - ext.manufacturerPlate: structured plate record (traceability).
 * - ext.masterNotes: plate block appended under a marker (existing text
 *   preserved verbatim), including the capacity discrepancy flag: plate
 *   capacity 35 Kg/Min (≈583 g/s) vs the previously recorded capacity
 *   (۹۰۰ گرم/ثانیه in ext.capacity / power). The recorded capacity is NOT
 *   overwritten — which figure is authoritative (machine rated output vs
 *   head shot rate) needs the user's decision, ideally with the B1P02 plate
 *   for symmetry.
 *
 * Safety contract (same pattern as the previous scripts):
 * - Dry-run by default: READ ONLY transaction, prints the exact plan.
 * - --apply requires --backup <fresh local dump> (assertBackup gate, 24h)
 *   and --root-row-version <B1P01 row_version from the dry-run>.
 * - One transaction; FOR UPDATE lock + row_version guard; blocking conflicts
 *   abort before any write. Idempotent via the marker + structured record.
 * - Structure, PM plans, instruments, spare relations untouched.
 *   Production is never targeted by this runbook (Preview only).
 *
 * Usage (inside the Preview app container):
 *   node scripts/record-b1p01-plate.js                         # dry-run
 *   node scripts/record-b1p01-plate.js --apply --backup backups/<dump> --root-row-version <n>
 */

const path = require('node:path');

const ROOT_CODE = 'B1P01';
const ROOT_ID = 'b1-eq-p01';
const MARKER = '[پلاک سازنده دستگاه ۱ 2026-12-26]';
const SOURCE_TAG = 'b1p01-manufacturer-plate-2026-12-26';

const PLATE = Object.freeze({
  maker: 'DUT Korea',
  modelText: 'High pressure foam injecton',
  serial: 'F-00150915-926',
  capacityKgMin: 35,
  date: '2015',
  address: '173 Hwajeohsandan 1-Ro Gangseo-Gu Busan Republic of Korea, 46741',
  tel: '+82-51-202-0526',
  fax: '+82-51-202-0647',
  email: 'webmaster@dutkorea.com'
});

function coded(code, message) {
  return Object.assign(new Error(message || code), { code });
}

function extOf(row) {
  if (!row || row.ext == null) return {};
  if (typeof row.ext === 'string') {
    try { const parsed = JSON.parse(row.ext); return parsed && typeof parsed === 'object' ? parsed : {}; }
    catch { return {}; }
  }
  return row.ext;
}

function plateNoteText(storedCapacity) {
  const capacityLine = storedCapacity
    ? `ظرفیت پلاک (35 Kg/Min ≈ 583 گرم/ثانیه) با مقدار ثبت‌شده قبلی ظرفیت («${storedCapacity}») ناهمخوان است و بدون تأیید کاربر جایگزین نشد — تعیین تکلیف اینکه کدام معیار (ظرفیت نامی ماشین یا دبی هد) مرجع است، نیازمند تصمیم کاربر و ترجیحاً عکس پلاک دستگاه ۲ برای تقارن است.`
    : 'ظرفیت پلاک (35 Kg/Min) در ext.capacity ثبت شد.';
  return `${MARKER} خوانش مستقیم پلاک سازنده DUT از عکس 2026-12-26: Model: ${PLATE.modelText}؛ Serial No.: ${PLATE.serial}؛ Capacity: ${PLATE.capacityKgMin} Kg/Min؛ Date: ${PLATE.date}. سازنده: ${PLATE.maker}، ${PLATE.address}؛ Tel: ${PLATE.tel}؛ Fax: ${PLATE.fax}؛ E-mail: ${PLATE.email}. سریال در ستون serial ثبت شد؛ مدل تجاری ثبت‌شده (MAMIX 12/28) دست‌نخورده ماند چون متن مدل روی پلاک توصیفی عمومی است. سال ثبت‌شده (۱۳۹۴) با تاریخ پلاک (2015) سازگار است. ${capacityLine} عکس عریض دستگاه ۱ (2026-12-26) برای پیوست شناسنامه قابل استفاده اعلام شده است.`;
}

function samePlateRecord(value) {
  if (!value || typeof value !== 'object') return false;
  return Object.keys(PLATE).every(key => String(value[key]) === String(PLATE[key]));
}

// Pure planner for the B1P01 root row. Returns { patch, extPatch, conflicts,
// flags } — patch is column-level ({serial?, maker?, year?}), extPatch is the
// ext merge object. flags are non-blocking observations printed in dry-run.
function buildPlateActions(rootRow) {
  const patch = {};
  const extPatch = {};
  const conflicts = [];
  const flags = [];
  const ext = extOf(rootRow);

  const fillColumn = (column, plateValue) => {
    const current = rootRow[column];
    if (current == null || String(current).trim() === '') patch[column] = plateValue;
    else if (String(current) !== String(plateValue)) {
      conflicts.push(`${column}: live value "${current}" != plate "${plateValue}"; refusing to overwrite`);
    }
  };
  fillColumn('serial', PLATE.serial);
  fillColumn('maker', PLATE.maker);
  if (rootRow.year == null || String(rootRow.year).trim() === '') patch.year = PLATE.date;
  else if (String(rootRow.year) !== PLATE.date) {
    flags.push(`year: stored "${rootRow.year}" kept (consistent with plate Date ${PLATE.date}); not overwritten`);
  }

  if (!samePlateRecord(ext.manufacturerPlate)) {
    if (ext.manufacturerPlate) {
      conflicts.push('ext.manufacturerPlate: a different plate record already exists; refusing to overwrite');
    } else {
      extPatch.manufacturerPlate = { ...PLATE };
    }
  }

  const storedCapacity = ext.capacity ? String(ext.capacity) : '';
  if (!storedCapacity) extPatch.capacity = `${PLATE.capacityKgMin} Kg/Min`;
  else {
    flags.push(`capacity: plate ${PLATE.capacityKgMin} Kg/Min (≈583 g/s) differs from recorded "${storedCapacity}"; recorded value kept pending user decision`);
  }

  const masterNotes = ext.masterNotes ? String(ext.masterNotes) : '';
  if (!masterNotes.includes(MARKER)) {
    extPatch.masterNotes = masterNotes ? `${masterNotes}\n${plateNoteText(storedCapacity)}` : plateNoteText(storedCapacity);
  }

  return { patch, extPatch, conflicts, flags };
}

function planTotals(plan) {
  const hasActions = Object.keys(plan.patch).length > 0 || Object.keys(plan.extPatch).length > 0;
  return {
    actions: hasActions ? 1 : 0,
    fields: [...Object.keys(plan.patch), ...Object.keys(plan.extPatch).map(k => `ext.${k}`)],
    conflicts: plan.conflicts.length,
    flags: plan.flags.length,
    alreadyApplied: !hasActions && plan.conflicts.length === 0
  };
}

// ---------------------------------------------------------------------------
// DB layer (Preview only). SQL mirrors scripts/enrich-b1p01-b1p02.js.
// ---------------------------------------------------------------------------
const ROOT_SQL =
  `SELECT id,code,name,type,parent,category_id,row_version,deleted_at,ext,maker,model,serial,year
    FROM assets WHERE upper(code)=upper($1) AND type='eq' AND deleted_at IS NULL ORDER BY id`;
const UPDATE_ROOT_SQL =
  `UPDATE assets SET serial=COALESCE($1,serial), maker=COALESCE($2,maker), year=COALESCE($3,year),
     ext=COALESCE(ext,'{}'::jsonb) || $4::jsonb,
     row_version=COALESCE(row_version,1)+1, updated_at=now()
   WHERE id=$5 AND row_version=$6 RETURNING id,code,serial,maker,year,row_version`;

async function fetchRoot(client, { forUpdate = false } = {}) {
  const { rows } = await client.query(forUpdate ? `${ROOT_SQL} FOR UPDATE` : ROOT_SQL, [ROOT_CODE]);
  if (rows.length !== 1) {
    throw coded('ROOT_EQUIPMENT_NOT_FOUND_OR_AMBIGUOUS', `${ROOT_CODE}: expected exactly 1 active equipment row, found ${rows.length}; aborting`);
  }
  if (String(rows[0].id) !== ROOT_ID) {
    throw coded('ROOT_ID_MISMATCH', `${ROOT_CODE}: live id ${rows[0].id} != expected ${ROOT_ID}; aborting`);
  }
  return rows[0];
}

async function collectPlan(client, { forUpdate = false } = {}) {
  const root = await fetchRoot(client, { forUpdate });
  const plan = buildPlateActions(root);
  return { root, plan };
}

async function applyPlan(client, { expectedRootRowVersion, actorId = 'system', actorName = 'system' } = {}) {
  // Declared BEFORE the transaction block on purpose (counters-before-BEGIN
  // regression guard from the first mirror --apply failure).
  let updated = 0;
  await client.query('BEGIN');
  try {
    const collected = await collectPlan(client, { forUpdate: true });
    const { plan } = collected;
    if (Number(collected.root.row_version) !== Number(expectedRootRowVersion)) {
      throw coded('ROOT_ROW_VERSION_MISMATCH',
        `${ROOT_CODE} row_version is ${collected.root.row_version}, expected ${expectedRootRowVersion} from the dry-run; aborting`);
    }
    if (plan.conflicts.length) {
      throw coded('PLATE_RECORD_CONFLICT', plan.conflicts.join('; '));
    }
    const totals = planTotals(plan);
    if (totals.actions) {
      const { rows } = await client.query(UPDATE_ROOT_SQL, [
        plan.patch.serial || null, plan.patch.maker || null, plan.patch.year || null,
        JSON.stringify(plan.extPatch), collected.root.id, Number(collected.root.row_version)
      ]);
      if (!rows[0]) throw coded('ROW_VERSION_MISMATCH', `${ROOT_CODE}: row_version changed concurrently; aborting`);
      updated = 1;

      const verify = await fetchRoot(client, { forUpdate: true });
      const verifyExt = extOf(verify);
      if (String(verify.serial) !== PLATE.serial) {
        throw coded('VERIFY_SERIAL_MISMATCH', `${ROOT_CODE}: serial after apply is "${verify.serial}", expected ${PLATE.serial}; aborting`);
      }
      if (!String(verifyExt.masterNotes || '').includes(MARKER)) {
        throw coded('VERIFY_PLATE_NOTE_MISSING', `${ROOT_CODE}: plate marker missing from masterNotes after apply; aborting`);
      }
    }

    const summary = {
      updated,
      fields: totals.fields,
      flags: plan.flags,
      rootRowVersionBefore: Number(collected.root.row_version)
    };
    await client.query(
      `INSERT INTO audit_x(id,t,u,uid,role,action,mod,entity,note,before,after)
       VALUES($1,now(),$2,$3,'system','b1p01-manufacturer-plate','assets',$4,$5,$6::jsonb,$7::jsonb)`,
      [
        `b1p01-manufacturer-plate-${Date.now()}`, actorName, actorId, 'B1P01',
        'ثبت اطلاعات پلاک سازنده دستگاه ۱ (DUT Korea، سریال F-00150915-926، ظرفیت 35 Kg/Min، ساخت 2015) از عکس پلاک 2026-12-26 در شناسنامه ریشه؛ ظرفیت ثبت‌شده قبلی به‌علت ناهمخوانی با پلاک بدون تأیید کاربر جایگزین نشد',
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
    console.error('Usage: node scripts/record-b1p01-plate.js [--apply --backup <path> --root-row-version <n>]');
    process.exitCode = 1;
    return;
  }
  if (args.help) {
    console.log('Record B1P01 manufacturer plate (serial/capacity/date) into the dossier root. Dry-run (read-only) unless --apply --backup <path> --root-row-version <n> is given.');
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
        const totals = planTotals(collected.plan);
        console.log(`DRY-RUN B1P01 plate record: B1P01 rowVersion=${collected.root.row_version} serial=${collected.root.serial || '(empty)'} maker=${collected.root.maker || '(empty)'} year=${collected.root.year || '(empty)'} model=${collected.root.model || '(empty)'}`);
        console.log(`  state: ${totals.alreadyApplied ? 'already-applied' : 'pending'}; actions: ${totals.actions}${totals.fields.length ? ` (${totals.fields.join(', ')})` : ''}; conflicts: ${totals.conflicts}; flags: ${totals.flags}`);
        for (const flag of collected.plan.flags) console.log(`  FLAG: ${flag}`);
        for (const conflict of collected.plan.conflicts) console.log(`  CONFLICT: ${conflict}`);
        console.log('DRY-RUN complete: READ ONLY, no rows were written.');
      } finally {
        await client.query('ROLLBACK').catch(() => {});
      }
      return;
    }
    const summary = await applyPlan(client, { expectedRootRowVersion: args.rootRowVersion });
    console.log(`APPLIED B1P01 plate record: updated=${summary.updated} fields=[${summary.fields.join(', ')}]`);
    for (const flag of summary.flags) console.log(`  FLAG: ${flag}`);
    console.log('VERIFY: re-run the dry-run (expect already-applied). Attach the wide machine photo via the UI documents tab of the B1P01 dossier.');
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error('B1P01 plate record failed:', error.code || error.message || String(error));
    process.exitCode = 1;
  });
}

module.exports = {
  ROOT_CODE, ROOT_ID, MARKER, SOURCE_TAG, PLATE,
  buildPlateActions, planTotals, plateNoteText,
  collectPlan, applyPlan, parseArgs
};
