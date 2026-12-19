# ML & OCR Service NOTARAID (`ml-service`)

Layanan FastAPI Python untuk menangani tiga proses utama di sisi server ML:

1. **OCR Nota (`ocr_paddle.py`)** — Ekstraksi teks nota menggunakan `PaddleOCR` untuk file gambar (`JPG`, `PNG`, `WebP`, `HEIC`) maupun `PDF` (hybrid: teks PDF langsung atau render ke gambar jika hasil scan), termasuk pemotongan/tiling otomatis untuk struk panjang.
2. **Prediksi Potensi Laba Bulanan (`ridge_service.py`)** — Inferensi dan pelatihan ulang model Ridge Regression per akun.
3. **Rekomendasi Margin (`margin_service.py`)** — Inferensi dan pelatihan ulang model Random Forest Regression per akun.

## Struktur Folder

```text
ml-service/
├── app.py                    # Entry point FastAPI, proteksi akses internal, dan routing
├── ocr_paddle.py             # Mesin PaddleOCR + pemrosesan gambar/PDF/HEIC
├── ridge_service.py          # Agregasi bulanan, inferensi, & retrain Ridge Regression
├── margin_service.py         # Fitur kronologis, inferensi, cold-start, & retrain Random Forest
├── account_model_store.py    # Penyimpanan model per akun (atomik + backup .previous)
├── training_control.py       # Validasi baris, deteksi perubahan data, & penjaga promosi model
├── requirements.txt          # Dependensi utama runtime
├── requirements-test.txt     # Dependensi untuk pengujian
└── tests/
    ├── test_account_models.py
    └── test_training_control.py
```

## Penyimpanan Model: Bawaan vs Per Akun

- **Model bawaan (hasil Colab):** Dibaca langsung dari root repositori (`../model_ridge_notaraid/` dan `../model_rf_margin_notaraid/`). Lokasinya dapat diubah melalui environment variable `ML_BASELINE_MODELS_DIR`.
- **Model per akun (hasil retrain di aplikasi):** Disimpan terisolasi di `ml-service/models/accounts/{ridge,rf_margin}/<accountKey>.joblib` (diabaikan Git) dengan file cadangan `.previous`.
- **Penjaga promosi (`training_control.py`):** Sebelum model baru dipublikasikan sebagai model aktif akun, sistem membandingkannya dengan model aktif pada baris uji yang sama. Model kandidat ditolak apabila `MAE` atau `RMSE` lebih buruk dari model aktif, atau jika `R²` bernilai negatif pada periode uji.

## Keamanan Akses Internal

Semua endpoint selain `GET /health` dilindungi oleh `require_internal_ml_access` di `app.py`:

- Jika environment variable `ML_SERVICE_TOKEN` diisi, setiap request wajib membawa header `Authorization: Bearer <ML_SERVICE_TOKEN>` yang cocok (di backend `backend/.env` harus diisi nilai yang sama).
- Jika `ML_SERVICE_TOKEN` kosong, layanan hanya menerima koneksi dari localhost (`127.0.0.1` atau `::1`).

## Daftar Endpoint

| Method | Path | Keterangan |
|---|---|---|
| `GET` | `/health` | Cek status layanan dan apakah PaddleOCR, Ridge, serta Random Forest sudah termuat |
| `POST` | `/ocr` | Upload file nota (`file`, maks. 25 MB di sisi FastAPI; dibatasi 10 MB di middleware Express) |
| `POST` | `/predict/ridge` | Prediksi potensi laba bulanan Ridge (baseline atau sesuai `accountKey`) |
| `POST` | `/accounts/predict/ridge` | Alias khusus backend untuk prediksi Ridge per akun |
| `POST` | `/predict/ridge/retrain` | Latih ulang model Ridge untuk `accountKey` tertentu |
| `POST` | `/accounts/ridge/retrain` | Alias khusus backend untuk retrain Ridge per akun |
| `POST` | `/margin/recommend` | Rekomendasi margin per item (baseline atau sesuai `accountKey`) |
| `POST` | `/accounts/margin/recommend` | Alias khusus backend untuk rekomendasi margin per akun |
| `POST` | `/margin/retrain` | Latih ulang model Random Forest margin untuk `accountKey` tertentu |
| `POST` | `/accounts/margin/retrain` | Alias khusus backend untuk retrain Random Forest per akun |
| `POST` | `/accounts/status` | Ringkasan status kesiapan & progres data latih kedua model (`ridge` dan `rf_margin`) untuk satu akun |

## Instalasi & Menjalankan

Disarankan memakai Python 3.11 atau 3.12.

```powershell
cd ml-service
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt

# Jalankan server (port default 8000, cocok dengan ML_SERVICE_URL backend)
.\.venv\Scripts\uvicorn.exe app:app --host 127.0.0.1 --port 8000
```

Saat startup, `app.py` mencoba melakukan preload PaddleOCR, model Ridge, dan model Random Forest. Jika salah satu gagal dimuat, server tetap menyala dan mencatat pesan peringatan di log terminal.

## Menjalankan Unit Test

```powershell
cd ml-service
python -m unittest discover -s tests -v
```

Untuk dokumentasi detail tiap model dan alur integrasinya dengan Express, lihat:
- [../model_ridge_notaraid/README.md](../model_ridge_notaraid/README.md)
- [../model_rf_margin_notaraid/README.md](../model_rf_margin_notaraid/README.md)
