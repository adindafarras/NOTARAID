// Handler biaya operasional + audit finansial bulanan. Terhubung ke: services/firestoreService.js, routes/expenseRoutes.js
const firestoreService = require('../services/firestoreService');

// GET /api/expenses — list semua biaya operasional/pendapatan lain milik user.
const getAllExpenses = async (req, res) => {
    try {
        const expenses = await firestoreService.getAllOperationalExpenses(req.user.uid);
        res.status(200).json({ success: true, data: expenses });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

// POST /api/expenses — simpan/update biaya operasional & pendapatan lain sebulan.
const createExpense = async (req, res) => {
    try {
        const newExpense = await firestoreService.setOperationalExpense(req.user.uid, req.body);
        res.status(201).json({ success: true, data: newExpense });
    } catch (error) {
        res.status(error.status || 500).json({ success: false, message: error.message });
    }
};

// GET /api/expenses/audit/:yearMonth — hitung 9 kartu Riwayat Audit dari receipts+expenses+expired_logs.
const getMonthlyFinancialAudit = async (req, res) => {
    try {
        const { yearMonth } = req.params;

        const isAll = yearMonth === 'all'; // "Tampilkan Semua": agregasi seluruh periode sekaligus
        const validFormat = isAll || /^\d{4}-(0[1-9]|1[0-2])$/.test(yearMonth);
        if (!validFormat) {
            return res.status(400).json({
                success: false,
                message: "Format yearMonth tidak valid. Gunakan format YYYY-MM (contoh: 2026-06) atau 'all'.",
            });
        }

        let receipts, expiredLogs, biayaOperasional, pendapatanLain;
        if (isAll) {
            const [allReceipts, allExpenses, allLogs] = await Promise.all([
                firestoreService.getAllVerifiedReceipts(req.user.uid),
                firestoreService.getAllOperationalExpenses(req.user.uid),
                firestoreService.getAllExpiredLogs(req.user.uid),
            ]);
            receipts = allReceipts;
            expiredLogs = allLogs;
            biayaOperasional = allExpenses.reduce((s, e) => s + (Number(e.biayaOperasional) || 0), 0);
            pendapatanLain = allExpenses.reduce((s, e) => s + (Number(e.pendapatanLain) || 0), 0);
        } else {
            const [monthReceipts, expenseDoc, monthLogs] = await Promise.all([
                firestoreService.getVerifiedReceiptsByMonth(req.user.uid, yearMonth),
                firestoreService.getOperationalExpenseByMonth(req.user.uid, yearMonth),
                firestoreService.getExpiredLogsByMonth(req.user.uid, yearMonth),
            ]);
            receipts = monthReceipts;
            expiredLogs = monthLogs;
            biayaOperasional = expenseDoc.biayaOperasional;
            pendapatanLain = expenseDoc.pendapatanLain;
        }

        // 1 & 2. HPP & Jumlah Nota
        const hpp = receipts.reduce((sum, r) => sum + (Number(r.totalBelanja) || 0), 0);
        const jumlahNota = receipts.length;

        // 3. Laba Kotor = SUM(totalPotensiLaba)
        const labaKotor = receipts.reduce((sum, r) => sum + (Number(r.totalPotensiLaba) || 0), 0);

        // 4. Laba Operasional = Laba Kotor - Biaya Operasional
        const labaOperasional = labaKotor - biayaOperasional;

        // 5. Beban Lain = SUM(totalRugi) dari expired_logs bulan ini
        const bebanLain = expiredLogs.reduce((sum, log) => sum + (Number(log.totalRugi) || 0), 0);

        // 6. Laba Bersih = Laba Operasional + Pendapatan Lain - Beban Lain
        const labaBersih = labaOperasional + pendapatanLain - bebanLain;

        // 7. Rata-Rata Margin (weighted, konsep Gross Profit Margin): SUM(totalPotensiLaba) / SUM(totalBelanja) * 100 —
        // dihitung sekali dari akumulasi total (hpp & labaKotor di atas), BUKAN dirata-rata dari persentase tiap nota.
        // Nota bernilai besar otomatis punya bobot lebih besar terhadap angka akhir, sesuai definisi GPM standar.
        const rataRataMargin = hpp > 0 ? (labaKotor / hpp) * 100 : 0;

        return res.status(200).json({
            success: true,
            message: `Kalkulasi audit untuk periode ${yearMonth} berhasil dibuat.`,
            data: {
                yearMonth,
                cards: {
                    totalNotaBulanIni: hpp,
                    jumlahNota,
                    labaKotor,
                    biayaOperasional,
                    labaOperasional,
                    bebanLain,
                    pendapatanLain,
                    labaBersih,
                    rataRataMargin,
                },
            },
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
};

module.exports = { getAllExpenses, createExpense, getMonthlyFinancialAudit };
