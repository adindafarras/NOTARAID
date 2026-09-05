// Panel "Informasi Nota" (Supplier/Tanggal/Total) di atas tabel Verifikasi.
import pensilIcon from '../../assets/pensil.svg';

function formatRupiah(value) {
  return `Rp. ${Math.round(Number(value || 0)).toLocaleString('id-ID')}`;
}

// Satu ikon pensil buka satu modal (Supplier+Tanggal sekaligus) — keduanya sama-sama bisa salah baca AI.
// Total Belanja Nota read-only, selalu mengikuti sum item tabel (koreksi lewat pensil per baris item, bukan di sini).
export default function ReceiptInfoPanel({ supplierName, date, totalBelanja, onEdit }) {
  return (
    <div className="receipt-info-panel">
      <button
        type="button"
        className="verif-edit-btn receipt-info-edit-btn"
        onClick={onEdit}
        aria-label="Edit nama supplier dan tanggal belanja"
      >
        <img src={pensilIcon} alt="" />
      </button>

      <div className="receipt-info-item">
        <span className="receipt-info-label">Nama Supplier</span>
        <span className="receipt-info-value">{supplierName || '-'}</span>
      </div>

      <div className="receipt-info-item">
        <span className="receipt-info-label">Tanggal Belanja</span>
        <span className="receipt-info-value">{date || '-'}</span>
      </div>

      <div className="receipt-info-item">
        <span className="receipt-info-label">Total Belanja Nota</span>
        <span className="receipt-info-value">{formatRupiah(totalBelanja)}</span>
        <span className="receipt-info-hint">Otomatis dari tabel item di bawah</span>
      </div>
    </div>
  );
}
