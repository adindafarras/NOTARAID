// Shell modal generik dipakai semua modal di app. headerVariant: 'default' | 'solid' (judul latar pink).
// PENTING: klik overlay TIDAK menutup modal (disengaja, cegah kehilangan input form yang belum disimpan)
// — hanya tombol X header atau tombol aksi eksplisit (Batal/Simpan) yang menutup.
import xIcon from '../../assets/x.svg';
import useBodyScrollLock from '../../utils/useBodyScrollLock';
import './Modal.css';

export default function Modal({ isOpen, onClose, title, children, maxWidth = '420px', headerVariant = 'default' }) {
  useBodyScrollLock(isOpen);

  if (!isOpen) return null;

  return (
    <div className="modal-overlay">
      <div className="modal-card" style={{ maxWidth }}>
        <div className={`modal-header ${headerVariant === 'solid' ? 'modal-header--solid' : ''}`}>
          <h3 className="modal-title">{title}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Tutup">
            <img src={xIcon} alt="Tutup" />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
