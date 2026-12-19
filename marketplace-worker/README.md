# Uji lokal Cek Harga Stok

Mode bawaan menampilkan harga tersimpan. Proses pengambilan berjalan melalui satu worker terpisah. API dan worker memakai konfigurasi dari `backend/.env` yang sama dan mengakses Firestore melalui Admin SDK.

## Pengambilan otomatis melalui Apify

Konfigurasi satu kali oleh pengelola aplikasi di `backend/.env` yang diabaikan Git.

```dotenv
MARKETPLACE_SOURCE=live
MARKETPLACE_PROVIDER=apify
MARKETPLACE_PLATFORMS=shopee,tokopedia
APIFY_API_TOKEN=TOKEN_AKUN_APIFY
```

Isi token dari halaman Integrations di Apify Console. Mulai ulang API dan jalankan `node backend/scripts/marketplaceWorker.js`. Di Cek Harga Stok, cari satu produk dan pilih hasilnya. Worker meminta data dari dua Actor secara terpisah dan aplikasi menampilkan hasil yang cocok bersama harga nota.

Worker memakai akun Apify milik pengelola dengan batas permintaan 20 baris dan maksimum US$0,12 per proses Actor. Pencarian melibatkan satu proses per marketplace saat cache enam jam belum tersedia. Kuota dan akses Actor mengikuti paket akun Apify. Baris dengan harga rentang, varian belum pasti, atau isi kemasan belum diketahui tidak menentukan harga terbaik. Harga yang sebelumnya tercatat tetap tersedia.

## Pengambilan otomatis dengan sesi akun sistem

Pada `backend/.env` gunakan `MARKETPLACE_SOURCE=live`, `MARKETPLACE_PROVIDER=system_browser`, serta `MARKETPLACE_PLATFORMS=shopee,tokopedia`. Mulai ulang backend setelah mengubah pengaturan.

Pengelola menyiapkan satu profil Chrome terpisah untuk setiap marketplace dari komputer tempat worker berjalan. Hentikan worker ketika membuka profil untuk penyiapan atau perpanjangan sesi.

```powershell
node backend/scripts/marketplaceWorker.js --setup-session tokopedia
node backend/scripts/marketplaceWorker.js --setup-session shopee
node backend/scripts/marketplaceWorker.js
```

Pada dua perintah penyiapan, pengelola masuk langsung di halaman marketplace yang dibuka Chrome, lalu mengetik `SIMPAN` saat halaman akun atau beranda terlihat. Password masuk ke halaman marketplace. Profil disimpan di `marketplace-worker/.profiles/` yang diabaikan Git. `MARKETPLACE_PROFILE_ROOT` boleh menunjuk folder pribadi lain. Gunakan satu worker untuk profil tersebut.

Pengguna web cukup memilih produk. Worker membuka halaman pencarian menggunakan profil sistem. Saat marketplace meminta login ulang atau verifikasi, worker menyimpan statusnya dan halaman tetap menampilkan harga sebelumnya jika ada. Pengelola mengulang penyiapan profil bila perlu. Keberhasilan pencarian dengan akun perlu diperiksa langsung per platform.

## Pilot dengan akses otomatis yang diizinkan

Pasang dependensi ke lingkungan Python khusus dari folder proyek.

```powershell
python -m venv marketplace-worker/.venv
& ./marketplace-worker/.venv/Scripts/python.exe -m pip install -r marketplace-worker/requirements.txt
```

Worker otomatis memakai Google Chrome yang terpasang di direktori Program Files Windows. `MARKETPLACE_BROWSER_CHANNEL=chrome` juga bisa dipakai untuk memilih Chrome secara eksplisit. Jika memakai Chromium Playwright, pasang browser dengan `& ./marketplace-worker/.venv/Scripts/python.exe -m playwright install chromium`.

Gunakan `MARKETPLACE_SOURCE=live` dan masukkan platform yang diizinkan pada `MARKETPLACE_PLATFORMS`, misalnya `shopee,tokopedia` jika keduanya tersedia. Terapkan variabel ini untuk API dan worker, lalu mulai ulang API dan jalankan `node backend/scripts/marketplaceWorker.js`. Worker membaca URL pencarian dan kandidat selector dari `live-selectors.json`. Kandidat ini perlu diverifikasi pada halaman yang dapat diakses saat uji pertama. Jika markup berbeda, gunakan `MARKETPLACE_LIVE_CONFIG` untuk menunjuk ke konfigurasi pengganti. Setiap platform memuat `url` dengan placeholder `{keyword}` dan objek `selectors`. Selector `price` harus menunjuk harga untuk varian tersebut. Selector opsional `qualification` membaca keterangan voucher atau pilihan varian. Mulai dari satu produk. Worker membuka satu halaman hasil per job.

Cache bawaan enam jam, bisa diubah melalui `MARKETPLACE_TTL_HOURS`. Job gagal juga memiliki jeda sebelum pengulangan. Jika Chrome atau halaman sumber gagal, cache produk dan platform yang sudah ada dipertahankan.

## Firestore

`marketplace_prices` dan `scrape_jobs` diakses lewat endpoint Express yang memeriksa pemilik produk. Jangan tambahkan izin klien langsung untuk kedua koleksi pada konfigurasi Firebase. Periksa aturan yang aktif sebelum publikasi, terutama aturan wildcard lama yang mungkin memberi izin secara umum. Query saat ini memakai filter kesetaraan untuk akun dan produk pada harga, serta status pada antrean.
