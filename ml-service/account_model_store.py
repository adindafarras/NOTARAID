"""Persistensi artefak terlatih per akun. Model bawaan tetap dibaca dari folder model."""

import json
import os
import re
from functools import lru_cache
from pathlib import Path
from tempfile import NamedTemporaryFile

import joblib

ACCOUNT_KEY_PATTERN = r"^[a-f0-9]{64}$"
BASELINE_MODELS_DIR = Path(os.environ.get("ML_BASELINE_MODELS_DIR") or Path(__file__).resolve().parent.parent)
DEFAULT_ACCOUNT_MODELS_DIR = Path(__file__).resolve().parent / "models" / "accounts"


def account_model_path(model_type: str, account_key: str | None) -> Path | None:
    if account_key is None:
        return None
    if not re.fullmatch(ACCOUNT_KEY_PATTERN, account_key):
        raise ValueError("Identitas model akun tidak valid.")
    root = Path(os.environ.get("ML_ACCOUNT_MODELS_DIR") or DEFAULT_ACCOUNT_MODELS_DIR)
    return root / model_type / f"{account_key}.joblib"


def load_artifact(default_model_path: Path, default_meta_path: Path, account_path: Path | None, *, for_training: bool):
    """Coba versi aktif, cadangan akun dan terakhir model dasar Colab."""
    if account_path is not None:
        for candidate in (account_path, account_path.with_suffix(".previous")):
            if not candidate.is_file():
                continue
            try:
                artifact = joblib.load(candidate)
                if not callable(getattr(artifact["model"], "predict", None)) or not isinstance(artifact["metadata"], dict):
                    raise ValueError("Artefak tidak lengkap")
                return artifact["model"], artifact["metadata"]
            except Exception as error:
                print("Artefak akun gagal dimuat:", type(error).__name__)

    # Retrain pertama hanya perlu konfigurasi dari metadata bawaan.
    return (None if for_training else load_baseline_model(default_model_path)), load_baseline_metadata(default_meta_path)


@lru_cache(maxsize=4)
def load_baseline_model(path: Path):
    return joblib.load(path)


@lru_cache(maxsize=4)
def load_baseline_metadata(path: Path) -> dict:
    with path.open(encoding="utf-8") as file:
        return json.load(file)


def save_account_artifact(account_path: Path, model, metadata: dict) -> None:
    """Terbitkan artefak lengkap secara atomik dan pertahankan satu cadangan."""
    account_path.parent.mkdir(parents=True, exist_ok=True)
    pending_path = None
    try:
        with NamedTemporaryFile(dir=account_path.parent, suffix=".tmp", delete=False) as file:
            pending_path = Path(file.name)
            joblib.dump({"model": model, "metadata": metadata}, file)
            file.flush()
            os.fsync(file.fileno())
        # Jangan menimpa cadangan sehat ketika berkas aktif rusak.
        if account_path.exists():
            try:
                old = joblib.load(account_path)
                usable = callable(getattr(old["model"], "predict", None)) and isinstance(old["metadata"], dict)
            except Exception:
                usable = False
            if usable:
                import shutil
                backup = pending_path.with_suffix(".backup")
                try:
                    shutil.copyfile(account_path, backup)
                    backup.replace(account_path.with_suffix(".previous"))
                finally:
                    backup.unlink(missing_ok=True)
        pending_path.replace(account_path)
    finally:
        if pending_path is not None:
            pending_path.unlink(missing_ok=True)
