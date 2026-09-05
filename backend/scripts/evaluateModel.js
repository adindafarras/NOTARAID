// Laporan evaluasi model regresi (MAE/MSE/R²) untuk daily/weekly/monthly, pakai data Firestore asli.
// Harian & Mingguan dievaluasi dalam 1 bulan spesifik; Tahunan dievaluasi lintas SELURUH histori —
// persis mengikuti scoping GET /api/predict/laba di predictController.js.
//
// Mode cepat (default): 1 bulan saja (otomatis bulan terbaru, atau isi manual).
//   Pakai: node scripts/evaluateModel.js <email> [YYYY-MM]
//
// Mode lengkap (--full): Tahunan (seluruh periode) + Harian & Mingguan untuk SETIAP bulan yang punya nota
// terverifikasi, plus grafik evaluasi (Data Aktual vs Prediksi Tren) per granularitas/bulan, disimpan sebagai
// PNG ke scripts/output/grafik-evaluasi/.
//   Pakai: node scripts/evaluateModel.js <email> --full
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
const IMG_DIR_NAME = 'grafik-evaluasi';

function formatRupiah(value) {
  return `Rp${Math.round(Number(value) || 0).toLocaleString('id-ID')}`;
}

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

// Interpretasi kekuatan R² pakai ambang umum metodologi skripsi.
function interpretR2(r2) {
  if (r2 >= 0.7) return 'KUAT (model menjelaskan variasi data dengan baik)';
  if (r2 >= 0.4) return 'SEDANG (model cukup menjelaskan pola, tapi masih ada variasi yang tidak tertangkap)';
  return 'LEMAH (model belum banyak menjelaskan pola data — wajar kalau titik data masih sedikit/fluktuatif)';
}

// Cari bulan dari nota terverifikasi TERBARU milik akun (basis default kalau tidak diisi manual).
async function pickLatestMonth(uid) {
  const all = await firestoreService.getAllVerifiedReceipts(uid);
  if (all.length === 0) return null;
  return all.map((r) => r.date).sort().at(-1).slice(0, 7);
}

// Semua bulan (YYYY-MM) unik yang punya minimal 1 nota terverifikasi, urut kronologis.
async function getAllMonthsWithData(uid) {
  const all = await firestoreService.getAllVerifiedReceipts(uid);
  const months = new Set(all.map((r) => r.date.slice(0, 7)));
  return [...months].sort();
}

// Bangun dailyData persis mengikuti alur getPredictionLaba() di predictController.js.
async function buildDailyData(uid, periodType, month) {
  if (periodType === 'monthly') {
    // Tahunan: SELURUH histori, tidak dibatasi bulan/tahun tertentu.
    const [allReceipts, allExpenses] = await Promise.all([
      firestoreService.getAllVerifiedReceipts(uid),
      firestoreService.getAllOperationalExpenses(uid),
    ]);
    const expenseMap = new Map(allExpenses.map((e) => [e.monthYear, e]));
    const dailyDataLabaKotor = aggregateLabaKotorByDate(allReceipts);
    return applyMonthlyOperationalAdjustment(dailyDataLabaKotor, expenseMap);
  }

  const receipts = (await firestoreService.getVerifiedReceiptsByMonth(uid, month)) || [];
  const dailyDataLabaKotor = aggregateLabaKotorByDate(receipts);
  return dailyDataLabaKotor.map((d) => ({ date: d.date, labaBersih: d.labaKotor }));
}

// Jalankan model utk satu periodType, kembalikan metrik evaluasi (in-sample fit, nPeriodsAhead=0).
async function evaluateOnePeriod(uid, periodType, month) {
  const dailyData = await buildDailyData(uid, periodType, month);

  if (dailyData.length < 2) {
    return {
      periodType,
      ok: false,
      message: `Data tidak cukup (baru ${dailyData.length} titik data) — minimal 2 periode berbeda dibutuhkan untuk membentuk model regresi.`,
    };
  }

  const report = predictionService.generatePredictionReport(dailyData, periodType, 0);

  return {
    periodType,
    ok: true,
    nActual: report.nActual,
    modelParams: report.modelParams,
    modelMetrics: report.modelMetrics,
    actualY: report.aktualData,
  };
}

// ============================================================
// GRAFIK EVALUASI (SVG -> PNG via sharp): Data Aktual vs Prediksi Tren per granularitas/bulan.
// ============================================================
function buildEvaluationChartSVG({ title, subtitle, labels, actualY, predictedY }) {
  const width = 760;
  const height = 440;
  const marginLeft = 80;
  const marginRight = 30;
  const marginTop = 86;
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
      `<line x1="${marginLeft}" y1="${y.toFixed(1)}" x2="${width - marginRight}" y2="${y.toFixed(1)}" stroke="#eef1f5" stroke-width="1"/>` +
      `<text x="${marginLeft - 10}" y="${(y + 3).toFixed(1)}" font-size="10" text-anchor="end" font-family="Arial" fill="#666">${Math.round(v).toLocaleString('id-ID')}</text>`;
  }

  const maxXLabels = 10;
  const labelStep = Math.max(1, Math.ceil(n / maxXLabels));
  let xLabelsSvg = '';
  let pointsSvg = '';
  labels.forEach((lab, i) => {
    if (actualY[i] !== null && actualY[i] !== undefined) {
      pointsSvg += `<circle cx="${xPos(i).toFixed(1)}" cy="${yPos(actualY[i]).toFixed(1)}" r="2.6" fill="#E4536B"/>`;
    }
    if (i % labelStep !== 0 && i !== n - 1) return;
    const lx = xPos(i);
    const ly = height - marginBottom + 14;
    xLabelsSvg += `<text x="${lx.toFixed(1)}" y="${ly}" font-size="9" text-anchor="end" font-family="Arial" fill="#666" transform="rotate(-40 ${lx.toFixed(1)} ${ly})">${escapeXml(lab)}</text>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <rect width="100%" height="100%" fill="#ffffff"/>
  <text x="${width / 2}" y="26" text-anchor="middle" font-size="16" font-weight="bold" font-family="Arial" fill="#14213d">${escapeXml(title)}</text>
  <text x="${width / 2}" y="46" text-anchor="middle" font-size="11" font-family="Arial" fill="#5a6472">${escapeXml(subtitle)}</text>
  ${yTicksSvg}
  <line x1="${marginLeft}" y1="${marginTop}" x2="${marginLeft}" y2="${height - marginBottom}" stroke="#333" stroke-width="1"/>
  <line x1="${marginLeft}" y1="${height - marginBottom}" x2="${width - marginRight}" y2="${height - marginBottom}" stroke="#333" stroke-width="1"/>
  <path d="${actualPath}" fill="none" stroke="#E4536B" stroke-width="2"/>
  ${pointsSvg}
  <path d="${predPath}" fill="none" stroke="#14213d" stroke-width="2" stroke-dasharray="6,4"/>
  ${xLabelsSvg}
  <g transform="translate(${width - 260}, ${marginTop - 24})">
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

// ============================================================
// MODE LENGKAP (--full): Tahunan + Harian/Mingguan tiap bulan, plus grafik.
// ============================================================
async function runFullEvaluation(email, uid) {
  const months = await getAllMonthsWithData(uid);
  if (months.length === 0) {
    console.log('Tidak ada nota terverifikasi di akun ini — evaluasi dibatalkan.');
    return;
  }

  console.log(`Bulan dengan data: ${months.length} bulan (${months[0]} s/d ${months.at(-1)})`);
  console.log('Menjalankan evaluasi Tahunan + Harian/Mingguan per bulan, plus grafik...\n');

  const outDir = path.join(__dirname, 'output');
  const imgDir = path.join(outDir, IMG_DIR_NAME);
  fs.mkdirSync(imgDir, { recursive: true });

  const runs = [
    { periodType: 'monthly', month: null, scopeLabel: 'Seluruh Periode' },
    ...months.map((m) => ({ periodType: 'daily', month: m, scopeLabel: m })),
    ...months.map((m) => ({ periodType: 'weekly', month: m, scopeLabel: m })),
  ];

  const results = [];
  for (const run of runs) {
    const dailyData = await buildDailyData(uid, run.periodType, run.month);

    if (dailyData.length < 2) {
      results.push({ ...run, ok: false, nData: dailyData.length });
      console.log(`  [lewati] ${PERIOD_LABELS[run.periodType]} ${run.scopeLabel}: cuma ${dailyData.length} titik data.`);
      continue;
    }

    const report = predictionService.generatePredictionReport(dailyData, run.periodType, 0);
    const { mae, mse, r2 } = report.modelMetrics;

    const svg = buildEvaluationChartSVG({
      title: `${PERIOD_LABELS[run.periodType]} — ${run.scopeLabel}`,
      subtitle: `n=${report.nActual}   MAE=${formatRupiah(mae)}   MSE=${Math.round(mse).toLocaleString('id-ID')}   R²=${r2}`,
      labels: report.labels,
      actualY: report.aktualData,
      predictedY: report.prediksiData,
    });
    const png = await renderChartPNG(svg);
    const fileName = `${run.periodType}-${slugify(run.scopeLabel)}.png`;
    fs.writeFileSync(path.join(imgDir, fileName), png);

    results.push({
      ...run,
      ok: true,
      nActual: report.nActual,
      modelParams: report.modelParams,
      modelMetrics: report.modelMetrics,
      imagePath: `${IMG_DIR_NAME}/${fileName}`,
    });
    console.log(`  [ok] ${PERIOD_LABELS[run.periodType]} ${run.scopeLabel}: n=${report.nActual}, R²=${r2}`);
  }

  const reportMd = renderFullReport(email, uid, results);
  const timestamp = Date.now();
  const outPath = path.join(outDir, `evaluasi-lengkap-${timestamp}.md`);
  fs.writeFileSync(outPath, reportMd, 'utf-8');

  const reportHtml = renderFullReportHTML(email, uid, results, imgDir);
  const htmlPath = path.join(outDir, `evaluasi-lengkap-${timestamp}.html`);
  fs.writeFileSync(htmlPath, reportHtml, 'utf-8');

  console.log(`\nLaporan lengkap (.md) disimpan ke: ${outPath}`);
  console.log(`Laporan lengkap (.html, siap dijadikan PDF) disimpan ke: ${htmlPath}`);
  console.log(`Grafik (${results.filter((r) => r.ok).length} gambar) disimpan ke: ${imgDir}`);
}

// Susun laporan HTML lengkap (gambar di-embed base64) — siap dirender jadi PDF via browser headless.
function renderFullReportHTML(email, uid, results, imgDir) {
  const embedImage = (imagePath) => {
    const absPath = path.join(path.dirname(imgDir), imagePath);
    const buffer = fs.readFileSync(absPath);
    return `data:image/png;base64,${buffer.toString('base64')}`;
  };

  const summaryRows = results
    .map((r) => {
      const label = PERIOD_LABELS[r.periodType];
      if (!r.ok) {
        return `<tr><td>${label}</td><td>${escapeXml(r.scopeLabel)}</td><td>${r.nData}</td><td>-</td><td>Data tidak cukup</td></tr>`;
      }
      const strength = interpretR2(r.modelMetrics.r2).split(' ')[0];
      return `<tr><td>${label}</td><td>${escapeXml(r.scopeLabel)}</td><td>${r.nActual}</td><td>${r.modelMetrics.r2}</td><td>${strength}</td></tr>`;
    })
    .join('\n');

  const sectionsHtml = ['monthly', 'daily', 'weekly']
    .map((periodType) => {
      const group = results.filter((r) => r.periodType === periodType);
      if (group.length === 0) return '';

      const cards = group
        .map((r) => {
          if (!r.ok) {
            return `<div class="card no-break">
              <h3>${escapeXml(r.scopeLabel)}</h3>
              <p class="muted">Data tidak cukup untuk regresi (baru ${r.nData} titik data, minimal 2 dibutuhkan).</p>
            </div>`;
          }
          const { a, b } = r.modelParams;
          const { mae, mse, r2 } = r.modelMetrics;
          return `<div class="card no-break">
            <h3>${escapeXml(r.scopeLabel)}</h3>
            <ul>
              <li>Jumlah titik data (n): <strong>${r.nActual}</strong></li>
              <li>Persamaan model: <strong>Ŷ = ${a} + ${b}X</strong></li>
              <li>MAE: <strong>${formatRupiah(mae)}</strong></li>
              <li>MSE: <strong>${mse.toLocaleString('id-ID')}</strong></li>
              <li>R²: <strong>${r2}</strong> &rarr; ${interpretR2(r2)}</li>
            </ul>
            ${r.imagePath ? `<img src="${embedImage(r.imagePath)}" alt="Grafik ${escapeXml(r.scopeLabel)}"/>` : ''}
          </div>`;
        })
        .join('\n');

      return `<h2>${PERIOD_LABELS[periodType]}</h2>\n${cards}`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<title>Evaluasi Lengkap Model Regresi Linear — Kios Nadya</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #1f2430; font-size: 13px; line-height: 1.5; margin: 0; }
  h1 { font-size: 22px; color: #14213d; margin: 0 0 4px 0; }
  h2 { font-size: 16px; color: #14213d; border-bottom: 2px solid #14213d; padding-bottom: 4px; margin-top: 28px; page-break-after: avoid; }
  h3 { font-size: 13px; color: #14213d; margin: 0 0 6px 0; }
  .meta-box { background: #f5f7fa; border: 1px solid #d7dbe0; border-radius: 6px; padding: 10px 14px; margin-bottom: 12px; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; margin: 10px 0; font-size: 11.5px; }
  th, td { border: 1px solid #d7dbe0; padding: 5px 7px; text-align: left; }
  th { background: #14213d; color: #fff; }
  tr:nth-child(even) td { background: #f5f7fa; }
  .card { border: 1px solid #d7dbe0; border-radius: 8px; padding: 12px 16px; margin: 10px 0; }
  .card img { width: 100%; max-width: 680px; display: block; margin-top: 8px; }
  .card ul { margin: 4px 0; padding-left: 18px; }
  .card li { margin-bottom: 2px; }
  .muted { color: #8a94a3; font-style: italic; }
  .no-break { page-break-inside: avoid; }
  code { font-family: Consolas, monospace; background: #eef1f5; padding: 1px 5px; border-radius: 3px; }
</style>
</head>
<body>
  <h1>Evaluasi Lengkap Model Regresi Linear (OLS) — Kios Nadya</h1>
  <div class="meta-box">
    <div>Akun: ${escapeXml(email)} (uid: ${escapeXml(uid)})</div>
    <div>Cakupan: Tahunan (seluruh periode), serta Harian dan Mingguan untuk setiap bulan yang memiliki nota terverifikasi.</div>
    <div>Dibuat: ${new Date().toISOString()}</div>
  </div>
  <p>Rumus evaluasi (MAE, MSE, R&sup2;) sudah diimplementasikan di <code>services/predictionService.js</code>
  (<code>calculateMAE</code>, <code>calculateMSE</code>, <code>calculateR2</code>) dan otomatis dihitung tiap kali
  model regresi dijalankan. Laporan ini menjalankan pipeline yang sama persis dengan endpoint
  <code>GET /api/predict/laba</code> menggunakan data nota terverifikasi ASLI milik akun di atas.</p>

  <h2>Ringkasan Seluruh Evaluasi</h2>
  <table>
    <tr><th>Granularitas</th><th>Periode</th><th>n</th><th>R&sup2;</th><th>Interpretasi</th></tr>
    ${summaryRows}
  </table>

  ${sectionsHtml}
</body>
</html>`;
}

// Susun laporan markdown lengkap: ringkasan semua scope + detail & grafik per granularitas.
function renderFullReport(email, uid, results) {
  const lines = [];
  lines.push('# Evaluasi Lengkap Model Regresi Linear (OLS) — Kios Nadya');
  lines.push('');
  lines.push(`- Akun: ${email} (uid: ${uid})`);
  lines.push('- Cakupan: Tahunan (seluruh periode), serta Harian dan Mingguan untuk setiap bulan yang memiliki nota terverifikasi.');
  lines.push(`- Dibuat: ${new Date().toISOString()}`);
  lines.push('');
  lines.push(
    'Rumus evaluasi (MAE, MSE, R²) sudah diimplementasikan di `services/predictionService.js` ' +
    '(`calculateMAE`, `calculateMSE`, `calculateR2`) dan otomatis dihitung tiap kali model regresi ' +
    'dijalankan. Laporan ini menjalankan pipeline yang sama persis dengan endpoint ' +
    '`GET /api/predict/laba` menggunakan data nota terverifikasi ASLI milik akun di atas.'
  );
  lines.push('');

  lines.push('## Ringkasan Seluruh Evaluasi');
  lines.push('');
  lines.push('| Granularitas | Periode | n | R² | Interpretasi |');
  lines.push('|---|---|---|---|---|');
  for (const r of results) {
    const label = PERIOD_LABELS[r.periodType];
    if (!r.ok) {
      lines.push(`| ${label} | ${r.scopeLabel} | ${r.nData} | - | Data tidak cukup |`);
      continue;
    }
    const strength = interpretR2(r.modelMetrics.r2).split(' ')[0];
    lines.push(`| ${label} | ${r.scopeLabel} | ${r.nActual} | ${r.modelMetrics.r2} | ${strength} |`);
  }
  lines.push('');

  for (const periodType of ['monthly', 'daily', 'weekly']) {
    const group = results.filter((r) => r.periodType === periodType);
    if (group.length === 0) continue;

    lines.push(`## ${PERIOD_LABELS[periodType]}`);
    lines.push('');

    for (const r of group) {
      lines.push(`### ${r.scopeLabel}`);
      lines.push('');

      if (!r.ok) {
        lines.push(`> Data tidak cukup untuk regresi (baru ${r.nData} titik data, minimal 2 dibutuhkan).`);
        lines.push('');
        continue;
      }

      const { a, b } = r.modelParams;
      const { mae, mse, r2 } = r.modelMetrics;

      lines.push(`- Jumlah titik data (n): **${r.nActual}**`);
      lines.push(`- Persamaan model: **Ŷ = ${a} + ${b}X**`);
      lines.push(`- MAE (Mean Absolute Error): **${formatRupiah(mae)}**`);
      lines.push(`- MSE (Mean Squared Error): **${mse.toLocaleString('id-ID')}**`);
      lines.push(`- R² (koefisien determinasi): **${r2}** → ${interpretR2(r2)}`);
      lines.push('');
      if (r.imagePath) {
        lines.push(`![Grafik ${PERIOD_LABELS[periodType]} ${r.scopeLabel}](${r.imagePath})`);
        lines.push('');
      }
    }
  }

  return lines.join('\n');
}

// ============================================================
// MODE CEPAT (default): 1 bulan saja, tanpa grafik.
// ============================================================
function renderReport(email, uid, month, results) {
  const lines = [];
  lines.push(`# Evaluasi Model Regresi Linear (OLS) — Kios Nadya`);
  lines.push('');
  lines.push(`- Akun: ${email} (uid: ${uid})`);
  lines.push(`- Bulan yang dievaluasi (Harian/Mingguan): **${month}**`);
  lines.push(`- Tahunan dievaluasi lintas: **seluruh histori nota terverifikasi**`);
  lines.push(`- Dibuat: ${new Date().toISOString()}`);
  lines.push('');
  lines.push(
    'Rumus evaluasi (MAE, MSE, R²) sudah diimplementasikan di `services/predictionService.js` ' +
    '(`calculateMAE`, `calculateMSE`, `calculateR2`) dan otomatis dihitung tiap kali model regresi ' +
    'dijalankan. Laporan ini menjalankan pipeline yang sama persis dengan endpoint ' +
    '`GET /api/predict/laba` menggunakan data nota terverifikasi ASLI milik akun di atas.'
  );
  lines.push('');

  for (const r of results) {
    lines.push(`## ${PERIOD_LABELS[r.periodType]}`);
    lines.push('');

    if (!r.ok) {
      lines.push(`> ${r.message}`);
      lines.push('');
      continue;
    }

    const { a, b } = r.modelParams;
    const { mae, mse, r2 } = r.modelMetrics;
    const noun = r.periodType === 'daily' ? 'hari' : r.periodType === 'weekly' ? 'minggu' : 'bulan';

    lines.push(`- Jumlah titik data (n): **${r.nActual}**`);
    lines.push(`- Persamaan model: **Ŷ = ${a} + ${b}X**`);
    lines.push(`- MAE (Mean Absolute Error): **${formatRupiah(mae)}**`);
    lines.push(`- MSE (Mean Squared Error): **${mse.toLocaleString('id-ID')}**`);
    lines.push(`- R² (koefisien determinasi): **${r2}** → ${interpretR2(r2)}`);
    lines.push('');
    lines.push(
      `  Interpretasi MAE: rata-rata prediksi model meleset sekitar ${formatRupiah(mae)} dari nilai aktual per ${noun}.`
    );
    lines.push('');
  }

  return lines.join('\n');
}

async function main() {
  const email = process.argv[2];
  const isFull = process.argv.includes('--full');
  const monthArg = process.argv.slice(3).find((a) => !a.startsWith('--'));

  if (!email) {
    console.error('Pemakaian: node scripts/evaluateModel.js <email> [YYYY-MM] [--full]');
    process.exit(1);
  }

  const userRecord = await admin.auth().getUserByEmail(email);
  const uid = userRecord.uid;
  console.log(`Menjalankan evaluasi model untuk akun: ${email} (uid: ${uid})\n`);

  if (isFull) {
    await runFullEvaluation(email, uid);
    process.exit(0);
  }

  const month = monthArg || (await pickLatestMonth(uid));

  if (!month) {
    console.log('Tidak ada nota terverifikasi di akun ini — evaluasi dibatalkan.');
    process.exit(0);
  }

  console.log(`Scope evaluasi Harian/Mingguan -> bulan: ${month} (Tahunan selalu seluruh histori)\n`);

  const results = [];
  for (const periodType of ['daily', 'weekly', 'monthly']) {
    const result = await evaluateOnePeriod(uid, periodType, month);
    results.push(result);
  }

  const report = renderReport(email, uid, month, results);
  console.log(report);

  const outDir = path.join(__dirname, 'output');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `evaluasi-model-${Date.now()}.md`);
  fs.writeFileSync(outPath, report, 'utf-8');
  console.log(`\nLaporan disimpan ke: ${outPath}`);

  process.exit(0);
}

main().catch((err) => {
  console.error('Evaluasi gagal:', err);
  process.exit(1);
});
