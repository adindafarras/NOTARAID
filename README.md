# Kios Nadya (NOTARAID)

Aplikasi web manajemen warung/kios: scan nota otomatis (OCR), kelola stok produk, catat barang kadaluarsa, audit
finansial bulanan, dan prediksi tren potensi laba (regresi linear). Backend Express + Firebase (Firestore & Auth),
frontend React + Vite.

## Struktur Folder

```
backend/
  index.js              entry point Express, mount middleware + route nota (inline)
  firebase.js            init Firebase Admin SDK (Firestore + Storage)
  controllers/            handler tiap endpoint (produk, biaya, prediksi, OCR, user)
  routes/                 definisi path/method tiap endpoint
  services/               logic inti: akses Firestore, OCR, parser nota, model regresi
  middleware/              autentikasi token & upload file
  models/schema.js         struktur dokumen Firestore + rumus harga/laba
  scripts/                 tool CLI: migrasi data & evaluasi model (lihat di bawah)
  tests/                   tes manual parser OCR

frontend/
  src/pages/               satu folder per halaman (ScanNota, DaftarProduk, Dashboard, dst.)
  src/components/          komponen UI dipakai lintas halaman (Card, Modal, Sidebar, dst.)
  src/services/            panggilan API ke backend
  src/context/             state global (login, bulan terpilih)
  src/utils/                helper format angka/tanggal
```

Rincian lengkap tiap modul (file mana terhubung ke file mana) ada di dokumen "Peta Modul" yang sudah dibuat terpisah.

## Cara Menjalankan

**Prasyarat:** Node.js 18+, akun Firebase (Firestore + Authentication + Storage aktif).

### 1. Backend

```bash
cd backend
npm install
```

Taruh file **`serviceAccountKey.json`** (Firebase Console → Project Settings → Service Accounts → Generate new
private key) di dalam folder `backend/`. File ini **jangan pernah di-commit ke git** (sudah masuk `.gitignore`).

```bash
npm run dev      # nodemon, auto-restart saat file berubah
# atau
npm start        # node biasa
```

Server jalan di `http://localhost:5000` (bisa diubah lewat env `PORT`).

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Buka `http://localhost:5173`. Secara default frontend memanggil backend di `http://localhost:5000/api` — kalau
backend jalan di alamat lain, set `VITE_API_URL` di file `.env` pada folder `frontend/`.

## Cara Evaluasi Model (MAE / MSE / R²)

Model prediksi Potensi Laba (regresi linear OLS) sudah otomatis dievaluasi tiap kali endpoint `/api/predict/laba`
dipanggil, tapi untuk laporan lengkap (dipakai pembahasan skripsi) jalankan script berikut dari folder `backend/`:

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
2. Menjalankan model yang **sama persis** dengan yang dipakai Dashboard, untuk ketiga granularitas (Harian,
   Mingguan, Bulanan).
3. Mencetak hasil MAE, MSE, dan R² ke terminal, sekaligus menyimpan laporan markdown ke
   `backend/scripts/output/evaluasi-model-<timestamp>.md`.

Interpretasi R² yang dipakai: **≥ 0.7** kuat, **0.4–0.7** sedang, **< 0.4** lemah (wajar kalau data masih sedikit).

### Script lain

```bash
node scripts/migrateBackfillUserId.js <email>
```

Migrasi satu kali untuk mengisi field `userId` pada dokumen Firestore lama yang dibuat sebelum fitur multi-akun
ada. Aman dijalankan berkali-kali — hanya menyentuh dokumen yang belum punya `userId`.

```bash
npm run test:parser
```

Menjalankan tes manual parser OCR (`tests/parser.test.js`) — murni logika parsing teks, tidak butuh koneksi
Firebase/Tesseract.
