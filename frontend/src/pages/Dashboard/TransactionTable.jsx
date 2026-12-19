// Kartu "Riwayat Nota Transaksi" (5 nota terbaru pada bulan/periode terpilih) di Dashboard. Ikut MonthPicker
// di header halaman (Dashboard.jsx), sama seperti SummaryCards & ProfitChart. Terhubung ke:
// components/ReceiptHistoryTable, services/auditService.js, context/MonthContext.js
import { useEffect, useState } from 'react';
import ReceiptHistoryTable from '../../components/ReceiptHistoryTable/ReceiptHistoryTable';
import AuditPanelModal from '../../components/Modal/AuditPanelModal';
import { getAllReceipts } from '../../services/auditService';
import { useMonth } from '../../context/MonthContext';
import { getMonthLabel } from '../../utils/month';

function TransactionTable() {
  const { yearMonth } = useMonth();
  const [receipts, setReceipts] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [auditPanelReceipt, setAuditPanelReceipt] = useState(null);

  useEffect(() => {
    const fetchLatestReceipts = async () => {
      try {
        setIsLoading(true);
        // Tampilkan 5 nota terbaru pada periode terpilih, apa pun statusnya (Draft/Terverifikasi) — badge &
        // tombol Edit membedakan. yearMonth === 'all' -> tidak difilter per bulan (sama seperti Riwayat Audit).
        const all = await getAllReceipts();
        const latest5 = all
          .filter((r) => yearMonth === 'all' || r.date?.startsWith(yearMonth))
          .sort((a, b) => (a.date < b.date ? 1 : -1))
          .slice(0, 5);
        setReceipts(latest5);
        setError(null);
      } catch (err) {
        console.error('Gagal mengambil riwayat nota transaksi:', err.response?.status || err.code);
        setError('Gagal memuat riwayat nota transaksi.');
      } finally {
        setIsLoading(false);
      }
    };
    fetchLatestReceipts();
  }, [yearMonth]);

  return (
    <div
      style={{
        width: '100%',
        minHeight: '336px',
        background: '#FFFFFF',
        border: '2px solid #F7D6DD',
        borderRadius: '20px',
        boxShadow: '4px 4px 4px rgba(0,0,0,0.25)',
        padding: '24px',
        boxSizing: 'border-box',
      }}
    >
      {isLoading && (
        <>
          <h2 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 16px' }}>Riwayat Nota Transaksi</h2>
          <div style={{ textAlign: 'center', color: '#999999', padding: '48px 0' }}>Memuat...</div>
        </>
      )}

      {!isLoading && error && (
        <>
          <h2 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 16px' }}>Riwayat Nota Transaksi</h2>
          <div style={{ textAlign: 'center', color: 'red', padding: '48px 0' }}>{error}</div>
        </>
      )}

      {!isLoading && !error && (
        <ReceiptHistoryTable
          receipts={receipts}
          emptyMessage={`Belum ada nota pada periode ${getMonthLabel(yearMonth)}.`}
          onLihat={setAuditPanelReceipt}
          showEdit={false}
        />
      )}

      {auditPanelReceipt && (
        <AuditPanelModal receipt={auditPanelReceipt} onClose={() => setAuditPanelReceipt(null)} />
      )}
    </div>
  );
}

export default TransactionTable;
