"""
Layanan OCR berbasis PaddleOCR (PP-OCRv4) + Rekonstruksi Baris Koordinat Y-X dengan Deskew.
Mendukung gambar (JPG/PNG) maupun PDF multi-halaman (via PyMuPDF).
"""
import os

# Matikan oneDNN/MKLDNN sebelum import paddle/paddleocr untuk menghindari bug CPU NotImplementedError.
os.environ.setdefault("FLAGS_use_mkldnn", "0")
os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")

import base64
import io
import math
import time
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np
import pymupdf as fitz
from PIL import Image, ImageOps

_PADDLE_ENGINE = None


def get_paddle_engine():
    """Lazy-load singleton PaddleOCR (PP-OCRv4) agar model cukup dimuat sekali di memori."""
    global _PADDLE_ENGINE
    if _PADDLE_ENGINE is not None:
        return _PADDLE_ENGINE

    from paddleocr import PaddleOCR

    try:
        # Kompatibel dengan PaddleOCR v3.x (use_textline_orientation=False agar cepat di CPU)
        _PADDLE_ENGINE = PaddleOCR(
            ocr_version="PP-OCRv4",
            lang="en",
            use_doc_orientation_classify=False,
            use_doc_unwarping=False,
            use_textline_orientation=False,
            enable_mkldnn=False,
        )
    except Exception:
        # Fallback kompatibel dengan PaddleOCR v2.x
        _PADDLE_ENGINE = PaddleOCR(
            ocr_version="PP-OCRv4",
            lang="en",
            use_angle_cls=False,
            enable_mkldnn=False,
        )
    return _PADDLE_ENGINE


def is_pdf_input(file_bytes: bytes, filename: str = "", mimetype: str = "") -> bool:
    if mimetype and mimetype.lower() == "application/pdf":
        return True
    if filename and filename.lower().endswith(".pdf"):
        return True
    return file_bytes[:4] == b"%PDF"


def _render_pdf_page_to_bgr(page: Any, dpi: int = 160) -> np.ndarray:
    """Render satu halaman PDF PyMuPDF menjadi array gambar BGR."""
    pix = page.get_pixmap(dpi=dpi)
    img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
    if pix.n == 4:
        return cv2.cvtColor(img, cv2.COLOR_RGBA2BGR)
    if pix.n == 3:
        return cv2.cvtColor(img, cv2.COLOR_RGB2BGR)
    return cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)


def _encode_bgr_to_png_base64(bgr: np.ndarray) -> Optional[str]:
    """Encode array gambar BGR menjadi string base64 PNG."""
    ok, buf = cv2.imencode(".png", bgr)
    if not ok:
        return None
    return base64.b64encode(buf.tobytes()).decode("ascii")


def extract_digital_lines_from_pdf_page(page: Any) -> Optional[List[Dict[str, Any]]]:
    """Ekstrak baris teks langsung jika halaman PDF memiliki lapisan teks digital (searchable PDF)."""
    words = page.get_text("words") or []
    valid_words = [w for w in words if len(w) >= 5 and str(w[4]).strip()]
    total_chars = sum(len(str(w[4]).strip()) for w in valid_words)
    if len(valid_words) < 5 or total_chars < 30:
        return None

    boxes: List[Dict[str, Any]] = []
    for w in valid_words:
        x0, y0, x1, y1, text = float(w[0]), float(w[1]), float(w[2]), float(w[3]), str(w[4]).strip()
        boxes.append({
            "box": [[x0, y0], [x1, y0], [x1, y1], [x0, y1]],
            "text": text,
            "confidence": 1.0,
        })
    return reconstruct_lines(boxes, y_tol_ratio=0.45)


def load_pages_as_bgr(
    file_bytes: bytes,
    filename: str = "",
    mimetype: str = "",
    dpi: int = 160,
    encode_png_base64: bool = False,
) -> Tuple[List[np.ndarray], List[str]]:
    """Konversi bytes gambar atau PDF multi-halaman menjadi list array BGR (+ opsional PNG base64)."""
    pages_bgr: List[np.ndarray] = []
    pages_b64: List[str] = []

    if is_pdf_input(file_bytes, filename, mimetype):
        try:
            doc = fitz.open(stream=file_bytes, filetype="pdf")
        except Exception as exc:
            raise ValueError("File PDF rusak atau tidak bisa dibaca. Coba unggah file yang lain.") from exc

        try:
            if doc.needs_pass:
                raise ValueError("File PDF terkunci kata sandi. Buka kuncinya dulu sebelum diunggah.")
            if len(doc) == 0:
                raise ValueError("File PDF kosong dan tidak memiliki halaman.")

            for page in doc:
                bgr = _render_pdf_page_to_bgr(page, dpi=dpi)
                pages_bgr.append(bgr)
                if encode_png_base64:
                    b64 = _encode_bgr_to_png_base64(bgr)
                    if b64:
                        pages_b64.append(b64)
        finally:
            doc.close()
        return pages_bgr, pages_b64

    try:
        pil_img = ImageOps.exif_transpose(Image.open(io.BytesIO(file_bytes))).convert("RGB")
    except Exception as exc:
        raise ValueError("File gambar rusak atau tidak bisa dibaca. Coba pilih foto yang lain.") from exc

    bgr = cv2.cvtColor(np.array(pil_img), cv2.COLOR_RGB2BGR)
    pages_bgr.append(bgr)
    if encode_png_base64:
        b64 = _encode_bgr_to_png_base64(bgr)
        if b64:
            pages_b64.append(b64)
    return pages_bgr, pages_b64


def extract_boxes_from_paddle(bgr_img: np.ndarray, engine: Any = None, max_side: int = 1280) -> List[Dict[str, Any]]:
    """Jalankan PaddleOCR pada 1 halaman dan normalisasi hasil ke [{box, text, confidence}]."""
    paddle_engine = engine if engine is not None else get_paddle_engine()
    h, w = bgr_img.shape[:2]
    scale = 1.0
    proc_img = bgr_img
    if max(h, w) > max_side:
        scale = float(max_side) / float(max(h, w))
        new_w = max(1, int(round(w * scale)))
        new_h = max(1, int(round(h * scale)))
        proc_img = cv2.resize(bgr_img, (new_w, new_h), interpolation=cv2.INTER_AREA)

    if hasattr(paddle_engine, "predict"):
        res = paddle_engine.predict(proc_img)
    else:
        res = paddle_engine.ocr(proc_img, cls=False)

    inv_scale = 1.0 / scale
    items: List[Dict[str, Any]] = []
    if not res:
        return items

    first = res[0]
    if isinstance(first, dict) or hasattr(first, "get"):
        polys = first.get("rec_polys")
        if polys is None or len(polys) == 0:
            polys = first.get("dt_polys")
        if polys is None:
            polys = []
        texts = first.get("rec_texts") or []
        scores = first.get("rec_scores") or []
        for poly, txt, sc in zip(polys, texts, scores):
            if txt and str(txt).strip():
                scaled_box = (np.array(poly, dtype=np.float32) * inv_scale).tolist()
                items.append({"box": scaled_box, "text": str(txt).strip(), "confidence": float(sc)})
        return items

    page_res = first if isinstance(first, list) else res
    for entry in page_res or []:
        if not entry or len(entry) < 2:
            continue
        box, rec = entry[0], entry[1]
        txt, sc = rec[0], rec[1]
        if txt and str(txt).strip():
            scaled_box = (np.array(box, dtype=np.float32) * inv_scale).tolist()
            items.append({"box": scaled_box, "text": str(txt).strip(), "confidence": float(sc)})
    return items


def _estimate_skew_angle(boxes: List[Dict[str, Any]]) -> float:
    """Estimasi sudut kemiringan kertas (radian) dari kotak teks lebar."""
    angles: List[float] = []
    for b in boxes:
        pts = np.array(b["box"], dtype=np.float32)
        if pts.shape[0] < 4:
            continue
        dx = float(pts[1][0] - pts[0][0])
        dy = float(pts[1][1] - pts[0][1])
        w = math.hypot(dx, dy)
        h = max(1.0, float(np.max(pts[:, 1]) - np.min(pts[:, 1])))
        if w > 2.5 * h and w > 30:
            ang = math.atan2(dy, dx)
            if abs(math.degrees(ang)) <= 12.0:
                angles.append(ang)
    if not angles:
        return 0.0
    med_ang = float(np.median(angles))
    return med_ang if abs(math.degrees(med_ang)) >= 0.5 else 0.0


def reconstruct_lines(boxes: List[Dict[str, Any]], y_tol_ratio: float = 0.55) -> List[Dict[str, Any]]:
    """Kelompokkan kotak teks per baris setelah deskew koordinat Y-X, lalu urutkan kiri -> kanan."""
    if not boxes:
        return []

    skew = _estimate_skew_angle(boxes)
    cos_a = math.cos(-skew)
    sin_a = math.sin(-skew)

    enriched: List[Dict[str, Any]] = []
    heights: List[float] = []
    for b in boxes:
        pts = np.array(b["box"], dtype=np.float32)
        rx = pts[:, 0] * cos_a - pts[:, 1] * sin_a
        ry = pts[:, 0] * sin_a + pts[:, 1] * cos_a
        x_min = float(np.min(rx))
        y_min = float(np.min(ry))
        y_max = float(np.max(ry))
        y_center = (y_min + y_max) / 2.0
        h = max(1.0, y_max - y_min)
        heights.append(h)
        enriched.append({**b, "x_min": x_min, "y_min": y_min, "y_max": y_max, "y_center": y_center, "height": h})

    median_h = float(np.median(heights)) if heights else 20.0
    y_tol = max(6.0, median_h * y_tol_ratio)

    enriched.sort(key=lambda d: d["y_center"])
    rows: List[List[Dict[str, Any]]] = []
    for item in enriched:
        if not rows:
            rows.append([item])
            continue
        last_row = rows[-1]
        last_row_y = float(np.mean([x["y_center"] for x in last_row]))
        row_y_min = float(np.mean([x["y_min"] for x in last_row]))
        row_y_max = float(np.mean([x["y_max"] for x in last_row]))
        inter = max(0.0, min(row_y_max, item["y_max"]) - max(row_y_min, item["y_min"]))
        min_h = max(1.0, min(row_y_max - row_y_min, item["height"]))
        overlap_ratio = inter / min_h
        if abs(item["y_center"] - last_row_y) <= y_tol or overlap_ratio >= 0.4:
            last_row.append(item)
        else:
            rows.append([item])

    lines: List[Dict[str, Any]] = []
    for row in rows:
        row.sort(key=lambda d: d["x_min"])
        text = " ".join(d["text"] for d in row)
        avg_conf = float(np.mean([d["confidence"] for d in row]))
        conf_pct = round(avg_conf * 100.0 if avg_conf <= 1.0 else avg_conf, 1)
        lines.append({"text": text, "confidence": conf_pct})
    return lines


def process_document(file_bytes: bytes, filename: str = "", mimetype: str = "") -> Dict[str, Any]:
    """Pipeline Hybrid PDF (teks digital langsung + fallback PaddleOCR untuk halaman scan) serta gambar."""
    t0 = time.perf_counter()
    pdf_mode = is_pdf_input(file_bytes, filename, mimetype)
    all_lines: List[Dict[str, Any]] = []
    page_images_b64: List[str] = []
    page_count = 0
    engine_name = "PaddleOCR"

    if pdf_mode:
        try:
            doc = fitz.open(stream=file_bytes, filetype="pdf")
        except Exception as exc:
            raise ValueError("File PDF rusak atau tidak bisa dibaca. Coba unggah file yang lain.") from exc

        digital_pages = 0
        ocr_pages = 0
        try:
            if doc.needs_pass:
                raise ValueError("File PDF terkunci kata sandi. Buka kuncinya dulu sebelum diunggah.")
            page_count = len(doc)
            if page_count == 0:
                raise ValueError("File PDF kosong dan tidak memiliki halaman.")

            for page in doc:
                digital_lines = extract_digital_lines_from_pdf_page(page)
                if digital_lines is not None:
                    all_lines.extend(digital_lines)
                    digital_pages += 1
                    preview_bgr = _render_pdf_page_to_bgr(page, dpi=150)
                    b64 = _encode_bgr_to_png_base64(preview_bgr)
                    if b64:
                        page_images_b64.append(b64)
                else:
                    page_bgr = _render_pdf_page_to_bgr(page, dpi=160)
                    b64 = _encode_bgr_to_png_base64(page_bgr)
                    if b64:
                        page_images_b64.append(b64)
                    boxes = extract_boxes_from_paddle(page_bgr)
                    all_lines.extend(reconstruct_lines(boxes))
                    ocr_pages += 1
        finally:
            doc.close()

        if digital_pages > 0 and ocr_pages == 0:
            engine_name = "PDF Digital"
        elif digital_pages > 0 and ocr_pages > 0:
            engine_name = "Hybrid (PDF Digital + PaddleOCR)"
        else:
            engine_name = "PaddleOCR"
    else:
        pages_bgr, page_images_b64 = load_pages_as_bgr(
            file_bytes,
            filename=filename,
            mimetype=mimetype,
            encode_png_base64=False,
        )
        page_count = len(pages_bgr)
        for page_bgr in pages_bgr:
            boxes = extract_boxes_from_paddle(page_bgr)
            all_lines.extend(reconstruct_lines(boxes))

    elapsed = round(time.perf_counter() - t0, 3)
    raw_text = "\n".join(line["text"] for line in all_lines)
    avg_conf: Optional[float] = (
        round(float(np.mean([line["confidence"] for line in all_lines])), 1)
        if all_lines
        else None
    )

    return {
        "success": True,
        "engine": engine_name,
        "pageCount": page_count,
        "lines": all_lines,
        "rawText": raw_text,
        "ocrConfidenceAvg": avg_conf,
        "pageImagesBase64": page_images_b64,
        "elapsedSec": elapsed,
    }
