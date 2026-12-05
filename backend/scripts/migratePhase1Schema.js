// Skrip migrasi satu kali (idempotent) untuk Fase 1:
// 1. Menandai nota sintetis (isSynthetic: true/false) berdasarkan heuristik .png + createdAt
// 2. Menandai marginDivalidasi: true pada item nota asli Terverifikasi dengan markupPercent > 0
// 3. Mengisi kategori produk otomatis berbasis kata kunci pada products & receipts.items[] yang masih kosong
//
// Pakai:
//   node scripts/migratePhase1Schema.js <email> [--dry-run] [syntheticFromDateISO]
// Contoh:
//   node scripts/migratePhase1Schema.js farrasfiqa05@gmail.com --dry-run
//   node scripts/migratePhase1Schema.js farrasfiqa05@gmail.com
const { admin, db } = require('../firebase');
const { PRODUCT_CATEGORIES } = require('../models/schema');

const DEFAULT_SYNTHETIC_FROM = '2026-07-25T00:00:00.000Z';

const CATEGORY_RULES = [
  { category: 'Rokok', keywords: ['ROKOK', 'SAMPOERNA', 'GUDANG GARAM', 'DJARUM', 'SURYA', 'MILD', 'MAGNUM', 'FILTER', 'LA ', 'EVO', 'MARLBORO', 'DUNHILL', 'SIGNATURE', 'PRO ', 'ESSE', 'KRETEK', 'JUARA'] },
  { category: 'Beras & Tepung', keywords: ['BERAS', 'TEPUNG', 'TERIGU', 'SEGITIGA', 'KUNCI BIRU', 'CAKRA', 'TAPIOKA', 'MAIZENA', 'SAGU', 'BERAS ', 'RAMOS', 'PANDAN WANGI', 'KETAN'] },
  { category: 'Minyak', keywords: ['MINYAK', 'BIMOLI', 'FILMA', 'SUNCO', 'TROPICAL', 'SANIA', 'FORTUNE', 'KUNCI MAS', 'MINYAKITA', 'MARGARIN', 'BLUE BAND', 'MENTEGA'] },
  { category: 'Gula', keywords: ['GULA', 'GULAKU', 'ROSE BRAND', 'GULA PASIR', 'GULA MERAH', 'GULA JAWA', 'AREN'] },
  { category: 'Mi Instan', keywords: ['INDOMIE', 'SEDAAP', 'SARIMI', 'SUPERMI', 'POP MIE', 'MI TELOR', 'MI GELAS', 'MIE ', 'BIHUN', 'SOUN', 'KWETIAU', 'INTERMIE'] },
  { category: 'Susu', keywords: ['SUSU', 'ULTRA MILK', 'FRISIAN FLAG', 'DANCOW', 'MILO', 'BEAR BRAND', 'INDOMILK', 'INDO MILK', 'CREAMER', 'KRIMER', 'OMELA', 'CARNATION', 'ENAAK', 'KENTAL MANIS', 'UHT', 'CHIL', 'SGM'] },
  { category: 'Minuman', keywords: ['AQUA', 'AQ.', 'LE MINERALE', 'VIT ', 'TEH ', 'TEH PUJUK', 'TEH BOTOL', 'SOSRO', 'FLORIDINA', 'ISOPLUS', 'BUAVITA', 'POCARI', 'KOPI', 'KAPAL API', 'ABC ', 'GOOD DAY', 'TORABIKA', 'LUWAK', 'TOP ', 'ENERGEN', 'SPRITE', 'FANTA', 'COLA', 'NUTRISARI', 'MARIMAS', 'POP ICE', 'SIRUP', 'MARJAN', 'ADES', 'CLEO', 'MINERAL'] },
  { category: 'Sabun & Deterjen', keywords: ['SABUN', 'LIFEBUOY', 'GIV', 'LUX', 'NUVO', 'SHINZUI', 'BIORE', 'DETTOL', 'RINSO', 'DAIA', 'SO KLIN', 'SOKLIN', 'ATTACK', 'JAZ', 'BOOM', 'MOLTO', 'DOWNY', 'KISPRAY', 'SUNLIGHT', 'MAMA LEMON', 'EKONOMI', 'PEPSODENT', 'CIPTADENT', 'SHAMPOO', 'SUNSILK', 'CLEAR', 'PANTENE', 'ZINC', 'DOVE', 'HEAD', 'LIFEBOY', 'BAYGON', 'VIXAL', 'WIPOL', 'HARPIC'] },
  { category: 'Bumbu', keywords: ['KECAP', 'BANGO', 'SAUS', 'SAOS', 'SAMBAL', 'MASAKO', 'ROYCO', 'SASA', 'AJINOMOTO', 'MICIN', 'GARAM', 'MERICA', 'LADA', 'KETUMBAR', 'BUMBU', 'RACIK', 'SAJIKU', 'KOBE', 'TERASI', 'SUN KARA', 'KARA', 'SANTAN', 'CUKA', 'LADAKU', 'DESAKU', 'INDOCAFE'] },
  { category: 'Snack', keywords: ['WAFER', 'WFR', 'NABATI', 'TANGO', 'OREO', 'CHUPA', 'LOLIPOP', 'GUMY', 'CHIKI', 'TARO', 'CHITATO', 'LAYS', 'QTELA', 'KACANG', 'GARUDA', 'DUA KELINCI', 'BISKUIT', 'ROMA', 'MALKIST', 'REGAL', 'CHOCOLATOS', 'GERI', 'GERY', 'CHOKI', 'BENG', 'SILVERQUEEN', 'PERMEN', 'KOPiko', 'RELAXA', 'MINTZ', 'YUPPI', 'YUPI', 'JELLY', 'AGAR', 'SNACK', 'KERIPIK', 'PILUS', 'SUKRO', 'TIC TAC'] },
  { category: 'Perlengkapan Rumah', keywords: ['TISU', 'TISSUE', 'PASEO', 'TESSA', 'NICE', 'MAMI POKO', 'MAMYPOKO', 'POPOK', 'SWEETY', 'CHARM', 'LAURIER', 'SOFTEX', 'KOREK', 'GAS', 'BATERAI', 'ABC ALKALINE', 'PLASTIK', 'KANTONG', 'SEDOTAN', 'TUSUK', 'LILIN', 'SABUT', 'SPONS', 'OBAT', 'TOLAK ANGIN', 'ANTANGIN', 'PARAMEX', 'BODREX', 'MIXAGRIP', 'PROMAG', 'PANADOL'] },
];

function inferCategory(itemName) {
  const upper = ` ${String(itemName || '').toUpperCase()} `;
  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some((kw) => upper.includes(kw.toUpperCase()))) {
      return rule.category;
    }
  }
  return 'Lainnya';
}

function isSyntheticHeuristic(r, fromDateISO) {
  if (r.isSynthetic === true) return true;
  if (r.isSynthetic === false) return false;
  const isPngImage =
    Array.isArray(r.imageUrls) &&
    r.imageUrls.length === 1 &&
    /\.png$/i.test(r.imageUrls[0]);
  const isFromRun = typeof r.createdAt === 'string' && r.createdAt >= fromDateISO;
  return isPngImage && isFromRun;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const posArgs = args.filter((a) => a !== '--dry-run');
  const email = posArgs[0];
  const fromDateISO = posArgs[1] || DEFAULT_SYNTHETIC_FROM;

  if (!email) {
    console.error('Pemakaian: node scripts/migratePhase1Schema.js <email> [--dry-run] [syntheticFromDateISO]');
    process.exit(1);
  }

  const userRecord = await admin.auth().getUserByEmail(email);
  const uid = userRecord.uid;
  console.log(`Akun: ${email} (uid: ${uid}) | Mode: ${dryRun ? 'DRY-RUN' : 'WRITE'}`);
  console.log(`Kategori standar (${PRODUCT_CATEGORIES.length}): ${PRODUCT_CATEGORIES.join(', ')}\n`);

  const [receiptsSnap, productsSnap] = await Promise.all([
    db.collection('receipts').where('userId', '==', uid).get(),
    db.collection('products').where('userId', '==', uid).get(),
  ]);

  let updatedProducts = 0;
  const productBatchOps = [];

  for (const doc of productsSnap.docs) {
    const p = doc.data();
    if (!p.kategori) {
      const kategori = inferCategory(p.itemName);
      updatedProducts += 1;
      if (!dryRun) {
        productBatchOps.push(doc.ref.update({ kategori }));
      }
    }
  }

  let updatedReceipts = 0;
  let syntheticMarked = 0;
  let realMarked = 0;
  let itemsCategorized = 0;
  let itemsValidated = 0;
  const receiptBatchOps = [];

  for (const doc of receiptsSnap.docs) {
    const r = doc.data();
    const isSynthetic = isSyntheticHeuristic(r, fromDateISO);
    if (isSynthetic) syntheticMarked += 1;
    else realMarked += 1;

    const oldItems = Array.isArray(r.items) ? r.items : [];
    let itemsChanged = false;
    const newItems = oldItems.map((it) => {
      const next = { ...it };
      if (!next.kategori) {
        next.kategori = inferCategory(next.itemName);
        itemsCategorized += 1;
        itemsChanged = true;
      }
      if (next.marginDivalidasi === undefined) {
        const shouldValidate = !isSynthetic && r.status === 'Terverifikasi' && Number(next.markupPercent) > 0;
        next.marginDivalidasi = shouldValidate;
        if (shouldValidate) itemsValidated += 1;
        itemsChanged = true;
      }
      if (next.sumberMargin === undefined) {
        next.sumberMargin = 'manual';
        itemsChanged = true;
      }
      if (next.ocrChecked === undefined) {
        next.ocrChecked = false;
        itemsChanged = true;
      }
      return next;
    });

    const needsTopLevelUpdate = r.isSynthetic !== isSynthetic || itemsChanged;
    if (needsTopLevelUpdate) {
      updatedReceipts += 1;
      if (!dryRun) {
        const updatePayload = { isSynthetic };
        if (itemsChanged) updatePayload.items = newItems;
        receiptBatchOps.push(doc.ref.update(updatePayload));
      }
    }
  }

  if (!dryRun) {
    await Promise.all([...productBatchOps, ...receiptBatchOps]);
  }

  console.log('=== Ringkasan Migrasi Fase 1 ===');
  console.log(`Total products  : ${productsSnap.size} (diisi kategori: ${updatedProducts})`);
  console.log(`Total receipts  : ${receiptsSnap.size} (asli: ${realMarked}, sintetis: ${syntheticMarked})`);
  console.log(`Receipts diubah : ${updatedReceipts}`);
  console.log(`Items dikategori: ${itemsCategorized}`);
  console.log(`Items divalidasi: ${itemsValidated}`);
  if (dryRun) {
    console.log('\n[DRY-RUN] Tidak ada data yang ditulis ke Firestore. Jalankan tanpa --dry-run untuk menyimpan.');
  } else {
    console.log('\nMigrasi selesai & tersimpan ke Firestore.');
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('Migrasi Fase 1 gagal:', err);
  process.exit(1);
});
