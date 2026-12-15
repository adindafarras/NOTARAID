// Konfigurasi multer untuk upload foto nota (dipakai routes/ocrRoutes.js).
const multer = require('multer');

const storage = multer.memoryStorage(); // simpan di buffer memori, bukan disk

const fileFilter = (req, file, cb) => {
  const allowedTypes = [
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/heic',
    'image/heif',
    'image/heic-sequence',
    'image/heif-sequence',
    'application/pdf',
    'application/x-pdf',
  ];
  const hasAllowedExt = /\.(jpe?g|png|heic|heif|pdf)$/i.test(file.originalname || '');
  const isHeicExt = /\.hei[cf]$/i.test(file.originalname || '');
  const isGenericMime = !file.mimetype || file.mimetype === 'application/octet-stream';

  if (allowedTypes.includes(file.mimetype) || isHeicExt || (isGenericMime && hasAllowedExt)) {
    cb(null, true);
  } else {
    cb(new Error('Gunakan file foto (JPG, PNG, HEIC) atau dokumen PDF.'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024, // maks 10MB (mendukung PDF multi-halaman)
  },
});

module.exports = upload;
