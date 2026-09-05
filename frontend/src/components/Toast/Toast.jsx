// Toast notifikasi tunggal, dikontrol dari state parent: { message, type } | null.
import { useEffect } from 'react';
import './Toast.css';

export default function Toast({ toast, onClose, duration = 2500 }) {
  // Auto-tutup setelah duration ms.
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(onClose, duration);
    return () => clearTimeout(timer);
  }, [toast, onClose, duration]);

  if (!toast) return null;

  return (
    <div className={`toast toast--${toast.type || 'info'}`} role="status">
      <span>{toast.message}</span>
      <button className="toast-close" onClick={onClose} aria-label="Tutup notifikasi">
        &times;
      </button>
    </div>
  );
}
