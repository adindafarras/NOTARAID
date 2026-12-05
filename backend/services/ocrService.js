// Ekstraksi teks nota: utamakan layanan PaddleOCR (ml-service FastAPI, mendukung gambar & PDF),
// dengan fallback aman ke Tesseract.js untuk file gambar bila ml-service belum aktif.
// Terhubung ke: controllers/ocrController.js, services/regexParserService.js
const Tesseract = require('tesseract.js');

const ML_SERVICE_URL = (process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
const ML_TIMEOUT_MS = Number(process.env.ML_SERVICE_TIMEOUT_MS || 120000);

// sharp opsional: kalau gagal ter-install, OCR fallback tetap jalan pakai gambar asli.
let sharp = null;
try {
  sharp = require('sharp');
} catch {
  console.warn('[ocrService] sharp tidak tersedia — fallback OCR memakai gambar asli tanpa preprocessing.');
}

// Bersihkan gambar sebelum fallback Tesseract: rotate+grayscale+normalize+median+sharpen+kontras+upscale ke ~2000px.
async function preprocessImage(buffer) {
  if (!sharp) return buffer;
  try {
    return await sharp(buffer)
      .rotate()
      .grayscale()
      .normalize()
      .median(3)
      .sharpen()
      .linear(1.1, -8)
      .resize(2000, null, { withoutEnlargement: false, fit: 'inside' })
      .png()
      .toBuffer();
  } catch (e) {
    console.warn('[ocrService] preprocessing gagal, memakai gambar asli:', e.message);
    return buffer;
  }
}

// Jalankan Tesseract OCR (ind+eng) atas buffer gambar, kembalikan rawText.
async function extractTextFromImage(imageBuffer) {
  try {
    const processedBuffer = await preprocessImage(imageBuffer);
    const { data: { text } } = await Tesseract.recognize(processedBuffer, 'ind+eng');
    return {
      success: true,
      engine: 'Tesseract (Fallback)',
      rawText: text || '',
      lines: null,
      ocrConfidenceAvg: null,
      pageImagesBase64: [],
    };
  } catch (error) {
    return {
      success: false,
      engine: 'Tesseract (Fallback)',
      rawText: '',
      lines: null,
      ocrConfidenceAvg: null,
      pageImagesBase64: [],
      error: error.message,
    };
  }
}

async function callPaddleOcrService(buffer, { filename = 'nota.jpg', mimetype = 'image/jpeg' } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ML_TIMEOUT_MS);

  try {
    const form = new FormData();
    const blob = new Blob([buffer], { type: mimetype || 'application/octet-stream' });
    form.append('file', blob, filename || 'nota.jpg');

    const response = await fetch(`${ML_SERVICE_URL}/ocr`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`HTTP ${response.status} dari ml-service: ${errText.slice(0, 200)}`);
    }

    const data = await response.json();
    return {
      success: Boolean(data.success),
      engine: data.engine || 'PaddleOCR',
      rawText: data.rawText || '',
      lines: Array.isArray(data.lines) ? data.lines : [],
      ocrConfidenceAvg: data.ocrConfidenceAvg ?? null,
      pageImagesBase64: Array.isArray(data.pageImagesBase64) ? data.pageImagesBase64 : [],
    };
  } finally {
    clearTimeout(timer);
  }
}

// Entry utama dipakai ocrController.js: kirim gambar/PDF ke PaddleOCR, fallback ke Tesseract utk gambar saja.
async function extractTextFromDocument(buffer, { filename = 'nota.jpg', mimetype = 'image/jpeg' } = {}) {
  const isPdf = mimetype === 'application/pdf' || /\.pdf$/i.test(filename || '');

  try {
    return await callPaddleOcrService(buffer, { filename, mimetype });
  } catch (err) {
    console.warn(`[ocrService] PaddleOCR (${ML_SERVICE_URL}) gagal/tidak aktif: ${err.message}`);
    if (isPdf) {
      return {
        success: false,
        engine: 'PaddleOCR',
        rawText: '',
        lines: null,
        ocrConfidenceAvg: null,
        pageImagesBase64: [],
        error: `Layanan PaddleOCR (ml-service) tidak terjangkau untuk memproses PDF: ${err.message}`,
      };
    }
    return extractTextFromImage(buffer);
  }
}

module.exports = {
  extractTextFromImage,
  extractTextFromDocument,
  preprocessImage,
};
