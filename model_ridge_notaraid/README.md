# Integrasi Model Ridge Regression Prediksi Potensi Laba (`model_ridge_notaraid`)

Folder ini menyimpan artefak model bawaan (hasil eksperimen Google Colab dengan alur CRISP-DM) untuk memprediksi **total potensi laba bulanan satu bulan ke depan** (*one-month-ahead forecasting*) pada Dashboard NOTARAID.

Catatan penting: nilai yang diprediksi adalah **estimasi potensi laba** dari nota kulakan supplier yang telah terverifikasi (dengan asumsi seluruh barang terjual), bukan laba aktual kasir/POS.

## Isi Folder

- `model_ridge_notaraid.joblib` — Pipeline scikit-learn berisi `StandardScaler` dan `Ridge`.
- `metadata_ridge_notaraid.json` — Daftar fitur, nilai `alpha`, parameter `scaler_mean` & `scaler_scale`, `intercept` & `coef_terstandar` (dipakai juga oleh fallback lokal Express), periode pelatihan, serta metrik evaluasi rolling-origin 8 bulan uji.

## Ringkasan Model Bawaan

- **Target:** `total_potensi_laba` (Rupiah, satu bulan ke depan)
- **Hyperparameter:** `alpha = 100.0`
- **Periode pelatihan Colab:** `2025-04` s.d. `2026-11` (`20` observasi efektif dari deret 23 bulan kalender penuh `2025-01` s.d. `2026-11`; bulan tanpa transaksi tetap dimasukkan dengan nilai `0`, dan bulan berjalan yang belum selesai tidak ikut dilatih)
- **Evaluasi rolling-origin 8 bulan uji (`2026-04` s.d. `2026-11`):**
  - `MAE = Rp 164.452,30`
  - `RMSE = Rp 206.978,66`
  - `R² = -0,1754` (artinya dengan histori yang masih terbatas dan adanya bulan kosong/lonjakan, akurasi model belum mengalahkan rata-rata sederhana; hasil prediksi selalu ditampilkan jujur sebagai estimasi kisaran, bukan angka pasti)
- **Contoh prediksi `2026-12` di metadata:** estimasi `Rp 148.048,33`, kisaran indikatif `Rp 0` – `Rp 312.500,63` (`estimasi ± MAE uji`, dibatasi bawah `0`)
- **Versi scikit-learn:** `1.5.1` (tanggal simpan `2026-12-15 19:41:06`)

### 2 Fitur Kausal yang Dipakai

Urutan fitur yang dibaca model (`urutan_fitur`):

1. `rolling_3` — Rata-rata `total_potensi_laba` dari 3 bulan sebelumnya (tidak termasuk bulan yang diprediksi)
2. `lag_1_total_kuantitas` — Total kuantitas barang yang dibeli pada 1 bulan sebelumnya

Keduanya selalu tersedia sebelum bulan target dimulai sehingga tidak terjadi kebocoran data (*data leakage*). Ini juga alasan mengapa garis putus-putus Ridge di grafik Dashboard baru mulai tampil setelah tersedia 3 bulan histori sebelumnya.

## Alur Integrasi ke Backend Express & `ml-service`

```text
Dashboard (React)
    │  GET /api/predict/laba
    ▼
backend/controllers/predictController.js
    │  ambil & ringkas nota terverifikasi milik akun dari Firestore
    ▼
backend/services/mlServiceClient.js
    │  POST /accounts/predict/ridge
    ▼
ml-service/ridge_service.py
    │  bentuk deret bulan kalender penuh → hitung rolling_3 & lag_1_total_kuantitas
    ▼
Kembalikan deret historis, garis prediksi Ridge, estimasi bulan depan & kisaran (± MAE)
```

1. **Inferensi prediksi:** Dashboard memanggil `GET /api/predict/laba`. Backend mengambil nota terverifikasi milik akun (data sintetis dikecualikan), meringkasnya per nota, lalu meneruskannya ke `ml-service` (`/accounts/predict/ridge`).
2. **Fallback lokal di Express (tanpa Python):** Jika `ml-service` sedang tidak aktif atau timeout, `backend/services/mlServiceClient.js` tetap dapat menghitung prediksi Ridge langsung di Node.js memakai rumus terstandar dari `metadata_ridge_notaraid.json`:
   - `z_i = (x_i - scaler_mean[i]) / scaler_scale[i]`
   - `prediksi = intercept + sum(coef_terstandar[i] * z_i)`
   Jadi grafik Dashboard tetap menampilkan angka estimasi yang konsisten meskipun layanan Python mati.
3. **Retraining per akun:**
   - Dapat dipicu manual lewat tombol **Perbarui Model** (`POST /api/predict/ridge/retrain`) atau otomatis oleh `backend/services/trainingScheduler.js` setiap 6 jam selama `ML_AUTO_RETRAIN` bukan `false`.
   - Syarat data di `ml-service/training_control.py`: minimal `8` bulan aktif yang sudah selesai (bulan berjalan tidak dihitung).
   - Model kandidat baru disimpan ke `ml-service/models/accounts/ridge/<accountKey>.joblib` (dengan backup `.previous`) hanya jika lolos *promotion guard* (`MAE`/`RMSE` tidak lebih buruk dari model aktif dan `R² >= 0` pada periode uji).

## Cara Memperbarui Model Bawaan dari Google Colab

Jika model dilatih ulang di Google Colab dan ingin dijadikan baseline baru:

1. Pastikan urutan fitur tetap `["rolling_3", "lag_1_total_kuantitas"]` dengan pipeline `StandardScaler` + `Ridge`.
2. Ganti `model_ridge_notaraid.joblib` dan `metadata_ridge_notaraid.json` di folder ini.
3. Pastikan field `preprocessing.scaler_mean`, `preprocessing.scaler_scale`, `parameter_ridge.intercept`, `parameter_ridge.coef_terstandar`, dan `evaluasi_rolling_8_bulan.MAE` tetap terisi agar fallback lokal Express berjalan akurat.
4. Restart `ml-service` dan `backend` agar artefak dan metadata baru langsung digunakan.
