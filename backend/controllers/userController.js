// Handler profil user. Terhubung ke: services/userServices.js, routes/userRoutes.js
const userService = require('../services/userServices');

// GET /api/user/profile — ambil profil user login (uid dari token).
const getProfile = async (req, res) => {
  try {
    const { uid } = req.user;

    const profile = await userService.getUserProfile(uid);

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: 'Profil belum dibuat. Silakan lengkapi onboarding.',
      });
    }

    return res.status(200).json({
      success: true,
      data: profile,
    });
  } catch (error) {
    console.error('Error getProfile:', error);
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat mengambil profil.',
    });
  }
};

// POST /api/user/profile — simpan namaWarung (onboarding atau edit).
const setProfile = async (req, res) => {
  try {
    const { uid, email } = req.user;
    const { namaWarung } = req.body;

    if (!namaWarung || namaWarung.trim() === '') {
      return res.status(400).json({
        success: false,
        message: 'Nama warung tidak boleh kosong.',
      });
    }

    const savedProfile = await userService.setUserProfile(uid, {
      namaWarung: namaWarung.trim(),
      email,
    });

    return res.status(200).json({
      success: true,
      message: 'Profil berhasil disimpan.',
      data: savedProfile,
    });
  } catch (error) {
    console.error('Error setProfile:', error);
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat menyimpan profil.',
    });
  }
};

module.exports = {
  getProfile,
  setProfile,
};
