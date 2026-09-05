// Bandingkan evaluasi model regresi (MAE/MSE/R²) antara data PRODUKSI (nota asli + sintetis, sebagaimana
// benar-benar dipakai fitur Grafik Potensi Laba di Dashboard) vs data ASLI SAJA (nota asli, disaring tanpa
// mengubah/menghapus basis data produksi). Dipakai untuk Bab 3.8 skripsi (Tabel 3.21 & 3.22).
//
// Nota sintetis dikenali lewat heuristik YANG SAMA dengan deleteSyntheticReceipts.js: imageUrls berisi
// tepat 1 URL berekstensi .png (nota asli hasil OCR kamera selalu .jpg/.jpeg) DAN createdAt >= cutoff
// waktu augmentasi dijalankan.
//
// Harian & Mingguan (di-scope ke SATU bulan, sesuai desain fitur asli di predictController.js) dievaluasi
// pada BULAN YANG SAMA untuk kedua dataset — bulan dengan jumlah NOTA ASLI terbanyak — supaya perbandingan
// mengisolasi satu variabel saja (ada/tidaknya data sintetis pada bulan itu), bukan ikut membandingkan
// jendela waktu yang berbeda. Tahunan tetap dievaluasi lintas SELURUH histori tiap dataset (sesuai desain
// aslinya), karena granularitas ini memang dirancang lintas periode, bukan satu bulan.
//
// Pakai: node scripts/evaluateModelComparison.js <email> <syntheticFromDateISO> [bulanAcuanOverride]
// Contoh: node scripts/evaluateModelComparison.js farrasfiqa05@gmail.com 2026-07-25T00:00:00.000Z 2026-01
// bulanAcuanOverride opsional: kalau diisi, dipakai sebagai bulan acuan Harian/Mingguan alih-alih
// otomatis memilih bulan dengan nota asli terbanyak.
//
// Terhubung ke: services/firestoreService.js, services/predictionService.js, controllers/predictController.js
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { admin } = require('../firebase');
const firestoreService = require('../services/firestoreService');
const predictionService = require('../services/predictionService');
const {
  aggregateLabaKotorByDate,
  applyMonthlyOperationalAdjustment,
} = require('../controllers/predictController');

const PERIOD_LABELS = { daily: 'Harian', weekly: 'Mingguan', monthly: 'Tahunan' };

function formatRupiah(value) {
  return `Rp${Math.round(Number(value) || 0).toLocaleString('id-ID')}`;
}
function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function interpretR2(r2) {
  if (r2 >= 0.7) return 'KUAT';
  if (r2 >= 0.4) return 'SEDANG';
  return 'LEMAH';
}

// Sama persis dengan deleteSyntheticReceipts.js: 1 foto .png + createdAt >= cutoff.
function isSynthetic(r, fromDateISO) {
  const isPngImage = Array.isArray(r.imageUrls) && r.imageUrls.length === 1 && /\.png$/i.test(r.imageUrls[0]);
  const isFromRun = typeof r.createdAt === 'string' && r.createdAt >= fromDateISO;
  return isPngImage && isFromRun;
}

// dailyData persis mengikuti buildDailyData() di evaluateModel.js / getPredictionLaba() di predictController.js,
// tapi menerima array receipts custom supaya bisa dipakai untuk subset data (asli-saja) tanpa query terpisah.
function buildDailyDataFromReceipts(receipts, periodType, month, expenseMap) {
  if (periodType === 'monthly') {
    const dailyDataLabaKotor = aggregateLabaKotorByDate(receipts);
    return applyMonthlyOperationalAdjustment(dailyDataLabaKotor, expenseMap);
  }
  const scoped = receipts.filter((r) => r.date && r.date.startsWith(month));
  const dailyDataLabaKotor = aggregateLabaKotorByDate(scoped);
  return dailyDataLabaKotor.map((d) => ({ date: d.date, labaBersih: d.labaKotor }));
}

function evaluate(receipts, periodType, month, expenseMap) {
  const dailyData = buildDailyDataFromReceipts(receipts, periodType, month, expenseMap);
  if (dailyData.length < 2) {
    return { ok: false, nData: dailyData.length };
  }
  const report = predictionService.generatePredictionReport(dailyData, periodType, 0);
  return {
    ok: true,
    nActual: report.nActual,
    modelParams: report.modelParams,
    modelMetrics: report.modelMetrics,
    labels: report.labels,
    actualY: report.aktualData,
    predictedY: report.prediksiData,
  };
}

// ============================================================
// GRAFIK EVALUASI (SVG -> PNG via sharp): Data Aktual vs Prediksi Tren.
// ============================================================
function buildEvaluationChartSVG({ title, subtitle, labels, actualY, predictedY }) {
  const width = 760;
  const height = 420;
  const marginLeft = 85;
  const marginRight = 30;
  const marginTop = 84;
  const marginBottom = 78;
  const plotWidth = width - marginLeft - marginRight;
  const plotHeight = height - marginTop - marginBottom;

  const allValues = [...actualY, ...predictedY].filter(
    (v) => v !== null && v !== undefined && !Number.isNaN(v)
  );
  const minVRaw = Math.min(0, ...allValues);
  const maxVRaw = Math.max(...allValues, 1);
  const pad = (maxVRaw - minVRaw) * 0.08 || 1;
  const minV = minVRaw - pad;
  const maxV = maxVRaw + pad;
  const range = maxV - minV || 1;

  const n = labels.length;
  const xStep = n > 1 ? plotWidth / (n - 1) : 0;
  const xPos = (i) => marginLeft + i * xStep;
  const yPos = (v) => marginTop + plotHeight - ((v - minV) / range) * plotHeight;

  const buildPath = (values) => {
    let d = '';
    let drawing = false;
    values.forEach((v, i) => {
      if (v === null || v === undefined || Number.isNaN(v)) {
        drawing = false;
        return;
      }
      d += `${drawing ? 'L' : 'M'}${xPos(i).toFixed(1)},${yPos(v).toFixed(1)} `;
      drawing = true;
    });
    return d.trim();
  };

  const actualPath = buildPath(actualY);
  const predPath = buildPath(predictedY);

  const tickCount = 5;
  let yTicksSvg = '';
  for (let t = 0; t <= tickCount; t++) {
    const v = minV + (range * t) / tickCount;
    const y = yPos(v);
    yTicksSvg +=
      `<line x1="${marginLeft}" y1="${y.toFixed(1)}" x2="${width - marginRight}" y2="${y.toFixed(1)}" stroke="#f0dbe1" stroke-width="1"/>` +
      `<text x="${marginLeft - 10}" y="${(y + 3).toFixed(1)}" font-size="10" text-anchor="end" font-family="Arial" fill="#666">${Math.round(v).toLocaleString('id-ID')}</text>`;
  }

  const maxXLabels = 10;
  const labelStep = Math.max(1, Math.ceil(n / maxXLabels));
  let xLabelsSvg = '';
  let pointsSvg = '';
  labels.forEach((lab, i) => {
    if (actualY[i] !== null && actualY[i] !== undefined) {
      pointsSvg += `<circle cx="${xPos(i).toFixed(1)}" cy="${yPos(actualY[i]).toFixed(1)}" r="2.8" fill="#E4536B"/>`;
    }
    if (i % labelStep !== 0 && i !== n - 1) return;
    const lx = xPos(i);
    const ly = height - marginBottom + 14;
    xLabelsSvg += `<text x="${lx.toFixed(1)}" y="${ly}" font-size="9" text-anchor="end" font-family="Arial" fill="#666" transform="rotate(-40 ${lx.toFixed(1)} ${ly})">${escapeXml(lab)}</text>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <rect width="100%" height="100%" fill="#ffffff"/>
  <text x="${width / 2}" y="26" text-anchor="middle" font-size="15" font-weight="bold" font-family="Arial" fill="#7A1F35">${escapeXml(title)}</text>
  <text x="${width / 2}" y="45" text-anchor="middle" font-size="11" font-family="Arial" fill="#5a6472">${escapeXml(subtitle)}</text>
  ${yTicksSvg}
  <line x1="${marginLeft}" y1="${marginTop}" x2="${marginLeft}" y2="${height - marginBottom}" stroke="#333" stroke-width="1"/>
  <line x1="${marginLeft}" y1="${height - marginBottom}" x2="${width - marginRight}" y2="${height - marginBottom}" stroke="#333" stroke-width="1"/>
  <path d="${actualPath}" fill="none" stroke="#E4536B" stroke-width="2"/>
  ${pointsSvg}
  <path d="${predPath}" fill="none" stroke="#14213d" stroke-width="2" stroke-dasharray="6,4"/>
  ${xLabelsSvg}
  <g transform="translate(${width - 260}, ${marginTop - 22})">
    <line x1="0" y1="0" x2="18" y2="0" stroke="#E4536B" stroke-width="2"/>
    <text x="22" y="4" font-size="10" font-family="Arial" fill="#4D4D4D">Data Aktual</text>
    <line x1="110" y1="0" x2="128" y2="0" stroke="#14213d" stroke-width="2" stroke-dasharray="6,4"/>
    <text x="132" y="4" font-size="10" font-family="Arial" fill="#4D4D4D">Prediksi Tren</text>
  </g>
</svg>`;
}

async function renderChartPNG(svg) {
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function main() {
  const email = process.argv[2];
  const fromDateISO = process.argv[3];
  const monthOverride = process.argv[4];
  if (!email || !fromDateISO) {
    console.error('Pakai: node scripts/evaluateModelComparison.js <email> <syntheticFromDateISO>');
    process.exit(1);
  }

  const userRecord = await admin.auth().getUserByEmail(email);
  const uid = userRecord.uid;
  console.log(`Akun: ${email} (uid: ${uid})\n`);

  const [allReceipts, allExpenses] = await Promise.all([
    firestoreService.getAllVerifiedReceipts(uid),
    firestoreService.getAllOperationalExpenses(uid),
  ]);
  const expenseMap = new Map(allExpenses.map((e) => [e.monthYear, e]));

  const originalReceipts = allReceipts.filter((r) => !isSynthetic(r, fromDateISO));
  const syntheticCount = allReceipts.length - originalReceipts.length;

  console.log(`Total nota Terverifikasi (data produksi): ${allReceipts.length}`);
  console.log(`  - Nota asli    : ${originalReceipts.length}`);
  console.log(`  - Nota sintetis: ${syntheticCount}`);

  // Bulan acuan Harian/Mingguan = bulan dengan jumlah NOTA ASLI terbanyak (dipakai sama utk kedua dataset).
  const countByMonth = {};
  originalReceipts.forEach((r) => {
    const m = r.date.slice(0, 7);
    countByMonth[m] = (countByMonth[m] || 0) + 1;
  });
  const autoBestMonth = Object.entries(countByMonth).sort((a, b) => b[1] - a[1])[0]?.[0];
  const bestMonth = monthOverride || autoBestMonth;
  console.log(`Bulan acuan Harian/Mingguan: ${bestMonth} (${countByMonth[bestMonth] || 0} nota asli pada bulan ini)${monthOverride ? ' [override manual]' : ''}\n`);

  const datasets = [
    { key: 'produksi', label: 'Data Produksi (245 titik data)', receipts: allReceipts },
    { key: 'asli', label: 'Data Asli (42 nota)', receipts: originalReceipts },
  ];

  const outDir = path.join(__dirname, 'output');
  const imgDir = path.join(outDir, 'grafik-evaluasi-perbandingan');
  fs.mkdirSync(imgDir, { recursive: true });

  const allResults = {};
  for (const ds of datasets) {
    allResults[ds.key] = { label: ds.label, periods: {} };
    for (const periodType of ['daily', 'weekly', 'monthly']) {
      const result = evaluate(ds.receipts, periodType, bestMonth, expenseMap);
      allResults[ds.key].periods[periodType] = result;

      const label = PERIOD_LABELS[periodType];
      if (!result.ok) {
        console.log(`[${ds.key}] ${label}: data tidak cukup (${result.nData} titik)`);
        continue;
      }

      const { mae, mse, r2 } = result.modelMetrics;
      console.log(`[${ds.key}] ${label}: n=${result.nActual}  MAE=${formatRupiah(mae)}  MSE=${Math.round(mse).toLocaleString('id-ID')}  R²=${r2}`);

      const scopeLabel = periodType === 'monthly' ? 'Seluruh Periode' : bestMonth;
      const svg = buildEvaluationChartSVG({
        title: `${ds.label} — ${label}`,
        subtitle: `Cakupan: ${scopeLabel}   n=${result.nActual}   MAE=${formatRupiah(mae)}   MSE=${Math.round(mse).toLocaleString('id-ID')}   R²=${r2}`,
        labels: result.labels,
        actualY: result.actualY,
        predictedY: result.predictedY,
      });
      const png = await renderChartPNG(svg);
      const fileName = `${ds.key}-${periodType}.png`;
      fs.writeFileSync(path.join(imgDir, fileName), png);
      result.imagePath = path.join(imgDir, fileName);
    }
  }

  const jsonOut = {
    generatedAt: new Date().toISOString(),
    email,
    uid,
    totalReceipts: allReceipts.length,
    originalCount: originalReceipts.length,
    syntheticCount,
    bestMonth,
    bestMonthOriginalCount: countByMonth[bestMonth],
    results: allResults,
  };
  const jsonPath = path.join(outDir, `evaluasi-perbandingan-${Date.now()}.json`);
  fs.writeFileSync(jsonPath, JSON.stringify(jsonOut, null, 2));
  console.log(`\nJSON hasil disimpan ke: ${jsonPath}`);
  console.log(`Grafik disimpan ke: ${imgDir}`);
}

main().then(() => process.exit(0)).catch((e) => { console.error('Evaluasi gagal:', e); process.exit(1); });
