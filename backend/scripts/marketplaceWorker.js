// Mengambil pekerjaan marketplace dan menyimpan listing secara transaksional.
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const { execFile, spawn, spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { promisify } = require('node:util');
const { resolve } = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { db } = require('../firebase');
const { listingUrl, belongsToSource, enabled, listingQuery, profileRoot, provider, providerReady, sessionSetupTime, source } = require('../services/marketplaceJobs');

const execute = promisify(execFile);
const limit = 30;
const leaseMs = 150000;
const workerDir = resolve(__dirname, '../../marketplace-worker');

function resolvePython() {
  if (process.env.MARKETPLACE_PYTHON) return process.env.MARKETPLACE_PYTHON;
  const bundledPython = resolve(workerDir, process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
  if (existsSync(bundledPython)) {
    const check = spawnSync(bundledPython, ['--version'], { timeout: 5000, windowsHide: true });
    if (check.status === 0) return bundledPython;
  }
  return 'python';
}

const python = resolvePython();

// Klaim pekerjaan yang belum diproses atau masa sewanya sudah habis.
async function nextJob() {
  const jobs = db.collection('scrape_jobs');
  const [queued, running] = await Promise.all([
    jobs.where('status', '==', 'queued').get(),
    jobs.where('status', '==', 'processing').get(),
  ]);
  const candidates = [...queued.docs, ...running.docs].filter((doc) => {
    const job = doc.data();
    return job.source === source() && (job.provider || 'browser') === provider() && enabled(job.platform) &&
      (job.provider !== 'system_browser' || sessionSetupTime(job.platform) !== null) &&
      (job.status === 'queued' || Date.parse(job.leaseUntil) <= Date.now());
  }).sort((a, b) => a.data().createdAt.localeCompare(b.data().createdAt));
  for (const candidate of candidates) {
    const claimed = await db.runTransaction(async (tx) => {
      const snapshot = await tx.get(candidate.ref);
      const job = snapshot.data();
      if (!job || (job.status !== 'queued' &&
          (job.status !== 'processing' || Date.parse(job.leaseUntil) > Date.now()))) return null;
      const token = randomUUID();
      tx.update(candidate.ref, { status: 'processing', token, leaseUntil: new Date(Date.now() + leaseMs).toISOString() });
      return { ...job, token, ref: candidate.ref };
    });
    if (claimed) return claimed;
  }
  return null;
}

// Validasi hasil dan ganti cache platform hanya jika token kerja masih aktif.
async function finish(job, listings, errorCode = 'empty') {
  if (job.provider === 'apify' && listings.length) {
    const valid = new Map();
    for (const listing of listings) {
      const link = listingUrl(listing?.url);
      if (link?.platform !== job.platform || !Number.isSafeInteger(listing.harga) ||
          listing.harga <= 0 || listing.harga > 1e9 || typeof listing.namaProduk !== "string" || !listing.namaProduk.trim() ||
          !Number.isFinite(Date.parse(listing.scrapedAt))) continue;
      valid.set(link.url, listing);
    }
    listings = [...valid.values()];
    if (!listings.length) errorCode = 'unreadable';
  }
  return db.runTransaction(async (tx) => {
    const current = (await tx.get(job.ref)).data();
    if (current?.token !== job.token || current.status !== 'processing') return;
    const now = new Date().toISOString();
    if (!listings.length) {
      tx.update(job.ref, { status: 'failed', errorCode, finishedAt: now });
      return;
    }
    const product = (await tx.get(db.collection('products').doc(job.productId))).data();
    if (product?.userId !== job.userId || product.itemName !== job.keyword) {
      tx.update(job.ref, { status: 'failed', finishedAt: now });
      return;
    }
    const query = listingQuery(job.userId, job.productId);
    const previous = (await tx.get(query)).docs.filter(doc => {
      const row = doc.data();
      return row.entryMethod !== 'manual' && row.platform === job.platform && belongsToSource(row, job.source);
    });
    if (previous.length + listings.length + 1 > 500) {
      tx.update(job.ref, { status: 'failed', finishedAt: now });
      return;
    }
    previous.forEach(doc => tx.delete(doc.ref));
    for (const listing of listings) {
      tx.set(db.collection('marketplace_prices').doc(), {
        ...listing, userId: job.userId, productId: job.productId, platform: job.platform,
        source: job.source, searchKeyword: job.keyword, updatedAt: now,
      });
    }
    tx.update(job.ref, { status: 'done', finishedAt: now, listingCount: listings.length });
    return listings.length;
  });
}

// Pisahkan batas waktu subprocess provider dan browser.
async function runJob(job) {
  let listings = [];
  let errorCode = 'empty';
  try {
    const args = job.provider === 'apify'
      ? [resolve(workerDir, 'marketplace_provider.py'), job.platform, job.keyword]
      : [resolve(workerDir, 'scrape.py'), job.platform, job.source, job.keyword];
    if (job.provider === 'system_browser') args.push(resolve(profileRoot(), job.platform));
    const { stdout } = await execute(python, args, {
      timeout: job.provider === 'apify' ? 140000 : 60000, maxBuffer: 1024 * 1024, windowsHide: true, encoding: 'buffer',
    });
    const result = JSON.parse(stdout.toString('utf8'));
    if (Array.isArray(result)) listings = result.slice(0, limit);
  } catch (error) {
    const details = error.stderr?.toString('utf8').trim() || '';
    const detailLine = details.match(/^APIFY_DETAIL:(.+)$/m)?.[1];
    errorCode = details.match(/^MARKETPLACE_ERROR:(empty|restricted|unavailable|unreadable|session_required|provider_(?:unconfigured|auth|limit|unavailable))$/m)?.[1] || 'unavailable';
    console.warn(`Pengambilan ${job.platform} gagal:`, errorCode, detailLine ? `(${detailLine})` : '');
  }
  const count = await finish(job, listings, errorCode);
  console.info(job.platform, count ? 'tersimpan: ' + count : 'tidak disimpan: ' + (listings.length ? 'job berubah' : errorCode));
}

async function testApify(keyword = 'Indomie Goreng') {
  console.log(`=== Uji Koneksi Apify (keyword: "${keyword}") ===`);
  console.log(`Python: ${python}`);
  if (!process.env.APIFY_API_TOKEN?.trim()) {
    console.error('APIFY_API_TOKEN di backend/.env masih kosong.');
    console.error('Langkah cepat: buka console.apify.com -> Settings -> API & Integrations -> salin Personal API token,');
    console.error('lalu tempel ke APIFY_API_TOKEN=... di backend/.env dan jalankan ulang perintah ini.');
    process.exitCode = 1;
    return;
  }
  const activePlatforms = ['shopee', 'tokopedia'].filter(enabled);
  const targets = activePlatforms.length ? activePlatforms : ['shopee', 'tokopedia'];
  for (const platform of targets) {
    try {
      const { stdout } = await execute(
        python,
        [resolve(workerDir, 'marketplace_provider.py'), platform, keyword],
        { timeout: 140000, maxBuffer: 1024 * 1024, windowsHide: true, encoding: 'buffer' }
      );
      const rows = JSON.parse(stdout.toString('utf8'));
      if (!Array.isArray(rows) || !rows.some(row => row.harga > 0)) throw new Error("empty");
      console.log(`[OK] ${platform}: ${rows.length} listing cocok ditemukan.`);
      for (const sample of rows.slice(0, 3)) {
        const hargaStr = sample.harga ? `Rp ${sample.harga}` : '-';
        const origStr = sample.hargaAsli && sample.harga && sample.hargaAsli > sample.harga ? ` (asli Rp ${sample.hargaAsli})` : '';
        const meta = [
          sample.namaToko || '-',
          sample.kotaToko,
          sample.rating != null ? `rating ${sample.rating}` : null,
          sample.terjualTeks || (sample.terjual != null ? `${sample.terjual} terjual` : null),
        ].filter(Boolean).join(' · ');
        console.log(`   - ${sample.namaProduk} | ${hargaStr}${origStr} | ${meta}`);
        console.log(`     ${sample.url}`);
      }
    } catch (error) {
      const details = error.stderr?.toString('utf8').trim() || error.message;
      const errCode = details.match(/^MARKETPLACE_ERROR:(.+)$/m)?.[1] || 'unavailable';
      const detailLine = details.match(/^APIFY_DETAIL:(.+)$/m)?.[1];
      console.error(`[GAGAL] ${platform}: ${errCode}${detailLine ? ` (${detailLine})` : ''}`);
      process.exitCode = 1;
    }
  }
}

async function main() {
  if (process.argv[2] === '--test-apify') {
    await testApify(process.argv.slice(3).join(' ').trim() || 'Indomie Goreng');
    return;
  }
  if (process.argv[2] === '--setup-session') {
    const platform = process.argv[3];
    if (!['shopee', 'tokopedia'].includes(platform)) throw new Error('Gunakan --setup-session shopee atau --setup-session tokopedia.');
    const child = spawn(python, [resolve(workerDir, 'setup_session.py'), platform, resolve(profileRoot(), platform)], { stdio: 'inherit' });
    await new Promise((done, reject) => {
      child.on('error', reject);
      child.on('exit', (code) => code === 0 ? done() : reject(new Error('Sesi marketplace belum tersimpan.')));
    });
    return;
  }
  if (!['shopee', 'tokopedia'].some(enabled)) throw new Error('MARKETPLACE_PLATFORMS belum diatur.');
  if (!providerReady()) throw new Error('APIFY_API_TOKEN belum diatur di backend/.env.');
  const imports = source() === 'live' && provider() !== 'apify' ? 'import bs4; import playwright.sync_api' : 'import bs4';
  try {
    await execute(python, ['-c', imports], { timeout: 15000, windowsHide: true });
  } catch {
    throw new Error('Dependensi Python worker belum tersedia. Ikuti panduan pemasangan di marketplace-worker/README.md.');
  }
  const activePlatforms = ['shopee', 'tokopedia'].filter(enabled).join(',');
  console.log(`Worker marketplace aktif — source=${source()}, provider=${provider()}, platforms=${activePlatforms}, python=${python}`);
  do {
    try {
      const job = await nextJob();
      if (job) {
        console.log(`Memproses ${job.platform}...`);
        await runJob(job);
      }
    } catch (error) {
      console.error('Worker marketplace:', error.message);
      if (process.argv.includes('--once')) throw error;
    }
    if (!process.argv.includes('--once')) await delay(4000);
  } while (!process.argv.includes('--once'));
}

if (require.main === module) main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});

module.exports = { finish, nextJob, runJob };
