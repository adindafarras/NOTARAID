// Kartu upload file nota (drag&drop atau pilih file), validasi tipe JPG/PNG/PDF. Terhubung ke: components/Card.jsx
import { useRef, useState } from 'react';
import Card from '../../components/Card';
import fileIcon from '../../assets/file.svg';
import xIcon from '../../assets/x.svg';

const ACCEPTED_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
  'application/pdf',
  'application/x-pdf',
];
const ACCEPTED_EXT_REGEX = /\.(jpe?g|png|heic|heif|pdf)$/i;
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

export default function UploadCard({ onFileSelected, onClose, onInvalidFile, title, subtitle }) {
  const inputRef = useRef(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const validateAndSelect = (file) => {
    if (!file) return;
    if (file.size === 0) {
      onInvalidFile(
        'File yang dipilih kosong. Silakan pilih file nota yang lain.',
        'File Nota Tidak Bisa Dibaca'
      );
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      onInvalidFile(
        'Ukuran file maksimal 10 MB. Coba perkecil ukuran file atau foto ulang nota.',
        'Ukuran File Terlalu Besar'
      );
      return;
    }
    const hasAcceptedExt = ACCEPTED_EXT_REGEX.test(file.name || '');
    if (!ACCEPTED_TYPES.includes(file.type) && !hasAcceptedExt) {
      onInvalidFile(
        'Gunakan file foto (JPG, PNG, HEIC) atau dokumen PDF.',
        'Format File Tidak Didukung'
      );
      return;
    }
    onFileSelected(file);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    validateAndSelect(e.dataTransfer.files?.[0]);
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
      <Card style={{ maxWidth: '480px', width: '100%', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Baris tersendiri (bukan absolute) supaya ada jarak dari garis dashed di bawahnya. */}
        <div
          style={{
            display: 'flex',
            justifyContent: title ? 'space-between' : 'flex-end',
            alignItems: 'flex-start',
            gap: '12px',
          }}
        >
          {title && (
            <div>
              <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: '#000000' }}>{title}</h3>
              {subtitle && (
                <p style={{ fontSize: '12px', color: '#8a8a8a', margin: '4px 0 0' }}>{subtitle}</p>
              )}
            </div>
          )}
          <button
            onClick={onClose}
            aria-label="Tutup"
            className="btn-animated"
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              width: '28px',
              height: '28px',
              padding: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <img src={xIcon} alt="Tutup" style={{ width: '14px', height: '14px' }} />
          </button>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
          style={{
            border: `2px dashed ${isDragOver ? '#F3B4C5' : '#E8C4CD'}`,
            borderRadius: '16px',
            padding: '48px 24px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '16px',
            background: isDragOver ? '#FFF5F7' : 'transparent',
            transition: 'background 200ms ease-in-out, border-color 200ms ease-in-out',
          }}
        >
          <img src={fileIcon} alt="" style={{ width: '40px', height: '40px' }} />
          <p style={{ fontSize: '15px', fontWeight: 600, color: '#333333', margin: 0, textAlign: 'center' }}>
            Tarik dan Lepas File Nota di Sini
          </p>
          <p style={{ fontSize: '12px', color: '#8a8a8a', margin: '-8px 0 0', textAlign: 'center' }}>
            Mendukung JPG, JPEG, PNG, HEIC, dan PDF (maks. 10 MB)
          </p>
          <button className="btn-animated btn-primary" onClick={() => inputRef.current?.click()}>
            Pilih File
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.heic,.heif,.pdf,image/jpeg,image/png,image/heic,image/heif,application/pdf"
            style={{ display: 'none' }}
            onChange={(e) => {
              validateAndSelect(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </Card>
    </div>
  );
}
