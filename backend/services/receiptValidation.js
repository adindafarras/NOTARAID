// Validasi murni state machine Draft/Terverifikasi (tanpa dependency Firestore, unit-testable).
// Terhubung ke: services/firestoreService.js, tests/parser.test.js
const { WriteValidationError, assertObject, assertNumber } = require("./writeValidation");

function assertItemAmounts(item) {
  assertObject(item, "Item nota");
  if (item.itemName !== undefined && typeof item.itemName !== "string") {
    throw new WriteValidationError("Nama produk harus berupa teks.");
  }
  if (item.qty !== undefined) assertNumber(item.qty, "Kuantitas");
  if (item.hargaBeli !== undefined) assertNumber(item.hargaBeli, "Harga beli");
  if (item.markupPercent !== undefined) assertNumber(item.markupPercent, "Margin", { max: 100 });
  if (item.diskon != null && item.diskon !== "") assertNumber(item.diskon, "Diskon");
  if (item.marginRekomendasi != null) assertNumber(item.marginRekomendasi, "Rekomendasi margin", { max: 100 });
}

function assertItemDiscount(item, label = "Diskon") {
  const gross = Number(item.hargaBeli ?? 0) * Number(item.qty ?? 0);
  const discount = Number(item.diskon || 0);
  // Konversi harga kemasan ke pcs dapat menghasilkan selisih floating-point saat dikali lagi.
  if (discount - gross > Math.abs(gross) * Number.EPSILON * 4) {
    throw new WriteValidationError(`${label} tidak boleh melebihi total harga beli item.`);
  }
}

// Lempar error kalau ada item belum lengkap (nama/qty/hargaBeli) — dipakai sebelum finalisasi, bukan simpan draf.
function assertReceiptReadyToFinalize(items) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new WriteValidationError("Tambahkan minimal satu item sebelum menyimpan & finalisasi.");
  }
  for (const [idx, item] of items.entries()) {
    const label = `Item ke-${idx + 1}`;
    if (typeof item?.itemName !== "string" || !item.itemName.trim() || !(Number(item.qty) > 0) || item.hargaBeli == null || Number(item.hargaBeli) < 0) {
      throw new WriteValidationError(`${label} belum lengkap (nama produk/kuantitas/harga beli). Lengkapi dulu sebelum finalisasi.`);
    }
    assertItemAmounts(item);
    assertItemDiscount(item, `Diskon ${label.toLowerCase()}`);
  }
}

// Gabungkan URL halaman nota baru dengan daftar imageUrls/imageUrl lama (deduplikasi, jaga urutan).
function mergeReceiptImageUrls(receiptData, newImageUrl) {
  const existing =
    Array.isArray(receiptData?.imageUrls) && receiptData.imageUrls.length > 0
      ? [...receiptData.imageUrls]
      : receiptData?.imageUrl
        ? [receiptData.imageUrl]
        : [];

  const cleaned = typeof newImageUrl === "string" ? newImageUrl.trim() : "";
  if (cleaned && !existing.includes(cleaned)) {
    existing.push(cleaned);
  }
  return existing;
}

// Tentukan apakah stok item perlu ditambahkan ke katalog produk saat finalisasi:
// tambah saat finalisasi pertama, atau saat re-finalisasi khusus item baru (stockSynced === false).
function shouldAddItemStockOnFinalize(isReFinalize, rawItem) {
  return !isReFinalize || rawItem?.stockSynced === false;
}

module.exports = {
  assertItemAmounts,
  assertItemDiscount,
  assertReceiptReadyToFinalize,
  mergeReceiptImageUrls,
  shouldAddItemStockOnFinalize,
};
