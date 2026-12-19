// Klien HTTP ke layanan ML Python (ml-service FastAPI) untuk prediksi Ridge & rekomendasi margin RF,
// dilengkapi fallback deterministik lokal menggunakan metadata JSON jika ml-service sedang tidak aktif.
// Terhubung ke: controllers/predictController.js, controllers/marginController.js, ml-service/app.py
const fs = require('fs');
const path = require('path');
const { createHash } = require('node:crypto');

const ML_SERVICE_URL = (process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
const ML_INFER_TIMEOUT_MS = Number(process.env.ML_INFER_TIMEOUT_MS || 15000);
const ML_RETRAIN_TIMEOUT_MS = Number(process.env.ML_RETRAIN_TIMEOUT_MS || 600000);
const ML_SERVICE_TOKEN = process.env.ML_SERVICE_TOKEN;

const baselineModelsDir = process.env.ML_BASELINE_MODELS_DIR || path.resolve(__dirname, '../..');
const RIDGE_META_PATH = path.join(baselineModelsDir, 'model_ridge_notaraid/metadata_ridge_notaraid.json');
const MARGIN_META_PATH = path.join(baselineModelsDir, 'model_rf_margin_notaraid/metadata_rf_margin_notaraid.json');

const BULAN_ID = [
  '',
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return null;
  }
}

async function postMlService(endpoint, body, timeoutMs = ML_INFER_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${ML_SERVICE_URL}${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(ML_SERVICE_TOKEN ? { Authorization: `Bearer ${ML_SERVICE_TOKEN}` } : {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const rawText = await response.text().catch(() => '');
    let parsed = null;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      const err = new Error(parsed?.detail || `ML service error (HTTP ${response.status})`);
      err.status = response.status;
      throw err;
    }

    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================
// Helper Fallback Lokal (aktif bila ml-service belum berjalan)
// ============================================================

function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const total = y * 12 + (m - 1) + delta;
  const ny = Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  return `${String(ny).padStart(4, '0')}-${String(nm + 1).padStart(2, '0')}`;
}

function monthsDiff(startYm, endYm) {
  const [y1, m1] = startYm.split('-').map(Number);
  const [y2, m2] = endYm.split('-').map(Number);
  return (y2 * 12 + (m2 - 1)) - (y1 * 12 + (m1 - 1));
}

function formatMonthLabelId(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${BULAN_ID[m] || m} ${y}`;
}

function getCurrentYearMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function aggregateMonthlySeriesLocal(receipts, asOfMonth = null) {
  const currentYm = asOfMonth || getCurrentYearMonth();
  const completed = new Map();
  const partial = new Map();

  for (const r of receipts || []) {
    const rawDate = String(r.date || '').trim();
    if (!/^\d{4}-\d{2}/.test(rawDate)) continue;
    const ym = rawDate.slice(0, 7);
    if (ym > currentYm || !/^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/.test(ym)) continue;
    const laba = Number(r.totalPotensiLaba);
    const qty = Number(r.totalKuantitas);
    if (!Number.isFinite(laba) || !Number.isFinite(qty) || qty <= 0) continue;

    const bucketMap = ym >= currentYm ? partial : completed;
    const prev = bucketMap.get(ym) || { laba: 0, qty: 0, nota: 0 };
    prev.laba += laba;
    prev.qty += qty;
    prev.nota += 1;
    bucketMap.set(ym, prev);
  }

  if (completed.size === 0) {
    const rows = Array.from(partial.keys())
      .sort()
      .map((ym) => {
        const b = partial.get(ym);
        return {
          periodKey: ym,
          periodLabel: formatMonthLabelId(ym),
          total_potensi_laba: Math.round(b.laba * 100) / 100,
          total_kuantitas: Math.round(b.qty * 100) / 100,
          jumlah_nota: b.nota,
        };
      });
    return { rows, hasCompleted: false };
  }

  const keys = Array.from(completed.keys()).sort();
  const minYm = keys[0];
  const maxReceiptYm = keys[keys.length - 1];
  const lastCompletedYm = shiftMonth(currentYm, -1);
  const diff = monthsDiff(maxReceiptYm, lastCompletedYm);
  const endYm = diff >= 0 && diff <= 2 ? lastCompletedYm : maxReceiptYm;

  const rows = [];
  let cursor = minYm;
  while (cursor <= endYm) {
    const b = completed.get(cursor) || { laba: 0, qty: 0, nota: 0 };
    rows.push({
      periodKey: cursor,
      periodLabel: formatMonthLabelId(cursor),
      total_potensi_laba: Math.round(b.laba * 100) / 100,
      total_kuantitas: Math.round(b.qty * 100) / 100,
      jumlah_nota: b.nota,
    });
    cursor = shiftMonth(cursor, 1);
  }

  return { rows, hasCompleted: true };
}

function predictRidgeLocalFallback({ receipts, asOfMonth = null }) {
  const meta = readJsonSafe(RIDGE_META_PATH);
  if (!meta) {
    throw new Error('Layanan ML Ridge dan metadata fallback belum tersedia.');
  }

  const { rows, hasCompleted } = aggregateMonthlySeriesLocal(receipts, asOfMonth);
  const evalInfo = meta.evaluasi_rolling_8_bulan || {};
  const params = meta.parameter_ridge || {};
  const prep = meta.preprocessing || {};

  const means = prep.scaler_mean || [0, 0];
  const scales = prep.scaler_scale || [1, 1];
  const intercept = Number(params.intercept) || 0;
  const coefs = params.coef_terstandar || [0, 0];
  const mae = Number(evalInfo.MAE) || 0;

  const metaBase = {
    method: meta.metode || 'Ridge Regression',
    engine: 'Ridge Regression (Fallback Lokal)',
    features: meta.urutan_fitur || ['rolling_3', 'lag_1_total_kuantitas'],
    alpha: Number(meta.alpha) || 100,
    periodePelatihan: meta.periode_pelatihan || null,
    jumlahObservasiLatih: meta.jumlah_observasi_latih || null,
    tanggalSimpan: meta.tanggal_simpan || null,
    catatanPenting: meta.catatan_penting || '',
    evalMae: mae,
    evalRmse: Number(evalInfo.RMSE) || 0,
    evalR2: Number(evalInfo.R2) || 0,
    intercept,
    coef: coefs,
    scalerMean: means,
    scalerScale: scales,
  };

  if (rows.length === 0) {
    return {
      labels: [],
      periodKeys: [],
      aktualData: [],
      prediksiData: [],
      nActual: 0,
      forecastCount: 0,
      predictionAvailable: false,
      modelMetrics: null,
      modelParams: null,
      modelMeta: metaBase,
    };
  }

  const labels = rows.map((r) => r.periodLabel);
  const periodKeys = rows.map((r) => r.periodKey);
  const actualVals = rows.map((r) => Math.round(r.total_potensi_laba * 100) / 100);

  if (!hasCompleted || rows.filter(row => row.jumlah_nota > 0).length < 4) {
    return {
      labels,
      periodKeys,
      aktualData: actualVals,
      prediksiData: rows.map(() => null),
      nActual: rows.length,
      forecastCount: 0,
      predictionAvailable: false,
      modelMetrics: null,
      modelParams: null,
      modelMeta: metaBase,
    };
  }

  const scorePoint = (rolling3, lagQty) => {
    const s0 = scales[0] ? (rolling3 - means[0]) / scales[0] : 0;
    const s1 = scales[1] ? (lagQty - means[1]) / scales[1] : 0;
    const raw = intercept + coefs[0] * s0 + coefs[1] * s1;
    return Math.round(Math.max(0, raw) * 100) / 100;
  };

  const predHist = [null, null, null];
  for (let i = 3; i < rows.length; i += 1) {
    const rolling3 = (rows[i - 3].total_potensi_laba + rows[i - 2].total_potensi_laba + rows[i - 1].total_potensi_laba) / 3;
    const lagQty = rows[i - 1].total_kuantitas;
    predHist.push(scorePoint(rolling3, lagQty));
  }

  const n = rows.length;
  const nextRolling3 = (rows[n - 3].total_potensi_laba + rows[n - 2].total_potensi_laba + rows[n - 1].total_potensi_laba) / 3;
  const nextLagQty = rows[n - 1].total_kuantitas;
  const nextPred = scorePoint(nextRolling3, nextLagQty);
  const nextYm = shiftMonth(periodKeys[n - 1], 1);
  const nextLabel = formatMonthLabelId(nextYm);

  return {
    labels: [...labels, nextLabel],
    periodKeys: [...periodKeys, nextYm],
    aktualData: [...actualVals, null],
    prediksiData: [...predHist, nextPred],
    nActual: n,
    forecastCount: 1,
    predictionAvailable: true,
    modelMetrics: {
      mae: Math.round(metaBase.evalMae * 100) / 100,
      rmse: Math.round(metaBase.evalRmse * 100) / 100,
      r2: Math.round(metaBase.evalR2 * 10000) / 10000,
    },
    modelParams: {
      alpha: metaBase.alpha,
      intercept: metaBase.intercept,
      coef: metaBase.coef,
      scalerMean: metaBase.scalerMean,
      scalerScale: metaBase.scalerScale,
    },
    modelMeta: {
      ...metaBase,
      forecastMonthKey: nextYm,
      forecastMonthLabel: nextLabel,
      forecastValue: nextPred,
      forecastFeatures: {
        rolling_3: Math.round(nextRolling3 * 100) / 100,
        lag_1_total_kuantitas: Math.round(nextLagQty * 100) / 100,
      },
      forecastRange: {
        low: Math.round(Math.max(0, nextPred - mae) * 100) / 100,
        high: Math.round((nextPred + mae) * 100) / 100,
        mae: Math.round(mae * 100) / 100,
      },
    },
  };
}

function recommendMarginsLocalFallback({ items = [], validatedItemCount = null }) {
  const meta = readJsonSafe(MARGIN_META_PATH) || {};
  const policy = meta.cold_start_policy || {};
  const categoryMeans = policy.rata_margin_per_kategori || {};
  const defaultMargin = Number(policy.default_margin_persen) || 15;
  const version = meta.model_versi || 'rf_margin_v1.0';
  const note = meta.catatan_penting || 'Rekomendasi hanya alat bantu; keputusan margin akhir tetap ditentukan pemilik.';

  const recommendations = (items || []).map((it) => {
    const kat = String(it.kategori || '').trim() || 'Lainnya';
    if (it.marginTerakhir !== null && it.marginTerakhir !== undefined && !Number.isNaN(Number(it.marginTerakhir))) {
      return {
        itemName: it.itemName || '',
        kategori: kat,
        recommendedMargin: Math.round(Number(it.marginTerakhir)),
        confidence: null,
        hasHistory: true,
        source: 'fallback_history',
        sourceLabel: 'Riwayat margin terakhir produk (Fallback)',
      };
    }
    if (Object.prototype.hasOwnProperty.call(categoryMeans, kat)) {
      return {
        itemName: it.itemName || '',
        kategori: kat,
        recommendedMargin: Math.round(Number(categoryMeans[kat])),
        confidence: null,
        hasHistory: false,
        source: 'fallback_kategori',
        sourceLabel: 'Rata-rata margin kategori (Fallback)',
      };
    }
    return {
      itemName: it.itemName || '',
      kategori: kat,
      recommendedMargin: Math.round(defaultMargin),
      confidence: null,
      hasHistory: false,
      source: 'fallback_default',
      sourceLabel: `Margin default ${Math.round(defaultMargin)}% (Fallback)`,
    };
  });

  return {
    modelVersion: version,
    note,
    validatedItemCount,
    fallback: true,
    recommendations,
  };
}

// ============================================================
// Public API Client Functions
// ============================================================

function accountKeyFor(userId) {
  if (typeof userId !== 'string' || !userId) {
    const error = new Error('Identitas akun diperlukan untuk mengakses layanan ML.');
    error.status = 401;
    throw error;
  }
  return createHash('sha256').update(userId).digest('hex');
}

async function predictRidgeMonthly({ userId, receipts, asOfMonth = null }) {
  const accountKey = accountKeyFor(userId);
  try {
    return await postMlService('/accounts/predict/ridge', { accountKey, receipts, asOfMonth });
  } catch (err) {
    console.warn(`[mlServiceClient] /predict/ridge fallback lokal (${err.message})`);
    return predictRidgeLocalFallback({ receipts, asOfMonth });
  }
}

async function retrainRidgeMonthly({ userId, receipts, asOfMonth = null }) {
  const accountKey = accountKeyFor(userId);
  try {
    return await postMlService('/accounts/predict/ridge/retrain', { accountKey, receipts, asOfMonth }, ML_RETRAIN_TIMEOUT_MS);
  } catch (err) {
    if (err.status === 400) throw err;
    const unavailable = new Error('Layanan ML Python belum dapat melatih ulang model Ridge akun ini.');
    unavailable.status = 503;
    throw unavailable;
  }
}

async function recommendMargins({ userId, items, validatedItemCount = null }) {
  const accountKey = accountKeyFor(userId);
  try {
    return await postMlService('/accounts/margin/recommend', { accountKey, items, validatedItemCount });
  } catch (err) {
    console.warn(`[mlServiceClient] /margin/recommend fallback lokal (${err.message})`);
    return recommendMarginsLocalFallback({ items, validatedItemCount });
  }
}

async function retrainMarginModel({ userId, items }) {
  const accountKey = accountKeyFor(userId);
  try {
    return await postMlService('/accounts/margin/retrain', { accountKey, items }, ML_RETRAIN_TIMEOUT_MS);
  } catch (err) {
    if (err.status === 400) throw err;
    const unavailable = new Error('Layanan ML Python belum dapat melatih ulang model Random Forest akun ini.');
    unavailable.status = 503;
    throw unavailable;
  }
}

// Hanya backend yang menentukan identitas model dari UID Firebase.
async function modelOperation(userId, data, kind) {
  const accountKey = accountKeyFor(userId);
  if (!kind) return postMlService('/accounts/status', { ...data, accountKey });
  const ridge = kind === 'ridge';
  const payload = ridge ? { receipts: data.receipts } : { items: data.items };
  return postMlService(ridge ? '/accounts/predict/ridge/retrain' : '/accounts/margin/retrain',
    { ...payload, accountKey, automatic: true }, ML_RETRAIN_TIMEOUT_MS);
}

module.exports = {
  modelOperation,
  predictRidgeMonthly,
  retrainRidgeMonthly,
  recommendMargins,
  retrainMarginModel,
  predictRidgeLocalFallback,
  recommendMarginsLocalFallback,
};
