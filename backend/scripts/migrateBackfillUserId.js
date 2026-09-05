// One-time migration: isi field userId pada dokumen lama yang belum punya (sebelum fitur multi-tenant).
// Aman dijalankan ulang (hanya menyentuh dokumen tanpa userId). Pakai: node scripts/migrateBackfillUserId.js <email>
// Terhubung ke: firebase.js, koleksi receipts/products/expired_logs/operational_expenses
const { db, admin } = require('../firebase');

function slugify(name) {
  return name.toLowerCase().trim().replace(/\s+/g, '_').replace(/[^\w]/g, '');
}

// Backfill userId di tempat (id dokumen tidak berubah) — untuk receipts & expired_logs.
async function migrateSimpleCollection(collectionName, uid) {
  const snap = await db.collection(collectionName).get();
  let migrated = 0;
  for (const doc of snap.docs) {
    const data = doc.data();
    if (data.userId) continue;
    await doc.ref.update({ userId: uid });
    migrated += 1;
    console.log(`  [${collectionName}] ${doc.id} -> userId di-set`);
  }
  console.log(`${collectionName}: ${migrated} dokumen di-backfill (dari total ${snap.size}).`);
}

// Products: id dokumen sekarang harus diprefix userId, jadi bikin dokumen baru lalu hapus yang lama.
async function migrateProducts(uid) {
  const snap = await db.collection('products').get();
  let migrated = 0;
  for (const doc of snap.docs) {
    const data = doc.data();
    if (data.userId) continue;

    const oldId = doc.id;
    const newId = `${uid}_${slugify(data.itemName || oldId)}`;
    await db.collection('products').doc(newId).set({ ...data, userId: uid });
    await doc.ref.delete();
    migrated += 1;
    console.log(`  [products] ${oldId} -> ${newId}`);
  }
  console.log(`products: ${migrated} dokumen di-backfill (dari total ${snap.size}).`);
}

// Operational_expenses: sama seperti products, id dokumen diprefix userId.
async function migrateOperationalExpenses(uid) {
  const snap = await db.collection('operational_expenses').get();
  let migrated = 0;
  for (const doc of snap.docs) {
    const data = doc.data();
    if (data.userId) continue;

    const oldId = doc.id;
    const newId = `${uid}_${data.monthYear || oldId}`;
    await db.collection('operational_expenses').doc(newId).set({ ...data, userId: uid });
    await doc.ref.delete();
    migrated += 1;
    console.log(`  [operational_expenses] ${oldId} -> ${newId}`);
  }
  console.log(`operational_expenses: ${migrated} dokumen di-backfill (dari total ${snap.size}).`);
}

async function main() {
  const email = process.argv[2];
  if (!email) {
    console.error('Pemakaian: node scripts/migrateBackfillUserId.js <email>');
    process.exit(1);
  }

  const userRecord = await admin.auth().getUserByEmail(email);
  const uid = userRecord.uid;
  console.log(`Ditemukan akun: ${email} -> uid: ${uid}\n`);

  await migrateSimpleCollection('receipts', uid);
  await migrateSimpleCollection('expired_logs', uid);
  await migrateProducts(uid);
  await migrateOperationalExpenses(uid);

  console.log('\nMigrasi selesai.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Migrasi gagal:', err);
  process.exit(1);
});
