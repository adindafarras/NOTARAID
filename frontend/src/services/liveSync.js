// Terima notifikasi push "data berubah" dari server lewat Server-Sent Events (SSE), supaya perubahan
// yang dibuat di device/tab lain pada akun yang sama langsung tercermin di sini tanpa refresh manual
// (lihat NF-03). Satu koneksi EventSource dipakai bersama untuk seluruh aplikasi (bukan per-halaman)
// supaya tidak membuka banyak koneksi paralel ke server. Terhubung ke: context/AuthContext.jsx (init),
// halaman-halaman yang fetch data (subscribe lewat onDataChanged).
import { auth } from '../firebaseConfig';
import api from './api';

let eventSource = null;
const listeners = new Set();

async function connect() {
  if (eventSource) return;
  const user = auth.currentUser;
  if (!user) return;

  // EventSource bawaan browser tidak bisa menyetel header Authorization, jadi token dikirim lewat
  // query string — tetap diverifikasi via Firebase Admin persis sama seperti request axios biasa
  // (lihat middleware/authMiddleware.js, jalur khusus untuk GET /events).
  const token = await user.getIdToken();
  const base = api.defaults.baseURL || '';
  const url = `${base}/events?token=${encodeURIComponent(token)}`;

  eventSource = new EventSource(url);
  eventSource.addEventListener('data-changed', () => {
    listeners.forEach((cb) => cb());
  });
  // Tidak perlu penanganan manual di sini — EventSource otomatis reconnect sendiri kalau koneksi putus.
}

function disconnect() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
}

// Dipanggil sekali di AuthContext mengikuti status login (true saat login, false saat logout).
export function initLiveSync(isLoggedIn) {
  if (isLoggedIn) connect();
  else disconnect();
}

// Dipanggil tiap halaman yang mau ikut auto-refresh saat ada perubahan data lintas device/tab.
// Kembalikan fungsi unsubscribe untuk dipanggil di cleanup useEffect.
export function onDataChanged(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}
