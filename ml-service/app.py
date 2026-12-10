"""FastAPI ML & OCR Service untuk NOTARAID (Kios Nadya)."""
from contextlib import asynccontextmanager
from fastapi import FastAPI, File, HTTPException, UploadFile

from ocr_paddle import get_paddle_engine, process_document


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        get_paddle_engine()
    except Exception as exc:
        print(f"[ml-service] Preload PaddleOCR dilewati saat startup: {exc}")
    yield


app = FastAPI(title="NOTARAID ML & OCR Service", version="1.0.0", lifespan=lifespan)


@app.get("/health")
def health():
    return {"status": "ok", "service": "ml-service", "ocrEngine": "PaddleOCR"}


@app.post("/ocr")
async def run_ocr(file: UploadFile = File(...)):
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="File yang dipilih kosong. Silakan pilih file nota yang lain.")
    try:
        return process_document(
            file_bytes=content,
            filename=file.filename or "",
            mimetype=file.content_type or "",
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        print(f"[ml-service] Error OCR: {exc}")
        raise HTTPException(
            status_code=500,
            detail="Terjadi kendala saat membaca nota. Silakan coba unggah kembali.",
        ) from exc
