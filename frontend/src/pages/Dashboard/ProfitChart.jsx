// Grafik Potensi Laba (Chart.js) dengan filter drill-down Harian/Mingguan/Tahunan. Bulan/"Semua Periode"
// dipilih lewat MonthPicker di header halaman (Dashboard.jsx) — Harian & Mingguan di-scope ke SATU bulan yang
// dipilih (dinonaktifkan saat "Semua Periode"), Tahunan menurunkan tahunnya dari bulan yang sama (atau lintas
// tahun kalau "Semua Periode"). Terhubung ke: services/api.js, backend controllers/predictController.js,
// context/MonthContext.jsx
import {
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Title,
  Tooltip,
} from 'chart.js';
import { useEffect, useRef, useState } from 'react';
import { Line } from 'react-chartjs-2';
import Modal from '../../components/Modal/Modal';
import { useMonth } from '../../context/MonthContext';
import api from '../../services/api';
import { onDataChanged } from '../../services/liveSync';
import { ALL_MONTHS_VALUE } from '../../utils/month';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler);

const FILTERS = [
  { key: 'daily', label: 'Harian' },
  { key: 'weekly', label: 'Mingguan' },
  { key: 'monthly', label: 'Tahunan' },
];

// Tahunan HANYA valid saat "Semua Periode"; Harian/Mingguan HANYA valid saat bulan spesifik dipilih.
function isTabDisabled(key, isAllPeriods) {
  return key === 'monthly' ? !isAllPeriods : isAllPeriods;
}

function getTabDisabledMessage(key) {
  return key === 'monthly'
    ? 'Tampilan Tahunan hanya tersedia saat memilih "Seluruh Periode".'
    : 'Tampilan Harian/Mingguan hanya tersedia saat memilih bulan tertentu.';
}

function useIsMobile(breakpoint = 768) {
  const [isMobile, setIsMobile] = useState(window.innerWidth <= breakpoint);
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= breakpoint);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [breakpoint]);
  return isMobile;
}

// Nominal penuh, dipakai di tooltip & sumbu Y pada layar lebar.
function formatRupiahFull(value) {
  return `Rp${Math.round(Number(value) || 0).toLocaleString('id-ID')}`;
}

// Bentuk ringkas untuk sumbu Y di mobile: "Rp1.200.000" (11 karakter) memakan
// lebar horizontal yang sangat berharga di layar ~360px dan memaksa area plot
// menyempit. "Rp1,2 jt" menyampaikan informasi yang sama dengan ~8 karakter.
function formatRupiahCompact(value) {
  const n = Math.round(Number(value) || 0);
  const abs = Math.abs(n);
  if (abs >= 1_000_000) {
    return `Rp${(n / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`;
  }
  if (abs >= 1_000) {
    return `Rp${(n / 1_000).toLocaleString('id-ID', { maximumFractionDigits: 0 })} rb`;
  }
  return `Rp${n.toLocaleString('id-ID')}`;
}

// Label sumbu X mode Harian berformat ISO ("2026-01-05"). Di mobile label
// sepanjang itu pasti bertumpuk, jadi dipendekkan jadi "5 Jan".
function formatAxisLabel(raw, isMobile) {
  if (!isMobile || typeof raw !== 'string') return raw;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(raw).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  }
  // Mode Tahunan: "Januari 2026" -> "Jan 26"
  const match = raw.match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (match) return `${match[1].slice(0, 3)} ${match[2].slice(2)}`;
  return raw;
}

function ProfitChart() {
  const { yearMonth } = useMonth();
  const isAllPeriods = yearMonth === ALL_MONTHS_VALUE;
  const [periodType, setPeriodType] = useState('monthly');
  const [chartData, setChartData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isEmpty, setIsEmpty] = useState(false);
  const [predictionAvailable, setPredictionAvailable] = useState(true);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [explanation, setExplanation] = useState(null);
  const [showExplanation, setShowExplanation] = useState(false);
  const isMobile = useIsMobile(768);
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Tahunan HANYA valid saat "Semua Periode" (agregat seluruh histori); Harian/Mingguan HANYA valid saat
  // bulan spesifik dipilih (butuh 1 bulan sebagai scope). Auto-switch ke tab yang valid kalau terjadi mismatch.
  useEffect(() => {
    if (isAllPeriods && periodType !== 'monthly') {
      setPeriodType('monthly');
    } else if (!isAllPeriods && periodType === 'monthly') {
      setPeriodType('weekly');
    }
  }, [isAllPeriods, periodType]);

  useEffect(() => {
    const fetchPrediction = async () => {
      try {
        setIsLoading(true);
        setError(null);
        setIsEmpty(false);
        setPredictionAvailable(true);
        setExplanation(null);

        // n_periods_ahead dikirim tinggi; backend yang membatasi ke max = jumlah periode data aktual.
        const res = await api.get(`/predict/laba?periodType=${periodType}&n_periods_ahead=52&month=${yearMonth}`);
        const { labels, aktualData, prediksiData, explanation: expl, predictionAvailable: predAvail } = res.data.data;

        if (!labels || labels.length === 0) {
          setIsEmpty(true);
          setChartData(null);
          return;
        }

        // n=1: cuma 1 titik Data Aktual, regresi belum bisa dihitung (butuh minimal 2 titik) —
        // dataset "Prediksi Tren" sengaja TIDAK disertakan sama sekali, bukan garis kosong/flat.
        const hasPrediction = predAvail !== false;
        setPredictionAvailable(hasPrediction);
        setExplanation(hasPrediction ? (expl || null) : null);
        setChartData({
          labels,
          datasets: [
            {
              label: 'Data Aktual',
              data: aktualData,
              borderColor: '#F3B4C5',
              backgroundColor: '#F3B4C533',
              borderWidth: 2,
              tension: 0.3,
              spanGaps: false,
              fill: true,
            },
            ...(hasPrediction
              ? [
                  {
                    label: 'Prediksi Tren',
                    data: prediksiData,
                    borderColor: '#E4536B',
                    borderDash: [6, 4],
                    borderWidth: 2,
                    // pointRadius sengaja TIDAK di-set di sini: dataset dibentuk
                    // sekali saat fetch, sedangkan ukuran titik harus ikut
                    // berubah saat layar di-resize. Diatur global lewat
                    // options.elements.point supaya selalu sinkron dengan isMobile.
                    tension: 0.3,
                    fill: false,
                  },
                ]
              : []),
          ],
        });
      } catch (err) {
        console.error('Gagal mengambil data prediksi:', err);
        if (err.response?.data?.message?.includes('minimal 2 periode')) {
          setIsEmpty(true);
        } else {
          setError('Gagal memuat grafik prediksi laba.');
        }
      } finally {
        setIsLoading(false);
      }
    };

    fetchPrediction();

    // Auto-refresh saat ada perubahan data dari device/tab lain pada akun yang sama (NF-03).
    return onDataChanged(fetchPrediction);
  }, [periodType, yearMonth]);

  const activeLabel = FILTERS.find((f) => f.key === periodType)?.label;

  // Sumber label mentah untuk sumbu X — dipakai callback tick di bawah supaya
  // pemendekan label hanya memengaruhi TAMPILAN sumbu, sementara tooltip tetap
  // memakai label asli yang lengkap.
  const rawLabels = chartData?.labels ?? [];

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    // Interaksi berbasis sumbu X: di layar sentuh, menekan di mana pun secara
    // vertikal akan memunculkan tooltip titik terdekat, tanpa harus tepat
    // mengenai titik yang kecil.
    interaction: { mode: 'index', intersect: false },
    layout: { padding: { right: isMobile ? 8 : 0, top: 4 } },
    plugins: {
      legend: {
        position: 'top',
        align: isMobile ? 'start' : 'center',
        labels: {
          boxWidth: isMobile ? 12 : 40,
          boxHeight: isMobile ? 12 : undefined,
          padding: isMobile ? 10 : 16,
          font: { size: isMobile ? 11 : 12 },
          usePointStyle: isMobile,
        },
      },
      tooltip: {
        backgroundColor: '#FFFFFF',
        titleColor: '#993556',
        bodyColor: '#4D4D4D',
        borderColor: '#F3B4C5',
        borderWidth: 1,
        cornerRadius: 8,
        padding: 10,
        displayColors: false,
        titleFont: { weight: 'bold' },
        callbacks: {
          // Judul = tanggal/periode. Daily: ISO -> "5 Januari 2026". Weekly/monthly sudah rapi, pass-through.
          title: (items) => {
            const raw = rawLabels[items[0]?.dataIndex] ?? items[0]?.label ?? '';
            if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
              return new Date(raw).toLocaleDateString('id-ID', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              });
            }
            return raw;
          },
          label: (context) => {
            const value = context.raw;
            if (value === null || value === undefined) return null;
            // Tooltip SELALU menampilkan nominal penuh, termasuk di mobile —
            // hanya label sumbu yang diringkas.
            const formatted = formatRupiahFull(value);
            const isPrediction = context.dataset.label === 'Prediksi Tren';
            return isPrediction
              ? `Perkiraan tren: ${formatted}`
              : `Potensi Laba aktual: ${formatted}`;
          },
        },
      },
    },
    scales: {
      x: {
        grid: { display: !isMobile },
        ticks: {
          // autoSkip + maxTicksLimit mencegah label bertumpuk saat titik data
          // banyak (mis. mode Tahunan lintas 2 tahun = 24 titik).
          autoSkip: true,
          maxTicksLimit: isMobile ? 5 : 12,
          maxRotation: isMobile ? 0 : 45,
          minRotation: 0,
          font: { size: isMobile ? 10 : 12 },
          callback(value) {
            const raw = rawLabels[value] ?? this.getLabelForValue(value);
            return formatAxisLabel(raw, isMobile);
          },
        },
      },
      y: {
        beginAtZero: true,
        ticks: {
          maxTicksLimit: isMobile ? 5 : 8,
          font: { size: isMobile ? 10 : 12 },
          callback: (value) => (isMobile ? formatRupiahCompact(value) : formatRupiahFull(value)),
        },
      },
    },
    elements: {
      point: {
        radius: isMobile ? 0 : 3,
        // Titik disembunyikan di mobile agar garis tidak terlihat penuh noda,
        // tetapi area sentuh tetap besar supaya tooltip mudah dipicu.
        hitRadius: isMobile ? 14 : 8,
        hoverRadius: isMobile ? 4 : 5,
      },
    },
  };

  return (
    <div
      style={{
        width: '100%',
        minHeight: isMobile ? '380px' : '347px',
        background: '#FFFFFF',
        border: '2px solid #F7D6DD',
        borderRadius: '20px',
        boxShadow: '4px 4px 4px rgba(0,0,0,0.25)',
        padding: isMobile ? '16px' : '24px',
        display: 'flex',
        flexDirection: 'column',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '16px',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#000000', margin: 0 }}>
            Grafik Potensi Laba
          </h2>
          {!isLoading && !error && !isEmpty && explanation && (
            <button
              type="button"
              onClick={() => setShowExplanation(true)}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: '#993556',
                fontSize: '13px',
                fontWeight: 600,
                textDecoration: 'underline',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              Lihat penjelasan grafik
            </button>
          )}
        </div>

        {isMobile ? (
          <div ref={dropdownRef} style={{ position: 'relative' }}>
            <button
              onClick={() => setIsDropdownOpen((v) => !v)}
              style={{
                background: '#F3B4C5',
                color: '#FFFFFF',
                fontSize: '14px',
                fontWeight: 600,
                border: 'none',
                borderRadius: '8px',
                padding: '10px 16px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                minWidth: '120px',
                justifyContent: 'space-between',
              }}
            >
              {activeLabel}
              <span
                style={{
                  fontSize: '10px',
                  transform: isDropdownOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 200ms ease',
                }}
              >
                ▼
              </span>
            </button>

            {isDropdownOpen && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 6px)',
                  right: 0,
                  background: '#FFFFFF',
                  border: '2px solid #F7D6DD',
                  borderRadius: '10px',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                  overflow: 'hidden',
                  zIndex: 10,
                  minWidth: '140px',
                }}
              >
                {FILTERS.map((f) => {
                  const isDisabled = isTabDisabled(f.key, isAllPeriods);
                  return (
                    <div
                      key={f.key}
                      onClick={() => {
                        if (isDisabled) return;
                        setPeriodType(f.key);
                        setIsDropdownOpen(false);
                      }}
                      title={isDisabled ? getTabDisabledMessage(f.key) : undefined}
                      style={{
                        padding: '10px 16px',
                        fontSize: '14px',
                        fontWeight: periodType === f.key ? 700 : 500,
                        color: isDisabled ? '#C9C9C9' : periodType === f.key ? '#F3B4C5' : '#4D4D4D',
                        background: periodType === f.key ? '#FCECEF' : '#FFFFFF',
                        cursor: isDisabled ? 'not-allowed' : 'pointer',
                        transition: 'background 150ms ease',
                      }}
                      onMouseEnter={(e) => {
                        if (!isDisabled) e.currentTarget.style.background = '#FCECEF';
                      }}
                      onMouseLeave={(e) => {
                        if (!isDisabled) e.currentTarget.style.background = periodType === f.key ? '#FCECEF' : '#FFFFFF';
                      }}
                    >
                      {f.label}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', gap: '8px' }}>
            {FILTERS.map((f) => {
              const isDisabled = isTabDisabled(f.key, isAllPeriods);
              return (
              <button
                key={f.key}
                onClick={() => !isDisabled && setPeriodType(f.key)}
                disabled={isDisabled}
                title={isDisabled ? getTabDisabledMessage(f.key) : undefined}
                style={{
                  background: isDisabled ? '#EFEFEF' : periodType === f.key ? '#F3B4C5' : '#DFDFDF',
                  color: isDisabled ? '#BBBBBB' : periodType === f.key ? '#FFFFFF' : '#7D7D7D',
                  padding: '12px 20px',
                  fontSize: '14px',
                  fontWeight: 600,
                  border: 'none',
                  borderRadius: '8px',
                  cursor: isDisabled ? 'not-allowed' : 'pointer',
                  transform: periodType === f.key ? 'scale(1.03)' : 'scale(1)',
                  boxShadow: periodType === f.key ? '0 2px 6px rgba(0,0,0,0.2)' : 'none',
                  transition: 'all 250ms ease-in-out',
                  whiteSpace: 'nowrap',
                }}
              >
                {f.label}
              </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Tinggi minimum dinaikkan di mobile: lebar plot menyempit drastis, jadi
          ruang vertikal ekstra dibutuhkan agar bentuk garis tren tetap terbaca
          dan label sumbu tidak berdempetan. */}
      <div style={{ flex: 1, position: 'relative', minHeight: isMobile ? '290px' : '250px' }}>
        {isLoading && <p>Memuat grafik prediksi...</p>}
        {error && <p style={{ color: 'red' }}>{error}</p>}
        {!isLoading && !error && isEmpty && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              color: '#999999',
              textAlign: 'center',
            }}
          >
            <p style={{ fontWeight: 600, margin: 0 }}>Belum ada data yang cukup</p>
            <p style={{ fontSize: '13px', margin: '4px 0 0' }}>
              Grafik akan muncul otomatis setelah ada nota terverifikasi.
            </p>
          </div>
        )}
        {!isLoading && !error && !isEmpty && chartData && <Line data={chartData} options={options} />}
      </div>

      {!isLoading && !error && !isEmpty && !predictionAvailable && (
        <p style={{ fontSize: '13px', color: '#999999', textAlign: 'center', margin: '12px 0 0' }}>
          Butuh minimal 2 nota untuk menampilkan perkiraan tren. Terus verifikasi nota supaya prediksi bisa muncul.
        </p>
      )}

      {showExplanation && explanation && (
        <Modal
          isOpen
          onClose={() => setShowExplanation(false)}
          title="Penjelasan Grafik"
          headerVariant="solid"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {explanation.paragraphs.map((p, i) => (
              <p key={i} style={{ fontSize: '14px', color: '#4D4D4D', margin: 0, lineHeight: 1.5, textAlign: 'justify' }}>
                {p}
              </p>
            ))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
            <button
              className="btn-animated btn-primary"
              onClick={() => setShowExplanation(false)}
            >
              Mengerti
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default ProfitChart;
