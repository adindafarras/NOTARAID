"""Layanan inferensi rekomendasi margin NOTARAID berbasis Random Forest.

Modul ini siap dipanggil atau diintegrasikan ke `ml-service/` (mis. FastAPI/Flask)
tanpa melakukan pelatihan ulang setiap kali nota diunggah.
"""

import json
import re
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd

ARTIFACT_DIR = Path(__file__).resolve().parent
DEFAULT_MODEL_PATH = ARTIFACT_DIR / "model_rf_margin_notaraid.joblib"
DEFAULT_META_PATH = ARTIFACT_DIR / "metadata_rf_margin_notaraid.json"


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
    if u in {"pak", "pck"}:
        return "Pack"
    if u == "krt":
        return "Karton"
    if u == "lsn":
        return "Lusin"
    if u in {"pcs", "sat", "sct", "bks"}:
        return "Pcs"
    if u == "toples":
        return "Toples"
    if u == "sack":
        return "Karung"
    return "Pcs" if isi_per_satuan <= 1 else "Lainnya"


class MarginPredictorService:
    """Memuat model Random Forest terlatih beserta metadata kebijakan fallback."""

    def __init__(self, model_path: Path = DEFAULT_MODEL_PATH, meta_path: Path = DEFAULT_META_PATH):
        self.model = joblib.load(model_path)
        with open(meta_path, "r", encoding="utf-8") as f:
            self.metadata = json.load(f)

        self.feature_cols = self.metadata["urutan_fitur_input"]
        policy = self.metadata["cold_start_policy"]
        self.min_validated_items = int(policy["ambang_minimum_item"])
        self.default_margin = float(policy["default_margin_persen"])
        self.category_means = policy["rata_margin_per_kategori"]

    def recommend(self, items: list[dict[str, Any]], validated_item_count: int | None = None) -> dict[str, Any]:
        """Menghasilkan rekomendasi margin individual untuk setiap item dalam nota."""
        if not items:
            return {"modelVersion": self.metadata["model_versi"], "recommendations": []}

        if validated_item_count is None:
            validated_item_count = int(self.metadata["data_pelatihan"]["jumlah_item_tervalidasi"])

        prepared_rows = []
        for it in items:
            isi = float(it.get("isiPerSatuan") or 1.0)
            kat = normalisasi_kategori(it.get("kategori"))
            sat = normalisasi_satuan(it.get("satuanKemasan"), isi)
            hbb = float(it.get("hargaBeliBersih") or 0.0)
            qty = float(it.get("qty") or 0.0)
            pct_diskon = float(it.get("persentaseDiskon") or 0.0)
            margin_last = it.get("marginTerakhir")
            prepared_rows.append(
                {
                    "itemName": it.get("itemName", ""),
                    "kategori_norm": kat,
                    "satuan_kemasan_norm": sat,
                    "harga_beli_bersih_clean": hbb,
                    "qty_clean": qty,
                    "persentase_diskon": max(0.0, min(100.0, pct_diskon)),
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
                        "recommendedMargin": int(round(mean_preds[idx])),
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
            "modelVersion": self.metadata["model_versi"],
            "note": self.metadata["catatan_penting"],
            "recommendations": recommendations,
        }


if __name__ == "__main__":
    service = MarginPredictorService()
    contoh_items = [
        {
            "itemName": "Sedaap Mie Bag 75Gr Soto",
            "kategori": "Mi Instan",
            "satuanKemasan": "Pcs",
            "hargaBeliBersih": 2710,
            "qty": 5,
            "persentaseDiskon": 0,
            "marginTerakhir": 20,
        },
        {
            "itemName": "Gudang Garam Filter 12",
            "kategori": "Rokok",
            "satuanKemasan": "Pak",
            "hargaBeliBersih": 23500,
            "qty": 10,
            "persentaseDiskon": 0,
            "marginTerakhir": None,
        },
        {
            "itemName": "Baterai AA",
            "kategori": "Elektronik Kecil",
            "satuanKemasan": "Pcs",
            "hargaBeliBersih": 5000,
            "qty": 4,
            "persentaseDiskon": 0,
            "marginTerakhir": None,
        },
    ]

    print("=== UJI MODE RANDOM FOREST (487 item tervalidasi) ===")
    print(json.dumps(service.recommend(contoh_items, validated_item_count=487), indent=2, ensure_ascii=False))
    print("\n=== UJI MODE COLD START / FALLBACK (< 100 item) ===")
    print(json.dumps(service.recommend(contoh_items, validated_item_count=45), indent=2, ensure_ascii=False))

