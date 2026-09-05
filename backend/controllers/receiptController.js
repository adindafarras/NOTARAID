// Handler nota versi lama — DEAD CODE (routes/receiptRoutes.js tidak di-mount di index.js;
// endpoint /api/receipts/* aktual didefinisikan inline di index.js). Dibiarkan konsisten (userId) untuk jaga-jaga.
const firestoreService = require('../services/firestoreService');

const getAllReceipts = async (req, res) => {
    try {
        const receipts = await firestoreService.getAllReceipts(req.user.uid);
        res.status(200).json({ success: true, data: receipts });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const getReceiptById = async (req, res) => {
    try {
        const receipt = await firestoreService.getReceiptById(req.user.uid, req.params.id);
        if (!receipt) return res.status(404).json({ success: false, message: 'Receipt tidak ditemukan' });
        res.status(200).json({ success: true, data: receipt });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const createReceipt = async (req, res) => {
    try {
        const newReceipt = await firestoreService.addReceipt(req.user.uid, req.body);
        res.status(201).json({ success: true, data: newReceipt });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

const verifyReceipt = async (req, res) => {
    try {
        await firestoreService.verifyReceipt(req.user.uid, req.params.id);
        res.status(200).json({ success: true, message: 'Nota berhasil diverifikasi' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

module.exports = { getAllReceipts, getReceiptById, createReceipt, verifyReceipt };
