// Panggilan API halaman Riwayat Audit. Terhubung ke: services/api.js, backend controllers/expenseController.js
import api from './api';

// Ambil 9 kartu audit finansial sebulan (dihitung penuh di backend).
export async function getMonthlyAudit(yearMonth) {
  const res = await api.get(`/expenses/audit/${yearMonth}`);
  return res.data.data;
}

// Simpan biaya operasional & pendapatan lain. Backend pakai .set() (bukan merge),
// jadi kedua field WAJIB dikirim bersamaan supaya tidak menimpa yang lain jadi 0.
export async function setOperationalExpense({ monthYear, biayaOperasional, pendapatanLain }) {
  const res = await api.post('/expenses', { monthYear, biayaOperasional, pendapatanLain });
  return res.data.data;
}

// Ambil semua nota (semua status/bulan), difilter di frontend.
export async function getAllReceipts() {
  const res = await api.get('/receipts');
  return res.data.data;
}
