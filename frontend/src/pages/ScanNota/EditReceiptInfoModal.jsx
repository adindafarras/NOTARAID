// Modal edit Nama Supplier & Tanggal Belanja nota. Terhubung ke: components/Modal/Modal.jsx
import { useState } from 'react';
import Modal from '../../components/Modal/Modal';

const fieldStyle = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: '8px',
  border: '2px solid #F7D6DD',
  fontSize: '14px',
  boxSizing: 'border-box',
  fontFamily: 'inherit',
};

const labelStyle = { fontSize: '13px', fontWeight: 600, color: '#4D4D4D', margin: '0 0 4px' };

// Total Belanja Nota sengaja tidak ada di sini — nilainya mengikuti total item di tabel (ReceiptInfoPanel.jsx).
function EditReceiptInfoForm({ initialSupplierName, initialDate, onClose, onConfirm, isSaving }) {
  const [supplierName, setSupplierName] = useState(initialSupplierName || '');
  const [date, setDate] = useState(initialDate || '');

  const isValid = supplierName.trim() !== '' && date !== '';

  const handleSubmit = () => {
    if (!isValid) return;
    onConfirm(supplierName.trim(), date);
  };

  return (
    <>
      <div>
        <p style={labelStyle}>Nama Supplier</p>
        <input
          type="text"
          autoFocus
          value={supplierName}
          onChange={(e) => setSupplierName(e.target.value)}
          placeholder="cth. CV Mega Artha Semesta"
          style={fieldStyle}
        />
      </div>

      <div>
        <p style={labelStyle}>Tanggal Belanja</p>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          style={fieldStyle}
        />
      </div>

      <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
        <button className="btn-animated btn-secondary" onClick={onClose} disabled={isSaving}>
          Batal
        </button>
        <button
          className="btn-animated btn-primary"
          onClick={handleSubmit}
          disabled={isSaving || !isValid}
        >
          {isSaving ? 'Menyimpan...' : 'Simpan'}
        </button>
      </div>
    </>
  );
}

export default function EditReceiptInfoModal({ isOpen, initialSupplierName, initialDate, onClose, onConfirm, isSaving }) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Edit Informasi Nota">
      {isOpen && (
        <EditReceiptInfoForm
          key={`${initialSupplierName || ''}-${initialDate || ''}`}
          initialSupplierName={initialSupplierName}
          initialDate={initialDate}
          onClose={onClose}
          onConfirm={onConfirm}
          isSaving={isSaving}
        />
      )}
    </Modal>
  );
}
