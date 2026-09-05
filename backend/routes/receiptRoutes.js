// Route nota versi lama (TIDAK di-mount di index.js — dead code, dibiarkan untuk referensi).
// Terhubung ke: controllers/receiptController.js
const express = require('express');
const router = express.Router();
const { getAllReceipts, getReceiptById, createReceipt } = require('../controllers/receiptController');

router.get('/', getAllReceipts);
router.get('/:id', getReceiptById);
router.post('/', createReceipt);

module.exports = router;
