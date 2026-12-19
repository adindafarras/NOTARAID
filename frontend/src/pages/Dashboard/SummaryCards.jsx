// 4 kartu ringkasan Dashboard (HPP/Potensi Laba/Kerugian Kadaluarsa/Jumlah Nota). Terhubung ke: services/api.js, context/MonthContext.js, components/InfoTooltip/InfoTooltip.jsx
import { useState, useEffect } from 'react';
import api from '../../services/api';
import { onDataChanged } from '../../services/liveSync';
import { useMonth } from '../../context/MonthContext';
import { getMonthLabel } from '../../utils/month';
import InfoTooltip from '../../components/InfoTooltip/InfoTooltip';
import iconHpp from '../../assets/HPP.svg';
import iconProfit from '../../assets/Profit.svg';
import iconDecline from '../../assets/Decline.svg';
import iconNote from '../../assets/Note.svg';

// Math.round di titik tampilan saja — nilai backend presisi penuh, dibulatkan sekali di sini.
function formatRupiah(value) {
  if (value === null || value === undefined) return 'Rp. x.xxx.xxx';
  return `Rp. ${Math.round(Number(value)).toLocaleString('id-ID')}`;
}

function SummaryCards() {
  const { yearMonth } = useMonth();
  const [cards, setCards] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  // Ikut bulan yang dipilih (MonthContext), bukan selalu bulan berjalan, supaya konsisten dengan Riwayat Audit.
  useEffect(() => {
    const fetchAudit = async () => {
      try {
        setIsLoading(true);
        const res = await api.get(`/expenses/audit/${yearMonth}`);
        setCards(res.data.data.cards);
        setError(null);
      } catch (err) {
        console.error('Gagal mengambil ringkasan audit:', err.response?.status || err.code);
        setError('Gagal memuat ringkasan.');
      } finally {
        setIsLoading(false);
      }
    };
    fetchAudit();

    // Auto-refresh saat ada perubahan data dari device/tab lain pada akun yang sama (NF-03).
    return onDataChanged(fetchAudit);
  }, [yearMonth]);

  // Label kartu ikut bulan yang dipilih user: nama bulan spesifik (mis. "April 2026"), atau "Seluruh Periode".
  const periodLabel = yearMonth === 'all' ? 'Seluruh Periode' : getMonthLabel(yearMonth);

  const items = [
    {
      icon: iconHpp,
      label: 'Harga Pokok \n Penjualan',
      value: cards ? formatRupiah(cards.totalNotaBulanIni) : null,
      infoTooltip: `Pada sistem ini, nilai HPP disamakan dengan Total Belanja Nota ${periodLabel} karena sistem ` +
        'tidak mencatat persediaan awal dan akhir secara terpisah serta bukan merupakan aplikasi kasir (point of sale).',
    },
    { icon: iconProfit, label: `Potensi Laba \n ${periodLabel}`, value: cards ? formatRupiah(cards.labaKotor) : null },
    { icon: iconDecline, label: 'Total Kerugian \n Barang Kadaluarsa', value: cards ? formatRupiah(cards.bebanLain) : null },
    { icon: iconNote, label: `Jumlah Nota \n ${periodLabel}`, value: cards ? String(cards.jumlahNota) : null },
  ];

  return (
    <div
      style={{
        width: '100%',
        background: '#FFFFFF',
        border: '2px solid #F7D6DD',
        borderRadius: '20px',
        boxShadow: '4px 4px 4px rgba(0,0,0,0.25)',
        padding: '24px',
        display: 'flex',
        justifyContent: 'space-between',
        gap: '16px',
        flexWrap: 'wrap',
      }}
    >
      {items.map((item, idx) => (
        <div key={idx} style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '143px' }}>
          {item.infoTooltip && (
            <InfoTooltip
              message={item.infoTooltip}
              align="left"
              style={{ position: 'absolute', top: 0, right: 0 }}
            />
          )}
          <img src={item.icon} alt={item.label} style={{ width: '30px', height: '30px' }} />
          <span style={{ fontSize: '16px', color: '#4D4D4D', whiteSpace: 'pre-line' }}>{item.label}</span>
          {isLoading && <span style={{ fontWeight: 700, fontSize: '20px' }}>Memuat...</span>}
          {error && <span style={{ fontWeight: 700, fontSize: '14px', color: 'red' }}>{error}</span>}
          {!isLoading && !error && (
            <span style={{ fontWeight: 700, fontSize: '20px' }}>{item.value ?? '-'}</span>
          )}
        </div>
      ))}
    </div>
  );
}

export default SummaryCards;
