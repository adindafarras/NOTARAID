// Upload foto nota ke Firebase Storage, non-fatal kalau Storage belum aktif. Terhubung ke: controllers/ocrController.js
const { admin } = require('../firebase');


let cachedBucketName = null;

// Deteksi nama bucket yang benar (2 konvensi penamaan Firebase berbeda tergantung umur project).
async function resolveBucket() {
  if (cachedBucketName) return admin.storage().bucket(cachedBucketName);

  const { project_id: PROJECT_ID } = require('../serviceAccountKey.json');
  const candidates = [
    `${PROJECT_ID}.firebasestorage.app`,
    `${PROJECT_ID}.appspot.com`,
  ];

  for (const name of candidates) {
    try {
      const bucket = admin.storage().bucket(name);
      const [exists] = await bucket.exists();
      if (exists) {
        cachedBucketName = name;
        return bucket;
      }
    } catch {
      // coba kandidat berikutnya
    }
  }

  throw new Error(
    `Tidak menemukan bucket Storage aktif untuk project '${PROJECT_ID}'. Aktifkan Firebase Storage lewat Firebase Console.`
  );
}

// Objek selalu berada di folder UID pemilik. Nama file dari klien tidak boleh berisi jalur.
const { createHash, randomUUID } = require('node:crypto');
const IMAGE = /^[a-f0-9-]{36}\.(jpg|png)$/;
function objectPath(uid, name) {
  if (!uid || !IMAGE.test(name)) throw new Error('Referensi foto tidak valid.');
  const key = createHash('sha256').update(uid).digest('hex');
  return `private-receipts/${key}/${name}`;
}

async function uploadReceiptImage(buffer, uid) {
  try {
    const bucket = await resolveBucket();
    const isPng = buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
    if (!isPng && !(buffer[0] === 255 && buffer[1] === 216)) return null;
    const name = randomUUID() + (isPng ? '.png' : '.jpg');
    const file = bucket.file(objectPath(uid, name));
    await file.save(buffer, { contentType: isPng ? 'image/png' : 'image/jpeg',
      metadata: { cacheControl: 'private, no-store' } });
    return '/receipt-images/' + name;
  } catch (error) {
    console.warn('[storageService] Gagal menyimpan foto', error.code);
    return null;
  }
}

async function readImage(req, res) {
  if (!IMAGE.test(req.params.name)) return res.sendStatus(404);
  try {
    const bucket = await resolveBucket();
    const [buffer] = await bucket.file(objectPath(req.user.uid, req.params.name)).download();
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    return res.type(req.params.name.endsWith('.png') ? 'png' : 'jpg').send(buffer);
  } catch (error) {
    return res.sendStatus(error.code === 404 ? 404 : 503);
  }
}

module.exports = { uploadReceiptImage, readImage, objectPath, resolveBucket };
