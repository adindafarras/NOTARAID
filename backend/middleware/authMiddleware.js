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

  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Akses ditolak. Token tidak ditemukan.',
    });
  }

  const idToken = authHeader.slice(7);

  try {
    const decodedToken = await admin.auth().verifyIdToken(idToken);
    req.user = decodedToken; // berisi uid, dipakai semua controller
    next();
  } catch (error) {
    console.error('Verifikasi token gagal:', error.code);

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
