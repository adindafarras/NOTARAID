// Orkestrasi upload+OCR+parsing nota. Terhubung ke: services/ocrService.js, services/regexParserService.js, services/storageService.js
const { extractTextFromImage } = require('../services/ocrService');
const { parseRawText, getEmptyParsedData } = require('../services/regexParserService');
const { uploadReceiptImage } = require('../services/storageService');

// POST /api/ocr — proses gambar nota: OCR + upload foto (paralel) lalu parse teks jadi data terstruktur.
const handleOCR = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Mohon lampirkan file gambar nota!",
      });
    }

    const [ocrResult, imageUrl] = await Promise.all([
      extractTextFromImage(req.file.buffer),
      uploadReceiptImage(req.file.buffer, req.file.mimetype),
    ]);

    // Tesseract gagal total -> fallback ke mode input manual.
    if (!ocrResult.success) {
      return res.status(200).json({
        success: false,
        message: "Gagal memproses dokumen (Sistem OCR Error). Dialihkan ke mode input manual. Detail: " + ocrResult.error,
        parsedData: getEmptyParsedData(),
        imageUrl,
      });
    }

    // Gambar blur/kosong, tidak ada teks terdeteksi -> fallback ke mode input manual.
    if (!ocrResult.rawText || ocrResult.rawText.trim().length === 0) {
      return res.status(200).json({
        success: true,
        message: "Gambar berhasil diproses, namun tidak ada teks terdeteksi. Dialihkan ke mode input manual.",
        parsedData: getEmptyParsedData(),
        rawText: "",
        imageUrl,
      });
    }

    const parsedData = parseRawText(ocrResult.rawText);

    return res.status(200).json({
      success: true,
      message: "OCR Processing Successful",
      parsedData,
      rawText: ocrResult.rawText,
      imageUrl,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Terjadi kesalahan internal server pada Controller OCR: " + error.message,
    });
  }
};

module.exports = {
  handleOCR,
};
