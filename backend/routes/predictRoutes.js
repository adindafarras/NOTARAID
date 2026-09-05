// Route prediksi laba (regresi linier). Terhubung ke: controllers/predictController.js
const express = require('express');
const router = express.Router();
const { getPredictionLaba } = require('../controllers/predictController');

router.get('/laba', getPredictionLaba);

module.exports = router;
