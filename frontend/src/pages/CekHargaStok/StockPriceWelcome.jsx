// Memperkenalkan pencarian harga dan pilihan produk akun.
import { ArrowUpRight, Check, Package, Search, ShoppingBag, Tag } from 'lucide-react';

export default function StockPriceWelcome({ catalog, onSelect }) {
  const featured = [...catalog.data].sort((a, b) => {
    const score = (product) => Number(product.stok > 0) + Number(Boolean(product.invoicePrice));
    return score(b) - score(a);
  }).slice(0, 3);

  return (
    <section className="stock-check-welcome" aria-labelledby="stock-check-welcome-title">
      <div className="stock-check-welcome-hero">
        <div className="stock-check-welcome-copy">
          <span className="stock-check-welcome-label"><Search size={15} aria-hidden="true" /> Pencarian pertama</span>
          <h2 id="stock-check-welcome-title">Cek harga sebelum belanja stok</h2>
          <p>Ketik nama produk di atas untuk membandingkan harga dari nota supplier dan data marketplace yang tersedia.</p>
        </div>
        <div className="stock-check-welcome-art" aria-hidden="true">
          <div className="stock-check-art-card stock-check-art-card--tag"><Tag size={22} /></div>
          <div className="stock-check-art-card stock-check-art-card--shop"><ShoppingBag size={22} /></div>
          <div className="stock-check-art-lens"><Check size={34} /></div>
        </div>
      </div>
      {featured.length > 0 && <div className="stock-check-welcome-footer">
        <h3>Coba cari salah satu produk ini</h3>
        <div className="stock-check-welcome-products">
          {featured.map((entry) => (
            <button key={entry.id} type="button" onClick={() => onSelect(entry)}>
              <Package size={15} aria-hidden="true" />
              <span>{entry.itemName}</span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>}
      {catalog.state === 'loading' && <p className="stock-check-welcome-status" role="status">Memuat produk…</p>}
      {catalog.state === 'error' && <p className="stock-check-welcome-status" role="alert">Daftar produk gagal dimuat.</p>}
      {catalog.state === 'ready' && !featured.length && <p className="stock-check-welcome-status">Belum ada produk di katalog.</p>}
    </section>
  );
}
