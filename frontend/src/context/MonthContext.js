// Akses konteks bulan pilihan akun.
import { createContext, useContext } from "react";

export const MonthContext = createContext();

export function useMonth() {
  return useContext(MonthContext);
}
