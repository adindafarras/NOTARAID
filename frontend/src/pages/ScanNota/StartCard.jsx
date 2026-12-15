// Kartu awal halaman Scan Nota: pilih Scan Kamera atau Upload File. Terhubung ke: components/Card.jsx
import Card from '../../components/Card';

export default function StartCard({ onScanNota, onUploadNota }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
      <Card style={{ maxWidth: '440px', width: '100%', textAlign: 'center' }}>
        <p style={{ fontSize: '14px', color: '#8a8a8a', margin: '0 0 20px' }}>
          Unggah berkas nota (JPG/PNG/PDF) atau ambil foto untuk memulai
        </p>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
          <button className="btn-animated btn-primary" onClick={onScanNota}>
            Scan Nota Baru
          </button>
          <button className="btn-animated btn-primary" onClick={onUploadNota}>
            Upload Nota (JPG/PNG/PDF)
          </button>
        </div>
      </Card>
    </div>
  );
}
