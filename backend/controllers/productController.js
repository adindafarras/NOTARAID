// Handler produk + barang kadaluarsa. Terhubung ke: services/firestoreService.js, routes/productRoutes.js
const firestoreService = require('../services/firestoreService');
const { requestJobs, saveObservedPrice } = require('../services/marketplaceJobs');

// GET /products — list master stok produk milik user.
const getAllProducts = async (req, res) => {
    try {
        const products = req.query.includeInvoicePrice === 'true'
            ? await firestoreService.getProductsWithInvoicePrices(req.user.uid)
            : await firestoreService.getAllProducts(req.user.uid);
        res.status(200).json({ success: true, data: products });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const getMarketplacePrices = async (req, res) => {
    try {
        const data = await firestoreService.getMarketplacePrices(req.user.uid, req.params.id);
        res.json({ success: true, data });
    } catch (error) {
        res.status(error.status || 500).json({ success: false, message: error.message });
    }
};

const marketplaceJobs = async (req, res) => {
    try {
        const enqueue = req.method === 'POST';
        const force = enqueue && (req.query.force === 'true' || req.body?.force === true);
        const data = await requestJobs(req.user.uid, req.params.id, enqueue, force);
        res.status(enqueue && data.jobs.some(job => ['queued', 'processing'].includes(job.status)) ? 202 : 200)
            .json({ success: true, data });
    } catch (error) {
        if (!error.status) console.error('Marketplace jobs:', error.message);
        res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'Status marketplace gagal dimuat.' });
    }
};

const recordMarketplacePrice = async (req, res) => {
    try {
        const data = await saveObservedPrice(req.user.uid, req.params.id, req.body);
        res.status(200).json({ success: true, data });
    } catch (error) {
        if (!error.status) console.error('Simpan harga marketplace:', error.message);
        res.status(error.status || 500).json({ success: false, message: error.status ? error.message : 'Harga marketplace gagal disimpan.' });
    }
};

// POST /products — upsert (tambah baru / update stok kalau sudah ada).
const upsertProduct = async (req, res) => {
    try {
        const product = await firestoreService.upsertProduct(req.user.uid, req.body);
        res.status(200).json({ success: true, data: product });
    } catch (error) {
        res.status(error.status || 500).json({ success: false, message: error.message });
    }
};

// DELETE /products/:id — hapus produk dari daftar.
const deleteProduct = async (req, res) => {
    try {
        const result = await firestoreService.deleteProduct(req.user.uid, req.params.id);
        res.status(200).json({ success: true, message: 'Produk berhasil dihapus.', data: result });
    } catch (error) {
        res.status(400).json({ success: false, message: error.message });
    }
};

// PUT /products/:id/expired — toggle badge status kadaluarsa di UI produk.
const setProductExpired = async (req, res) => {
    try {
        const { isExpired } = req.body;
        await firestoreService.setProductExpired(req.user.uid, req.params.id, isExpired);
        res.status(200).json({ success: true, message: 'Status kadaluarsa diperbarui' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// POST /products/:id/expired-log — catat kejadian kadaluarsa (qty+rugi) & kurangi stok otomatis.
const addExpiredLog = async (req, res) => {
    try {
        const result = await firestoreService.addExpiredLog(req.user.uid, req.params.id, req.body);
        res.status(201).json({
            success: true,
            message: `Kerugian sebesar Rp${result.totalRugi.toLocaleString('id-ID')} berhasil dicatat.`,
            data: result,
        });
    } catch (error) {
        res.status(error.status || 500).json({ success: false, message: error.message });
    }
};

// DELETE /products/expired-log/:logId — hapus satu catatan kadaluarsa, stok dikembalikan otomatis.
const deleteExpiredLog = async (req, res) => {
    try {
        const result = await firestoreService.deleteExpiredLog(req.user.uid, req.params.logId);
        res.status(200).json({ success: true, message: 'Catatan kadaluarsa berhasil dihapus.', data: result });
    } catch (error) {
        res.status(error.status || 500).json({ success: false, message: error.message });
    }
};

// GET /products/expired-logs/:yearMonth — list barang kadaluarsa sebulan ("all" = lintas bulan).
const getExpiredLogs = async (req, res) => {
    try {
        const { yearMonth } = req.params;
        const logs = yearMonth === 'all'
            ? await firestoreService.getAllExpiredLogs(req.user.uid)
            : await firestoreService.getExpiredLogsByMonth(req.user.uid, yearMonth);
        res.status(200).json({ success: true, data: logs });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

module.exports = {
  getAllProducts, upsertProduct, setProductExpired, deleteProduct,
  addExpiredLog, deleteExpiredLog, getExpiredLogs,
  getMarketplacePrices, marketplaceJobs, recordMarketplacePrice,
};
