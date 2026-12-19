// Mengatur cache, kepemilikan produk dan antrean per marketplace.
const { createHash } = require('node:crypto');
const { statSync } = require('node:fs');
const { resolve } = require('node:path');
const { db } = require('../firebase');

const platforms = ['shopee', 'tokopedia'];
const source = () => process.env.MARKETPLACE_SOURCE === 'sample' ? 'sample' : 'live';
const provider = () => {
  const configured = process.env.MARKETPLACE_PROVIDER;
  return source() === 'live' && ['apify', 'system_browser'].includes(configured) ? configured : 'browser';
};
const providerReady = () => provider() !== 'apify' || Boolean(process.env.APIFY_API_TOKEN?.trim());
const profileRoot = () => resolve(__dirname, '../../marketplace-worker', process.env.MARKETPLACE_PROFILE_ROOT || '.profiles');
function sessionSetupTime(platform) {
  if (provider() !== 'system_browser' || !platforms.includes(platform)) return null;
  return statSync(resolve(profileRoot(), platform, '.session-ready'), { throwIfNoEntry: false })?.mtimeMs ?? null;
}
const enabled = (platform) => (process.env.MARKETPLACE_PLATFORMS || '').split(',').map(p => p.trim()).includes(platform);
const ttlMs = () => (Number(process.env.MARKETPLACE_TTL_HOURS) > 0 ? Number(process.env.MARKETPLACE_TTL_HOURS) : 6) * 3600000;
const belongsToSource = (data, mode) => (data.source || 'live') === mode;

async function productFor(userId, productId, transaction) {
  if (typeof productId !== 'string' || !productId || productId.includes('/') || /^\.+$/.test(productId) || Buffer.byteLength(productId) > 1500) {
    throw Object.assign(new Error('ID produk tidak valid.'), { status: 400 });
  }
  const ref = db.collection('products').doc(productId);
  const product = transaction ? await transaction.get(ref) : await ref.get();
  if (!product.exists || product.data().userId !== userId) {
    throw Object.assign(new Error('Produk tidak ditemukan.'), { status: 404 });
  }
  return product.data();
}

function listingUrl(value) {
  try {
    if (typeof value !== 'string' || value.length > 2048) return null;
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const host = url.hostname;
    const isShopee = ['shopee.co.id', 'www.shopee.co.id'].includes(host) &&
      (/\/product\/\d+\/\d+\/?$/.test(url.pathname) || /-i\.\d+\.\d+\/?$/.test(url.pathname));
    const isTokopedia = ['tokopedia.com', 'www.tokopedia.com'].includes(host) &&
      /^\/(?!p\/|find\/|search\/|help\/)[^/]+\/[^/]+\/?$/.test(url.pathname);
    if (!isShopee && !isTokopedia) return null;
    const variant = ['display_model_id', 'model_id'].map(key => [key, url.searchParams.get(key)])
      .find(([, value]) => /^\d+$/.test(value || ''));
    url.search = '';
    url.hash = '';
    url.hostname = isShopee ? 'shopee.co.id' : 'www.tokopedia.com';
    url.pathname = url.pathname.replace(/\/$/, '');
    if (isShopee && variant) url.searchParams.set('model_id', variant[1]);
    return { platform: isShopee ? 'shopee' : 'tokopedia', url: url.href };
  } catch {
    return null;
  }
}

async function saveObservedPrice(userId, productId, input) {
  const link = listingUrl(input?.url);
  const title = typeof input?.namaProduk === 'string' ? input.namaProduk.trim() : '';
  const shop = typeof input?.namaToko === 'string' ? input.namaToko.trim() : '';
  const price = input?.harga;
  const quantity = input?.isiPerKemasan ?? null;
  const fieldError = (message) => Object.assign(new Error(message), { status: 400 });
  if (!link) throw fieldError('Masukkan tautan halaman produk Shopee atau Tokopedia, bukan tautan pencarian.');
  if (!title || title.length > 250 || shop.length > 120) throw fieldError('Periksa nama listing dan nama toko.');
  if (!Number.isSafeInteger(price) || price < 1 || price > 1e9) throw fieldError('Masukkan harga kemasan dalam rupiah yang valid.');
  if (quantity !== null && (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000)) {
    throw fieldError('Isi kemasan harus berupa jumlah 1–1000 pcs atau dikosongkan.');
  }
  const id = createHash('sha256').update(JSON.stringify(['manual', userId, productId, link.url])).digest('hex');
  const observedAt = new Date().toISOString();
  const data = {
    ...link, namaProduk: title, namaToko: shop || null, harga: price,
    isiPerKemasan: quantity, statusIsi: quantity === null ? 'tidak_pasti' : 'terdeteksi',
    statusHarga: 'terdeteksi', source: 'live', entryMethod: 'manual', observedAt,
  };
  await db.runTransaction(async (tx) => {
    await productFor(userId, productId, tx);
    tx.set(db.collection('marketplace_prices').doc(id), { ...data, userId, productId });
  });
  return { id, ...data };
}

function listingQuery(userId, productId) {
  return db.collection('marketplace_prices').where('userId', '==', userId).where('productId', '==', productId);
}

function jobRef(userId, productId, platform, mode, engine) {
  const scope = [userId, productId, platform, mode];
  if (engine !== 'browser') scope.push(engine);
  const id = createHash('sha256').update(JSON.stringify(scope)).digest('hex');
  return db.collection('scrape_jobs').doc(id);
}

// Satu pekerjaan per akun, produk, platform dan provider. Transaksi mencegah antrean ganda.
async function requestJobs(userId, productId, enqueue = false, force = false) {
  const product = await productFor(userId, productId);
  const mode = source();
  const engine = provider();
  const jobs = await Promise.all(platforms.map(async (platform) => {
    const ref = jobRef(userId, productId, platform, mode, engine);
    const isEnabled = enabled(platform);
    const setupTime = sessionSetupTime(platform);
    const canFetch = providerReady() && (engine !== 'system_browser' || setupTime !== null);
    const stored = enqueue && isEnabled && canFetch ? await db.runTransaction(async (tx) => {
      const snapshot = await tx.get(ref);
      const previous = snapshot.data();
      const finishedAt = Date.parse(previous?.finishedAt);
      const sameKeyword = previous?.keyword === product.itemName;
      const refreshedSession = setupTime !== null && previous?.status === 'failed' &&
        ['session_required', 'restricted'].includes(previous.errorCode) && setupTime > finishedAt;
      const retryable = previous?.status === 'failed' &&
        ['unavailable', 'provider_unavailable'].includes(previous.errorCode);
      const cooldown = retryable ? 300000 : ttlMs();
      // Cegah klik ganda menghasilkan tagihan Actor berturut-turut.
      if (engine === 'apify' && sameKeyword && force && Date.now() - finishedAt < 30000) return previous;
      if (previous && sameKeyword && (['queued', 'processing'].includes(previous.status) ||
          (!force && !refreshedSession && Date.now() - finishedAt < cooldown))) return previous;
      const listings = await tx.get(listingQuery(userId, productId));
      const fresh = listings.docs.some((doc) => {
        const row = doc.data();
        return row.entryMethod !== 'manual' && row.platform === platform && belongsToSource(row, mode) &&
          Date.now() - Date.parse(row.updatedAt || row.scrapedAt) < ttlMs();
      });
      if (!force && fresh && (!previous || sameKeyword)) return previous || { status: 'done' };
      const next = {
        userId, productId, platform, source: mode, provider: engine, keyword: product.itemName,
        status: 'queued', createdAt: new Date().toISOString(),
      };
      tx.set(ref, next);
      return next;
    }) : (await ref.get()).data();
    return {
      platform, status: !isEnabled ? 'disabled' : !canFetch ? 'failed' : stored?.status || 'idle',
      finishedAt: stored?.finishedAt || null,
      errorCode: isEnabled && !canFetch
        ? engine === 'system_browser' ? 'session_required' : 'provider_unconfigured'
        : stored?.errorCode || null,
    };
  }));
  return { source: mode, jobs };
}

module.exports = { listingUrl, belongsToSource, enabled, listingQuery, productFor, profileRoot, provider, providerReady, requestJobs, saveObservedPrice, sessionSetupTime, source };
