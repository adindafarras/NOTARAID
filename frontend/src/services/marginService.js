// Panggilan API model ML CRISP-DM: rekomendasi & retrain Random Forest Margin + retrain Ridge Laba.
// Terhubung ke: services/api.js, pages/ScanNota/ScanNota.jsx, pages/Dashboard/ProfitChart.jsx
import api from './api';

export async function recommendMargins({ receiptId = null, receiptDate = null, items = [] }) {
  const res = await api.post('/margin/recommend', {
    receiptId,
    receiptDate,
    items,
  });
  return res.data.data;
}

export async function retrainMarginModel() {
  const res = await api.post('/margin/retrain', {}, { timeout: 610000 });
  return res.data.data;
}

export async function retrainRidgeModel() {
  const res = await api.post('/predict/ridge/retrain', {}, { timeout: 610000 });
  window.dispatchEvent(new Event('model-updated'));
  return res.data.data;
}
