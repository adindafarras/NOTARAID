// Verifikasi Firebase ID Token dari header Authorization, isi req.user. Dipakai global di index.js.
const admin = require('firebase-admin');

const authMiddleware = async (req, res, next) => {
  // GET /ocr tidak didukung, kasih pesan jelas duluan sebelum cek token.
  if (req.path === '/ocr' && req.method === 'GET') {
    return res.status(405).json({
      success: false,
      message: 'Endpoint OCR hanya mendukung POST dengan file gambar. Gunakan form-data field image dan sertakan Authorization Bearer token yang valid.',
    });
  }

  const authHeader = req.headers.authorization;

  // EventSource (SSE) bawaan browser tidak bisa menyetel header custom, jadi endpoint /events
  // menerima token lewat query string sebagai jalur alternatif — tetap diverifikasi persis sama
  // lewat Firebase Admin di bawah, cuma beda cara transportasinya.
  const isSseRequest = req.path === '/events' && req.method === 'GET';
  const queryToken = isSseRequest ? req.query.token : null;

  if ((!authHeader || !authHeader.startsWith('Bearer ')) && !queryToken) {
    return res.status(401).json({
      success: false,
      message: 'Akses ditolak. Token tidak ditemukan.',
    });
  }

  const idToken = queryToken || authHeader.split('Bearer ')[1];

  try {
    const decodedToken = await admin.auth().verifyIdToken(idToken);
    req.user = decodedToken; // berisi uid, dipakai semua controller
    next();
  } catch (error) {
    console.error('Verifikasi token gagal:', error.message);

    if (error.code === 'auth/id-token-expired') {
      return res.status(401).json({
        success: false,
        message: 'Sesi telah berakhir, silakan login kembali.',
      });
    }

    return res.status(401).json({
      success: false,
      message: 'Token tidak valid.',
    });
  }
};

module.exports = authMiddleware;
