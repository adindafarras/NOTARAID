// Dropdown pemilih periode terhubung ke MonthContext, dipakai Dashboard/Riwayat Audit/Daftar Barang Kadaluarsa.
import { useEffect, useRef, useState } from 'react';
import { useMonth } from '../../context/MonthContext';
import { ALL_MONTHS_VALUE, ALL_MONTHS_LABEL, getMonthLabel } from '../../utils/month';
import './MonthPicker.css';

export default function MonthPicker({ className = '' }) {
  const { yearMonth, setYearMonth, monthOptions } = useMonth();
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

  const handleSelect = (value) => {
    setYearMonth(value);
    setIsOpen(false);
  };

  const isAll = yearMonth === ALL_MONTHS_VALUE;

  return (
    <div ref={rootRef} className={`month-picker ${className}`.trim()}>
      <button
        type="button"
        className={`month-picker-trigger ${isOpen ? 'month-picker-trigger--open' : ''}`.trim()}
        onClick={() => setIsOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
      >
        <span className="month-picker-value">{getMonthLabel(yearMonth)}</span>
        <span className={`month-picker-chevron ${isOpen ? 'month-picker-chevron--up' : ''}`.trim()}>
          <svg width="12" height="8" viewBox="0 0 12 8" fill="none">
            <path d="M1 1.5L6 6.5L11 1.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>

      {isOpen && (
        <ul className="month-picker-menu" role="listbox">
          <li
            role="option"
            aria-selected={isAll}
            className={`month-picker-option month-picker-option--all ${isAll ? 'month-picker-option--active' : ''}`.trim()}
            onClick={() => handleSelect(ALL_MONTHS_VALUE)}
          >
            {ALL_MONTHS_LABEL}
          </li>
          {monthOptions.map((m) => {
            const active = m.value === yearMonth;
            return (
              <li
                key={m.value}
                role="option"
                aria-selected={active}
                className={`month-picker-option ${active ? 'month-picker-option--active' : ''}`.trim()}
                onClick={() => handleSelect(m.value)}
              >
                {m.label}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
