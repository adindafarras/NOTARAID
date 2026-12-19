// Entry point Express server. Mount authMiddleware lalu semua route
// (receipts inline di sini, products/expenses/ocr/predict/user via routes/*.js).
// Terhubung ke: firebase.js, services/firestoreService.js, middleware/authMiddleware.js, routes/*.js
require('dotenv').config();
const express = require('express');
const path = require('path');
const cors = require('cors');

const firestoreService = require('./services/firestoreService');
const { assertObject, assertMonth } = require('./services/writeValidation');
const productRoutes  = require('./routes/productRoutes');
const expenseRoutes  = require('./routes/expenseRoutes');
const ocrRoutes      = require('./routes/ocrRoutes');
const predictRoutes = require('./routes/predictRoutes');
const marginRoutes = require('./routes/marginRoutes');
const userRoutes = require('./routes/userRoutes');
const authMiddleware = require('./middleware/authMiddleware');
const sseService = require('./services/sseService');

const app  = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// Health check publik, tidak butuh auth. Dipindah dari '/' ke '/api/health' supaya path root
// bebas dipakai menyajikan index.html frontend (lihat blok express.static di bawah).
app.get('/api/health', (req, res) => {
  res.send('Backend Kios Nadya Server is Running and Integrated with FirestoreService!');
});

// Semua route /api/* di bawah ini wajib Bearer token valid — dibatasi ke prefix /api (bukan lagi
// global) supaya berkas statis frontend (di luar /api) tetap bisa diakses publik tanpa token.
app.use('/api', authMiddleware);
app.get('/api/receipt-images/:name', require('./services/storageService').readImage);

// Server-Sent Events: dorong notifikasi "data berubah" ke semua tab/device milik pengguna yang sama,
// supaya perubahan yang dibuat di satu device langsung tampak di device lain tanpa refresh manual (NF-03).
// Klien mengirim Bearer lewat fetch dan menyambung ulang ketika token kedaluwarsa.
app.get('/api/events', (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.flushHeaders();

  const userId = req.user.uid;
  sseService.addClient(userId, res);

  // Heartbeat supaya koneksi tidak diputus proxy/Nginx karena dianggap idle.
  const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 25000);

  const expiry = setTimeout(() => res.end(), Math.max(1, req.user.exp * 1000 - Date.now()));
  res.on('close', () => {
    clearTimeout(expiry);
    clearInterval(heartbeat);
    sseService.removeClient(userId, res);
  });
});

// Buat nota baru (hasil scan OCR / manual).
app.post('/api/receipts', async (req, res) => {
  try {
    const data = await firestoreService.addReceipt(req.user.uid, req.body);
    res.status(201).json({ success: true, data });
  } catch (e) { res.status(e.status || 500).json({ success: false, message: e.message }); }
});

// List semua nota milik user yang login.
app.get('/api/receipts', async (req, res) => {
  try {
    const data = await firestoreService.getAllReceipts(req.user.uid);
    res.json({ success: true, data });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Detail satu nota (dipakai halaman edit Verifikasi).
app.get('/api/receipts/:id', async (req, res) => {
  try {
    const r = await firestoreService.getReceiptById(req.user.uid, req.params.id);
    if (!r) return res.status(404).json({ success: false, message: "Nota tidak ditemukan" });
    res.json({ success: true, data: r });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Hapus seluruh nota.
app.delete('/api/receipts/:id', async (req, res) => {
  try {
    const data = await firestoreService.deleteReceipt(req.user.uid, req.params.id, {
      skipStockAdjustment: req.query.skipStockAdjustment === 'true',
    });
    res.json({ success: true, data });
  } catch (e) { respondToReceiptStockError(res, e); }
});

// Tambah satu item manual ke nota.
app.post('/api/receipts/:id/items', async (req, res) => {
  try {
    const data = await firestoreService.addItemToReceipt(req.user.uid, req.params.id, req.body);
    res.status(201).json({ success: true, data });
  } catch (e) { res.status(e.status || 500).json({ success: false, message: e.message }); }
});

// Finalisasi nota jadi "Terverifikasi" (juga upsert produk + stok).
app.patch('/api/receipts/:id/verify', async (req, res) => {
  try {
    const data = await firestoreService.verifyReceipt(req.user.uid, req.params.id);
    res.json({ success: true, data });
  } catch (e) { res.status(e.status || 500).json({ success: false, message: e.message }); }
});

// Simpan sebagai draf (validasi longgar, status tidak berubah).
app.patch('/api/receipts/:id/save-draft', async (req, res) => {
  try {
    const data = await firestoreService.saveDraftReceipt(req.user.uid, req.params.id);
    res.json({ success: true, data });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Update margin satu item lewat itemIndex.
app.patch('/api/receipts/:id/items/:itemIndex/margin', async (req, res) => {
  try {
    assertObject(req.body, 'Margin item');
    const data = await firestoreService.updateItemMargin(
      req.user.uid,
      req.params.id,
      req.params.itemIndex,
      req.body.markupPercent,
      {
        marginRekomendasi: req.body.marginRekomendasi,
        sumberMargin: req.body.sumberMargin,
      }
    );
    res.json({ success: true, data });
  } catch (e) { res.status(e.status || 500).json({ success: false, message: e.message }); }
});

// Edit seluruh field satu item (koreksi hasil OCR).
app.patch('/api/receipts/:id/items/:itemIndex', async (req, res) => {
  try {
    const data = await firestoreService.updateReceiptItem(req.user.uid, req.params.id, req.params.itemIndex, req.body, {
      skipStockAdjustment: req.query.skipStockAdjustment === 'true',
    });
    res.json({ success: true, data });
  } catch (e) { respondToReceiptStockError(res, e); }
});

// Hapus satu item dari nota.
app.delete('/api/receipts/:id/items/:itemIndex', async (req, res) => {
  try {
    const data = await firestoreService.deleteReceiptItem(req.user.uid, req.params.id, req.params.itemIndex, {
      skipStockAdjustment: req.query.skipStockAdjustment === 'true',
    });
    res.json({ success: true, data });
  } catch (e) { respondToReceiptStockError(res, e); }
});

function respondToReceiptStockError(res, error) {
  const payload = { success: false, message: error.message };
  if (error.code === 'STOCK_ADJUSTMENT_REQUIRED') payload.code = error.code;
  res.status(error.status || 500).json(payload);
}

// Terapkan satu margin ke semua item nota sekaligus.
app.patch('/api/receipts/:id/margin', async (req, res) => {
  try {
    const data = await firestoreService.updateAllItemsMargin(req.user.uid, req.params.id, req.body?.markupPercent);
    res.json({ success: true, data });
  } catch (e) { res.status(e.status || 500).json({ success: false, message: e.message }); }
});

// Update tanggal belanja nota.
app.patch('/api/receipts/:id/date', async (req, res) => {
  try {
    const data = await firestoreService.updateReceiptDate(req.user.uid, req.params.id, req.body?.date);
    res.json({ success: true, data });
  } catch (e) { res.status(e.status || 500).json({ success: false, message: e.message }); }
});

// Update nama supplier nota.
app.patch('/api/receipts/:id/supplier', async (req, res) => {
  try {
    const data = await firestoreService.updateReceiptSupplier(req.user.uid, req.params.id, req.body?.supplierName);
    res.json({ success: true, data });
  } catch (e) { res.status(e.status || 500).json({ success: false, message: e.message }); }
});

// Tambah satu foto halaman lanjutan ke nota (nota 2+ halaman) — dipanggil saat user scan/upload halaman tambahan
// baik sebelum finalisasi maupun saat edit nota yang sudah tersimpan/terverifikasi.
app.patch('/api/receipts/:id/images', async (req, res) => {
  try {
    const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : '';
    if (!imageUrl) {
      return res.status(400).json({ success: false, message: 'URL gambar nota wajib diisi.' });
    }
    const data = await firestoreService.addReceiptImage(req.user.uid, req.params.id, imageUrl);
    res.json({ success: true, data });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// Endpoint audit alternatif (tidak dipakai frontend saat ini) — hitung 6 metrik finansial sebulan.
app.post('/api/audit/update-finances', async (req, res) => {
  try {
    assertObject(req.body, 'Biaya operasional');
    const { monthYear, biayaOperasional, pendapatanLain } = req.body;
    assertMonth(monthYear);

    await firestoreService.setOperationalExpense(req.user.uid, { monthYear, biayaOperasional, pendapatanLain });

    const [receipts, expiredLogs] = await Promise.all([
      firestoreService.getVerifiedReceiptsByMonth(req.user.uid, monthYear),
      firestoreService.getExpiredLogsByMonth(req.user.uid, monthYear),
    ]);

    const pembelianBersih = receipts.reduce((sum, r) => sum + (Number(r.totalBelanja) || 0), 0);
    const hpp = pembelianBersih;
    const penjualan = receipts.reduce(
      (sum, r) => sum + (r.items || []).reduce((s, it) => s + it.hargaJualSatuan * it.qty, 0),
      0
    );
    const labaKotor = penjualan - hpp;
    const biaya = Number(biayaOperasional) || 0;
    const pendapatan = Number(pendapatanLain) || 0;
    const labaOperasional = labaKotor - biaya;
    const totalBebanKadaluarsa = expiredLogs.reduce((sum, log) => sum + (Number(log.totalRugi) || 0), 0);
    const labaBersih = labaOperasional + pendapatan - totalBebanKadaluarsa;

    res.status(201).json({
      success: true,
      data: {
        monthYear,
        pembelianBersih,
        hpp,
        penjualan,
        labaKotor,
        biayaOperasional: biaya,
        labaOperasional,
        pendapatanLain: pendapatan,
        totalBebanKadaluarsa,
        labaBersih,
      },
    });
  } catch (e) { res.status(e.status || 500).json({ success: false, message: e.message }); }
});

// Endpoint audit alternatif: catat barang kadaluarsa (tidak dipakai frontend saat ini).
app.post('/api/audit/report-expired', async (req, res) => {
  try {
    assertObject(req.body, 'Catatan kadaluarsa');
    const { productId, quantity, date } = req.body;
    const result = await firestoreService.addExpiredLog(req.user.uid, productId, { quantity, date });
    res.status(201).json({
      success: true,
      data: { id: result.id, monthYear: result.monthYear, totalRugi: result.totalRugi },
    });
  } catch (e) { res.status(e.status || 500).json({ success: false, message: e.message }); }
});

app.use('/api', productRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api', ocrRoutes);
app.use('/api/predict', predictRoutes);
app.use('/api/margin', marginRoutes);
app.use('/api/user', userRoutes);

// ===== Sajikan hasil build frontend (Vite) — satu proses Express melayani API sekaligus
// antarmuka web, supaya deployment cukup satu layanan (lihat backend/README.md bagian Deploy).
// Ditempatkan SETELAH seluruh route /api/* supaya tidak pernah menelan permintaan API. =====
const frontendDist = path.join(__dirname, '../frontend/dist');
app.use(express.static(frontendDist));

// Fallback SPA: permintaan GET apa pun yang bukan /api dan tidak cocok berkas statis di atas
// (mis. /dashboard, /scan-nota saat halaman di-refresh) tetap dikembalikan index.html, supaya
// React Router (client-side routing) yang menentukan halaman mana yang ditampilkan.
app.get(/^(?!\/api).*/, (req, res) => {
  res.sendFile(path.join(frontendDist, 'index.html'));
});

app.listen(PORT, () => {
  require('./services/trainingScheduler').start();
  console.log(`Server sedang berjalan di http://localhost:${PORT}`);
  console.log(`Endpoint OCR siap diuji di http://localhost:${PORT}/api/ocr`);
});
