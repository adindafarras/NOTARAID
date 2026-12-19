// Mengelola pencarian produk, status worker dan perbandingan harga.
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Loader2, Package, PackageSearch, RefreshCw, X } from 'lucide-react';
import Card from '../../components/Card';
import ProductSearchField from '../../components/ProductSearchField/ProductSearchField';
import productIcon from '../../assets/Product.svg';
import { getAllProducts, getMarketplaceJobs, getMarketplacePrices } from '../../services/productService';
import { onDataChanged } from '../../services/liveSync';
import { buildPriceComparison } from '../../utils/stockPriceComparison';
import { formatInvoicePrice, formatPrice } from '../../utils/invoicePrice';
import StockPriceWelcome from './StockPriceWelcome';
import '../../styles/catalogPage.css';
import './CekHargaStok.css';

const platforms = { shopee: 'Shopee', tokopedia: 'Tokopedia' };
const platformLabel = (value) => Object.hasOwn(platforms, value) ? platforms[value] : 'Marketplace';
const filters = [['all', 'Semua'], ['online', 'Online'], ['offline', 'Offline']];
const jobActive = ({ status }) => status === 'queued' || status === 'processing';
const marketplaceErrors = {
  restricted: 'Marketplace membatasi akses atau meminta verifikasi',
  unavailable: 'Halaman marketplace tidak bisa dijangkau',
  unreadable: 'Daftar produk marketplace belum bisa dibaca',
  empty: 'Tidak menemukan listing yang cocok di marketplace',
  provider_unconfigured: 'Token Apify (APIFY_API_TOKEN) belum diisi di backend/.env',
  provider_auth: 'Token Apify tidak valid atau ditolak (cek APIFY_API_TOKEN)',
  provider_limit: 'Kuota atau saldo Apify telah mencapai batas pemakaian',
  provider_unavailable: 'Layanan Apify atau Actor marketplace sedang tidak merespons',
  session_required: 'Sesi marketplace sistem perlu disiapkan atau diperbarui oleh pengelola',
};
const normalize = (value) => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const STORAGE_KEY = 'notaraid_cek_harga_stok_state';

function loadSavedSearchState() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed.search === 'string' && parsed.search ? parsed : null;
  } catch {
    return null;
  }
}

function saveSearchState(state) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Abaikan jika sessionStorage tidak tersedia
  }
}

function clearSearchState() {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Abaikan jika sessionStorage tidak tersedia
  }
}

function findProducts(products, query) {
  if (!query) return [];
  const words = query.split(' ');
  return products.filter(({ itemName }) => {
    const name = normalize(itemName);
    return words.every((word) => name.includes(word));
  });
}

function formatDate(value, includeTime = false) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium', ...(includeTime ? { timeStyle: 'short' } : {}), timeZone: 'Asia/Jakarta',
  }).format(date);
}

export default function CekHargaStok() {
  const [savedInitial] = useState(() => loadSavedSearchState());
  const [catalog, setCatalog] = useState({ state: 'loading', data: [] });
  const [input, setInput] = useState(savedInitial?.input || '');
  const [displayQuery, setDisplayQuery] = useState(savedInitial?.displayQuery || '');
  const [search, setSearch] = useState(savedInitial?.search || '');
  const [selectedId, setSelectedId] = useState(savedInitial?.selectedId ?? null);
  const [filter, setFilter] = useState(savedInitial?.filter || 'all');
  const [revision, setRevision] = useState(0);
  const [online, setOnline] = useState(null);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [isSearchTransitioning, setIsSearchTransitioning] = useState(false);
  const inputRef = useRef(null);
  const pendingSelectionRef = useRef(
    savedInitial?.selectedId ? { id: savedInitial.selectedId, name: savedInitial.input || '' } : null
  );
  const transitionTimerRef = useRef(null);
  const forceRefreshRef = useRef(false);
  const suggestionsId = useId();

  useEffect(() => () => clearTimeout(transitionTimerRef.current), []);

  useEffect(() => {
    if (search) {
      saveSearchState({ input, displayQuery, search, selectedId, filter });
    }
  }, [input, displayQuery, search, selectedId, filter]);

  useEffect(() => {
    let active = true;
    const load = () => getAllProducts({ includeInvoicePrice: true })
      .then((data) => { if (active) setCatalog({ state: 'ready', data }); })
      .catch(() => { if (active) setCatalog({ state: 'error', data: [] }); });
    load();
    const unsubscribe = onDataChanged(load);
    return () => { active = false; unsubscribe(); };
  }, []);

  const query = normalize(input);
  const matches = findProducts(catalog.data, search);
  const candidates = findProducts(catalog.data, query).sort((a, b) => {
    const startsWithQuery = ({ itemName }) => normalize(itemName).startsWith(query);
    return Number(startsWithQuery(b)) - Number(startsWithQuery(a)) ||
      a.itemName.localeCompare(b.itemName, 'id');
  }).slice(0, 6);
  const suggestions = suggestionsOpen ? candidates : [];
  const product = matches.find(({ id }) => id === selectedId) || (matches.length === 1 ? matches[0] : null);
  const productId = product?.id;
  const requestKey = productId ? `${productId}:${revision}` : null;

  useEffect(() => {
    if (!productId) return;
    let active = true;
    let timer;
    const force = forceRefreshRef.current;
    forceRefreshRef.current = false;
    async function load(enqueue, remaining, forceEnqueue = false) {
      const [status] = await Promise.allSettled([getMarketplaceJobs(productId, enqueue, forceEnqueue)]);
      if (!active) return;
      const [prices] = await Promise.allSettled([getMarketplacePrices(productId)]);
      if (!active) return;
      const jobData = status.status === 'fulfilled' ? status.value : null;
      const pending = jobData?.jobs.some(jobActive);
      setOnline(previous => ({
        key: requestKey,
        state: prices.status === 'fulfilled' ? 'ready' : 'error',
        data: prices.status === 'fulfilled' ? prices.value : previous?.key === requestKey ? previous.data : [],
        jobData,
        statusError: status.status === 'rejected',
        timedOut: pending && remaining === 0,
      }));
      if (pending && remaining > 0) timer = setTimeout(() => load(false, remaining - 1, false), 4000);
    }
    // Dua Actor dapat berjalan berurutan hingga 140 detik per platform.
    load(true, 75, force);
    return () => { active = false; clearTimeout(timer); };
  }, [productId, requestKey]);

  const current = online?.key === requestKey && requestKey ? online : null;
  const anyJobActive = Boolean(current?.jobData?.jobs?.some(jobActive));
  const listings = current?.data || [];
  const isLoadingResults = Boolean(
    search &&
      (isSearchTransitioning ||
        catalog.state === 'loading' ||
        (Boolean(productId) && !current))
  );
  const marketplaceKeyword = encodeURIComponent(product?.itemName || '');
  const { rows, offline, online: cheapest, size, best, comparable } = buildPriceComparison(product?.invoicePrice, listings);
  const basis = size > 1 ? `per kemasan (isi ${size} pcs)` : 'per pcs';
  const total = (row) => formatPrice(Number.isFinite(row?.unitPrice) ? row.unitPrice * size : null);
  const difference = comparable ? (cheapest.unitPrice - offline.unitPrice) * size : null;
  const shown = rows.filter((row) => filter === 'all' || filter === row.source);

  function closeSuggestions() {
    setSuggestionsOpen(false);
    setActiveSuggestion(-1);
  }

  function pickSuggestion(suggestion) {
    if (!suggestion) return;
    setInput(suggestion.itemName);
    pendingSelectionRef.current = { id: suggestion.id, name: suggestion.itemName };
    closeSuggestions();
    inputRef.current?.focus();
  }

  function submitSearch(directEntry) {
    const nextInput = directEntry ? directEntry.itemName : input;
    const nextSearch = directEntry ? normalize(directEntry.itemName) : query;
    if (!nextSearch) return;

    const pending = pendingSelectionRef.current;
    const nextSelectedId =
      directEntry?.id ?? (pending && pending.name === nextInput ? pending.id : null);

    if (directEntry) {
      setInput(nextInput);
    }
    setDisplayQuery(nextInput.trim());
    setSearch(nextSearch);
    setSelectedId(nextSelectedId);
    setFilter('all');
    setRevision((value) => value + 1);
    closeSuggestions();

    clearTimeout(transitionTimerRef.current);
    setIsSearchTransitioning(true);
    transitionTimerRef.current = setTimeout(() => {
      setIsSearchTransitioning(false);
    }, 450);

    saveSearchState({
      input: nextInput,
      displayQuery: nextInput.trim(),
      search: nextSearch,
      selectedId: nextSelectedId,
      filter: 'all',
    });
  }

  function handleClearSearch() {
    clearTimeout(transitionTimerRef.current);
    setIsSearchTransitioning(false);
    pendingSelectionRef.current = null;
    clearSearchState();
    setInput('');
    setDisplayQuery('');
    setSearch('');
    setSelectedId(null);
    setFilter('all');
    closeSuggestions();
    inputRef.current?.focus();
  }

  function handleForceRefresh() {
    forceRefreshRef.current = true;
    setRevision((value) => value + 1);
  }

  function handleSearchKeys(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && suggestionsOpen) {
      event.preventDefault();
      closeSuggestions();
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && candidates.length > 0) {
      event.preventDefault();
      const next = event.key === 'ArrowDown'
        ? (activeSuggestion + 1) % candidates.length
        : activeSuggestion <= 0 ? candidates.length - 1 : activeSuggestion - 1;
      setSuggestionsOpen(true);
      setActiveSuggestion(next);
      requestAnimationFrame(() => {
        document.getElementById(`${suggestionsId}-${next}`)?.scrollIntoView({ block: 'nearest' });
      });
    } else if (event.key === 'Enter' && suggestionsOpen && suggestions[activeSuggestion]) {
      event.preventDefault();
      pickSuggestion(suggestions[activeSuggestion]);
    }
  }

  return (
    <section className="catalog-page stock-check">
      <h1 className="catalog-page-title">Cek Harga Stok</h1>
      <form className="stock-check-search" onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) closeSuggestions();
      }} onSubmit={(event) => {
        event.preventDefault();
        if (query) submitSearch();
      }}>
        <ProductSearchField
          label="Cari nama produk, merek, atau ukuran"
          placeholder="Cari nama produk, merek, atau ukuran…"
          value={input}
          ref={inputRef}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={suggestions.length > 0}
          aria-controls={suggestions.length ? suggestionsId : undefined}
          aria-activedescendant={suggestions[activeSuggestion] ? `${suggestionsId}-${activeSuggestion}` : undefined}
          autoComplete="off"
          onFocus={() => setSuggestionsOpen(true)}
          onClick={() => setSuggestionsOpen(true)}
          onChange={(event) => {
            const val = event.target.value;
            setInput(val);
            if (pendingSelectionRef.current?.name !== val) {
              pendingSelectionRef.current = null;
            }
            setSuggestionsOpen(true);
            setActiveSuggestion(-1);
          }}
          onKeyDown={handleSearchKeys}
        >
          {input && <button type="button" className="stock-check-search-clear" aria-label="Kosongkan pencarian"
            onClick={handleClearSearch}>
            <X size={16} aria-hidden="true" />
          </button>}
          <button
            className={`stock-check-search-submit ${isLoadingResults ? 'stock-check-search-submit--loading' : ''}`.trim()}
            type="submit"
            disabled={!query || isLoadingResults}
          >
            {isLoadingResults ? (
              <>
                <Loader2 size={15} aria-hidden="true" className="stock-check-spin" />
                Mencari...
              </>
            ) : (
              'Cari harga'
            )}
          </button>
        </ProductSearchField>
        {suggestions.length > 0 && (
          <ul className="stock-check-suggestions" id={suggestionsId} role="listbox" aria-label="Saran produk">
            {suggestions.map((entry, index) => (
              <li key={entry.id} role="presentation">
                <button type="button" role="option" tabIndex={-1} id={`${suggestionsId}-${index}`}
                  aria-selected={index === activeSuggestion}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => pickSuggestion(entry)}>
                  <span className="stock-check-suggestion-icon"><Package size={19} aria-hidden="true" /></span>
                  <span className="stock-check-suggestion-text">
                    <strong>{entry.itemName}</strong>
                    <small>{[entry.kategori, entry.stok != null && `Stok ${entry.stok} pcs`].filter(Boolean).join(' · ')}</small>
                  </span>
                  <ChevronRight className="stock-check-suggestion-arrow" size={17} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </form>

      {!search && <StockPriceWelcome catalog={catalog} onSelect={submitSearch} />}
      {search && isLoadingResults && (
        <section className="stock-check-loading-card" role="status" aria-live="polite">
          <div className="stock-check-loading-icon-wrap" aria-hidden="true">
            <PackageSearch size={30} />
            <span className="stock-check-loading-badge">
              <Loader2 size={14} className="stock-check-spin" />
            </span>
          </div>
          <h2>Sedang mencari harga</h2>
          <p>Kami mencocokkan produk dengan data harga yang tersedia di katalog dan marketplace.</p>
          <span className="stock-check-loading-pill">“{displayQuery || input}”</span>
        </section>
      )}
      {search && !isLoadingResults && <div className="stock-check-workspace">
        <Card className="stock-check-results">
          <h2>Hasil produk</h2>
          {catalog.state === 'loading' && <p role="status">Memuat produk…</p>}
          {catalog.state === 'error' && <p role="alert">Daftar produk gagal dimuat.</p>}
          {catalog.state === 'ready' && !matches.length && <p>Produk tidak ditemukan di katalog.</p>}
          {matches.length > 0 && <p>{matches.length} produk ditemukan</p>}
          {matches.length > 1 && !product && <p>Pilih produk untuk membandingkan harga.</p>}
          {matches.map((entry) => (
            <button key={entry.id} type="button" className="stock-check-result" aria-pressed={entry.id === productId}
              onClick={() => { setSelectedId(entry.id); setFilter('all'); }}>
              <strong>{entry.itemName}</strong>
              <span>Stok {entry.stok ?? '—'} pcs</span>
            </button>
          ))}
        </Card>

        {product && <div className="stock-check-detail">
          <Card>
            <div className="stock-check-overview">
              <div className="stock-check-product">
                <img src={productIcon} alt="" />
                <div>
                  <h2>{product.itemName}</h2>
                  <p>{product.kategori || 'Belum dikategorikan'}</p>
                  <p>Stok {product.stok ?? '—'} pcs · Harga jual {formatPrice(product.hargaJual)}/pcs</p>
                </div>
              </div>
              {best && <div className="stock-check-best"><span>{comparable ? 'Harga terbaik' : 'Termurah di marketplace'} {basis}</span><strong>{total(best)}</strong></div>}
            </div>
            <div className="stock-check-summary">
              <div><span>Supplier offline</span><strong>{formatInvoicePrice(product.invoicePrice)}</strong><small>{offline?.store}</small></div>
              <div><span>Marketplace termurah</span><strong>{cheapest ? `${total(cheapest)} ${basis}` : 'Belum tersedia'}</strong><small>{cheapest && platformLabel(cheapest.platform)}</small></div>
              <div><span>Selisih harga</span><strong>{Number.isFinite(difference) ? `${formatPrice(Math.abs(difference))} ${basis}` : '—'}</strong><small>{difference === null ? 'Butuh harga bersih nota dan listing yang sebanding' : Math.abs(difference) < 0.005 ? 'Harga setara' : difference > 0 ? 'Offline lebih hemat' : 'Online lebih hemat'}</small></div>
            </div>
          </Card>

          <Card>
            <div className="stock-check-table-heading">
              <div><h2>Perbandingan harga</h2><p>Referensi harga barang {basis} di luar ongkir, voucher, dan biaya tambahan.</p></div>
              <div className="stock-check-filters" aria-label="Filter sumber harga">
                {filters.map(([value, label]) => <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}
              </div>
            </div>
            {!current && <p role="status">Memuat harga marketplace…</p>}
            {current?.state === 'error' && <p role="alert">Harga marketplace gagal dimuat. <button className="stock-check-retry" onClick={() => setRevision((value) => value + 1)}>Coba lagi</button></p>}
            {current?.statusError && <p role="alert">Status pembaruan gagal dimuat. <button className="stock-check-retry" onClick={() => setRevision((value) => value + 1)}>Coba lagi</button></p>}
            {current?.jobData?.source === 'sample' && <p>Data sampel pengujian. Periksa harga aktual di marketplace.</p>}
            {current?.jobData?.jobs.map(job => {
              const date = listings.filter(row => row.platform === job.platform).map(row => row.scrapedAt)
                .filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
              const timestamp = formatDate(date, true);
              const status = jobActive(job) ? 'Pembaruan sedang diproses' :
                job.status === 'failed' ? marketplaceErrors[job.errorCode] || 'Pembaruan gagal' :
                job.status === 'disabled' ? 'Pembaruan otomatis belum aktif' : 'Belum ada hasil tersimpan';
              return <p key={job.platform} role="status"><strong>{platformLabel(job.platform)}</strong> · {job.status === 'done' && timestamp ? '' : status}
                {timestamp ? `${job.status === 'done' ? '' : ' · '}Data terakhir ${timestamp}` : ''}</p>;
            })}
            {current?.timedOut && <p>Proses masih berjalan. <button className="stock-check-retry" onClick={() => setRevision((value) => value + 1)}>Periksa lagi</button></p>}
            {current?.state === 'ready' && !listings.length && <p>Belum ada harga marketplace tersimpan untuk produk ini.</p>}
            <div className="stock-check-marketplace-links" aria-label="Cari produk di marketplace">
              <button
                type="button"
                className="stock-check-refresh-btn"
                disabled={anyJobActive}
                onClick={handleForceRefresh}
              >
                <RefreshCw size={13} aria-hidden="true" className={anyJobActive ? 'stock-check-spin' : undefined} />
                {anyJobActive ? 'Sedang mengambil harga...' : 'Perbarui harga online'}
              </button>
              <a href={`https://shopee.co.id/search?keyword=${marketplaceKeyword}`} target="_blank" rel="noopener noreferrer">Cari di Shopee</a>
              <a href={`https://www.tokopedia.com/search?st=product&q=${marketplaceKeyword}`} target="_blank" rel="noopener noreferrer">Cari di Tokopedia</a>
            </div>
            {shown.length === 0 && <p>Tidak ada harga untuk filter ini.</p>}
            {shown.length > 0 && <div className="stock-check-table-wrap"><table>
              <thead><tr><th>Sumber</th><th>Toko / Supplier</th><th>Harga</th><th>Informasi</th><th>Aksi</th></tr></thead>
              <tbody>{shown.map((row) => <tr key={row.id} className={row.id === best?.id ? 'stock-check-best-row' : undefined}>
                <td><span className="stock-check-source">{row.source === 'offline' ? 'Nota supplier' : platformLabel(row.platform)}</span></td>
                <td><strong>{row.store}</strong>{row.shopCity && <small>{row.shopCity}</small>}{row.title && <small>{row.title}</small>}</td>
                <td><strong>{row.source === 'offline' ? formatInvoicePrice(product.invoicePrice) : row.priceUncertain ? 'Harga belum terverifikasi' : formatPrice(row.price)}</strong>
                  {row.source === 'online' && !row.priceUncertain && row.originalPrice && row.price && row.originalPrice > row.price && (
                    <small style={{ textDecoration: 'line-through' }}>{formatPrice(row.originalPrice)}</small>
                  )}
                  {row.source === 'online' && <small>{row.size ? `${row.packageUnit || 'Kemasan'} · isi ${row.size} pcs` : 'Isi belum terverifikasi'}</small>}
                  {row.productUncertain && <small>Varian belum terverifikasi</small>}
                  {Number.isFinite(row.unitPrice) && <small>{row.source === 'offline' ? 'Bersih ' : ''}{formatPrice(row.unitPrice)}/pcs</small>}
                  {row.id === best?.id && <small>Terbaik {basis}</small>}
                </td>
                <td>{formatDate(row.date, row.observed) || '—'}
                  {row.observed && <small>Dicatat manual</small>}
                  {(Number.isFinite(row.rating) || row.soldText || Number.isFinite(row.sold)) && (
                    <small>{[
                      Number.isFinite(row.rating) ? `Rating ${row.rating}/5` : null,
                      row.soldText || (Number.isFinite(row.sold) ? `${row.sold} terjual` : null),
                    ].filter(Boolean).join(' · ')}</small>
                  )}
                </td>
                <td>{row.source === 'offline' ? <Link to={`/scan-nota/edit/${encodeURIComponent(product.invoicePrice.receiptId)}`}>Lihat nota</Link> : row.url ? <a href={row.url} target="_blank" rel="noopener noreferrer">Lihat toko</a> : '—'}</td>
              </tr>)}</tbody>
            </table></div>}
          </Card>
        </div>}
      </div>}
    </section>
  );
}
