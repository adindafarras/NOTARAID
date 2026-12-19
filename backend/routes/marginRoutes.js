// Route rekomendasi & retraining margin berbasis Random Forest. Terhubung ke: controllers/marginController.js
const express = require('express');
const router = express.Router();
const { recommendMargins, retrainMarginModel } = require('../controllers/marginController');

router.post('/recommend', recommendMargins);
router.post('/retrain', retrainMarginModel);

module.exports = router;
