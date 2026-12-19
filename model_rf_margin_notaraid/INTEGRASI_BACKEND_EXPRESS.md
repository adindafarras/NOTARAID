# Dokumentasi Integrasi Rekomendasi Margin Random Forest pada NOTARAID

Dokumen ini menjelaskan rancangan integrasi artefak model Random Forest ([model_rf_margin_notaraid.joblib](file:///d:/SKRIPSI/Kios-Nadya/model_rf_margin_notaraid/model_rf_margin_notaraid.joblib)) ke aplikasi web **NOTARAID**.

## 1. Arsitektur Implementasi

```mermaid
flowchart LR
    FE["React Frontend\n(ScanNota / VerificationTable / EditItemModal)"]
    BE["Node.js / Express Backend\nPOST /api/margin/recommend"]
    PY["Python Model Service\n(margin_predictor_service.py)"]
    RF["Random Forest (.joblib)\natau Fallback Kebijakan"]
    DB[("Firebase Firestore\nreceipts (marginDivalidasi=true)")]

    FE -->|"1. Kirim item OCR"| BE
    BE -->|"2. Ambil marginTerakhir produk"| DB
    BE -->|"3. Teruskan payload fitur"| PY
    PY -->|"4. Jalankan Pipeline / Fallback"| RF
    RF -->|"5. Margin rekomendasi + sumber"| BE
    BE -->|"6. JSON recommendations"| FE
    FE -->|"7. Konfirmasi verifyReceipt (marginDivalidasi=true)"| DB
```

**Catatan:** Google Colab hanya dipakai untuk eksperimen, *tuning*, evaluasi, dan penyimpanan model. Pada aplikasi web, model dimuat **sekali saat layanan Python menyala** menggunakan `joblib.load()`.

---

## 2. Kontrak Endpoint Backend (`POST /api/margin/recommend`)

### Contoh Request JSON (Frontend $\rightarrow$ Express)

```json
{
  "supplierName": "PT Depok Distribusindo Raya",
  "receiptDate": "2026-12-15",
  "items": [
    {
      "itemName": "Sedaap Mie Bag 75Gr Soto",
      "kategori": "Mi Instan",
      "satuanKemasan": "Pcs",
      "isiPerSatuan": 1,
      "hargaBeliBersih": 2710,
      "qty": 5,
      "persentaseDiskon": 0
    },
    {
      "itemName": "Baterai AA",
      "kategori": "Elektronik Kecil",
      "satuanKemasan": "Pcs",
      "isiPerSatuan": 1,
      "hargaBeliBersih": 5000,
      "qty": 4,
      "persentaseDiskon": 0
    }
  ]
}
```

Express kemudian menanyakan Firestore (hanya nota `status == "Terverifikasi"`, `isSynthetic != true`, `marginDivalidasi == true`, dan `date < receiptDate`) untuk mengisi field `marginTerakhir` per item sebelum memanggil `MarginPredictorService.recommend()`.

### Contoh Response JSON

**A. Ketika item tervalidasi $\ge 100$ (mode `random_forest`):**

```json
{
  "modelVersion": "rf_margin_v1.0",
  "note": "Rekomendasi hanya alat bantu; keputusan margin akhir tetap ditentukan pemilik saat verifikasi nota.",
  "recommendations": [
    {
      "itemName": "Sedaap Mie Bag 75Gr Soto",
      "kategori": "Mi Instan",
      "recommendedMargin": 19,
      "confidence": 97,
      "hasHistory": true,
      "source": "random_forest",
      "sourceLabel": "Rekomendasi Random Forest"
    }
  ]
}
```

**B. Ketika Cold Start ($< 100$ item tervalidasi) — `fallback_kategori` & `fallback_default`:**

```json
{
  "modelVersion": "rf_margin_v1.0",
  "recommendations": [
    {
      "itemName": "Sedaap Mie Bag 75Gr Soto",
      "kategori": "Mi Instan",
      "recommendedMargin": 19,
      "confidence": null,
      "hasHistory": false,
      "source": "fallback_kategori",
      "sourceLabel": "Rata-rata margin kategori (Cold Start)"
    },
    {
      "itemName": "Baterai AA",
      "kategori": "Elektronik Kecil",
      "recommendedMargin": 15,
      "confidence": null,
      "source": "fallback_default",
      "sourceLabel": "Margin default 15% (kategori belum ada)"
    }
  ]
}
```

---

## 3. Rancangan Integrasi Frontend & *Feedback Loop*

1. **`VerificationTable.jsx` & `EditItemModal.jsx`:**
   - Tambahkan kolom **"Rekomendasi Margin"** yang menampilkan nilai `%`, badge sumber (`Rekomendasi Random Forest` / `Rata-rata Kategori` / `Default 15%`), serta tombol **"Terapkan"** per baris.
   - Setiap baris memiliki rekomendasi sendiri (tidak seragam satu nota).
   - Pemilik tetap leluasa mengubah nilai margin secara manual sebelum menyimpan.
2. **`ScanNota.jsx` & Finalisasi (`verifyReceipt`):**
   - Setelah OCR selesai, frontend memanggil `POST /api/margin/recommend`.
   - Jika layanan rekomendasi gagal atau *timeout*, UI tidak menghalangi verifikasi nota—pemilik tetap bisa mengisi margin secara manual seperti kondisi awal (*graceful degradation*).
   - Saat nota difinalisasi melalui `verifyReceipt`, margin pilihan pemilik disimpan dengan `marginDivalidasi: true` dan `sumberMargin: "random_forest_applied"` atau `"manual"` sebagai data latih bersih berikutnya.

---

## 4. Pembaruan Model Berkelanjutan

- Model **tidak** dilatih ulang tiap kali nota baru diunggah.
- Pembaruan dilakukan secara berkala (mis. tiap akhir bulan) atau melalui aksi manual admin/pemilik (**"Perbarui Model"**) yang mengeksekusi ulang pelatihan `Pipeline(ColumnTransformer + RandomForestRegressor)` terhadap item dengan `marginDivalidasi == true`, lalu mengganti berkas `model_rf_margin_notaraid.joblib` dan `metadata_rf_margin_notaraid.json`.
