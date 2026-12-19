// Migrasi satu nota yang telah ditinjau. Default hanya memeriksa metadata, tanpa menulis.
// node scripts/migrateReceiptImages.js <receiptId> <uid> [--apply]
const { db } = require('../firebase');
const { objectPath, resolveBucket } = require('../services/storageService');
const { randomUUID } = require('node:crypto');

async function migrate(id, uid, apply) {
  if (!id || !uid || id.includes('/') || uid.startsWith('--')) throw Error('parameter');
  const ref = db.collection('receipts').doc(id);
  const snapshot = await ref.get();
  const data = snapshot.data();
  if (!data || data.userId !== uid) throw Error('owner');
  const bucket = await resolveBucket();
  const images = data.imageUrls || [];
  const replacements = new Map();
  const prefix = 'https://storage.googleapis.com/' + bucket.name + '/';
  for (const url of new Set([...images, data.imageUrl].filter(Boolean))) {
    if (url.startsWith('/receipt-images/')) continue;
    if (!url.startsWith(prefix)) throw Error('bucket');
    const path = url.slice(prefix.length);
    if (!/^receipts\/[0-9]+-[a-z0-9]+\.(jpg|jpeg|png)$/i.test(path)) throw Error('path');
    const source = bucket.file(path);
    const [meta] = await source.getMetadata();
    if (!meta.md5Hash || !['image/png','image/jpeg','image/jpg'].includes(meta.contentType)) throw Error('format');
    if (!apply) continue;
    const name = randomUUID() + (meta.contentType === 'image/png' ? '.png' : '.jpg');
    const target = bucket.file(objectPath(uid, name));
    const [bytes] = await source.download();
    await target.save(bytes, { contentType: meta.contentType, metadata: { cacheControl:'private, no-store' },
      preconditionOpts: { ifGenerationMatch:0 } });
    const [copy] = await target.getMetadata();
    if (meta.md5Hash !== copy.md5Hash) throw Error('copy');
    replacements.set(url, '/receipt-images/' + name);
  }
  if (apply && replacements.size) {
    const changes = {};
    if (data.imageUrls) changes.imageUrls = images.map(url => replacements.get(url) || url);
    if (data.imageUrl) changes.imageUrl = replacements.get(data.imageUrl) || data.imageUrl;
    // Perubahan pemilik atau halaman selama penyalinan membatalkan pembaruan.
    await ref.update(changes, { lastUpdateTime: snapshot.updateTime });
  }
  console.log('Mode', apply ? 'salin' : 'pratinjau', 'referensi diganti', replacements.size);
}
if (require.main === module) migrate(process.argv[2], process.argv[3], process.argv.includes('--apply'))
  .catch(error => { console.error('Migrasi dihentikan', error.code || 'periksa referensi dan salinan'); process.exitCode=1; })
  .finally(() => db.terminate());
