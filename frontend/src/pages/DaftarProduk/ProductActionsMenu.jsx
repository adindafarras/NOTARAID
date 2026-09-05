// Menu aksi per baris produk (Edit/Barang Kadaluarsa): dropdown desktop, bottom sheet mobile.
// Di-render via createPortal ke document.body supaya tidak terpotong overflow-x:auto pada wrapper tabel.
import { createPortal } from 'react-dom';
import editIcon from '../../assets/editproduk.svg';
import kadaluarsaIcon from '../../assets/kadaluarsa.svg';
import useIsMobile from '../../utils/useIsMobile';
import useBodyScrollLock from '../../utils/useBodyScrollLock';

export default function ProductActionsMenu({ product, anchorEl, onClose, onEdit, onKadaluarsa }) {
  const isMobile = useIsMobile(768);
  useBodyScrollLock(!!product);

  if (!product) return null;

  // anchorEl = tombol pemicu yang sudah ter-render; posisinya stabil, aman dihitung langsung di render.
  const rect = !isMobile && anchorEl ? anchorEl.getBoundingClientRect() : null;
  const menuStyle = rect
    ? { position: 'fixed', top: rect.bottom + 6, left: rect.right, transform: 'translateX(-100%)' }
    : undefined;

  return createPortal(
    <>
      <div className="dp-menu-overlay" onClick={onClose} />
      <div
        className={`dp-menu ${rect ? 'dp-menu--anchored-right' : ''}`.trim()}
        role="menu"
        style={menuStyle}
      >
        <button
          type="button"
          className="dp-menu-item"
          onClick={() => {
            onEdit(product);
            onClose();
          }}
        >
          <img src={editIcon} alt="" />
          Edit Produk
        </button>
        <button
          type="button"
          className="dp-menu-item dp-menu-item--danger"
          onClick={() => {
            onKadaluarsa(product);
            onClose();
          }}
        >
          <img src={kadaluarsaIcon} alt="" />
          Barang Kadaluarsa
        </button>
      </div>
    </>,
    document.body
  );
}
