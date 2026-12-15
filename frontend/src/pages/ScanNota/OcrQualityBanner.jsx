// Banner ringkasan kualitas pembacaan PaddleOCR di atas panel verifikasi nota.
// Menampilkan confidence nota rata-rata, jumlah item terbaca baik (>=90%), perlu dicek (<90%), dan sudah dicek manual.
export default function OcrQualityBanner({ receipt }) {
  if (!receipt) return null;
  const items = receipt.items || [];
  const itemsWithConf = items.filter(
    (it) => it.ocrConfidence !== null && it.ocrConfidence !== undefined
  );

  // Jangan tampilkan banner bila nota dibuat manual / sebelum dukungan confidence OCR.
  if (!receipt.ocrEngine && itemsWithConf.length === 0 && receipt.ocrConfidenceAvg == null) {
    return null;
  }

  const goodCount = itemsWithConf.filter((it) => Number(it.ocrConfidence) >= 90).length;
  const needCheckCount = itemsWithConf.filter(
    (it) => Number(it.ocrConfidence) < 90 && !it.ocrChecked
  ).length;
  const checkedManualCount = items.filter((it) => Boolean(it.ocrChecked)).length;

  const avgConfRaw =
    receipt.ocrConfidenceAvg !== null && receipt.ocrConfidenceAvg !== undefined
      ? Number(receipt.ocrConfidenceAvg)
      : itemsWithConf.length > 0
        ? itemsWithConf.reduce((s, it) => s + Number(it.ocrConfidence), 0) / itemsWithConf.length
        : null;
  const avgConf = avgConfRaw !== null ? Math.round(avgConfRaw) : null;

  return (
    <div className="ocr-quality-card">
      <div className="ocr-quality-top">
        <div className="ocr-quality-main">
          <div className="ocr-quality-heading-row">
            <span className="ocr-quality-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2" />
                <line x1="7" y1="12" x2="17" y2="12" />
              </svg>
            </span>
            <h3 className="ocr-quality-title">
              Kualitas pembacaan {receipt.ocrEngine || 'PaddleOCR'}
            </h3>
            {items.length === 0 ? (
              <span className="ocr-quality-pill ocr-quality-pill--warn">
                0 ITEM TERDETEKSI
              </span>
            ) : needCheckCount > 0 ? (
              <span className="ocr-quality-pill ocr-quality-pill--warn">
                {needCheckCount} PERLU DICEK
              </span>
            ) : (
              <span className="ocr-quality-pill ocr-quality-pill--ok">
                SEMUA TERBACA BAIK
              </span>
            )}
          </div>
          <p className="ocr-quality-desc">
            Confidence OCR menunjukkan keyakinan sistem saat membaca teks struk. Pastikan untuk verifikasi manual.
          </p>
          {needCheckCount > 0 && (
            <div className="ocr-quality-note">
              <strong>Catatan:</strong> cocokkan nama produk, jumlah, dan harga beli pada baris bertanda kuning dengan gambar struk di sebelah kanan/kiri.
            </div>
          )}
        </div>

        {avgConf !== null && (
          <div className="ocr-confidence-box">
            <span className="ocr-confidence-label">OCR CONFIDENCE</span>
            <div className="ocr-confidence-value">
              {avgConf}<span>%</span>
            </div>
            <div className="ocr-confidence-bar">
              <div
                className="ocr-confidence-fill"
                style={{ width: `${Math.min(100, Math.max(0, avgConf))}%` }}
              />
            </div>
          </div>
        )}
      </div>

      <div className="ocr-quality-stats">
        <div className="ocr-quality-stat">
          <span className="ocr-quality-stat-label">Engine OCR</span>
          <strong className="ocr-quality-stat-val">{receipt.ocrEngine || 'PaddleOCR'}</strong>
        </div>
        <div className="ocr-quality-stat">
          <span className="ocr-quality-stat-label">Terbaca baik (&ge;90%)</span>
          <strong className="ocr-quality-stat-val">{goodCount} item</strong>
        </div>
        <div className="ocr-quality-stat">
          <span className="ocr-quality-stat-label">Sudah dicek manual</span>
          <strong className="ocr-quality-stat-val">{checkedManualCount} item</strong>
        </div>
      </div>
    </div>
  );
}
