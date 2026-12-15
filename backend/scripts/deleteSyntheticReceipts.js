// One-time cleanup: hapus nota sintetis hasil augmentReceipts.js (data + gambar Storage) sebelum generate ulang
// dengan parameter baru. Nota sintetis diidentifikasi lewat 2 penanda sekaligus (safety ganda, hindari nyenggol
// nota asli): (1) imageUrls berisi tepat 1 URL berekstensi .png (nota asli hasil OCR kamera selalu .jpg/.jpeg),
// dan (2) createdAt di tanggal augmentasi dijalankan.
// Pakai: node scripts/deleteSyntheticReceipts.js <email> <createdAtFromDateISO> [--dry-run]
const { admin } = require('../firebase');
const firestoreService = require('../services/firestoreService');
const { db } = require('../firebase');

async function deleteStorageImage(imageUrl) {
  try {
    const match = imageUrl.match(/^https:\/\/storage\.googleapis\.com\/([^/]+)\/(.+)$/);
    if (!match) return false;
    const [, bucketName, filePath] = match;
    await admin.storage().bucket(bucketName).file(filePath).delete({ ignoreNotFound: true });
    return true;
  } catch (e) {
    console.warn(`  gagal hapus gambar ${imageUrl}:`, e.message);
    return false;
  }
}

async function main() {
  const email = process.argv[2];
  const fromDateISO = process.argv[3];
  const dryRun = process.argv.includes('--dry-run');

  if (!email || !fromDateISO) {
    console.error('Pemakaian: node scripts/deleteSyntheticReceipts.js <email> <createdAtFromDateISO> [--dry-run]');
    process.exit(1);
  }

  const userRecord = await admin.auth().getUserByEmail(email);
  const uid = userRecord.uid;
  console.log(`Akun: ${email} (uid: ${uid})`);

  const receipts = await firestoreService.getAllVerifiedReceipts(uid, { includeSynthetic: true });
  const synthetic = receipts.filter((r) => {
    const isPngImage = Array.isArray(r.imageUrls) && r.imageUrls.length === 1 && /\.png$/i.test(r.imageUrls[0]);
    const isFromRun = typeof r.createdAt === 'string' && r.createdAt >= fromDateISO;
    return r.isSynthetic === true || (isPngImage && isFromRun);
  });

  console.log(`Total nota terverifikasi: ${receipts.length}`);
  console.log(`Terdeteksi sebagai nota sintetis (png + createdAt >= ${fromDateISO}): ${synthetic.length}`);
  console.log(`Sisa yang TIDAK akan dihapus (nota asli): ${receipts.length - synthetic.length}`);

  if (dryRun) {
    console.log('\n--dry-run aktif, tidak ada yang dihapus. Sample 3 nota yang akan dihapus:');
    console.log(synthetic.slice(0, 3).map((r) => ({ id: r.id, date: r.date, createdAt: r.createdAt, img: r.imageUrls[0] })));
    process.exit(0);
  }

  let deleted = 0;
  for (const r of synthetic) {
    if (r.imageUrls && r.imageUrls[0]) {
      await deleteStorageImage(r.imageUrls[0]);
    }
    await db.collection('receipts').doc(r.id).delete();
    deleted += 1;
    if (deleted % 100 === 0) console.log(`  progress: ${deleted}/${synthetic.length}`);
  }

  console.log(`\nSelesai. ${deleted} nota sintetis + gambarnya dihapus.`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Gagal menghapus:', err);
  process.exit(1);
});
