// Konfigurasi multer untuk upload foto nota (dipakai routes/ocrRoutes.js).
const multer = require('multer');

const storage = multer.memoryStorage(); // simpan di buffer memori, bukan disk

const fileFilter = (req, file, cb) => {
  const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Format file tidak didukung. Gunakan JPG, JPEG, PNG, atau PDF.'), false);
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
