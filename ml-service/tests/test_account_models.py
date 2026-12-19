# Menguji pemisahan model, versi dan prediksi dua akun.
import json
import os
import unittest
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import joblib
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import Ridge
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

from account_model_store import save_account_artifact
from margin_service import CATEGORICAL_COLS, FEATURE_COLS, NUMERIC_COLS, MarginPredictorService
from ridge_service import RidgeProfitService


ACCOUNT_A = sha256(b"test-account-a").hexdigest()
ACCOUNT_B = sha256(b"test-account-b").hexdigest()
AS_OF = "2026-12"
PROBE_ITEM = {"itemName": "Produk Uji", "kategori": "Minuman", "hargaBeliBersih": 5000, "qty": 6}


def monthly_receipts(profit):
    return [
        {"date": f"2026-{month:02}-10", "totalPotensiLaba": profit, "totalKuantitas": month}
        for month in range(1, 12)
    ]


def margin_items(markup):
    return [
        {
            **PROBE_ITEM,
            "receiptId": f"test-{day}",
            "receiptDate": f"2026-11-{day:02}",
            "markupPercent": markup,
            "marginDivalidasi": True,
        }
        for day in range(1, 13)
        for _ in range(10)
    ]


class AccountModelIsolationTest(unittest.TestCase):
    def setUp(self):
        fixture = TemporaryDirectory()
        self.addCleanup(fixture.cleanup)
        self.root = Path(fixture.name)
        env = patch.dict(os.environ, {"ML_ACCOUNT_MODELS_DIR": str(self.root / "accounts")})
        env.start()
        self.addCleanup(env.stop)

    def test_ridge_retrain_changes_only_the_selected_account(self):
        model_path = self.root / "ridge.joblib"
        meta_path = self.root / "ridge.json"
        joblib.dump(Ridge().fit([[100, 1], [100, 2]], [100, 100]), model_path)
        meta_path.write_text("{}", encoding="utf-8")
        baseline = model_path.read_bytes()
        receipts = monthly_receipts(100)

        def forecast(account_key):
            model = RidgeProfitService(model_path, meta_path, account_key=account_key)
            return model.predict(receipts, AS_OF)["modelMeta"]["forecastValue"]

        self.assertEqual(forecast(ACCOUNT_B), 100)
        trainer_a = RidgeProfitService(model_path, meta_path, account_key=ACCOUNT_A, for_training=True)
        trainer_a.retrain(monthly_receipts(900), AS_OF)
        self.assertEqual(forecast(ACCOUNT_A), 900)
        self.assertEqual(forecast(ACCOUNT_B), 100)

        trainer_b = RidgeProfitService(model_path, meta_path, account_key=ACCOUNT_B, for_training=True)
        trainer_b.retrain(monthly_receipts(400), AS_OF)
        self.assertEqual(forecast(ACCOUNT_B), 400)
        self.assertEqual(forecast(ACCOUNT_A), 900)
        self.assertEqual(model_path.read_bytes(), baseline)

        with self.assertRaises(ValueError):
            RidgeProfitService(model_path, meta_path).retrain(receipts, AS_OF)
        with patch("account_model_store.joblib.dump", side_effect=OSError("simulated disk failure")):
            with self.assertRaises(OSError):
                save_account_artifact(trainer_a.account_path, None, {})
        self.assertEqual(forecast(ACCOUNT_A), 900)

    def test_margin_retrain_and_version_are_local_to_the_account(self):
        model_path = self.root / "margin.joblib"
        meta_path = self.root / "margin.json"
        features = pd.DataFrame([["Minuman", "Pcs", 5000, 6, 0, 18]], columns=FEATURE_COLS)
        preprocessor = ColumnTransformer([
            ("cat", OneHotEncoder(handle_unknown="ignore"), CATEGORICAL_COLS),
            ("num", "passthrough", NUMERIC_COLS),
        ])
        baseline = Pipeline([("pre", preprocessor), ("rf", RandomForestRegressor(n_estimators=2, random_state=42))])
        joblib.dump(baseline.fit(features, [18]), model_path)
        meta_path.write_text(json.dumps({"model_versi": "rf_margin_v1.0"}), encoding="utf-8")

        def recommendation(account_key):
            model = MarginPredictorService(model_path, meta_path, account_key=account_key)
            result = model.recommend([PROBE_ITEM], validated_item_count=100)
            return result["modelVersion"], result["recommendations"][0]["recommendedMargin"]

        from sklearn.model_selection import GridSearchCV

        def small_grid(estimator, param_grid, **options):
            reduced = {name: values[:1] for name, values in param_grid.items()}
            reduced["rf__n_estimators"] = [3]
            return GridSearchCV(estimator, reduced, **options)

        self.assertEqual(recommendation(ACCOUNT_B), ("rf_margin_v1.0", 18))
        with patch("margin_service.GridSearchCV", side_effect=small_grid):
            for account_key, markup, expected_version in [(ACCOUNT_A, 35, "v1.1"), (ACCOUNT_B, 70, "v1.1"), (ACCOUNT_A, 40, "v1.2")]:
                trainer = MarginPredictorService(model_path, meta_path, account_key=account_key, for_training=True)
                self.assertEqual(trainer.retrain(margin_items(markup))["modelVersion"], "rf_margin_" + expected_version)
        self.assertEqual(recommendation(ACCOUNT_A), ("rf_margin_v1.2", 40))
        self.assertEqual(recommendation(ACCOUNT_B), ("rf_margin_v1.1", 70))
        self.assertEqual(recommendation(None), ("rf_margin_v1.0", 18))


if __name__ == "__main__":
    unittest.main()
