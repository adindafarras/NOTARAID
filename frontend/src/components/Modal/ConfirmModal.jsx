// Modal konfirmasi Ya/Tidak generik. Terhubung ke: components/Modal/Modal.jsx
import Modal from './Modal';

export default function ConfirmModal({ isOpen, title, message, onCancel, onConfirm, confirmLabel = 'Ya', isLoading }) {
  return (
    <Modal isOpen={isOpen} onClose={onCancel} title={title}>
      <p style={{ fontSize: '14px', color: '#4D4D4D', margin: 0 }}>{message}</p>
      <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
        <button className="btn-animated btn-secondary" onClick={onCancel} disabled={isLoading}>
          Tidak
        </button>
        <button className="btn-animated btn-primary" onClick={onConfirm} disabled={isLoading}>
          {isLoading ? 'Memproses...' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
