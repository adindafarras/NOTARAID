// Panggilan API halaman Daftar Produk. Terhubung ke: services/api.js, backend controllers/productController.js
import api from './api';

export async function getAllProducts({ includeInvoicePrice = false } = {}) {
  const res = await api.get('/products', { params: { includeInvoicePrice: includeInvoicePrice || undefined } });
  return res.data.data;
}

export async function getMarketplacePrices(productId) {
  const res = await api.get(`/products/${encodeURIComponent(productId)}/marketplace-prices`);
  return res.data.data;
}

export async function getMarketplaceJobs(productId, enqueue = false, force = false) {
  const path = `/products/${encodeURIComponent(productId)}/marketplace-jobs`;
  const res = enqueue ? await api.post(path, force ? { force: true } : undefined) : await api.get(path);
  return res.data.data;
}

// id opsional: kalau dikirim (alur Edit Produk), backend update dokumen itu langsung, bukan re-derive via slugify.
export async function upsertProduct({ id, itemName, hargaBeli, hargaJual, stok, kategori }) {
  const res = await api.post('/products', { id, itemName, hargaBeli, hargaJual, stok, kategori });
  return res.data.data;
}

export async function deleteProduct(productId) {
  const res = await api.delete(`/products/${productId}`);
  return res.data;
}

export async function reportExpiredProduct(productId, { quantity, date }) {
  const res = await api.post(`/products/${productId}/expired-log`, { quantity, date });
  return res.data;
}

// Daftar barang kadaluarsa sebulan (bulan disinkron lewat MonthContext).
export async function getExpiredLogs(yearMonth) {
  const res = await api.get(`/products/expired-logs/${yearMonth}`);
  return res.data.data;
}

// Hapus satu catatan kadaluarsa — backend otomatis mengembalikan stok produk terkait.
export async function deleteExpiredLog(logId) {
  const res = await api.delete(`/products/expired-log/${logId}`);
  return res.data;
}
