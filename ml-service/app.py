"""FastAPI ML & OCR Service untuk NOTARAID (Kios Nadya)."""

from contextlib import asynccontextmanager
from hmac import compare_digest
import os
from typing import Annotated, Any

from fastapi import APIRouter, Depends, FastAPI, File, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field

import ocr_paddle
import training_control
from account_model_store import ACCOUNT_KEY_PATTERN
from margin_service import get_margin_service
from ocr_paddle import get_paddle_engine, process_document
from ridge_service import get_ridge_service


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        get_paddle_engine()
    except Exception as exc:
        print(f"[ml-service] Preload PaddleOCR dilewati saat startup: {exc}")
    try:
        get_ridge_service()
    except Exception as exc:
        print(f"[ml-service] Preload Ridge Regression dilewati saat startup: {exc}")
    try:
        get_margin_service()
    except Exception as exc:
        print(f"[ml-service] Preload Random Forest Margin dilewati saat startup: {exc}")
    yield


app = FastAPI(title="NOTARAID ML & OCR Service", version="1.1.0", lifespan=lifespan)


def require_internal_ml_access(request: Request) -> None:
    service_token = os.environ.get("ML_SERVICE_TOKEN")
    if service_token:
        expected = f"Bearer {service_token}".encode()
        received = request.headers.get("authorization", "").encode()
        if compare_digest(received, expected):
            return
    elif request.client and request.client.host in {"127.0.0.1", "::1"}:
        return
    raise HTTPException(status_code=403, detail="Akses model ML hanya tersedia untuk backend internal.")


internal_access = [Depends(require_internal_ml_access)]
account_routes = APIRouter(prefix="/accounts", dependencies=internal_access)
AccountKey = Annotated[str, Field(pattern=ACCOUNT_KEY_PATTERN)]


class RidgePredictRequest(BaseModel):
    receipts: list[dict[str, Any]] = Field(default_factory=list)
    asOfMonth: str | None = Field(default=None, pattern=r"^[1-9][0-9]{3}-(0[1-9]|1[0-2])$")
    accountKey: AccountKey | None = None


class RidgeRetrainRequest(RidgePredictRequest):
    accountKey: AccountKey
    automatic: bool = False


class MarginRecommendRequest(BaseModel):
    items: list[dict[str, Any]] = Field(default_factory=list)
    validatedItemCount: int | None = None
    accountKey: AccountKey | None = None


class MarginRetrainRequest(BaseModel):
    items: list[dict[str, Any]] = Field(default_factory=list)
    accountKey: AccountKey
    automatic: bool = False


@app.get("/health")
def health():
    ridge_ok = False
    ridge_alpha = None
    rf_ok = False
    rf_version = None

    try:
        ridge_svc = get_ridge_service()
        ridge_ok = ridge_svc.model is not None
        ridge_alpha = ridge_svc.metadata.get("alpha")
    except Exception:
        pass

    try:
        rf_svc = get_margin_service()
        rf_ok = rf_svc.model is not None
        rf_version = rf_svc.metadata.get("model_versi")
    except Exception:
        pass

    return {
        "status": "ok",
        "service": "ml-service",
        "ocrEngine": "PaddleOCR",
        "ocrLoaded": ocr_paddle._PADDLE_ENGINE is not None,
        "ridgeLoaded": ridge_ok,
        "ridgeAlpha": ridge_alpha,
        "marginRfLoaded": rf_ok,
        "marginRfVersion": rf_version,
    }


@app.post("/ocr", dependencies=internal_access)
def run_ocr(file: UploadFile = File(...)):
    content = file.file.read(25 * 1024 * 1024 + 1)
    if len(content) > 25 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File OCR melebihi 25 MB.")
    if not content:
        raise HTTPException(
            status_code=400,
            detail="File yang dipilih kosong. Silakan pilih file nota yang lain.",
        )
    try:
        return process_document(
            file_bytes=content,
            filename=file.filename or "",
            mimetype=file.content_type or "",
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        print(f"[ml-service] Error OCR ({type(exc).__name__})")
        raise HTTPException(
            status_code=500,
            detail="Terjadi kendala saat membaca nota. Silakan coba unggah kembali.",
        ) from exc


@app.post("/predict/ridge", dependencies=internal_access)
@account_routes.post("/predict/ridge")
def predict_ridge(payload: RidgePredictRequest):
    try:
        return get_ridge_service(payload.accountKey).predict(payload.receipts, as_of_month=payload.asOfMonth)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        print(f"[ml-service] Error Ridge predict: {exc}")
        raise HTTPException(
            status_code=500,
            detail="Terjadi kendala saat menghitung prediksi Ridge Regression.",
        ) from exc


@app.post("/predict/ridge/retrain", dependencies=internal_access)
@account_routes.post("/predict/ridge/retrain")
def retrain_ridge(payload: RidgeRetrainRequest):
    try:
        return training_control.train("ridge", payload.accountKey, payload.receipts, payload.asOfMonth, payload.automatic)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        print(f"[ml-service] Error Ridge retrain: {exc}")
        raise HTTPException(
            status_code=500,
            detail="Terjadi kendala saat melatih ulang model Ridge Regression.",
        ) from exc


@app.post("/margin/recommend", dependencies=internal_access)
@account_routes.post("/margin/recommend")
def recommend_margin(payload: MarginRecommendRequest):
    try:
        return get_margin_service(payload.accountKey).recommend(
            payload.items, validated_item_count=payload.validatedItemCount
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        print(f"[ml-service] Error Margin recommend: {exc}")
        raise HTTPException(
            status_code=500,
            detail="Terjadi kendala saat menghitung rekomendasi margin.",
        ) from exc


@app.post("/margin/retrain", dependencies=internal_access)
@account_routes.post("/margin/retrain")
def retrain_margin(payload: MarginRetrainRequest):
    try:
        return training_control.train("rf_margin", payload.accountKey, payload.items, automatic=payload.automatic)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        print(f"[ml-service] Error Margin retrain: {exc}")
        raise HTTPException(
            status_code=500,
            detail="Terjadi kendala saat melatih ulang model Random Forest margin.",
        ) from exc


class StatusRequest(RidgeRetrainRequest):
    items: list[dict[str, Any]]


@account_routes.post("/status")
def account_status(payload: StatusRequest):
    """Baca status berdasarkan snapshot yang dikirim backend terautentikasi."""
    return {kind: training_control.inspect(kind, payload.accountKey, rows)[-1]
            for kind, rows in (("ridge", payload.receipts), ("rf_margin", payload.items))}


app.include_router(account_routes)
