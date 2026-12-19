// Factory functions untuk struktur dokumen Firestore (receipts/items/products/operational_expenses/expired_logs).
// Terhubung ke: services/firestoreService.js, services/receiptValidation.js, tests/parser.test.js

const PRODUCT_CATEGORIES = [
  'Beras & Tepung',
  'Minyak',
  'Gula',
  'Mi Instan',
  'Minuman',
  'Rokok',
  'Sabun & Deterjen',
  'Bumbu',
  'Snack',
  'Susu',
  'Perlengkapan Rumah',
  'Lainnya',
];

// Buat objek dokumen nota baru. userId wajib (diisi controller dari req.user.uid), default "" cuma fallback teknis.
function createReceiptSchema({
  userId = "",
  date = new Date().toISOString().split("T")[0],
  supplierName = "",
  totalBelanja = 0,
  totalPotensiLaba = 0,
  status = "Draft", // "Draft" | "Terverifikasi" — nilai string dipertahankan, sudah dipakai data lama
  items = [],
  imageUrl, // legacy: field lama nota 1 foto — dinormalisasi ke imageUrls di bawah, tidak ditulis lagi ke dokumen baru
  imageUrls, // nota bisa >1 foto (mis. nota 2 halaman) — array URL Firebase Storage
  aiExtractTotal = totalBelanja, // snapshot beku hasil OCR mentah, dipakai Audit Panel baris "AI Extract"
  isSynthetic = false,
  ocrEngine = null,
  ocrConfidenceAvg = null,
  ocrRawText = "",
}) {
  const now = new Date().toISOString();
  const normalizedImageUrls = Array.isArray(imageUrls)
    ? imageUrls
    : imageUrl
      ? [imageUrl]
      : [];
  return {
    userId,
    date,
    supplierName,
    totalBelanja: Number(totalBelanja),
    totalPotensiLaba: Number(totalPotensiLaba),
    status,
    items,
    imageUrls: normalizedImageUrls,
    aiExtractTotal: Number(aiExtractTotal),
    isSynthetic: Boolean(isSynthetic),
    ocrEngine: ocrEngine || null,
    ocrConfidenceAvg:
      ocrConfidenceAvg !== null && ocrConfidenceAvg !== undefined && !Number.isNaN(Number(ocrConfidenceAvg))
        ? Number(ocrConfidenceAvg)
        : null,
    ocrRawText: String(ocrRawText || ""),
    createdAt: now,
    updatedAt: now,
  };
}

// Buat satu objek item nota. hargaBeli = kotor per satuan; diskon (opsional, total Rupiah per baris)
// dibagi qty dulu sebelum dikurangkan -> hargaBeliBersih (presisi penuh, tidak dibulatkan).
// hargaJualSatuan dibulatkan (representasi uang riil ke customer). isiPerSatuan/satuanKemasan murni metadata tampilan.
function createItemSchema({
  itemName = "",
  qty = 0,
  hargaBeli = 0,
  diskon = null,
  markupPercent = 0,
  isiPerSatuan = 1,
  satuanKemasan = "",
  kategori = "",
  ocrConfidence = null,
  ocrChecked = false,
  marginRekomendasi = null,
  marginDivalidasi = false,
  sumberMargin = "manual",
  stockSynced = null,
  stockAllocation = null,
}) {
  const quantity = Number(qty);
  const beli = Number(hargaBeli);
  const markup = Number(markupPercent);

  const hasDiskon = diskon !== null && diskon !== undefined && diskon !== "";
  const diskonValue = hasDiskon ? Number(diskon) : null;
  const diskonPerSatuan = hasDiskon && quantity > 0 ? diskonValue / quantity : 0;
  const net = beli - diskonPerSatuan;
  const hargaBeliBersih = net < 0 && Math.abs(net) <= Math.max(beli, diskonPerSatuan) * Number.EPSILON * 4 ? 0 : net;

  const hargaJualSatuan = Math.round(hargaBeliBersih * (1 + markup / 100));

  return {
    itemName,
    qty: quantity,
    hargaBeli: beli,
    diskon: diskonValue,
    hargaBeliBersih,
    markupPercent: markup,
    hargaJualSatuan,
    isiPerSatuan: Number(isiPerSatuan) || 1,
    satuanKemasan,
    kategori: String(kategori || ""),
    ocrConfidence:
      ocrConfidence !== null && ocrConfidence !== undefined && !Number.isNaN(Number(ocrConfidence))
        ? Number(ocrConfidence)
        : null,
    ocrChecked: Boolean(ocrChecked),
    marginRekomendasi:
      marginRekomendasi !== null && marginRekomendasi !== undefined && !Number.isNaN(Number(marginRekomendasi))
        ? Number(marginRekomendasi)
        : null,
    marginDivalidasi: Boolean(marginDivalidasi),
    sumberMargin: sumberMargin || "manual",
    stockSynced: typeof stockSynced === "boolean" ? stockSynced : null,
    ...(stockAllocation ? { stockAllocation } : {}),
  };
}

// Buat objek dokumen produk. userId + id dokumen diprefix userId (lihat upsertProduct) mencegah tabrakan antar akun.
function createProductSchema({
  userId = "",
  itemName = "",
  hargaBeli = 0,
  hargaJual = 0,
  stok = 0,
  isExpired = false,
  kategori = "",
  satuanKemasan = "",
  isiPerSatuan = 1,
  lastSupplier = "",
}) {
  return {
    userId,
    itemName,
    hargaBeli: Number(hargaBeli),
    hargaJual: Number(hargaJual),
    stok: Number(stok),
    isExpired: Boolean(isExpired),
    kategori: String(kategori || ""),
    satuanKemasan: String(satuanKemasan || ""),
    isiPerSatuan: Number(isiPerSatuan) || 1,
    lastSupplier: String(lastSupplier || ""),
    updatedAt: new Date().toISOString(),
  };
}

// Buat objek biaya operasional/pendapatan lain sebulan. Id dokumen diprefix userId.
function createOperationalExpenseSchema({
  userId = "",
  monthYear = new Date().toISOString().slice(0, 7),
  biayaOperasional = 0,
  pendapatanLain = 0,
}) {
  return {
    userId,
    monthYear,
    biayaOperasional: Number(biayaOperasional),
    pendapatanLain: Number(pendapatanLain),
    updatedAt: new Date().toISOString(),
  };
}

// Buat objek catatan kejadian barang kadaluarsa (snapshot qty & harga saat itu, untuk Beban Lain per bulan).
function createExpiredLogSchema({
  userId = "",
  productId = "",
  itemName = "",
  quantity = 0,
  hargaBeliSatuan = 0,
  date = new Date().toISOString().split("T")[0],
}) {
  const qty = Number(quantity);
  const harga = Number(hargaBeliSatuan);
  const totalRugi = qty * harga;
  const monthYear = date.slice(0, 7);

  return {
    userId,
    productId,
    itemName,
    quantity: qty,
    hargaBeliSatuan: harga,
    totalRugi,
    date,
    monthYear,
    createdAt: new Date().toISOString(),
  };
}

module.exports = {
  PRODUCT_CATEGORIES,
  createReceiptSchema,
  createItemSchema,
  createProductSchema,
  createOperationalExpenseSchema,
  createExpiredLogSchema,
};
