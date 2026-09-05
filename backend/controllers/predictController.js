// Jembatan raw Firestore data -> predictionService (regresi laba). Terhubung ke: services/firestoreService.js,
// services/predictionService.js, routes/predictRoutes.js, scripts/evaluateModel.js (reuse helper di bawah)
const firestoreService = require('../services/firestoreService');
const predictionService = require('../services/predictionService');

// GET /api/predict/laba?periodType=daily|weekly|monthly&n_periods_ahead=4&month=YYYY-MM|all
// Drill-down 2 mode (saling eksklusif, ditegakkan di UI ProfitChart.jsx):
// - daily/weekly -> titik per tanggal/Minggu1-4 DALAM 1 BULAN yang dipilih (tab UI "Harian"/"Mingguan").
//   Y = Laba Kotor.
// - monthly -> titik per bulan kalender lintas SELURUH histori (tab UI "Tahunan", hanya aktif saat
//   "Semua Periode" dipilih). Y = Laba Bersih (dikurangi biaya operasional).
const getPredictionLaba = async (req, res) => {
  try {
    const periodType = req.query.periodType || 'daily';
    const nPeriodsAhead = parseInt(req.query.n_periods_ahead, 10) || 0;
    const month = req.query.month;

    if (!['daily', 'weekly', 'monthly'].includes(periodType)) {
      return res.status(400).json({
        success: false,
        message: `periodType tidak valid: ${periodType}. Gunakan 'daily', 'weekly', atau 'monthly'.`,
      });
    }

    let allReceipts;
    let expenseMap = new Map();

    if (periodType === 'monthly') {
      // Tahunan: agregat SELURUH nota terverifikasi & expense, lintas bulan/tahun.
      const [receipts, expenses] = await Promise.all([
        firestoreService.getAllVerifiedReceipts(req.user.uid),
        firestoreService.getAllOperationalExpenses(req.user.uid),
      ]);
      allReceipts = receipts;
      expenseMap = new Map(expenses.map((e) => [e.monthYear, e]));
    } else {
      // Harian/Mingguan: SATU bulan spesifik saja — UI sudah menonaktifkan tab ini saat "Semua Periode" dipilih,
      // fallback bulan berjalan kalau month kosong/tidak valid (jaga-jaga request langsung ke endpoint).
      const targetMonth = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : currentMonthYear();
      allReceipts = (await firestoreService.getVerifiedReceiptsByMonth(req.user.uid, targetMonth)) || [];
    }

    if (allReceipts.length === 0) {
      return res.status(200).json({
        success: true,
        data: { labels: [], aktualData: [], prediksiData: [], modelMetrics: null },
        message: 'Belum ada nota terverifikasi untuk membentuk model prediksi.',
      });
    }

    // Basis data sparse (hanya tanggal yang punya nota) — tidak zero-fill tanggal kosong.
    const dailyDataLabaKotor = aggregateLabaKotorByDate(allReceipts);

    let dailyData;
    if (periodType === 'monthly') {
      dailyData = applyMonthlyOperationalAdjustment(dailyDataLabaKotor, expenseMap);
    } else {
      dailyData = dailyDataLabaKotor.map((d) => ({
        date: d.date,
        labaBersih: d.labaKotor,
      }));
    }

    const report = predictionService.generatePredictionReport(dailyData, periodType, nPeriodsAhead);

    const metricLabel = periodType === 'monthly' ? 'Laba Bersih' : 'Laba Kotor (Potensi)';

    // Cuma bikin penjelasan tren kalau prediksi memang ada (n>=2) — n=1 tidak punya slope untuk dijelaskan.
    const explanation = report.predictionAvailable ? buildExplanation(report, periodType) : null;

    return res.status(200).json({
      success: true,
      data: { ...report, metricLabel, explanation },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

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
  getPredictionLaba,
  // Diekspor tambahan untuk dipakai ulang oleh scripts/evaluateModel.js.
  aggregateLabaKotorByDate,
  applyMonthlyOperationalAdjustment,
};
