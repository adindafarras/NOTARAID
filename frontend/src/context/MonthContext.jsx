// Context "bulan yang dipilih" dipakai bareng Dashboard & Riwayat Audit (persist ke localStorage). Juga
// menghitung opsi dropdown bulan (monthOptions) secara dinamis dari nota TERLAMA milik akun, supaya user
// selalu bisa memilih sampai ke bulan paling awal datanya, bukan dibatasi jendela 12 bulan tetap.
import { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import { getAllReceipts } from '../services/auditService';
import { generateMonthOptions } from '../utils/month';

const STORAGE_KEY = 'kiosnadya_selected_month';

const MonthContext = createContext();

export function useMonth() {
  return useContext(MonthContext);
}

function currentYearMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function MonthProvider({ children }) {
  const { currentUser } = useAuth();
  const [yearMonth, setYearMonth] = useState(() => {
    return localStorage.getItem(STORAGE_KEY) || currentYearMonth();
  });
  const [earliestMonth, setEarliestMonth] = useState(null);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, yearMonth);
  }, [yearMonth]);

  // Ambil bulan nota TERLAMA sekali per sesi login, jadi basis rentang dropdown MonthPicker.
  useEffect(() => {
    if (!currentUser) {
      setEarliestMonth(null);
      return;
    }
    let cancelled = false;
    getAllReceipts()
      .then((receipts) => {
        if (cancelled || !receipts?.length) return;
        const oldest = receipts.map((r) => r.date).sort()[0]?.slice(0, 7);
        if (oldest) setEarliestMonth(oldest);
      })
      .catch((err) => console.error('Gagal mengambil rentang bulan nota:', err));
    return () => {
      cancelled = true;
    };
  }, [currentUser]);

  const monthOptions = generateMonthOptions(earliestMonth);

  return (
    <MonthContext.Provider value={{ yearMonth, setYearMonth, monthOptions }}>
      {children}
    </MonthContext.Provider>
  );
}
