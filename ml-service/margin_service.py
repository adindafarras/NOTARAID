"""Layanan inferensi & retraining rekomendasi margin NOTARAID berbasis Random Forest."""

from __future__ import annotations

import re
from datetime import datetime
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error
from sklearn.model_selection import GridSearchCV, TimeSeriesSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

from account_model_store import BASELINE_MODELS_DIR, account_model_path, load_artifact

DEFAULT_MODEL_PATH = BASELINE_MODELS_DIR / "model_rf_margin_notaraid" / "model_rf_margin_notaraid.joblib"
DEFAULT_META_PATH = DEFAULT_MODEL_PATH.with_name("metadata_rf_margin_notaraid.json")

CATEGORICAL_COLS = ["kategori_norm", "satuan_kemasan_norm"]
NUMERIC_COLS = [
    "harga_beli_bersih_clean",
    "qty_clean",
    "persentase_diskon",
    "margin_terakhir",
]
FEATURE_COLS = [*CATEGORICAL_COLS, *NUMERIC_COLS]


def normalisasi_teks(teks: Any) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", str(teks or "").lower())).strip()


def normalisasi_kategori(kategori: Any) -> str:
    nilai = str(kategori or "").strip()
    return nilai if nilai else "Lainnya"


def normalisasi_satuan(satuan: Any, isi_per_satuan: float = 1.0) -> str:
    u = str(satuan or "").strip().lower()
    if u in {"box", "bok"}:
        return "Box"
    if u in {"rcg", "rtg"}:
        return "Renceng"
    if u == "dus":
        return "Dus"
    if u in {"pak", "pck", "pack"}:
        return "Pack"
    if u in {"krt", "karton"}:
        return "Karton"
    if u in {"lsn", "lusin"}:
        return "Lusin"
    if u in {"pcs", "sat", "sct", "bks"}:
        return "Pcs"
    if u == "toples":
        return "Toples"
    if u in {"sack", "karung"}:
        return "Karung"
    return "Pcs" if isi_per_satuan <= 1 else "Lainnya"


def _bump_minor_version(version_str: str) -> str:
    match = re.match(r"^(.*_v)(\d+)\.(\d+)$", str(version_str or ""))
    if match:
        prefix, major, minor = match.groups()
        return f"{prefix}{major}.{int(minor) + 1}"
    return "rf_margin_v1.1"


def _compute_discount_pct(item: dict[str, Any]) -> float:
    if item.get("persentaseDiskon") is not None:
        return float(np.clip(float(item["persentaseDiskon"]), 0.0, 100.0))
    harga_beli = float(item.get("hargaBeli") or item.get("hargaBeliBersih") or 0.0)
    qty = float(item.get("qty") or 0.0)
    diskon = float(item.get("diskon") or 0.0)
    gross = harga_beli * qty
    if gross <= 0 or diskon <= 0:
        return 0.0
    return float(np.clip((diskon / gross) * 100.0, 0.0, 100.0))


class MarginPredictorService:
    """Memuat model Random Forest terlatih beserta dukungan rekomendasi & retrain."""

    def __init__(self, model_path: Path = DEFAULT_MODEL_PATH, meta_path: Path = DEFAULT_META_PATH,
                 *, account_key: str | None = None, for_training: bool = False):
        self.baseline_path = Path(model_path)
        self.account_path = account_model_path("rf_margin", account_key)
        self.model, self.metadata = load_artifact(
            Path(model_path), Path(meta_path), self.account_path, for_training=for_training
        )
        self.feature_cols = self.metadata.get("urutan_fitur_input", FEATURE_COLS)
        policy = self.metadata.get("cold_start_policy", {})
        self.min_validated_items = int(policy.get("ambang_minimum_item", 100))
        self.default_margin = float(policy.get("default_margin_persen", 15))
        self.category_means = dict(policy.get("rata_margin_per_kategori", {}))

    def recommend(self, items: list[dict[str, Any]], validated_item_count: int | None = None) -> dict[str, Any]:
        """Menghasilkan rekomendasi margin individual untuk setiap item dalam nota."""
        if not items:
            return {
                "modelVersion": self.metadata.get("model_versi", "rf_margin_v1.0"),
                "note": self.metadata.get("catatan_penting", ""),
                "recommendations": [],
            }

        if validated_item_count is None:
            validated_item_count = int(
                self.metadata.get("data_pelatihan", {}).get("jumlah_item_tervalidasi", 0)
            )

        prepared_rows = []
        for it in items:
            isi = float(it.get("isiPerSatuan") or 1.0)
            kat = normalisasi_kategori(it.get("kategori"))
            sat = normalisasi_satuan(it.get("satuanKemasan"), isi)
            hbb = float(it.get("hargaBeliBersih") or it.get("hargaBeli") or 0.0)
            qty = float(it.get("qty") or 0.0)
            pct_diskon = _compute_discount_pct(it)
            margin_last = it.get("marginTerakhir")
            prepared_rows.append(
                {
                    "itemName": it.get("itemName", ""),
                    "kategori_norm": kat,
                    "satuan_kemasan_norm": sat,
                    "harga_beli_bersih_clean": hbb,
                    "qty_clean": qty,
                    "persentase_diskon": pct_diskon,
                    "margin_terakhir": float(margin_last) if margin_last is not None else np.nan,
                }
            )

        df_in = pd.DataFrame(prepared_rows)
        recommendations = []

        if validated_item_count >= self.min_validated_items:
            X_tr = self.model.named_steps["pre"].transform(df_in[self.feature_cols])
            tree_preds = np.array([t.predict(X_tr) for t in self.model.named_steps["rf"].estimators_])
            mean_preds = tree_preds.mean(axis=0)
            std_preds = tree_preds.std(axis=0)

            for idx, row in enumerate(prepared_rows):
                conf = int(np.clip(round(100 - std_preds[idx] * 2.5), 70, 99))
                recommendations.append(
                    {
                        "itemName": row["itemName"],
                        "kategori": row["kategori_norm"],
                        "recommendedMargin": int(np.clip(round(mean_preds[idx]), 0, 100)),
                        "confidence": conf,
                        "hasHistory": not np.isnan(row["margin_terakhir"]),
                        "source": "random_forest",
                        "sourceLabel": "Rekomendasi Random Forest",
                    }
                )
        else:
            for row in prepared_rows:
                kat = row["kategori_norm"]
                if kat in self.category_means:
                    recommendations.append(
                        {
                            "itemName": row["itemName"],
                            "kategori": kat,
                            "recommendedMargin": int(round(self.category_means[kat])),
                            "confidence": None,
                            "hasHistory": False,
                            "source": "fallback_kategori",
                            "sourceLabel": "Rata-rata margin kategori (Cold Start)",
                        }
                    )
                else:
                    recommendations.append(
                        {
                            "itemName": row["itemName"],
                            "kategori": kat,
                            "recommendedMargin": int(round(self.default_margin)),
                            "confidence": None,
                            "hasHistory": False,
                            "source": "fallback_default",
                            "sourceLabel": f"Margin default {int(self.default_margin)}% (kategori belum ada)",
                        }
                    )

        return {
            "modelVersion": self.metadata.get("model_versi", "rf_margin_v1.0"),
            "note": self.metadata.get("catatan_penting", ""),
            "recommendations": recommendations,
        }

    def retrain(self, training_items: list[dict[str, Any]]) -> dict[str, Any]:
        """Melatih ulang Random Forest menggunakan seluruh item tervalidasi secara kronologis."""
        if self.account_path is None:
            raise ValueError("Pelatihan ulang Random Forest memerlukan identitas akun.")

        cleaned_rows: list[dict[str, Any]] = []
        for idx, it in enumerate(training_items or []):
            markup = it.get("markupPercent")
            if markup is None:
                continue
            markup_val = float(markup)
            if markup_val < 0 or markup_val > 100:
                continue
            # Abaikan nilai default 0% jika tidak ditandai marginDivalidasi=True secara eksplisit
            if markup_val == 0 and it.get("marginDivalidasi") is not True:
                continue

            receipt_date = str(it.get("receiptDate") or it.get("date") or "").strip()
            if not receipt_date:
                continue

            isi = float(it.get("isiPerSatuan") or 1.0)
            hbb = float(it.get("hargaBeliBersih") or it.get("hargaBeli") or 0.0)
            qty = float(it.get("qty") or 0.0)
            if hbb <= 0 or qty <= 0:
                continue

            cleaned_rows.append(
                {
                    "receiptId": str(it.get("receiptId") or receipt_date),
                    "receiptDate": receipt_date,
                    "createdAt": str(it.get("createdAt") or receipt_date),
                    "origIdx": idx,
                    "item_norm": normalisasi_teks(it.get("itemName", "")),
                    "kategori_norm": normalisasi_kategori(it.get("kategori")),
                    "satuan_kemasan_norm": normalisasi_satuan(it.get("satuanKemasan"), isi),
                    "harga_beli_bersih_clean": hbb,
                    "qty_clean": qty,
                    "persentase_diskon": _compute_discount_pct(it),
                    "markup_percent": markup_val,
                }
            )

        if len(cleaned_rows) < self.min_validated_items:
            raise ValueError(
                f"Minimal {self.min_validated_items} item dengan margin tervalidasi dibutuhkan untuk melatih ulang Random Forest "
                f"(saat ini baru tersedia {len(cleaned_rows)} item)."
            )

        df = pd.DataFrame(cleaned_rows)
        df = df.sort_values(["receiptDate", "createdAt", "receiptId", "origIdx"]).reset_index(drop=True)

        # Hitung margin_terakhir secara kronologis per nota (tidak boleh bocor dalam 1 nota yang sama)
        last_margin_map: dict[str, float] = {}
        margin_terakhir_vals: list[float] = []

        for _, group in df.groupby(["receiptDate", "receiptId"], sort=False):
            for row in group.itertuples():
                margin_terakhir_vals.append(last_margin_map.get(row.item_norm, np.nan))
            for row in group.itertuples():
                if row.item_norm:
                    last_margin_map[row.item_norm] = float(row.markup_percent)

        df["margin_terakhir"] = margin_terakhir_vals

        # Satu nota tetap utuh pada batas uji dan setiap fold validasi.
        groups = df.groupby(["receiptDate", "receiptId"], sort=False).ngroup().to_numpy()
        starts = np.flatnonzero(np.r_[True, np.diff(groups) != 0])
        if len(starts) < 5:
            raise ValueError("Minimal 5 nota berbeda untuk validasi temporal.")
        cut_idx = min(starts[3:], key=lambda idx: abs(idx - len(df) * 0.8))

        train_df = df.iloc[:cut_idx].copy()
        test_df = df.iloc[cut_idx:].copy()

        def build_pipeline() -> Pipeline:
            pre = ColumnTransformer(
                transformers=[
                    ("kat", OneHotEncoder(handle_unknown="ignore"), CATEGORICAL_COLS),
                    ("num", SimpleImputer(strategy="median"), NUMERIC_COLS),
                ]
            )
            return Pipeline([("pre", pre), ("rf", RandomForestRegressor(random_state=42))])

        n_splits = min(4, max(2, len(train_df) // 40))
        keys = np.unique(groups[:cut_idx])
        folds = TimeSeriesSplit(n_splits=min(n_splits, len(keys) - 1))
        tscv = [(np.flatnonzero(np.isin(groups[:cut_idx], keys[a])),
                 np.flatnonzero(np.isin(groups[:cut_idx], keys[b]))) for a, b in folds.split(keys)]
        param_grid = {
            "rf__n_estimators": [100, 200],
            "rf__max_depth": [5, 10, None],
            "rf__min_samples_leaf": [1, 2, 5],
            "rf__max_features": ["sqrt", 0.5, 1.0],
        }

        grid = GridSearchCV(
            estimator=build_pipeline(),
            param_grid=param_grid,
            cv=tscv,
            scoring="neg_mean_absolute_error",
            n_jobs=1,
        )
        grid.fit(train_df[FEATURE_COLS], train_df["markup_percent"])

        best_model = grid.best_estimator_
        best_params_clean = {k.replace("rf__", ""): v for k, v in grid.best_params_.items()}

        if len(test_df) > 0:
            test_preds = best_model.predict(test_df[FEATURE_COLS])
            test_mae = float(mean_absolute_error(test_df["markup_percent"], test_preds))
            test_rmse = float(root_mean_squared_error(test_df["markup_percent"], test_preds))
            test_r2 = (
                float(r2_score(test_df["markup_percent"], test_preds))
                if len(set(test_df["markup_percent"])) > 1
                else None
            )
        else:
            test_mae, test_rmse, test_r2 = 0.0, 0.0, 0.0

        # Latih final pipeline pada 100% item tervalidasi dengan best_params
        final_pre = ColumnTransformer(
            transformers=[
                ("kat", OneHotEncoder(handle_unknown="ignore"), CATEGORICAL_COLS),
                ("num", SimpleImputer(strategy="median"), NUMERIC_COLS),
            ]
        )
        final_pipe = Pipeline(
            [("pre", final_pre), ("rf", RandomForestRegressor(random_state=42, **best_params_clean))]
        )
        final_pipe.fit(df[FEATURE_COLS], df["markup_percent"])

        category_means = {
            str(kat): round(float(val), 2)
            for kat, val in df.groupby("kategori_norm")["markup_percent"].mean().items()
        }

        new_version = _bump_minor_version(self.metadata.get("model_versi", "rf_margin_v1.0"))
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        unique_receipts = df["receiptId"].nunique()

        new_metadata = {
            "sistem": "NOTARAID (Kios Nadya)",
            "model_versi": new_version,
            "metode": "RandomForestRegressor + ColumnTransformer (Pipeline)",
            "catatan_penting": "Rekomendasi hanya alat bantu; keputusan margin akhir tetap ditentukan pemilik saat verifikasi nota.",
            "fitur_kategorikal": CATEGORICAL_COLS,
            "fitur_numerik": NUMERIC_COLS,
            "urutan_fitur_input": FEATURE_COLS,
            "target": "markup_percent",
            "best_params": best_params_clean,
            "data_pelatihan": {
                "jumlah_nota_asli": int(unique_receipts),
                "jumlah_item_tervalidasi": int(len(df)),
                "rentang_tanggal": f"{df['receiptDate'].iloc[0]} s.d. {df['receiptDate'].iloc[-1]}",
                "margin_rata_rata": round(float(df["markup_percent"].mean()), 2),
            },
            f"evaluasi_data_uji_{len(test_df)}_item": {
                "MAE_poin_persen": round(test_mae, 2),
                "RMSE_poin_persen": round(test_rmse, 2),
                "R2": round(test_r2, 4) if test_r2 is not None else None,
            },
            "cold_start_policy": {
                "ambang_minimum_item": self.min_validated_items,
                "default_margin_persen": int(round(self.default_margin)),
                "rata_margin_per_kategori": category_means,
            },
            "tanggal_simpan": now_str,
        }

        from training_control import promote
        promote(self, final_pipe, new_metadata, test_df[FEATURE_COLS], test_df["markup_percent"], test_preds, len(df))
        self.model, self.metadata = final_pipe, new_metadata
        self.feature_cols = FEATURE_COLS
        self.category_means = category_means

        return {
            "modelVersion": new_version,
            "trainedItems": int(len(df)),
            "trainedReceipts": int(unique_receipts),
            "bestParams": best_params_clean,
            "metrics": {
                "mae": round(test_mae, 2),
                "rmse": round(test_rmse, 2),
                "r2": round(test_r2, 4) if test_r2 is not None else None,
                "testCount": int(len(test_df)),
            },
            "updatedAt": now_str,
        }


_margin_service: MarginPredictorService | None = None


def get_margin_service(account_key: str | None = None, *, for_training: bool = False) -> MarginPredictorService:
    if account_key is not None:
        return MarginPredictorService(account_key=account_key, for_training=for_training)
    global _margin_service
    if _margin_service is None:
        _margin_service = MarginPredictorService()
    return _margin_service
