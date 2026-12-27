'use strict';

/**
 * Reviewed data enrichment for B1P01 + B1P02 (injection machines) — P1/P2.
 *
 * Purpose: make the recorded technical data of the two injection machines
 * precise using ONLY confirmed sources. Nothing is deleted, merged or
 * re-parented; PM plans, history and existing spare relations are untouched
 * (the single exception is ADDING the already grade-confirmed hydraulic-oil
 * item 503349 as a spare link on the two oil nodes — idempotent).
 *
 * Sources (see docs/B1P01-B1P02-RECONCILIATION-FA.md):
 * - User confirmations 2026-12-25: pump flow 27 L/min; hydraulic tank 70 L
 *   (one power pack per machine); the 16-litre dosing-pump row is correct;
 *   oil item 503349 is ISO VG 68; installed heads B1P01 = DHV1218-2K,
 *   B1P02 = DHV1625-2K (B1P02 model-name mismatch kept visible, plate photo
 *   still pending). The pump-motor power confirmed then (4.5 kW) conflicted
 *   with the physical nameplate read on 2026-12-26 (Hydro-Tek Y2A160M5,
 *   5.5 kW); on 2026-12-26 the user finally confirmed the plate value
 *   (5.5 kW) is correct, superseding the earlier 4.5 kW confirmation
 *   (both values stay documented in the node notes for audit trail).
 * - Physical photo audit 2026-12-26 (shared hydraulic powerpack parts):
 *   Hydro-Tek motor (plate clearly 5.5 kW; model stamp partly worn), SHC/SEJIN
 *   return filter SMP-08-25μ, Super Green/SJ accumulator stamped V4L /
 *   PS 350 bar, Rextour 4WE valve, Koman DN12 hose (WP 275 bar); B1P01 oil
 *   cooler = DJC (green shell), B1P02 oil cooler = black horizontal tube
 *   (maker plate unreadable). Pump plate and BFG warehouse codes for these
 *   parts are still NOT confirmed.
 * - Internal BFG sheet photo ("فرم سرد", received 2026-12-25): power pack
 *   with cooling system + bypass valve, 250 L material tanks, heads 500 g/s.
 * - Calibration list BFG-FR-85-V0 (file "لیست کالیبراسیون فوم 1402.pdf"):
 *   per machine 4x PT100 + 2 analog tank gauges + 5 digital pressure gauges,
 *   external yearly calibration. Instrument register completion below maps
 *   B1P01's two existing pressure records to the analog tank gauges and
 *   creates the 5 digital ones; the two extra B1P01 PT100 records are created
 *   as FC-008/FC-009 (exact FC-to-node assignment stays NEEDS_CONFIRMATION).
 *
 * Safety contract (same pattern as scripts/apply-b1p02-structure.js):
 * - Dry-run by default: READ ONLY transaction, prints the exact plan.
 * - --apply requires --backup <fresh local dump> (assertBackup gate, 24h).
 * - One transaction for both machines; per-row FOR UPDATE + row_version
 *   guard; any missing target node or non-empty conflicting specification
 *   aborts the whole run (nothing half-applied).
 * - Idempotent: filled specifications are never overwritten, appended notes
 *   carry a marker, instruments are skipped by code, the oil link uses
 *   ON CONFLICT DO NOTHING.
 * - technicalSpecification is only FILLED when empty. A different non-empty
 *   value is reported as a conflict and aborts an --apply run.
 *
 * Usage (Preview 8082 only; run inside the Preview app container):
 *   node scripts/enrich-b1p01-b1p02.js                                    # dry-run
 *   node scripts/enrich-b1p01-b1p02.js --apply --backup backups/<dump>   # apply
 */

const path = require('node:path');

const MARKER = '[تکمیل دقیق 2026-12-25]';
const SOURCE = 'b1p01-b1p02-enrichment-20251225';
const ROOTS = Object.freeze({ B1P01: 'b1-eq-p01', B1P02: 'b1-eq-p02' });
const OIL_ITEM_CODE = '503349';
const INSTRUMENT_CLS = 'کالیبراسیون خارجی سالانه (BFG-FR-85-V0)';
const INSTRUMENT_TYPE = 'working'; // matches the existing B1P01 instrument rows

function coded(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

// ---------------------------------------------------------------------------
// Root-level notes + legacy keyParts corrections (both roots carry the same
// wrong seed strings: "405kW" and the 60 L power pack).
// ---------------------------------------------------------------------------
const ROOT_ENRICHMENTS = Object.freeze([
  {
    root: 'B1P01',
    masterNote: 'هد نصب‌شده طبق تأیید کاربر (2026-12-25): DHV1218-2K. ظرفیت ثبت‌شده ۹۰۰ گرم/ثانیه. روغن هیدرولیک ISO VG 68 (قلم انبار 503349). پمپ هیدرولیک ۲۷ L/min؛ الکتروموتور طبق پلاک فیزیکی خوانده‌شده (2026-12-26): Hydro-Tek Y2A160M5 ‏۵.۵ kW — کاربر مقدار پلاک را در 2026-12-26 نهایی تأیید کرد و مقدار ۴.۵ kW تأییدشده قبلی منسوخ شد. پاورپک ۷۰ لیتری (هر دستگاه یک واحد).',
    keyPartFixes: [
      ['پک هیدرولیک ۶۰L', 'پک هیدرولیک ۷۰L'],
      ['الکتروموتور ۴۰۵kW', 'الکتروموتور ۵.۵kW (پلاک Hydro-Tek)']
    ]
  },
  {
    root: 'B1P02',
    masterNote: 'هد نصب‌شده طبق تأیید کاربر (2026-12-25): DHV1625-2K — توجه: نام مدل ثبت‌شده MAMIX 12/28-DV1218 است و با مدل هد ناهمخوانی دارد؛ نیازمند عکس پلاک. ظرفیت ثبت‌شده ۵۰۰ گرم/ثانیه. روغن هیدرولیک ISO VG 68 (قلم انبار 503349). پمپ هیدرولیک ۲۷ L/min؛ الکتروموتور طبق پلاک فیزیکی خوانده‌شده (2026-12-26): Hydro-Tek Y2A160M5 ‏۵.۵ kW — کاربر مقدار پلاک را در 2026-12-26 نهایی تأیید کرد و مقدار ۴.۵ kW تأییدشده قبلی منسوخ شد. پاورپک ۷۰ لیتری (هر دستگاه یک واحد).',
    keyPartFixes: [
      ['پک هیدرولیک ۶۰L', 'پک هیدرولیک ۷۰L'],
      ['الکتروموتور ۴۰۵kW', 'الکتروموتور ۵.۵kW (پلاک Hydro-Tek)']
    ]
  }
]);

// ---------------------------------------------------------------------------
// Node enrichments. `spec` fills technicalSpecification ONLY when empty.
// `note` is appended to structureNotes (existing text preserved verbatim).
// `renameFrom/renameTo` corrects an objectively wrong node name; the rename
// is applied only when the live name still equals renameFrom exactly.
// `invCandidate` sets ext.inventoryCodeCandidate (traceability only, mirroring
// apply-b1p02-structure.js — it never creates a spare relation by itself).
// ---------------------------------------------------------------------------
const NODE_ENRICHMENTS = Object.freeze([
  // --- B1P01 hydraulics -----------------------------------------------------
  {
    root: 'B1P01', code: 'B1P01.03.02.01',
    renameFrom: 'پمپ هیدرولیک 22لیتری (7.5KW)',
    renameTo: 'پمپ هیدرولیک ۲۷L/min (۵.۵kW پلاک)',
    spec: 'دبی پمپ ۲۷ لیتر بر دقیقه (تأیید کاربر)؛ الکتروموتور Hydro-Tek مدل Y2A160M5، ‏۵.۵ kW، سه‌فاز ۵۰Hz، ‏۱۴۴۵rpm، ‏۳۸۰/۴۰۰V (۱۲٫۲/۱۱٫۱A)، ‏cosφ ۰٫۸۳، کار دائم S1 (پلاک فیزیکی، عکس 2026-12-26)',
    note: 'نام و مقادیر قبلی گره (۲۲ لیتری / ۷.۵kW) اصلاح شد. توان موتور روی پلاک به‌وضوح ۵.۵kW خوانده می‌شود؛ مقدار ۴.۵kW قبلاً هم توسط کاربر تأیید شده بود، ولی کاربر در 2026-12-26 مقدار پلاک ۵.۵kW را نهایی تأیید کرد و مقدار قبلی منسوخ شد (سابقه هر دو مقدار برای ردّ ممیزی نگه داشته می‌شود). این گره با B1P01.03.04 هم‌ارز/تکراری است؛ ادغام انجام نمی‌شود. پلاک خود پمپ (دبی/سایز) هنوز خوانده نشده است.',
    brand: 'Hydro-Tek'
  },
  {
    root: 'B1P01', code: 'B1P01.03.04',
    spec: 'دبی پمپ ۲۷ لیتر بر دقیقه (تأیید کاربر)؛ الکتروموتور Hydro-Tek مدل Y2A160M5، ‏۵.۵ kW، سه‌فاز ۵۰Hz، ‏۱۴۴۵rpm، ‏۳۸۰/۴۰۰V (۱۲٫۲/۱۱٫۱A)، ‏cosφ ۰٫۸۳، کار دائم S1 (پلاک فیزیکی، عکس 2026-12-26)',
    note: 'هم‌ارز با B1P01.03.02.01 (تکرار ساختاری موجود؛ ادغام/حذف انجام نمی‌شود). مشخصه خرید قبلی (۲۲L / ۷.۵kW) منسوخ است. توان موتور ۵.۵kW پلاک است؛ کاربر آن را در 2026-12-26 نهایی تأیید کرد و مقدار قبلی ۴.۵kW منسوخ شد — مثل گره هم‌ارز.',
    brand: 'Hydro-Tek'
  },
  {
    root: 'B1P01', code: 'B1P01.03.02',
    spec: 'پاورپک هیدرولیک یک واحد ۷۰ لیتری برای دستگاه؛ پمپ ۲۷ L/min با الکتروموتور Hydro-Tek ‏۵.۵ kW (پلاک 2026-12-26)؛ خنک‌کن روغن DJC (Dae Jin Cooler) پوسته سبز، تست فشار ~۱۰ kg/cm²؛ شیر بای‌پس طبق شیت فرم سرد',
    note: 'حجم ۷۰ لیتر تأیید مستقیم کاربر. توان موتور روی پلاک ۵.۵kW است و کاربر آن را در 2026-12-26 نهایی تأیید کرد (تأیید قبلی ۴.۵kW منسوخ شد). مشخصات خنک‌کن B1P01 از عکس فیزیکی 2026-12-26.'
  },
  {
    root: 'B1P01', code: 'B1P01.03.01.07',
    spec: 'پاورپک هیدرولیک یک واحد ۷۰ لیتری برای دستگاه؛ پمپ ۲۷ L/min با الکتروموتور Hydro-Tek ‏۵.۵ kW (پلاک 2026-12-26)؛ خنک‌کن روغن DJC (Dae Jin Cooler) پوسته سبز، تست فشار ~۱۰ kg/cm²؛ شیر بای‌پس طبق شیت فرم سرد',
    note: 'گره تکراری پک هیدرولیک (هم‌ارز B1P01.03.02)؛ مشخصات یکسان ثبت شد، ادغام انجام نمی‌شود. توان موتور ۵.۵kW پلاک با تأیید نهایی کاربر (2026-12-26) مثل گره اصلی ثبت شده است.'
  },
  {
    root: 'B1P01', code: 'B1P01.03.02.02',
    spec: 'مخزن روغن پاورپک: حجم ۷۰ لیتر — یک واحد برای هر دستگاه (تأیید مستقیم کاربر 2026-12-25)',
    note: 'عدد ۶۰ لیتر در شیت داخلی فرم سرد و seed آمده بود و با تأیید کاربر کنار گذاشته شد.'
  },
  {
    root: 'B1P01', code: 'B1P01.03.07',
    spec: 'روغن هیدرولیک ISO VG 68 — قلم انبار 503349 (تأیید گرید توسط کاربر 2026-12-25)',
    note: 'نام تجاری «هیدرومکس 68» در سوابق قبلی آمده بود. لینک قلم 503349 به این گره در همین enrichment ساخته می‌شود.',
    invCandidate: '503349'
  },
  {
    root: 'B1P01', code: 'B1P01.03.03',
    spec: 'فیلتر برگشت روغن SHC / SEJIN HYD مدل SMP-08-25μ — المنت ۲۵ میکرون، فشار کاری ۳ bar، دارای اندیکاتور گرفتگی، ساخت کره (عکس فیزیکی 2026-12-26)؛ قلم انبار کاندید 545550',
    note: 'قلم 545550 در فایل موجودی انبار (PDF) با موجودی ۳ عدد دیده شد؛ انطباق دقیق آن با مدل SMP-08-25μ نیازمند تأیید انبار است. منبع حقیقت موجودی هنوز اعلام نشده است.',
    invCandidate: '545550',
    brand: 'SHC / SEJIN HYD'
  },
  {
    root: 'B1P01', code: 'B1P01.03.01.01',
    spec: 'آکومولاتور Super Green ظرفیت ۴ لیتر — حک بدنه: V4L، فشار کاری PS 350 bar، تست PT ~۵۰۱ bar، دما تا ۸۰°C، ‏SN 48713؛ فقط نیتروژن (عکس فیزیکی 2026-12-26)',
    note: 'حجم ۴ لیتر با حک V4L روی بدنه تأیید شد. قلم کاندید 542504 در CMMS (seed) هست ولی در فایل موجودی انبار یافت نشد — وضعیت موجودی NEEDS_CONFIRMATION.',
    brand: 'Super Green / SJ'
  },
  {
    root: 'B1P01', code: 'B1P01.03.01.02',
    spec: 'گره آکومولاتور ۲ لیتری — در عکس پاورپک فقط یک آکومولاتور آبی V4L دیده شد؛ وجود/حجم این گره در نصب فعلی تأیید نشد',
    note: 'ممکن است گره قدیمی/تکراری باشد (مثل دو پک موازی در ساختار). حذف یا ادغام انجام نمی‌شود؛ نیازمند بازدید/تأیید کاربر. قلم کاندید 542505 در فایل انبار یافت نشد.',
    brand: 'Super Green / SJ'
  },
  // --- B1P01 material side --------------------------------------------------
  {
    root: 'B1P01', code: 'B1P01.01.01',
    spec: 'مخزن پلیول ۲۵۰ لیتری با متعلقات (شیت داخلی فرم سرد؛ BOM عمومی OEM نیز ۲×۲۵۰L برای دو مدار نشان می‌دهد)',
    note: 'حجم ۲۵۰ لیتر از شیت فرم سرد؛ دمای مواد ۴۵–۵۵ °C گزارش قبلی است و سند مبدأ ندارد (نیازمند تأیید فنی).'
  },
  {
    root: 'B1P01', code: 'B1P01.01.02',
    spec: 'مخزن ایزوسیانات ۲۵۰ لیتری با متعلقات (شیت داخلی فرم سرد؛ BOM عمومی OEM نیز ۲×۲۵۰L برای دو مدار نشان می‌دهد)',
    note: 'حجم ۲۵۰ لیتر از شیت فرم سرد؛ دمای مواد ۴۵–۵۵ °C گزارش قبلی است و سند مبدأ ندارد (نیازمند تأیید فنی).'
  },
  {
    root: 'B1P01', code: 'B1P01.01.06',
    spec: 'پمپ دوزینگ پیستونی محوری جابه‌جایی متغیر دستی، سری DMP شرکت DUT (سازگار با Rexroth A2VK)؛ مدل‌های کاتالوگ DMP12 با ۱۱٫۶ و DMP28 با ۲۸٫۱ cm³/rev؛ فشار کاری تا ۲۵۰ bar (کاتالوگ رسمی DUT)',
    note: 'در سوابق داخلی B1P01 پمپ DMP-028 به پلیول و DMP-012 به ایزو منتسب شده است (انتساب seed، نه تأیید پلاک). شیت فرم سرد ردیف‌های ۲۸/۲۸/۱۶ لیتری دارد و ردیف ۱۶ را کاربر درست تأیید کرده؛ تخصیص قطعی هر ردیف به مدار نیازمند پلاک پمپ است. کاتالوگ: https://pimg2.daara.co.kr/mc2/mem_img/7925/20260504/1777857095_68.pdf'
  },
  {
    root: 'B1P01', code: 'B1P01.01.06.01',
    spec: 'پمپ DMP28 ‏(کاتالوگ DUT): جابه‌جایی ماکزیمم ۲۸٫۱ cm³/rev؛ دبی در ۷۳۵rpm ‏۲۰، در ۹۷۰rpm ‏۲۶، در ۱۴۵۰rpm ‏۳۹ L/min (ویسکوزیته ۳۶mm²/s)؛ کنترل دستی MA، وزن تقریبی ۱۹kg',
    note: '«۲۸ لیتری» در نام گره به‌احتمال زیاد همان جابه‌جایی ۲۸٫۱ سی‌سی است، ولی پلاک برنجی عکس‌گرفته‌شده (2026-12-26) ساییده است: سازنده به‌احتمال Rexroth آلمان (نوشته کم‌رنگ)، حک وسط «450.15.02.32» و پایین «11.80» خوانده می‌شود و برچسب فیلدها خوانا نیست؛ مدل/جابه‌جایی از این عکس قابل اثبات نیست. سرعت واقعی و کد کامل سفارش (DMP28MA…) هنوز NEEDS_CONFIRMATION. قلم کاندید انبار 502579 در فایل موجودی انبار یافت نشد.',
    invCandidate: '502579'
  },
  {
    root: 'B1P01', code: 'B1P01.01.06.02',
    spec: 'سیل شفت و گرند پکینگ پمپ DMP — اقلام P01 SEAL و 30 GRAND PACKING در لیست قطعات کاتالوگ DUT؛ سایز دقیق متناسب با مدل نصب‌شده مشخص نیست',
    note: 'سابقه: خرابی کاسه‌نمد پمپ مواد در 2024-03-15 (تعمیر ۳ ساعته). عمر مصرفی سیل ≈۶–۱۲ ماه طبق سوابق داخلی است (بدون تأیید سازنده).'
  },
  {
    root: 'B1P01', code: 'B1P01.01.06.03',
    spec: 'پیستون‌ها و شاتون‌های پمپ DMP — اقلام 36 PISTON، ‏37 CON ROD و 10 PISTON HOUSING در لیست قطعات کاتالوگ؛ تعداد/سایز دقیق مدل نصب‌شده NEEDS_CONFIRMATION',
    note: 'منبع: لیست قطعات کاتالوگ رسمی DMP. برای خرید قطعه، کد کامل سفارش پمپ از روی پلاک لازم است.'
  },
  {
    root: 'B1P01', code: 'B1P01.01.06.04',
    spec: 'موتور Hyosung ساخت کره، تایپ HSX1604282 (پلاک): ۱۵kW چهارپل (4P)، ۳۸۰V سه‌فاز ۵۰Hz، ۱۴۶۰ دور بر دقیقه، ۳۲٫۴A، فریم 160L، کار دائم CONT، IP54، عایق کلاس F، ضریب سرویس 1.0، وزن ۱۳۶kg؛ بلبرینگ‌ها 6207ZZ / 6309ZZ',
    note: 'خوانش مستقیم پلاک موتور با عنوان کاربر «الکترو موتور پمپ پولیول دستگاه ۱» (عکس 2026-12-26). شماره سریال تا پیشوند خواناست: 1000243222006-A? L (پسوند زیر زنگ‌زدگی نامطمئن). نقشه اتصال روی پلاک: راه‌اندازی ستاره‌ای Y، کار مثلثی Δ. توان ۱۵kW و سرعت نامی ۱۴۶۰rpm با ردیف کاتالوگ DMP28 در ۱۴۵۰rpm (توان لازم حدود ۱۴kW در Δp=220bar) سازگار است، ولی به‌تنهایی مدل پمپ نصب‌شده یا سرعت کاری واقعی پمپ را ثابت نمی‌کند؛ انتساب قطعی مدل پمپ همچنان NEEDS_CONFIRMATION و نیازمند پلاک خوانای پمپ است.',
    brand: 'Hyosung'
  },
  {
    root: 'B1P01', code: 'B1P01.01.06.05',
    spec: 'کوپلینگ بین موتور و شفت پمپ DMP — سر شفت خروجی پمپ در کاتالوگ Parallel Keyed (P/PL) است؛ نوع و سایز کوپلینگ نصب‌شده NEEDS_CONFIRMATION',
    note: 'کوپلینگ مغناطیسی در BOM عمومی دستگاه آمده ولی وجود آن روی این نصب از روی مدارک فعلی قابل اثبات نیست.'
  },
  {
    root: 'B1P01', code: 'B1P01.01.03',
    spec: 'فیلتر مدار پولیول — المنت مرجع کاتالوگ دستگاه EAGE D-411B مش ۶۰/۸۰ (BOM عمومی)؛ تأیید نصب روی B1P01 ندارد',
    note: 'سابقه PM: نظافت فیلتر پولیول (2024-04-13 و در PM ماهانه/سالانه). کد انبار المنت روی مدار پولیول هنوز با قلم مشخص تطبیق داده نشده است.'
  },
  // --- B1P01 head -----------------------------------------------------------
  {
    root: 'B1P01', code: 'B1P01.01.07',
    spec: 'مدل نصب‌شده طبق تأیید کاربر (2026-12-25): DHV1218-2K',
    note: 'گره تکراری B1P01.01.05.01 با نام «mixing head 1625» در ساختار هست — ادغام/حذف انجام نمی‌شود و ناهمخوانی آن با مدل تأییدشده نیازمند عکس پلاک است. قطعات داخلی هد در مرحله جداگانه (P3) تکمیل می‌شوند.'
  },
  {
    root: 'B1P01', code: 'B1P01.01.05.01',
    spec: 'نام گره: mixing head 1625 — مدل نصب‌شده طبق تأیید کاربر DHV1218-2K اعلام شده است',
    note: 'ناهمخوانی نام گره (1625) با تأیید کاربر (DHV1218-2K) ثبت شد؛ اصلاح نام/ادغام با گره هد اصلی بدون عکس پلاک انجام نمی‌شود.'
  },
  // --- B1P01 temperature / instruments --------------------------------------
  {
    root: 'B1P01', code: 'B1P01.02.01',
    spec: 'دماسنج PT100 — لیست کالیبراسیون BFG-FR-85-V0 برای دستگاه تزریق ۱ چهار عدد PT100 ثبت کرده است (FC-006 تا FC-009)، کالیبراسیون خارجی سالانه',
    note: 'دو رکورد ابزار موجود این شاخه (پنج‌سانت/سی‌سانت) دو عدد از چهار عددند؛ نگاشت دقیق کدهای FC به پروب‌ها NEEDS_CONFIRMATION.'
  },
  {
    root: 'B1P01', code: 'B1P01.02.01.01',
    spec: 'PT100 پروب ۵ سانتی‌متری (طبق نام گره) — یکی از چهار PT100 دستگاه تزریق ۱ در لیست کالیبراسیون BFG-FR-85-V0',
    note: 'دوره کالیبراسیون طبق سند: خارجی، یک‌ساله. کد FC اختصاصی این پروب از سند قابل تشخیص نیست.'
  },
  {
    root: 'B1P01', code: 'B1P01.02.01.02',
    spec: 'PT100 پروب ۳۰ سانتی‌متری (طبق نام گره) — یکی از چهار PT100 دستگاه تزریق ۱ در لیست کالیبراسیون BFG-FR-85-V0',
    note: 'دوره کالیبراسیون طبق سند: خارجی، یک‌ساله. کد FC اختصاصی این پروب از سند قابل تشخیص نیست.'
  },
  {
    root: 'B1P01', code: 'B1P01.02.02.01',
    spec: 'المنت سه‌فاز — توان نامی در نام گره ۵kW؛ شیت فرم سرد المنت سه‌فاز ۳ کیلووات ×۴ ثبت کرده است؛ مقدار قطعی NEEDS_CONFIRMATION',
    note: 'بین نام گره (۵kW، هم‌خوان با BOM عمومی) و شیت داخلی (۳kW) تصمیم گرفته نشد؛ عکس پلاک/سند OEM لازم است.'
  },
  {
    root: 'B1P01', code: 'B1P01.05.02',
    spec: 'فشارسنج‌های دستگاه تزریق ۱ طبق BFG-FR-85-V0: دو گیج عقربه‌ای مخزن MDI/Poly هر دو رنج ۰~۱۰ bar (FC-019 DR و FC-020 FG، دقت ۰٫۰۲) + پنج فشارسنج دیجیتال FC-027 تا FC-031 (۰~۱۶×۲، ۰~۲۵۰، ۰~۴۰۰×۲) — کالیبراسیون خارجی سالانه',
    note: 'رنج گیج ≠ ستینگ فشار؛ مبدأ فشارهای کاری ۲۱۰/۲۵۰ bar هنوز سند ندارد. رکوردهای موجود «گیج/ترانسمیتر» این شاخه به‌عنوان دو گیج مخزن در نظر گرفته شده‌اند.'
  },
  {
    root: 'B1P01', code: 'B1P01.04.01.03',
    spec: 'اکچویتور کامل ۱/۴ و ۱ اینچ با شیر استیل ۳۱۶ (شیت داخلی فرم سرد)',
    note: 'قلم کاندید انبار 542508 در DB و فایل موجودی انبار یافت نشد؛ اکچویتورهای عمومی انبار سازگاری اثبات‌شده ندارند — NEEDS_CONFIRMATION.'
  },
  // --- B1P02 hydraulics ------------------------------------------------------
  {
    root: 'B1P02', code: 'B1P02.01.01',
    spec: 'دبی پمپ ۲۷ لیتر بر دقیقه (تأیید مستقیم کاربر 2026-12-25)',
    note: 'مقدار قبلی در mapping به‌صورت «۲۷L» بدون واحد نگه داشته شده بود؛ واحد L/min اکنون با تأیید کاربر قطعی شد. مدل/شماره فنی پمپ هنوز NEEDS_CONFIRMATION (پلاک).',
    invCandidate: '501350'
  },
  {
    root: 'B1P02', code: 'B1P02.01.01.01',
    spec: 'الکتروموتور Hydro-Tek مدل Y2A160M5، ‏۵.۵ kW، سه‌فاز ۵۰Hz، ‏۱۴۴۵rpm، ‏۳۸۰/۴۰۰V (۱۲٫۲/۱۱٫۱A)، ‏cosφ ۰٫۸۳، کار دائم S1 (پلاک فیزیکی، عکس 2026-12-26)',
    note: 'مقدار ۴.۵ kW قبلاً (2026-12-25) توسط کاربر تأیید شده بود و مقدار ۷.۵kW مرجع مدل دیگر و متن 405kW در seed رد شده‌اند؛ کاربر در 2026-12-26 مقدار پلاک ۵.۵kW را نهایی تأیید کرد و مقدار ۴.۵kW قبلی منسوخ شد.',
    brand: 'Hydro-Tek'
  },
  {
    root: 'B1P02', code: 'B1P02.01.02',
    spec: 'پاورپک هیدرولیک یک واحد ۷۰ لیتری برای دستگاه؛ الکتروموتور Hydro-Tek ‏۵.۵ kW (پلاک)؛ خنک‌کن روغن لوله مشکی افقی (جزئیات گره B1P02.01.08)؛ شیر بای‌پس طبق شیت فرم سرد',
    note: 'حجم ۷۰ لیتر تأیید مستقیم کاربر؛ عدد ۶۰ لیتر شیت/seed کنار گذاشته شد. توان موتور ۵.۵kW پلاک است (تأیید نهایی کاربر 2026-12-26؛ مقدار قبلی ۴.۵kW منسوخ شد).'
  },
  {
    root: 'B1P02', code: 'B1P02.01.02.01',
    spec: 'روغن هیدرولیک ISO VG 68 — قلم انبار 503349 (تأیید گرید توسط کاربر 2026-12-25)',
    note: 'لینک قلم 503349 به این گره در همین enrichment ساخته می‌شود (قبلاً عمداً لینک نشده بود چون گرید تأیید نشده بود).',
    invCandidate: '503349'
  },
  {
    root: 'B1P02', code: 'B1P02.01.08',
    spec: 'خنک‌کن روغن: لوله مشکی افقی، بست SL115، دو سر فلنجی، رنگ مشکی (عکس فیزیکی 2026-12-26)',
    note: 'پلاک سازنده خوانا نبوده است؛ برند/مدل و ظرفیت خنک‌کن NEEDS_CONFIRMATION. (خنک‌کن B1P01 جداگانه DJC تشخیص داده شد؛ این دو خنک‌کن با هم یکی فرض نمی‌شوند.)'
  },
  {
    root: 'B1P02', code: 'B1P02.01.10',
    spec: 'گیج و سنسور فشار روغن',
    note: 'در لیست کالیبراسیون BFG-FR-85-V0 ردیف مستقلی برای گیج فشار مدار روغن هیدرولیک دستگاه تزریق ۲ نیست — ثبت/نگاشت ابزار NEEDS_CONFIRMATION.'
  },
  // --- B1P02 material side ---------------------------------------------------
  {
    root: 'B1P02', code: 'B1P02.02.01',
    spec: 'مخزن پلیول ۲۵۰ لیتری با متعلقات (شیت داخلی فرم سرد؛ BOM عمومی OEM: ۲×۲۵۰L)',
    note: 'در لیست کالیبراسیون PT100های مخازن اولیه مواد P1 تا P6 جداگانه (FC-010 تا FC-015) آمده‌اند؛ انتساب به این مخزن‌ها از روی سند مشخص نیست.'
  },
  {
    root: 'B1P02', code: 'B1P02.03.01',
    spec: 'مخزن ایزوسیانات ۲۵۰ لیتری با متعلقات (شیت داخلی فرم سرد؛ BOM عمومی OEM: ۲×۲۵۰L)',
    note: 'در لیست کالیبراسیون PT100های مخازن اولیه مواد P1 تا P6 جداگانه (FC-010 تا FC-015) آمده‌اند؛ انتساب به این مخزن‌ها از روی سند مشخص نیست.'
  },
  {
    root: 'B1P02', code: 'B1P02.02.02',
    spec: 'پمپ دوزینگ پلیول — قلم کاندید انبار 502579 (DMP-028 در سوابق)'
  ,
    note: 'شیت فرم سرد ردیف پمپ پیستونی ۱۶ لیتری DUT دارد و کاربر آن را درست تأیید کرده است؛ انطباق این ردیف با پمپ پلیول یا ایزو و با قلم انبار 12/28 هنوز NEEDS_CONFIRMATION (پلاک).'
  },
  {
    root: 'B1P02', code: 'B1P02.03.02',
    spec: 'پمپ دوزینگ ایزوسیانات — قلم کاندید انبار 541048 (در فایل انبار: «پمپ رکسروت ۱۲ آلمانی» ×۱ دستگاه)',
    note: 'شیت فرم سرد ردیف پمپ پیستونی ۱۶ لیتری DUT دارد و کاربر آن را درست تأیید کرده است؛ انطباق این ردیف با پمپ ایزو و با قلم رکسروت ۱۲ هنوز NEEDS_CONFIRMATION (پلاک).'
  },
  {
    root: 'B1P02', code: 'B1P02.02.01.03',
    spec: 'سنسور دما PT100 — قلم عمومی انبار 502922؛ لیست کالیبراسیون برای دستگاه تزریق ۲ چهار PT100 ثبت کرده است (FC-009-1 تا FC-009-4)',
    note: 'این گره یکی از چهار محل PT100 در نظر گرفته شده؛ دو رکورد تکمیلی روی گره‌های مخزن/PT100 ساخته می‌شوند و نگاشت دقیق FCها NEEDS_CONFIRMATION است.',
    invCandidate: '502922'
  },
  {
    root: 'B1P02', code: 'B1P02.03.01.03',
    spec: 'سنسور دما PT100 — قلم عمومی انبار 502922؛ لیست کالیبراسیون برای دستگاه تزریق ۲ چهار PT100 ثبت کرده است (FC-009-1 تا FC-009-4)',
    note: 'این گره یکی از چهار محل PT100 در نظر گرفته شده؛ دو رکورد تکمیلی روی گره‌های مخزن/PT100 ساخته می‌شوند و نگاشت دقیق FCها NEEDS_CONFIRMATION است.',
    invCandidate: '502922'
  },
  {
    root: 'B1P02', code: 'B1P02.02.06',
    spec: 'ابزار فشار مدار مواد پلیول طبق BFG-FR-85-V0: فشارسنج دیجیتال Poly رنج ۰~۱۶ bar (FC-033) و فشارسنج دیجیتال «بالا» رنج ۰~۴۰۰ bar (FC-035) — کالیبراسیون خارجی سالانه',
    note: 'انتساب گیج «بالا» به مدار پلیول قطعی نیست و بین دو مدار تقسیم شده است — NEEDS_CONFIRMATION. رنج گیج ≠ ستینگ فشار.'
  },
  {
    root: 'B1P02', code: 'B1P02.03.06',
    spec: 'ابزار فشار مدار مواد ایزو طبق BFG-FR-85-V0: فشارسنج دیجیتال MDI رنج ۰~۲۵۰ bar (FC-032)، ISO رنج ۰~۲۵۰ bar (FC-034) و «بالا» رنج ۰~۴۰۰ bar (FC-036) — کالیبراسیون خارجی سالانه',
    note: 'عدم تقارن با دستگاه تزریق ۱ (MDI رنج ۰~۱۶ Wika) عین سند ثبت شد و اصلاح نشد — NEEDS_CONFIRMATION. رنج گیج ≠ ستینگ فشار.'
  },
  // --- B1P02 head / pneumatics / temperature ---------------------------------
  {
    root: 'B1P02', code: 'B1P02.04.01',
    spec: 'مدل نصب‌شده طبق تأیید کاربر (2026-12-25): DHV1625-2K؛ ظرفیت ثبت‌شده دستگاه ۵۰۰ گرم/ثانیه',
    note: 'توجه: نام مدل ثبت‌شده دستگاه MAMIX 12/28-DV1218 است و با مدل هد تأییدشده ناهمخوانی دارد؛ هر دو ثبت می‌مانند و رفع ناهمخوانی نیازمند عکس پلاک است. گره جداگانه DHV1625 ساخته نمی‌شود.'
  },
  {
    root: 'B1P02', code: 'B1P02.05.02',
    spec: 'شیر و اکچویتور پنوماتیک — شیت فرم سرد: اکچویتور ۱/۴ ۱ اینچ با شیر استیل ۳۱۶',
    note: 'قلم کاندید انبار 542508 در DB و فایل موجودی انبار یافت نشد؛ جایگزین عمومی انبار سازگاری اثبات‌شده ندارد — NEEDS_CONFIRMATION.'
  },
  {
    root: 'B1P02', code: 'B1P02.05.01',
    spec: 'فیلتر رطوبت‌گیر، رگولاتور و روغن‌زن هوا (FRL)',
    note: 'قلم کاندید انبار 540892 در DB و فایل موجودی انبار یافت نشد و هیچ قلم رگولاتور/FRL نام‌داری در انبار پیدا نشد — ایجاد/لینک قلم جدید نیازمند تصمیم انبار است.'
  },
  {
    root: 'B1P02', code: 'B1P02.06.03',
    spec: 'گرمایش و کنترل دمای مواد — شیت فرم سرد: المنت سه‌فاز ۳ کیلووات ×۴ (منبع داخلی)',
    note: 'با مقدار ۵kW در BOM عمومی OEM ناهمخوان است؛ مقدار قطعی ثبت نمی‌شود — NEEDS_CONFIRMATION.'
  },
  // --- Physical photo audit 2026-12-26: shared hydraulic parts --------------
  {
    root: 'B1P01', code: 'B1P01.03.02.04',
    spec: 'فیلتر برگشت روغن SHC / SEJIN HYD مدل SMP-08-25μ — المنت ۲۵ میکرون، فشار کاری ۳ bar، دارای اندیکاتور گرفتگی، ساخت کره (عکس فیزیکی 2026-12-26)',
    note: 'کد انبار BFG متناظر با این مدل هنوز تأیید نشده است؛ لینک قلم جدید در این مرحله ساخته نمی‌شود.',
    brand: 'SHC / SEJIN HYD'
  },
  {
    root: 'B1P01', code: 'B1P01.03.03.01',
    spec: 'المنت فیلتر هیدرولیک از نوع کارتریج توری فلزی (mesh cartridge) طبق عکس فیزیکی 2026-12-26',
    note: 'کد OEM روی بدنه خوانده نشد و کد انبار BFG برای این قلم هنوز تأیید نشده است.'
  },
  {
    root: 'B1P01', code: 'B1P01.03.01.03',
    spec: 'شیر کنترل جهت هیدرولیک Rextour مدل 4WE 10 G-33/CG24N9Z4، بوبین ۲۴V DC، سایز WE10 / CETOP 5 (عکس فیزیکی 2026-12-26)',
    note: 'قلم کاندید قبلی 542521 (شیر ۴/۲ دوبوبین ۲۴ولت) در DB و فایل موجودی انبار یافت نشد؛ کد انبار BFG برای مدل پلاکی هنوز تأیید نشده و لینکی ساخته نمی‌شود.',
    brand: 'Rextour'
  },
  {
    root: 'B1P02', code: 'B1P02.01.03',
    spec: 'فیلتر برگشت روغن SHC / SEJIN HYD مدل SMP-08-25μ — المنت ۲۵ میکرون، فشار کاری ۳ bar، دارای اندیکاتور گرفتگی، ساخت کره (عکس فیزیکی 2026-12-26)؛ قلم انبار کاندید 545550',
    note: 'انطباق قلم 545550 موجودی انبار با مدل پلاکی نیازمند تأیید انبار است؛ موجودی فایل انبار ۳ عدد (منبع حقیقت موجودی اعلام نشده).',
    invCandidate: '545550',
    brand: 'SHC / SEJIN HYD'
  },
  {
    root: 'B1P02', code: 'B1P02.01.04',
    spec: 'آکومولاتور Super Green ظرفیت ۴ لیتر — حک بدنه: V4L، فشار کاری PS 350 bar، تست PT ~۵۰۱ bar، دما تا ۸۰°C، ‏SN 48713؛ فقط نیتروژن (عکس فیزیکی 2026-12-26)',
    note: 'حجم ۴ لیتر با حک V4L روی بدنه تأیید شد. کد انبار BFG هنوز تأیید نشده است.',
    brand: 'Super Green / SJ'
  },
  {
    root: 'B1P02', code: 'B1P02.01.05',
    spec: 'گره آکومولاتور ۲ لیتری — در عکس پاورپک فقط یک آکومولاتور آبی V4L دیده شد؛ وجود/حجم این گره در نصب فعلی تأیید نشد',
    note: 'ممکن است گره قدیمی/تکراری باشد. حذف یا ادغام انجام نمی‌شود؛ نیازمند بازدید/تأیید کاربر. کد انبار BFG هنوز تأیید نشده است.',
    brand: 'Super Green / SJ'
  },
  {
    root: 'B1P02', code: 'B1P02.01.06',
    spec: 'شیر کنترل جهت هیدرولیک Rextour مدل 4WE 10 G-33/CG24N9Z4، بوبین ۲۴V DC، سایز WE10 / CETOP 5 (عکس فیزیکی 2026-12-26)',
    note: 'قلم کاندید قبلی 542521 در DB و فایل موجودی انبار یافت نشد؛ کد انبار BFG برای مدل پلاکی هنوز تأیید نشده و لینکی ساخته نمی‌شود.',
    brand: 'Rextour'
  },
  // --- Physical photo audit 2026-12-26: hydraulic hose writing ---------------
  {
    root: 'B1P01', code: 'B1P01.03.01.04',
    spec: 'شیلنگ هیدرولیک Koman ‏EN 853 2SN سایز DN12 (۱/۲ اینچ) SAE 100R2AT، فشار کاری ۲۷۵ bar — نوشته روی شیلنگ در عکس 2026-12-26',
    note: 'نام گره «شیلنگ هیدرولیک 3/4» با سایز نصب‌شده DN12 نمی‌خواند؛ نام گره اصلاح نشد و نیازمند تأیید/بازدید است. قلم انبار متناظر سایز ۱/۲ کد 502776 است؛ قلم 540921 سایز ۳/۴ با این نصب نمی‌خواند.',
    brand: 'Koman'
  },
  {
    root: 'B1P02', code: 'B1P02.01.09',
    spec: 'شیلنگ و اتصالات هیدرولیک — شیلنگ نصب‌شده Koman ‏EN 853 2SN سایز DN12 (۱/۲ اینچ) SAE 100R2AT، فشار کاری ۲۷۵ bar (عکس 2026-12-26)',
    note: 'قلم کاندید انبار 502776 (شیلنگ فشارقوی ۱/۲، فایل انبار ×۳ متر) با سایز نصب‌شده هم‌خوان است؛ موجودی طبق منبع حقیقتی که انبار هنوز اعلام نکرده است.',
    invCandidate: '502776',
    brand: 'Koman'
  }
]);

// Oil spare links created in this enrichment (grade now user-confirmed).
const OIL_LINKS = Object.freeze([
  { root: 'B1P01', nodeCode: 'B1P01.03.07' },
  { root: 'B1P02', nodeCode: 'B1P02.01.02.01' }
]);

// ---------------------------------------------------------------------------
// Calibration instrument register completion (BFG-FR-85-V0).
// B1P01: the two existing PT100 records and the existing گیج/ترانسمیتر pair
// are kept (period filled to 365d below); creations add the missing two
// PT100s (labelled FC-008/FC-009) and the five digital pressure gauges.
// B1P02: all eleven instruments are created with their FC codes.
// `attachCode` is the structure node the instrument record attaches to.
// ---------------------------------------------------------------------------
function ins(code, root, attachCode, name) {
  return Object.freeze({ code, root, attachCode, name, periodDays: 365, cls: INSTRUMENT_CLS, type: INSTRUMENT_TYPE });
}
const INSTRUMENTS_CREATE = Object.freeze([
  ins('FC-008', 'B1P01', 'B1P01.02.01', 'دماسنج PT100 — دستگاه تزریق 1 (رکورد تکمیلی)'),
  ins('FC-009', 'B1P01', 'B1P01.02.01', 'دماسنج PT100 — دستگاه تزریق 1 (رکورد تکمیلی)'),
  ins('FC-027', 'B1P01', 'B1P01.05.02', 'فشارسنج دیجیتال Wika — دستگاه تزریق 1 ‏MDI، رنج ۰~۱۶ bar'),
  ins('FC-028', 'B1P01', 'B1P01.05.02', 'فشارسنج دیجیتال Wika — دستگاه تزریق 1 ‏Poly، رنج ۰~۱۶ bar'),
  ins('FC-029', 'B1P01', 'B1P01.05.02', 'فشارسنج دیجیتال — دستگاه تزریق 1 ‏ISO، رنج ۰~۲۵۰ bar'),
  ins('FC-030', 'B1P01', 'B1P01.05.02', 'فشارسنج دیجیتال — دستگاه تزریق 1 بالا، رنج ۰~۴۰۰ bar'),
  ins('FC-031', 'B1P01', 'B1P01.05.02', 'فشارسنج دیجیتال — دستگاه تزریق 1 بالا، رنج ۰~۴۰۰ bar'),
  ins('FC-009-1', 'B1P02', 'B1P02.02.01.03', 'دماسنج PT100 — دستگاه تزریق 2'),
  ins('FC-009-2', 'B1P02', 'B1P02.03.01.03', 'دماسنج PT100 — دستگاه تزریق 2'),
  ins('FC-009-3', 'B1P02', 'B1P02.02.01', 'دماسنج PT100 — دستگاه تزریق 2'),
  ins('FC-009-4', 'B1P02', 'B1P02.03.01', 'دماسنج PT100 — دستگاه تزریق 2'),
  ins('FC-021', 'B1P02', 'B1P02.03.01', 'فشارسنج عقربه‌ای Hinko (دقت ۰٫۰۲) — مخزن تزریق 2 ‏MDI، رنج ۰~۱ bar'),
  ins('FC-022', 'B1P02', 'B1P02.02.01', 'فشارسنج عقربه‌ای (دقت ۰٫۰۲) — مخزن تزریق 2 ‏Poly، رنج ۰~۱ bar'),
  ins('FC-032', 'B1P02', 'B1P02.03.06', 'فشارسنج دیجیتال — دستگاه تزریق 2 ‏MDI، رنج ۰~۲۵۰ bar'),
  ins('FC-033', 'B1P02', 'B1P02.02.06', 'فشارسنج دیجیتال — دستگاه تزریق 2 ‏Poly، رنج ۰~۱۶ bar'),
  ins('FC-034', 'B1P02', 'B1P02.03.06', 'فشارسنج دیجیتال — دستگاه تزریق 2 ‏ISO، رنج ۰~۲۵۰ bar'),
  ins('FC-035', 'B1P02', 'B1P02.02.06', 'فشارسنج دیجیتال — دستگاه تزریق 2 بالا، رنج ۰~۴۰۰ bar'),
  ins('FC-036', 'B1P02', 'B1P02.03.06', 'فشارسنج دیجیتال — دستگاه تزریق 2 بالا، رنج ۰~۴۰۰ bar')
]);

// Existing B1P01 instruments whose period the calibration list fixes at a
// yearly external cycle: fill period_days=365 only when currently null.
const INSTRUMENT_PERIOD_UPDATES = Object.freeze([
  'CAL-B1P01.02.01.01', 'CAL-B1P01.02.01.02', 'CAL-B1P01.05.02.01', 'CAL-B1P01.05.02.02'
]);

function extOf(row) {
  if (!row || row.ext == null) return {};
  if (typeof row.ext === 'string') {
    try { const parsed = JSON.parse(row.ext); return parsed && typeof parsed === 'object' ? parsed : {}; }
    catch { return {}; }
  }
  return row.ext;
}

function appendMarked(existing, addition) {
  const text = existing == null ? '' : String(existing);
  if (text.includes(MARKER)) return text;
  const piece = `${MARKER} ${addition}`;
  return text ? `${text}\n${piece}` : piece;
}

// Pure planner for node enrichments. nodesByCode: Map code -> {name, ext}.
// Returns { actions, conflicts, missing }; each action carries the full
// replacement values computed from the CURRENT row (idempotent re-planning
// on already-enriched rows yields no actions).
function buildNodeActions(nodesByCode) {
  const actions = []; const conflicts = []; const missing = [];
  for (const target of NODE_ENRICHMENTS) {
    const row = nodesByCode.get(target.code);
    if (!row) { missing.push(target.code); continue; }
    const ext = extOf(row);
    const patch = {};
    let conflict = null;
    if (target.spec) {
      const current = ext.technicalSpecification ? String(ext.technicalSpecification) : '';
      if (!current) patch.technicalSpecification = target.spec;
      else if (current !== target.spec) {
        conflict = `${target.code}: technicalSpecification already set to a different value; refusing to overwrite`;
      }
    }
    if (target.note) {
      const notes = ext.structureNotes ? String(ext.structureNotes) : '';
      if (!notes.includes(MARKER)) patch.structureNotes = appendMarked(notes, target.note);
    }
    if (target.invCandidate && ext.inventoryCodeCandidate !== target.invCandidate) {
      patch.inventoryCodeCandidate = target.invCandidate;
    }
    if (target.brand && ext.brand !== target.brand) {
      patch.brand = target.brand;
    }
    let renameTo = null;
    if (target.renameTo) {
      if (row.name === target.renameTo) renameTo = null;
      else if (row.name === target.renameFrom) renameTo = target.renameTo;
      else conflict = `${target.code}: live name "${row.name}" differs from both expected old and new names; refusing to rename`;
    }
    if (conflict) { conflicts.push({ code: target.code, message: conflict }); continue; }
    if (Object.keys(patch).length || renameTo) {
      actions.push({ root: target.root, code: target.code, id: row.id || null, patch, renameTo });
    }
  }
  return { actions, conflicts, missing };
}

function buildRootActions(rootsByCode) {
  const actions = []; const missing = [];
  for (const target of ROOT_ENRICHMENTS) {
    const row = rootsByCode.get(target.root);
    if (!row) { missing.push(target.root); continue; }
    const ext = extOf(row);
    const patch = {};
    const masterNotes = ext.masterNotes ? String(ext.masterNotes) : '';
    if (!masterNotes.includes(MARKER)) patch.masterNotes = appendMarked(masterNotes, target.masterNote);
    if (Array.isArray(ext.keyParts)) {
      let changed = false;
      const fixed = ext.keyParts.map(entry => {
        let value = String(entry);
        for (const [from, to] of target.keyPartFixes) {
          if (value === from) { value = to; changed = true; }
        }
        return value;
      });
      if (changed) patch.keyParts = fixed;
    }
    if (Object.keys(patch).length) actions.push({ root: target.root, code: target.root, id: row.id || null, patch, renameTo: null });
  }
  return { actions, missing };
}

function buildInstrumentActions(existingByCode) {
  const creates = [];
  for (const instrument of INSTRUMENTS_CREATE) {
    if (!existingByCode.has(instrument.code)) creates.push(instrument);
  }
  const periodUpdates = [];
  for (const code of INSTRUMENT_PERIOD_UPDATES) {
    const row = existingByCode.get(code);
    if (row && (row.period_days == null)) periodUpdates.push(code);
  }
  return { creates, periodUpdates };
}

function planTotals({ nodePlan, rootPlan, instrumentPlan }) {
  return {
    nodeTargets: NODE_ENRICHMENTS.length,
    nodeActions: nodePlan.actions.length,
    rootActions: rootPlan.actions.length,
    instrumentCreates: instrumentPlan.creates.length,
    instrumentPeriodUpdates: instrumentPlan.periodUpdates.length,
    oilLinks: OIL_LINKS.length,
    conflicts: nodePlan.conflicts.length,
    missingNodes: nodePlan.missing.length + rootPlan.missing.length
  };
}

// ---------------------------------------------------------------------------
// DB layer (Preview only). SQL mirrors scripts/apply-b1p02-structure.js.
// ---------------------------------------------------------------------------
const ROOT_SQL =
  `SELECT id,code,name,type,parent,category_id,row_version,deleted_at,ext FROM assets
    WHERE upper(code)=upper($1) AND type='eq' AND deleted_at IS NULL ORDER BY id`;
const NODE_SQL = 'SELECT id,code,parent,name,ext,row_version,deleted_at FROM assets WHERE code=$1 ORDER BY deleted_at NULLS LAST, row_version DESC';
const INSTRUMENTS_SQL = 'SELECT id,code,period_days,asset_id FROM instruments WHERE code = ANY($1::text[])';
const ITEM_BY_CODE_SQL = 'SELECT id,code,name FROM items WHERE code=$1 AND deleted_at IS NULL ORDER BY id';
const UPDATE_ASSET_SQL =
  `UPDATE assets SET name=COALESCE($1,name), ext=COALESCE(ext,'{}'::jsonb) || $2::jsonb,
     row_version=COALESCE(row_version,1)+1, updated_at=now()
   WHERE id=$3 AND row_version=$4 RETURNING id,code,row_version`;
const INSERT_INSTRUMENT_SQL =
  `INSERT INTO instruments(id,code,name,asset_id,period_days,last_cal,type,cls)
   VALUES($1,$2,$3,$4,$5,NULL,$6,$7) ON CONFLICT(code) DO NOTHING RETURNING id,code`;
const UPDATE_INSTRUMENT_PERIOD_SQL =
  'UPDATE instruments SET period_days=365 WHERE code=$1 AND period_days IS NULL RETURNING code';
const INSERT_OIL_LINK_SQL =
  `INSERT INTO asset_spare_parts(asset_id,item_id,relation_type,quantity_required,notes)
   VALUES($1,$2,'key-spare',NULL,$3)
   ON CONFLICT(asset_id,item_id) DO NOTHING RETURNING asset_id`;

function allTargetCodes() {
  const codes = new Set();
  for (const target of NODE_ENRICHMENTS) codes.add(target.code);
  for (const instrument of INSTRUMENTS_CREATE) codes.add(instrument.attachCode);
  for (const link of OIL_LINKS) codes.add(link.nodeCode);
  return [...codes];
}

function pickActiveRow(rows, code) {
  const active = (rows || []).filter(row => !row.deleted_at);
  if (active.length > 1) throw coded('NODE_AMBIGUOUS', `${code}: ${active.length} active asset rows share this code; resolve manually`);
  return active[0] || null;
}

async function fetchRoot(client, rootCode, { forUpdate = false } = {}) {
  const { rows } = await client.query(forUpdate ? `${ROOT_SQL} FOR UPDATE` : ROOT_SQL, [rootCode]);
  if (rows.length !== 1) {
    throw coded('ROOT_EQUIPMENT_NOT_FOUND_OR_AMBIGUOUS', `${rootCode}: expected exactly 1 active equipment row, found ${rows.length}; aborting`);
  }
  if (String(rows[0].id) !== ROOTS[rootCode]) {
    throw coded('ROOT_ID_MISMATCH', `${rootCode}: live id ${rows[0].id} != expected ${ROOTS[rootCode]}; aborting`);
  }
  return rows[0];
}

async function fetchNode(client, code, { forUpdate = false } = {}) {
  const sql = forUpdate ? `${NODE_SQL} FOR UPDATE` : NODE_SQL;
  const { rows } = await client.query(sql, [code]);
  return pickActiveRow(rows, code);
}

async function fetchInstruments(client) {
  const codes = [...INSTRUMENTS_CREATE.map(i => i.code), ...INSTRUMENT_PERIOD_UPDATES];
  const { rows } = await client.query(INSTRUMENTS_SQL, [codes]);
  return new Map((rows || []).map(row => [row.code, row]));
}

async function collectPlan(client, { forUpdate = false } = {}) {
  const rootsByCode = new Map(); const rootRows = {};
  for (const rootCode of Object.keys(ROOTS)) {
    const root = await fetchRoot(client, rootCode, { forUpdate });
    rootsByCode.set(rootCode, root); rootRows[rootCode] = root;
  }
  const nodesByCode = new Map();
  for (const code of allTargetCodes()) {
    const row = await fetchNode(client, code, { forUpdate });
    if (row) nodesByCode.set(code, row);
  }
  const { rows: oilRows } = await client.query(ITEM_BY_CODE_SQL, [OIL_ITEM_CODE]);
  const oilItem = oilRows && oilRows[0] ? oilRows[0] : null;
  const existingInstruments = await fetchInstruments(client);
  const nodePlan = buildNodeActions(nodesByCode);
  const rootPlan = buildRootActions(rootsByCode);
  const instrumentPlan = buildInstrumentActions(existingInstruments);
  const attachMissing = INSTRUMENTS_CREATE
    .filter(instrument => !nodesByCode.has(instrument.attachCode)).map(instrument => instrument.code);
  return { roots: rootRows, nodesByCode, oilItem, existingInstruments, nodePlan, rootPlan, instrumentPlan, attachMissing };
}

async function applyPlan(client, { actorId = 'system', actorName = 'system' } = {}) {
  const { v4: uuid } = require('uuid');
  await client.query('BEGIN');
  try {
    const collected = await collectPlan(client, { forUpdate: true });
    const { nodePlan, rootPlan, instrumentPlan } = collected;
    if (nodePlan.missing.length || rootPlan.missing.length || collected.attachMissing.length) {
      throw coded('TARGET_NODE_MISSING',
        `missing target nodes: ${[...nodePlan.missing, ...rootPlan.missing].join(', ') || '-'}; instrument attachments unresolved: ${collected.attachMissing.join(', ') || '-'}`);
    }
    if (nodePlan.conflicts.length) {
      throw coded('ENRICHMENT_CONFLICT', nodePlan.conflicts.map(c => c.message).join('; '));
    }
    if (!collected.oilItem) throw coded('OIL_ITEM_NOT_FOUND', `warehouse item ${OIL_ITEM_CODE} not found by code; aborting instead of guessing`);

    let nodesUpdated = 0;
    const allActions = [...rootPlan.actions, ...nodePlan.actions];
    for (const action of allActions) {
      const locked = action.root === action.code
        ? collected.roots[action.root]
        : collected.nodesByCode.get(action.code);
      const summary = { ...action.patch };
      if (action.renameTo) summary.name = action.renameTo;
      const { rows } = await client.query(UPDATE_ASSET_SQL, [
        action.renameTo || null, JSON.stringify(action.patch), locked.id, Number(locked.row_version)
      ]);
      if (!rows[0]) throw coded('ROW_VERSION_MISMATCH', `${action.code}: row_version changed concurrently; aborting`);
      nodesUpdated += 1;
      void summary;
    }

    let instrumentsCreated = 0;
    for (const instrument of instrumentPlan.creates) {
      const target = collected.nodesByCode.get(instrument.attachCode);
      const { rows } = await client.query(INSERT_INSTRUMENT_SQL, [
        uuid(), instrument.code, instrument.name, target.id, instrument.periodDays, instrument.type, instrument.cls
      ]);
      instrumentsCreated += rows.length;
    }
    let periodsUpdated = 0;
    for (const code of instrumentPlan.periodUpdates) {
      const { rows } = await client.query(UPDATE_INSTRUMENT_PERIOD_SQL, [code]);
      periodsUpdated += rows.length;
    }

    let oilLinksCreated = 0;
    for (const link of OIL_LINKS) {
      const target = collected.nodesByCode.get(link.nodeCode);
      const note = `روغن هیدرولیک ISO VG 68 — قلم انبار ${OIL_ITEM_CODE} (تأیید گرید توسط کاربر 2026-12-25)؛ enrichment ${SOURCE}`;
      const { rows } = await client.query(INSERT_OIL_LINK_SQL, [target.id, collected.oilItem.id, note]);
      oilLinksCreated += rows.length;
    }

    const summary = {
      nodesUpdated, instrumentsCreated, periodsUpdated, oilLinksCreated,
      rootRowVersions: {
        B1P01: Number(collected.roots.B1P01.row_version),
        B1P02: Number(collected.roots.B1P02.row_version)
      }
    };
    await client.query(
      `INSERT INTO audit_x(id,t,u,uid,role,action,mod,entity,note,before,after)
       VALUES($1,now(),$2,$3,'system','b1p01-b1p02-enrichment','assets',$4,$5,$6::jsonb,$7::jsonb)`,
      [
        `b1p01-b1p02-enrichment-${Date.now()}`, actorName, actorId, 'B1P01+B1P02',
        'تکمیل دقیق داده‌های فنی B1P01/B1P02 از منابع تأییدشده (کاربر، شیت فرم سرد، لیست کالیبراسیون BFG-FR-85-V0)؛ بدون حذف/ادغام/تغییر PM و سوابق',
        JSON.stringify({ rootRowVersions: summary.rootRowVersions }),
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
  const args = { apply: false, backup: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') args.apply = true;
    else if (arg === '--backup') {
      args.backup = argv[++i] || null;
      if (!args.backup) throw coded('BACKUP_REQUIRED', '--backup needs a local backup file path');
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
    console.error('Usage: node scripts/enrich-b1p01-b1p02.js [--apply --backup <path>]');
    process.exitCode = 1;
    return;
  }
  if (args.help) {
    console.log('Precise-data enrichment for B1P01+B1P02 (P1/P2). Dry-run (read-only) unless --apply --backup <path> is given.');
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
  }
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    if (!args.apply) {
      await client.query('BEGIN TRANSACTION READ ONLY');
      try {
        const collected = await collectPlan(client);
        const totals = planTotals({ nodePlan: collected.nodePlan, rootPlan: collected.rootPlan, instrumentPlan: collected.instrumentPlan });
        console.log(`DRY-RUN enrichment: roots B1P01 rowVersion=${Number(collected.roots.B1P01.row_version)} B1P02 rowVersion=${Number(collected.roots.B1P02.row_version)}`);
        console.log(`  node enrichments: ${totals.nodeActions} action(s) over ${totals.nodeTargets} targets; root actions: ${totals.rootActions}`);
        console.log(`  instruments to create: ${totals.instrumentCreates}; period updates: ${totals.instrumentPeriodUpdates}; oil links (503349): ${collected.oilItem ? totals.oilLinks : 'ITEM NOT FOUND'}`);
        for (const a of [...collected.rootPlan.actions, ...collected.nodePlan.actions]) {
          console.log(`    ~ ${a.code}: ${a.renameTo ? `rename -> ${a.renameTo}; ` : ''}${Object.keys(a.patch).join(', ')}`);
        }
        for (const instrument of collected.instrumentPlan.creates) {
          console.log(`    + instrument ${instrument.code} -> ${instrument.attachCode}: ${instrument.name}`);
        }
        for (const code of collected.instrumentPlan.periodUpdates) console.log(`    ~ instrument period ${code} -> 365d`);
        if (collected.nodePlan.missing.length || collected.rootPlan.missing.length) {
          console.log(`  MISSING target nodes: ${[...collected.nodePlan.missing, ...collected.rootPlan.missing].join(', ')}`);
        }
        if (collected.attachMissing.length) {
          console.log(`  UNRESOLVED instrument attachments: ${collected.attachMissing.join(', ')}`);
        }
        for (const conflict of collected.nodePlan.conflicts) console.log(`  CONFLICT: ${conflict.message}`);
        console.log('DRY-RUN complete: READ ONLY, no rows were written.');
      } finally {
        await client.query('ROLLBACK').catch(() => {});
      }
      return;
    }
    const summary = await applyPlan(client);
    console.log(`APPLIED enrichment: nodes updated ${summary.nodesUpdated}, instruments created ${summary.instrumentsCreated}, periods updated ${summary.periodsUpdated}, oil links created ${summary.oilLinksCreated}`);
    console.log('VERIFY: re-run the dry-run (expect 0 actions) and scripts/audit-injection-live.js for B1P01/B1P02.');
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error('B1P01/B1P02 enrichment failed:', error.code || error.message || String(error));
    process.exitCode = 1;
  });
}

module.exports = {
  MARKER, ROOTS, OIL_ITEM_CODE, ROOT_ENRICHMENTS, NODE_ENRICHMENTS, OIL_LINKS,
  INSTRUMENTS_CREATE, INSTRUMENT_PERIOD_UPDATES,
  buildNodeActions, buildRootActions, buildInstrumentActions, planTotals,
  collectPlan, applyPlan, parseArgs, appendMarked
};
