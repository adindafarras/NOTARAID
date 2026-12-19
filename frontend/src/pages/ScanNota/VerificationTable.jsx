// Tabel item nota halaman Verifikasi. Terhubung ke: EditItemModal.jsx (edit), MarginRecommendationBanner.jsx, models/schema.js backend
import pensilIcon from '../../assets/pensil.svg';
import xIcon from '../../assets/x-red.svg';

const FALLBACK_LABELS = {
  fallback_local: 'Estimasi lokal',
  fallback_history: 'Riwayat produk',
  fallback_kategori: 'Rata-rata kategori',
  fallback_default: 'Margin default',
};

// Pembulatan hanya di titik tampilan — hargaBeliBersih dari backend presisi penuh.
function formatRupiah(value) {
  return `Rp ${Math.round(Number(value || 0)).toLocaleString('id-ID')}`;
}

function renderOcrInlineHint(item, index, editable, onEditItem) {
  const rawConf = item.ocrConfidence;
  if (rawConf === null || rawConf === undefined) return null;
  const conf = Math.round(Number(rawConf));
  if (conf >= 90) {
    return <span className="verif-ocr-mini verif-ocr-mini--ok">OCR {conf}%</span>;
  }
  if (item.ocrChecked) {
    return <span className="verif-ocr-mini verif-ocr-mini--checked">OCR {conf}% &middot; Dicek</span>;
  }
  return (
    <span className="verif-ocr-mini verif-ocr-mini--warn">
      OCR {conf}% &middot;{' '}
      {editable && onEditItem ? (
        <button type="button" className="verif-ocr-mini-btn" onClick={() => onEditItem(item, index)}>
          Cek ulang
        </button>
      ) : (
        'Cek ulang'
      )}
    </span>
  );
}

// items = array embedded (tanpa field id per item; identitas baris = index array).
// Nama Produk (plus sub-label kategori & OCR) sticky-left, Aksi sticky-right.
export default function VerificationTable({
  items,
  recommendations = [],
  onEditItem,
  onDeleteItem,
  onAddItem,
  onApplyRecommendation,
  applyingIndex = null,
  editable = true,
}) {
  const hasItems = items && items.length > 0;
  const showAiColumn = editable && hasItems && recommendations.length === items.length;

  return (
    <>
      <div className="verif-table-wrapper">
        {hasItems ? (
          <table className="verif-table">
            <thead>
              <tr>
                <th className="verif-th-no">No</th>
                <th className="verif-th-name">Nama Produk</th>
                <th className="verif-th-qty">Qty</th>
                <th>Harga Beli</th>
                <th>Margin</th>
                {showAiColumn && <th>Rekomendasi Margin</th>}
                <th>Harga Jual</th>
                <th className="verif-th-profit">Profit</th>
                {editable && <th className="verif-th-aksi">Aksi</th>}
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => {
                // hargaBeliBersih = hargaBeli dikurangi diskon (dihitung backend) — basis Harga Jual & Potensi Laba.
                const hargaBeliBersih = item.hargaBeliBersih ?? item.hargaBeli;
                const potensiLaba = (item.hargaJualSatuan - hargaBeliBersih) * item.qty;
                const hasWarning = hargaBeliBersih < 0;
                const hargaBeliFinal = hargaBeliBersih * item.qty;
                const diskonValue = item.diskon ?? 0;
                const hasDiskon = diskonValue > 0;

                const rec = showAiColumn ? recommendations[index] : null;
                const hasModelScore = rec?.source === 'random_forest' && Number.isFinite(rec.confidence);
                const isApplied = rec && Math.round(Number(item.markupPercent ?? -1)) === rec.recommendedMargin;
                const isApplyingThis = applyingIndex === index;

                return (
                  <tr key={index} className={`verif-row ${hasWarning ? 'verif-row--warning' : ''}`.trim()}>
                    <td className="verif-td-no">{index + 1}</td>
                    <td className="verif-td-name">
                      <div className="verif-item-title">{item.itemName}</div>
                      <div className="verif-item-meta-row">
                        <span className="verif-item-category">
                          {item.kategori || 'Belum dikategori'}
                        </span>
                        {renderOcrInlineHint(item, index, editable, onEditItem)}
                      </div>
                    </td>
                    <td className="verif-td-qty">{item.qty}</td>
                    <td>
                      <div className="verif-cell-main">{formatRupiah(hargaBeliFinal)}</div>
                      {hasDiskon && (
                        <div className="verif-cell-sub verif-cell-sub--discount">
                          &ndash; {formatRupiah(diskonValue)} diskon
                        </div>
                      )}
                    </td>
                    <td>
                      {editable && onEditItem ? (
                        <button
                          type="button"
                          className="verif-margin-pill-btn"
                          onClick={() => onEditItem(item, index)}
                          title="Klik untuk ubah margin manual"
                        >
                          <span>{item.markupPercent ?? 0}%</span>
                          <img src={pensilIcon} alt="" className="verif-margin-pencil" />
                        </button>
                      ) : (
                        <span className="verif-margin-plain">{item.markupPercent ?? 0}%</span>
                      )}
                    </td>
                    {showAiColumn && rec && (
                      <td>
                        <div
                          className={`verif-ai-card ${isApplied ? 'verif-ai-card--applied' : ''}`.trim()}
                          title={rec.sourceLabel || ''}
                        >
                          <div className="verif-ai-card-top">
                            <div>
                              <div className="verif-ai-pct">
                                <span>&#10023;</span> {rec.recommendedMargin}%
                              </div>
                              <div className="verif-ai-conf">
                                {hasModelScore
                                  ? `Skor model ${rec.confidence}%`
                                  : FALLBACK_LABELS[rec.source] || rec.sourceLabel || 'Rekomendasi margin'}
                              </div>
                            </div>

                            {isApplied ? (
                              <span className="verif-ai-check-badge" title="Rekomendasi sudah diterapkan">
                                &#10003;
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="verif-ai-use-btn"
                                disabled={isApplyingThis}
                                onClick={() => onApplyRecommendation?.(index)}
                              >
                                {isApplyingThis ? '...' : 'Gunakan'}
                              </button>
                            )}
                          </div>
                          {hasModelScore && (
                            <div className="verif-ai-bar">
                              <div className="verif-ai-bar-fill" style={{ width: `${rec.confidence}%` }} />
                            </div>
                          )}
                        </div>
                      </td>
                    )}
                    <td>
                      <div className="verif-cell-main">{formatRupiah(item.hargaJualSatuan)}</div>
                    </td>
                    <td className="verif-td-profit">
                      <div className="verif-profit-val">{formatRupiah(potensiLaba)}</div>
                    </td>
                    {editable && (
                      <td className="verif-td-aksi">
                        <span className="verif-aksi-cell">
                          <button
                            type="button"
                            className="verif-edit-btn"
                            onClick={() => onEditItem(item, index)}
                            aria-label={`Edit item ${item.itemName}`}
                          >
                            <img src={pensilIcon} alt="" />
                          </button>
                          {onDeleteItem && (
                            <button
                              type="button"
                              className="verif-delete-btn"
                              onClick={() => onDeleteItem(index)}
                              aria-label={`Hapus item ${item.itemName}`}
                            >
                              <img src={xIcon} alt="" />
                            </button>
                          )}
                        </span>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div style={{ textAlign: 'center', color: '#999999', padding: '32px 0 16px' }}>
            Tidak ada item yang berhasil terbaca otomatis dari nota ini.
            {editable && <><br />Tambahkan item secara manual lewat tombol di bawah.</>}
          </div>
        )}
      </div>

      {editable && onAddItem && (
        <button type="button" className="btn-animated btn-outline verif-add-item-btn" onClick={onAddItem}>
          + Tambah Item
        </button>
      )}
    </>
  );
}
