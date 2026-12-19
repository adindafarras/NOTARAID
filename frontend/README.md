# Frontend NOTARAID (React + Vite)

Antarmuka web untuk pemilik Kios Nadya. Dibangun dengan React 19, Vite, React Router 7, dan Chart.js dengan dukungan tampilan desktop maupun layar kecil/mobile.

## Struktur Folder

```text
frontend/
├── src/
│   ├── App.jsx                   # Definisi route publik, setup, dan halaman dashboard
│   ├── main.jsx                  # Entry point React
│   ├── firebaseConfig.js         # Konfigurasi Firebase Web SDK (Authentication)
│   ├── context/
│   │   ├── AuthContext.jsx       # State login/logout & profil warung pengguna
│   │   └── MonthContext.jsx      # Pilihan periode bulan aktif lintas halaman
│   ├── layouts/                  # Layout utama halaman setelah login (Sidebar + konten)
│   ├── pages/
│   │   ├── LandingPage/          # Halaman pengenalan NOTARAID
│   │   ├── Auth/                 # Login, Register, ForgotPassword
│   │   ├── Setup/                # Pengisian nama warung setelah registrasi
│   │   ├── Dashboard/            # Ringkasan KPI & grafik prediksi laba bulanan (Ridge)
│   │   ├── ScanNota/             # Upload nota (gambar/PDF/multi-halaman) & verifikasi hasil OCR + margin RF
│   │   ├── DaftarProduk/         # Tabel master produk, filter kategori, edit stok & harga
│   │   ├── CekHargaStok/         # Perbandingan harga supplier offline vs Shopee & Tokopedia
│   │   ├── BarangKadaluarsa/     # Pencatatan dan riwayat kerugian barang kadaluarsa
│   │   ├── RiwayatAudit/         # Audit finansial bulanan & riwayat nota
│   │   └── Profil/               # Pengaturan profil warung
│   ├── components/
│   │   ├── CategorySelect/       # Dropdown kategori produk yang bisa di-scroll
│   │   ├── InfoTooltip/          # Tooltip penjelasan metrik
│   │   ├── LoadingOverlay/       # Indikator proses loading
│   │   ├── Modal/                # Komponen dialog modal umum
│   │   ├── MonthPicker/          # Pemilih bulan/periode
│   │   ├── ProductSearchField/   # Kolom pencarian produk dengan saran dropdown
│   │   ├── ReceiptHistoryTable/  # Tabel riwayat nota
│   │   ├── ScanNota/             # Sub-komponen verifikasi, edit item, dan banner rekomendasi margin
│   │   ├── Sidebar/              # Navigasi samping
│   │   ├── Toast/                # Notifikasi sukses/peringatan/gagal
│   │   ├── Button.jsx, Card.jsx, Input.jsx, PasswordInput.jsx
│   │   ├── ProtectedRoute.jsx    # Proteksi halaman login & wajib setup warung
│   │   └── ReceiptImage.jsx      # Penampil foto nota terautentikasi
│   ├── services/
│   │   ├── api.js                # Instance Axios + auto-attach Bearer token & retry saat 401
│   │   ├── auditService.js       # Endpoint biaya operasional & audit
│   │   ├── liveSync.js           # Klien SSE (/api/events) untuk refresh data otomatis lintas tab
│   │   ├── marginService.js      # Rekomendasi & retrain Random Forest margin
│   │   ├── productService.js     # Master produk, log kadaluarsa, harga & job marketplace
│   │   └── receiptService.js     # Upload OCR, CRUD nota, verifikasi, margin item, multi-halaman
│   └── utils/
│       ├── categories.js                 # Daftar kategori produk
│       ├── indoNumber.js                 # Format & parsing angka Rupiah/desimal Indonesia
│       ├── invoicePrice.js               # Perhitungan harga beli bersih/jual dari item nota
│       ├── marginRecommendationPreview.js# Preview dampak margin ke harga jual
│       ├── month.js                      # Helper manipulasi bulan
│       ├── stockPriceComparison.js       # Perhitungan perbandingan offline vs online (1 link terbaik per platform)
│       ├── uploadError.js                # Penerjemah error upload/OCR ke bahasa sederhana
│       ├── useBodyScrollLock.js
│       └── useIsMobile.js
└── tests/
    └── stockPriceComparison.test.js      # Unit test logika perbandingan harga stok
```

## Peta Route

| Path | Akses | Keterangan |
|---|---|---|
| `/` | Publik | Landing page |
| `/login`, `/register`, `/forgot-password` | Publik | Autentikasi Firebase |
| `/setup` | Login | Wajib isi profil warung sebelum masuk dashboard |
| `/dashboard` | Login + Setup | Ringkasan KPI & grafik prediksi potensi laba bulanan (Ridge) |
| `/scan-nota` | Login + Setup | Upload & verifikasi nota baru |
| `/scan-nota/edit/:id` | Login + Setup | Edit nota tersimpan/terverifikasi & tambah foto halaman lanjutan |
| `/daftar-produk` | Login + Setup | Daftar produk, kolom & filter kategori, edit harga/stok |
| `/cek-harga-stok` | Login + Setup | Perbandingan harga supplier offline vs Shopee & Tokopedia |
| `/barang-kadaluarsa` | Login + Setup | Pencatatan dan riwayat barang kadaluarsa |
| `/audit-history` | Login + Setup | Riwayat audit finansial & daftar nota |
| `/profil` | Login + Setup | Informasi profil warung |

## Persiapan & Konfigurasi

1. Install dependensi:

```powershell
cd frontend
npm install
```

2. Secara default `src/services/api.js` mengarah ke `http://localhost:5000/api`. Jika backend berjalan di alamat lain, buat `frontend/.env`:

```dotenv
VITE_API_URL=http://localhost:5000/api
```

3. Konfigurasi Firebase Web SDK sudah berada di `src/firebaseConfig.js`.

## Alur Penting di Sisi Klien

- **Autentikasi & Retry Token:** `src/services/api.js` menempelkan Firebase ID token ke setiap request API dan melakukan refresh token otomatis jika backend mengembalikan `401`. Request otomatis dibatalkan jika akun pengguna berganti.
- **Sinkronisasi Real-Time:** `src/services/liveSync.js` membuka koneksi SSE ke `/api/events` sehingga perubahan nota atau produk di perangkat/tab lain langsung memicu pembaruan data tanpa refresh manual.
- **Perilaku Cek Harga Stok:** Setelah memilih produk dari saran dropdown, pengguna menekan `Enter` atau tombol **Cari harga** untuk menampilkan hasil (dengan kartu loading). Hasil pencarian dipertahankan di `sessionStorage` saat pengguna berpindah ke link **Lihat nota** / tab lain dan kembali, sampai pengguna menekan tombol `X` untuk menghapus pencarian.

## Perintah Dev, Build & Pengujian

```powershell
# Jalankan server dev (http://localhost:5173)
npm run dev

# Build produksi ke folder dist/
npm run build

# Preview hasil build lokal
npm run preview

# Linting
npm run lint

# Unit test logika perbandingan harga stok
node --test tests/stockPriceComparison.test.js
```
