# NOTARAID — Kios Nadya

NOTARAID (*NOTA Recognition, Analytics, and Intelligent Dashboard*) adalah aplikasi web untuk membantu pengelolaan nota kulakan supplier di UMKM Kios Nadya. Alurnya mulai dari unggah dan pembacaan nota otomatis (OCR), verifikasi item dan margin, pengelolaan stok dan barang kadaluarsa, perbandingan harga dengan marketplace online, sampai perkiraan potensi laba bulanan.

Catatan penting: aplikasi ini **bukan sistem kasir (POS)**. Seluruh angka keuntungan yang tampil di dashboard dan hasil prediksi merupakan **potensi laba** dari barang yang tercatat pada nota pembelian supplier terverifikasi (dengan asumsi seluruh barang terjual), bukan laba aktual dari penjualan harian.

## Fitur Utama

- **Scan Nota & Verifikasi OCR** — Mendukung upload gambar (`JPG`, `PNG`, `WebP`, `HEIC`) dan `PDF` (hybrid: membaca teks PDF langsung, atau merender ke gambar jika PDF hasil scan), termasuk nota multi-halaman. Pembacaan teks memakai `PaddleOCR` (`ml-service`) dengan *parser* aturan format nota di backend, serta fallback ke `Tesseract.js` jika layanan Python sedang tidak berjalan.
- **Daftar Produk & Barang Kadaluarsa** — Menyimpan katalog produk otomatis dari nota yang sudah diverifikasi, lengkap dengan kategori, filter kategori, pembaruan stok/harga, dan pencatatan kerugian barang kadaluarsa.
- **Rekomendasi Margin (Random Forest)** — Memberi saran persentase margin per item saat verifikasi nota berdasarkan karakteristik produk, transaksi, dan riwayat margin sebelumnya. Pemilik tetap memegang keputusan akhir (bisa pakai, ubah, atau abaikan), dan hasil verifikasi masuk kembali sebagai data latih berikutnya.
- **Prediksi Potensi Laba Bulanan (Ridge Regression)** — Menampilkan grafik histori potensi laba bulanan dan perkiraan satu bulan ke depan beserta kisaran indikatif (`± MAE uji`). Dilengkapi tombol **Perbarui Model** untuk melatih ulang menggunakan data terbaru milik akun.
- **Cek Harga Stok (Marketplace)** — Membandingkan harga beli dari nota supplier offline dengan listing produk di Shopee dan Tokopedia melalui worker Apify dan cache Firestore. Ringkasan *Marketplace termurah* dan *Selisih harga* hanya dihitung untuk listing yang isi/kemasannya sebanding.
- **Riwayat Audit & Sinkronisasi Real-Time** — Rekap bulanan biaya operasional, kerugian kadaluarsa, dan nota terverifikasi. Perubahan data didorong langsung ke tab/perangkat lain milik akun yang sama lewat Server-Sent Events (`/api/events`).

## Struktur Folder

| Folder | Peran | Dokumentasi |
|---|---|---|
| `frontend/` | Antarmuka web React 19 + Vite + Chart.js | [frontend/README.md](frontend/README.md) |
| `backend/` | API Express 5, autentikasi Firebase, Firestore, orkestrasi OCR/ML/worker | [backend/README.md](backend/README.md) |
| `ml-service/` | Layanan FastAPI Python untuk PaddleOCR, Ridge Regression, dan Random Forest | [ml-service/README.md](ml-service/README.md) |
| `marketplace-worker/` | Worker Python untuk mengambil dan mencocokkan harga Shopee & Tokopedia (Apify / browser) | [marketplace-worker/README.md](marketplace-worker/README.md) |
| `model_ridge_notaraid/` | Artefak model bawaan Ridge Regression (`.joblib` + metadata `.json`) | [model_ridge_notaraid/README.md](model_ridge_notaraid/README.md) |
| `model_rf_margin_notaraid/` | Artefak model bawaan Random Forest rekomendasi margin (`.joblib` + metadata `.json`) | [model_rf_margin_notaraid/README.md](model_rf_margin_notaraid/README.md) |

## Arsitektur Singkat

```text
Browser (React / Vite :5173)
        │  Authorization: Bearer <Firebase ID Token>
        ▼
Backend Express (:5000) ──► Firebase Auth, Firestore & Storage
        ├──► ml-service FastAPI (:8000)  [OCR PaddleOCR, Ridge, Random Forest]
        └──► Antrean scrape_jobs ──► marketplace-worker (Python + Apify)
```

- Saat `ml-service` belum aktif, backend tetap bisa memakai fallback `Tesseract.js` untuk OCR gambar, rumus terstandar dari metadata JSON untuk prediksi Ridge, dan rata-rata margin per kategori untuk rekomendasi margin.
- Untuk mode produksi, backend Express otomatis menyajikan hasil build `frontend/dist` setelah route `/api/*`, sehingga API dan web cukup berjalan dari satu server.

## Stack Teknologi

- **Frontend:** React 19, Vite 8, React Router 7, Axios, Chart.js (`react-chartjs-2`), Firebase Web SDK, Lucide React, jsPDF
- **Backend:** Node.js (CommonJS), Express 5, Firebase Admin SDK, Multer, Sharp, Tesseract.js
- **ML & OCR Service:** Python, FastAPI, Uvicorn, PaddleOCR, scikit-learn, pandas, numpy, joblib, filelock
- **Marketplace Worker:** Python, Apify Actors (`cliqtomedia~shopee-scraper`, `parsebird~tokopedia-search-scraper`), opsional Playwright

## Prasyarat Lokal

- Node.js (disarankan versi LTS 20+) dan npm
- Python 3.11 atau 3.12
- Proyek Firebase dengan **Authentication**, **Cloud Firestore**, dan (opsional) **Storage** aktif
- File kredensial `backend/serviceAccountKey.json` dan konfigurasi `backend/.env`
- Token Apify (opsional, hanya dibutuhkan jika ingin mengambil harga Shopee/Tokopedia secara live)

## Cara Menjalankan di Lokal

Buka 3 terminal terpisah (tambah 1 terminal lagi jika ingin menjalankan worker marketplace).

**1. Jalankan `ml-service` (port 8000)**

```powershell
cd ml-service
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\uvicorn.exe app:app --host 127.0.0.1 --port 8000
```

**2. Jalankan `backend` (port 5000)**

```powershell
cd backend
npm install
npm run dev
```

**3. Jalankan `frontend` (port 5173)**

```powershell
cd frontend
npm install
npm run dev
```

**4. (Opsional) Jalankan `marketplace-worker`**

Worker ini dibutuhkan jika halaman **Cek Harga Stok** dipakai untuk menarik harga online baru dari Shopee/Tokopedia.

```powershell
cd backend
npm run worker:marketplace
```

Detail konfigurasi tiap komponen ada di README masing-masing folder.

## Menjalankan Pengujian

```powershell
# Backend (parser nota, mutasi Firestore & validasi, scheduler ML)
cd backend
npm run test:parser
node --test tests/mutations.test.js tests/scheduler.test.js

# Frontend (logika perbandingan harga stok)
cd frontend
node --test tests/stockPriceComparison.test.js
npm run build

# ML Service (model per akun & kontrol pelatihan)
cd ml-service
python -m unittest discover -s tests -v

# Marketplace Worker (adapter Apify & pencocokan produk)
cd marketplace-worker
python -m unittest discover -s tests -v
```

## Catatan Keamanan Berkas

Pastikan berkas berikut tidak pernah di-commit ke repositori publik:

- `backend/.env`
- `backend/serviceAccountKey.json`
- `marketplace-worker/.profiles/`
- `ml-service/models/accounts/` (model hasil latih ulang per akun)
