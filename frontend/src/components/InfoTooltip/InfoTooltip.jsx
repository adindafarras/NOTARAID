// Ikon info kecil + tooltip (hover di desktop, tap-toggle di mobile). Dipakai kartu HPP di Riwayat Audit & Dashboard,
// menjelaskan kenapa HPP = Total Belanja Nota. Terhubung ke: pages/RiwayatAudit/SummaryCard.jsx, pages/Dashboard/SummaryCards.jsx
import { useEffect, useRef, useState } from 'react';
import './InfoTooltip.css';

function InfoIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="9" />
      <line x1="12" y1="11" x2="12" y2="16" strokeLinecap="round" />
      <circle cx="12" cy="7.4" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export default function InfoTooltip({ message, className = '', align = 'right', style }) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef(null);

  // Tutup tooltip kalau tap di luar — penting di mobile karena hover tidak berlaku.
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <span
      ref={rootRef}
      className={`info-tooltip ${className}`.trim()}
      style={style}
      onMouseEnter={() => setIsOpen(true)}
      onMouseLeave={() => setIsOpen(false)}
    >
      <button
        type="button"
        className="info-tooltip-trigger"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((v) => !v);
        }}
        aria-label="Info"
      >
        <InfoIcon />
      </button>
      {isOpen && (
        <span className={`info-tooltip-bubble info-tooltip-bubble--${align}`} role="tooltip">
          {message}
        </span>
      )}
    </span>
  );
}
