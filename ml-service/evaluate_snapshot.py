"""Evaluasi lokal satu akun dari stdin tanpa menulis model ke direktori aktif."""
import json
import sys
from tempfile import TemporaryDirectory

from training_control import inspect
from unittest.mock import patch
import training_control


def evaluate():
    """Catat skor kandidat dan pembanding meski kandidat ditolak."""
    data = json.load(sys.stdin.buffer)
    for kind, field in (("ridge", "receipts"), ("rf_margin", "items")):
        service, rows, _, status = inspect(kind, data["key"], data[field])
        print(kind, status["state"], status["count"], flush=True)
        if status["state"] in ("empty", "collecting"):
            continue
        with TemporaryDirectory() as tmp:
            from pathlib import Path
            service.account_path = Path(tmp) / "candidate.joblib"
            original = training_control.promote

            def measure(s, model, meta, x, truth, predictions, count):
                import numpy as np
                from sklearn.metrics import mean_absolute_error, root_mean_squared_error, r2_score
                incumbent = s.model if s.model is not None else training_control.load_baseline_model(s.baseline_path)
                previous = incumbent.predict(x if hasattr(incumbent, "feature_names_in_") else x.to_numpy())
                for name, values in (("active", previous), ("candidate", predictions)):
                    y = np.clip(values, 0, 100 if kind == "rf_margin" else np.inf)
                    print(name, len(y), "MAE", mean_absolute_error(truth,y), "RMSE", root_mean_squared_error(truth,y),
                          "R2", r2_score(truth,y) if np.var(truth) else None, flush=True)
                return original(s, model, meta, x, truth, predictions, count)

            with patch("training_control.promote", measure):
                try:
                    service.retrain(rows)
                except ValueError as exc:
                    if not str(exc).startswith("Model baru ditolak"):
                        raise
                    print("rejected", flush=True)


if __name__ == "__main__":
    evaluate()
