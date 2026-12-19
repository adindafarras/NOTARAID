// Jembatan raw Firestore data -> mlServiceClient (Ridge Regression bulanan) & predictionService (fallback/harian).
// Terhubung ke: services/firestoreService.js, services/mlServiceClient.js, services/predictionService.js, routes/predictRoutes.js
const firestoreService = require('../services/firestoreService');
const predictionService = require('../services/predictionService');
const mlServiceClient = require('../services/mlServiceClient');

// GET /api/predict/laba?periodType=daily|weekly|monthly&n_periods_ahead=4&month=YYYY-MM|all
// - monthly -> CRISP-DM Ridge Regression lintas seluruh bulan kalender lengkap (termasuk bulan 0 transaksi).
// - daily/weekly -> dipertahankan untuk kompatibilitas skrip/endpoint lama.
function checkedMonth(value, training = false) {
  if (value == null || value === '') return null;
  const current = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }).slice(0, 7);
  if (typeof value !== 'string' || !/^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/.test(value) ||
      value > current || (training && value !== current)) {
    throw Object.assign(new Error('Periode prediksi atau pelatihan tidak valid.'), { status: 400 });
  }
  return value;
}

const getPredictionLaba = async (req, res) => {
  try {
    const periodType = req.query.periodType || 'daily';
    const nPeriodsAhead = Math.min(365, Math.max(0, parseInt(req.query.n_periods_ahead, 10) || 0));
    const month = req.query.month;

    if (!['daily', 'weekly', 'monthly'].includes(periodType)) {
      return res.status(400).json({
        success: false,
        message: `periodType tidak valid: ${periodType}. Gunakan 'daily', 'weekly', atau 'monthly'.`,
      });
    }

    if (periodType === 'monthly') {
      const allReceipts = await firestoreService.getAllVerifiedReceipts(req.user.uid);
      if (allReceipts.length === 0) {
        return res.status(200).json({
          success: true,
          data: { labels: [], aktualData: [], prediksiData: [], modelMetrics: null, modelMeta: null },
          message: 'Belum ada nota terverifikasi untuk membentuk model prediksi.',
        });
      }

      const receiptSummaries = summarizeReceiptsForRidge(allReceipts);
      const ridgeReport = await mlServiceClient.predictRidgeMonthly({
        userId: req.user.uid,
        receipts: receiptSummaries,
        asOfMonth: checkedMonth(req.query.asOfMonth),
      });

      const explanation = ridgeReport.predictionAvailable ? buildRidgeExplanation(ridgeReport) : null;
      return res.status(200).json({
        success: true,
        data: {
          ...ridgeReport,
          metricLabel: 'Potensi Laba Bulanan',
          explanation,
        },
      });
    }

    // Harian/Mingguan: SATU bulan spesifik saja (dipertahankan untuk kompatibilitas backward)
    const targetMonth = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : currentMonthYear();
    const allReceipts = (await firestoreService.getVerifiedReceiptsByMonth(req.user.uid, targetMonth)) || [];

    if (allReceipts.length === 0) {
      return res.status(200).json({
        success: true,
        data: { labels: [], aktualData: [], prediksiData: [], modelMetrics: null },
        message: 'Belum ada nota terverifikasi untuk membentuk model prediksi.',
      });
    }

    const dailyDataLabaKotor = aggregateLabaKotorByDate(allReceipts);
    const dailyData = dailyDataLabaKotor.map((d) => ({
      date: d.date,
      labaBersih: d.labaKotor,
    }));

    const report = predictionService.generatePredictionReport(dailyData, periodType, nPeriodsAhead);
    const metricLabel = 'Laba Kotor (Potensi)';
    const explanation = report.predictionAvailable ? buildExplanation(report, periodType) : null;

    return res.status(200).json({
      success: true,
      data: { ...report, metricLabel, explanation },
    });
  } catch (error) {
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
};

// POST /api/predict/ridge/retrain
// Melatih ulang model Ridge Regression bulanan dari nota terverifikasi terbaru milik user.
const retrainRidgeLaba = async (req, res) => {
  try {
    const allReceipts = await firestoreService.getAllVerifiedReceipts(req.user.uid);
    const receiptSummaries = summarizeReceiptsForRidge(allReceipts);
    const result = await mlServiceClient.retrainRidgeMonthly({
      userId: req.user.uid,
      receipts: receiptSummaries,
      asOfMonth: checkedMonth(req.body?.asOfMonth, true),
    });
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
};

function summarizeReceiptsForRidge(receipts) {
  return (receipts || []).filter(r => r.totalPotensiLaba != null && Number.isFinite(Number(r.totalPotensiLaba))).map((r) => ({
    date: r.date,
    totalPotensiLaba: Number(r.totalPotensiLaba) || 0,
    totalKuantitas: (r.items || []).reduce((sum, it) => sum + (Number(it.qty) || 0), 0),
  }));
}

function buildRidgeExplanation(report) {
  const actualY = (report.aktualData || []).filter((v) => v !== null && v !== undefined);
  const nActual = report.nActual || actualY.length;
  const meta = report.modelMeta || {};
  const nextLabel = meta.forecastMonthLabel || 'bulan berikutnya';
  const nextVal = meta.forecastValue ?? 0;
  const range = meta.forecastRange || {};
  const lastVal = actualY.length > 0 ? actualY[actualY.length - 1] : 0;

  const diff = nextVal - lastVal;
  const threshold = Math.max(10000, Math.abs(lastVal) * 0.08);
  const trend = diff > threshold ? 'naik' : diff < -threshold ? 'turun' : 'stabil';

  const paragraphs = [
    'Prediksi potensi laba bulanan menggunakan metode Ridge Regression dengan melihat dua hal, yaitu rata-rata potensi laba selama 3 bulan terakhir dan jumlah barang yang dibeli pada bulan sebelumnya.',
    `Berdasarkan data selama ${nActual} bulan lengkap, termasuk bulan ketika tidak ada pembelian barang, potensi laba untuk ${nextLabel} diperkirakan sebesar ${formatRupiahID(nextVal)}${
      range.high > 0 ? `, dengan perkiraan rentang antara ${formatRupiahID(range.low)} hingga ${formatRupiahID(range.high)}` : ''
    }.`,
    'Garis putus-putus Perkiraan Ridge baru dimulai pada bulan ke-4 (bukan dari bulan pertama) karena sistem membutuhkan data 3 bulan sebelumnya terlebih dahulu untuk menghitung rata-rata awal.',
    'Perkiraan rentang menunjukkan batas bawah hingga batas atas perkiraan berdasarkan rata-rata selisih prediksi pada bulan-bulan sebelumnya, karena kondisi belanja setiap bulan bisa naik atau turun.',
    'Perlu diketahui bahwa angka tersebut merupakan perkiraan keuntungan dari barang yang dibeli berdasarkan nota supplier, dengan asumsi seluruh barang berhasil terjual. Jadi, angka ini bukan keuntungan aktual yang tercatat dari transaksi penjualan. Prediksi dapat diperbarui setiap bulan setelah seluruh nota pembelian pada bulan tersebut selesai diverifikasi.',
  ];

  return { trend, paragraphs };
}

// ============================================================
// Helper functions
// ============================================================

// Bulan kalender berjalan, format "YYYY-MM" — fallback saat Harian/Mingguan diminta tanpa month valid.
function currentMonthYear() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

// Agregasi totalPotensiLaba per tanggal dari daftar receipts.
function aggregateLabaKotorByDate(receipts) {
  const map = new Map();
  for (const r of receipts) {
    const key = r.date;
    const laba = r.totalPotensiLaba || 0;
    map.set(key, (map.get(key) || 0) + laba);
  }
  return Array.from(map.entries())
    .map(([date, labaKotor]) => ({ date, labaKotor }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

// Mode monthly: sebar (pendapatanLain - biayaOperasional) per bulan merata ke tiap tanggal.
function applyMonthlyOperationalAdjustment(dailyDataLabaKotor, expenseMap) {
  const daysPerMonth = new Map();
  for (const d of dailyDataLabaKotor) {
    const monthYear = d.date.slice(0, 7);
    daysPerMonth.set(monthYear, (daysPerMonth.get(monthYear) || 0) + 1);
  }

  return dailyDataLabaKotor.map((d) => {
    const monthYear = d.date.slice(0, 7);
    const expense = expenseMap.get(monthYear);

    if (!expense) {
      return { date: d.date, labaBersih: d.labaKotor };
    }

    const totalDays = daysPerMonth.get(monthYear);
    const biayaOperasional = expense.biayaOperasional || 0;
    const pendapatanLain = expense.pendapatanLain || 0;
    const netAdjustmentPerDay = (pendapatanLain - biayaOperasional) / totalDays;

    return { date: d.date, labaBersih: d.labaKotor + netAdjustmentPerDay };
  });
}

// ============================================================
// Penjelasan otomatis grafik
// ============================================================

const PERIOD_NOUN = { daily: 'hari', weekly: 'minggu', monthly: 'bulan' };

function formatRupiahID(value) {
  return `Rp${Math.round(Number(value) || 0).toLocaleString('id-ID')}`;
}

// Susun penjelasan tren grafik dalam bahasa awam dari hasil model (arah tren, forecast, disclaimer keandalan).
// Hanya mendeskripsikan pola angka, tidak menebak penyebab bisnis.
function buildExplanation(report, periodType) {
  const noun = PERIOD_NOUN[periodType] || 'periode';
  const actualY = report.aktualData.filter((v) => v !== null && v !== undefined);
  const nActual = report.nActual || actualY.length;
  const b = report.modelParams?.b || 0;

  const meanY = actualY.length ? actualY.reduce((s, v) => s + v, 0) / actualY.length : 0;
  const relSlope = meanY !== 0 ? b / Math.abs(meanY) : 0;
  let trend;
  if (Math.abs(relSlope) < 0.05) trend = 'stabil';
  else if (b > 0) trend = 'naik';
  else trend = 'turun';

  const paragraphs = [];

  if (trend === 'naik') {
    paragraphs.push(
      `Secara umum, tren potensi laba terlihat cenderung NAIK dari ${noun} ke ${noun} pada rentang data yang ada.`
    );
  } else if (trend === 'turun') {
    paragraphs.push(
      `Secara umum, tren potensi laba terlihat cenderung MENURUN dari ${noun} ke ${noun} pada rentang data yang ada.`
    );
  } else {
    paragraphs.push(
      `Secara umum, tren potensi laba terlihat RELATIF STABIL dari ${noun} ke ${noun} pada rentang data yang ada.`
    );
  }

  if (periodType === 'weekly') {
    paragraphs.push(
      'Satu bulan dibagi menjadi 4 minggu tetap: Minggu 1 (tanggal 1 sampai 7), Minggu 2 (8 sampai 14), ' +
      'Minggu 3 (15 sampai 21), dan Minggu 4 (22 sampai akhir bulan).'
    );
  }

  if (report.forecastCount > 0) {
    const firstForecast = report.prediksiData[nActual];
    paragraphs.push(
      `Jika pola transaksi saat ini berlanjut, potensi laba ${noun} berikutnya diperkirakan sekitar ${formatRupiahID(
        firstForecast
      )}.`
    );
  }

  if (periodType === 'weekly') {
    // Mingguan selalu maksimal 4 titik (Minggu1-4) per bulan, nambah nota TIDAK menambah jumlah titik,
    // beda dari Harian/Tahunan yang titiknya bisa terus bertambah. Pesan generik "makin banyak nota, makin
    // akurat" menyesatkan di sini, jadi dikasih penjelasan yang sesuai kondisi sebenarnya.
    const MAX_WEEKLY_POINTS = 4;
    if (nActual < MAX_WEEKLY_POINTS) {
      paragraphs.push(
        `Catatan: baru ${nActual} dari 4 minggu bulan ini yang tercatat memiliki transaksi, jadi prediksi ` +
        'masih kasar. Perkiraan akan makin stabil seiring bertambahnya transaksi di minggu-minggu berikutnya.'
      );
    } else {
      paragraphs.push(
        'Catatan: keempat minggu bulan ini sudah terisi, jumlah maksimal untuk tampilan ini. Lihat tab Tahunan ' +
        'untuk tren jangka panjang yang lebih kuat.'
      );
    }
  } else if (nActual < 5) {
    paragraphs.push(
      `Catatan: prediksi ini masih kasar karena baru terdapat ${nActual} ${noun} data dari nota yang telah ` +
      'diverifikasi. Perkiraan akan semakin akurat seiring bertambahnya nota yang Anda verifikasi.'
    );
  } else {
    paragraphs.push(
      `Prediksi ini disusun berdasarkan ${nActual} ${noun} data. Angka perkiraan tetap bersifat indikatif. ` +
      'Semakin banyak nota yang diverifikasi, semakin stabil pola yang terbentuk.'

    );
  }

  return { trend, paragraphs };
}

module.exports = {
  summarizeReceiptsForRidge,
  getPredictionLaba,
  retrainRidgeLaba,
  // Diekspor tambahan untuk dipakai ulang oleh scripts/evaluateModel.js.
  aggregateLabaKotorByDate,
  applyMonthlyOperationalAdjustment,
};
