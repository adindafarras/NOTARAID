// Util format angka Indonesia (titik ribuan, koma desimal) untuk input Harga Beli/Diskon. Terhubung ke: pages/ScanNota/EditItemModal.jsx
// Batasi karakter input ke digit/titik/maks satu koma.
export function sanitizeIndoNumberInput(value) {
  let cleaned = value.replace(/[^0-9.,]/g, '');
  const firstComma = cleaned.indexOf(',');
  if (firstComma !== -1) {
    cleaned = cleaned.slice(0, firstComma + 1) + cleaned.slice(firstComma + 1).replace(/,/g, '');
  }
  return cleaned;
}

// "2.845,46" -> 2845.46 ; "52.200" -> 52200 ; "" -> NaN
export function parseIndoNumber(value) {
  if (value === '' || value == null) return NaN;
  const normalized = String(value).replace(/\./g, '').replace(',', '.');
  return Number(normalized);
}

// Kebalikan parseIndoNumber, dipakai pre-fill input saat modal edit dibuka.
export function formatIndoNumberForInput(num) {
  if (num === '' || num == null || Number.isNaN(Number(num))) return '';
  return Number(num).toLocaleString('id-ID', { maximumFractionDigits: 2 });
}
