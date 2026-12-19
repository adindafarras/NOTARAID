// Route produk + barang kadaluarsa. Terhubung ke: controllers/productController.js
const express = require('express');
const router = express.Router();
const productController = require('../controllers/productController');

router.get('/products', productController.getAllProducts); // list master stok
router.get('/products/:id/marketplace-prices', productController.getMarketplacePrices);
router.post('/products/:id/marketplace-prices', productController.recordMarketplacePrice);
router.get('/products/:id/marketplace-jobs', productController.marketplaceJobs);
router.post('/products/:id/marketplace-jobs', productController.marketplaceJobs);
router.post('/products', productController.upsertProduct); // tambah/update otomatis
router.put('/products/:id/expired', productController.setProductExpired); // toggle status kadaluarsa
router.delete('/products/:id', productController.deleteProduct); // hapus produk
router.post('/products/:id/expired-log', productController.addExpiredLog); // catat kejadian kadaluarsa (qty+rugi)
router.get('/products/expired-logs/:yearMonth', productController.getExpiredLogs); // list barang kadaluarsa per bulan
router.delete('/products/expired-log/:logId', productController.deleteExpiredLog); // hapus 1 catatan + kembalikan stok

module.exports = router;
