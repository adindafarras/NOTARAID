// Panel kiri Scan Nota: preview gambar nota + input margin global. Terhubung ke: components/Card.jsx
import Card from '../../components/Card';

export default function NotaPreviewPanel({
  imageUrls = [],
  onUploadUlang,
  showUploadUlang = true,
  onTambahHalaman,
  showTambahHalaman = false,
  globalMargin,
  onGlobalMarginChange,
  onSaveGlobalMargin,
  isSavingMargin,
  editable = true,
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <Card className="verif-card">
        <h3 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 12px', color: '#000000' }}>
          Nota Input{imageUrls.length > 1 ? ` (${imageUrls.length} halaman)` : ''}
        </h3>
        {imageUrls.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {imageUrls.map((url, idx) => (
              <img
                key={idx}
                src={url}
                alt={`Halaman nota ${idx + 1}`}
                style={{ width: '100%', borderRadius: '12px', display: 'block', objectFit: 'cover' }}
              />
            ))}
          </div>
        ) : (
          <div
            style={{
              width: '100%',
              minHeight: '160px',
              borderRadius: '12px',
              background: '#FFF5F7',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#999999',
              fontSize: '13px',
            }}
          >
            Gambar tidak tersedia
          </div>
        )}
        {editable && (showUploadUlang || showTambahHalaman) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '16px' }}>
            {showUploadUlang && (
              <button className="btn-animated btn-primary" style={{ width: '100%' }} onClick={onUploadUlang}>
                Upload Ulang
              </button>
            )}
            {showTambahHalaman && (
              <button className="btn-animated btn-outline" style={{ width: '100%' }} onClick={onTambahHalaman}>
                + Tambah Halaman
              </button>
            )}
          </div>
        )}
      </Card>

      {editable && (
        <Card className="verif-card">
          <h3 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 4px', color: '#000000' }}>Masukkan Margin</h3>
          <p style={{ fontSize: '13px', color: '#8a8a8a', margin: '0 0 12px' }}>
            Masukkan margin untuk seluruh produk
          </p>
          <input
            type="number"
            min="0"
            value={globalMargin}
            onChange={(e) => onGlobalMarginChange(e.target.value)}
            placeholder="cth. 20"
            style={{
              width: '100%',
              padding: '10px 12px',
              borderRadius: '8px',
              border: '2px solid #F7D6DD',
              fontSize: '14px',
              marginBottom: '12px',
              boxSizing: 'border-box',
              fontFamily: 'inherit',
              color: '#000000',
            }}
          />
          <button
            className="btn-animated btn-primary"
            style={{ width: '100%' }}
            onClick={onSaveGlobalMargin}
            disabled={isSavingMargin || globalMargin === ''}
          >
            {isSavingMargin ? 'Menyimpan...' : 'Simpan'}
          </button>
        </Card>
      )}
    </div>
  );
}
