// Semua akses Firestore (receipts, products, expired_logs, operational_expenses).
// Setiap fungsi terima userId sebagai parameter pertama: dipakai untuk stempel
// pemilik dokumen baru, filter query list, dan ownership check di operasi by-id.
// Terhubung ke: models/schema.js, services/receiptValidation.js, seluruh controllers/*.js
const { db } = require("../firebase");
const { randomUUID } = require("node:crypto");
const {
  createReceiptSchema,
  createItemSchema,
  createProductSchema,
  createOperationalExpenseSchema,
  createExpiredLogSchema,
} = require("../models/schema");
const {
  assertItemAmounts,
  assertItemDiscount,
  assertReceiptReadyToFinalize,
  mergeReceiptImageUrls,
  shouldAddItemStockOnFinalize,
} = require("./receiptValidation");
const { WriteValidationError, assertObject, assertNumber, assertDate, assertMonth } = require("./writeValidation");
const sseService = require("./sseService");

const NOT_FOUND_MSG = (label, id) => `${label} dengan id '${id}' tidak ditemukan.`;

// Buat nota baru + hitung item lewat createItemSchema + totalnya.
// Kategori produk diisi otomatis dari katalog products milik user jika belum diisi di payload.
async function addReceipt(userId, data, { synthetic = false } = {}) {
  assertObject(data, "Nota");
  const rawItems = data.items ?? [];
  if (!Array.isArray(rawItems)) throw new WriteValidationError("Daftar item nota harus berupa array.");
  rawItems.forEach(assertItemAmounts);
  if (data.date !== undefined) assertDate(data.date);
  if (data.supplierName !== undefined && typeof data.supplierName !== "string") {
    throw new WriteValidationError("Nama supplier harus berupa teks.");
  }
  const existingProducts = await getAllProducts(userId);
  const categoryBySlug = new Map(
    existingProducts
      .filter((p) => p.kategori)
      .map((p) => [slugify(p.itemName || ""), p.kategori])
  );

  const items = rawItems.map((it) => {
    const autoKategori = it.kategori || categoryBySlug.get(slugify(it.itemName || "")) || "";
    return createItemSchema({
      ...it, kategori: autoKategori, marginDivalidasi: false, stockSynced: false, stockAllocation: null,
    });
  });
  const totals = computeTotals(items);

  const payload = createReceiptSchema({
    ...data,
    userId,
    status: synthetic ? "Terverifikasi" : "Draft",
    isSynthetic: synthetic,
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
  if (!isDocumentId(id)) throw new WriteValidationError("ID dokumen tidak valid.");
  const snap = await db.collection("receipts").doc(id).get();
  if (!snap.exists) return null;
  const data = snap.data();
  if (data.userId !== userId) return null;
  return { id: snap.id, ...data };
}

// Helper: fetch + ownership check, dipakai semua fungsi update/delete-by-id di bawah.
async function getOwnedReceiptRef(userId, receiptId, tx) {
  if (!isDocumentId(receiptId)) throw new WriteValidationError("ID dokumen tidak valid.");
  const receiptRef = db.collection("receipts").doc(receiptId);
  const snap = await (tx ? tx.get(receiptRef) : receiptRef.get());
  if (!snap.exists) throw new Error(NOT_FOUND_MSG("Nota", receiptId));
  const data = snap.data();
  if (data.userId !== userId) throw new Error(NOT_FOUND_MSG("Nota", receiptId));
  return { receiptRef, data };
}

// Penghapusan nota dan pembatalan stoknya memakai satu transaksi.
async function deleteReceipt(userId, receiptId, { skipStockAdjustment = false } = {}) {
  const result = await db.runTransaction(async (tx) => {
    const { receiptRef, data } = await getOwnedReceiptRef(userId, receiptId, tx);
    const { stockAdjustmentSkipped } = await reconcileReceiptStock(tx, userId, data, data.items || [], null, skipStockAdjustment);
    tx.delete(receiptRef);
    return { id: receiptId, stockAdjustmentSkipped };
  });
  sseService.broadcast(userId);
  return result;
}

// Tambah satu foto halaman lanjutan ke nota yang sudah ada (nota 2+ halaman) — item/total tidak berubah di sini,
// itemnya ditambahkan terpisah lewat addItemToReceipt seperti item hasil OCR foto pertama.
async function addReceiptImage(userId, receiptId, imageUrl) {
  const cleanedUrl = typeof imageUrl === "string" ? imageUrl.trim() : "";
  if (!cleanedUrl) {
    throw new Error("URL gambar nota tidak valid.");
  }
  const imageUrls = await db.runTransaction(async tx => {
    const { receiptRef, data } = await getOwnedReceiptRef(userId, receiptId, tx);
    const merged = mergeReceiptImageUrls(data, cleanedUrl);
    tx.update(receiptRef, { imageUrls: merged, updatedAt: new Date().toISOString() });
    return merged;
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
  if (!Number.isFinite(totalBelanjaPrecise) || !Number.isFinite(totalPotensiLabaPrecise)) {
    throw new WriteValidationError("Total nota tidak valid. Periksa kembali kuantitas dan harga item.");
  }
  return {
    totalBelanja: Math.round(totalBelanjaPrecise),
    totalPotensiLaba: Math.round(totalPotensiLabaPrecise),
  };
}

// Flag sinkronisasi dan isi nota harus dibaca kembali jika finalisasi berjalan bersamaan.
async function mutateReceiptItems(userId, receiptId, edit) {
  const result = await db.runTransaction(async (tx) => {
    const { receiptRef, data } = await getOwnedReceiptRef(userId, receiptId, tx);
    const { items, output } = await edit(data.items || [], tx, data);
    const totals = computeTotals(items);
    tx.update(receiptRef, { items, ...totals, updatedAt: new Date().toISOString() });
    return { ...output, totals };
  });
  sseService.broadcast(userId);
  return result;
}

function receiptItemIndex(items, itemIndex) {
  const index = Number(itemIndex);
  if (!Number.isInteger(index) || index < 0 || index >= items.length) {
    throw new WriteValidationError(`itemIndex '${itemIndex}' di luar jangkauan (0-${items.length - 1}).`);
  }
  return index;
}

// Tambah satu item ke nota.
async function addItemToReceipt(userId, receiptId, itemData) {
  assertItemAmounts(itemData);
  const item = createItemSchema({ ...itemData, marginDivalidasi: false, stockSynced: false, stockAllocation: null });
  return mutateReceiptItems(userId, receiptId, async (items, tx, data) => {
    if (data.status === "Terverifikasi") assertReceiptReadyToFinalize([item]);
    const slug = slugify(item.itemName);
    const enriched = { ...item };
    if (!enriched.kategori && slug) {
      const product = (await tx.get(db.collection("products").doc(`${userId}_${slug}`))).data();
      if (product?.userId === userId) enriched.kategori = product.kategori || "";
    }
    return { items: [...items, enriched], output: { itemIndex: items.length, item: enriched } };
  });
}

// Ambil array items satu nota.
async function getItemsByReceipt(userId, receiptId) {
  const receipt = await getReceiptById(userId, receiptId);
  return receipt ? receipt.items || [] : [];
}

// Hitung ulang & simpan total nota (tanpa mengubah items).
async function recalculateReceiptTotals(userId, receiptId) {
  return db.runTransaction(async (tx) => {
    const { receiptRef, data } = await getOwnedReceiptRef(userId, receiptId, tx);
    const totals = computeTotals(data.items || []);
    tx.update(receiptRef, totals);
    return totals;
  });
}

// Update margin satu item by index, recalc hargaJualSatuan + total nota.
async function updateItemMargin(userId, receiptId, itemIndex, markupPercent, meta = {}) {
  assertNumber(markupPercent, "Margin", { max: 100 });
  assertItemAmounts(meta);
  return mutateReceiptItems(userId, receiptId, (items) => {
    const idx = receiptItemIndex(items, itemIndex);
    const prevItem = items[idx];
    const item = createItemSchema({
      ...prevItem,
      markupPercent,
      marginRekomendasi:
        meta.marginRekomendasi !== undefined ? meta.marginRekomendasi : prevItem.marginRekomendasi,
      sumberMargin: meta.sumberMargin || 'manual',
    });
    return { items: items.map((it, index) => index === idx ? item : it), output: { itemIndex: idx, item } };
  });
}

// Edit seluruh field satu item by index (koreksi hasil OCR / ubah margin manual).
async function updateReceiptItem(userId, receiptId, itemIndex, itemData, { skipStockAdjustment = false } = {}) {
  assertItemAmounts(itemData);
  if (itemData.qty !== undefined && Number(itemData.qty) <= 0) {
    throw new WriteValidationError("Kuantitas harus lebih dari 0.");
  }
  return mutateReceiptItems(userId, receiptId, async (items, tx, receipt) => {
    const idx = receiptItemIndex(items, itemIndex);
    const prevItem = items[idx];
    let nextSumberMargin = itemData.sumberMargin || prevItem.sumberMargin || 'manual';
    if (!itemData.sumberMargin && itemData.markupPercent !== undefined) {
      const nextMargin = Number(itemData.markupPercent);
      if (prevItem.marginRekomendasi != null) {
        if (nextMargin !== Number(prevItem.marginRekomendasi)) {
          nextSumberMargin = 'koreksi_pemilik';
        } else if (prevItem.sumberMargin !== 'rekomendasi_fallback') {
          nextSumberMargin = 'rekomendasi_ai';
        }
      } else if (nextMargin !== Number(prevItem.markupPercent)) {
        nextSumberMargin = 'manual';
      }
    }
    const item = createItemSchema({
      ...prevItem,
      ...itemData,
      sumberMargin: nextSumberMargin,
      ocrChecked: itemData.ocrChecked !== undefined ? itemData.ocrChecked : true,
      marginDivalidasi: prevItem.marginDivalidasi,
      stockSynced: prevItem.stockSynced,
      stockAllocation: prevItem.stockAllocation,
    });
    if (itemData.qty !== undefined || itemData.hargaBeli !== undefined || itemData.diskon !== undefined) {
      assertItemDiscount(item);
    }
    let stockAdjustmentSkipped = false;
    if (item.qty !== Number(prevItem.qty) || slugify(item.itemName) !== slugify(prevItem.itemName || "")) {
      const stock = await reconcileReceiptStock(tx, userId, receipt, [prevItem], item, skipStockAdjustment);
      stockAdjustmentSkipped = stock.stockAdjustmentSkipped;
      if (stock.stockAllocation) item.stockAllocation = stock.stockAllocation;
      else if (stockAdjustmentSkipped) delete item.stockAllocation;
    }
    return { items: items.map((it, index) => index === idx ? item : it), output: { itemIndex: idx, item, stockAdjustmentSkipped } };
  });
}

// Hapus satu item by index dari nota.
async function deleteReceiptItem(userId, receiptId, itemIndex, { skipStockAdjustment = false } = {}) {
  return mutateReceiptItems(userId, receiptId, async (items, tx, receipt) => {
    const idx = receiptItemIndex(items, itemIndex);
    const { stockAdjustmentSkipped } = await reconcileReceiptStock(tx, userId, receipt, [items[idx]], null, skipStockAdjustment);
    const remaining = items.filter((_, index) => index !== idx);
    return { items: remaining, output: { items: remaining, stockAdjustmentSkipped } };
  });
}

// Terapkan satu markupPercent ke semua item nota sekaligus.
async function updateAllItemsMargin(userId, receiptId, markupPercent) {
  assertNumber(markupPercent, "Margin", { max: 100 });
  return mutateReceiptItems(userId, receiptId, (items) => {
    const updated = items.map((it) => createItemSchema({ ...it, markupPercent }));
    return { items: updated, output: { items: updated } };
  });
}

// Update tanggal belanja nota.
async function updateReceiptDate(userId, receiptId, date) {
  assertDate(date);
  const { receiptRef } = await getOwnedReceiptRef(userId, receiptId);
  await receiptRef.update({ date });
  sseService.broadcast(userId);
  return { id: receiptId, date };
}

// Update nama supplier nota.
async function updateReceiptSupplier(userId, receiptId, supplierName) {
  if (typeof supplierName !== "string") throw new WriteValidationError("Nama supplier harus berupa teks.");
  const { receiptRef } = await getOwnedReceiptRef(userId, receiptId);
  await receiptRef.update({ supplierName });
  sseService.broadcast(userId);
  return { id: receiptId, supplierName };
}

// Finalisasi nota jadi Terverifikasi: validasi ketat, tandai marginDivalidasi=true, upsert produk+stok per item (re-finalisasi tidak dobel-tambah stok).
async function verifyReceipt(userId, receiptId) {
  const result = await db.runTransaction(async (tx) => {
    const { receiptRef, data } = await getOwnedReceiptRef(userId, receiptId, tx);
    if (data.isSynthetic === true) throw new WriteValidationError("Nota sintetis tidak dapat menambah stok.");
    const items = data.items || [];
    assertReceiptReadyToFinalize(items);

    const isReFinalize = data.status === "Terverifikasi";
    const addsStock = items.map((it) => shouldAddItemStockOnFinalize(isReFinalize, it));
    const validatedItems = items.map((it, index) => createItemSchema({
      ...it,
      marginDivalidasi: true,
      stockSynced: true,
      stockAllocation: addsStock[index] ? null : it.stockAllocation,
    }));
    const totals = computeTotals(validatedItems);
    const productIds = validatedItems.map((item) => item.stockAllocation?.productId || productIdFromName(userId, item.itemName));
    const refs = [...new Set(productIds)].map((id) => db.collection("products").doc(id));
    const snapshots = await tx.getAll(...refs);
    const products = new Map(snapshots.map((snap) => [snap.id, ownedProductData(snap, userId)]));
    const changed = new Set();

    // Banyak baris bisa menunjuk produk yang sama. Tambahkan qty tiap baris secara berurutan,
    // sambil mempertahankan harga dan metadata dari baris terakhir seperti alur sebelumnya.
    for (const [index, item] of validatedItems.entries()) {
      const productId = productIds[index];
      const product = products.get(productId);
      if (!addsStock[index] && (!product || (item.stockAllocation && product.stockRevision !== item.stockAllocation.revision))) {
        continue;
      }
      const payload = buildProductPayload(userId, {
        itemName: item.itemName,
        hargaBeli: item.hargaBeliBersih,
        hargaJual: item.hargaJualSatuan,
        addStok: addsStock[index] ? item.qty : 0,
        kategori: item.kategori,
        satuanKemasan: item.satuanKemasan,
        isiPerSatuan: item.isiPerSatuan,
        lastSupplier: data.supplierName,
      }, product);
      products.set(productId, payload);
      changed.add(productId);
      if (addsStock[index]) {
        item.stockAllocation = { productId, quantity: item.qty, revision: payload.stockRevision };
      }
    }
    for (const ref of refs) {
      if (changed.has(ref.id)) tx.set(ref, products.get(ref.id));
    }

    tx.update(receiptRef, { items: validatedItems, ...totals, status: "Terverifikasi", updatedAt: new Date().toISOString() });
    return { id: receiptId, status: "Terverifikasi", items: validatedItems, ...totals };
  });
  sseService.broadcast(userId);
  return result;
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
  return typeof name === "string"
    ? name.toLowerCase().trim().replace(/\s+/g, "_").replace(/[^\w]/g, "")
    : "";
}

function productIdFromName(userId, itemName) {
  const slug = slugify(itemName);
  if (!slug) throw new WriteValidationError("Nama produk harus memuat huruf atau angka untuk membuat ID produk.");
  return `${userId}_${slug}`;
}

function isDocumentId(value) {
  return typeof value === "string" && value.trim() !== "" && Buffer.byteLength(value) <= 1500 && !value.includes("/") && value !== "." && value !== "..";
}

function ownedProductData(snapshot, userId) {
  const data = snapshot.data();
  if (data && data.userId !== userId) {
    throw Object.assign(new Error(NOT_FOUND_MSG("Produk", snapshot.id)), { status: 404 });
  }
  return data;
}

function buildProductPayload(userId, data, previous = {}) {
  const itemName = data.itemName ?? previous.itemName;
  if (typeof itemName !== "string" || !itemName.trim()) throw new WriteValidationError("Nama produk wajib diisi.");
  const stok = data.addStok == null
    ? assertNumber(data.stok ?? previous.stok ?? 0, "Stok")
    : assertNumber(previous.stok ?? 0, "Stok tersedia") + assertNumber(data.addStok, "Tambahan stok");
  const isi = data.isiPerSatuan == null ? 1 : assertNumber(data.isiPerSatuan, "Isi per satuan", { min: 1 });
  const product = createProductSchema({
    userId,
    itemName,
    hargaBeli: assertNumber(data.hargaBeli === undefined ? previous.hargaBeli ?? 0 : data.hargaBeli, "Harga beli"),
    hargaJual: assertNumber(data.hargaJual === undefined ? previous.hargaJual ?? 0 : data.hargaJual, "Harga jual"),
    stok: assertNumber(stok, "Stok akhir"),
    isExpired: previous.isExpired,
    kategori: data.kategori || previous.kategori || "",
    satuanKemasan: data.satuanKemasan || previous.satuanKemasan || "",
    isiPerSatuan: isi > 1 ? isi : previous.isiPerSatuan || 1,
    lastSupplier: data.lastSupplier || previous.lastSupplier || "",
  });
  return { ...product, stockRevision: previous.stockRevision || randomUUID() };
}

function stockAdjustmentError(message) {
  return Object.assign(new Error(message), { status: 409, code: "STOCK_ADJUSTMENT_REQUIRED" });
}

// Koreksi mengikuti kontribusi stok yang disimpan saat finalisasi, bukan menebak dari isi nota lama.
async function reconcileReceiptStock(tx, userId, receipt, previousItems, replacement, skipStockAdjustment) {
  const allocations = receipt.status === "Terverifikasi" && receipt.isSynthetic !== true
    ? previousItems.filter((item) => item.stockSynced !== false).map((item) => item.stockAllocation)
    : [];
  if (!allocations.length) return { stockAdjustmentSkipped: false };
  // Pilihan eksplisit pengguna berlaku untuk seluruh mutasi, termasuk jika sebagian item bisa dikoreksi otomatis.
  if (skipStockAdjustment) return { stockAdjustmentSkipped: true };
  if (allocations.some((entry) => !isDocumentId(entry?.productId) || !entry.revision || !Number.isFinite(entry.quantity) || entry.quantity <= 0)) {
    throw stockAdjustmentError("Riwayat penambahan stok untuk item nota lama ini belum tercatat.");
  }

  let replacementId = null;
  if (replacement) {
    assertReceiptReadyToFinalize([replacement]);
    replacementId = slugify(replacement.itemName) === slugify(previousItems[0].itemName)
      ? allocations[0].productId
      : productIdFromName(userId, replacement.itemName);
  }
  const ids = new Set(allocations.map((entry) => entry.productId));
  if (replacementId) ids.add(replacementId);
  const refs = [...ids].map((id) => db.collection("products").doc(id));
  const snapshots = await tx.getAll(...refs);
  const products = new Map(snapshots.map((snap) => [snap.id, snap.data()]));
  const deltas = new Map();

  for (const { productId, revision, quantity } of allocations) {
    const product = products.get(productId);
    if (product?.userId !== userId || product.stockRevision !== revision) {
      throw stockAdjustmentError("Produk terkait sudah dihapus, dibuat ulang, atau stoknya pernah disetel manual.");
    }
    deltas.set(productId, (deltas.get(productId) || 0) - quantity);
  }
  if (replacementId) {
    deltas.set(replacementId, (deltas.get(replacementId) || 0) + replacement.qty);
  }

  let stockAllocation;
  const updatedAt = new Date().toISOString();
  for (const ref of refs) {
    const product = products.get(ref.id);
    const delta = deltas.get(ref.id);
    if (product && product.userId !== userId) throw stockAdjustmentError("Produk tujuan untuk koreksi stok tidak tersedia.");
    // Produk baru hanya mungkin muncul sebagai tujuan pindah item, setelah sumber lama diverifikasi.
    const current = Number(product?.stok ?? 0);
    if (!Number.isFinite(current) || current < 0) {
      throw stockAdjustmentError("Stok produk terkait tidak valid dan perlu diperiksa di Daftar Produk.");
    }
    const next = current + delta;
    const tolerance = (Math.abs(current) + Math.abs(delta)) * Number.EPSILON * 4;
    if (!Number.isFinite(next) || next < -tolerance) {
      throw stockAdjustmentError("Stok yang tersedia tidak cukup untuk membatalkan jumlah pada nota.");
    }
    const stok = Math.max(0, next);
    const revision = product?.stockRevision || randomUUID();
    if (product) {
      tx.update(ref, { stok, stockRevision: revision, updatedAt });
    } else {
      tx.create(ref, {
        ...buildProductPayload(userId, {
          itemName: replacement.itemName,
          hargaBeli: replacement.hargaBeliBersih,
          hargaJual: replacement.hargaJualSatuan,
          kategori: replacement.kategori,
          satuanKemasan: replacement.satuanKemasan,
          isiPerSatuan: replacement.isiPerSatuan,
          lastSupplier: receipt.supplierName,
          stok,
        }),
        stockRevision: revision,
      });
    }
    if (ref.id === replacementId) {
      stockAllocation = { productId: ref.id, quantity: replacement.qty, revision };
    }
  }
  return { stockAllocation, stockAdjustmentSkipped: false };
}

// ID eksplisit hanya untuk mengedit produk yang sudah ada dan dimiliki pengguna.
async function upsertProduct(userId, data) {
  assertObject(data, "Produk");
  const explicitId = data.id;
  if (explicitId !== undefined && !isDocumentId(explicitId)) throw new WriteValidationError("ID produk tidak valid.");
  const id = explicitId ?? productIdFromName(userId, data.itemName);
  const ref = db.collection("products").doc(id);
  const result = await db.runTransaction(async (tx) => {
    const previous = ownedProductData(await tx.get(ref), userId);
    if (explicitId && !previous) throw Object.assign(new Error(NOT_FOUND_MSG("Produk", id)), { status: 404 });
    const payload = buildProductPayload(userId, data, previous);
    if (previous && payload.stok !== Number(previous.stok ?? 0)) payload.stockRevision = randomUUID();
    tx.set(ref, payload);
    return { id, ...payload };
  });
  sseService.broadcast(userId);
  return result;
}

// List semua produk milik userId.
async function getAllProducts(userId) {
  const snap = await db.collection("products").where("userId", "==", userId).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

function attachLatestInvoicePrices(userId, products, receipts) {
  const productIds = new Set(products.map((product) => product.id));
  const latest = new Map();
  const ordered = [...receipts].sort((a, b) =>
    String(b.date ?? "").localeCompare(String(a.date ?? "")) ||
    String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")) || b.id.localeCompare(a.id)
  );
  for (const receipt of ordered) {
    if (receipt.userId !== userId || receipt.status !== "Terverifikasi" || receipt.isSynthetic === true ||
      typeof receipt.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(receipt.date)) continue;
    const items = Array.isArray(receipt.items) ? receipt.items : [];
    for (let index = items.length - 1; index >= 0; index -= 1) {
      const item = items[index];
      if (!item || item.stockSynced === false) continue;
      // Nota lama memakai ID katalog yang dibentuk dari nama persis, tanpa pencocokan fuzzy.
      const slug = slugify(item.itemName);
      const productId = item.stockAllocation?.productId || (slug && `${userId}_${slug}`);
      if (!productIds.has(productId) || latest.has(productId)) continue;
      const packageSize = Number(item.isiPerSatuan ?? 1);
      const rawPrice = item.hargaBeli;
      const price = Math.round(rawPrice * packageSize * 100) / 100;
      if (!Number.isSafeInteger(packageSize) || packageSize < 1 || !Number.isFinite(rawPrice) || rawPrice < 0 || !Number.isFinite(price)) {
        latest.set(productId, null);
        continue;
      }
      latest.set(productId, {
        price,
        unit: packageSize === 1 ? "pcs" : item.satuanKemasan || "kemasan",
        packageSize,
        netUnitPrice: Number.isFinite(item.hargaBeliBersih) && item.hargaBeliBersih >= 0 ? item.hargaBeliBersih : null,
        receiptId: receipt.id,
        date: receipt.date,
        supplierName: receipt.supplierName || "",
      });
    }
  }
  return products.map((product) => ({ ...product, invoicePrice: latest.get(product.id) ?? null }));
}

async function getProductsWithInvoicePrices(userId) {
  const [products, receipts] = await Promise.all([
    getAllProducts(userId),
    getAllVerifiedReceipts(userId, { fields: ["userId", "status", "isSynthetic", "date", "createdAt", "supplierName", "items"] }),
  ]);
  return attachLatestInvoicePrices(userId, products, receipts);
}

async function getMarketplacePrices(userId, productId) {
  if (!isDocumentId(productId)) throw new WriteValidationError("ID produk tidak valid.");
  const product = await db.collection("products").doc(productId).get();
  if (!product.exists || product.data().userId !== userId) {
    throw Object.assign(new Error("Produk tidak ditemukan."), { status: 404 });
  }
  const snapshot = await db.collection("marketplace_prices")
    .where("userId", "==", userId).where("productId", "==", productId).get();
  const mode = process.env.MARKETPLACE_SOURCE === 'sample' ? 'sample' : 'live';
  return snapshot.docs.filter(doc => {
    const row = doc.data();
    return (row.source || 'live') === mode && (!row.searchKeyword || row.searchKeyword === product.data().itemName);
  }).map((doc) => {
    const listing = doc.data();
    return {
      id: doc.id,
      platform: typeof listing.platform === "string" ? listing.platform.toLowerCase() : null,
      namaProduk: listing.namaProduk,
      namaToko: listing.namaToko,
      kotaToko: listing.kotaToko ?? null,
      harga: listing.harga,
      hargaAsli: listing.hargaAsli ?? null,
      isiPerKemasan: listing.isiPerKemasan,
      satuanKemasan: listing.satuanKemasan,
      statusIsi: listing.statusIsi,
      statusHarga: listing.statusHarga,
      statusProduk: listing.statusProduk,
      source: listing.source || 'live',
      entryMethod: listing.entryMethod,
      observedAt: listing.observedAt,
      url: listing.url,
      rating: listing.rating,
      terjual: listing.terjual,
      terjualTeks: listing.terjualTeks ?? null,
      scrapedAt: listing.scrapedAt,
    };
  });
}

// Hapus dokumen produk, dengan ownership check (stok yang sudah tercatat di nota/log lama TIDAK ikut terhapus).
async function deleteProduct(userId, productId) {
  if (!isDocumentId(productId)) throw new WriteValidationError("ID produk tidak valid.");
  const ref = db.collection("products").doc(productId);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().userId !== userId) {
      throw new Error(NOT_FOUND_MSG("Produk", productId));
    }
    tx.delete(ref);
  });
  sseService.broadcast(userId);
  return { id: productId };
}

// Toggle status kadaluarsa produk (badge UI), dengan ownership check.
async function setProductExpired(userId, productId, isExpired = true) {
  if (!isDocumentId(productId)) throw new WriteValidationError("ID produk tidak valid.");
  const ref = db.collection("products").doc(productId);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().userId !== userId) {
      throw new Error(NOT_FOUND_MSG("Produk", productId));
    }
    tx.update(ref, { isExpired, updatedAt: new Date().toISOString() });
  });
  sseService.broadcast(userId);
  return true;
}

// Simpan biaya operasional/pendapatan lain sebulan; id dokumen diprefix userId supaya tidak tabrakan antar user.
async function setOperationalExpense(userId, data) {
  assertObject(data, "Biaya operasional");
  if (data.monthYear !== undefined) assertMonth(data.monthYear);
  if (data.biayaOperasional !== undefined) assertNumber(data.biayaOperasional, "Biaya operasional");
  if (data.pendapatanLain !== undefined) assertNumber(data.pendapatanLain, "Pendapatan lain");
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
  assertObject(data, "Catatan kadaluarsa");
  if (!isDocumentId(productId)) throw new WriteValidationError("ID produk tidak valid.");
  const quantity = assertNumber(data.quantity, "Jumlah kadaluarsa");
  if (quantity <= 0) throw new WriteValidationError("Jumlah kadaluarsa harus lebih dari 0.");
  const date = data.date === undefined ? new Date().toISOString().slice(0, 10) : data.date;
  assertDate(date);
  const productRef = db.collection("products").doc(productId);
  const logRef = db.collection("expired_logs").doc();
  const result = await db.runTransaction(async (tx) => {
    const product = ownedProductData(await tx.get(productRef), userId);
    if (!product) throw Object.assign(new Error(NOT_FOUND_MSG("Produk", productId)), { status: 404 });

    const currentStock = assertNumber(product.stok ?? 0, "Stok tersedia");
    if (quantity > currentStock) {
      throw new WriteValidationError(`Jumlah kadaluarsa (${quantity}) melebihi stok tersedia (${currentStock}).`);
    }
    const payload = createExpiredLogSchema({
      userId,
      productId,
      itemName: product.itemName,
      quantity,
      hargaBeliSatuan: assertNumber(product.hargaBeli ?? 0, "Harga beli produk"),
      date,
    });
    assertNumber(payload.totalRugi, "Total kerugian");
    const stokTersisa = currentStock - quantity;
    tx.create(logRef, payload);
    tx.update(productRef, { stok: stokTersisa, updatedAt: new Date().toISOString() });
    return { id: logRef.id, ...payload, stokTersisa };
  });
  sseService.broadcast(userId);
  return result;
}

// Hapus satu catatan kadaluarsa + kembalikan stok produk terkait.
async function deleteExpiredLog(userId, logId) {
  if (!isDocumentId(logId)) throw new WriteValidationError("ID dokumen tidak valid.");
  const logRef = db.collection("expired_logs").doc(logId);
  const result = await db.runTransaction(async (tx) => {
    const logSnap = await tx.get(logRef);
    const log = logSnap.data();
    if (!log || log.userId !== userId) {
      throw Object.assign(new Error(NOT_FOUND_MSG("Catatan kadaluarsa", logId)), { status: 404 });
    }

    let stockRestored = false;
    if (isDocumentId(log.productId)) {
      const productRef = db.collection("products").doc(log.productId);
      const productSnap = await tx.get(productRef);
      const product = productSnap.data();
      // ID produk dari slug bisa dipakai lagi setelah produk lama dihapus.
      const recreated = productSnap.createTime && logSnap.createTime && productSnap.createTime > logSnap.createTime;
      const quantity = Number(log.quantity);
      const currentStock = Number(product?.stok ?? 0);
      const restoredStock = currentStock + quantity;
      if (!recreated && product?.userId === userId && quantity > 0 && currentStock >= 0 && Number.isFinite(restoredStock)) {
        tx.update(productRef, { stok: restoredStock, updatedAt: new Date().toISOString() });
        stockRestored = true;
      }
    }
    tx.delete(logRef);
    return { id: logId, stockRestored };
  });
  sseService.broadcast(userId);
  return result;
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
  const query = db
    .collection("receipts")
    .where("userId", "==", userId)
    .where("status", "==", "Terverifikasi");
  const snap = await (options.fields ? query.select(...options.fields) : query).get();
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
  getProductsWithInvoicePrices, getMarketplacePrices, attachLatestInvoicePrices,
  setOperationalExpense, getAllOperationalExpenses,
  addExpiredLog, deleteExpiredLog, getExpiredLogsByMonth, getAllExpiredLogs,
  getVerifiedReceiptsByMonth, getAllVerifiedReceipts, getOperationalExpenseByMonth,
};
