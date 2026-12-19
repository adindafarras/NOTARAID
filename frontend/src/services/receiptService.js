// Semua panggilan API alur Scan Nota & Verifikasi (perhitungan tetap di backend). Terhubung ke: services/api.js, pages/ScanNota/ScanNota.jsx
import api from './api';

export async function runOcr(file) {
  const formData = new FormData();
  formData.append('image', file);
  const res = await api.post('/ocr', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 130000,
  });
  return res.data;
}

// Bikin nota + isi semua item hasil OCR sekaligus. imageUrls mendukung multi-halaman (termasuk PDF terkonversi).
export async function createReceipt({
  date,
  supplierName,
  imageUrl,
  imageUrls,
  items,
  ocrEngine = null,
  ocrConfidenceAvg = null,
  ocrRawText = '',
}) {
  const normalizedUrls =
    Array.isArray(imageUrls) && imageUrls.length > 0
      ? imageUrls
      : imageUrl
        ? [imageUrl]
        : [];
  const res = await api.post('/receipts', {
    date,
    supplierName,
    imageUrls: normalizedUrls,
    items,
    ocrEngine,
    ocrConfidenceAvg,
    ocrRawText,
    status: 'Draft',
  });
  return res.data.data;
}

// Tambah satu foto halaman lanjutan ke nota yang sudah ada (nota 2+ halaman).
export async function addReceiptImage(receiptId, imageUrl) {
  const res = await api.patch(`/receipts/${receiptId}/images`, { imageUrl });
  return res.data.data;
}

export async function addItemToReceipt(receiptId, item) {
  const res = await api.post(`/receipts/${receiptId}/items`, item);
  return res.data.data;
}

export async function getReceipt(receiptId) {
  const res = await api.get(`/receipts/${receiptId}`);
  return res.data.data;
}

// Hapus seluruh nota (beda dari deleteReceiptItem yang cuma hapus satu baris).
export async function deleteReceipt(receiptId, { skipStockAdjustment = false } = {}) {
  const res = await api.delete(`/receipts/${receiptId}`, { params: { skipStockAdjustment: skipStockAdjustment || undefined } });
  return res.data.data;
}

export async function updateItemMargin(receiptId, itemIndex, markupPercent, meta = {}) {
  const res = await api.patch(`/receipts/${receiptId}/items/${itemIndex}/margin`, {
    markupPercent,
    ...(meta.marginRekomendasi !== undefined ? { marginRekomendasi: meta.marginRekomendasi } : {}),
    ...(meta.sumberMargin ? { sumberMargin: meta.sumberMargin } : {}),
  });
  return res.data.data;
}

export async function updateReceiptItem(receiptId, itemIndex, itemData, { skipStockAdjustment = false } = {}) {
  const res = await api.patch(`/receipts/${receiptId}/items/${itemIndex}`, itemData, {
    params: { skipStockAdjustment: skipStockAdjustment || undefined },
  });
  return res.data.data;
}

export async function deleteReceiptItem(receiptId, itemIndex, { skipStockAdjustment = false } = {}) {
  const res = await api.delete(`/receipts/${receiptId}/items/${itemIndex}`, {
    params: { skipStockAdjustment: skipStockAdjustment || undefined },
  });
  return res.data.data;
}

export async function updateAllItemsMargin(receiptId, markupPercent) {
  const res = await api.patch(`/receipts/${receiptId}/margin`, { markupPercent });
  return res.data.data;
}

export async function updateReceiptDate(receiptId, date) {
  const res = await api.patch(`/receipts/${receiptId}/date`, { date });
  return res.data.data;
}

export async function updateReceiptSupplier(receiptId, supplierName) {
  const res = await api.patch(`/receipts/${receiptId}/supplier`, { supplierName });
  return res.data.data;
}

export async function finalizeReceipt(receiptId) {
  const res = await api.patch(`/receipts/${receiptId}/verify`);
  return res.data.data;
}

// Simpan sebagai Draf: validasi longgar, status tidak diubah.
export async function saveDraftReceipt(receiptId) {
  const res = await api.patch(`/receipts/${receiptId}/save-draft`);
  return res.data.data;
}
