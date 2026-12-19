# Integrasi Model Random Forest Rekomendasi Margin (`model_rf_margin_notaraid`)

Folder ini menyimpan artefak model bawaan (hasil eksperimen Google Colab dengan alur CRISP-DM) untuk memberi **rekomendasi margin keuntungan per item** pada halaman Scan Nota / Verifikasi NOTARAID.

Model ini hanya bersifat alat bantu. Pemilik Kios Nadya tetap bisa memakai, mengubah, atau mengabaikan angka saran margin sebelum nota difinalisasi.

## Isi Folder

- `model_rf_margin_notaraid.joblib` — Pipeline scikit-learn (`ColumnTransformer` berisi `OneHotEncoder` + `SimpleImputer(median)`, diikuti `RandomForestRegressor`).
- `metadata_rf_margin_notaraid.json` — Informasi versi, urutan fitur, hyperparameter, statistik data latih, metrik uji, serta kebijakan *cold start* (rata-rata margin per kategori dan margin default).

## Ringkasan Model Bawaan (`rf_margin_v1.0`)

- **Target:** `markup_percent` (persentase margin laba per item)
- **Data latih Colab:** `487` item tervalidasi dari `52` nota asli (rentang `2025-01-16` s.d. `2026-12-05`, rata-rata margin `19,07%`)
- **Hyperparameter:** `n_estimators = 100`, `max_depth = 5`, `max_features = 0.5`, `min_samples_leaf = 1`
- **Evaluasi data uji (90 item):** `MAE = 7,39` poin persen, `RMSE = 11,30` poin persen, `R² = 0,0223`
- **Versi scikit-learn:** `1.5.1` (tanggal simpan `2026-12-15 20:21:14`)

### 6 Fitur Inti yang Dipakai

Urutan fitur yang dibaca model (`urutan_fitur_input`):

1. `kategori_norm` (kategorikal) — Kategori produk yang sudah dinormalisasi
2. `satuan_kemasan_norm` (kategorikal) — Satuan kemasan (`Pcs`, `Box`, `Dus`, `Pack`, `Renceng`, dll.)
3. `harga_beli_bersih_clean` (numerik) — Harga beli bersih per satuan
4. `qty_clean` (numerik) — Kuantitas pembelian
5. `persentase_diskon` (numerik) — Persentase diskon baris (0–100)
6. `margin_terakhir` (numerik) — Margin dari pembelian sebelumnya untuk produk yang sama, dihitung secara kronologis agar tidak bocor dari transaksi yang sedang diprediksi

Fitur turunan seperti `hargaJualSatuan`, `hargaJual`, dan `totalPotensiLaba` **tidak digunakan** karena dihitung langsung dari margin.

## Alur Integrasi ke Backend Express & `ml-service`

```text
Scan Nota (React)
    │  POST /api/margin/recommend
    ▼
backend/controllers/marginController.js
    │  ambil nota terverifikasi milik akun dari Firestore
    ▼
backend/services/mlServiceClient.js
    │  POST /accounts/margin/recommend
    ▼
ml-service/margin_service.py
    │  susun 6 fitur kronologis → muat model akun / bawaan
    ▼
Kembalikan rekomendasi margin (%) + tingkat keyakinan per item
```

1. **Inferensi rekomendasi:** Frontend mengirim daftar item hasil OCR ke `POST /api/margin/recommend`. Backend meneruskan data beserta riwayat item terverifikasi akun ke `ml-service` (`/accounts/margin/recommend`).
2. **Kebijakan *cold start* & fallback:**
   - Jika jumlah item tervalidasi akun masih di bawah `100` (`ambang_minimum_item`), sistem menggunakan fallback rata-rata margin per kategori (`rata_margin_per_kategori` di metadata) atau nilai default `15%`.
   - Jika `ml-service` sedang mati atau timeout, `backend/services/mlServiceClient.js` tetap membaca `metadata_rf_margin_notaraid.json` untuk memberikan saran kategori/default secara lokal sehingga proses verifikasi nota tidak terhenti.
3. **Feedback loop dari keputusan pemilik:** Saat pemilik menyimpan margin item (`PATCH /api/receipts/:id/items/:itemIndex/margin`) dan memverifikasi nota (`PATCH /api/receipts/:id/verify`), backend mencatat:
   - `marginDivalidasi: true`
   - `marginRekomendasi` (angka saran sebelumnya)
   - `sumberMargin` (`rekomendasi_ai`, `koreksi_pemilik`, atau `manual`)
   Data ini kemudian ikut dibaca sebagai bahan latih berikutnya (margin `0%` hanya ikut dilatih jika `marginDivalidasi === true`, supaya nilai default yang belum diisi tidak merusak model).
4. **Retraining per akun:**
   - Bisa dijalankan manual dari `POST /api/margin/retrain`, atau otomatis oleh `backend/services/trainingScheduler.js` (pengecekan berkala setiap 6 jam selama `ML_AUTO_RETRAIN` bukan `false`).
   - Syarat data di `ml-service/training_control.py`: minimal `100` item tervalidasi dan minimal `5` nota unik.
   - Model kandidat baru disimpan ke `ml-service/models/accounts/rf_margin/<accountKey>.joblib` (dengan backup `.previous`) hanya jika lolos *promotion guard* (`MAE`/`RMSE` tidak lebih buruk dari model aktif dan `R² >= 0` pada periode uji).

## Cara Memperbarui Model Bawaan dari Google Colab

Jika model dilatih ulang di Google Colab dan ingin dijadikan baseline baru untuk semua akun baru:

1. Pastikan urutan dan nama 6 fitur pada pipeline tetap sama (`urutan_fitur_input` di atas).
2. Ganti `model_rf_margin_notaraid.joblib` dan `metadata_rf_margin_notaraid.json` di folder ini.
3. Pastikan key `cold_start_policy` (`ambang_minimum_item`, `default_margin_persen`, `rata_margin_per_kategori`) tetap ada di file JSON karena dipakai sebagai fallback oleh backend Express.
4. Restart `ml-service` dan `backend` agar model dan metadata baru dimuat ulang.
