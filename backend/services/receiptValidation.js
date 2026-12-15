// Validasi murni state machine Draft/Terverifikasi (tanpa dependency Firestore, unit-testable).
// Terhubung ke: services/firestoreService.js, tests/parser.test.js
// Lempar error kalau ada item belum lengkap (nama/qty/hargaBeli) — dipakai sebelum finalisasi, bukan simpan draf.
function assertReceiptReadyToFinalize(items) {
  if (!items || items.length === 0) {
    throw new Error("Tambahkan minimal satu item sebelum menyimpan & finalisasi.");
  }
  const incompleteIdx = items.findIndex(
    (it) => !it.itemName || !String(it.itemName).trim() || !(Number(it.qty) > 0) || it.hargaBeli == null || Number(it.hargaBeli) < 0
  );
  if (incompleteIdx !== -1) {
    throw new Error(`Item ke-${incompleteIdx + 1} belum lengkap (nama produk/kuantitas/harga beli). Lengkapi dulu sebelum finalisasi.`);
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
  assertReceiptReadyToFinalize,
  mergeReceiptImageUrls,
  shouldAddItemStockOnFinalize,
};
