"""Regresi untuk cold-start, perubahan data, otorisasi dan kegagalan promosi."""
import os
import unittest
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi.testclient import TestClient
from app import app
from test_account_models import ACCOUNT_A, ACCOUNT_B, monthly_receipts, margin_items
from training_control import inspect, train
from ridge_service import RidgeProfitService
from margin_service import MarginPredictorService


class TrainingControlTest(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        env = patch.dict(os.environ, ML_ACCOUNT_MODELS_DIR=folder.name, ML_SERVICE_TOKEN="local-tests")
        env.start()
        self.addCleanup(env.stop)
        self.client = TestClient(app)
        self.headers = {"Authorization": "Bearer local-tests"}
        self.rows = [dict(row, date=row["date"].replace("2026", "2024")) for row in monthly_receipts(900)]

    def test_api_auth_empty_partial_and_ownership(self):
        url = "/accounts/status"
        payload = {"accountKey": ACCOUNT_B, "receipts": [], "items": []}
        self.assertEqual(self.client.post(url,json=payload).status_code, 403)
        def status():
            return self.client.post(url, json=payload, headers=self.headers).json()
        self.assertEqual(status()["ridge"]["state"], "empty")
        payload["receipts"] = [self.rows[0], self.rows[-1]]
        self.assertEqual(status()["ridge"]["progress"], 25)
        self.assertFalse(RidgeProfitService().predict(payload["receipts"], "2025-01")["predictionAvailable"])
        payload["accountKey"] = "../bad"
        self.assertEqual(self.client.post(url,json=payload,headers=self.headers).status_code,422)

    def test_colab_models_load_and_predict_with_real_pipeline(self):
        from test_account_models import PROBE_ITEM
        margin = MarginPredictorService(account_key=ACCOUNT_B)
        result = margin.recommend([PROBE_ITEM], validated_item_count=100)["recommendations"][0]
        self.assertEqual(result["source"], "random_forest")
        self.assertTrue(0 <= result["recommendedMargin"] <= 100)
        self.assertNotEqual(margin.recommend([PROBE_ITEM], 0)["recommendations"][0]["source"], "random_forest")
        forecast = RidgeProfitService(account_key=ACCOUNT_B).predict(self.rows, "2025-01")
        self.assertGreaterEqual(forecast["modelMeta"]["forecastValue"], 0)

    def test_digital_pdf_and_access(self):
        import pymupdf
        with pymupdf.open() as pdf:
            page = pdf.new_page()
            page.insert_text((60,60), "Bukti Pembelian Barang Toko Susu Kotak Total Rp 12000")
            files = {"file": ("sample.pdf", pdf.tobytes(), "application/pdf")}
        self.assertEqual(self.client.post("/ocr",files=files).status_code,403)
        result = self.client.post("/ocr",files=files,headers=self.headers)
        self.assertEqual(result.status_code,200)
        self.assertIn("12000",result.json()["rawText"])
        self.assertEqual(len(result.json()["pageImagesBase64"]),1)

    def test_auto_and_changes_are_scoped(self):
        url = "/accounts/predict/ridge/retrain"
        payload = dict(accountKey=ACCOUNT_A, receipts=self.rows, automatic=True)
        response = self.client.post(url, json=payload, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(self.client.post(url,json=payload,headers=self.headers).json()["state"], "active")
        self.assertFalse(inspect("ridge",ACCOUNT_B,self.rows)[-1]["personal"])
        self.rows.append(dict(self.rows[-1], date="2024-12-15"))
        self.assertEqual(inspect("ridge",ACCOUNT_A,self.rows)[-1]["state"], "update")
        with patch("training_control.save_account_artifact",side_effect=OSError("disk")):
            with self.assertRaises(OSError):
                train("ridge",ACCOUNT_A,self.rows, automatic=True)
        status = inspect("ridge",ACCOUNT_A,self.rows)[-1]
        self.assertTrue(status["personal"])
        self.assertEqual(status["state"], "failed")

    def test_margin_change_and_invalid_observations(self):
        items = [dict(row, receiptDate=row["receiptDate"].replace("2026","2024")) for row in margin_items(30)]
        self.assertEqual(inspect("rf_margin",ACCOUNT_A,items)[-1]["state"],"ready")
        from sklearn.model_selection import GridSearchCV
        def small(estimator, param_grid, **kwargs):
            return GridSearchCV(estimator, {"rf__n_estimators":[4]}, **kwargs)
        with patch("margin_service.GridSearchCV",side_effect=small):
            train("rf_margin",ACCOUNT_A,items,automatic=True)
        items[0]["markupPercent"] = 32
        result = inspect("rf_margin",ACCOUNT_A,items+[dict(items[1],qty=0)])[-1]
        self.assertEqual((result["count"],result["changes"],result["state"]),(120,1,"pending"))
        for item in items[:20]:
            item["markupPercent"] = 35
        self.assertEqual(inspect("rf_margin",ACCOUNT_A,items)[-1]["state"],"update")
        self.assertFalse(inspect("rf_margin",ACCOUNT_B,[])[-1]["personal"])
        self.assertEqual(MarginPredictorService(account_key=ACCOUNT_A).recommend(items[:1],120)["recommendations"][0]["recommendedMargin"],30)

    def test_worse_model_is_rejected_and_backup_restores(self):
        train("ridge",ACCOUNT_A,self.rows)
        service = RidgeProfitService(account_key=ACCOUNT_A)
        original = service.account_path.read_bytes()
        import pandas as pd
        from training_control import promote
        from ridge_service import FEATURE_COLS
        with self.assertRaisesRegex(ValueError, "Model baru ditolak"):
            promote(service, service.model, {}, pd.DataFrame([[900, 1], [900, 2]], columns=FEATURE_COLS),
                    [900, 900], [999999, 999999], 2)
        self.assertEqual(original, service.account_path.read_bytes())
        train("ridge",ACCOUNT_A,self.rows)
        service.account_path.write_bytes(b"corrupt")
        self.assertEqual(RidgeProfitService(account_key=ACCOUNT_A).metadata["generation"],1)

