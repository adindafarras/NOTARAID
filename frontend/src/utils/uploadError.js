// Klasifikasi error upload/OCR nota agar pesan jelas, singkat, dan ramah pengguna awam.
// Terhubung ke: pages/ScanNota/ScanNota.jsx, components/Toast/Toast.jsx

export function buildUploadErrorToast({ err, ocrRes, isPdf = false } = {}) {
  const fileTitle = isPdf ? 'File PDF Tidak Bisa Dibaca' : 'File Nota Tidak Bisa Dibaca';

  if (ocrRes && ocrRes.success === false) {
    if (ocrRes.errorCategory === 'FILE') {
      return {
        type: 'error',
        title: fileTitle,
        message: ocrRes.message || 'File nota rusak atau tidak valid. Coba pilih file yang lain.',
        persistent: true,
      };
    }

    if (ocrRes.errorCategory === 'TIMEOUT') {
      return {
        type: 'error',
        title: 'Proses Nota Terlalu Lama',
        message:
          ocrRes.message ||
          'Pembacaan nota memakan waktu terlalu lama. Periksa jaringan atau coba unggah halaman lebih sedikit.',
        persistent: true,
      };
    }

    if (ocrRes.errorCategory === 'NETWORK') {
      return {
        type: 'error',
        title: 'Gangguan Jaringan',
        message:
          ocrRes.message ||
          'Gagal terhubung untuk membaca nota. Periksa koneksi internet Anda lalu coba lagi sebentar lagi.',
        persistent: true,
      };
    }

    return {
      type: 'error',
      title: 'Gagal Membaca Nota',
      message: ocrRes.message || 'Terjadi kendala saat memproses nota. Silakan coba unggah kembali.',
      persistent: true,
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      type: 'error',
      title: 'Tidak Ada Koneksi Internet',
      message: 'Periksa sambungan internet Anda, lalu coba unggah lagi.',
      persistent: true,
    };
  }

  if (err?.code === 'ECONNABORTED') {
    return {
      type: 'error',
      title: 'Proses Nota Terlalu Lama',
      message:
        'Pembacaan nota memakan waktu terlalu lama. Periksa jaringan atau coba unggah halaman lebih sedikit.',
      persistent: true,
    };
  }

  if (!err?.response || err?.code === 'ERR_NETWORK') {
    return {
      type: 'error',
      title: 'Gangguan Jaringan',
      message:
        'Gagal terhubung untuk mengunggah nota. Periksa koneksi internet Anda lalu coba lagi sebentar lagi.',
      persistent: true,
    };
  }

  const status = err.response.status;
  const data = err.response.data || {};

  if (status === 413) {
    return {
      type: 'error',
      title: 'Ukuran File Terlalu Besar',
      message: 'Ukuran file maksimal 10 MB. Coba perkecil ukuran file atau foto ulang nota.',
      persistent: true,
    };
  }

  if (data.errorCategory === 'FILE' || status === 400) {
    return {
      type: 'error',
      title: fileTitle,
      message: data.message || 'File nota rusak atau tidak valid. Coba pilih file yang lain.',
      persistent: true,
    };
  }

  if (data.errorCategory === 'TIMEOUT') {
    return {
      type: 'error',
      title: 'Proses Nota Terlalu Lama',
      message:
        data.message ||
        'Pembacaan nota memakan waktu terlalu lama. Coba unggah halaman lebih sedikit.',
      persistent: true,
    };
  }

  if (data.errorCategory === 'NETWORK' || [502, 503, 504].includes(status)) {
    return {
      type: 'error',
      title: 'Gangguan Jaringan',
      message:
        data.message ||
        'Gagal terhubung untuk membaca nota. Periksa koneksi internet Anda lalu coba lagi sebentar lagi.',
      persistent: true,
    };
  }

  if (status === 401 || status === 403) {
    return {
      type: 'error',
      title: 'Sesi Masuk Berakhir',
      message: 'Silakan masuk ulang, lalu coba unggah nota kembali.',
      persistent: true,
    };
  }

  return {
    type: 'error',
    title: 'Gagal Membaca Nota',
    message: data.message || 'Terjadi kendala saat memproses nota. Silakan coba unggah kembali.',
    persistent: true,
  };
}
