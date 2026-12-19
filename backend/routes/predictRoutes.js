// Route prediksi laba (Ridge Regression & regresi linier). Terhubung ke: controllers/predictController.js
const express = require('express');
const router = express.Router();
const { getPredictionLaba, retrainRidgeLaba } = require('../controllers/predictController');

router.get('/status', require('../services/trainingScheduler').status);
router.get('/laba', getPredictionLaba);
router.post('/ridge/retrain', retrainRidgeLaba);

module.exports = router;
