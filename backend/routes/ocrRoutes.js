// Route upload+OCR foto nota. Terhubung ke: middleware/uploadMiddleware.js, controllers/ocrController.js
const express = require('express');
const router = express.Router();
const upload = require('../middleware/uploadMiddleware');
const { handleOCR } = require('../controllers/ocrController');

// Bungkus error multer (file kebesaran/format salah) jadi JSON, bukan HTML default Express.
// err.code === 'LIMIT_FILE_SIZE' -> pesan bawaan Multer ("File too large") diterjemahkan;
// error lain (mis. format tidak didukung dari fileFilter) sudah berbahasa Indonesia dari sumbernya.
const uploadMiddleware = (req, res, next) => {
  upload.single('image')(req, res, (err) => {
    if (err) {
      const message = err.code === 'LIMIT_FILE_SIZE'
        ? 'Ukuran file maksimal 10 MB. Coba perkecil ukuran file atau foto ulang nota.'
        : (err.message || 'File nota tidak bisa dibaca. Coba pilih file yang lain.');
      return res.status(400).json({
        success: false,
        errorCategory: 'FILE',
        message,
      });
    }
    next();
  });
};

// GET /ocr tidak didukung, kasih pesan jelas.
router.get('/ocr', (req, res) => {
  res.status(405).json({
    success: false,
    message: 'Endpoint OCR hanya mendukung POST dengan file gambar. Gunakan form-data field image dan sertakan Authorization Bearer token yang valid.',
  });
});

router.post('/ocr', uploadMiddleware, handleOCR);

module.exports = router;
