// Panel kiri Scan Nota: preview gambar nota + input margin global. Terhubung ke: components/Card.jsx
import ReceiptImage from '../../components/ReceiptImage';
import Card from '../../components/Card';
import { INPUT_LIMITS, sanitizeIntegerInput } from '../../utils/indoNumber';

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
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {imageUrls.map((url, idx) => (
              <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {imageUrls.length > 1 && (
                  <span style={{ fontSize: '12px', fontWeight: 600, color: '#8a8a8a' }}>
                    Halaman {idx + 1}
                  </span>
                )}
                <ReceiptImage
                  src={url}
                  alt={`Halaman nota ${idx + 1}`}
                  style={{ width: '100%', borderRadius: '12px', display: 'block', objectFit: 'cover' }}
                />
              </div>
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
            Masukkan margin untuk seluruh produk (0% – {INPUT_LIMITS.MAX_MARGIN}%)
          </p>
          {(() => {
            const marginNum = globalMargin === '' ? NaN : Number(globalMargin);
            const marginInvalid =
              globalMargin !== '' &&
              (Number.isNaN(marginNum) || marginNum < INPUT_LIMITS.MIN_MARGIN || marginNum > INPUT_LIMITS.MAX_MARGIN);
            return (
              <>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={globalMargin}
                  onChange={(e) => onGlobalMarginChange(sanitizeIntegerInput(e.target.value, 4))}
                  placeholder="cth. 20"
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: `2px solid ${marginInvalid ? '#D33333' : '#F7D6DD'}`,
                    fontSize: '14px',
                    marginBottom: marginInvalid ? '6px' : '12px',
                    boxSizing: 'border-box',
                    fontFamily: 'inherit',
                    color: '#000000',
                    outline: 'none',
                  }}
                />
                {marginInvalid && (
                  <p style={{ fontSize: '12px', color: '#D33333', margin: '0 0 12px' }}>
                    Margin maksimal {INPUT_LIMITS.MAX_MARGIN}%.
                  </p>
                )}
                <button
                  className="btn-animated btn-primary"
                  style={{ width: '100%' }}
                  onClick={onSaveGlobalMargin}
                  disabled={isSavingMargin || globalMargin === '' || marginInvalid}
                >
                  {isSavingMargin ? 'Menyimpan...' : 'Simpan'}
                </button>
              </>
            );
          })()}
        </Card>
      )}
    </div>
  );
}
