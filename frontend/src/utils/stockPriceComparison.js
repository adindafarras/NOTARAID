// Mengurutkan harga bersih berdasarkan satuan yang sebanding.
export function buildPriceComparison(invoice, listings) {
  const rows = [];
  if (invoice) rows.push({
    id: 'invoice', source: 'offline', price: invoice.price, size: invoice.packageSize,
    unitPrice: invoice.netUnitPrice, store: invoice.supplierName || 'Supplier nota', date: invoice.date,
  });

  const seen = new Set();
  const timestamp = (entry) => Date.parse(entry.observedAt || entry.scrapedAt || '') || 0;
  const newest = [...listings].sort((a, b) => timestamp(b) - timestamp(a));
  for (const listing of newest) {
    const safeUrl = marketplaceUrl(listing.platform, listing.url);
    const parsed = safeUrl && new URL(safeUrl);
    const variant = parsed && (parsed.searchParams.get('model_id') || parsed.searchParams.get('display_model_id'));
    const key = parsed ? [parsed.hostname.replace(/^www\./, ''), parsed.pathname.replace(/\/$/, ''), variant].join('|') : listing.id;
    if (seen.has(key)) continue;
    seen.add(key);
    const size = Number(listing.isiPerKemasan);
    const hasSize = listing.statusIsi === 'terdeteksi' && Number.isSafeInteger(size) && size > 0;
    const price = Number.isFinite(listing.harga) && listing.harga > 0 ? listing.harga : null;
    rows.push({
      id: `listing-${listing.id}`, source: 'online', price, originalPrice: Number.isFinite(listing.hargaAsli) && listing.hargaAsli > 0 ? listing.hargaAsli : null,
      size: hasSize ? size : null,
      unitPrice: (!listing.url || safeUrl) && hasSize && price !== null && listing.statusHarga !== 'tidak_pasti' &&
        listing.statusProduk !== 'perlu_verifikasi' ? price / size : null,
      packageUnit: listing.satuanKemasan,
      priceUncertain: listing.statusHarga === 'tidak_pasti',
      productUncertain: listing.statusProduk === 'perlu_verifikasi',
      store: listing.namaToko || 'Toko tidak tercatat', shopCity: listing.kotaToko || null,
      platform: listing.platform, title: listing.namaProduk,
      date: listing.observedAt || listing.scrapedAt, url: safeUrl,
      observed: listing.entryMethod === 'manual',
      rating: listing.rating, sold: listing.terjual, soldText: listing.terjualTeks || null,
    });
  }
  const rank = (row) => (Number.isFinite(row.unitPrice) ? row.unitPrice : Infinity);
  rows.sort((a, b) => {
    const unitDiff = rank(a) - rank(b);
    if (unitDiff) return unitDiff;
    const priceDiff = (Number.isFinite(a.price) ? a.price : Infinity) - (Number.isFinite(b.price) ? b.price : Infinity);
    if (priceDiff) return priceDiff;
    return (Number.isFinite(b.rating) ? b.rating : -1) - (Number.isFinite(a.rating) ? a.rating : -1);
  });

  // Tampilkan maksimal 1 listing terbaik/termurah per platform online (1 Shopee + 1 Tokopedia)
  const seenPlatforms = new Set();
  const topRows = rows.filter((row) => {
    if (row.source !== 'online') return true;
    const platformKey = row.platform || row.id;
    if (seenPlatforms.has(platformKey)) return false;
    seenPlatforms.add(platformKey);
    return true;
  });

  const offline = topRows.find((row) => row.source === 'offline');
  const online = topRows.find((row) => row.source === 'online' && Number.isFinite(row.unitPrice));
  const comparable = Boolean(online && Number.isFinite(offline?.unitPrice));
  const known = topRows.filter((row) => Number.isFinite(row.unitPrice));
  const firstSize = known[0]?.size;
  const size = firstSize && known.every((row) => row.size === firstSize) ? firstSize : 1;
  return { rows: topRows, offline, online, size, comparable, best: comparable ? known[0] : online ?? null };
}

function marketplaceUrl(platform, url) {
  const domains = { shopee: 'shopee.co.id', tokopedia: 'tokopedia.com' };
  const domain = Object.hasOwn(domains, platform) ? domains[platform] : null;
  if (!domain) return null;
  try {
    const parsed = new URL(url);
    if (!parsed.username && !parsed.password && !parsed.port && parsed.protocol === 'https:' && (parsed.hostname === domain || parsed.hostname.endsWith(`.${domain}`))) return parsed.href;
  } catch {
    // Listing lama bisa tidak menyertakan URL yang valid.
  }
  return null;
}
