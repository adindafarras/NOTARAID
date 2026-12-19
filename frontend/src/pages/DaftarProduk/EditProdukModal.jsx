// Modal edit produk (Nama/Kategori/Harga Beli/Harga Jual/Margin/Stok). Terhubung ke: components/Modal/Modal.jsx
import { useState } from 'react';
import Modal from '../../components/Modal/Modal';
import CategorySelect from '../../components/CategorySelect/CategorySelect';
import {
  INPUT_LIMITS,
  sanitizeIndoNumberInput,
  sanitizeIntegerInput,
  sanitizeDecimalInput,
  parseIndoNumber,
  parseDecimalInput,
  formatIndoNumberForInput,
} from '../../utils/indoNumber';
import { PRODUCT_CATEGORIES } from '../../utils/categories';
import { formatInvoicePrice } from '../../utils/invoicePrice';

// Margin adalah angka turunan (hargaJual = hargaBeli*(1+margin/100)), tidak tersimpan di backend.
function computeMargin(hargaBeliNum, hargaJualNum) {
  if (
    Number.isNaN(hargaBeliNum) ||
    Number.isNaN(hargaJualNum) ||
    hargaBeliNum <= 0
  ) {
    return '0';
  }
  const pct = Math.round(((hargaJualNum - hargaBeliNum) / hargaBeliNum) * 100 * 100) / 100;
  return String(pct).replace('.', ',');
}

// Di-remount lewat key={product?.id} dari parent tiap kali produk berganti, jadi state aman diinit dari props sekali.
export default function EditProdukModal({ product, onClose, onSave, isSaving, onRequestDelete }) {
  const [itemName, setItemName] = useState(product?.itemName ?? '');
  const [kategori, setKategori] = useState(product?.kategori ?? '');
  const [hargaBeli, setHargaBeli] = useState(
    product?.hargaBeli != null ? formatIndoNumberForInput(product.hargaBeli) : ''
  );
  const [hargaJual, setHargaJual] = useState(
    product?.hargaJual != null ? formatIndoNumberForInput(product.hargaJual) : ''
  );
  const [margin, setMargin] = useState(
    computeMargin(Number(product?.hargaBeli), Number(product?.hargaJual))
  );
  const [stok, setStok] = useState(product?.stok != null ? String(product.stok) : '');

  const beliNum = parseIndoNumber(hargaBeli);
  const jualNum = parseIndoNumber(hargaJual);
  const marginNum = parseDecimalInput(margin);
  const stokNum = stok === '' ? NaN : Number(stok);

  const handleHargaBeliChange = (raw) => {
    const clean = sanitizeIndoNumberInput(raw);
    setHargaBeli(clean);
    const nextBeli = parseIndoNumber(clean);
    setMargin(computeMargin(nextBeli, jualNum));
  };

  const handleHargaJualChange = (raw) => {
    const clean = sanitizeIndoNumberInput(raw);
    setHargaJual(clean);
    const nextJual = parseIndoNumber(clean);
    setMargin(computeMargin(beliNum, nextJual));
  };

  const handleMarginChange = (raw) => {
    const clean = sanitizeDecimalInput(raw, { maxIntDigits: 4, maxDecDigits: 2 });
    setMargin(clean);
    const nextMargin = parseDecimalInput(clean);
    if (!Number.isNaN(beliNum) && beliNum > 0 && !Number.isNaN(nextMargin) && nextMargin >= 0) {
      setHargaJual(formatIndoNumberForInput(Math.round(beliNum * (1 + nextMargin / 100))));
    }
  };

  const beliError =
    hargaBeli === ''
      ? null
      : Number.isNaN(beliNum) || beliNum < INPUT_LIMITS.MIN_PRICE
        ? `Harga beli minimal Rp ${INPUT_LIMITS.MIN_PRICE}.`
        : beliNum > INPUT_LIMITS.MAX_PRICE
          ? `Harga beli maksimal Rp ${INPUT_LIMITS.MAX_PRICE.toLocaleString('id-ID')}.`
          : null;

  let jualError = null;
  if (hargaJual !== '') {
    if (Number.isNaN(jualNum) || jualNum < INPUT_LIMITS.MIN_PRICE) {
      jualError = `Harga jual minimal Rp ${INPUT_LIMITS.MIN_PRICE}.`;
    } else if (jualNum > INPUT_LIMITS.MAX_PRICE) {
      jualError = `Harga jual maksimal Rp ${INPUT_LIMITS.MAX_PRICE.toLocaleString('id-ID')}.`;
    } else if (!Number.isNaN(beliNum) && beliNum >= INPUT_LIMITS.MIN_PRICE && jualNum < beliNum) {
      jualError = 'Harga jual tidak boleh lebih kecil dari harga beli.';
    }
  }

  const marginError =
    margin !== '' &&
    !jualError &&
    (Number.isNaN(marginNum) || marginNum < INPUT_LIMITS.MIN_MARGIN || marginNum > INPUT_LIMITS.MAX_MARGIN)
      ? `Margin harus antara ${INPUT_LIMITS.MIN_MARGIN}% – ${INPUT_LIMITS.MAX_MARGIN}%.`
      : null;

  const stokError =
    stok !== '' &&
    (Number.isNaN(stokNum) || stokNum < INPUT_LIMITS.MIN_STOK || stokNum > INPUT_LIMITS.MAX_STOK)
      ? `Stok harus antara ${INPUT_LIMITS.MIN_STOK} – ${INPUT_LIMITS.MAX_STOK.toLocaleString('id-ID')}.`
      : null;

  const isValid =
    itemName.trim() !== '' &&
    hargaBeli !== '' &&
    !beliError &&
    hargaJual !== '' &&
    !jualError &&
    margin !== '' &&
    !marginError &&
    stok !== '' &&
    !stokError;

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
            <CategorySelect
              value={kategori}
              onChange={setKategori}
              options={PRODUCT_CATEGORIES}
              placeholder="-- Pilih Kategori --"
              ariaLabel="Kategori produk"
            />
          </div>

          <div className="modal-field">
            <label htmlFor="edit-product-invoice-price">Harga Beli Nota</label>
            <input id="edit-product-invoice-price" type="text" readOnly value={formatInvoicePrice(product.invoicePrice)} />
          </div>

          <div className="modal-field-row">
            <div className="modal-field">
              <label>Harga Beli Satuan (Rp)</label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="cth. 2.500"
                className={beliError ? 'modal-field-input--error' : ''}
                value={hargaBeli}
                onChange={(e) => handleHargaBeliChange(e.target.value)}
              />
              {beliError && <span className="modal-field-error">{beliError}</span>}
            </div>
            <div className="modal-field">
              <label>Harga Jual Satuan (Rp)</label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="cth. 3.000"
                className={jualError ? 'modal-field-input--error' : ''}
                value={hargaJual}
                onChange={(e) => handleHargaJualChange(e.target.value)}
              />
              {jualError && <span className="modal-field-error">{jualError}</span>}
            </div>
          </div>

          <div className="modal-field-row">
            <div className="modal-field">
              <label>Margin (%)</label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="0 – 100"
                className={marginError ? 'modal-field-input--error' : ''}
                value={margin}
                onChange={(e) => handleMarginChange(e.target.value)}
              />
              {marginError && <span className="modal-field-error">{marginError}</span>}
            </div>
            <div className="modal-field">
              <label>Stok</label>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder="0 – 1.000"
                className={stokError ? 'modal-field-input--error' : ''}
                value={stok}
                onChange={(e) => setStok(sanitizeIntegerInput(e.target.value, 5))}
              />
              {stokError && <span className="modal-field-error">{stokError}</span>}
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
                  hargaBeli: beliNum,
                  hargaJual: jualNum,
                  stok: stokNum,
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
