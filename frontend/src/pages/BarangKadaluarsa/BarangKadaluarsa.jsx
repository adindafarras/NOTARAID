// Halaman Daftar Barang Kadaluarsa. Terhubung ke: services/productService.js, context/MonthContext.jsx
import { useEffect, useState } from 'react';
import Card from '../../components/Card';
import Toast from '../../components/Toast/Toast';
import LoadingOverlay from '../../components/LoadingOverlay/LoadingOverlay';
import MonthPicker from '../../components/MonthPicker/MonthPicker';
import ConfirmModal from '../../components/Modal/ConfirmModal';
import searchIcon from '../../assets/search.svg';
import xIcon from '../../assets/x-red.svg';
import { getExpiredLogs, deleteExpiredLog } from '../../services/productService';
import { onDataChanged } from '../../services/liveSync';
import { useMonth } from '../../context/MonthContext';
import { getMonthLabel } from '../../utils/month';
import './BarangKadaluarsa.css';

function useIsMobile(breakpoint = 768) {
  const [isMobile, setIsMobile] = useState(window.innerWidth <= breakpoint);
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= breakpoint);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [breakpoint]);
  return isMobile;
}

function formatRupiah(value) {
  return `Rp. ${Math.round(Number(value || 0)).toLocaleString('id-ID')}`;
}

export default function BarangKadaluarsa() {
  const { yearMonth } = useMonth();
  const [logs, setLogs] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const isMobile = useIsMobile(768);

  const monthLabel = getMonthLabel(yearMonth);

  const loadLogs = async () => {
    try {
      setIsLoading(true);
      const data = await getExpiredLogs(yearMonth);
      data.sort((a, b) => (a.date < b.date ? 1 : -1));
      setLogs(data);
    } catch {
      setToast({ type: 'error', message: 'Gagal memuat daftar barang kadaluarsa. Silakan coba lagi.' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const fetchInitial = async () => {
      try {
        setIsLoading(true);
        const data = await getExpiredLogs(yearMonth);
        data.sort((a, b) => (a.date < b.date ? 1 : -1));
        setLogs(data);
      } catch {
        setToast({ type: 'error', message: 'Gagal memuat daftar barang kadaluarsa. Silakan coba lagi.' });
      } finally {
        setIsLoading(false);
      }
    };
    fetchInitial();

    // Auto-refresh saat ada perubahan data dari device/tab lain pada akun yang sama (NF-03).
    return onDataChanged(loadLogs);
  }, [yearMonth]);

  const filtered = logs.filter((l) =>
    l.itemName?.toLowerCase().includes(search.toLowerCase())
  );

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deleteExpiredLog(deleteTarget.id);
      await loadLogs();
      setDeleteTarget(null);
      setToast({ type: 'success', message: 'Catatan kadaluarsa berhasil dihapus. Stok produk sudah dikembalikan.' });
    } catch {
      setToast({ type: 'error', message: 'Gagal menghapus catatan kadaluarsa. Silakan coba lagi.' });
    } finally {
      setIsDeleting(false);
    }
  };

  // Pakai `logs` (semua item bulan ini), bukan `filtered` — banner harus tetap cocok dengan kartu Dashboard.
  const totalKerugian = logs.reduce((sum, l) => sum + (Number(l.totalRugi) || 0), 0);

  return (
    <div className="bk-page">
      <div className="bk-header">
        <h1 style={{ fontSize: '32px', fontWeight: 700, margin: 0 }}>Daftar Barang Kadaluarsa</h1>
        <MonthPicker />
      </div>

      <div className="bk-search-wrapper">
        <img src={searchIcon} alt="" className="bk-search-icon" />
        <input
          type="text"
          className="bk-search-input"
          placeholder="Cari Produk"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {isLoading && <LoadingOverlay message="Memuat barang kadaluarsa..." />}

      <div className="bk-total-banner">
        <span style={{ fontSize: '14px', fontWeight: 600, color: '#4D4D4D' }}>
          Total Kerugian &middot; {monthLabel}
        </span>
        <span style={{ fontSize: '18px', fontWeight: 700 }}>{formatRupiah(totalKerugian)}</span>
      </div>

      <Card style={{ padding: isMobile ? '16px' : '24px' }}>
        {!isLoading && !isMobile && (
          <div className="bk-table-wrapper">
            <table className="bk-table">
              <thead>
                <tr>
                  <th>Nama Produk</th>
                  <th>Harga Beli</th>
                  <th className="bk-col-center">Jumlah Kadaluarsa</th>
                  <th>Total Kerugian</th>
                  <th>Tanggal</th>
                  <th className="bk-col-center">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={6} className="bk-empty">
                      {logs.length === 0
                        ? `Belum ada barang kadaluarsa pada periode ${monthLabel}.`
                        : 'Produk tidak ditemukan.'}
                    </td>
                  </tr>
                )}
                {filtered.map((l) => (
                  <tr key={l.id} className="bk-row">
                    <td>{l.itemName}</td>
                    <td>{formatRupiah(l.hargaBeliSatuan)}</td>
                    <td className="bk-col-center">{l.quantity}</td>
                    <td>{formatRupiah(l.totalRugi)}</td>
                    <td>{l.date}</td>
                    <td className="bk-col-center">
                      <button
                        type="button"
                        className="bk-delete-btn"
                        onClick={() => setDeleteTarget(l)}
                        aria-label={`Hapus catatan kadaluarsa ${l.itemName}`}
                      >
                        <img src={xIcon} alt="" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!isLoading && isMobile && filtered.length === 0 && (
          <div className="bk-empty">
            {logs.length === 0
              ? `Belum ada barang kadaluarsa pada periode ${monthLabel}.`
              : 'Produk tidak ditemukan.'}
          </div>
        )}

        {!isLoading && isMobile && filtered.length > 0 && (
          <div className="bk-card-list">
            {filtered.map((l) => (
              <div key={l.id} className="bk-expired-card">
                <div className="bk-expired-card-header">
                  <strong>{l.itemName}</strong>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className="bk-date-badge">{l.date}</span>
                    <button
                      type="button"
                      className="bk-delete-btn"
                      onClick={() => setDeleteTarget(l)}
                      aria-label={`Hapus catatan kadaluarsa ${l.itemName}`}
                    >
                      <img src={xIcon} alt="" />
                    </button>
                  </div>
                </div>
                <div className="bk-expired-card-row">
                  <span>Harga Beli</span>
                  <span>{formatRupiah(l.hargaBeliSatuan)}</span>
                </div>
                <div className="bk-expired-card-row">
                  <span>Jumlah Kadaluarsa</span>
                  <span>{l.quantity}</span>
                </div>
                <div className="bk-expired-card-row">
                  <span>Total Kerugian</span>
                  <span>{formatRupiah(l.totalRugi)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <ConfirmModal
        isOpen={!!deleteTarget}
        title="Hapus Catatan Kadaluarsa?"
        message={
          deleteTarget
            ? `Catatan "${deleteTarget.itemName}" (${deleteTarget.quantity} unit) akan dihapus permanen, dan stok produk ini akan dikembalikan sebanyak ${deleteTarget.quantity} unit.`
            : ''
        }
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        confirmLabel="Ya, Hapus"
        isLoading={isDeleting}
      />

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
