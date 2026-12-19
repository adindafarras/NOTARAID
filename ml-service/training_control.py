"""Validasi perubahan, status dan promosi model per akun untuk kedua jalur training."""
from collections import Counter
from datetime import date, datetime, timezone
from hashlib import sha256
import json
import math
from threading import BoundedSemaphore

from filelock import FileLock, Timeout
import numpy as np

from account_model_store import account_model_path, load_baseline_model, save_account_artifact

CAPACITY = BoundedSemaphore(1)


def valid_rows(kind, rows, month=None):
    """Gunakan observasi bisnis yang sama untuk progres dan training."""
    today = date.today().isoformat()
    for row in rows:
        try:
            stamp = row["date" if kind == "ridge" else "receiptDate"]
            if date.fromisoformat(stamp).isoformat() != stamp or stamp > today:
                continue
            if kind == "ridge":
                if stamp[:7] >= (month or today[:7]) or not math.isfinite(float(row["totalPotensiLaba"])):
                    continue
                if not 0 < float(row["totalKuantitas"]) < math.inf:
                    continue
            else:
                margin = float(row["markupPercent"])
                if not row.get("receiptId") or not str(row.get("itemName") or "").strip():
                    continue
                if not math.isfinite(float(row.get("diskon") or 0)) or float(row.get("diskon") or 0) < 0:
                    continue
                if not 0 <= margin <= 100 or (margin == 0 and row.get("marginDivalidasi") is not True):
                    continue
                if not all(0 < float(v) < math.inf for v in (
                    row["qty"], row.get("hargaBeliBersih", row.get("hargaBeli")), row.get("isiPerSatuan", 1))):
                    continue
            yield row
        except (KeyError, ValueError, TypeError, OverflowError):
            continue


def fingerprint(rows):
    """Hitung juga perubahan pada data lama tanpa menyimpan isi transaksi di status."""
    return Counter(sha256(json.dumps(row, sort_keys=True).encode()).hexdigest() for row in rows)


def promote(service, model, metadata, features, truth, predictions, count):
    """Bandingkan kandidat dan model aktif pada baris uji yang sama sebelum publikasi."""
    incumbent = service.model if service.model is not None else load_baseline_model(service.baseline_path)
    x = features if hasattr(incumbent, "feature_names_in_") else features.to_numpy()
    previous = np.asarray(incumbent.predict(x), dtype=float)
    actual = np.asarray(truth, dtype=float)
    ceiling = 100 if "markup_percent" == metadata.get("target") else np.inf

    def score(values):
        if not np.isfinite(values).all():
            raise ValueError("Prediksi tidak valid.")
        errors = actual - np.clip(values, 0, ceiling)
        return float(np.abs(errors).mean()), float(np.sqrt(np.mean(errors ** 2)))

    mae, rmse = score(predictions)
    old_mae, old_rmse = score(previous)
    variance = np.var(actual)
    service.evaluation = dict(mae=mae, rmse=rmse, previousMae=old_mae, previousRmse=old_rmse,
                              previousR2=float(1 - old_rmse ** 2 / variance) if variance else None,
                              r2=float(1 - rmse ** 2 / variance) if variance else None, testCount=len(actual))
    if mae > old_mae + 1e-8 or rmse > old_rmse + 1e-8:
        raise ValueError("Model baru ditolak karena MAE atau RMSE lebih besar dari model aktif.")
    if variance and service.evaluation["r2"] < 0:
        raise ValueError("Model baru ditolak karena R² negatif pada periode uji.")
    metadata.update(generation=service.metadata.get("generation", 0) + 1,
                    snapshot=getattr(service, "snapshot", {}), trained=count, metrics=service.evaluation)
    save_account_artifact(service.account_path, model, metadata)


def inspect(kind, key, rows, month=None, locked=False):
    """Bedakan data baru, koreksi dan data yang sudah dipakai model aktif."""
    from ridge_service import RidgeProfitService
    from margin_service import MarginPredictorService
    ridge = kind == "ridge"
    service = (RidgeProfitService if ridge else MarginPredictorService)(account_key=key, for_training=True)
    meta = service.metadata
    active = service.model is not None
    clean = list(valid_rows(kind, rows, month))
    snapshot = fingerprint(clean)
    before = Counter(meta.get("snapshot", {}))
    added = sum((snapshot - before).values())
    removed = sum((before - snapshot).values())
    count = len({r["date"][:7] for r in clean}) if ridge else len(clean)
    minimum = 8 if ridge else service.min_validated_items
    receipts = len({r.get("receiptId") for r in clean})
    progress = min(1, count / minimum, 1 if ridge else receipts / 5)
    threshold = 1 if ridge else 20
    state = "ready"
    if not clean:
        state = "empty"
    elif progress < 1:
        state = "collecting"
    elif active and not (added or removed):
        state = "active"
    elif active and max(added, removed) < threshold:
        state = "pending"
    elif active:
        state = "update"
    path = service.account_path
    try:
        last = json.loads(path.with_suffix(".status").read_text())
    except (OSError, ValueError):
        last = {}
    if last.get("state") == "training" and locked:
        last["state"] = "failed"
    if last.get("state") == "training" and not locked:
        try:
            with FileLock(str(path)+".lock", timeout=0):
                last["state"] = "failed"
        except Timeout:
            state = "training"
    digest = sha256(json.dumps(snapshot, sort_keys=True).encode()).hexdigest()
    if last.get("digest") == digest and last.get("state") in ("failed", "rejected") and state in ("ready", "update"):
        state = last["state"]
    # Setelah kandidat RF ditolak, kumpulkan perubahan berikutnya sebelum mencoba lagi.
    if not ridge and last.get("state") == "rejected" and last.get("snapshot") and state in ("ready", "update"):
        attempted = Counter(last["snapshot"])
        added = sum((snapshot - attempted).values())
        removed = sum((attempted - snapshot).values())
        if max(added, removed) < threshold:
            state = "pending"
    service.snapshot = snapshot
    return service, clean, digest, dict(state=state, count=count, minimum=minimum, receipts=receipts,
        progress=int(100 * progress), changes=max(added, removed), added=max(0, added-removed), threshold=threshold,
        personal=active, version=meta.get("model_versi") or "Ridge Colab",
        trained=meta.get("trained", meta.get("jumlah_observasi_latih") or meta.get("data_pelatihan", {}).get("jumlah_item_tervalidasi")),
        trainedAt=meta.get("tanggal_simpan"), metrics=meta.get("metrics"), lastAttempt=last.get("time"),
        lastResult=last.get("state"), evaluation=last.get("evaluation"))


def train(kind, key, rows, month=None, automatic=False):
    """Kunci lintas proses mencegah dua pelatihan menimpa versi akun yang sama."""
    path = account_model_path(kind, key)
    path.parent.mkdir(parents=True, exist_ok=True)
    if not CAPACITY.acquire(blocking=False):
        raise ValueError("Pelatihan lain sedang berjalan.")
    try:
        with FileLock(str(path)+".lock", timeout=0):
            service, clean, digest, status = inspect(kind, key, rows, month, locked=True)
            if automatic and status["state"] not in ("ready", "update", "failed"):
                return status
            def record(state):
                tmp = path.with_suffix(".pending")
                tmp.write_text(json.dumps(dict(state=state, digest=digest, snapshot=service.snapshot if state == "rejected" else None, evaluation=getattr(service, "evaluation", None),
                                               time=datetime.now(timezone.utc).isoformat())))
                tmp.replace(path.with_suffix(".status"))
            record("training")
            try:
                result = service.retrain(clean, month) if kind == "ridge" else service.retrain(clean)
            except Exception as error:
                record("rejected" if str(error).startswith("Model baru ditolak") else "failed")
                raise
            record("success")
            return result
    except Timeout as exc:
        raise ValueError("Pelatihan akun sedang berjalan.") from exc
    finally:
        CAPACITY.release()
