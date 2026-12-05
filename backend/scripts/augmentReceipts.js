// One-time data augmentation: generate nota sintetis (data + gambar struk) dari katalog produk asli,
// mengikuti pola belanja realistis warung: 2-3 hari belanja per minggu (bukan tiap hari), nominal per nota
// Rp150.000-Rp600.000. Supaya titik periode regresi OLS di services/predictionService.js (mingguan/bulanan/
// per-6-bulan) lebih rapat TANPA membuat pola harian yang tidak masuk akal (restock tiap hari nominal acak).
// Tanggal sintetis TIDAK PERNAH memakai tanggal yang sudah dipakai nota asli (lihat planPurchaseDates).
// Pakai: node scripts/augmentReceipts.js <email> [minPerWeek=2] [maxPerWeek=3]
const sharp = require('sharp');
const { admin } = require('../firebase');
const { createItemSchema } = require('../models/schema');
const firestoreService = require('../services/firestoreService');
const storageService = require('../services/storageService');

const UNITS = ['Pcs', 'Dus', 'Box', 'Pack', 'Renceng'];
const KASIR_NAMES = ['Jamila', 'Siti', 'Budi', 'Rina', 'Andi', 'Dewi', 'Fajar', 'Wulan'];
const CONCURRENCY = 8;
const MIN_TOTAL_PER_NOTA = 150000;
const MAX_TOTAL_PER_NOTA = 600000;

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
function pick(arr) {
  return arr[randInt(0, arr.length - 1)];
}
function jitter(value, pct) {
  return value + value * pct * (Math.random() * 2 - 1);
}

// ============================================================
// 1. DATE PLANNER — untuk tiap minggu (Senin-Minggu) dalam rentang nota asli, pilih 2-3 hari belanja acak
//    (bukan tiap hari), tanpa pernah memakai tanggal yang sudah dipakai nota asli.
// ============================================================
function getWeekKey(dateStr) {
  const d = new Date(dateStr);
  const dayIdx = (d.getDay() + 6) % 7; // 0 = Senin
  d.setDate(d.getDate() - dayIdx);
  return d.toISOString().slice(0, 10);
}

function planPurchaseDates(minDate, maxDate, excludeDates, minPerWeek, maxPerWeek) {
  const excludeSet = new Set(excludeDates);
  const weeks = new Map();

  const cursor = new Date(minDate);
  const end = new Date(maxDate);
  while (cursor <= end) {
    const key = cursor.toISOString().slice(0, 10);
    if (!excludeSet.has(key)) {
      const weekKey = getWeekKey(key);
      if (!weeks.has(weekKey)) weeks.set(weekKey, []);
      weeks.get(weekKey).push(key);
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  const plan = [];
  for (const availableDays of weeks.values()) {
    const purchaseCount = Math.min(randInt(minPerWeek, maxPerWeek), availableDays.length);
    const shuffled = [...availableDays].sort(() => Math.random() - 0.5);
    plan.push(...shuffled.slice(0, purchaseCount));
  }
  return plan.sort();
}

// ============================================================
// 2. ITEM GENERATOR — pilih 2-6 produk asli acak, bagi target total nota (Rp150rb-600rb) ke tiap item,
//    lalu koreksi qty sekali supaya total realisasi mendekati target.
// ============================================================
function computeTotals(items) {
  return Math.round(items.reduce((sum, it) => sum + it.hargaBeliBersih * it.qty, 0));
}

function buildRawItems(products, targetTotal, qtyScale = 1) {
  const n = randInt(2, 6);
  const pool = [...products];
  const chosen = [];
  for (let i = 0; i < n && pool.length > 0; i++) {
    chosen.push(pool.splice(randInt(0, pool.length - 1), 1)[0]);
  }

  const cuts = chosen.map(() => Math.random());
  const cutSum = cuts.reduce((a, b) => a + b, 0) || 1;
  const shares = cuts.map((c) => c / cutSum);

  return chosen.map((p, i) => {
    const hargaBeli = Math.max(1, Math.round(jitter(p.hargaBeli, 0.08)));
    const marginAsli = p.hargaBeli > 0 ? (p.hargaJual / p.hargaBeli - 1) * 100 : 15;
    const markupPercent = Math.max(3, Math.round(jitter(marginAsli, 0.1)));
    const lineTarget = targetTotal * shares[i];
    const qty = Math.max(1, Math.round((lineTarget / hargaBeli) * qtyScale));
    return {
      itemName: p.itemName,
      qty,
      hargaBeli,
      diskon: null,
      markupPercent,
      isiPerSatuan: randInt(1, 24),
      satuanKemasan: pick(UNITS),
    };
  });
}

// Generate item raw + koreksi 1x qty (scale) supaya total realisasi mendekati target Rp150rb-600rb.
function generateRawItemsForTarget(products) {
  const targetTotal = randInt(MIN_TOTAL_PER_NOTA, MAX_TOTAL_PER_NOTA);

  const firstPass = buildRawItems(products, targetTotal);
  const firstTotal = computeTotals(firstPass.map((it) => createItemSchema(it)));
  const scale = firstTotal > 0 ? targetTotal / firstTotal : 1;

  const rawItems = firstPass.map((it) => ({ ...it, qty: Math.max(1, Math.round(it.qty * scale)) }));
  return rawItems;
}

// ============================================================
// 3. GAMBAR STRUK — layout mirip nota asli (header toko, tanggal/faktur/kasir, baris item, total), SVG -> PNG.
// ============================================================
function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildReceiptSVG({ supplierName, date, faktur, kasir, items, subtotal }) {
  const width = 480;
  const rowHeight = 40;
  const headerHeight = 150;
  const footerHeight = 130;
  const height = headerHeight + items.length * rowHeight + footerHeight;
  const [y, m, d] = date.split('-');
  const tanggalFmt = `${d}/${m}/${y}`;

  let itemsSvg = '';
  let cursorY = headerHeight;
  for (const it of items) {
    const rowTotal = Math.round(it.hargaBeliBersih * it.qty);
    itemsSvg += `
      <text x="20" y="${cursorY}" class="mono small">${escapeXml(it.itemName)}</text>
      <text x="20" y="${cursorY + 18}" class="mono small">${it.qty} ${escapeXml(it.satuanKemasan)} x ${Math.round(it.hargaBeliBersih).toLocaleString('id-ID')}</text>
      <text x="${width - 20}" y="${cursorY + 18}" text-anchor="end" class="mono small">${rowTotal.toLocaleString('id-ID')}</text>
    `;
    cursorY += rowHeight;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <style>
    .mono { font-family: 'Courier New', monospace; fill: #2a2a2a; }
    .small { font-size: 14px; }
    .center { text-anchor: middle; }
  </style>
  <rect width="100%" height="100%" fill="#f3efe4"/>
  <text x="${width / 2}" y="28" class="mono center" font-size="17" font-weight="bold">${escapeXml(supplierName)}</text>
  <text x="${width / 2}" y="48" class="mono center small">Kios Nadya</text>
  <text x="20" y="78" class="mono small">Tanggal: ${tanggalFmt}</text>
  <text x="20" y="96" class="mono small">Faktur : ${faktur}</text>
  <text x="20" y="114" class="mono small">Kasir  : ${kasir}</text>
  <line x1="15" y1="128" x2="${width - 15}" y2="128" stroke="#2a2a2a" stroke-dasharray="4,3"/>
  ${itemsSvg}
  <line x1="15" y1="${cursorY}" x2="${width - 15}" y2="${cursorY}" stroke="#2a2a2a" stroke-dasharray="4,3"/>
  <text x="${width - 20}" y="${cursorY + 26}" text-anchor="end" class="mono small" font-weight="bold">TOTAL: Rp${subtotal.toLocaleString('id-ID')}</text>
  <text x="${width / 2}" y="${cursorY + 60}" class="mono center small">Terima kasih atas kunjungan anda</text>
  <text x="${width / 2}" y="${cursorY + 80}" class="mono center small">*Data sintetis untuk pelatihan model*</text>
</svg>`;
}

async function renderReceiptImage(payload) {
  const svg = buildReceiptSVG(payload);
  const buffer = await sharp(Buffer.from(svg)).png().toBuffer();
  return storageService.uploadReceiptImage(buffer, 'image/png');
}

// ============================================================
// 4. CONCURRENCY POOL sederhana (batasi upload paralel ke Storage/Firestore).
// ============================================================
async function runPool(items, concurrency, worker) {
  let idx = 0;
  let done = 0;
  async function next() {
    while (idx < items.length) {
      const current = idx++;
      try {
        await worker(items[current], current);
      } catch (e) {
        console.error(`  gagal generate item #${current}:`, e.message);
      }
      done++;
      if (done % 50 === 0 || done === items.length) {
        console.log(`  progress: ${done}/${items.length}`);
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, next));
}

// ============================================================
// 5. ORCHESTRATOR
// ============================================================
async function main() {
  const email = process.argv[2];
  const minPerWeek = parseInt(process.argv[3], 10) || 2;
  const maxPerWeek = parseInt(process.argv[4], 10) || 3;

  if (!email) {
    console.error('Pemakaian: node scripts/augmentReceipts.js <email> [minPerWeek=2] [maxPerWeek=3]');
    process.exit(1);
  }

  const userRecord = await admin.auth().getUserByEmail(email);
  const uid = userRecord.uid;
  console.log(`Akun: ${email} (uid: ${uid})`);

  const [existingReceipts, products] = await Promise.all([
    firestoreService.getAllVerifiedReceipts(uid),
    firestoreService.getAllProducts(uid),
  ]);

  if (products.length === 0) {
    throw new Error('Tidak ada produk di akun ini — augmentasi butuh katalog produk sebagai basis item.');
  }
  if (existingReceipts.length === 0) {
    throw new Error('Tidak ada nota terverifikasi di akun ini untuk dijadikan basis rentang tanggal & supplier.');
  }

  const existingDates = existingReceipts.map((r) => r.date).sort();
  const minDate = existingDates[0];
  const maxDate = existingDates[existingDates.length - 1];
  const supplierNames = [...new Set(existingReceipts.map((r) => r.supplierName).filter(Boolean))];

  console.log(`Nota asli: ${existingReceipts.length} (rentang ${minDate} .. ${maxDate}, ${new Set(existingDates).size} tanggal unik)`);
  console.log(`Produk katalog: ${products.length}`);
  console.log(`Pola belanja: ${minPerWeek}-${maxPerWeek} hari/minggu, nominal per nota Rp${MIN_TOTAL_PER_NOTA.toLocaleString('id-ID')}-Rp${MAX_TOTAL_PER_NOTA.toLocaleString('id-ID')}.\n`);

  const datePlan = planPurchaseDates(minDate, maxDate, existingDates, minPerWeek, maxPerWeek);
  console.log(`Tanggal belanja terjadwal: ${datePlan.length} nota sintetis di ${datePlan.length} hari berbeda (di luar ${new Set(existingDates).size} tanggal nota asli).\n`);

  let successCount = 0;
  let totalSum = 0;

  await runPool(datePlan, CONCURRENCY, async (date) => {
    const rawItems = generateRawItemsForTarget(products);
    const schemaItems = rawItems.map((it) => createItemSchema(it));
    const subtotal = computeTotals(schemaItems);
    const supplierName = pick(supplierNames);
    const faktur = `SYN${date.replace(/-/g, '')}${randInt(100, 999)}`;
    const kasir = `Kasir ${randInt(1, 5)} / ${pick(KASIR_NAMES)}`;

    const imageUrl = await renderReceiptImage({
      supplierName,
      date,
      faktur,
      kasir,
      items: schemaItems,
      subtotal,
    });

    await firestoreService.addReceipt(uid, {
      date,
      supplierName,
      status: 'Terverifikasi',
      isSynthetic: true,
      items: rawItems,
      imageUrls: imageUrl ? [imageUrl] : [],
    });

    successCount += 1;
    totalSum += subtotal;
  });

  console.log(`\nSelesai. ${successCount}/${datePlan.length} nota sintetis berhasil dibuat.`);
  console.log(`Rata-rata nominal per nota: Rp${Math.round(totalSum / successCount).toLocaleString('id-ID')}.`);
  console.log(`Total nota di akun sekarang: ${existingReceipts.length + successCount}.`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Augmentasi gagal:', err);
  process.exit(1);
});
