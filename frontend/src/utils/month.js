// Opsi bulan bersama untuk MonthPicker (Riwayat Audit, Daftar Barang Kadaluarsa, dll). Rentang dihitung
// dinamis dari bulan nota TERLAMA milik akun (lihat MonthContext) sampai bulan berjalan, supaya user selalu
// bisa memilih sampai ke bulan paling awal datanya, bukan dibatasi jendela tetap.
export function generateMonthOptions(fromYearMonth) {
  const now = new Date();
  const from = fromYearMonth
    ? (() => {
        const [y, m] = fromYearMonth.split('-').map(Number);
        return new Date(y, m - 1, 1);
      })()
    : new Date(now.getFullYear(), now.getMonth() - 11, 1); // fallback 12 bulan terakhir selagi rentang asli belum diketahui

  const months = [];
  let cursor = new Date(now.getFullYear(), now.getMonth(), 1);
  while (cursor >= from) {
    const value = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
    const label = cursor.toLocaleString('id-ID', { month: 'long', year: 'numeric' });
    months.push({ value, label });
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1);
  }
  return months;
}

// Sentinel "Tampilkan Semua" dikirim ke backend (yearMonth === 'all') untuk agregasi semua periode.
export const ALL_MONTHS_VALUE = 'all';
export const ALL_MONTHS_LABEL = 'Seluruh Periode';

// "2026-07" -> "Juli 2026". 'all' -> "Seluruh Periode". Dihitung langsung dari string (bukan lookup ke
// daftar opsi dropdown) supaya tetap benar walau bulan itu di luar rentang dropdown saat ini.
export function getMonthLabel(yearMonth) {
  if (yearMonth === ALL_MONTHS_VALUE) return ALL_MONTHS_LABEL;
  const [y, m] = String(yearMonth).split('-').map(Number);
  if (!y || !m) return yearMonth;
  return new Date(y, m - 1, 1).toLocaleString('id-ID', { month: 'long', year: 'numeric' });
}
