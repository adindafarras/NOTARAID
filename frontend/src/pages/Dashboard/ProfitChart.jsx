// Grafik Pergerakan dan Prediksi Laba Bulanan (Chart.js) — fokus bulanan dengan garis aktual penuh,
// garis perkiraan putus-putus, tooltip kustom, dan catatan kaki awam.
// Terhubung ke: services/api.js, backend controllers/predictController.js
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
import { useEffect, useMemo, useRef, useState } from 'react';
import { Line } from 'react-chartjs-2';
import Modal from '../../components/Modal/Modal';
import api from '../../services/api';
import { retrainRidgeModel } from '../../services/marginService';
import { onDataChanged } from '../../services/liveSync';
import { getMonthLabel } from '../../utils/month';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler);

const BULAN_PENDEK_ID = {
  januari: 'Jan',
  februari: 'Feb',
  maret: 'Mar',
  april: 'Apr',
  mei: 'Mei',
  juni: 'Jun',
  juli: 'Jul',
  agustus: 'Agu',
  september: 'Sep',
  oktober: 'Okt',
  november: 'Nov',
  desember: 'Des',
};

function useIsMobile(breakpoint = 768) {
  const [isMobile, setIsMobile] = useState(window.innerWidth <= breakpoint);
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= breakpoint);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [breakpoint]);
  return isMobile;
}

function formatRupiahFull(value) {
  const n = Math.round(Number(value) || 0);
  const sign = n < 0 ? '-' : '';
  return `${sign}Rp ${Math.abs(n).toLocaleString('id-ID')}`;
}

function formatTickShort(value) {
  const n = Math.round(Number(value) || 0);
  const abs = Math.abs(n);
  if (abs === 0) return '0k';
  if (abs >= 1_000_000) {
    return `${(n / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`;
  }
  if (abs >= 1_000) {
    return `${Math.round(n / 1_000)}k`;
  }
  return `${n}`;
}

function formatAxisLabel(raw) {
  if (typeof raw !== 'string') return raw;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(raw).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  }
  const match = raw.match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (match) {
    const shortMonth = BULAN_PENDEK_ID[match[1].toLowerCase()] || match[1].slice(0, 3);
    return `${shortMonth} ${match[2].slice(2)}`;
  }
  return raw;
}

// Plugin lokal untuk menggambar garis putus-putus vertikal tipis di posisi titik yang di-hover.
const verticalHoverLinePlugin = {
  id: 'verticalHoverLine',
  beforeDatasetsDraw(chart) {
    const active = chart.tooltip?.getActiveElements?.();
    if (!active || active.length === 0) return;
    const x = active[0].element.x;
    const { top, bottom } = chart.chartArea;
    const ctx = chart.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#F3B4C5';
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.stroke();
    ctx.restore();
  },
};

function ProfitChart() {
  const [rawSeries, setRawSeries] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isEmpty, setIsEmpty] = useState(false);
  const [predictionAvailable, setPredictionAvailable] = useState(true);
  const [explanation, setExplanation] = useState(null);
  const [modelMeta, setModelMeta] = useState(null);
  const [showExplanation, setShowExplanation] = useState(false);
  const [tooltipState, setTooltipState] = useState(null);
  const [isRetraining, setIsRetraining] = useState(false);
  const [retrainFeedback, setRetrainFeedback] = useState(null);
  const canvasWrapRef = useRef(null);
  const isMobile = useIsMobile(768);

  const request = useRef(null);
  const fetchPrediction = async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      setIsLoading(true);
      setError(null);
      setIsEmpty(false);
      setPredictionAvailable(true);
      setExplanation(null);
      setModelMeta(null);
      setTooltipState(null);

      const res = await api.get('/predict/laba?periodType=monthly&month=all', { signal: controller.signal });
      if (controller.signal.aborted) return;
      const {
        labels,
        periodKeys,
        aktualData,
        prediksiData,
        explanation: expl,
        predictionAvailable: predAvail,
        modelMeta: meta,
      } = res.data.data;

      if (!labels || labels.length === 0) {
        setIsEmpty(true);
        setRawSeries(null);
        return;
      }

      const hasPrediction = predAvail !== false;
      setPredictionAvailable(hasPrediction);
      setExplanation(hasPrediction ? (expl || null) : null);
      setModelMeta(meta || null);
      setRawSeries({
        labels,
        periodKeys: periodKeys || [],
        aktualData: aktualData || [],
        prediksiData: hasPrediction ? (prediksiData || []) : [],
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error('Gagal mengambil data prediksi:', err.response?.status);
      if (err.response?.data?.message?.includes('minimal 2 periode')) {
        setIsEmpty(true);
      } else {
        setError('Gagal memuat grafik prediksi laba.');
      }
    } finally {
      if (!controller.signal.aborted) setIsLoading(false);
    }
  };

  useEffect(() => {
    const initial = setTimeout(fetchPrediction, 0);
    const unsubscribe = onDataChanged(fetchPrediction);
    return () => {
      clearTimeout(initial);
      request.current?.abort();
      unsubscribe();
    };
  }, []);

  const handleRetrainRidge = async () => {
    setIsRetraining(true);
    setRetrainFeedback(null);
    try {
      const result = await retrainRidgeModel();
      await fetchPrediction();
      setRetrainFeedback({
        type: 'ok',
        text: `Model Ridge diperbarui (${result.trainedMonths} bulan, alpha ${result.alpha}).`,
      });
    } catch (err) {
      setRetrainFeedback({
        type: 'err',
        text: err.response?.data?.message || 'Gagal memperbarui model Ridge. Pastikan layanan ML aktif.',
      });
    } finally {
      setIsRetraining(false);
    }
  };

  const chartData = useMemo(() => {
    if (!rawSeries) return null;
    const { labels, aktualData, prediksiData } = rawSeries;
    return {
      labels,
      datasets: [
        {
          label: 'Potensi laba tercatat',
          data: aktualData,
          borderColor: '#F3B4C5',
          backgroundColor: '#F3B4C533',
          borderWidth: 2.5,
          pointBackgroundColor: '#FFFFFF',
          pointBorderColor: '#F3B4C5',
          pointBorderWidth: 2,
          tension: 0.25,
          spanGaps: false,
          fill: false,
        },
        ...(predictionAvailable && prediksiData.length > 0
          ? [
              {
                label: 'Perkiraan Ridge',
                data: prediksiData,
                borderColor: '#E4536B',
                borderDash: [6, 4],
                borderWidth: 2,
                pointBackgroundColor: '#E4536B',
                pointBorderColor: '#FFFFFF',
                pointBorderWidth: 1.5,
                tension: 0.25,
                fill: false,
              },
            ]
          : []),
      ],
    };
  }, [rawSeries, predictionAvailable]);

  const now = new Date();
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const forecastMonthKey = predictionAvailable ? modelMeta?.forecastMonthKey : null;
  const forecastIndex = forecastMonthKey ? rawSeries?.periodKeys.indexOf(forecastMonthKey) ?? -1 : -1;
  const forecastMonthLabel = forecastIndex >= 0 ? getMonthLabel(forecastMonthKey) : null;
  const isHistoricalForecast = forecastIndex >= 0 && forecastMonthKey < currentMonthKey;
  const forecastTargetLabel = isHistoricalForecast ? 'Perkiraan historis' : 'Perkiraan Ridge';

  const options = useMemo(() => {
    const labels = rawSeries?.labels || [];
    const aktualArr = rawSeries?.aktualData || [];
    const predArr = rawSeries?.prediksiData || [];

    return {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      layout: { padding: { top: 8, right: 10, left: 4, bottom: 2 } },
      plugins: {
        legend: { display: false },
        tooltip: {
          enabled: false,
          external: (ctx) => {
            const { chart, tooltip } = ctx;
            if (!tooltip || tooltip.opacity === 0 || !tooltip.dataPoints?.length) {
              setTooltipState(null);
              return;
            }
            const idx = tooltip.dataPoints[0].dataIndex;
            const rawLabel = labels[idx] ?? '';
            const actualVal = aktualArr[idx];
            const predVal = predArr[idx];
            const isForecastPoint = idx === forecastIndex;

            const wrapW = canvasWrapRef.current?.clientWidth || chart.width || 600;
            const tooltipW = 248;
            const rawLeft = tooltip.caretX + 16;
            const left = rawLeft + tooltipW > wrapW ? Math.max(8, tooltip.caretX - tooltipW - 16) : rawLeft;
            const top = Math.max(8, Math.min(tooltip.caretY - 60, (chart.height || 280) - 165));

            let rangeText = null;
            let note = null;
            if (isForecastPoint) {
              const range = modelMeta?.forecastRange;
              if (range && range.high > 0) {
                rangeText = `${formatRupiahFull(range.low)} – ${formatRupiahFull(range.high)}`;
              }
              note = isHistoricalForecast
                ? 'Bulan sasaran ini sudah lewat. Perkiraan bulan berjalan belum tersedia karena riwayat nota berhenti lebih awal.'
                : 'Perkiraan ini dihitung dari pola belanja bulan-bulan sebelumnya, sehingga bisa berbeda dengan hasil sebenarnya.';
            } else if (actualVal === 0) {
              note = 'Belum ada transaksi pembelian barang yang tercatat pada bulan ini.';
            }

            setTooltipState({
              left,
              top,
              tag: isForecastPoint ? forecastTargetLabel.toUpperCase() : 'PERIODE AKTUAL',
              title: isForecastPoint ? forecastMonthLabel : formatAxisLabel(rawLabel),
              actualVal,
              predVal,
              rangeText,
              note,
            });
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { color: '#F7D6DD' },
          ticks: {
            autoSkip: true,
            maxTicksLimit: isMobile ? 5 : 14,
            maxRotation: 0,
            color: '#6B7280',
            font: { size: isMobile ? 10 : 11 },
            callback(value) {
              const raw = labels[value] ?? this.getLabelForValue(value);
              return formatAxisLabel(raw);
            },
          },
        },
        y: {
          beginAtZero: true,
          border: { display: false },
          grid: { color: '#FFECEE' },
          ticks: {
            maxTicksLimit: 5,
            color: '#6B7280',
            font: { size: isMobile ? 10 : 11 },
            callback: (value) => formatTickShort(value),
          },
        },
      },
      elements: {
        point: {
          radius: isMobile ? 2 : 3.5,
          hitRadius: 14,
          hoverRadius: 5.5,
        },
      },
    };
  }, [rawSeries, modelMeta, isMobile, forecastIndex, forecastMonthLabel, forecastTargetLabel, isHistoricalForecast]);

  return (
    <section className="profit-card">
      <div className="profit-card-top">
        <div className="profit-card-header-row">
          <div>
            <div className="profit-pill-meta">
              <span className="profit-pill-badge">RINGKASAN BULANAN</span>
              <span className="profit-pill-sub">Riwayat potensi laba</span>
            </div>
            <h2 className="profit-card-title">Pergerakan dan Prediksi Laba Bulanan</h2>
            <p className="profit-card-desc">
              Garis penuh menunjukkan potensi laba yang tercatat. Garis putus-putus adalah perkiraan yang membaca pola historis sambil meredam lonjakan agar hasilnya lebih stabil.
            </p>
          </div>

          {!isLoading && !error && !isEmpty && (
            <div className="profit-controls">
              <div className="profit-action-row">
                <button
                  type="button"
                  className="profit-retrain-btn"
                  onClick={handleRetrainRidge}
                  disabled={isRetraining}
                  title="Latih ulang model Ridge Regression menggunakan nota terverifikasi terbaru"
                >
                  {isRetraining ? 'Memperbarui...' : 'Perbarui Model'}
                </button>
                {explanation && (
                  <button
                    type="button"
                    className="profit-explain-link"
                    onClick={() => setShowExplanation(true)}
                  >
                    Lihat penjelasan grafik
                  </button>
                )}
              </div>
              {retrainFeedback && (
                <span
                  className={`profit-retrain-status ${retrainFeedback.type === 'err' ? 'profit-retrain-status--err' : ''}`.trim()}
                >
                  {retrainFeedback.text}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Area Grafik & Legend */}
      <div className="profit-chart-body">
        {!isLoading && !error && forecastMonthLabel && (
          <p className="profit-forecast-period">
            <strong>{forecastTargetLabel} untuk {forecastMonthLabel}.</strong>
            {isHistoricalForecast && (
              <> Riwayat nota berhenti lebih awal, sehingga perkiraan untuk {getMonthLabel(currentMonthKey)} belum tersedia.</>
            )}
          </p>
        )}
        {!isLoading && !error && !isEmpty && (
          <div className="profit-legend-bar">
            <span className="profit-legend-item">
              <span className="profit-legend-line--solid" />
              Potensi laba tercatat
            </span>
            {predictionAvailable && (
              <span className="profit-legend-item">
                <span className="profit-legend-line--dashed" />
                Perkiraan Ridge
              </span>
            )}
            <span className="profit-legend-hint">Arahkan ke titik untuk melihat nominal</span>
          </div>
        )}

        <div className="profit-canvas-wrap" ref={canvasWrapRef}>
          {isLoading && <p style={{ color: '#6B7280' }}>Memuat grafik prediksi...</p>}
          {error && <p style={{ color: '#DC2626' }}>{error}</p>}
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
          {!isLoading && !error && !isEmpty && chartData && (
            <Line data={chartData} options={options} plugins={[verticalHoverLinePlugin]} />
          )}

          {tooltipState && (
            <div
              className="profit-tooltip"
              style={{ left: `${tooltipState.left}px`, top: `${tooltipState.top}px` }}
            >
              <div className="profit-tooltip-head">
                <span>{tooltipState.tag}</span>
              </div>
              <div className="profit-tooltip-title">{tooltipState.title}</div>
              <div className="profit-tooltip-rows">
                <div className="profit-tooltip-row">
                  <span>Potensi laba tercatat</span>
                  <span className="profit-tooltip-val">
                    {tooltipState.actualVal === null || tooltipState.actualVal === undefined
                      ? '-'
                      : formatRupiahFull(tooltipState.actualVal)}
                  </span>
                </div>
                <div className="profit-tooltip-row">
                  <span>Perkiraan Ridge</span>
                  <span className="profit-tooltip-val profit-tooltip-val--ridge">
                    {tooltipState.predVal === null || tooltipState.predVal === undefined
                      ? '-'
                      : formatRupiahFull(tooltipState.predVal)}
                  </span>
                </div>
                {tooltipState.rangeText && (
                  <div className="profit-tooltip-row">
                    <span>Perkiraan rentang</span>
                    <span className="profit-tooltip-val">{tooltipState.rangeText}</span>
                  </div>
                )}
              </div>
              {tooltipState.note && <div className="profit-tooltip-note">{tooltipState.note}</div>}
            </div>
          )}
        </div>

        {!isLoading && !error && !isEmpty && !predictionAvailable && (
          <p style={{ fontSize: '12.5px', color: '#999999', textAlign: 'center', margin: '10px 0 0' }}>
            Perkiraan Ridge memerlukan minimal 4 bulan riwayat lengkap. Grafik tetap menampilkan potensi laba yang tercatat.
          </p>
        )}
      </div>

      {/* Footer 3 Kolom Penjelasan Awam */}
      <div className="profit-card-footer">
        <div className="profit-foot-item">
          <span className="profit-foot-num">01</span>
          <div>
            <div className="profit-foot-title">Potensi laba</div>
            <div className="profit-foot-text">
              Selisih harga jual target dan harga beli bersih dari nota kulakan terverifikasi.
            </div>
          </div>
        </div>
        <div className="profit-foot-item">
          <span className="profit-foot-num">02</span>
          <div>
            <div className="profit-foot-title">Bulan kosong</div>
            <div className="profit-foot-text">
              Nilai nol berarti belum ada nota pembelian yang tercatat pada periode tersebut.
            </div>
          </div>
        </div>
        <div className="profit-foot-item">
          <span className="profit-foot-num">03</span>
          <div>
            <div className="profit-foot-title">Garis putus</div>
            <div className="profit-foot-text">
              Mulai dari bulan ke-4 karena butuh 3 bulan riwayat awal, dan tidak mudah terbawa satu lonjakan data.
            </div>
          </div>
        </div>
      </div>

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
    </section>
  );
}

export default ProfitChart;
