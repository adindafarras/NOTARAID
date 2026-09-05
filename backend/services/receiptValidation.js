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

module.exports = { assertReceiptReadyToFinalize };
