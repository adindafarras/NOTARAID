// Dropdown filter status nota — custom (bukan <select> native), gaya konsisten dengan MonthPicker.
// Terhubung ke: RiwayatAudit.jsx, RiwayatAudit.css (kelas ra-status-dd-*)
import { useEffect, useRef, useState } from 'react';

const OPTIONS = [
  { value: 'all', label: 'Semua Status' },
  { value: 'Terverifikasi', label: 'Terverifikasi' },
  { value: 'Draft', label: 'Belum Diverifikasi' },
];

export default function StatusFilterDropdown({ value, onChange, counts }) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const activeOption = OPTIONS.find((o) => o.value === value) ?? OPTIONS[0];
  const activeCount = counts?.[value] ?? 0;

  const handleSelect = (v) => {
    onChange(v);
    setIsOpen(false);
  };

  return (
    <div ref={rootRef} className="ra-status-filter">
      <span className="ra-status-filter-label">Status</span>
      <div className="ra-status-dd">
        <button
          type="button"
          className={`ra-status-dd-trigger ${isOpen ? 'ra-status-dd-trigger--open' : ''}`.trim()}
          onClick={() => setIsOpen((v) => !v)}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-label="Filter status nota"
        >
          <span className="ra-status-dd-value">{activeOption.label} ({activeCount})</span>
          <span className={`ra-status-dd-chevron ${isOpen ? 'ra-status-dd-chevron--up' : ''}`.trim()}>
            <svg width="12" height="8" viewBox="0 0 12 8" fill="none">
              <path d="M1 1.5L6 6.5L11 1.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </button>

        {isOpen && (
          <ul className="ra-status-dd-menu" role="listbox">
            {OPTIONS.map((opt) => {
              const active = opt.value === value;
              return (
                <li
                  key={opt.value}
                  role="option"
                  aria-selected={active}
                  className={`ra-status-dd-option ${active ? 'ra-status-dd-option--active' : ''}`.trim()}
                  onClick={() => handleSelect(opt.value)}
                >
                  {opt.label} ({counts?.[opt.value] ?? 0})
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
