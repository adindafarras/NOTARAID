# Kios Nadya — Frontend (NOTARAID)

Aplikasi web React untuk pemilik warung: scan nota, kelola produk, catat barang kadaluarsa, audit finansial
bulanan, dan lihat grafik prediksi potensi laba. React 19 + Vite, Firebase Auth di sisi client.

## Struktur Folder

```
src/
  main.jsx                 entry point React
  App.jsx                  definisi seluruh Route + provider global (Auth, Month)
  firebaseConfig.js         init Firebase client SDK (Authentication)

  pages/                    satu folder per halaman
    Auth/                     Login, Register, ForgotPassword
    Setup/                    onboarding nama warung (sekali, setelah register)
    ScanNota/                 alur scan/upload nota → OCR → tabel Verifikasi → finalisasi
    DaftarProduk/             list produk, edit harga, menu aksi (barang kadaluarsa)
    BarangKadaluarsa/         daftar kejadian barang kadaluarsa per bulan
    RiwayatAudit/             9 kartu ringkasan finansial + riwayat nota per bulan
    Dashboard/                ringkasan kondisi terkini + grafik prediksi laba
    Profil/                   ubah nama warung, email, kata sandi
    LandingPage/              halaman publik sebelum login

  components/                komponen UI dipakai lintas halaman
    Card.jsx, Button.jsx, Input.jsx      elemen dasar
    Modal/                                 shell modal + varian (Confirm, AuditPanel)
    Toast/, LoadingOverlay/                notifikasi & indikator proses
    Sidebar/                               navigasi utama dashboard
    MonthPicker/                           dropdown pilih bulan/"Semua Periode"
    ReceiptHistoryTable/                   tabel nota, dipakai Dashboard & Riwayat Audit
    ProtectedRoute.jsx, PasswordInput.jsx

  layouts/DashboardLayout.jsx  bingkai Sidebar + konten, dipakai semua halaman setelah login

  context/
    AuthContext.jsx             status login + profil user, dipakai ProtectedRoute & Sidebar
    MonthContext.jsx            bulan/"Semua Periode" terpilih, dibagi Riwayat Audit ↔ Dashboard ↔ Barang Kadaluarsa

  services/                    satu file per domain, isinya panggilan axios ke backend
    api.js                       instance axios pusat + interceptor token Firebase
    receiptService.js, productService.js, auditService.js

  utils/
    indoNumber.js                format angka ala Indonesia (titik ribuan, koma desimal) untuk input harga
    month.js                     opsi bulan untuk MonthPicker + label "Semua Periode"

  styles/variables.css          palet warna & token global (brand pink)
```

## Setup & Menjalankan

**Prasyarat:** Node.js 18+, backend sudah jalan (lihat `backend/README.md`).

```bash
npm install
npm run dev        # dev server, default http://localhost:5173
npm run build       # build production ke folder dist/
npm run preview     # jalankan hasil build secara lokal
npm run lint         # cek ESLint
```

Secara default, semua request API diarahkan ke `http://localhost:5000/api` (lihat `src/services/api.js`). Kalau
backend jalan di alamat lain, buat file `.env` di folder ini berisi:

```
VITE_API_URL=https://alamat-backend-kamu/api
```

## Alur Autentikasi

`firebaseConfig.js` menginisialisasi Firebase Auth di browser. `AuthContext.jsx` memantau status login
(`onAuthStateChanged`) dan mengambil profil (`/user/profile`) sekaligus — kalau user belum pernah isi nama
warung, diarahkan ke halaman Setup lebih dulu (`ProtectedRoute.jsx`). Tiap request API otomatis ditempeli
`Authorization: Bearer <ID Token>` oleh interceptor di `services/api.js`; kalau token kedaluwarsa saat request
jalan, interceptor refresh paksa lalu mengulang request itu sekali sebelum menyerah dan logout.

## Peta Halaman

| Route | Halaman | Butuh Setup? |
|---|---|---|
| `/` | Landing Page (publik) | – |
| `/login`, `/register`, `/forgot-password` | Auth (publik) | – |
| `/setup` | Isi nama warung | Login saja |
| `/dashboard` | Ringkasan + grafik prediksi laba | Login + Setup |
| `/scan-nota` | Scan/upload nota baru | Login + Setup |
| `/scan-nota/edit/:id` | Edit nota tersimpan (dari Riwayat Audit) | Login + Setup |
| `/daftar-produk` | Kelola produk & stok | Login + Setup |
| `/barang-kadaluarsa` | Daftar kejadian kadaluarsa | Login + Setup |
| `/audit-history` | Riwayat Audit (9 kartu + riwayat nota) | Login + Setup |
| `/profil` | Profil akun | Login + Setup |
