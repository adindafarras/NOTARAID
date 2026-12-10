// Util format angka Indonesia (titik ribuan, koma desimal) dan batasan input angka.
// Terhubung ke: pages/ScanNota/EditItemModal.jsx, NotaPreviewPanel.jsx, pages/DaftarProduk/EditProdukModal.jsx

export const INPUT_LIMITS = {
  MIN_PRICE: 1,
  MAX_PRICE: 1_000_000,
  MIN_QTY: 1,
  MAX_QTY: 1_000,
  MIN_ISI: 1,
  MAX_ISI: 1_000,
  MIN_STOK: 0,
  MAX_STOK: 1_000,
  MIN_MARGIN: 0,
  MAX_MARGIN: 100,
};

// Batasi input harga/diskon format Indonesia: hanya digit/titik/maks satu koma,
// tanpa titik/koma di awal, tanpa titik berurutan (..), maks 2 desimal & maks 9 digit bulat.
export function sanitizeIndoNumberInput(value) {
  let cleaned = String(value ?? '')
    .replace(/[^0-9.,]/g, '')
    .replace(/^[.,]+/, '');

  const firstComma = cleaned.indexOf(',');
  let intPart = firstComma !== -1 ? cleaned.slice(0, firstComma) : cleaned;
  let decPart = firstComma !== -1 ? cleaned.slice(firstComma + 1).replace(/[.,]/g, '') : '';

  intPart = intPart.replace(/\.{2,}/g, '.');

  let digitCount = 0;
  let cappedInt = '';
  for (const ch of intPart) {
    if (ch >= '0' && ch <= '9') {
      if (digitCount >= 9) break;
      digitCount += 1;
    }
    cappedInt += ch;
  }
  cappedInt = cappedInt.replace(/\.{2,}/g, '.');

  if (firstComma === -1) return cappedInt;
  if (!cappedInt) return '';
  return `${cappedInt},${decPart.slice(0, 2)}`;
}

// "2.845,46" -> 2845.46 ; "52.200" -> 52200 ; "" -> NaN
export function parseIndoNumber(value) {
  if (value === '' || value == null) return NaN;
  const normalized = String(value).replace(/\./g, '').replace(',', '.');
  if (!normalized || normalized === '.') return NaN;
  return Number(normalized);
}

// Kebalikan parseIndoNumber, dipakai pre-fill input saat modal edit dibuka.
export function formatIndoNumberForInput(num) {
  if (num === '' || num == null || Number.isNaN(Number(num))) return '';
  return Number(num).toLocaleString('id-ID', { maximumFractionDigits: 2 });
}

// Input bilangan bulat tanpa huruf/tanda, dibatasi jumlah digitnya.
export function sanitizeIntegerInput(value, maxDigits = 5) {
  return String(value ?? '').replace(/[^0-9]/g, '').slice(0, maxDigits);
}

// Input desimal sederhana (memakai koma, titik otomatis dinormalisasi ke koma) untuk Margin (%).
export function sanitizeDecimalInput(value, { maxIntDigits = 4, maxDecDigits = 2 } = {}) {
  let cleaned = String(value ?? '')
    .replace(/\./g, ',')
    .replace(/[^0-9,]/g, '')
    .replace(/^,+/, '');

  const firstComma = cleaned.indexOf(',');
  if (firstComma === -1) {
    return cleaned.slice(0, maxIntDigits);
  }
  const intPart = cleaned.slice(0, firstComma).slice(0, maxIntDigits);
  const decPart = cleaned.slice(firstComma + 1).replace(/,/g, '').slice(0, maxDecDigits);
  return `${intPart},${decPart}`;
}

export function parseDecimalInput(value) {
  if (value === '' || value == null) return NaN;
  const normalized = String(value).replace(',', '.');
  if (!normalized || normalized === '.') return NaN;
  return Number(normalized);
}
