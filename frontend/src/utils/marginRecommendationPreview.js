// Estimasi lokal saat rekomendasi API belum tersedia.

const CATEGORY_BASE_MARGIN = {
  Minuman: 21,
  'Minuman & Susu': 21,
  'Sabun & Deterjen': 20,
  'Mi Instan': 19,
  'Makanan Instan': 19,
  Gula: 19,
  'Beras & Tepung': 19,
  'Bahan Pokok': 19,
  Lainnya: 19,
  Snack: 18,
  Susu: 18,
  Bumbu: 17,
  Rokok: 17,
  'Perlengkapan Rumah': 17,
};

export function buildPreviewMarginRecommendations(items = []) {
  return items.map((item) => {
    const kat = String(item?.kategori || '').trim();
    const baseMargin = CATEGORY_BASE_MARGIN[kat] ?? 18;
    const hbb = Number(item?.hargaBeliBersih ?? item?.hargaBeli ?? 0);
    const qty = Number(item?.qty ?? 0);

    // Penyesuaian deterministik:
    // barang murah (<= Rp 2.500) cenderung bermargin sedikit lebih tinggi; pembelian grosir besar (qty >= 48) cenderung lebih tipis.
    let delta = 0;
    if (hbb > 0 && hbb <= 2500) delta += 1;
    else if (hbb >= 25000) delta -= 1;

    if (qty >= 48) delta -= 1;

    const recommendedMargin = Math.max(10, Math.min(35, baseMargin + delta));
    return {
      recommendedMargin,
      confidence: null,
      source: 'fallback_local',
      sourceLabel: 'Estimasi lokal',
    };
  });
}
