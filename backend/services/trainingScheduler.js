// Membaca nota per UID dan menjadwalkan training di layanan Python secara berurutan.
const { db } = require('../firebase');
const { getAllVerifiedReceipts } = require('./firestoreService');
const { summarizeReceiptsForRidge } = require('../controllers/predictController');
const { buildTrainingItems } = require('../controllers/marginController');
const ml = require('./mlServiceClient');

const enabled = process.env.ML_AUTO_RETRAIN !== 'false';
let running = false;

// Jangan menerima UID atau snapshot training dari badan permintaan klien.
async function dataset(uid) {
  const rows = await getAllVerifiedReceipts(uid, { fields: ['date', 'createdAt', 'items', 'totalPotensiLaba', 'isSynthetic'] });
  return { receipts: summarizeReceiptsForRidge(rows), items: buildTrainingItems(rows) };
}

async function status(req, res) {
  try {
    const uid = req.user.uid;
    const data = await ml.modelOperation(uid, await dataset(uid));
    res.set('Cache-Control', 'no-store').json({ success: true, data, automatic: enabled });
  } catch {
    res.status(503).json({ success: false, message: 'Status model belum dapat dibaca.' });
  }
}

// Baca ulang kondisi di bawah kunci Python sebelum memulai training.
async function runAccount(uid, read = dataset, operation = ml.modelOperation) {
  const data = await read(uid);
  const states = await operation(uid, data);
  for (const kind of ['ridge', 'rf_margin']) {
    if (!['ready', 'update', 'failed'].includes(states[kind].state)) continue;
    try {
      const result = await operation(uid, data, kind);
      console.info('ML', kind, result.state || (result.metrics ? 'success' : 'unknown'));
    } catch (error) {
      console.warn('ML', kind, error.status || 'unavailable');
    }
  }
}

async function sweep() {
  if (running) return;
  running = true;
  try {
    for await (const profile of db.collection('users').select().stream()) {
      try {
        await runAccount(profile.id);
      } catch (error) {
        console.warn('Pemeriksaan akun ML gagal', error.status || 'unavailable');
      }
    }
  } catch (error) {
    console.warn('Jadwal ML gagal', error.code || 'unavailable');
  } finally {
    running = false;
  }
}

function start() {
  if (!enabled) return;
  setTimeout(sweep, 60000).unref();
  setInterval(sweep, 6 * 3600000).unref();
}

module.exports = { start, status, runAccount, dataset };
