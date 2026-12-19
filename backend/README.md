# Backend NOTARAID (Express + Firebase)

Backend ini melayani seluruh API aplikasi NOTARAID: autentikasi pengguna dengan Firebase ID Token, baca/tulis Firestore, penyimpanan gambar nota, pemanggilan layanan Python `ml-service` (OCR, Ridge, Random Forest), penjadwalan pelatihan ulang model per akun, antrean pengecekan harga marketplace, dan sinkronisasi *real-time* via Server-Sent Events (SSE).

## Struktur Folder

```text
backend/
├── index.js                      # Entry point Express, mount middleware, route /api/*, dan static frontend/dist
├── firebase.js                   # Inisialisasi Firebase Admin SDK (serviceAccountKey.json)
├── get-token.js                  # Helper CLI untuk mengambil ID token saat pengujian manual API
├── controllers/
│   ├── expenseController.js      # Biaya operasional & rekap audit bulanan
│   ├── marginController.js       # Rekomendasi margin & retrain Random Forest per akun
│   ├── ocrController.js          # Alur upload gambar/PDF nota, OCR, parsing regex, simpan draft
│   ├── predictController.js      # Prediksi laba (Ridge) & retrain per akun
│   ├── productController.js      # Master produk, log kadaluarsa, harga & job marketplace
│   └── userController.js         # Profil warung pengguna
├── routes/
│   ├── expenseRoutes.js
│   ├── marginRoutes.js
│   ├── ocrRoutes.js
│   ├── predictRoutes.js
│   ├── productRoutes.js
│   └── userRoutes.js
├── middleware/
│   ├── authMiddleware.js         # Verifikasi Bearer Firebase ID Token
│   └── uploadMiddleware.js       # Konfigurasi Multer (maks. 10 MB) & filter tipe file nota
├── models/
│   └── schema.js                 # Struktur dokumen dan perhitungan item (harga bersih, harga jual, dll.)
├── services/
│   ├── firestoreService.js       # Operasi CRUD nota, produk, kadaluarsa, audit, harga marketplace
│   ├── marketplaceJobs.js        # Cache harga marketplace (TTL) & antrean koleksi scrape_jobs
│   ├── mlServiceClient.js        # Klien HTTP ke ml-service + fallback lokal Ridge & margin dari metadata JSON
│   ├── ocrService.js             # Panggilan OCR ke PaddleOCR (ml-service) + fallback Tesseract.js
│   ├── predictionService.js      # Agregasi deret waktu & helper prediksi lama
│   ├── receiptValidation.js      # Validasi batas angka & field nota saat simpan/verifikasi
│   ├── regexParserService.js     # Parser aturan regex untuk berbagai format nota supplier
│   ├── sseService.js             # Broadcast event perubahan data per akun ke klien SSE
│   ├── storageService.js         # Simpan dan baca foto nota dari Firebase Storage
│   ├── trainingScheduler.js      # Pemeriksaan & retraining otomatis Ridge/RF tiap 6 jam per akun
│   ├── userServices.js           # Helper profil user
│   └── writeValidation.js        # Validasi bentuk input payload (object, bulan, dll.)
├── scripts/
│   ├── marketplaceWorker.js      # Runner Node.js untuk menjalankan worker Python marketplace-worker
│   └── deleteSyntheticReceipts.js# Utilitas CLI untuk membersihkan nota sintetis (isSynthetic = true)
└── tests/
    ├── parser.test.js            # Uji parser format nota
    ├── mutations.test.js         # Uji mutasi & validasi backend
    └── scheduler.test.js         # Uji scheduler & status pelatihan model
```

## Persiapan & Konfigurasi

1. Install dependensi:

```powershell
cd backend
npm install
```

2. Letakkan file kredensial Firebase Admin di `backend/serviceAccountKey.json`. File ini diabaikan oleh Git.

3. Buat file `backend/.env`. Isi variabel sesuai kebutuhan:

```dotenv
# Server
PORT=5000

# Layanan ML & OCR Python (ml-service)
ML_SERVICE_URL=http://127.0.0.1:8000
ML_SERVICE_TIMEOUT_MS=120000
ML_INFER_TIMEOUT_MS=15000
ML_RETRAIN_TIMEOUT_MS=600000
# Opsional: isi jika ml-service memakai token internal yang sama
ML_SERVICE_TOKEN=<token-internal-opsional>
# Opsional: arahkan lokasi folder model bawaan (default: root repositori)
# ML_BASELINE_MODELS_DIR=..
# Set false jika tidak ingin retraining otomatis berjalan setiap 6 jam
ML_AUTO_RETRAIN=true

# Marketplace / Apify (dipakai API dan marketplaceWorker.js)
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

Keterangan singkat variabel penting:
- `MARKETPLACE_SOURCE`: `live` (default) atau `sample` untuk data contoh lokal.
- `MARKETPLACE_PROVIDER`: `apify` atau `system_browser` (Playwright dengan sesi Chrome lokal).
- `APIFY_MAX_ITEMS=10` dan `MARKETPLACE_TTL_HOURS=24` dipakai untuk menjaga kuota Apify tidak cepat habis.
- `backend/firebase.js` langsung membaca `backend/serviceAccountKey.json`, dan `storageService.js` mendeteksi otomatis nama bucket Storage (`<project_id>.firebasestorage.app` atau `<project_id>.appspot.com`).

## Daftar Endpoint API

Semua endpoint di bawah prefix `/api` wajib header `Authorization: Bearer <Firebase ID Token>`, kecuali `/api/health`.

### Umum & Sinkronisasi
- `GET /api/health` — Cek status server (publik)
- `GET /api/events` — Stream Server-Sent Events untuk sinkronisasi antar tab/perangkat
- `GET /api/receipt-images/:name` — Membaca gambar nota milik akun

### Nota (Receipts) & OCR
- `POST /api/ocr` — Upload nota (form-data field `image`, maks. 10 MB) untuk dibaca OCR dan diparsing
- `POST /api/receipts` — Buat nota baru
- `GET /api/receipts` — Daftar semua nota milik akun
- `GET /api/receipts/:id` — Detail satu nota
- `DELETE /api/receipts/:id` — Hapus nota (`?skipStockAdjustment=true` opsional)
- `PATCH /api/receipts/:id/verify` — Finalisasi nota menjadi `Terverifikasi` (sekaligus upsert produk & stok)
- `PATCH /api/receipts/:id/save-draft` — Simpan sebagai draft
- `PATCH /api/receipts/:id/date` — Ubah tanggal nota
- `PATCH /api/receipts/:id/supplier` — Ubah nama supplier
- `PATCH /api/receipts/:id/images` — Tambah foto halaman lanjutan pada nota multi-halaman
- `PATCH /api/receipts/:id/margin` — Terapkan satu nilai margin ke seluruh item nota
- `POST /api/receipts/:id/items` — Tambah item manual
- `PATCH /api/receipts/:id/items/:itemIndex` — Edit item hasil OCR
- `PATCH /api/receipts/:id/items/:itemIndex/margin` — Ubah margin satu item (menyimpan `marginRekomendasi` dan `sumberMargin`)
- `DELETE /api/receipts/:id/items/:itemIndex` — Hapus satu item

### Produk, Kadaluarsa & Marketplace
- `GET /api/products` — Daftar produk milik akun
- `POST /api/products` — Tambah/perbarui produk
- `PUT /api/products/:id/expired` — Ubah status kadaluarsa produk
- `DELETE /api/products/:id` — Hapus produk
- `POST /api/products/:id/expired-log` — Catat barang kadaluarsa (mengurangi stok & menghitung rugi)
- `GET /api/products/expired-logs/:yearMonth` — Daftar log kadaluarsa per bulan
- `DELETE /api/products/expired-log/:logId` — Hapus satu catatan kadaluarsa dan kembalikan stok
- `GET /api/products/:id/marketplace-prices` — Ambil cache harga marketplace produk
- `POST /api/products/:id/marketplace-prices` — Simpan referensi harga marketplace
- `GET /api/products/:id/marketplace-jobs` — Cek status antrean pencarian marketplace produk
- `POST /api/products/:id/marketplace-jobs` — Ajukan pencarian harga online baru

### Prediksi Laba (Ridge) & Rekomendasi Margin (Random Forest)
- `GET /api/predict/status` — Status kesiapan & pembaruan model Ridge dan Random Forest per akun
- `GET /api/predict/laba` — Prediksi potensi laba bulanan (default memakai Ridge + fallback lokal jika `ml-service` mati)
- `POST /api/predict/ridge/retrain` — Latih ulang model Ridge milik akun
- `POST /api/margin/recommend` — Minta rekomendasi margin per item untuk halaman verifikasi nota
- `POST /api/margin/retrain` — Latih ulang model Random Forest margin milik akun

### Biaya Operasional, Audit & Profil
- `GET /api/expenses` & `POST /api/expenses` — Daftar dan simpan biaya operasional
- `GET /api/expenses/audit/:yearMonth` — Rekap audit finansial bulanan
- `GET /api/user/profile` & `POST /api/user/profile` — Baca dan simpan profil warung
- `POST /api/audit/update-finances` & `POST /api/audit/report-expired` — Endpoint audit alternatif (tersedia di `index.js`, tidak dipakai frontend saat ini)

## Menjalankan Server, Worker & Pengujian

```powershell
# Mode pengembangan (auto-reload)
npm run dev

# Mode produksi
npm start

# Jalankan worker marketplace (ambil antrean scrape_jobs)
npm run worker:marketplace

# Uji koneksi Actor Apify dari CLI
npm run worker:test-apify

# Pengujian
npm run test:parser
npm run test:mutations
node --test tests/mutations.test.js tests/scheduler.test.js
```

## Deploy Produksi

Setelah menjalankan `npm run build` di folder `frontend/`, Express di `index.js` otomatis melayani file statis dari `../frontend/dist` dan mengarahkan semua route non-`/api` ke `index.html` agar navigasi React Router tetap bekerja saat halaman di-refresh.
