// Toast notifikasi tunggal, dikontrol dari state parent: { message, type, title?, detail?, persistent? } | null.
import { useEffect } from 'react';
import './Toast.css';

export default function Toast({ toast, onClose, duration = 2500 }) {
  const isErrorOrWarning = toast?.type === 'error' || toast?.type === 'warning';
  const isPersistent = Boolean(toast?.persistent) || isErrorOrWarning;

  // Auto-tutup hanya untuk notifikasi non-persisten (success/info); error & warning tetap tampil sampai user klik x.
  useEffect(() => {
    if (!toast || isPersistent) return;
    const timer = setTimeout(onClose, duration);
    return () => clearTimeout(timer);
  }, [toast, isPersistent, onClose, duration]);

  if (!toast) return null;

  return (
    <div
      className={`toast toast--${toast.type || 'info'}`}
      role={isErrorOrWarning ? 'alert' : 'status'}
      aria-live={isErrorOrWarning ? 'assertive' : 'polite'}
    >
      <div className="toast-content">
        {toast.title && <div className="toast-title">{toast.title}</div>}
        <div className="toast-message">{toast.message}</div>
        {toast.detail && <div className="toast-detail">{toast.detail}</div>}
      </div>
      <button type="button" className="toast-close" onClick={onClose} aria-label="Tutup notifikasi">
        &times;
      </button>
    </div>
  );
}
