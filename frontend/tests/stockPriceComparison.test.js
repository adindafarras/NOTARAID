// Menguji perbandingan harga nota dan listing marketplace.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatInvoicePrice } from '../src/utils/invoicePrice.js';
import { buildPriceComparison } from '../src/utils/stockPriceComparison.js';

const invoice = { price: 19680, unit: 'Box', packageSize: 24, netUnitPrice: 813 };
const listing = (extra = {}) => ({
  id: 'listing', platform: 'shopee', url: 'https://shopee.co.id/prod',
  harga: 24000, isiPerKemasan: 30, statusIsi: 'terdeteksi', ...extra,
});

test('invoice shows the verified pack price and comparison uses the net unit cost', () => {
  assert.equal(formatInvoicePrice(invoice), 'Rp 19.680/Box · isi 24 pcs');
  const comparison = buildPriceComparison(invoice, [listing()]);
  assert.equal(comparison.size, 1);
  assert.equal(comparison.best.source, 'online');
  assert.equal(comparison.online.unitPrice, 800);
  assert.equal(comparison.offline.unitPrice, 813);
});

test('equal pack sizes keep pack basis and saved listings with missing quantity do not rank', () => {
  const comparison = buildPriceComparison(invoice, [
    listing({ isiPerKemasan: 24 }),
    listing({ id: 'unknown', platform: 'tokopedia', url: 'https://evil.test/listing', harga: 1, statusIsi: 'tidak_pasti' }),
  ]);
  assert.equal(comparison.size, 24);
  assert.equal(comparison.best.source, 'offline');
  assert.equal(comparison.rows.at(-1).unitPrice, null);
  assert.equal(comparison.rows.at(-1).url, null);
  assert.equal(buildPriceComparison(invoice, []).best, null);
  assert.equal(buildPriceComparison(null, [listing()]).offline, undefined);
});

test('online-only ranks prices with confirmed quantities and confirmed prices', () => {
  const comparison = buildPriceComparison(null, [
    listing({ id: 'range', url: 'https://shopee.co.id/range', harga: 100, statusHarga: 'tidak_pasti' }),
    listing(),
  ]);
  assert.equal(comparison.rows.length, 1); // Satu hasil terbaik per platform.
  assert.equal(comparison.best.id, 'listing-listing');
  assert.equal(comparison.size, 30);
  assert.equal(comparison.comparable, false);
});

test('a newer observed price participates while retaining its provenance', () => {
  const result = buildPriceComparison(invoice, [
    listing({ id: 'automatic', scrapedAt: '2026-12-15T10:00:00Z' }),
    listing({ id: 'manual', entryMethod: 'manual', observedAt: '2026-12-16T10:00:00Z', harga: 21600 }),
  ]);
  assert.equal(result.rows.length, 2);
  assert.equal(result.best.unitPrice, 720);
  assert.equal(result.best.observed, true);
});

test('an automatic price with an unclear variant stays visible without affecting rankings', () => {
  const result = buildPriceComparison(invoice, [listing({ statusProduk: 'perlu_verifikasi' })]);
  assert.equal(result.rows.find(row => row.source === 'online').productUncertain, true);
  assert.equal(result.best, null);
});
