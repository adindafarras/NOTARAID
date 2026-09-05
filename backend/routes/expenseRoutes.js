// Route biaya operasional + audit finansial bulanan.
// Terhubung ke: controllers/expenseController.js
const express = require('express');
const router = express.Router();
const { getAllExpenses, createExpense, getMonthlyFinancialAudit } = require('../controllers/expenseController');

router.get('/', getAllExpenses);
router.post('/', createExpense);
router.get('/audit/:yearMonth', getMonthlyFinancialAudit); // 9 kartu Riwayat Audit

module.exports = router;
