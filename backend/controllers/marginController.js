// Controller rekomendasi & retraining margin berbasis Random Forest.
// Menghitung fitur riwayat (marginTerakhir) secara kronologis agar bebas data leakage, lalu meneruskan ke ml-service.
// Terhubung ke: services/firestoreService.js, services/mlServiceClient.js, routes/marginRoutes.js
const firestoreService = require('../services/firestoreService');
const mlServiceClient = require('../services/mlServiceClient');

function normalizeProductName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function computeDiscountPercent(item) {
  if (item.persentaseDiskon !== undefined && item.persentaseDiskon !== null) {
    return Math.max(0, Math.min(100, Number(item.persentaseDiskon) || 0));
  }
  const hargaBeli = Number(item.hargaBeli ?? item.hargaBeliBersih ?? 0);
  const qty = Number(item.qty ?? 0);
  const diskon = Number(item.diskon ?? 0);
  const gross = hargaBeli * qty;
  if (gross <= 0 || diskon <= 0) return 0;
  return Math.max(0, Math.min(100, (diskon / gross) * 100));
}

function isValidatedMarginItem(item) {
  if (!item?.itemName?.trim?.() || !(Number(item.qty) > 0) || !(Number(item.hargaBeliBersih ?? item.hargaBeli) > 0)) return false;
  if (item?.markupPercent == null || item.markupPercent === "") return false;
  const markup = Number(item.markupPercent);
  if (Number.isNaN(markup) || markup < 0 || markup > 100) return false;
  return item?.marginDivalidasi === true || markup > 0;
}

function sortReceiptsChronologically(receipts) {
  return [...(receipts || [])].sort((a, b) => {
    const dA = String(a.date || '');
    const dB = String(b.date || '');
    if (dA !== dB) return dA.localeCompare(dB);
    const cA = String(a.createdAt || '');
    const cB = String(b.createdAt || '');
    return cA.localeCompare(cB);
  });
}

// POST /api/margin/recommend
// Body: { receiptId?, receiptDate?, items: [...] }
const recommendMargins = async (req, res) => {
  try {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : null;
    if (!rawItems || rawItems.some(it => !it || typeof it !== "object" || Array.isArray(it))) {
      return res.status(400).json({ success: false, message: 'Field items wajib berupa array.' });
    }
    if (rawItems.length === 0) {
      return res.status(200).json({
        success: true,
        data: { modelVersion: 'rf_margin_v1.0', validatedItemCount: 0, recommendations: [] },
      });
    }

    const receiptId = req.body?.receiptId ? String(req.body.receiptId) : null;
    const receiptDate = req.body?.receiptDate ? String(req.body.receiptDate).slice(0, 10) : null;

    const allVerified = await firestoreService.getAllVerifiedReceipts(req.user.uid);
    const sortedVerified = sortReceiptsChronologically(allVerified);

    let targetCreatedAt = null;
    if (receiptId) {
      const targetRec = sortedVerified.find((r) => r.id === receiptId);
      targetCreatedAt = targetRec?.createdAt || null;
    }

    // Ambil hanya nota historis sebelum nota yang sedang direkomendasikan (cegah kebocoran data)
    let validatedItemCount = 0;
    const lastMarginByName = new Map();

    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
    for (const rec of sortedVerified) {
      if (receiptId && rec.id === receiptId) continue;
      if (!rec.date || rec.date > today) continue;
      if (receiptDate && rec.date) {
        if (rec.date > receiptDate) continue;
        if (rec.date === receiptDate && targetCreatedAt && rec.createdAt >= targetCreatedAt) continue;
      }

      for (const it of rec.items || []) {
        if (!isValidatedMarginItem(it)) continue;
        validatedItemCount += 1;
        const normName = normalizeProductName(it.itemName);
        if (normName) {
          lastMarginByName.set(normName, Number(it.markupPercent));
        }
      }
    }

    const enrichedItems = rawItems.map((it) => {
      const normName = normalizeProductName(it.itemName);
      const marginTerakhir = normName && lastMarginByName.has(normName) ? lastMarginByName.get(normName) : null;
      return {
        itemName: it.itemName || '',
        kategori: it.kategori || '',
        satuanKemasan: it.satuanKemasan || '',
        isiPerSatuan: Number(it.isiPerSatuan) || 1,
        hargaBeliBersih: Number(it.hargaBeliBersih ?? it.hargaBeli ?? 0),
        qty: Number(it.qty) || 0,
        persentaseDiskon: computeDiscountPercent(it),
        marginTerakhir,
      };
    });

    const result = await mlServiceClient.recommendMargins({
      userId: req.user.uid,
      items: enrichedItems,
      validatedItemCount,
    });

    return res.status(200).json({
      success: true,
      data: {
        ...result,
        validatedItemCount,
      },
    });
  } catch (error) {
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
};

// Satu sumber fitur untuk penjadwal dan permintaan manual.
function buildTrainingItems(allVerified) {
  const sortedVerified = sortReceiptsChronologically(allVerified);

  const trainingItems = [];
  for (const rec of sortedVerified) {
    for (const it of rec.items || []) {
      if (!isValidatedMarginItem(it)) continue;
      trainingItems.push({
        receiptId: rec.id,
        receiptDate: rec.date,
        createdAt: rec.createdAt || rec.date,
        itemName: it.itemName || '',
        kategori: it.kategori || '',
        satuanKemasan: it.satuanKemasan || '',
        isiPerSatuan: Number(it.isiPerSatuan) || 1,
        hargaBeli: Number(it.hargaBeli ?? it.hargaBeliBersih ?? 0),
        hargaBeliBersih: Number(it.hargaBeliBersih ?? it.hargaBeli ?? 0),
        qty: Number(it.qty) || 0,
        diskon: it.diskon ?? null,
        markupPercent: Number(it.markupPercent),
        marginDivalidasi: it.marginDivalidasi === true || Number(it.markupPercent) > 0,
      });
    }
  }
  return trainingItems;
}

// POST /api/margin/retrain
// Latih ulang model Random Forest dari seluruh item nota Terverifikasi milik user.
const retrainMarginModel = async (req, res) => {
  try {
    const allVerified = await firestoreService.getAllVerifiedReceipts(req.user.uid);
    const trainingItems = buildTrainingItems(allVerified);
    const result = await mlServiceClient.retrainMarginModel({ userId: req.user.uid, items: trainingItems });
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
};

module.exports = {
  buildTrainingItems,
  recommendMargins,
  retrainMarginModel,
};
