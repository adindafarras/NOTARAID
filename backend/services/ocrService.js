// Ubah gambar nota jadi teks mentah via Tesseract, dengan preprocessing sharp dulu.
// Terhubung ke: controllers/ocrController.js, services/regexParserService.js (parsing lanjutan)
const Tesseract = require('tesseract.js');

// sharp opsional: kalau gagal ter-install, OCR tetap jalan pakai gambar asli.
let sharp = null;
try {
  sharp = require('sharp');
} catch {
  console.warn('[ocrService] sharp tidak tersedia — OCR memakai gambar asli tanpa preprocessing.');
}

// Bersihkan gambar sebelum OCR: rotate+grayscale+normalize+median+sharpen+kontras+upscale ke ~2000px.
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
      rawText: text || "",
    };
  } catch (error) {
    return {
      success: false,
      rawText: "",
      error: error.message,
    };
  }
}

module.exports = { extractTextFromImage, preprocessImage };
