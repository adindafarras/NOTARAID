// Route profil user (namaWarung). Sudah terproteksi authMiddleware global di index.js.
// Terhubung ke: controllers/userController.js
const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');

router.get('/profile', userController.getProfile);
router.post('/profile', userController.setProfile);

module.exports = router;
