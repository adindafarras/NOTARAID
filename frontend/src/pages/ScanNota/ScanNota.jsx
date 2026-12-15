// Halaman Scan Nota: upload/scan -> OCR -> Verifikasi -> Finalisasi (state machine Draft/Terverifikasi).
// Terhubung ke: services/receiptService.js, StartCard/UploadCard/CameraModal/VerificationTable/NotaPreviewPanel/ReceiptInfoPanel/EditItemModal/EditReceiptInfoModal
import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import Card from '../../components/Card';
import Toast from '../../components/Toast/Toast';
import LoadingOverlay from '../../components/LoadingOverlay/LoadingOverlay';
import ConfirmModal from '../../components/Modal/ConfirmModal';
import StartCard from './StartCard';
import CameraModal from './CameraModal';
import UploadCard from './UploadCard';
import VerificationTable from './VerificationTable';
import NotaPreviewPanel from './NotaPreviewPanel';
import ReceiptInfoPanel from './ReceiptInfoPanel';
import EditItemModal from './EditItemModal';
import EditReceiptInfoModal from './EditReceiptInfoModal';
import OcrQualityBanner from './OcrQualityBanner';
import { buildUploadErrorToast } from '../../utils/uploadError';
import {
  runOcr,
  createReceipt,
  addReceiptImage,
  getReceipt,
  deleteReceipt,
  addItemToReceipt,
  updateReceiptItem,
  deleteReceiptItem,
  updateAllItemsMargin,
  updateReceiptDate,
  updateReceiptSupplier,
  finalizeReceipt,
  saveDraftReceipt,
} from '../../services/receiptService';
import './ScanNota.css';

function parseQuantity(raw) {
  const n = parseFloat(String(raw).replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n) : 0;
}

// Konversi otomatis item berkemasan (mis. "1 BOX" + "(isi 24 PCS)") ke basis per-pcs
// agar stok & harga jual satuan langsung akurat tanpa harus centang manual satu per satu.
function buildReceiptItemPayload(item) {
  const rawQty = parseQuantity(item.quantityRaw);
  const isi = Number(item.isiPerSatuan) || 1;
  const hasKemasan = Boolean(item.satuanKemasan) && isi > 1;
  return {
    itemName: item.itemName,
    qty: hasKemasan ? Math.round(rawQty * isi) : rawQty,
    hargaBeli: hasKemasan ? item.hargaBeliSatuan / isi : item.hargaBeliSatuan,
    diskon: item.diskon ?? null,
    markupPercent: 0,
    satuanKemasan: hasKemasan ? item.satuanKemasan : '',
    isiPerSatuan: hasKemasan ? isi : 1,
    ocrConfidence: item.ocrConfidence ?? null,
  };
}

function formatRupiah(value) {
  return `Rp. ${Math.round(Number(value || 0)).toLocaleString('id-ID')}`;
}

// Nota lama cuma punya imageUrl (string) tunggal; nota baru pakai imageUrls (array, bisa >1 halaman).
function getImageUrls(receipt) {
  if (!receipt) return [];
  if (Array.isArray(receipt.imageUrls) && receipt.imageUrls.length > 0) return receipt.imageUrls;
  return receipt.imageUrl ? [receipt.imageUrl] : [];
}

// Validasi ketat sebelum Simpan & Finalisasi — meniru assertReceiptReadyToFinalize backend
// supaya user dapat pesan jelas tanpa round-trip gagal ke server dulu (backend tetap validasi ulang).
function findFinalizeBlocker(items) {
  if (!items || items.length === 0) {
    return 'Tambahkan minimal satu item sebelum menyimpan & finalisasi.';
  }
  const incompleteIdx = items.findIndex(
    (it) => !it.itemName || !it.itemName.trim() || !(it.qty > 0) || it.hargaBeli == null || it.hargaBeli < 0
  );
  if (incompleteIdx !== -1) {
    return `Item ke-${incompleteIdx + 1} belum lengkap (nama produk/kuantitas/harga beli). Lengkapi dulu sebelum finalisasi.`;
  }
  return null;
}

export default function ScanNota() {
  const { id: editReceiptId } = useParams();
  const isEditMode = !!editReceiptId;
  const navigate = useNavigate();

  // 'start' | 'upload' | 'verify' | 'success'
  const [viewMode, setViewMode] = useState(isEditMode ? 'verify' : 'start');
  const [isLoadingReceipt, setIsLoadingReceipt] = useState(isEditMode);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingMessage, setProcessingMessage] = useState('Memproses nota...');
  const [toast, setToast] = useState(null);

  const [imagePreviewUrls, setImagePreviewUrls] = useState([]);
  const [isAddingPage, setIsAddingPage] = useState(false);
  const [receipt, setReceipt] = useState(null);
  // Lacak semua blob URL yang pernah dibuat (bukan hanya yang aktif sekarang) supaya bisa direvoke penuh saat unmount,
  // tanpa keliru merevoke URL yang masih dipakai saat imagePreviewUrls bertambah (nota multi-halaman).
  const blobUrlsRef = useRef([]);

  const [editingItem, setEditingItem] = useState(null);
  const [isSavingItem, setIsSavingItem] = useState(false);

  const [globalMarginInput, setGlobalMarginInput] = useState('');
  const [isSavingGlobalMargin, setIsSavingGlobalMargin] = useState(false);

  const [showInfoModal, setShowInfoModal] = useState(false);
  const [isSavingInfo, setIsSavingInfo] = useState(false);

  const [showBatalConfirm, setShowBatalConfirm] = useState(false);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeletingReceipt, setIsDeletingReceipt] = useState(false);

  const showToast = useCallback((type, message, extra = {}) => {
    setToast({ type, message, ...extra });
  }, []);

  // Mode edit (dari Audit History/Dashboard): load nota lewat :id, skip alur upload/OCR, langsung ke Verifikasi.
  useEffect(() => {
    if (!editReceiptId) return;

    const fetchExistingReceipt = async () => {
      try {
        setIsLoadingReceipt(true);
        const data = await getReceipt(editReceiptId);
        setReceipt(data);
        setImagePreviewUrls(getImageUrls(data));
        setViewMode('verify');
      } catch {
        showToast('error', 'Nota tidak ditemukan atau gagal dimuat.');
        navigate('/audit-history');
      } finally {
        setIsLoadingReceipt(false);
      }
    };
    fetchExistingReceipt();
  }, [editReceiptId, navigate, showToast]);

  useEffect(() => {
    return () => {
      blobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  const resetToStart = useCallback(() => {
    blobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    blobUrlsRef.current = [];
    setImagePreviewUrls([]);
    setReceipt(null);
    setGlobalMarginInput('');
    setViewMode('start');
  }, []);

  const processImage = useCallback(async (file) => {
    setToast(null);
    const isPdf = file.type === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf');
    const isHeic = /^image\/hei[cf]/i.test(file.type || '') || /\.hei[cf]$/i.test(file.name || '');
    if (!isPdf && !isHeic) {
      const previewUrl = URL.createObjectURL(file);
      blobUrlsRef.current.push(previewUrl);
      setImagePreviewUrls([previewUrl]);
    } else {
      setImagePreviewUrls([]);
    }

    setProcessingMessage(isPdf ? 'Memproses OCR PDF nota...' : 'Memproses OCR nota...');
    setIsProcessing(true);
    try {
      const ocrRes = await runOcr(file);

      if (!ocrRes.success) {
        setToast(buildUploadErrorToast({ ocrRes, isPdf }));
        setViewMode('upload');
        return;
      }

      const uploadedUrls =
        Array.isArray(ocrRes.imageUrls) && ocrRes.imageUrls.length > 0
          ? ocrRes.imageUrls
          : ocrRes.imageUrl
            ? [ocrRes.imageUrl]
            : [];
      if ((isPdf || isHeic) && uploadedUrls.length > 0) {
        setImagePreviewUrls(uploadedUrls);
      }

      const parsed = ocrRes.parsedData;
      const detectedItems = parsed?.items || [];

      // Nota tetap masuk ke Verifikasi meski parser gagal baca sebagian/semua item — user bisa tambah/koreksi manual.
      if (detectedItems.length === 0) {
        console.warn('[ScanNota] 0 item terbaca dari OCR. rawText:', ocrRes.rawText);
      }

      // Auto-save draft begitu OCR selesai (status:'Draft'), supaya nota tidak hilang kalau user menutup browser.
      setProcessingMessage('Menyimpan draft nota...');
      const newReceipt = await createReceipt({
        date: parsed?.date,
        supplierName: parsed?.supplierName,
        imageUrls: uploadedUrls,
        ocrEngine: ocrRes.ocrEngine || null,
        ocrConfidenceAvg: ocrRes.ocrConfidenceAvg ?? parsed?.ocrConfidenceAvg ?? null,
        ocrRawText: ocrRes.rawText || '',
        items: detectedItems.map(buildReceiptItemPayload),
      });

      setReceipt(newReceipt);
      setGlobalMarginInput('');
      setViewMode('verify');

      if (detectedItems.length === 0) {
        showToast(
          'info',
          'Tidak ada item yang berhasil terbaca otomatis dari nota ini. Draft sudah tersimpan — silakan tambahkan item secara manual di bawah.'
        );
      } else {
        showToast('success', `Draft tersimpan, ${detectedItems.length} item berhasil terbaca. Periksa & centang tiap item sebelum finalisasi.`);
      }
    } catch (err) {
      console.error('[ScanNota] Gagal upload/OCR:', err);
      setToast(buildUploadErrorToast({ err, isPdf }));
      setViewMode('upload');
    } finally {
      setIsProcessing(false);
    }
  }, [showToast]);

  // Foto/PDF halaman ke-2 dst. dari nota yang sama: OCR ulang, halaman ditambahkan ke imageUrls, item hasil bacaan
  // digabung ke items yang sudah ada (form Verifikasi tetap satu — bukan wizard per-halaman terpisah).
  const processAdditionalPage = useCallback(async (file) => {
    setToast(null);
    const isPdf = file.type === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf');
    const isHeic = /^image\/hei[cf]/i.test(file.type || '') || /\.hei[cf]$/i.test(file.name || '');

    setProcessingMessage('Memproses OCR halaman tambahan...');
    setIsProcessing(true);
    try {
      const ocrRes = await runOcr(file);

      if (!ocrRes.success) {
        setToast(buildUploadErrorToast({ ocrRes, isPdf }));
        return;
      }

      const addedUrls =
        Array.isArray(ocrRes.imageUrls) && ocrRes.imageUrls.length > 0
          ? ocrRes.imageUrls
          : ocrRes.imageUrl
            ? [ocrRes.imageUrl]
            : [];

      for (const u of addedUrls) {
        await addReceiptImage(receipt.id, u);
      }
      if (addedUrls.length > 0) {
        setImagePreviewUrls((prev) => [...prev, ...addedUrls]);
      } else if (!isPdf && !isHeic) {
        const previewUrl = URL.createObjectURL(file);
        blobUrlsRef.current.push(previewUrl);
        setImagePreviewUrls((prev) => [...prev, previewUrl]);
      }

      const detectedItems = ocrRes.parsedData?.items || [];
      let latestTotals = { totalBelanja: receipt.totalBelanja, totalPotensiLaba: receipt.totalPotensiLaba };
      const newItems = [];

      for (const item of detectedItems) {
        const result = await addItemToReceipt(receipt.id, buildReceiptItemPayload(item));
        latestTotals = result.totals;
        newItems.push(result.item);
      }

      setReceipt((prev) => ({
        ...prev,
        totalBelanja: latestTotals.totalBelanja,
        totalPotensiLaba: latestTotals.totalPotensiLaba,
        items: [...prev.items, ...newItems],
        imageUrls: [...getImageUrls(prev), ...addedUrls].filter(Boolean),
      }));

      if (detectedItems.length === 0) {
        showToast('info', 'Halaman tambahan tersimpan, namun tidak ada item baru yang terbaca otomatis. Tambahkan manual bila perlu.');
      } else if (receipt.status === 'Terverifikasi') {
        showToast(
          'success',
          `Halaman tambahan tersimpan, ${detectedItems.length} item baru ditambahkan. Periksa item lalu klik Simpan & Finalisasi agar masuk ke Daftar Produk.`
        );
      } else {
        showToast('success', `Halaman tambahan tersimpan, ${detectedItems.length} item baru berhasil ditambahkan.`);
      }
    } catch (err) {
      console.error('[ScanNota] Gagal upload/OCR halaman tambahan:', err);
      setToast(buildUploadErrorToast({ err, isPdf }));
    } finally {
      setIsProcessing(false);
      setIsAddingPage(false);
      setViewMode('verify');
    }
  }, [receipt, showToast]);

  const handleTambahHalaman = () => {
    setIsAddingPage(true);
    setViewMode('upload');
  };

  const handleScanNotaBaru = () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast('error', 'Perangkat atau browser ini tidak mendukung akses kamera.');
      return;
    }
    setIsCameraOpen(true);
  };

  const handleCameraCapture = (file) => {
    setIsCameraOpen(false);
    processImage(file);
  };

  const handleCameraPermissionDenied = (message) => {
    showToast('error', message);
  };

  const handleUploadNota = () => setViewMode('upload');
  const handleUploadUlang = () => setViewMode('upload');
  const handleCloseUpload = () => {
    if (isAddingPage) {
      setIsAddingPage(false);
      setViewMode('verify');
    } else {
      setViewMode('start');
    }
  };
  const handleInvalidFile = (message, title = 'File Nota Tidak Bisa Dibaca') =>
    showToast('error', message, { title, persistent: true });

  // items = array embedded; identitas baris = posisi index. index null saat "+ Tambah Item".
  const handleEditItem = (item, index) => setEditingItem({ item, index });
  const handleAddItem = () => setEditingItem({ item: null, index: null });

  const handleSaveItem = async (itemIndex, itemData) => {
    setIsSavingItem(true);
    try {
      if (itemIndex === null || itemIndex === undefined) {
        const result = await addItemToReceipt(receipt.id, itemData);
        setReceipt((prev) => ({
          ...prev,
          totalBelanja: result.totals.totalBelanja,
          totalPotensiLaba: result.totals.totalPotensiLaba,
          items: [...prev.items, result.item],
        }));
        showToast('success', 'Item berhasil ditambahkan.');
      } else {
        const result = await updateReceiptItem(receipt.id, itemIndex, itemData);
        setReceipt((prev) => ({
          ...prev,
          totalBelanja: result.totals.totalBelanja,
          totalPotensiLaba: result.totals.totalPotensiLaba,
          items: prev.items.map((it, idx) => (idx === itemIndex ? result.item : it)),
        }));
        showToast('success', 'Item berhasil diperbarui.');
      }
      setEditingItem(null);
    } catch {
      showToast('error', 'Gagal menyimpan item. Silakan coba lagi.');
    } finally {
      setIsSavingItem(false);
    }
  };

  const handleDeleteItem = async (itemIndex) => {
    try {
      const result = await deleteReceiptItem(receipt.id, itemIndex);
      setReceipt((prev) => ({
        ...prev,
        totalBelanja: result.totals.totalBelanja,
        totalPotensiLaba: result.totals.totalPotensiLaba,
        items: result.items,
      }));
      showToast('success', 'Item berhasil dihapus.');
    } catch {
      showToast('error', 'Gagal menghapus item. Silakan coba lagi.');
    }
  };

  const handleSaveGlobalMargin = async () => {
    const markupPercent = Number(globalMarginInput);
    if (globalMarginInput === '' || Number.isNaN(markupPercent)) return;
    if (markupPercent < 0 || markupPercent > 100) {
      showToast('error', 'Margin harus antara 0% – 100%.', { persistent: true });
      return;
    }

    setIsSavingGlobalMargin(true);
    try {
      const result = await updateAllItemsMargin(receipt.id, markupPercent);
      setReceipt((prev) => ({
        ...prev,
        totalBelanja: result.totals.totalBelanja,
        totalPotensiLaba: result.totals.totalPotensiLaba,
        items: result.items,
      }));
      showToast('success', 'Margin seluruh produk berhasil diperbarui.');
    } catch {
      showToast('error', 'Gagal memperbarui margin seluruh produk. Silakan coba lagi.');
    } finally {
      setIsSavingGlobalMargin(false);
    }
  };

  const handleConfirmReceiptInfo = async (supplierName, date) => {
    setIsSavingInfo(true);
    try {
      await Promise.all([
        updateReceiptSupplier(receipt.id, supplierName),
        updateReceiptDate(receipt.id, date),
      ]);
      setReceipt((prev) => ({ ...prev, supplierName, date }));
      setShowInfoModal(false);
      showToast('success', 'Informasi nota berhasil disimpan.');
    } catch {
      showToast('error', 'Gagal menyimpan informasi nota. Silakan coba lagi.');
    } finally {
      setIsSavingInfo(false);
    }
  };

  const handleSaveDraft = async () => {
    setIsSavingDraft(true);
    try {
      await saveDraftReceipt(receipt.id);
      showToast('success', 'Draf berhasil disimpan.');
      navigate('/audit-history');
    } catch {
      showToast('error', 'Gagal menyimpan draf. Silakan coba lagi.');
    } finally {
      setIsSavingDraft(false);
    }
  };

  // Hapus SELURUH dokumen nota (beda dari handleDeleteItem yang cuma hapus satu baris).
  const handleConfirmDeleteReceipt = async () => {
    setIsDeletingReceipt(true);
    try {
      await deleteReceipt(receipt.id);
      showToast('success', 'Nota berhasil dihapus.');
      navigate('/audit-history');
    } catch {
      showToast('error', 'Gagal menghapus nota. Silakan coba lagi.');
      setIsDeletingReceipt(false);
      setShowDeleteConfirm(false);
    }
  };

  const handleFinalisasi = async () => {
    const blocker = findFinalizeBlocker(receipt.items);
    if (blocker) {
      showToast('error', blocker);
      return;
    }
    setIsFinalizing(true);
    try {
      await finalizeReceipt(receipt.id);
      const finalReceipt = await getReceipt(receipt.id);
      setReceipt(finalReceipt);
      setViewMode('success');
      showToast('success', 'Nota berhasil disimpan & difinalisasi.');
    } catch (err) {
      showToast('error', err.response?.data?.message || 'Gagal menyimpan nota. Silakan coba lagi.');
    } finally {
      setIsFinalizing(false);
    }
  };

  const handleBatalClick = () => setShowBatalConfirm(true);
  const handleConfirmBatal = () => {
    setShowBatalConfirm(false);
    // Semua perubahan sudah auto-tersimpan — "Batal" tidak menghilangkan data apa pun.
    if (isEditMode) {
      navigate('/audit-history');
    } else {
      resetToStart();
    }
  };

  if (isLoadingReceipt) {
    return (
      <div className="scan-nota-page">
        <h1 style={{ fontSize: '32px', fontWeight: 700, margin: '0 0 16px' }}>Scan Nota</h1>
        <LoadingOverlay message="Memuat data nota..." />
      </div>
    );
  }

  return (
    <div className="scan-nota-page">
      <h1 style={{ fontSize: '32px', fontWeight: 700, margin: '0 0 16px' }}>Scan Nota</h1>

      {viewMode === 'start' && (
        <StartCard onScanNota={handleScanNotaBaru} onUploadNota={handleUploadNota} />
      )}

      {viewMode === 'upload' && (
        <UploadCard
          onFileSelected={isAddingPage ? processAdditionalPage : processImage}
          onClose={handleCloseUpload}
          onInvalidFile={handleInvalidFile}
          title={isAddingPage ? `Tambah Halaman Nota (Halaman ke-${imagePreviewUrls.length + 1})` : undefined}
          subtitle={
            isAddingPage
              ? 'Pilih foto atau PDF lanjutan dari nota ini. Item baru akan otomatis ditambahkan ke tabel.'
              : undefined
          }
        />
      )}

      {viewMode === 'verify' && receipt && (
        <div className="verif-layout">
          <Card className="verif-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: '18px', fontWeight: 700, margin: 0 }}>
                Verifikasi Item dan Penetapan Margin
              </h2>
              <span
                className={`verif-status-badge ${receipt.status === 'Terverifikasi' ? 'verif-status-badge--verified' : 'verif-status-badge--draft'}`}
              >
                {receipt.status === 'Terverifikasi' ? 'Terverifikasi' : 'Belum Diverifikasi'}
              </span>
            </div>

            <OcrQualityBanner receipt={receipt} />

            <ReceiptInfoPanel
              supplierName={receipt.supplierName}
              date={receipt.date}
              totalBelanja={receipt.totalBelanja}
              onEdit={() => setShowInfoModal(true)}
            />

            <VerificationTable
              items={receipt.items}
              onEditItem={handleEditItem}
              onDeleteItem={handleDeleteItem}
              onAddItem={handleAddItem}
            />

            <div className="verif-total-banner">
              <span style={{ fontSize: '14px', fontWeight: 600, color: '#4D4D4D' }}>
                Total Potensi Laba dari Nota
              </span>
              <span style={{ fontSize: '18px', fontWeight: 700 }}>
                {formatRupiah(receipt.totalPotensiLaba)}
              </span>
            </div>

            <div className="verif-actions">
              <button className="btn-animated btn-secondary" onClick={handleBatalClick}>
                {isEditMode ? 'Kembali' : 'Batal'}
              </button>
              <button
                className="btn-animated btn-outline"
                onClick={handleSaveDraft}
                disabled={isSavingDraft}
              >
                {isSavingDraft ? 'Menyimpan...' : 'Simpan sebagai Draf'}
              </button>
              <button
                className="btn-animated btn-primary"
                onClick={handleFinalisasi}
                disabled={isFinalizing}
              >
                {isFinalizing ? 'Menyimpan...' : 'Simpan & Finalisasi'}
              </button>
              {isEditMode && (
                <button
                  type="button"
                  className="btn-animated verif-delete-receipt-btn"
                  onClick={() => setShowDeleteConfirm(true)}
                >
                  Hapus Nota
                </button>
              )}
            </div>
          </Card>

          <NotaPreviewPanel
            imageUrls={imagePreviewUrls}
            onUploadUlang={handleUploadUlang}
            showUploadUlang={!isEditMode}
            onTambahHalaman={handleTambahHalaman}
            showTambahHalaman={true}
            globalMargin={globalMarginInput}
            onGlobalMarginChange={setGlobalMarginInput}
            onSaveGlobalMargin={handleSaveGlobalMargin}
            isSavingMargin={isSavingGlobalMargin}
          />
        </div>
      )}

      {viewMode === 'success' && receipt && (
        <div className="verif-layout">
          <Card className="verif-card">
            <h2 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 4px' }}>
              Nota Berhasil Difinalisasi
            </h2>
            <p style={{ fontSize: '13px', color: '#8a8a8a', margin: '0 0 16px' }}>
              Tanggal Belanja: {receipt.date} &middot; Supplier: {receipt.supplierName || '-'}
            </p>

            <VerificationTable items={receipt.items} editable={false} />

            <div className="verif-total-banner">
              <span style={{ fontSize: '14px', fontWeight: 600, color: '#4D4D4D' }}>
                Total Potensi Laba dari Nota
              </span>
              <span style={{ fontSize: '18px', fontWeight: 700 }}>
                {formatRupiah(receipt.totalPotensiLaba)}
              </span>
            </div>

            <div className="verif-actions">
              <button className="btn-animated btn-outline" onClick={() => setViewMode('verify')}>
                Edit Nota
              </button>
              <button className="btn-animated btn-primary" onClick={() => navigate('/audit-history')}>
                Ke Audit History
              </button>
              <button className="btn-animated btn-secondary" onClick={resetToStart}>
                Scan Nota Baru
              </button>
            </div>
          </Card>

          <NotaPreviewPanel imageUrls={imagePreviewUrls} editable={false} />
        </div>
      )}

      {isCameraOpen && (
        <CameraModal
          onCapture={handleCameraCapture}
          onClose={() => setIsCameraOpen(false)}
          onPermissionDenied={handleCameraPermissionDenied}
        />
      )}

      {isProcessing && <LoadingOverlay message={processingMessage} />}

      <EditItemModal
        editingItem={editingItem}
        onClose={() => setEditingItem(null)}
        onSave={handleSaveItem}
        isSaving={isSavingItem}
      />

      <EditReceiptInfoModal
        isOpen={showInfoModal}
        initialSupplierName={receipt?.supplierName}
        initialDate={receipt?.date}
        onClose={() => setShowInfoModal(false)}
        onConfirm={handleConfirmReceiptInfo}
        isSaving={isSavingInfo}
      />

      <ConfirmModal
        isOpen={showBatalConfirm}
        title="Berhenti Memeriksa Nota Ini?"
        message="Nota akan tetap tersimpan (draft atau terverifikasi) dan bisa dilanjutkan/dilihat lagi lewat Audit History."
        onCancel={() => setShowBatalConfirm(false)}
        onConfirm={handleConfirmBatal}
        confirmLabel="Ya, Kembali"
      />

      <ConfirmModal
        isOpen={showDeleteConfirm}
        title="Hapus Nota Ini?"
        message={
          receipt?.status === 'Terverifikasi'
            ? 'Nota akan dihapus PERMANEN dari database dan tidak bisa dikembalikan. Catatan: stok produk yang sudah ditambahkan dari nota ini TIDAK otomatis dikurangi — cek ulang Daftar Produk kalau perlu.'
            : 'Nota akan dihapus PERMANEN dari database dan tidak bisa dikembalikan.'
        }
        onCancel={() => setShowDeleteConfirm(false)}
        onConfirm={handleConfirmDeleteReceipt}
        confirmLabel="Ya, Hapus"
        isLoading={isDeletingReceipt}
      />

      <Toast toast={toast} onClose={() => setToast(null)} />
    </div>
  );
}
