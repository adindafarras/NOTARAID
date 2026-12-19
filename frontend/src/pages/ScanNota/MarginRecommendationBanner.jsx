// Banner ringkasan Rekomendasi Margin AI di atas tabel verifikasi ScanNota (sesuai mockup).
// Terhubung ke: ScanNota.jsx, services/marginService.js -> POST /api/margin/recommend.
export default function MarginRecommendationBanner({
  totalItems = 0,
  avgConfidence = null,
  usesRandomForest = false,
  appliedCount = 0,
  onApplyAll,
  isApplyingAll = false,
}) {
  const allApplied = totalItems > 0 && appliedCount >= totalItems;
  const hasConfidence = usesRandomForest && avgConfidence !== null && avgConfidence !== undefined;

  return (
    <div className="margin-ai-banner">
      <div className="margin-ai-banner-top">
        <div className="margin-ai-banner-left">
          <div className="margin-ai-icon" aria-hidden="true">
            &#10023;
          </div>
          <span className="margin-ai-title">Rekomendasi margin siap digunakan</span>
        </div>

        <button
          type="button"
          className="btn-animated margin-ai-apply-all-btn"
          onClick={onApplyAll}
          disabled={isApplyingAll || allApplied || totalItems === 0}
        >
          <span>&#10023;</span>
          {isApplyingAll
            ? 'Menerapkan...'
            : allApplied
              ? 'Semua Diterapkan'
              : 'Terapkan Semua'}
        </button>
      </div>

      <div className="margin-ai-stats">
        <div className="margin-ai-stat">
          <span className="margin-ai-stat-label">Produk dianalisis</span>
          <span className="margin-ai-stat-val">{totalItems} item</span>
        </div>
        {hasConfidence && (
          <div className="margin-ai-stat">
            <span className="margin-ai-stat-label">Rata-rata skor model</span>
            <span className="margin-ai-stat-val">{avgConfidence}%</span>
          </div>
        )}
        <div className="margin-ai-stat">
          <span className="margin-ai-stat-label">Rekomendasi diterapkan</span>
          <span className="margin-ai-stat-val">
            {appliedCount}/{totalItems}
          </span>
        </div>
      </div>
    </div>
  );
}
