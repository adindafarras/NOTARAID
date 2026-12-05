// Modal edit produk (Nama/Harga Beli/Harga Jual/Margin/Stok). Terhubung ke: components/Modal/Modal.jsx
import { useState } from 'react';
import Modal from '../../components/Modal/Modal';
import { PRODUCT_CATEGORIES } from '../../utils/categories';

// Margin adalah angka turunan (hargaJual = hargaBeli*(1+margin/100)), tidak tersimpan di backend.
function computeMargin(hargaBeli, hargaJual) {
  const beli = Number(hargaBeli);
  const jual = Number(hargaJual);
  if (!beli) return '0';
  return String(Math.round(((jual - beli) / beli) * 100 * 100) / 100);
}

function computeHargaJual(hargaBeli, margin) {
  const beli = Number(hargaBeli);
  const m = Number(margin);
  return String(Math.round(beli * (1 + m / 100)));
}

// Di-remount lewat key={product?.id} dari parent tiap kali produk berganti, jadi state aman diinit dari props sekali.
export default function EditProdukModal({ product, onClose, onSave, isSaving, onRequestDelete }) {
  const [itemName, setItemName] = useState(product?.itemName ?? '');
  const [kategori, setKategori] = useState(product?.kategori ?? '');
  const [hargaBeli, setHargaBeli] = useState(String(product?.hargaBeli ?? ''));
  const [hargaJual, setHargaJual] = useState(String(product?.hargaJual ?? ''));
  const [margin, setMargin] = useState(computeMargin(product?.hargaBeli, product?.hargaJual));
  const [stok, setStok] = useState(String(product?.stok ?? ''));

  const handleHargaBeliChange = (value) => {
    setHargaBeli(value);
    setMargin(computeMargin(value, hargaJual));
  };

  const handleHargaJualChange = (value) => {
    setHargaJual(value);
    setMargin(computeMargin(hargaBeli, value));
  };

  const handleMarginChange = (value) => {
    setMargin(value);
    setHargaJual(computeHargaJual(hargaBeli, value));
  };

  const isValid =
    itemName.trim() !== '' &&
    hargaBeli !== '' &&
    !Number.isNaN(Number(hargaBeli)) &&
    hargaJual !== '' &&
    !Number.isNaN(Number(hargaJual)) &&
    stok !== '' &&
    !Number.isNaN(Number(stok));

  return (
    <Modal isOpen={!!product} onClose={onClose} title="Edit Produk" headerVariant="solid">
      {product && (
        <>
          <div className="modal-field">
            <label>Nama Produk</label>
            <input type="text" value={itemName} onChange={(e) => setItemName(e.target.value)} autoFocus />
          </div>

          <div className="modal-field">
            <label>Kategori Produk</label>
            <select value={kategori} onChange={(e) => setKategori(e.target.value)}>
              <option value="">-- Pilih Kategori --</option>
              {PRODUCT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="modal-field-row">
            <div className="modal-field">
              <label>Harga Beli (Rp)</label>
              <input
                type="number"
                min="0"
                value={hargaBeli}
                onChange={(e) => handleHargaBeliChange(e.target.value)}
              />
            </div>
            <div className="modal-field">
              <label>Harga Jual (Rp)</label>
              <input
                type="number"
                min="0"
                value={hargaJual}
                onChange={(e) => handleHargaJualChange(e.target.value)}
              />
            </div>
          </div>

          <div className="modal-field-row">
            <div className="modal-field">
              <label>Margin (%)</label>
              <input
                type="number"
                value={margin}
                onChange={(e) => handleMarginChange(e.target.value)}
              />
            </div>
            <div className="modal-field">
              <label>Stok</label>
              <input type="number" min="0" value={stok} onChange={(e) => setStok(e.target.value)} />
            </div>
          </div>

          <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
            <button className="btn-animated btn-secondary" onClick={onClose} disabled={isSaving}>
              Batal
            </button>
            <button
              className="btn-animated btn-primary"
              disabled={isSaving || !isValid}
              onClick={() =>
                onSave(product.id, {
                  itemName: itemName.trim(),
                  kategori,
                  hargaBeli: Number(hargaBeli),
                  hargaJual: Number(hargaJual),
                  stok: Number(stok),
                })
              }
            >
              {isSaving ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>

          <div className="dp-delete-product-row">
            <button
              type="button"
              className="dp-delete-product-btn"
              onClick={() => onRequestDelete(product)}
              disabled={isSaving}
            >
              Hapus Produk
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
