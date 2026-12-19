// Pratinjau bawaan. Hanya nota bertanda isSynthetic sejak batas waktu yang boleh dihapus.
// node scripts/deleteSyntheticReceipts.js <email> <tanggal ISO> [--apply]
const { admin, db } = require('../firebase');
const { getAllVerifiedReceipts } = require('../services/firestoreService');
const { resolveBucket, objectPath } = require('../services/storageService');

function eligible(row, uid, since) {
  return row?.userId === uid && row.status === 'Terverifikasi' && row.isSynthetic === true &&
    Date.parse(row.createdAt) >= since && Array.isArray(row.items) && !row.items.some(item => item.stockSynced);
}

async function main() {
  const [, , email, from] = process.argv;
  const since = Date.parse(from);
  if (!email || !Number.isFinite(since)) throw new Error('Email dan tanggal ISO diperlukan.');
  const { uid } = await admin.auth().getUserByEmail(email);
  const rows = await getAllVerifiedReceipts(uid, { includeSynthetic: true });
  const candidates = rows.filter(row => eligible(row, uid, since));
  console.log('Nota sintetis tanpa alokasi stok yang memenuhi syarat:', candidates.length);
  if (!process.argv.includes('--apply') || process.argv.includes('--dry-run')) return;
  let deleted = 0;
  for (const row of candidates) {
    const ref = db.collection('receipts').doc(row.id);
    const images = await db.runTransaction(async tx => {
      const fresh = (await tx.get(ref)).data();
      if (!eligible(fresh, uid, since)) return null;
      tx.delete(ref);
      return fresh.imageUrls || [];
    });
    if (!images) continue;
    deleted++;
    // URL lama tanpa jalur akun tidak cukup untuk membuktikan pemilik objek.
    for (const image of images) {
      const match = /^\/receipt-images\/([a-f0-9-]{36}\.png)$/.exec(image);
      if (match) await (await resolveBucket()).file(objectPath(uid, match[1])).delete({ ignoreNotFound: true });
    }
  }
  console.log('Nota dihapus:', deleted);
}

if (require.main === module) main().catch(error => {
  console.error('Pembersihan gagal', error.code || 'periksa parameter');
  process.exitCode = 1;
});
module.exports = { eligible };
