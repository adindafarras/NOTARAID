// Orkestrasi upload+OCR+parsing nota (gambar & PDF).
// Terhubung ke: services/ocrService.js, services/regexParserService.js, services/storageService.js
const { extractTextFromDocument } = require('../services/ocrService');
const { parseRawText, parseStructuredLines, getEmptyParsedData } = require('../services/regexParserService');
const { uploadReceiptImage } = require('../services/storageService');

// POST /api/ocr — proses gambar atau PDF nota via PaddleOCR (fallback Tesseract untuk gambar) + upload foto.
const handleOCR = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        errorCategory: 'FILE',
        message: "Pilih file foto (JPG, PNG, HEIC) atau dokumen PDF terlebih dahulu.",
      });
    }

    const { buffer, mimetype, originalname } = req.file;
    const isPdf = mimetype === 'application/pdf' || /\.pdf$/i.test(originalname || '');
    const isHeic = /^image\/hei[cf]/i.test(mimetype || '') || /\.hei[cf]$/i.test(originalname || '');

    let ocrResult;
    let imageUrls = [];

    if (isPdf || isHeic) {
      // PDF maupun HEIC dikonversi jadi gambar (PNG/JPEG) oleh ml-service agar preview tampil di semua browser.
      ocrResult = await extractTextFromDocument(buffer, { filename: originalname, mimetype });
      if (Array.isArray(ocrResult.pageImagesBase64) && ocrResult.pageImagesBase64.length > 0) {
        const uploadMime = ocrResult.pageImageMime || (isHeic ? 'image/jpeg' : 'image/png');
        const uploaded = await Promise.all(
          ocrResult.pageImagesBase64.map((b64) =>
            uploadReceiptImage(Buffer.from(b64, 'base64'), uploadMime)
          )
        );
        imageUrls = uploaded.filter(Boolean);
      }
    } else {
      const [ocrOut, uploadedUrl] = await Promise.all([
        extractTextFromDocument(buffer, { filename: originalname, mimetype }),
        uploadReceiptImage(buffer, mimetype),
      ]);
      ocrResult = ocrOut;
      if (uploadedUrl) imageUrls = [uploadedUrl];
    }

    const imageUrl = imageUrls[0] || null;

    if (!ocrResult.success) {
      if (ocrResult.errorDetail) {
        console.warn('[ocrController] Gagal OCR:', ocrResult.errorDetail);
      }
      return res.status(200).json({
        success: false,
        errorCategory: ocrResult.errorCategory || 'SERVER',
        message: ocrResult.error || 'Terjadi kendala saat memproses nota. Silakan coba unggah kembali.',
        parsedData: getEmptyParsedData(),
        imageUrl,
        imageUrls,
        ocrEngine: ocrResult.engine || null,
        ocrConfidenceAvg: null,
      });
    }

    if (!ocrResult.rawText || ocrResult.rawText.trim().length === 0) {
      return res.status(200).json({
        success: true,
        message: "Dokumen berhasil diproses, namun tidak ada teks terdeteksi. Dialihkan ke mode input manual.",
        parsedData: getEmptyParsedData(),
        rawText: "",
        imageUrl,
        imageUrls,
        ocrEngine: ocrResult.engine || null,
        ocrConfidenceAvg: ocrResult.ocrConfidenceAvg ?? null,
      });
    }

    const parsedData =
      Array.isArray(ocrResult.lines) && ocrResult.lines.length > 0
        ? parseStructuredLines(ocrResult.lines)
        : parseRawText(ocrResult.rawText);

    const ocrConfidenceAvg = parsedData.ocrConfidenceAvg ?? ocrResult.ocrConfidenceAvg ?? null;

    return res.status(200).json({
      success: true,
      message: "OCR Processing Successful",
      parsedData,
      rawText: ocrResult.rawText,
      imageUrl,
      imageUrls,
      ocrEngine: ocrResult.engine || null,
      ocrConfidenceAvg,
    });
  } catch (error) {
    console.error('[ocrController] Error:', error);
    const isNetwork =
      ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET'].includes(error.code) ||
      /network|timeout|socket|fetch failed/i.test(error.message || '');
    return res.status(500).json({
      success: false,
      errorCategory: isNetwork ? 'NETWORK' : 'SERVER',
      message: isNetwork
        ? 'Gagal terhubung saat mengunggah nota. Periksa koneksi internet Anda lalu coba lagi.'
        : 'Terjadi kendala saat memproses nota. Silakan coba unggah kembali.',
    });
  }
};

module.exports = {
  handleOCR,
};
