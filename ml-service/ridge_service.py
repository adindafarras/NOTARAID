"""Layanan inferensi & retraining Ridge Regression bulanan untuk NOTARAID."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error
from sklearn.model_selection import TimeSeriesSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from account_model_store import BASELINE_MODELS_DIR, account_model_path, load_artifact

DEFAULT_MODEL_PATH = BASELINE_MODELS_DIR / "model_ridge_notaraid" / "model_ridge_notaraid.joblib"
DEFAULT_META_PATH = DEFAULT_MODEL_PATH.with_name("metadata_ridge_notaraid.json")

BULAN_ID = [
    "",
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
]

FEATURE_COLS = ["rolling_3", "lag_1_total_kuantitas"]
ALPHA_CANDIDATES = [0.01, 0.1, 1.0, 10.0, 50.0, 100.0, 200.0]


def format_month_label_id(ym: str) -> str:
    year, month = map(int, ym.split("-"))
    return f"{BULAN_ID[month]} {year}"


def shift_month(ym: str, delta: int) -> str:
    year, month = map(int, ym.split("-"))
    total = year * 12 + (month - 1) + delta
    ny, nm = divmod(total, 12)
    return f"{ny:04d}-{nm + 1:02d}"


def months_diff(start_ym: str, end_ym: str) -> int:
    y1, m1 = map(int, start_ym.split("-"))
    y2, m2 = map(int, end_ym.split("-"))
    return (y2 * 12 + (m2 - 1)) - (y1 * 12 + (m1 - 1))


def aggregate_monthly_series(
    receipts: list[dict[str, Any]], as_of_month: str | None = None
) -> tuple[list[dict[str, Any]], bool]:
    """Agregasi nota terverifikasi menjadi deret bulan kalender penuh yang kontinu.

    Mengembalikan (rows, has_completed_history).
    Setiap row berisi: periodKey, periodLabel, total_potensi_laba, total_kuantitas, jumlah_nota.
    """
    current_ym = as_of_month or datetime.now().strftime("%Y-%m")

    completed_buckets: dict[str, dict[str, Any]] = {}
    partial_buckets: dict[str, dict[str, Any]] = {}

    for rec in receipts or []:
        raw_date = str(rec.get("date") or "").strip()
        try:
            datetime.strptime(raw_date, "%Y-%m-%d" if len(raw_date) == 10 else "%Y-%m")
            if len(raw_date) not in (7, 10) or raw_date[:7] > current_ym:
                continue
            laba = float(rec["totalPotensiLaba"])
            qty = float(rec["totalKuantitas"])
            if not np.isfinite([laba, qty]).all() or qty <= 0:
                continue
        except (KeyError, ValueError, TypeError):
            continue
        ym = raw_date[:7]

        target_map = partial_buckets if ym >= current_ym else completed_buckets
        if ym not in target_map:
            target_map[ym] = {"laba": 0.0, "qty": 0.0, "nota": 0}
        target_map[ym]["laba"] += laba
        target_map[ym]["qty"] += qty
        target_map[ym]["nota"] += 1

    if not completed_buckets:
        partial_rows = [
            {
                "periodKey": ym,
                "periodLabel": format_month_label_id(ym),
                "total_potensi_laba": round(partial_buckets[ym]["laba"], 4),
                "total_kuantitas": round(partial_buckets[ym]["qty"], 4),
                "jumlah_nota": partial_buckets[ym]["nota"],
            }
            for ym in sorted(partial_buckets.keys())
        ]
        return partial_rows, False

    min_ym = min(completed_buckets.keys())
    max_receipt_ym = max(completed_buckets.keys())
    last_completed_ym = shift_month(current_ym, -1)

    if 0 <= months_diff(max_receipt_ym, last_completed_ym) <= 2:
        end_ym = last_completed_ym
    else:
        end_ym = max_receipt_ym

    rows: list[dict[str, Any]] = []
    cursor = min_ym
    while cursor <= end_ym:
        bucket = completed_buckets.get(cursor, {"laba": 0.0, "qty": 0.0, "nota": 0})
        rows.append(
            {
                "periodKey": cursor,
                "periodLabel": format_month_label_id(cursor),
                "total_potensi_laba": round(bucket["laba"], 4),
                "total_kuantitas": round(bucket["qty"], 4),
                "jumlah_nota": int(bucket["nota"]),
            }
        )
        cursor = shift_month(cursor, 1)

    return rows, True


def build_lag_dataframe(monthly_rows: list[dict[str, Any]]) -> pd.DataFrame:
    df = pd.DataFrame(monthly_rows)
    df["rolling_3"] = df["total_potensi_laba"].shift(1).rolling(3).mean()
    df["lag_1_total_kuantitas"] = df["total_kuantitas"].shift(1)
    return df


class RidgeProfitService:
    """Memuat model Ridge Regression terlatih untuk prediksi potensi laba bulanan."""

    def __init__(self, model_path: Path = DEFAULT_MODEL_PATH, meta_path: Path = DEFAULT_META_PATH,
                 *, account_key: str | None = None, for_training: bool = False):
        self.baseline_path = Path(model_path)
        self.account_path = account_model_path("ridge", account_key)
        self.model, self.metadata = load_artifact(
            Path(model_path), Path(meta_path), self.account_path, for_training=for_training
        )

    def _to_model_input(self, df_subset: pd.DataFrame) -> pd.DataFrame | np.ndarray:
        if hasattr(self.model, "feature_names_in_"):
            return df_subset
        return df_subset.to_numpy(dtype=float)

    def _extract_model_meta_base(self) -> dict[str, Any]:
        eval_info = self.metadata.get("evaluasi_rolling_8_bulan", {})
        params = self.metadata.get("parameter_ridge", {})
        prep = self.metadata.get("preprocessing", {})
        return {
            "method": self.metadata.get("metode", "Ridge Regression"),
            "engine": "Ridge Regression (ml-service)",
            "modelVersion": self.metadata.get("model_versi", "Ridge Colab"),
            "features": self.metadata.get("urutan_fitur", FEATURE_COLS),
            "alpha": float(self.metadata.get("alpha", 100.0)),
            "periodePelatihan": self.metadata.get("periode_pelatihan"),
            "jumlahObservasiLatih": self.metadata.get("jumlah_observasi_latih"),
            "tanggalSimpan": self.metadata.get("tanggal_simpan"),
            "catatanPenting": self.metadata.get(
                "catatan_penting",
                "Hasil prediksi adalah estimasi potensi laba berbasis nota kulakan, bukan laba aktual penjualan.",
            ),
            "evalMae": float(eval_info.get("MAE") or 0.0),
            "evalRmse": float(eval_info.get("RMSE") or 0.0),
            "evalR2": eval_info.get("R2"),
            "intercept": float(params.get("intercept") or 0.0),
            "coef": list(params.get("coef_terstandar") or []),
            "scalerMean": list(prep.get("scaler_mean") or []),
            "scalerScale": list(prep.get("scaler_scale") or []),
        }

    def predict(self, receipts: list[dict[str, Any]], as_of_month: str | None = None) -> dict[str, Any]:
        monthly_rows, has_completed = aggregate_monthly_series(receipts, as_of_month=as_of_month)
        meta_base = self._extract_model_meta_base()

        if not monthly_rows:
            return {
                "labels": [],
                "periodKeys": [],
                "aktualData": [],
                "prediksiData": [],
                "nActual": 0,
                "forecastCount": 0,
                "predictionAvailable": False,
                "modelMetrics": None,
                "modelParams": None,
                "modelMeta": meta_base,
            }

        labels = [r["periodLabel"] for r in monthly_rows]
        period_keys = [r["periodKey"] for r in monthly_rows]
        actual_vals = [round(float(r["total_potensi_laba"]), 2) for r in monthly_rows]

        if not has_completed or sum(r["jumlah_nota"] > 0 for r in monthly_rows) < 4:
            return {
                "labels": labels,
                "periodKeys": period_keys,
                "aktualData": actual_vals,
                "prediksiData": [None] * len(monthly_rows),
                "nActual": len(monthly_rows),
                "forecastCount": 0,
                "predictionAvailable": False,
                "modelMetrics": None,
                "modelParams": None,
                "modelMeta": meta_base,
            }

        df = build_lag_dataframe(monthly_rows)
        feature_cols = meta_base["features"]

        pred_hist: list[float | None] = [None, None, None]
        df_valid = df.iloc[3:].copy()
        hist_preds = self.model.predict(self._to_model_input(df_valid[feature_cols]))
        for val in hist_preds:
            pred_hist.append(round(max(0.0, float(val)), 2))

        last_3_rolling = float(df["total_potensi_laba"].iloc[-3:].mean())
        last_1_qty = float(df["total_kuantitas"].iloc[-1])
        next_ym = shift_month(period_keys[-1], 1)
        next_label = format_month_label_id(next_ym)

        X_next = pd.DataFrame(
            [{"rolling_3": last_3_rolling, "lag_1_total_kuantitas": last_1_qty}]
        )[feature_cols]
        next_pred = round(max(0.0, float(self.model.predict(self._to_model_input(X_next))[0])), 2)

        mae = meta_base["evalMae"]
        range_low = round(max(0.0, next_pred - mae), 2)
        range_high = round(next_pred + mae, 2)

        model_meta = {
            **meta_base,
            "forecastMonthKey": next_ym,
            "forecastMonthLabel": next_label,
            "forecastValue": next_pred,
            "forecastFeatures": {
                "rolling_3": round(last_3_rolling, 2),
                "lag_1_total_kuantitas": round(last_1_qty, 2),
            },
            "forecastRange": {
                "low": range_low,
                "high": range_high,
                "mae": round(mae, 2),
            },
        }

        return {
            "labels": [*labels, next_label],
            "periodKeys": [*period_keys, next_ym],
            "aktualData": [*actual_vals, None],
            "prediksiData": [*pred_hist, next_pred],
            "nActual": len(monthly_rows),
            "forecastCount": 1,
            "predictionAvailable": True,
            "modelMetrics": {
                "mae": round(meta_base["evalMae"], 2),
                "rmse": round(meta_base["evalRmse"], 2),
                "r2": round(meta_base["evalR2"], 4) if meta_base["evalR2"] is not None else None,
            },
            "modelParams": {
                "alpha": meta_base["alpha"],
                "intercept": meta_base["intercept"],
                "coef": meta_base["coef"],
                "scalerMean": meta_base["scalerMean"],
                "scalerScale": meta_base["scalerScale"],
            },
            "modelMeta": model_meta,
        }

    def retrain(self, receipts: list[dict[str, Any]], as_of_month: str | None = None) -> dict[str, Any]:
        if self.account_path is None:
            raise ValueError("Pelatihan ulang Ridge memerlukan identitas akun.")

        monthly_rows, has_completed = aggregate_monthly_series(receipts, as_of_month=as_of_month)
        if not has_completed or sum(r["jumlah_nota"] > 0 for r in monthly_rows) < 8:
            raise ValueError(
                f"Minimal 8 bulan kalender lengkap dibutuhkan untuk melatih ulang Ridge Regression (saat ini: {sum(r['jumlah_nota'] > 0 for r in monthly_rows)} bulan)."
            )

        df = build_lag_dataframe(monthly_rows)
        df_feat = df.dropna(subset=FEATURE_COLS).reset_index(drop=True)
        n_obs = len(df_feat)
        if n_obs < 5:
            raise ValueError(
                f"Observasi efektif setelah fitur lag minimal 5 bulan (saat ini: {n_obs})."
            )

        X_all = df_feat[FEATURE_COLS]
        y_all = df_feat["total_potensi_laba"].astype(float)

        # Sisihkan periode uji sebelum pemilihan alpha, termasuk untuk riwayat pendek.
        eval_count = min(8, max(2, n_obs // 3), n_obs - 3)
        start_idx = n_obs - eval_count
        n_splits = min(4, max(2, n_obs // 4))
        tscv = TimeSeriesSplit(n_splits=n_splits)
        best_alpha = 100.0
        best_cv_mae = float("inf")

        for alpha in ALPHA_CANDIDATES:
            fold_maes = []
            for train_idx, val_idx in tscv.split(X_all.iloc[:start_idx]):
                pipe = Pipeline([("scaler", StandardScaler()), ("ridge", Ridge(alpha=alpha))])
                pipe.fit(X_all.iloc[train_idx], y_all.iloc[train_idx])
                preds = pipe.predict(X_all.iloc[val_idx])
                fold_maes.append(mean_absolute_error(y_all.iloc[val_idx], preds))
            avg_mae = float(np.mean(fold_maes))
            if avg_mae < best_cv_mae:
                best_cv_mae = avg_mae
                best_alpha = float(alpha)

        # Evaluasi expanding-window rolling origin
        y_true_roll = []
        y_pred_roll = []

        for idx in range(start_idx, n_obs):
            pipe = Pipeline([("scaler", StandardScaler()), ("ridge", Ridge(alpha=best_alpha))])
            pipe.fit(X_all.iloc[:idx], y_all.iloc[:idx])
            pred = max(0.0, float(pipe.predict(X_all.iloc[[idx]])[0]))
            y_true_roll.append(float(y_all.iloc[idx]))
            y_pred_roll.append(pred)

        eval_mae = float(mean_absolute_error(y_true_roll, y_pred_roll))
        eval_rmse = float(root_mean_squared_error(y_true_roll, y_pred_roll))
        eval_r2 = float(r2_score(y_true_roll, y_pred_roll)) if len(set(y_true_roll)) > 1 else None

        # Latih model final pada seluruh data efektif
        final_pipe = Pipeline([("scaler", StandardScaler()), ("ridge", Ridge(alpha=best_alpha))])
        final_pipe.fit(X_all, y_all)

        scaler: StandardScaler = final_pipe.named_steps["scaler"]
        ridge: Ridge = final_pipe.named_steps["ridge"]

        # Hitung contoh prediksi bulan berikutnya
        last_3_rolling = float(df["total_potensi_laba"].iloc[-3:].mean())
        last_1_qty = float(df["total_kuantitas"].iloc[-1])
        next_ym = shift_month(monthly_rows[-1]["periodKey"], 1)
        X_next = pd.DataFrame(
            [{"rolling_3": last_3_rolling, "lag_1_total_kuantitas": last_1_qty}]
        )[FEATURE_COLS]
        next_pred = round(max(0.0, float(final_pipe.predict(X_next)[0])), 2)

        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        new_metadata = {
            "sistem": "NOTARAID (Kios Nadya)",
            "metode": "Ridge Regression",
            "catatan_penting": "Hasil prediksi adalah estimasi potensi laba berbasis nota kulakan, bukan laba aktual penjualan.",
            "fitur_digunakan": FEATURE_COLS,
            "urutan_fitur": FEATURE_COLS,
            "target": "total_potensi_laba",
            "alpha": best_alpha,
            "preprocessing": {
                "metode": "StandardScaler di dalam sklearn.pipeline.Pipeline",
                "scaler_mean": [round(float(v), 4) for v in scaler.mean_],
                "scaler_scale": [round(float(v), 4) for v in scaler.scale_],
            },
            "parameter_ridge": {
                "intercept": round(float(ridge.intercept_), 4),
                "coef_terstandar": [round(float(v), 4) for v in ridge.coef_],
            },
            "periode_pelatihan": f"{df_feat['periodKey'].iloc[0]} s.d. {df_feat['periodKey'].iloc[-1]}",
            "jumlah_observasi_latih": int(n_obs),
            "evaluasi_rolling_8_bulan": {
                "periode_uji": f"{df_feat['periodKey'].iloc[start_idx]} s.d. {df_feat['periodKey'].iloc[-1]}",
                "MAE": round(eval_mae, 2),
                "RMSE": round(eval_rmse, 2),
                "R2": round(eval_r2, 4) if eval_r2 is not None else None,
            },
            "contoh_prediksi_berikutnya": {
                "bulan": next_ym,
                "estimasi_potensi_laba": next_pred,
                "kisaran_indikatif_bawah": round(max(0.0, next_pred - eval_mae), 2),
                "kisaran_indikatif_atas": round(next_pred + eval_mae, 2),
            },
            "tanggal_simpan": now_str,
        }

        from training_control import promote
        new_metadata["model_versi"] = "ridge_v" + str(int(self.metadata.get("generation", 0)) + 1)
        promote(self, final_pipe, new_metadata, X_all.iloc[start_idx:], y_true_roll, y_pred_roll, n_obs)
        self.model, self.metadata = final_pipe, new_metadata

        return {
            "method": "Ridge Regression",
            "alpha": best_alpha,
            "trainedMonths": int(n_obs),
            "totalCalendarMonths": len(monthly_rows),
            "periodePelatihan": new_metadata["periode_pelatihan"],
            "nextMonth": next_ym,
            "forecastValue": next_pred,
            "metrics": new_metadata["evaluasi_rolling_8_bulan"],
            "updatedAt": now_str,
        }


_ridge_service: RidgeProfitService | None = None


def get_ridge_service(account_key: str | None = None, *, for_training: bool = False) -> RidgeProfitService:
    if account_key is not None:
        return RidgeProfitService(account_key=account_key, for_training=for_training)
    global _ridge_service
    if _ridge_service is None:
        _ridge_service = RidgeProfitService()
    return _ridge_service
