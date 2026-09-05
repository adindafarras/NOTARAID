// Konfigurasi multer untuk upload foto nota (dipakai routes/ocrRoutes.js).
const multer = require('multer');

const storage = multer.memoryStorage(); // simpan di buffer memori, bukan disk

const fileFilter = (req, file, cb) => {
  const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png'];
  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Format file tidak didukung. Gunakan JPG, JPEG, atau PNG.'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // maks 5MB
  },
});

module.exports = upload;
