// Semua akses Firestore (receipts, products, expired_logs, operational_expenses).
// Setiap fungsi terima userId sebagai parameter pertama: dipakai untuk stempel
// pemilik dokumen baru, filter query list, dan ownership check di operasi by-id.
// Terhubung ke: models/schema.js, services/receiptValidation.js, seluruh controllers/*.js
const { db, admin } = require("../firebase");
const {
  createReceiptSchema,
  createItemSchema,
  createProductSchema,
  createOperationalExpenseSchema,
  createExpiredLogSchema,
} = require("../models/schema");
const {
  assertReceiptReadyToFinalize,
  mergeReceiptImageUrls,
  shouldAddItemStockOnFinalize,
} = require("./receiptValidation");
const sseService = require("./sseService");

const NOT_FOUND_MSG = (label, id) => `${label} dengan id '${id}' tidak ditemukan.`;

// Buat nota baru + hitung item lewat createItemSchema + totalnya.
// Kategori produk diisi otomatis dari katalog products milik user jika belum diisi di payload.
async function addReceipt(userId, data) {
  const rawItems = data.items || [];
  const existingProducts = await getAllProducts(userId);
  const categoryBySlug = new Map(
    existingProducts
      .filter((p) => p.kategori)
      .map((p) => [slugify(p.itemName || ""), p.kategori])
  );

  const items = rawItems.map((it) => {
    const autoKategori = it.kategori || categoryBySlug.get(slugify(it.itemName || "")) || "";
    return createItemSchema({ ...it, kategori: autoKategori });
  });
  const totals = computeTotals(items);

  const payload = createReceiptSchema({
    ...data,
    userId,
    items,
    totalBelanja: totals.totalBelanja,
    totalPotensiLaba: totals.totalPotensiLaba,
    aiExtractTotal: totals.totalBelanja,
  });
  const ref = await db.collection("receipts").add(payload);
  sseService.broadcast(userId);
  return { id: ref.id, ...payload };
}

// List semua nota milik userId (secara default menyembunyikan nota sintetis), sort createdAt desc di JS.
async function getAllReceipts(userId, options = {}) {
  const snap = await db.collection("receipts").where("userId", "==", userId).get();
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((r) => options.includeSynthetic || r.isSynthetic !== true)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

// Detail satu nota, null kalau tidak ada / bukan milik userId.
async function getReceiptById(userId, id) {
  const snap = await db.collection("receipts").doc(id).get();
  if (!snap.exists) return null;
  const data = snap.data();
  if (data.userId !== userId) return null;
  return { id: snap.id, ...data };
}

// Helper: fetch + ownership check, dipakai semua fungsi update/delete-by-id di bawah.
async function getOwnedReceiptRef(userId, receiptId) {
  const receiptRef = db.collection("receipts").doc(receiptId);
  const snap = await receiptRef.get();
  if (!snap.exists) throw new Error(NOT_FOUND_MSG("Nota", receiptId));
  const data = snap.data();
  if (data.userId !== userId) throw new Error(NOT_FOUND_MSG("Nota", receiptId));
  return { receiptRef, data };
}

// Hapus seluruh dokumen nota (stok yang sudah ditambah TIDAK dikurangi balik).
async function deleteReceipt(userId, receiptId) {
  const { receiptRef } = await getOwnedReceiptRef(userId, receiptId);
  await receiptRef.delete();
  sseService.broadcast(userId);
  return { id: receiptId };
}

// Tambah satu foto halaman lanjutan ke nota yang sudah ada (nota 2+ halaman) — item/total tidak berubah di sini,
// itemnya ditambahkan terpisah lewat addItemToReceipt seperti item hasil OCR foto pertama.
async function addReceiptImage(userId, receiptId, imageUrl) {
  const cleanedUrl = typeof imageUrl === "string" ? imageUrl.trim() : "";
  if (!cleanedUrl) {
    throw new Error("URL gambar nota tidak valid.");
  }
  const { receiptRef, data } = await getOwnedReceiptRef(userId, receiptId);
  const imageUrls = mergeReceiptImageUrls(data, cleanedUrl);
  await receiptRef.update({
    imageUrls,
    updatedAt: new Date().toISOString(),
  });
  sseService.broadcast(userId);
  return { id: receiptId, imageUrls };
}

// Hitung ulang total nota dari array item — basis hargaBeliBersih (net diskon), presisi penuh lalu dibulatkan sekali di akhir.
function computeTotals(items) {
  const totalBelanjaPrecise = items.reduce((sum, it) => sum + it.hargaBeliBersih * it.qty, 0);
  const totalPotensiLabaPrecise = items.reduce(
    (sum, it) => sum + (it.hargaJualSatuan - it.hargaBeliBersih) * it.qty,
    0
  );
  return {
    totalBelanja: Math.round(totalBelanjaPrecise),
    totalPotensiLaba: Math.round(totalPotensiLabaPrecise),
  };
}

// Tambah satu item ke nota.
async function addItemToReceipt(userId, receiptId, itemData) {
  const { receiptRef, data } = await getOwnedReceiptRef(userId, receiptId);

  let autoKategori = itemData.kategori || "";
  if (!autoKategori && itemData.itemName) {
    const slug = slugify(itemData.itemName);
    if (slug) {
      const prodSnap = await db.collection("products").doc(`${userId}_${slug}`).get();
      if (prodSnap.exists && prodSnap.data()?.userId === userId) {
        autoKategori = prodSnap.data().kategori || "";
      }
    }
  }

  const newItem = createItemSchema({ ...itemData, kategori: autoKategori, stockSynced: false });
  const items = [...(data.items || []), newItem];
  const totals = computeTotals(items);

  await receiptRef.update({ items, ...totals, updatedAt: new Date().toISOString() });
  sseService.broadcast(userId);
  return { itemIndex: items.length - 1, item: newItem, totals };
}

// Ambil array items satu nota.
async function getItemsByReceipt(userId, receiptId) {
  const receipt = await getReceiptById(userId, receiptId);
  return receipt ? receipt.items || [] : [];
}

// Hitung ulang & simpan total nota (tanpa mengubah items).
async function recalculateReceiptTotals(userId, receiptId) {
  const { receiptRef, data } = await getOwnedReceiptRef(userId, receiptId);
  const totals = computeTotals(data.items || []);
  await receiptRef.update(totals);
  return totals;
}

// Update margin satu item by index, recalc hargaJualSatuan + total nota.
async function updateItemMargin(userId, receiptId, itemIndex, markupPercent) {
  const { receiptRef, data } = await getOwnedReceiptRef(userId, receiptId);

  const items = data.items || [];
  const idx = Number(itemIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= items.length) {
    throw new Error(`itemIndex '${itemIndex}' di luar jangkauan (0-${items.length - 1}).`);
  }

  const updatedItem = createItemSchema({ ...items[idx], markupPercent });
  const newItems = [...items];
  newItems[idx] = updatedItem;
  const totals = computeTotals(newItems);

  await receiptRef.update({ items: newItems, ...totals });
  sseService.broadcast(userId);
  return { itemIndex: idx, item: updatedItem, totals };
}

// Edit seluruh field satu item by index (koreksi hasil OCR).
async function updateReceiptItem(userId, receiptId, itemIndex, itemData) {
  const { receiptRef, data } = await getOwnedReceiptRef(userId, receiptId);

  const items = data.items || [];
  const idx = Number(itemIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= items.length) {
    throw new Error(`itemIndex '${itemIndex}' di luar jangkauan (0-${items.length - 1}).`);
  }

  const prevItem = items[idx];
  const updatedItem = createItemSchema({
    ...prevItem,
    ...itemData,
    ocrChecked: itemData.ocrChecked !== undefined ? itemData.ocrChecked : true,
    stockSynced: prevItem.stockSynced,
  });
  const newItems = [...items];
  newItems[idx] = updatedItem;
  const totals = computeTotals(newItems);

  await receiptRef.update({ items: newItems, ...totals });
  sseService.broadcast(userId);
  return { itemIndex: idx, item: updatedItem, totals };
}

// Hapus satu item by index dari nota.
async function deleteReceiptItem(userId, receiptId, itemIndex) {
  const { receiptRef, data } = await getOwnedReceiptRef(userId, receiptId);

  const items = data.items || [];
  const idx = Number(itemIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= items.length) {
    throw new Error(`itemIndex '${itemIndex}' di luar jangkauan (0-${items.length - 1}).`);
  }

  const newItems = items.filter((_, i) => i !== idx);
  const totals = computeTotals(newItems);

  await receiptRef.update({ items: newItems, ...totals });
  sseService.broadcast(userId);
  return { items: newItems, totals };
}

// Terapkan satu markupPercent ke semua item nota sekaligus.
async function updateAllItemsMargin(userId, receiptId, markupPercent) {
  const { receiptRef, data } = await getOwnedReceiptRef(userId, receiptId);

  const items = data.items || [];
  const newItems = items.map((it) => createItemSchema({ ...it, markupPercent }));
  const totals = computeTotals(newItems);

  await receiptRef.update({ items: newItems, ...totals });
  sseService.broadcast(userId);
  return { items: newItems, totals };
}

// Update tanggal belanja nota.
async function updateReceiptDate(userId, receiptId, date) {
  const { receiptRef } = await getOwnedReceiptRef(userId, receiptId);
  await receiptRef.update({ date });
  sseService.broadcast(userId);
  return { id: receiptId, date };
}

// Update nama supplier nota.
async function updateReceiptSupplier(userId, receiptId, supplierName) {
  const { receiptRef } = await getOwnedReceiptRef(userId, receiptId);
  await receiptRef.update({ supplierName });
  sseService.broadcast(userId);
  return { id: receiptId, supplierName };
}

// Finalisasi nota jadi Terverifikasi: validasi ketat, tandai marginDivalidasi=true, upsert produk+stok per item (re-finalisasi tidak dobel-tambah stok).
async function verifyReceipt(userId, receiptId) {
  const { receiptRef, data } = await getOwnedReceiptRef(userId, receiptId);

  const items = data.items || [];
  assertReceiptReadyToFinalize(items);

  const validatedItems = items.map((it) =>
    createItemSchema({
      ...it,
      marginDivalidasi: true,
      stockSynced: true,
    })
  );

  const totals = computeTotals(validatedItems);
  const isReFinalize = data.status === "Terverifikasi";

  for (let i = 0; i < validatedItems.length; i++) {
    const it = validatedItems[i];
    const shouldAddStok = shouldAddItemStockOnFinalize(isReFinalize, items[i]);
    await upsertProduct(userId, {
      itemName: it.itemName,
      hargaBeli: it.hargaBeliBersih,
      hargaJual: it.hargaJualSatuan,
      addStok: shouldAddStok ? it.qty : 0,
      kategori: it.kategori || "",
      satuanKemasan: it.satuanKemasan || "",
      isiPerSatuan: it.isiPerSatuan || 1,
      lastSupplier: data.supplierName || "",
    });
  }

  const updatedAt = new Date().toISOString();
  await receiptRef.update({ items: validatedItems, ...totals, status: "Terverifikasi", updatedAt });
  sseService.broadcast(userId);
  return { id: receiptId, status: "Terverifikasi", items: validatedItems, ...totals };
}

// Simpan sebagai draf: validasi longgar, status tidak diubah, cuma update updatedAt.
async function saveDraftReceipt(userId, receiptId) {
  const { receiptRef, data } = await getOwnedReceiptRef(userId, receiptId);
  const updatedAt = new Date().toISOString();
  await receiptRef.update({ updatedAt });
  sseService.broadcast(userId);
  return { id: receiptId, ...data, updatedAt };
}

// Ubah nama produk jadi id dokumen (lowercase, underscore, tanpa simbol).
function slugify(name) {
  return name.toLowerCase().trim().replace(/\s+/g, "_").replace(/[^\w]/g, "");
}

// Upsert produk: id = explicitId (edit langsung, divalidasi ownership) atau `${userId}_slug` (upsert-by-name dari verifyReceipt).
async function upsertProduct(userId, data) {
  const { id: explicitId, itemName, hargaBeli, hargaJual, stok, addStok } = data;

  const id = explicitId || `${userId}_${slugify(itemName)}`;
  const ref = db.collection("products").doc(id);
  const existing = await ref.get();

  if (existing.exists) {
    const prev = existing.data();
    if (prev.userId !== userId) {
      throw new Error(NOT_FOUND_MSG("Produk", id));
    }

    const stokBaru = addStok != null
      ? (prev.stok || 0) + Number(addStok)
      : stok != null
        ? Number(stok)
        : prev.stok || 0;

    const payload = createProductSchema({
      userId,
      itemName, hargaBeli, hargaJual,
      stok: stokBaru,
      isExpired: prev.isExpired || false,
      kategori: data.kategori != null && data.kategori !== "" ? data.kategori : (prev.kategori || ""),
      satuanKemasan:
        data.satuanKemasan != null && data.satuanKemasan !== ""
          ? data.satuanKemasan
          : (prev.satuanKemasan || ""),
      isiPerSatuan:
        Number(data.isiPerSatuan) > 1 ? Number(data.isiPerSatuan) : (prev.isiPerSatuan || 1),
      lastSupplier:
        data.lastSupplier != null && data.lastSupplier !== ""
          ? data.lastSupplier
          : (prev.lastSupplier || ""),
    });
    await ref.set(payload);
    sseService.broadcast(userId);
    return { id, ...payload };
  }

  const stokAwal = addStok != null ? Number(addStok) : stok != null ? Number(stok) : 0;
  const payload = createProductSchema({
    userId,
    itemName,
    hargaBeli,
    hargaJual,
    stok: stokAwal,
    kategori: data.kategori || "",
    satuanKemasan: data.satuanKemasan || "",
    isiPerSatuan: data.isiPerSatuan || 1,
    lastSupplier: data.lastSupplier || "",
  });
  await ref.set(payload);
  sseService.broadcast(userId);
  return { id, ...payload };
}

// List semua produk milik userId.
async function getAllProducts(userId) {
  const snap = await db.collection("products").where("userId", "==", userId).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// Hapus dokumen produk, dengan ownership check (stok yang sudah tercatat di nota/log lama TIDAK ikut terhapus).
async function deleteProduct(userId, productId) {
  const ref = db.collection("products").doc(productId);
  const snap = await ref.get();
  if (!snap.exists || snap.data().userId !== userId) {
    throw new Error(NOT_FOUND_MSG("Produk", productId));
  }
  await ref.delete();
  sseService.broadcast(userId);
  return { id: productId };
}

// Toggle status kadaluarsa produk (badge UI), dengan ownership check.
async function setProductExpired(userId, productId, isExpired = true) {
  const ref = db.collection("products").doc(productId);
  const snap = await ref.get();
  if (!snap.exists || snap.data().userId !== userId) {
    throw new Error(NOT_FOUND_MSG("Produk", productId));
  }
  await ref.update({
    isExpired,
    updatedAt: new Date().toISOString(),
  });
  sseService.broadcast(userId);
  return true;
}

// Simpan biaya operasional/pendapatan lain sebulan; id dokumen diprefix userId supaya tidak tabrakan antar user.
async function setOperationalExpense(userId, data) {
  const payload = createOperationalExpenseSchema({ ...data, userId });
  await db.collection("operational_expenses").doc(`${userId}_${payload.monthYear}`).set(payload);
  sseService.broadcast(userId);
  return payload;
}

// List semua operational_expenses milik userId, sort monthYear di JS (hindari butuh composite index).
async function getAllOperationalExpenses(userId) {
  const snap = await db.collection("operational_expenses").where("userId", "==", userId).get();
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.monthYear < b.monthYear ? -1 : a.monthYear > b.monthYear ? 1 : 0));
}

// Catat kejadian barang kadaluarsa + kurangi stok produk terkait.
async function addExpiredLog(userId, productId, data) {
  const productRef = db.collection("products").doc(productId);
  const productSnap = await productRef.get();

  if (!productSnap.exists || productSnap.data().userId !== userId) {
    throw new Error(NOT_FOUND_MSG("Produk", productId));
  }

  const product = productSnap.data();
  const quantity = Number(data.quantity);

  if (!quantity || quantity <= 0) {
    throw new Error("quantity harus berupa angka lebih dari 0.");
  }

  if (quantity > (product.stok || 0)) {
    throw new Error(
      `Jumlah kadaluarsa (${quantity}) melebihi stok tersedia (${product.stok || 0}).`
    );
  }

  const payload = createExpiredLogSchema({
    userId,
    productId,
    itemName: product.itemName,
    quantity,
    hargaBeliSatuan: product.hargaBeli,
    date: data.date,
  });

  const ref = await db.collection("expired_logs").add(payload);

  const stokBaru = (product.stok || 0) - quantity;
  await productRef.update({
    stok: stokBaru,
    updatedAt: new Date().toISOString(),
  });

  sseService.broadcast(userId);
  return { id: ref.id, ...payload, stokTersisa: stokBaru };
}

// Hapus satu catatan kadaluarsa + kembalikan stok produk terkait.
async function deleteExpiredLog(userId, logId) {
  const logRef = db.collection("expired_logs").doc(logId);
  const logSnap = await logRef.get();
  if (!logSnap.exists) throw new Error(NOT_FOUND_MSG("Catatan kadaluarsa", logId));

  const log = logSnap.data();
  if (log.userId !== userId) throw new Error(NOT_FOUND_MSG("Catatan kadaluarsa", logId));

  const productRef = db.collection("products").doc(log.productId);
  const productSnap = await productRef.get();

  if (productSnap.exists && productSnap.data().userId === userId) {
    const product = productSnap.data();
    const stokBaru = (product.stok || 0) + (Number(log.quantity) || 0);
    await productRef.update({ stok: stokBaru, updatedAt: new Date().toISOString() });
  }

  await logRef.delete();
  sseService.broadcast(userId);
  return { id: logId };
}

// List expired_logs satu bulan.
async function getExpiredLogsByMonth(userId, monthYear) {
  const snap = await db
    .collection("expired_logs")
    .where("userId", "==", userId)
    .where("monthYear", "==", monthYear)
    .get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// List semua expired_logs lintas bulan (opsi "Tampilkan Semua").
async function getAllExpiredLogs(userId) {
  const snap = await db.collection("expired_logs").where("userId", "==", userId).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// List nota Terverifikasi satu bulan (filter tanggal string prefix, bukan range Timestamp; default non-sintetis).
async function getVerifiedReceiptsByMonth(userId, monthYear, options = {}) {
  const snap = await db
    .collection("receipts")
    .where("userId", "==", userId)
    .where("status", "==", "Terverifikasi")
    .get();

  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter(
      (r) =>
        (options.includeSynthetic || r.isSynthetic !== true) &&
        typeof r.date === "string" &&
        r.date.startsWith(monthYear)
    );
}

// List semua nota Terverifikasi lintas bulan (opsi "Tampilkan Semua"; default non-sintetis).
async function getAllVerifiedReceipts(userId, options = {}) {
  const snap = await db
    .collection("receipts")
    .where("userId", "==", userId)
    .where("status", "==", "Terverifikasi")
    .get();
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((r) => options.includeSynthetic || r.isSynthetic !== true);
}

// Ambil biaya operasional/pendapatan lain satu bulan, fallback 0 kalau belum ada.
async function getOperationalExpenseByMonth(userId, monthYear) {
  const snap = await db.collection("operational_expenses").doc(`${userId}_${monthYear}`).get();
  if (!snap.exists) {
    return { biayaOperasional: 0, pendapatanLain: 0 };
  }
  const data = snap.data();
  return {
    biayaOperasional: Number(data.biayaOperasional) || 0,
    pendapatanLain: Number(data.pendapatanLain) || 0,
  };
}

module.exports = {
  addReceipt, getAllReceipts, getReceiptById, deleteReceipt, addReceiptImage,
  addItemToReceipt, getItemsByReceipt, recalculateReceiptTotals, verifyReceipt,
  updateItemMargin, updateAllItemsMargin, updateReceiptDate,
  updateReceiptItem, deleteReceiptItem, updateReceiptSupplier,
  saveDraftReceipt,
  upsertProduct, getAllProducts, setProductExpired, deleteProduct,
  setOperationalExpense, getAllOperationalExpenses,
  addExpiredLog, deleteExpiredLog, getExpiredLogsByMonth, getAllExpiredLogs,
  getVerifiedReceiptsByMonth, getAllVerifiedReceipts, getOperationalExpenseByMonth,
};
