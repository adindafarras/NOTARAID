// Evaluasi baca-saja per akun. Transfer data ke Python lewat stdin, tanpa file transaksi.
const { db } = require('../firebase');
const { dataset } = require('../services/trainingScheduler');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const path = require('node:path');

async function evaluate() {
  const cwd = path.resolve(__dirname, '../../ml-service');
  const python = process.env.ML_PYTHON || path.join(cwd, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
  for await (const user of db.collection('users').select().stream()) {
    const rows = await dataset(user.id);
    const key = createHash('sha256').update(user.id).digest('hex');
    await new Promise((resolve, reject) => {
      const child = spawn(python, ['evaluate_snapshot.py'], { cwd, stdio: ['pipe','inherit','inherit'], windowsHide: true });
      child.on('error', reject);
      child.stdin.on('error', reject);
      child.on('exit', code => code ? reject(new Error('Evaluasi gagal')) : resolve());
      child.stdin.end(JSON.stringify({ ...rows, key }));
    });
  }
}
evaluate().catch(error => { console.error('Evaluasi gagal', error.code); process.exitCode = 1; }).finally(() => db.terminate());
