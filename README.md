# Kios Nadya (NOTARAID)

Aplikasi web manajemen warung/kios: scan nota foto & PDF otomatis dengan **PaddleOCR (`PP-OCRv4`)** melalui layanan Python `ml-service` (dengan fallback Tesseract untuk gambar), kategorisasi produk, kelola stok, catat barang kadaluarsa, audit finansial bulanan, dan prediksi tren potensi laba. Backend Express + Firebase (Firestore, Auth, Storage), frontend React + Vite, dan layanan ML/OCR FastAPI.

## Struktur Folder

```text
ml-service/
  app.py                              FastAPI endpoint GET /health & POST /ocr
  ocr_paddle.py                       PaddleOCR PP-OCRv4, deskew, rekonstruksi Y-X, & konversi PDF
  requirements.txt                    dependensi Python (FastAPI, PaddleOCR, PyMuPDF, OpenCV)
  README.md                           panduan singkat instalasi & menjalankan ml-service

backend/
  index.js                            entry point Express, mount middleware + route nota
  firebase.js                         init Firebase Admin SDK (Firestore + Storage)
  controllers/                        handler tiap endpoint (produk, biaya, prediksi, OCR, user)
  routes/                             definisi path/method tiap endpoint
  services/                           logic inti: Firestore, ml-service/Tesseract OCR, parser regex, prediksi
  middleware/                         autentikasi token & upload file (foto & PDF, maks 10 MB)
  models/schema.js                    struktur dokumen Firestore, kategori produk, & rumus harga/laba
  scripts/
    migratePhase1Schema.js            migrasi skema Fase 1 (isSynthetic, marginDivalidasi, kategori)
    migrateBackfillUserId.js          migrasi backfill userId dokumen lama
    evaluateModel.js                  evaluasi model prediksi (MAE / MSE / R²) ke markdown
  tests/
    parser.test.js                    unit test parser OCR lintas format supplier

frontend/
  src/pages/
    ScanNota/                         scan nota foto/PDF, OcrQualityBanner.jsx, verifikasi item
    DaftarProduk/                     daftar produk, filter & edit kategori/kemasan
    Dashboard/                        ringkasan laba & grafik prediksi
    RiwayatAudit/                     audit bulanan & entri manual
    BarangKadaluarsa/                 pencatatan & ringkasan barang kadaluarsa
  src/components/                     komponen UI dipakai lintas halaman (Card, Modal, Sidebar, dst.)
  src/services/                       panggilan API ke backend
  src/context/                        state global (Auth & bulan terpilih)
  src/utils/
    categories.js                     daftar kategori produk standar
    indoNumber.js                     helper format angka/tanggal Indonesia
```

## Cara Menjalankan

**Prasyarat:** Python 3.10+ (disarankan 3.12), Node.js 18+, dan akun Firebase (Firestore + Authentication + Storage aktif).

### 1. Layanan OCR/ML (`ml-service`)

```bash
cd ml-service
pip install -r requirements.txt
uvicorn app:app --host 127.0.0.1 --port 8000
```

Endpoint aktif di `http://127.0.0.1:8000` (`GET /health` untuk cek status, `POST /ocr` untuk membaca foto atau PDF).

### 2. Backend

```bash
cd backend
npm install
```

Taruh file **`serviceAccountKey.json`** (Firebase Console → Project Settings → Service Accounts → Generate new private key) di dalam folder `backend/`. File ini **jangan pernah di-commit ke git** (sudah masuk `.gitignore`).

Secara default backend menghubungi `ml-service` di `http://127.0.0.1:8000` (bisa diubah lewat env `ML_SERVICE_URL`). Jika `ml-service` sedang tidak aktif, upload gambar masih bisa memakai fallback Tesseract lokal (khusus gambar; upload PDF membutuhkan `ml-service`).

```bash
npm run dev      # nodemon, auto-restart saat file berubah
# atau
npm start        # node biasa
```

Server jalan di `http://localhost:5000` (bisa diubah lewat env `PORT`).

### 3. Frontend

```bash
cd frontend
npm install
npm run dev
```

Buka `http://localhost:5173`. Secara default frontend memanggil backend di `http://localhost:5000/api` — jika backend jalan di alamat lain, set `VITE_API_URL` di file `.env` pada folder `frontend/`.

## Cara Evaluasi Model (MAE / MSE / R²)

Model prediksi Potensi Laba sudah otomatis dievaluasi tiap kali endpoint `/api/predict/laba` dipanggil, tapi untuk laporan lengkap (dipakai pembahasan skripsi) jalankan script berikut dari folder `backend/`:

```bash
node scripts/evaluateModel.js <email> [n_bulan_histori]
```

Contoh:

```bash
node scripts/evaluateModel.js farrasfiqa05@gmail.com
node scripts/evaluateModel.js farrasfiqa05@gmail.com 6   # opsional: batasi ke 6 bulan terakhir (default 12)
```

Script akan:
1. Mengambil data nota terverifikasi asli milik akun tersebut dari Firestore.
2. Menjalankan model yang sama dengan Dashboard untuk ketiga granularitas (Harian, Mingguan, Bulanan).
3. Mencetak hasil MAE, MSE, dan R² ke terminal, sekaligus menyimpan laporan markdown ke `backend/scripts/output/evaluasi-model-<timestamp>.md`.

Interpretasi R² yang dipakai: **≥ 0.7** kuat, **0.4–0.7** sedang, **< 0.4** lemah (wajar jika data masih sedikit).

### Script lain

```bash
# Preview perubahan skema Fase 1 (aman, tidak mengubah Firestore)
node scripts/migratePhase1Schema.js <email> --dry-run

# Jalankan migrasi skema Fase 1 ke Firestore
node scripts/migratePhase1Schema.js <email>
```

Mengisi default `isSynthetic`, `marginDivalidasi`, dan backfill `kategori` produk/item pada data lama.

```bash
node scripts/migrateBackfillUserId.js <email>
```

Migrasi satu kali untuk mengisi field `userId` pada dokumen Firestore lama yang dibuat sebelum fitur multi-akun ada. Aman dijalankan berkali-kali — hanya menyentuh dokumen yang belum punya `userId`.

```bash
npm run test:parser
```

Menjalankan unit test parser OCR (`tests/parser.test.js`) — murni logika parsing teks, tidak butuh koneksi Firebase atau `ml-service`.

## Alur Kerja Git

- Gunakan branch terpisah per kartu Kanban/fitur agar `main` tetap bersih:
  - `feat/<nama-fitur>` untuk fitur baru (contoh: `feat/fase-4-ridge-prediction`)
  - `fix/<nama-perbaikan>` untuk perbaikan bug (contoh: `fix/parser-nota-baru`)
  - `chore/<nama-tugas>` untuk dokumentasi, config, atau perapihan repo
- Gunakan prefix pesan commit yang konsisten (`feat:`, `fix:`, `chore:`, `docs:`, `test:`).
- Pastikan `git status` tidak menyertakan file rahasia (`.env`, `serviceAccountKey.json`), `node_modules/`, `__pycache__/`, atau arsip `*.zip` sebelum push.
