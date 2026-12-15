# NOTARAID ML & OCR Service (Python + FastAPI)

Layanan internal Python untuk memproses OCR nota (JPG, PNG, dan PDF multi-halaman) menggunakan **PaddleOCR (PP-OCRv4)** dan rekonstruksi baris berbasis koordinat Y-X dengan koreksi kemiringan (*deskew*).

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

## Endpoint

- `GET /health` — cek status layanan
- `POST /ocr` — `multipart/form-data` dengan field `file` (JPG, PNG, atau PDF)
