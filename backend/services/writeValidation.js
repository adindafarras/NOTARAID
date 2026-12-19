// Memvalidasi nilai sebelum penulisan dokumen Firestore.
class WriteValidationError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

function assertObject(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new WriteValidationError(`${label} harus berupa objek.`);
  }
}

function assertNumber(value, label, { min = 0, max = Infinity } = {}) {
  const isNumeric = typeof value === "number" || (typeof value === "string" && value.trim() !== "");
  const number = isNumeric ? Number(value) : NaN;
  if (!Number.isFinite(number) || number < min || number > max) {
    const range = Number.isFinite(max) ? `antara ${min} dan ${max}` : `minimal ${min}`;
    throw new WriteValidationError(`${label} harus berupa angka ${range}.`);
  }
  return number;
}

function assertDate(value) {
  const date = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00.000Z`)
    : null;
  if (!date || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new WriteValidationError("Tanggal harus berupa tanggal kalender yang valid (YYYY-MM-DD).");
  }
}

function assertMonth(value) {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    throw new WriteValidationError("Periode harus berupa bulan kalender yang valid (YYYY-MM).");
  }
}

module.exports = { WriteValidationError, assertObject, assertNumber, assertDate, assertMonth };
