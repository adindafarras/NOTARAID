// Memastikan pekerjaan lintas akun hanya memakai snapshot pemiliknya.
const { test } = require('node:test');
const assert = require('node:assert/strict');
require.cache[require.resolve('../firebase')] = { exports: { db: {}, admin: {} } };
const { runAccount } = require('../services/trainingScheduler');

test('scheduler isolates accounts and continues after a failure', async () => {
  const jobs = [];
  const read = async uid => ({ items: [{ itemName: uid }] });
  const run = async (uid, data, kind) => {
    assert.equal(data.items[0].itemName, uid);
    if (!kind) return { ridge: { state: uid === 'A' ? 'ready' : 'empty' }, rf_margin: { state: uid === 'A' ? 'update' : 'collecting' } };
    jobs.push([uid,kind]);
    if (kind === 'ridge') throw new Error('test error');
    return { metrics: {} };
  };
  await Promise.all(['A','B'].map(uid => runAccount(uid,read,run)));
  assert.deepEqual(jobs, [['A','ridge'],['A','rf_margin']]);
});

test('Express rejects missing credentials and binds status to the verified UID', async t => {
  const express = require('express');
  const moduleId = require.resolve('firebase-admin');
  const original = require.cache[moduleId];
  require.cache[moduleId] = { exports: { auth: () => ({ verifyIdToken: async () => ({ uid: 'verified' }) }) } };
  t.after(() => { if (original) require.cache[moduleId] = original; else delete require.cache[moduleId]; });
  const ml = require('../services/mlServiceClient');
  t.mock.method(ml, 'modelOperation', async (uid, data) => ({ uid, count: data.receipts.length }));
  const store = require('../services/firestoreService');
  t.mock.method(store, 'getAllVerifiedReceipts', async uid => {
    assert.equal(uid, 'verified');
    return [];
  });
  delete require.cache[require.resolve('../services/trainingScheduler')];
  const app = express();
  app.use('/api',require('../middleware/authMiddleware'));
  app.use('/api/predict',require('../routes/predictRoutes'));
  const server = app.listen(0, '127.0.0.1');
  await require('node:events').once(server, 'listening');
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/api/predict/status?userId=other';
  assert.equal((await fetch(url)).status,401);
  const response = await fetch(url,{ headers:{Authorization:'Bearer local-test'} });
  assert.deepEqual((await response.json()).data,{uid:'verified', count:0});
});
