// Modal generik input nominal manual (dipakai Biaya Operasional & Pendapatan Lain). Terhubung ke: components/Modal/Modal.jsx, utils/indoNumber.js
import { useState } from 'react';
import Modal from '../../components/Modal/Modal';
import { sanitizeIndoNumberInput, parseIndoNumber, formatIndoNumberForInput } from '../../utils/indoNumber';

// Parent me-render komponen ini hanya saat dibutuhkan, supaya mount/unmount alami reset state input.
export default function ManualEntryModal({
  title,
  periodLabel,
  description,
  example,
  fieldLabel,
  initialValue,
  onClose,
  onConfirm,
  isSaving,
}) {
  const [value, setValue] = useState(formatIndoNumberForInput(initialValue ?? ''));
  const numericValue = parseIndoNumber(value);

  const isValid = value !== '' && !Number.isNaN(numericValue) && numericValue >= 0;

  return (
    <Modal isOpen title={title} headerVariant="solid" onClose={onClose}>
      <div className="ra-modal-period">Periode: {periodLabel}</div>

      <div className="ra-modal-desc">
        <p>{description}</p>
        <p className="ra-modal-example">Contoh: {example}</p>
      </div>

      <div className="modal-field">
        <label>{fieldLabel}</label>
        <input
          type="text"
          inputMode="decimal"
          placeholder="cth. 20.000"
          autoFocus
          value={value}
          onChange={(e) => setValue(sanitizeIndoNumberInput(e.target.value))}
        />
      </div>

      <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
        <button className="btn-animated btn-secondary" onClick={onClose} disabled={isSaving}>
          Batal
        </button>
        <button
          className="btn-animated btn-primary"
          disabled={isSaving || !isValid}
          onClick={() => onConfirm(numericValue)}
        >
          {isSaving ? 'Menyimpan...' : 'Konfirmasi'}
        </button>
      </div>
    </Modal>
  );
}
