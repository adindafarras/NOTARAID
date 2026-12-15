// Tabel item nota halaman Verifikasi. Terhubung ke: EditItemModal.jsx (edit), models/schema.js backend (hargaBeliBersih)
import pensilIcon from '../../assets/pensil.svg';
import xIcon from '../../assets/x-red.svg';

// Pembulatan hanya di titik tampilan — hargaBeliBersih dari backend presisi penuh.
function formatRupiah(value) {
  return `Rp. ${Math.round(Number(value || 0)).toLocaleString('id-ID')}`;
}

function renderOcrBadge(item, index, editable, onEditItem) {
  const rawConf = item.ocrConfidence;
  if (rawConf === null || rawConf === undefined) {
    return <span className="verif-ocr-none">-</span>;
  }
  const conf = Math.round(Number(rawConf));
  if (conf >= 90) {
    return (
      <span className="verif-ocr-badge verif-ocr-badge--ok">
        {conf}% &middot; Terbaca baik
      </span>
    );
  }
  if (item.ocrChecked) {
    return (
      <span className="verif-ocr-badge verif-ocr-badge--checked">
        {conf}% &middot; Sudah dicek
      </span>
    );
  }
  return (
    <div className="verif-ocr-warn-box">
      <span className="verif-ocr-badge verif-ocr-badge--warn">
        {conf}% &middot; Cek ulang
      </span>
      {editable && onEditItem && (
        <button
          type="button"
          className="verif-ocr-fix-btn"
          onClick={() => onEditItem(item, index)}
        >
          Periksa &amp; perbaiki
        </button>
      )}
    </div>
  );
}

// items = array embedded (tanpa field id per item; identitas baris = index array).
// Nama Produk (plus sub-label kategori) & Kuantitas sticky-left, Aksi sticky-right.
export default function VerificationTable({
  items,
  onEditItem,
  onDeleteItem,
  onAddItem,
  editable = true,
}) {
  const hasItems = items && items.length > 0;
  const showOcrColumn =
    hasItems && items.some((it) => it.ocrConfidence !== null && it.ocrConfidence !== undefined);

  return (
    <>
      <div className="verif-table-wrapper">
      {hasItems ? (
        <table className="verif-table">
          <thead>
            <tr>
              <th className="verif-th-name">Nama Produk</th>
              <th className="verif-th-qty">Kuantitas</th>
              <th>Harga Beli</th>
              {showOcrColumn && <th>Hasil OCR</th>}
              <th>Harga Jual</th>
              {editable && <th className="verif-th-aksi">Aksi</th>}
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => {
              // hargaBeliBersih = hargaBeli dikurangi diskon (dihitung backend) — basis Harga Jual & Potensi Laba.
              // Negatif berarti diskon input lebih besar dari hargaBeli (kemungkinan salah OCR/input) -> warning, tidak blokir submit.
              const hargaBeliBersih = item.hargaBeliBersih ?? item.hargaBeli;
              const potensiLaba = (item.hargaJualSatuan - hargaBeliBersih) * item.qty;
              const hasWarning = hargaBeliBersih < 0;
              const hargaBeliFinal = hargaBeliBersih * item.qty;
              const diskonValue = item.diskon ?? 0;
              const hasDiskon = diskonValue > 0;
              return (
                <tr key={index} className={`verif-row ${hasWarning ? 'verif-row--warning' : ''}`.trim()}>
                  <td className="verif-td-name">
                    <div className="verif-item-title">{item.itemName}</div>
                    <div className="verif-item-category">
                      {item.kategori || 'Belum dikategori'}
                    </div>
                  </td>
                  <td className="verif-td-qty">{item.qty}</td>
                  <td>
                    <div className="verif-cell-main">{formatRupiah(hargaBeliFinal)}</div>
                    <div className={`verif-cell-sub ${hasDiskon ? 'verif-cell-sub--discount' : ''}`.trim()}>
                      &ndash; {formatRupiah(diskonValue)} diskon
                    </div>
                  </td>
                  {showOcrColumn && (
                    <td>{renderOcrBadge(item, index, editable, onEditItem)}</td>
                  )}
                  <td>
                    <div className="verif-cell-main">
                      {formatRupiah(item.hargaJualSatuan)} <span className="verif-cell-unit">/pcs</span>
                    </div>
                    <div className="verif-cell-sub">
                      Margin {item.markupPercent}% &middot; Potensi Laba {formatRupiah(potensiLaba)}
                    </div>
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
