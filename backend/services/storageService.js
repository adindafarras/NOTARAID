// Upload foto nota ke Firebase Storage, non-fatal kalau Storage belum aktif. Terhubung ke: controllers/ocrController.js
const { admin } = require('../firebase');
const { project_id: PROJECT_ID } = require('../serviceAccountKey.json');

let cachedBucketName = null;

// Deteksi nama bucket yang benar (2 konvensi penamaan Firebase berbeda tergantung umur project).
async function resolveBucket() {
  if (cachedBucketName) return admin.storage().bucket(cachedBucketName);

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

// Upload buffer gambar, jadikan public, balikin URL (null kalau gagal, non-fatal).
async function uploadReceiptImage(buffer, mimetype = 'image/jpeg') {
  try {
    const bucket = await resolveBucket();
    const ext = (mimetype.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
    const filename = `receipts/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const file = bucket.file(filename);

    await file.save(buffer, { contentType: mimetype, public: true });
    await file.makePublic();

    return `https://storage.googleapis.com/${bucket.name}/${filename}`;
  } catch (error) {
    console.warn('[storageService] Upload foto nota gagal (Storage mungkin belum aktif):', error.message);
    return null;
  }
}

module.exports = { uploadReceiptImage };
