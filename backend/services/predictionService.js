// Prediksi Laba Bersih via Simple Linear Regression (OLS). Drill-down 3 granularitas:
// Harian (titik transaksi dalam 1 bulan), Mingguan (Minggu1-4 dalam 1 bulan), Bulanan (Jan-Des dalam 1 tahun,
// tab UI-nya berlabel "Tahunan"). Pipeline: Agregasi Periode -> Sorting -> OLS -> Forecast -> Evaluasi.
// Terhubung ke: controllers/predictController.js, scripts/evaluateModel.js

// ============================================================
// 1. DATA PREPARATION
// ============================================================

// Kelompokkan data laba harian jadi periode Harian/Mingguan(Minggu1-4)/Bulanan.
function aggregateByPeriod(dailyData, periodType = 'daily') {
  if (!Array.isArray(dailyData) || dailyData.length === 0) return [];

  if (periodType === 'daily') {
    return dailyData.map((d) => ({
      periodLabel: d.date,
      periodKey: d.date,
      labaBersih: d.labaBersih,
    }));
  }

  const buckets = new Map();

  for (const entry of dailyData) {
    const dateObj = new Date(entry.date);
    let key, label;

    if (periodType === 'weekly') {
      // Bucket tetap per bulan (BUKAN ISO week): Minggu1=tgl1-7, Minggu2=8-14, Minggu3=15-21, Minggu4=22-akhir bulan.
      const monthKey = entry.date.slice(0, 7);
      const dayOfMonth = dateObj.getDate();
      const weekNum = dayOfMonth <= 7 ? 1 : dayOfMonth <= 14 ? 2 : dayOfMonth <= 21 ? 3 : 4;
      key = `${monthKey}-M${weekNum}`;
      label = `Minggu ${weekNum}`;
    } else if (periodType === 'monthly') {
      const y = dateObj.getFullYear();
      const m = dateObj.getMonth() + 1;
      key = `${y}-${String(m).padStart(2, '0')}`;
      label = dateObj.toLocaleString('id-ID', { month: 'long', year: 'numeric' });
    } else {
      throw new Error(`periodType tidak valid: ${periodType}`);
    }

    if (!buckets.has(key)) {
      buckets.set(key, { periodLabel: label, periodKey: key, labaBersih: 0 });
    }
    buckets.get(key).labaBersih += entry.labaBersih;
  }

  return Array.from(buckets.values()).sort((a, b) =>
    a.periodKey.localeCompare(b.periodKey)
  );
}

// Isi periode kosong dengan labaBersih=0 supaya X tetap berurutan (tidak dipakai lagi untuk weekly, sudah diimputasi di level harian).
function imputeMissingPeriods(sortedData, periodType) {
  if (sortedData.length <= 1) return sortedData;
  if (periodType === 'weekly') return sortedData;

  const result = [];
  for (let i = 0; i < sortedData.length - 1; i++) {
    result.push(sortedData[i]);
    const gapFillers = generateGapPeriods(
      sortedData[i].periodKey,
      sortedData[i + 1].periodKey,
      periodType
    );
    result.push(...gapFillers);
  }
  result.push(sortedData[sortedData.length - 1]);
  return result;
}

function generateGapPeriods(startKey, endKey, periodType) {
  const gaps = [];
  if (periodType === 'daily') {
    let cursor = new Date(startKey);
    cursor.setDate(cursor.getDate() + 1);
    const end = new Date(endKey);
    while (cursor < end) {
      const key = cursor.toISOString().slice(0, 10);
      gaps.push({ periodLabel: key, periodKey: key, labaBersih: 0 });
      cursor.setDate(cursor.getDate() + 1);
    }
  } else if (periodType === 'monthly') {
    let [y, m] = startKey.split('-').map(Number);
    const [endY, endM] = endKey.split('-').map(Number);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
    while (y < endY || (y === endY && m < endM)) {
      const key = `${y}-${String(m).padStart(2, '0')}`;
      const label = new Date(y, m - 1, 1).toLocaleString('id-ID', { month: 'long', year: 'numeric' });
      gaps.push({ periodLabel: label, periodKey: key, labaBersih: 0 });
      m += 1;
      if (m > 12) { m = 1; y += 1; }
    }
  }
  return gaps;
}

// ============================================================
// 2. ALGORITMA OLS (MODELLING)
// ============================================================

// Ubah data periode terurut jadi pasangan (X,Y) dengan X = indeks sekuensial.
function buildXYSeries(periodData) {
  const X = periodData.map((_, i) => i);
  const Y = periodData.map((p) => p.labaBersih);
  return { X, Y };
}

// Hitung koefisien regresi (b) & konstanta (a) via OLS.
function calculateOLS(X, Y) {
  const n = X.length;
  if (n < 2) {
    throw new Error('Data historis minimal 2 periode untuk membentuk model regresi.');
  }

  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
  for (let i = 0; i < n; i++) {
    sumX += X[i];
    sumY += Y[i];
    sumXY += X[i] * Y[i];
    sumX2 += X[i] * X[i];
  }

  const denominator = n * sumX2 - sumX * sumX;
  if (denominator === 0) {
    throw new Error('Tidak dapat menghitung regresi: variansi X = 0.');
  }

  const b = (n * sumXY - sumX * sumY) / denominator;
  const a = (sumY - b * sumX) / n;

  return { a, b, n };
}

// Prediksi Y = a + bX untuk satu/banyak nilai X.
function predict(a, b, xValues) {
  return xValues.map((x) => a + b * x);
}

// ============================================================
// 3. EVALUASI MODEL
// ============================================================

function calculateMAE(actual, predicted) {
  const n = actual.length;
  const sumAbsError = actual.reduce((acc, y, i) => acc + Math.abs(y - predicted[i]), 0);
  return sumAbsError / n;
}

function calculateMSE(actual, predicted) {
  const n = actual.length;
  const sumSqError = actual.reduce((acc, y, i) => acc + (y - predicted[i]) ** 2, 0);
  return sumSqError / n;
}

function calculateR2(actual, predicted) {
  const n = actual.length;
  const meanY = actual.reduce((acc, y) => acc + y, 0) / n;
  const ssTotal = actual.reduce((acc, y) => acc + (y - meanY) ** 2, 0);
  const ssResidual = actual.reduce((acc, y, i) => acc + (y - predicted[i]) ** 2, 0);
  if (ssTotal === 0) return 1;
  return 1 - ssResidual / ssTotal;
}

function evaluateModel(actual, predicted) {
  return {
    mae: calculateMAE(actual, predicted),
    mse: calculateMSE(actual, predicted),
    r2: calculateR2(actual, predicted),
  };
}

// ============================================================
// 4. ORCHESTRATOR (dipanggil oleh controller)
// ============================================================

// Fungsi utama dipanggil controller untuk endpoint /api/predict/laba.
function generatePredictionReport(dailyData, periodType = 'daily', nPeriodsAhead = 0) {
  // Basis X regresi HANYA periode yang benar-benar punya nota terverifikasi (sparse, tidak zero-fill).
  const periodData = aggregateByPeriod(dailyData, periodType);

  const { X, Y } = buildXYSeries(periodData);

  // n<=1: Data Aktual tetap ditampilkan, tapi regresi butuh minimal 2 titik untuk slope —
  // kembalikan prediksi null/tidak tersedia (bukan error) alih-alih memaksa calculateOLS.
  if (X.length <= 1) {
    return {
      labels: periodData.map((p) => p.periodLabel),
      aktualData: Y,
      prediksiData: Y.map(() => null),
      nActual: X.length,
      forecastCount: 0,
      modelMetrics: null,
      modelParams: null,
      predictionAvailable: false,
    };
  }

  const { a, b, n } = calculateOLS(X, Y);

  const predictedHistorical = predict(a, b, X);

  const modelMetrics = evaluateModel(Y, predictedHistorical);

  // Forecast dibatasi maksimal sebanyak n (jumlah periode data aktual) — ekstrapolasi jauh tidak reliable.
  const effectiveAhead = Math.min(Math.max(nPeriodsAhead, 0), n);
  let forecastLabels = [];
  let forecastValues = [];
  if (effectiveAhead > 0) {
    const futureX = Array.from({ length: effectiveAhead }, (_, i) => n + i);
    forecastValues = predict(a, b, futureX);
    forecastLabels = generateFutureLabels(periodData, periodType, effectiveAhead);
  }

  return {
    labels: [...periodData.map((p) => p.periodLabel), ...forecastLabels],
    aktualData: [...Y, ...Array(effectiveAhead).fill(null)],
    prediksiData: [...predictedHistorical, ...forecastValues],
    nActual: n,
    forecastCount: effectiveAhead,
    modelMetrics: {
      mae: Number(modelMetrics.mae.toFixed(2)),
      mse: Number(modelMetrics.mse.toFixed(2)),
      r2: Number(modelMetrics.r2.toFixed(4)),
    },
    modelParams: { a: Number(a.toFixed(4)), b: Number(b.toFixed(4)) },
    predictionAvailable: true,
  };
}

// Generate label periode masa depan untuk chart (mis. "Minggu 12, 2026").
function generateFutureLabels(periodData, periodType, count) {
  const lastKey = periodData[periodData.length - 1].periodKey;
  const labels = [];

  if (periodType === 'daily') {
    let cursor = new Date(lastKey);
    for (let i = 0; i < count; i++) {
      cursor.setDate(cursor.getDate() + 1);
      labels.push(cursor.toISOString().slice(0, 10));
    }
  } else if (periodType === 'monthly') {
    let [y, m] = lastKey.split('-').map(Number);
    for (let i = 0; i < count; i++) {
      m += 1;
      if (m > 12) { m = 1; y += 1; }
      labels.push(new Date(y, m - 1, 1).toLocaleString('id-ID', { month: 'long', year: 'numeric' }));
    }
  } else if (periodType === 'weekly') {
    // lastKey format: "YYYY-MM-M<1-4>". Lewat Minggu4 -> lompat ke Minggu1 bulan berikutnya.
    const [yearMonth, wPart] = lastKey.split('-M');
    let [y, m] = yearMonth.split('-').map(Number);
    let w = Number(wPart);
    for (let i = 0; i < count; i++) {
      w += 1;
      if (w > 4) {
        w = 1;
        m += 1;
        if (m > 12) { m = 1; y += 1; }
      }
      labels.push(`Minggu ${w}`);
    }
  }
  return labels;
}

module.exports = {
  aggregateByPeriod,
  imputeMissingPeriods,
  buildXYSeries,
  calculateOLS,
  predict,
  evaluateModel,
  generatePredictionReport,
};
