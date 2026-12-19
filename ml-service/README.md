# NOTARAID ML & OCR Service (Python + FastAPI)

Layanan internal Python untuk memproses:
1. **OCR Nota** (JPG, PNG, HEIC, dan PDF multi-halaman) menggunakan **PaddleOCR (PP-OCRv4)**.
2. **Prediksi Potensi Laba Bulanan** menggunakan **Ridge Regression** (`rolling_3`, `lag_1_total_kuantitas`).
3. **Rekomendasi Margin Per Item** menggunakan **Random Forest Regression** (6 fitur inti + kebijakan *cold start*).

## Instalasi

```bash
cd ml-service
pip install -r requirements.txt
```

## Menjalankan Layanan

```bash
uvicorn app:app --host 127.0.0.1 --port 8000
```

Secara default, backend Express membaca `ML_SERVICE_URL=http://127.0.0.1:8000`.

## Model per akun

Express membentuk `accountKey` dari UID Firebase yang terverifikasi dan memakai endpoint internal `/accounts`. Model Ridge dan RF yang dilatih ulang disimpan secara terpisah per akun di `models/accounts/`. Akun yang belum retrain memakai artefak bawaan. Mode fallback ketika Python tidak tersedia tetap memakai metadata bawaan, dan saran margin masih dapat memakai riwayat dari akun yang sedang login.

Untuk deployment dengan dua layanan terpisah, tetapkan `ML_SERVICE_TOKEN` yang sama pada Express dan FastAPI, dan gunakan jaringan internal atau HTTPS. Tanpa token, endpoint model menerima koneksi loopback saja. Proses Express dan FastAPI harus diperbarui bersama, karena Express memakai path `/accounts` untuk menghindari retrain global pada FastAPI versi lama.

Jika filesystem deployment bisa terhapus saat restart atau redeploy, arahkan `ML_ACCOUNT_MODELS_DIR` di FastAPI ke volume persisten. Gunakan volume yang sama antarproses FastAPI jika menjalankan beberapa instance. Model bawaan yang dikirim bersama aplikasi tetap digunakan sebagai cadangan. Artefak akun lokal dikecualikan dari Git.

Model bawaan dibaca dari ekspor Colab di folder `model_ridge_notaraid/` dan `model_rf_margin_notaraid/` pada root repositori. Sertakan kedua folder dalam deployment, atau atur `ML_BASELINE_MODELS_DIR` ke direktori induknya pada masing-masing layanan. Artefak hasil retrain global lama di `ml-service/models/ridge/` dan `ml-service/models/rf_margin/` tetap tersimpan. Sistem tidak memakainya karena pemilik artefak tersebut belum tercatat.

## Endpoint

- `GET /health` — cek status layanan dan status model Ridge & Random Forest
- `POST /ocr` — `multipart/form-data` dengan field `file` (JPG, PNG, HEIC, atau PDF)
- `POST /accounts/predict/ridge` — hitung deret bulanan dan prediksi potensi laba 1 bulan ke depan
- `POST /accounts/predict/ridge/retrain` — latih ulang Ridge dari histori nota akun
- `POST /accounts/margin/recommend` — rekomendasikan margin (%) individual per item nota
- `POST /accounts/margin/retrain` — latih ulang Random Forest dari item tervalidasi akun

Path internal tanpa awalan `/accounts` tetap tersedia untuk kompatibilitas. Semua permintaan retrain wajib menyertakan `accountKey`.

## Pemeliharaan model akun

Jalankan FastAPI dari folder ini dengan Python 3.11 dan dependensi requirements.txt.
Pasang juga requirements-test.txt untuk pengujian. Jalankan `python -m unittest discover -s tests`.
Gunakan `python -m uvicorn app:app --host 127.0.0.1 --port 8000` untuk server lokal.
Status OCR dan status kedua model tercantum pada GET /health. Uji PDF digital tidak memerlukan Paddle.

Backend memeriksa profil pengguna semenit setelah mulai dan setiap enam jam. Set ML_AUTO_RETRAIN=false di backend untuk mematikan jadwal. GET /api/predict/status membutuhkan Firebase Bearer. Perhatikan bahwa notifikasi tidak tersedia jika FastAPI mati.
Ridge memakai minimal delapan bulan selesai dengan nota. RF membutuhkan minimal 100 item dari lima nota dan 20 perubahan setelah pelatihan atau penolakan. Hanya data terverifikasi non-sintetis yang masuk.
Folder akun menyimpan .joblib, .previous, .status dan .lock. Lindungi akses tulis dan cadangkan folder ini. Jangan memuat artefak dari sumber yang tidak dipercaya.
