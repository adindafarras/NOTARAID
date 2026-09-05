// Modal input laporan barang kadaluarsa (qty+tanggal) dari halaman Daftar Produk. Terhubung ke: components/Modal/Modal.jsx
import { useState } from 'react';
import Modal from '../../components/Modal/Modal';

function todayISO() {
  return new Date().toISOString().split('T')[0];
}

// Di-remount lewat key={product?.id} tiap produk berganti, jadi state selalu mulai dari nilai awal.
export default function BarangKadaluarsaModal({ product, onClose, onConfirm, isSaving }) {
  const [quantity, setQuantity] = useState('');
  // Bulan/tahun dari tanggal ini menentukan masuk ke "Total Kerugian Barang Kadaluarsa" bulan mana.
  const [date, setDate] = useState(todayISO());

  const qtyNumber = Number(quantity);
  const isValid =
    quantity !== '' &&
    !Number.isNaN(qtyNumber) &&
    qtyNumber > 0 &&
    qtyNumber <= (product?.stok ?? 0) &&
    date !== '';

  return (
    <Modal isOpen={!!product} onClose={onClose} title="Laporan Barang Kadaluarsa" headerVariant="solid">
      {product && (
        <>
          <div className="dp-info-box">
            <span className="dp-info-label">Produk Terpilih</span>
            <strong className="dp-info-name">{product.itemName}</strong>
            <span className="dp-info-stock">Stok saat ini : {product.stok} Unit</span>
          </div>

          <div className="modal-field">
            <label>Masukkan Jumlah Barang yang Kadaluarsa</label>
            <input
              type="number"
              min="1"
              max={product.stok}
              autoFocus
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
            {quantity !== '' && qtyNumber > (product.stok ?? 0) && (
              <span className="modal-field-error">Jumlah melebihi stok tersedia.</span>
            )}
          </div>

          <div className="modal-field">
            <label>Tanggal Kadaluarsa</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
            <button className="btn-animated btn-secondary" onClick={onClose} disabled={isSaving}>
              Batal
            </button>
            <button
              className="btn-animated btn-primary"
              disabled={isSaving || !isValid}
              onClick={() => onConfirm(product.id, qtyNumber, date)}
            >
              {isSaving ? 'Menyimpan...' : 'Konfirmasi'}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
