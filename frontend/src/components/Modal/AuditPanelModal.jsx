// Modal detail nota (read-only) + download PDF, dipakai Dashboard & Riwayat Audit. Terhubung ke: components/Modal/Modal.jsx
import ReceiptImage from '../ReceiptImage';
import Modal from './Modal';
import { useAuth } from '../../context/AuthContext';
import './AuditPanelModal.css';

function formatRupiah(value) {
  return `Rp. ${Math.round(Number(value || 0)).toLocaleString('id-ID')}`;
}

const PINK = [243, 180, 197];
const PINK_SOFT = [255, 245, 247];
const PINK_DARK = [153, 53, 86];

// Rakit PDF di browser dari data receipt yang sudah ada (tidak ada endpoint export backend).
// Kalkulasi per baris identik dengan VerificationTable.jsx supaya konsisten dengan tampilan layar.
async function downloadReceiptDetail(receipt, warungName) {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'), import('jspdf-autotable'),
  ]);
  const isVerified = receipt.status === 'Terverifikasi';
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 40;

  doc.setFillColor(...PINK);
  doc.rect(0, 0, pageWidth, 70, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(warungName, marginX, 32);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text('Detail Nota', marginX, 50);
  doc.setFontSize(10);
  doc.text(isVerified ? 'Terverifikasi' : 'Belum Diverifikasi', pageWidth - marginX, 41, { align: 'right' });

  let y = 100;
  doc.setTextColor(30, 30, 30);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Informasi Nota', marginX, y);
  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Nama Supplier: ${receipt.supplierName || '-'}`, marginX, y);
  y += 15;
  doc.text(`Tanggal Belanja: ${receipt.date || '-'}`, marginX, y);
  y += 24;

  const rows = (receipt.items || []).map((it, i) => {
    const hargaBeliBersih = it.hargaBeliBersih ?? it.hargaBeli;
    const hargaBeliFinal = hargaBeliBersih * it.qty;
    const diskonLabel = it.diskon != null && it.diskon > 0 ? formatRupiah(it.diskon) : '-';
    return [
      i + 1,
      it.itemName,
      it.qty,
      formatRupiah(hargaBeliFinal),
      diskonLabel,
      `${it.markupPercent}%`,
      formatRupiah(it.hargaJualSatuan),
    ];
  });

  autoTable(doc, {
    startY: y,
    head: [['No', 'Nama Produk', 'Qty', 'Harga Beli', 'Diskon', 'Margin', 'Harga Jual']],
    body: rows,
    theme: 'grid',
    styles: { font: 'helvetica', lineColor: [247, 214, 221], lineWidth: 0.5 },
    headStyles: { fillColor: PINK, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9 },
    bodyStyles: { fontSize: 9, textColor: [30, 30, 30] },
    alternateRowStyles: { fillColor: PINK_SOFT },
    columnStyles: {
      0: { cellWidth: 26, halign: 'center' },
      2: { cellWidth: 32, halign: 'center' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'center' },
      6: { halign: 'right' },
    },
    margin: { left: marginX, right: marginX },
  });

  const pageHeight = doc.internal.pageSize.getHeight();
  let summaryY = doc.lastAutoTable.finalY + 24;
  const boxHeight = 90;
  if (summaryY + boxHeight + 40 > pageHeight) {
    doc.addPage();
    summaryY = 40;
  }

  doc.setFillColor(255, 224, 230);
  doc.roundedRect(marginX, summaryY, pageWidth - marginX * 2, boxHeight, 6, 6, 'F');

  const summaryRow = (label, value, sy, opts = {}) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(60, 60, 60);
    doc.text(label, marginX + 16, sy);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...(opts.color || [30, 30, 30]));
    doc.text(value, pageWidth - marginX - 16, sy, { align: 'right' });
  };

  let sy = summaryY + 24;
  summaryRow('AI Extract', formatRupiah(receipt.aiExtractTotal ?? receipt.totalBelanja), sy);
  sy += 24;
  summaryRow('Validasi (Total Belanja Nota)', formatRupiah(receipt.totalBelanja), sy);
  sy += 24;
  summaryRow('Total Potensi Laba', formatRupiah(receipt.totalPotensiLaba), sy, { color: PINK_DARK });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(150, 150, 150);
  doc.text(
    `Dihasilkan otomatis oleh ${warungName} (NOTARAID) - ${new Date().toLocaleDateString('id-ID')}`,
    marginX,
    pageHeight - 24
  );

  doc.save(`nota-${(receipt.supplierName || receipt.id).replace(/\s+/g, '_')}-${receipt.date}.pdf`);
}

// Nota lama cuma punya imageUrl (string) tunggal; nota baru pakai imageUrls (array, bisa >1 halaman).
function getImageUrls(receipt) {
  if (Array.isArray(receipt.imageUrls) && receipt.imageUrls.length > 0) return receipt.imageUrls;
  return receipt.imageUrl ? [receipt.imageUrl] : [];
}

export default function AuditPanelModal({ receipt, onClose }) {
  const { profile } = useAuth();
  const warungName = profile?.namaWarung || 'Kios Nadya';
  const isVerified = receipt.status === 'Terverifikasi';
  const imageUrls = getImageUrls(receipt);
  return (
    <Modal isOpen title="Audit Panel" headerVariant="solid" onClose={onClose} maxWidth="480px">
      <span className={`audit-panel-status-badge ${isVerified ? 'audit-panel-status-badge--verified' : 'audit-panel-status-badge--draft'}`}>
        {isVerified ? 'Terverifikasi' : 'Belum Diverifikasi'}
      </span>

      {imageUrls.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {imageUrls.map((url, idx) => (
            <ReceiptImage key={idx} src={url} alt={`Halaman nota ${idx + 1}`} className="audit-panel-image" />
          ))}
        </div>
      ) : (
        <div className="audit-panel-image-placeholder">Foto nota tidak tersedia</div>
      )}

      <div className="audit-panel-row">
        <span>AI Extract</span>
        <strong>{formatRupiah(receipt.aiExtractTotal ?? receipt.totalBelanja)}</strong>
      </div>
      <div className="audit-panel-row audit-panel-row--validated">
        <span>Validasi</span>
        <strong>{formatRupiah(receipt.totalBelanja)}</strong>
      </div>

      <div style={{ display: 'flex', gap: '12px' }}>
        <button
          className="btn-animated btn-primary"
          style={{ flex: 1 }}
          onClick={() => downloadReceiptDetail(receipt, warungName).catch(() => window.alert('PDF belum dapat dibuat. Silakan coba lagi.'))}
        >
          Download PDF
        </button>
        <button className="btn-animated btn-secondary" style={{ flex: 1 }} onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}
