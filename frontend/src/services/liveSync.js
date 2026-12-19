// Terima notifikasi push "data berubah" dari server lewat Server-Sent Events (SSE), supaya perubahan
// yang dibuat di device/tab lain pada akun yang sama langsung tercermin di sini tanpa refresh manual
// (lihat NF-03). Satu koneksi SSE dipakai bersama untuk seluruh aplikasi (bukan per-halaman)
// supaya tidak membuka banyak koneksi paralel ke server. Terhubung ke: context/AuthContext.jsx (init),
// halaman-halaman yang fetch data (subscribe lewat onDataChanged).
import { auth } from '../firebaseConfig';
import api from './api';

let connection;
const listeners = new Set();

// fetch mendukung header otorisasi. Baca per baris karena pesan SSE dapat terpecah.
async function connect(user, signal) {
  while (!signal.aborted && auth.currentUser === user) {
    try {
      const token = await user.getIdToken();
      const response = await fetch(`${api.defaults.baseURL || ''}/events`, {
        signal, headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok || !response.body) throw new Error('SSE tidak tersedia');
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending = '';
      while (!signal.aborted) {
        const { done, value } = await reader.read();
        if (done || signal.aborted) break;
        const lines = (pending + value).split('\n');
        pending = lines.pop();
        for (const line of lines) {
          if (line.trim() === 'event: data-changed') listeners.forEach(cb => cb());
        }
      }
    } catch {
      if (signal.aborted) return;
    }
    if (!signal.aborted) await new Promise(resolve => setTimeout(resolve, 4000));
  }
}

export function initLiveSync(isLoggedIn) {
  connection?.abort();
  if (!isLoggedIn || !auth.currentUser) return;
  connection = new AbortController();
  connect(auth.currentUser, connection.signal);
}

// Dipanggil tiap halaman yang mau ikut auto-refresh saat ada perubahan data lintas device/tab.
// Kembalikan fungsi unsubscribe untuk dipanggil di cleanup useEffect.
export function onDataChanged(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}
