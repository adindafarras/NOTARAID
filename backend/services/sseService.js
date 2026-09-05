// Kelola koneksi Server-Sent Events (SSE) per pengguna untuk mendorong notifikasi "data berubah" ke
// semua tab/device yang sedang login dengan akun yang sama — supaya perubahan di satu device langsung
// tercermin di device lain tanpa perlu refresh manual (lihat NF-03). Terhubung ke: index.js (endpoint
// GET /api/events), services/firestoreService.js (pemicu broadcast setelah tiap mutasi data).
const clientsByUser = new Map(); // userId -> Set<res>

function addClient(userId, res) {
  if (!clientsByUser.has(userId)) clientsByUser.set(userId, new Set());
  clientsByUser.get(userId).add(res);
}

function removeClient(userId, res) {
  const set = clientsByUser.get(userId);
  if (!set) return;
  set.delete(res);
  if (set.size === 0) clientsByUser.delete(userId);
}

// Beritahu semua koneksi aktif milik userId (semua tab/device) bahwa data berubah.
function broadcast(userId) {
  const set = clientsByUser.get(userId);
  if (!set) return;
  for (const res of set) {
    res.write('event: data-changed\ndata: {}\n\n');
  }
}

module.exports = { addClient, removeClient, broadcast };
