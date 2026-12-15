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
    const isFileDecodeError = /format|corrupt|invalid|decode|unsupported|image|png|jpeg|jpg/i.test(error.message || '');
    return {
      success: false,
      engine: 'Tesseract (Fallback)',
      errorCategory: isFileDecodeError ? 'FILE' : 'SERVER',
      rawText: '',
      lines: null,
      ocrConfidenceAvg: null,
      pageImagesBase64: [],
      error: isFileDecodeError
        ? 'File gambar rusak atau tidak bisa dibaca. Coba pilih foto yang lain.'
        : 'Terjadi kendala saat membaca foto nota. Silakan coba unggah kembali.',
      errorDetail: error.message,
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
      const rawBody = await response.text().catch(() => '');
      let detail = rawBody.slice(0, 200);
      try {
        const parsed = JSON.parse(rawBody);
        if (parsed?.detail) {
          detail = String(parsed.detail);
        }
      } catch {
        // biarkan fallback rawBody bila bukan JSON
      }

      if (response.status >= 400 && response.status < 500) {
        const fileErr = new Error(detail || 'File nota tidak bisa dibaca. Coba pilih file yang lain.');
        fileErr.errorCategory = 'FILE';
        fileErr.errorDetail = null;
        throw fileErr;
      }

      const serverErr = new Error('Terjadi kendala saat membaca nota. Silakan coba unggah kembali.');
      serverErr.errorCategory = 'SERVER';
      serverErr.errorDetail = detail || `HTTP ${response.status}`;
      throw serverErr;
    }

    const data = await response.json();
    return {
      success: Boolean(data.success),
      engine: data.engine || 'PaddleOCR',
      rawText: data.rawText || '',
      lines: Array.isArray(data.lines) ? data.lines : [],
      ocrConfidenceAvg: data.ocrConfidenceAvg ?? null,
      pageImagesBase64: Array.isArray(data.pageImagesBase64) ? data.pageImagesBase64 : [],
      pageImageMime: data.pageImageMime || null,
    };
  } catch (err) {
    if (err?.errorCategory) {
      throw err;
    }
    if (err?.name === 'AbortError') {
      const timeoutErr = new Error(
        'Pembacaan nota memakan waktu terlalu lama. Periksa jaringan atau coba unggah halaman lebih sedikit.'
      );
      timeoutErr.errorCategory = 'TIMEOUT';
      timeoutErr.errorDetail = `Timeout melebihi ${Math.round(ML_TIMEOUT_MS / 1000)} detik.`;
      throw timeoutErr;
    }
    const networkErr = new Error(
      'Gagal terhubung untuk membaca nota. Periksa koneksi internet Anda lalu coba lagi sebentar lagi.'
    );
    networkErr.errorCategory = 'NETWORK';
    networkErr.errorDetail = err?.cause?.code || err?.message || null;
    throw networkErr;
  } finally {
    clearTimeout(timer);
  }
}

// Entry utama dipakai ocrController.js: kirim gambar/PDF ke PaddleOCR, fallback ke Tesseract utk gambar saja.
async function extractTextFromDocument(buffer, { filename = 'nota.jpg', mimetype = 'image/jpeg' } = {}) {
  const isPdf = mimetype === 'application/pdf' || /\.pdf$/i.test(filename || '');
  const isHeic = /^image\/hei[cf]/i.test(mimetype || '') || /\.hei[cf]$/i.test(filename || '');

  try {
    return await callPaddleOcrService(buffer, { filename, mimetype });
  } catch (err) {
    console.warn(`[ocrService] PaddleOCR (${ML_SERVICE_URL}) gagal/tidak aktif: ${err.message}`);
    if (isPdf || isHeic) {
      return {
        success: false,
        engine: 'PaddleOCR',
        errorCategory: err.errorCategory || 'SERVER',
        rawText: '',
        lines: null,
        ocrConfidenceAvg: null,
        pageImagesBase64: [],
        error: err.message,
        errorDetail: err.errorDetail || null,
      };
    }
    if (err.errorCategory === 'FILE') {
      return {
        success: false,
        engine: 'PaddleOCR',
        errorCategory: 'FILE',
        rawText: '',
        lines: null,
        ocrConfidenceAvg: null,
        pageImagesBase64: [],
        error: err.message,
        errorDetail: err.errorDetail || null,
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
