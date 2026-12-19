// Context "bulan yang dipilih" dipakai bareng Dashboard & Riwayat Audit (persist ke localStorage). Juga
// menghitung opsi dropdown bulan (monthOptions) secara dinamis dari nota TERLAMA milik akun, supaya user
// selalu bisa memilih sampai ke bulan paling awal datanya, bukan dibatasi jendela 12 bulan tetap.
import { MonthContext } from "./MonthContext";
import { useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import { getAllReceipts } from '../services/auditService';
import { generateMonthOptions } from '../utils/month';

const STORAGE_KEY = 'kiosnadya_selected_month';



function currentYearMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function MonthProvider({ children }) {
  const { currentUser } = useAuth();
  return <AccountMonth key={currentUser?.uid || 'guest'} currentUser={currentUser}>{children}</AccountMonth>;
}

function AccountMonth({ children, currentUser }) {
  const storageKey = STORAGE_KEY + ":" + (currentUser?.uid || "guest");
  const [yearMonth, setYearMonth] = useState(() => {
    return localStorage.getItem(storageKey) || currentYearMonth();
  });
  const [earliestMonth, setEarliestMonth] = useState(null);

  useEffect(() => {
    localStorage.setItem(storageKey, yearMonth);
  }, [yearMonth, storageKey]);

  // Ambil bulan nota TERLAMA sekali per sesi login, jadi basis rentang dropdown MonthPicker.
  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;
    getAllReceipts()
      .then((receipts) => {
        if (cancelled || !receipts?.length) return;
        const oldest = receipts.map((r) => r.date).sort()[0]?.slice(0, 7);
        if (oldest) setEarliestMonth(oldest);
      })
      .catch((err) => console.error('Gagal mengambil rentang bulan nota:', err.response?.status || err.code));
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
