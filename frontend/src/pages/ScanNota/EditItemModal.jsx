// Modal tambah/edit item nota, dengan dukungan input "per kemasan" (Box/Karton) yang dikonversi ke basis per-pcs
// sebelum dikirim ke backend. Terhubung ke: components/Modal/Modal.jsx, utils/indoNumber.js
import { useState } from 'react';
import Modal from '../../components/Modal/Modal';
import CategorySelect from '../../components/CategorySelect/CategorySelect';
import {
  INPUT_LIMITS,
  sanitizeIndoNumberInput,
  sanitizeIntegerInput,
  parseIndoNumber,
  formatIndoNumberForInput,
} from '../../utils/indoNumber';
import { PRODUCT_CATEGORIES } from '../../utils/categories';

const fieldStyle = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: '8px',
  border: '2px solid #F7D6DD',
  fontSize: '14px',
  boxSizing: 'border-box',
  fontFamily: 'inherit',
  outline: 'none',
};

const labelStyle = { fontSize: '13px', fontWeight: 600, color: '#4D4D4D', margin: '0 0 4px' };
const errorFieldStyle = { ...fieldStyle, borderColor: '#D33333' };
const errorTextStyle = { fontSize: '12px', color: '#D33333', margin: '4px 0 0' };
const helperTextStyle = { fontSize: '12px', color: '#999999', margin: '4px 0 0' };
const sectionLabelStyle = { fontSize: '12px', fontWeight: 700, color: '#B0708A', margin: '0 0 8px', textTransform: 'uppercase', letterSpacing: '0.03em' };

// Pembulatan hanya di titik tampilan preview, bukan di kalkulasi.
function formatRupiah(value) {
  return `Rp${Math.round(Number(value || 0)).toLocaleString('id-ID')}`;
}

function round(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

// Satuan Kemasan: hanya huruf & spasi.
function onlyLetters(value) {
  return value.replace(/[^a-zA-Z\s]/g, '');
}

// `item` selalu dalam basis PER-PCS (qty=total pcs, hargaBeli=harga per pcs), sama seperti rumus backend/tabel Verifikasi.
// itemIndex null = mode tambah item baru.
//
// Kalau toggle "dari kemasan" aktif: form menampilkan angka APA ADANYA seperti di nota (Kuantitas=jumlah kemasan,
// Harga Beli/Diskon=angka baris utuh) lalu mengonversi ke basis per-pcs sebelum kirim ke backend — rumus backend
// tidak disentuh, cuma menerima qty & hargaBeli yang sudah benar basisnya. Toggle nonaktif = perilaku identik lama.
function EditItemForm({ item, itemIndex, onClose, onSave, isSaving }) {
  const isNew = itemIndex === null || itemIndex === undefined;
  const hadKemasan = !!item?.satuanKemasan;
  const storedIsi = hadKemasan ? (Number(item.isiPerSatuan) || 1) : 1;

  // Kuantitas & Harga Beli ditampilkan dalam basis "sesuai nota", diturunkan balik dari nilai tersimpan (per-pcs).
  // Balik ke "harga per kemasan" = dikali Isi (storedIsi) saja, BUKAN dikali qty (total pcs).
  const initialQty = item ? (hadKemasan ? round(item.qty / storedIsi) : item.qty) : '';
  const initialHargaBeli = item ? (hadKemasan ? round(item.hargaBeli * storedIsi) : item.hargaBeli) : '';

  const [itemName, setItemName] = useState(item?.itemName ?? '');
  const [kategori, setKategori] = useState(item?.kategori ?? '');
  const [useKemasan, setUseKemasan] = useState(hadKemasan);
  const [satuanKemasan, setSatuanKemasan] = useState(item?.satuanKemasan ?? '');
  const [isiPerSatuan, setIsiPerSatuan] = useState(hadKemasan ? String(storedIsi) : '');
  const [qty, setQty] = useState(String(initialQty));
  const [hargaBeli, setHargaBeli] = useState(formatIndoNumberForInput(initialHargaBeli));
  const [diskon, setDiskon] = useState(item?.diskon != null ? formatIndoNumberForInput(item.diskon) : '');
  const [markupPercent, setMarkupPercent] = useState(String(item?.markupPercent ?? '0'));

  const qtyNum = qty === '' ? NaN : Number(qty);
  const hargaBeliNum = parseIndoNumber(hargaBeli);
  const markupNum = markupPercent === '' ? NaN : Number(markupPercent);
  const isiRawNum = isiPerSatuan === '' ? NaN : Number(isiPerSatuan);
  const isiNum = useKemasan ? (Number.isNaN(isiRawNum) ? 0 : isiRawNum) : 1;
  const hasDiskon = diskon !== '';
  const diskonNum = hasDiskon ? parseIndoNumber(diskon) : 0;

  const isiError =
    useKemasan && isiPerSatuan !== '' && (Number.isNaN(isiRawNum) || isiRawNum < INPUT_LIMITS.MIN_ISI || isiRawNum > INPUT_LIMITS.MAX_ISI)
      ? `Isi per kemasan harus antara ${INPUT_LIMITS.MIN_ISI} – ${INPUT_LIMITS.MAX_ISI.toLocaleString('id-ID')}.`
      : null;

  const qtyError =
    qty !== '' && (Number.isNaN(qtyNum) || qtyNum < INPUT_LIMITS.MIN_QTY || qtyNum > INPUT_LIMITS.MAX_QTY)
      ? `Kuantitas harus antara ${INPUT_LIMITS.MIN_QTY} – ${INPUT_LIMITS.MAX_QTY.toLocaleString('id-ID')}.`
      : null;

  const marginError =
    markupPercent !== '' && (Number.isNaN(markupNum) || markupNum < INPUT_LIMITS.MIN_MARGIN || markupNum > INPUT_LIMITS.MAX_MARGIN)
      ? `Margin harus antara ${INPUT_LIMITS.MIN_MARGIN}% – ${INPUT_LIMITS.MAX_MARGIN}%.`
      : null;

  const hargaBeliError =
    hargaBeli === ''
      ? null
      : Number.isNaN(hargaBeliNum) || hargaBeliNum < INPUT_LIMITS.MIN_PRICE
        ? `Harga beli minimal Rp ${INPUT_LIMITS.MIN_PRICE}.`
        : hargaBeliNum > INPUT_LIMITS.MAX_PRICE
          ? `Harga beli maksimal Rp ${INPUT_LIMITS.MAX_PRICE.toLocaleString('id-ID')}.`
          : null;

  // hargaBeli yang diketik selalu per SATU satuan Kuantitas — dikali qty dulu untuk dapat total baris gross.
  const lineTotal = !Number.isNaN(hargaBeliNum) && !Number.isNaN(qtyNum) ? hargaBeliNum * qtyNum : NaN;

  let diskonError = null;
  if (hasDiskon) {
    if (Number.isNaN(diskonNum) || diskonNum < 0) {
      diskonError = 'Diskon tidak valid.';
    } else if (diskonNum > INPUT_LIMITS.MAX_PRICE) {
      diskonError = `Diskon maksimal Rp ${INPUT_LIMITS.MAX_PRICE.toLocaleString('id-ID')}.`;
    } else if (!Number.isNaN(lineTotal) && lineTotal > 0 && diskonNum > lineTotal) {
      diskonError = `Diskon tidak boleh melebihi total harga beli (${formatRupiah(lineTotal)}).`;
    }
  }

  const kemasanReady = useKemasan && satuanKemasan.trim() !== '' && isiPerSatuan !== '' && !isiError && isiNum >= INPUT_LIMITS.MIN_ISI;
  const totalPieces = useKemasan ? qtyNum * isiNum : qtyNum;

  const isValid =
    itemName.trim() !== '' &&
    qty !== '' && !qtyError &&
    hargaBeli !== '' && !hargaBeliError &&
    !diskonError &&
    markupPercent !== '' && !marginError &&
    (!useKemasan || (satuanKemasan.trim() !== '' && isiPerSatuan !== '' && !isiError));

  const qtyForLabel = qty !== '' ? qty : '...';
  const hargaBeliLabel = kemasanReady
    ? `Harga Beli per ${satuanKemasan.trim()} (isi ${isiPerSatuan} Pcs)`
    : 'Harga Beli (per baris nota)';
  const diskonLabel = kemasanReady
    ? `Diskon untuk ${qtyForLabel} ${satuanKemasan.trim()} ini (opsional)`
    : 'Diskon (per baris nota, opsional)';

  // Preview persis rumus backend (createItemSchema): berlaku untuk semua item (pcs lepas maupun kemasan).
  // Presisi penuh (tidak dibulatkan di sini) — formatRupiah membulatkan saat ditampilkan.
  const showPreview =
    (!useKemasan || kemasanReady) &&
    hargaBeli !== '' &&
    !hargaBeliError &&
    qty !== '' &&
    !qtyError &&
    !diskonError;
  let hargaBeliSatuanPreview = null;
  let hargaJualSatuanPreview = null;
  let labaSatuanPreview = null;
  if (showPreview && totalPieces > 0) {
    const hargaBeliPerPcs = (hargaBeliNum * qtyNum) / totalPieces;
    const diskonPerPcs = diskonNum / totalPieces;
    hargaBeliSatuanPreview = hargaBeliPerPcs - diskonPerPcs;
    if (markupPercent !== '' && !marginError) {
      hargaJualSatuanPreview = Math.round(hargaBeliSatuanPreview * (1 + markupNum / 100));
      labaSatuanPreview = hargaJualSatuanPreview - hargaBeliSatuanPreview;
    }
  }

  const handleSubmit = () => {
    if (!isValid) return;

    if (useKemasan) {
      // Konversi ke basis per-pcs sebelum kirim: hargaBeliNum (per kemasan) dikali qtyNum dulu untuk gross line total,
      // baru dibagi total pcs — hargaBeliPerPiece sengaja tidak dibulatkan (basis internal).
      const totalPiecesToSend = Math.round(qtyNum * isiNum);
      const grossLineTotal = hargaBeliNum * qtyNum;
      const hargaBeliPerPiece = totalPiecesToSend > 0 ? grossLineTotal / totalPiecesToSend : hargaBeliNum;
      onSave(itemIndex, {
        itemName: itemName.trim(),
        kategori,
        qty: totalPiecesToSend,
        hargaBeli: hargaBeliPerPiece,
        diskon: hasDiskon ? diskonNum : null,
        markupPercent: markupNum,
        satuanKemasan: satuanKemasan.trim(),
        isiPerSatuan: isiNum,
        ocrChecked: true,
      });
    } else {
      onSave(itemIndex, {
        itemName: itemName.trim(),
        kategori,
        qty: qtyNum,
        hargaBeli: hargaBeliNum,
        diskon: hasDiskon ? diskonNum : null,
        markupPercent: markupNum,
        satuanKemasan: '',
        isiPerSatuan: 1,
        ocrChecked: true,
      });
    }
  };

  return (
    <>
      <p style={{ fontSize: '14px', color: '#8a8a8a', margin: 0 }}>
        {isNew ? 'Tambah item nota secara manual' : `Edit Item ${item.itemName}`}
      </p>

      <div>
        <p style={labelStyle}>Nama Produk</p>
        <input
          type="text"
          autoFocus={isNew}
          value={itemName}
          onChange={(e) => setItemName(e.target.value)}
          style={fieldStyle}
        />
      </div>

      <div>
        <p style={labelStyle}>Kategori Produk</p>
        <CategorySelect
          value={kategori}
          onChange={setKategori}
          options={PRODUCT_CATEGORIES}
          placeholder="-- Pilih Kategori --"
          ariaLabel="Kategori produk"
        />
      </div>

      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          fontSize: '13px',
          fontWeight: 600,
          color: '#4D4D4D',
          cursor: 'pointer',
        }}
      >
        <input
          type="checkbox"
          checked={useKemasan}
          onChange={(e) => setUseKemasan(e.target.checked)}
        />
        Item ini dari kemasan (Box/Karton/Lusin, dll), bukan pcs lepas
      </label>

      {useKemasan && (
        <div style={{ background: '#FFF5F7', borderRadius: '10px', padding: '12px' }}>
          <p style={sectionLabelStyle}>Info Kemasan</p>
          <div style={{ display: 'flex', gap: '12px' }}>
            <div style={{ flex: 1 }}>
              <p style={labelStyle}>Satuan Kemasan</p>
              <input
                type="text"
                placeholder="cth. Box"
                value={satuanKemasan}
                onChange={(e) => setSatuanKemasan(onlyLetters(e.target.value))}
                style={fieldStyle}
              />
            </div>
            <div style={{ flex: 1 }}>
              <p style={labelStyle}>Isi per {satuanKemasan.trim() || 'Kemasan'} (Pcs)</p>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder="cth. 12"
                value={isiPerSatuan}
                onChange={(e) => setIsiPerSatuan(sanitizeIntegerInput(e.target.value, 5))}
                style={isiError ? errorFieldStyle : fieldStyle}
              />
              {isiError && <p style={errorTextStyle}>{isiError}</p>}
            </div>
          </div>
          {kemasanReady && !qtyError && qtyNum > 0 && (
            <p style={{ ...helperTextStyle, margin: '8px 0 0', fontWeight: 600, color: '#B0708A' }}>
              = {round(totalPieces)} Pcs total ({qtyForLabel} {satuanKemasan.trim()} × {isiPerSatuan} Pcs)
            </p>
          )}
        </div>
      )}

      <div style={{ display: 'flex', gap: '12px' }}>
        <div style={{ flex: 1 }}>
          <p style={labelStyle}>{useKemasan ? `Kuantitas (${satuanKemasan.trim() || 'kemasan'})` : 'Kuantitas'}</p>
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            value={qty}
            onChange={(e) => setQty(sanitizeIntegerInput(e.target.value, 5))}
            style={qtyError ? errorFieldStyle : fieldStyle}
          />
          {qtyError && <p style={errorTextStyle}>{qtyError}</p>}
        </div>
        <div style={{ flex: 1 }}>
          <p style={labelStyle}>Margin (%)</p>
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            value={markupPercent}
            onChange={(e) => setMarkupPercent(sanitizeIntegerInput(e.target.value, 4))}
            style={marginError ? errorFieldStyle : fieldStyle}
          />
          {marginError && <p style={errorTextStyle}>{marginError}</p>}
        </div>
      </div>

      <div>
        <p style={labelStyle}>{hargaBeliLabel}</p>
        <input
          type="text"
          inputMode="decimal"
          placeholder="cth. 2.845,46"
          value={hargaBeli}
          onChange={(e) => setHargaBeli(sanitizeIndoNumberInput(e.target.value))}
          style={hargaBeliError ? errorFieldStyle : fieldStyle}
        />
        {hargaBeliError ? (
          <p style={errorTextStyle}>{hargaBeliError}</p>
        ) : (
          !kemasanReady && (
            <p style={helperTextStyle}>
              Isi sesuai kolom HARGA pada baris item ini di nota fisik, bukan harga per pcs (maks. Rp 1.000.000).
            </p>
          )
        )}
      </div>

      <div>
        <p style={labelStyle}>{diskonLabel}</p>
        <input
          type="text"
          inputMode="decimal"
          placeholder="cth. 2.845,46"
          value={diskon}
          onChange={(e) => setDiskon(sanitizeIndoNumberInput(e.target.value))}
          style={diskonError ? errorFieldStyle : fieldStyle}
        />
        {diskonError && <p style={errorTextStyle}>{diskonError}</p>}
      </div>

      {hargaBeliSatuanPreview !== null && (
        <div
          style={{
            background: '#FFF5F7',
            border: '1px solid #F7D6DD',
            borderRadius: '10px',
            padding: '10px 12px',
            fontSize: '13px',
            color: '#4D4D4D',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            overflowWrap: 'anywhere',
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <div>
              <div style={{ fontSize: '11px', color: '#8a8a8a', marginBottom: '2px' }}>Harga Beli / pcs</div>
              <strong style={{ fontSize: '14px', color: '#333333' }}>
                {formatRupiah(hargaBeliSatuanPreview)}
              </strong>
            </div>
            <div>
              <div style={{ fontSize: '11px', color: '#8a8a8a', marginBottom: '2px' }}>Harga Jual / pcs</div>
              <strong style={{ fontSize: '14px', color: '#993556' }}>
                {hargaJualSatuanPreview !== null ? formatRupiah(hargaJualSatuanPreview) : '-'}
              </strong>
            </div>
          </div>
          <span style={{ fontSize: '11px', color: '#8a8a8a' }}>
            {labaSatuanPreview !== null
              ? `Perkiraan laba: ${formatRupiah(labaSatuanPreview)} / pcs${kemasanReady ? ' · Angka per pcs ini yang masuk ke tabel Verifikasi.' : ''}`
              : 'Isi Margin (%) yang valid untuk melihat perkiraan harga jual.'}
          </span>
        </div>
      )}

      <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
        <button className="btn-animated btn-secondary" onClick={onClose} disabled={isSaving}>
          Batal
        </button>
        <button
          className="btn-animated btn-primary"
          onClick={handleSubmit}
          disabled={isSaving || !isValid}
        >
          {isSaving ? 'Menyimpan...' : 'Simpan'}
        </button>
      </div>
    </>
  );
}

export default function EditItemModal({ editingItem, onClose, onSave, isSaving }) {
  const isOpen = !!editingItem;
  const item = editingItem?.item ?? null;
  const itemIndex = editingItem?.index ?? null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={itemIndex === null ? 'Tambah Item' : 'Edit Item'}>
      {isOpen && (
        <EditItemForm
          key={itemIndex ?? 'new'}
          item={item}
          itemIndex={itemIndex}
          onClose={onClose}
          onSave={onSave}
          isSaving={isSaving}
        />
      )}
    </Modal>
  );
}
