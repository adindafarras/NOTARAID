# Marketplace Worker NOTARAID

Worker Python ini bertugas mengambil referensi harga produk dari Shopee dan Tokopedia untuk halaman **Cek Harga Stok**. API backend dan worker berbagi konfigurasi dari `backend/.env` serta membaca/menulis Firestore melalui Admin SDK (dijalankan dari `backend/scripts/marketplaceWorker.js`).

## File Utama

- `marketplace_provider.py` — Integrasi Apify Actor dan pemetaan respons masing-masing Actor ke format standar aplikasi (`namaProduk`, `harga`, `hargaAsli`, `rating`, `terjual` / `terjualTeks`, `namaToko`, `kotaToko`, `url`).
- `scrape.py` — Ekstraksi identitas kemasan/varian, normalisasi harga, pemfilteran listing yang sebanding, dan dukungan pengambilan berbasis browser.
- `setup_session.py` — Penyiapan profil Chrome terpisah untuk mode `system_browser`.
- `live-selectors.json` — Konfigurasi URL pencarian dan selector CSS untuk mode browser.
- `requirements.txt` — Dependensi Python worker.
- `tests/` — Unit test untuk pemetaan provider Apify dan pencocokan produk (`test_marketplace_provider.py`, `test_scrape.py`).

## Mode Utama: Apify

Tambahkan pengaturan berikut di `backend/.env`:

```dotenv
MARKETPLACE_SOURCE=live
MARKETPLACE_PROVIDER=apify
MARKETPLACE_PLATFORMS=shopee,tokopedia
APIFY_API_TOKEN=<apify-token>
APIFY_SHOPEE_ACTOR=cliqtomedia~shopee-scraper
APIFY_TOKOPEDIA_ACTOR=parsebird~tokopedia-search-scraper
APIFY_MAX_ITEMS=10
APIFY_MAX_PAGES=1
MARKETPLACE_TTL_HOURS=24
```

### Actor yang Didukung

- **Shopee (aktif):** `cliqtomedia~shopee-scraper`. Adapter juga sudah tersedia untuk `gio21~shopee-scraper`, `lergassy~shopee-scraper`, dan `sian.agency~shopee-product-scraper` jika sewaktu-waktu ingin mengganti Actor lewat `APIFY_SHOPEE_ACTOR`.
- **Tokopedia (aktif):** `parsebird~tokopedia-search-scraper`.

### Penghematan Kredit & Batasan

- Worker membatasi `APIFY_MAX_ITEMS=10` (bisa diatur 1–20, default kode 15) dan `APIFY_MAX_PAGES=1` (maks. 3), serta memakai batas biaya per proses Actor agar kuota paket gratis Apify tidak cepat habis.
- Cache hasil disimpan di Firestore dengan masa berlaku `MARKETPLACE_TTL_HOURS` (default kode 6 jam; di proyek disetel 24 jam saat uji coba). Selama cache belum kedaluwarsa, membuka ulang produk tidak memanggil Apify kecuali pengguna menekan **Perbarui harga online**.
- Jika Actor mengembalikan pesan batas kuota harian (misalnya status `provider_limit`), error disimpan dengan jelas tanpa menghapus cache harga lama yang sudah ada.

## Cara Perbandingan Harga Bekerja

- Untuk setiap platform (Shopee dan Tokopedia), antarmuka **Cek Harga Stok** menampilkan **1 rekomendasi listing terbaik**.
- Angka **Marketplace termurah** dan **Selisih harga** hanya dihitung apabila listing memiliki ukuran/isi kemasan dan varian yang sebanding dengan data nota supplier. Listing dengan harga rentang, isi belum pasti, atau varian belum terverifikasi tetap boleh tampil sebagai referensi, tetapi tidak ikut menentukan harga terbaik agar perbandingan tidak menyesatkan.

## Mode Alternatif

### 1. Sesi Browser Lokal (`system_browser`)

Jika tidak memakai Apify, atur `MARKETPLACE_PROVIDER=system_browser` di `backend/.env`, install Playwright dan dependensi Python, lalu siapkan sesi Chrome per platform:

```powershell
python -m venv marketplace-worker/.venv
& ./marketplace-worker/.venv/Scripts/python.exe -m pip install -r marketplace-worker/requirements.txt

node backend/scripts/marketplaceWorker.js --setup-session tokopedia
node backend/scripts/marketplaceWorker.js --setup-session shopee
node backend/scripts/marketplaceWorker.js
```

Profil browser disimpan di `marketplace-worker/.profiles/` (diabaikan oleh Git).

### 2. Data Contoh (`sample`)

Set `MARKETPLACE_SOURCE=sample` di `backend/.env` untuk mencoba antarmuka Cek Harga Stok tanpa memanggil layanan eksternal.

## Menjalankan Worker, Uji CLI & Unit Test

```powershell
# Jalankan worker antrean scrape_jobs (dari folder backend)
cd backend
npm run worker:marketplace

# Uji cepat koneksi Actor Apify dari CLI
npm run worker:test-apify

# Atau sertakan kata kunci produk tertentu
node scripts/marketplaceWorker.js --test-apify "Ale Ale Cocopandan 180ml"

# Unit test Python
cd ../marketplace-worker
python -m unittest discover -s tests -v
```

Catatan: `backend/scripts/marketplaceWorker.js` otomatis mencari `marketplace-worker/.venv` terlebih dahulu dan beralih ke `python` sistem jika `.venv` lokal bermasalah.

## Koleksi Firestore

Data disimpan di `marketplace_prices` (cache harga per produk dan platform) dan `scrape_jobs` (antrean tugas pencarian). Keduanya hanya diakses melalui backend Express/Admin SDK, bukan langsung dari klien browser.
