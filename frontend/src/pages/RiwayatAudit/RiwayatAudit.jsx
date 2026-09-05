// Halaman Riwayat Audit (9 kartu ringkasan + tabel nota bulan terpilih). Terhubung ke: services/auditService.js, SummaryCard.jsx, ManualEntryModal.jsx, context/MonthContext.jsx
import { useEffect, useState } from 'react';
import Card from '../../components/Card';
import Toast from '../../components/Toast/Toast';
import LoadingOverlay from '../../components/LoadingOverlay/LoadingOverlay';
import ReceiptHistoryTable from '../../components/ReceiptHistoryTable/ReceiptHistoryTable';
import AuditPanelModal from '../../components/Modal/AuditPanelModal';
import SummaryCard from './SummaryCard';
import ManualEntryModal from './ManualEntryModal';
import StatusFilterDropdown from './StatusFilterDropdown';
import MonthPicker from '../../components/MonthPicker/MonthPicker';
import { getMonthlyAudit, setOperationalExpense, getAllReceipts } from '../../services/auditService';
import { onDataChanged } from '../../services/liveSync';
import { useMonth } from '../../context/MonthContext';
import { getMonthLabel } from '../../utils/month';
import './RiwayatAudit.css';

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

export default function RiwayatAudit() {
  const { yearMonth } = useMonth();
  const [cards, setCards] = useState(null);
  const [receipts, setReceipts] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [showBiayaModal, setShowBiayaModal] = useState(false);
  const [showPendapatanModal, setShowPendapatanModal] = useState(false);
  const [isSavingExpense, setIsSavingExpense] = useState(false);
  const [auditPanelReceipt, setAuditPanelReceipt] = useState(null);
  // Filter status tabel nota: 'all' | 'Terverifikasi' | 'Draft'. Hanya memengaruhi tabel di bawah;
  // 9 kartu ringkasan tetap dihitung backend dari nota Terverifikasi saja.
  const [statusFilter, setStatusFilter] = useState('all');
  const isMobile = useIsMobile(768);

  const showToast = (type, message) => setToast({ type, message });

  const monthLabel = getMonthLabel(yearMonth);
  // Label kartu ikut bulan yang dipilih user: nama bulan spesifik (mis. "April 2026"), atau "Seluruh Periode".
  const periodLabel = yearMonth === 'all' ? 'Seluruh Periode' : monthLabel;

  useEffect(() => {
    const fetchData = async () => {
      try {
        setIsLoading(true);
        const [auditData, allReceipts] = await Promise.all([
          getMonthlyAudit(yearMonth),
          getAllReceipts(),
        ]);
        setCards(auditData.cards);
        setReceipts(allReceipts);
      } catch {
        showToast('error', 'Gagal memuat data Riwayat Audit. Silakan coba lagi.');
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();

    // Auto-refresh saat ada perubahan data dari device/tab lain pada akun yang sama (NF-03).
    return onDataChanged(fetchData);
  }, [yearMonth]);

  // Tabel nota tampilkan kedua status (Draft/Terverifikasi). 9 kartu tetap hanya menghitung yang Terverifikasi (backend).
  // yearMonth === 'all' -> tidak difilter per bulan.
  const receiptsBulanIni = receipts
    .filter((r) => yearMonth === 'all' || r.date?.startsWith(yearMonth))
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  const jumlahTerverifikasi = receiptsBulanIni.filter((r) => r.status === 'Terverifikasi').length;
  const jumlahDraft = receiptsBulanIni.length - jumlahTerverifikasi;

  const filteredReceipts = receiptsBulanIni.filter((r) => {
    if (statusFilter === 'Terverifikasi') return r.status === 'Terverifikasi';
    if (statusFilter === 'Draft') return r.status !== 'Terverifikasi';
    return true;
  });

  const STATUS_LABEL = {
    all: 'Semua Status',
    Terverifikasi: 'Terverifikasi',
    Draft: 'Belum Diverifikasi',
  };

  const emptyMessage =
    statusFilter === 'all'
      ? `Belum ada nota pada periode ${monthLabel}.`
      : `Tidak ada nota berstatus "${STATUS_LABEL[statusFilter]}" pada periode ${monthLabel}.`;

  const handleConfirmBiaya = async (biayaOperasional) => {
    setIsSavingExpense(true);
    try {
      await setOperationalExpense({
        monthYear: yearMonth,
        biayaOperasional,
        pendapatanLain: cards?.pendapatanLain ?? 0,
      });
      const auditData = await getMonthlyAudit(yearMonth);
      setCards(auditData.cards);
      setShowBiayaModal(false);
      showToast('success', 'Biaya operasional berhasil disimpan.');
    } catch {
      showToast('error', 'Gagal menyimpan biaya operasional. Silakan coba lagi.');
    } finally {
      setIsSavingExpense(false);
    }
  };

  const handleConfirmPendapatan = async (pendapatanLain) => {
    setIsSavingExpense(true);
    try {
      await setOperationalExpense({
        monthYear: yearMonth,
        biayaOperasional: cards?.biayaOperasional ?? 0,
        pendapatanLain,
      });
      const auditData = await getMonthlyAudit(yearMonth);
      setCards(auditData.cards);
      setShowPendapatanModal(false);
      showToast('success', 'Pendapatan lain berhasil disimpan.');
    } catch {
      showToast('error', 'Gagal menyimpan pendapatan lain. Silakan coba lagi.');
    } finally {
      setIsSavingExpense(false);
    }
  };

  return (
    <div className="ra-page">
      <div className="ra-header">
        <h1 style={{ fontSize: '32px', fontWeight: 700, margin: 0 }}>Riwayat Audit</h1>
        <MonthPicker />
      </div>

      {isLoading && <LoadingOverlay message="Memuat data audit..." />}

      {!isLoading && cards && (
        <>
          <div className="ra-cards-grid">
            <SummaryCard
              label="HPP"
              value={formatRupiah(cards.totalNotaBulanIni)}
              infoTooltip={`Pada sistem ini, nilai HPP disamakan dengan Total Belanja Nota ${periodLabel} karena ` +
                'sistem tidak mencatat persediaan awal dan akhir secara terpisah serta bukan merupakan aplikasi kasir (point of sale).'}
            />
            <SummaryCard
              label={`Jumlah Nota ${periodLabel}`}
              value={cards.jumlahNota}
            />
            <SummaryCard label="Laba Bersih" value={formatRupiah(cards.labaBersih)} />
            <SummaryCard label="Laba Kotor" value={formatRupiah(cards.labaKotor)} />
            <SummaryCard label="Laba Operasional" value={formatRupiah(cards.labaOperasional)} />
            {/* Mode "Tampilkan Semua": Biaya Operasional/Pendapatan Lain jadi agregat, tidak bisa diedit. */}
            <SummaryCard
              label={`Biaya Operasional ${periodLabel}`}
              value={formatRupiah(cards.biayaOperasional)}
              editable={yearMonth !== 'all'}
              onClick={yearMonth !== 'all' ? () => setShowBiayaModal(true) : undefined}
            />
            <SummaryCard
              label={`Pendapatan Lain ${periodLabel}`}
              value={formatRupiah(cards.pendapatanLain)}
              editable={yearMonth !== 'all'}
              onClick={yearMonth !== 'all' ? () => setShowPendapatanModal(true) : undefined}
            />
            <SummaryCard label="Rata-Rata Margin" value={`${Number(cards.rataRataMargin || 0).toFixed(1)}%`} />
          </div>

          <Card style={{ padding: isMobile ? '16px' : '24px' }}>
            <ReceiptHistoryTable
              receipts={filteredReceipts}
              emptyMessage={emptyMessage}
              onLihat={setAuditPanelReceipt}
              headerAction={
                <StatusFilterDropdown
                  value={statusFilter}
                  onChange={setStatusFilter}
                  counts={{
                    all: receiptsBulanIni.length,
                    Terverifikasi: jumlahTerverifikasi,
                    Draft: jumlahDraft,
                  }}
                />
              }
            />
          </Card>
        </>
      )}

      {showBiayaModal && (
        <ManualEntryModal
          title="Masukkan Biaya Operasional"
          periodLabel={monthLabel}
          description="Pengeluaran rutin bulanan agar warung tetap berjalan (di luar modal belanja barang)."
          example="Listrik, air, sewa tempat, iuran keamanan, dan bensin."
          fieldLabel="Biaya Operasional (Rp)"
          initialValue={cards?.biayaOperasional ?? 0}
          onClose={() => setShowBiayaModal(false)}
          onConfirm={handleConfirmBiaya}
          isSaving={isSavingExpense}
        />
      )}

      {showPendapatanModal && (
        <ManualEntryModal
          title="Masukkan Pendapatan Lain"
          periodLabel={monthLabel}
          description="Pemasukan tambahan di luar hasil penjualan utama sembako. Jika tidak ada, cukup isi 0."
          example="Hasil sewa teras depan warung, komisi titipan jajanan, atau penjualan kardus bekas."
          fieldLabel="Biaya Pendapatan Lain (Rp)"
          initialValue={cards?.pendapatanLain ?? 0}
          onClose={() => setShowPendapatanModal(false)}
          onConfirm={handleConfirmPendapatan}
          isSaving={isSavingExpense}
        />
      )}

      {auditPanelReceipt && (
        <AuditPanelModal receipt={auditPanelReceipt} onClose={() => setAuditPanelReceipt(null)} />
      )}

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
