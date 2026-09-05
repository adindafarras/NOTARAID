# Kios Nadya — Backend

API server untuk aplikasi NOTARAID: OCR nota, manajemen produk & stok, barang kadaluarsa, audit finansial bulanan,
dan prediksi tren potensi laba. Express 5 + Firebase Admin SDK (Firestore, Auth, Storage).

## Struktur Folder

```
index.js                    entry point Express, mount authMiddleware + route nota (inline)
firebase.js                 init Firebase Admin SDK (Firestore + Storage)
serviceAccountKey.json      kunci privat Firebase — WAJIB ADA, JANGAN pernah di-commit

controllers/                 handler tiap endpoint (terima req, panggil service, balas res)
  ocrController.js             orkestrasi OCR + upload foto + parsing
  productController.js         produk, stok, barang kadaluarsa
  expenseController.js         biaya operasional + kalkulator 9 kartu Riwayat Audit
  predictController.js         jembatan data nota → model regresi
  userController.js            profil user (nama warung)
  receiptController.js         dead code — tidak pernah di-mount, endpoint nota aktualnya inline di index.js

routes/                       definisi path + method tiap endpoint, arahkan ke controller
  ocrRoutes.js, productRoutes.js, expenseRoutes.js, predictRoutes.js, userRoutes.js
  receiptRoutes.js              dead code, sama seperti receiptController.js

services/                     logic inti, tidak menyentuh req/res langsung
  firestoreService.js           SEMUA akses Firestore (nota, item, produk, biaya, kadaluarsa) — selalu difilter userId
  ocrService.js                 preprocessing gambar (sharp) + jalankan Tesseract.js
  regexParserService.js         parser multi-format nota mentah → data terstruktur (custom, bukan library)
  storageService.js             upload foto nota ke Firebase Storage
  predictionService.js          algoritma regresi linear (OLS) + evaluasi MAE/MSE/R²
  receiptValidation.js          validasi wajib sebelum nota boleh difinalisasi
  userServices.js                akses Firestore koleksi profil user

middleware/
  authMiddleware.js             verifikasi Firebase ID Token, isi req.user.uid
  uploadMiddleware.js           konfigurasi multer (upload foto nota)

models/schema.js               struktur dokumen Firestore + rumus harga beli bersih/harga jual/potensi laba

scripts/                       tool CLI, dijalankan manual (bukan bagian server yang jalan terus)
  migrateBackfillUserId.js       migrasi userId ke dokumen lama
  evaluateModel.js                laporan evaluasi model (lihat bagian Evaluasi Model)
  output/                         hasil laporan evaluateModel.js (markdown)

tests/parser.test.js            tes manual parser OCR, tanpa perlu Firebase/Tesseract
get-token.js                     helper dev: generate ID token buat tes manual via Postman/curl
```

## Setup & Menjalankan

**Prasyarat:** Node.js 18+, project Firebase dengan Firestore + Authentication + Storage sudah aktif.

```bash
npm install
```

Taruh **`serviceAccountKey.json`** (Firebase Console → Project Settings → Service Accounts → Generate new private
key) di folder ini. Tanpa file ini, `firebase.js` akan gagal saat startup.

```bash
npm run dev      # nodemon — auto-restart tiap file berubah
npm start        # node biasa, tanpa auto-restart
```

Default jalan di `http://localhost:5000` (ubah lewat env `PORT`). Semua endpoint di bawah `/api/*` butuh header
`Authorization: Bearer <Firebase ID Token>` — dapatkan token dengan login dari frontend, atau pakai `get-token.js`
untuk uji manual.

## Daftar Endpoint API

| Method | Path | Fungsi |
|---|---|---|
| GET | `/` | Health check publik (tanpa auth) |
| POST | `/api/receipts` | Buat nota baru (hasil OCR/manual) |
| GET | `/api/receipts` | List semua nota milik user |
| GET | `/api/receipts/:id` | Detail satu nota |
| DELETE | `/api/receipts/:id` | Hapus nota |
| POST | `/api/receipts/:id/items` | Tambah item manual ke nota |
| PATCH | `/api/receipts/:id/items/:itemIndex` | Edit satu item |
| DELETE | `/api/receipts/:id/items/:itemIndex` | Hapus satu item |
| PATCH | `/api/receipts/:id/items/:itemIndex/margin` | Update margin satu item |
| PATCH | `/api/receipts/:id/margin` | Terapkan satu margin ke semua item |
| PATCH | `/api/receipts/:id/date` | Update tanggal belanja |
| PATCH | `/api/receipts/:id/supplier` | Update nama supplier |
| PATCH | `/api/receipts/:id/verify` | Finalisasi nota → status Terverifikasi |
| PATCH | `/api/receipts/:id/save-draft` | Simpan sebagai draf (validasi longgar) |
| POST | `/api/ocr` | Upload foto nota → OCR + parsing |
| GET | `/api/products` | List produk |
| POST | `/api/products` | Tambah/update produk (upsert) |
| PUT | `/api/products/:id/expired` | Toggle status kadaluarsa produk |
| POST | `/api/products/:id/expired-log` | Catat kejadian kadaluarsa (qty + rugi) |
| GET | `/api/products/expired-logs/:yearMonth` | List barang kadaluarsa per bulan (`all` = semua) |
| DELETE | `/api/products/expired-log/:logId` | Hapus catatan kadaluarsa, stok dikembalikan |
| GET | `/api/expenses` | List biaya operasional/pendapatan lain |
| POST | `/api/expenses` | Simpan biaya operasional/pendapatan lain sebulan |
| GET | `/api/expenses/audit/:yearMonth` | 9 kartu Riwayat Audit (`all` = semua periode) |
| GET | `/api/predict/laba` | Grafik prediksi laba (`periodType`, `n_periods_ahead`, `month`) |
| GET | `/api/user/profile` | Ambil profil user |
| POST | `/api/user/profile` | Simpan nama warung |

## Cara Evaluasi Model (MAE / MSE / R²)

```bash
node scripts/evaluateModel.js <email> [YYYY-MM] [YYYY]
```

Menjalankan model regresi yang sama persis dengan endpoint `/api/predict/laba` untuk ketiga granularitas
drill-down (Harian & Mingguan di-scope ke 1 bulan, Tahunan di-scope ke 1 tahun — default otomatis dari nota
terverifikasi terbaru kalau `YYYY-MM`/`YYYY` tidak diisi), pakai data nota terverifikasi asli milik akun
tersebut. Mencetak MAE/MSE/R² ke terminal dan menyimpan laporan ke `scripts/output/evaluasi-model-<timestamp>.md`.

Interpretasi R²: **≥ 0.7** kuat, **0.4–0.7** sedang, **< 0.4** lemah.

## Script Lain

```bash
node scripts/migrateBackfillUserId.js <email>   # migrasi userId dokumen lama (aman dijalankan berkali-kali)
npm run test:parser                              # tes manual parser OCR
```
