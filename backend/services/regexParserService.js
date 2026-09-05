// Parse teks mentah hasil OCR jadi data terstruktur (supplier, tanggal, item: nama/qty/harga/diskon).
// Multi-strategi karena format nota bervariasi (satu-baris vs dua-baris). Terhubung ke: controllers/ocrController.js
//
// Penentuan harga & diskon TIDAK lagi mengandalkan posisi token semata, tapi diverifikasi dengan
// aritmatika baris: cari kandidat harga yang memenuhi (harga x qty) == jumlah, atau yang selisihnya
// (harga x qty - jumlah) cocok dengan token diskon lain di baris yang sama. Cara ini otomatis menolak
// kode produk (tidak pernah memenuhi persamaan) dan tahan terhadap nota yang punya kolom tambahan
// (mis. SDN: Jumlah RP | Diskon | Diskon% | Total Rp).

// Pola angka uang KUAT: minimal ada kelompok 3 digit setelah pemisah ribuan.
// Dipakai untuk klasifikasi baris & menentukan "jumlah" (total baris) — sengaja ketat supaya
// kode produk tidak salah dikira nominal.
const MONEY_PATTERN = '\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d{1,2})?';

// Pola angka POLOS 3-7 digit (mis. "775", "800"). Hanya dipakai sebagai kandidat harga satuan di
// dalam buildItem, TIDAK untuk klasifikasi baris. Nota Depok Distribusindo menulis harga di bawah
// Rp1.000 tanpa pemisah ribuan, sehingga tanpa pola ini harganya luput terbaca.
const LOOSE_NUMBER_PATTERN = '\\b\\d{3,7}(?:[.,]\\d{1,2})?\\b';

const UNIT_WORDS =
  'PCS|PSC|PACK|PAK|BOX|BKS|DUS|KTK|KRT|BTL|SET|LSN|LUSIN|POUCH|RCG|RTG|ROLL|KOLI|KL|SCH|SAC|RENCENG';

// Kata kunci baris yang harus diabaikan (header kolom, alamat, total, dsb).
const NOISE_KEYWORDS = [
  'SUB TOTAL', 'SUBTOTAL', 'TOTAL', 'DIBAYAR', 'PPN', 'BANK', 'REKENING', 'NO. REK', 'NO.REK',
  'NPWP', 'FAKTUR', 'SHIPMENT', 'DISCOUNT', 'DISKON', 'QUANTITY', 'NAMA BARANG', 'KODE BARANG',
  'PEMBAYARAN', 'JATUH TEMPO', 'NOMOR', 'PELANGGAN', 'PEMBELI', 'ALAMAT', 'KIRIM KE',
  'TANGGAL', 'HELPER', 'DRIVER', 'MOBIL', 'SALES', 'WIRANIAGA', 'SEGMENT', 'AREA', 'CATATAN',
  'HARGA SUDAH', 'KLAIM', 'BILA LUNAS', 'MOHON', 'SELESAI', 'SEBELUM', 'PENGUKUHAN',
  'END OF DOCUMENT', 'POTONGAN', 'BAYAR', 'KASIR', 'CETAKAN', 'PENGANTAR', 'PUSAT', 'CABANG',
  'KECAMATAN', 'KELURAHAN', 'TOTAL QTY', 'DITERIMA', 'PENGIRIM', 'HAL :', 'REGY',
  'KELUHAN', 'TRADE PROMO', 'PINDAHAN', 'BERSAMBUNG', 'LEMBAR', 'RUPIAH', 'STEMPEL', 'PENJUAL',
  // Tambahan dari format Mega Artha / Sinarmas / Fastrata / Mitra Grosir / Balina.
  'AMOUNT PAID', 'PAYMENT', 'DISCREPANCY', 'TAXABLE', 'TAX ', 'PRINT TIME', 'TOTAL ITEMS',
  'JUMLAH RP', 'TOTAL KARTON', 'DPP', 'SPECIAL DISCOUNT', 'BONUS BARANG', 'NILAI SETELAH', 'DISCLAIMER',
  'SALESMAN', 'VEHICLE', 'COMMENTS', 'KEPADA', 'PENERIMA', 'MENYETUJUI', 'TELP', 'TELEPON',
  'KREDIT', 'NO. NOTA', 'NO.NOTA', 'TERIMAKASIH', 'TERIMA KASIH', 'PERUMAHAN',
  'PERHITUNGAN', 'PEMBULATAN', 'A/N', 'TRANSFER', 'ADDRESS', 'CUSTOMER', 'TOP ID',
];
// Catatan: kata kunci harus cukup spesifik. "SPECIAL" (dari "Special Discount RP" pada nota
// Sinarmas) sempat dipakai dan ternyata ikut membuang produk sah "K A Special 6,5gr" pada nota
// Toko Sukatani, sehingga dipersempit menjadi "SPECIAL DISCOUNT" di daftar di atas.

// Bersihkan noise OCR (garis tabel, simbol acak) sebelum diproses.
const cleanRawText = (rawText) =>
  rawText
    .replace(/[|│┃‖¦]/g, ' ')
    .replace(/[\[\]{}]/g, ' ')
    .replace(/[`~^_]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    // OCR struk termal kerap menyisipkan spasi setelah pemisah ribuan ("Rp 100. 000"), sehingga
    // satu nominal terpecah jadi dua angka dan gagal dikenali. Spasi tersebut dirapatkan kembali,
    // tetapi HANYA bila pemisah didahului digit — supaya penulisan seperti "Jl. 123" tidak ikut
    // tergabung menjadi "Jl.123".
    .replace(/(\d)([.,])\s+(?=\d{3}\b)/g, '$1$2')
    .replace(/\n{2,}/g, '\n')
    .trim();

// Ubah string angka gaya Indonesia/US jadi integer bersih (2.846->2846, 53,500.00->53500, dst).
function parseIndoNumber(raw) {
  if (raw === 0) return 0;
  if (!raw) return 0;
  let s = String(raw).replace(/rp/gi, '').replace(/[^0-9.,]/g, '').trim();
  if (!s) return 0;

  const hasComma = s.includes(',');
  const hasDot = s.includes('.');

  if (hasComma && hasDot) {
    const decimalSep = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
    const thousandSep = decimalSep === ',' ? '.' : ',';
    s = s.split(thousandSep).join('');
    s = s.split(decimalSep)[0];
  } else if (hasComma) {
    const parts = s.split(',');
    s = parts.length === 2 && parts[1].length === 2 ? parts[0] : parts.join('');
  } else if (hasDot) {
    const parts = s.split('.');
    s = parts.length === 2 && parts[1].length === 2 ? parts[0] : parts.join('');
  }

  return parseInt(s, 10) || 0;
}

// Ambil token uang KUAT (cocok MONEY_PATTERN) beserta posisinya.
function findMoneyTokens(text) {
  const re = new RegExp(MONEY_PATTERN, 'g');
  const tokens = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    tokens.push({ raw: m[0], index: m.index, value: parseIndoNumber(m[0]) });
  }
  return tokens;
}

// Kandidat harga = token kuat + bilangan polos 3-7 digit, kecuali yang diikuti tanda persen
// (kolom "Diskon%" pada nota Sinarmas berisi 12.00% dan bukan nominal rupiah).
function findPriceCandidates(text) {
  const re = new RegExp(`${MONEY_PATTERN}|${LOOSE_NUMBER_PATTERN}`, 'g');
  const tokens = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 3);
    if (/^\s*%/.test(after)) continue;
    const value = parseIndoNumber(m[0]);
    if (value > 0) tokens.push({ raw: m[0], index: m.index, value });
  }
  return tokens;
}

// True kalau baris mengandung kata noise (header/total/alamat).
function isNoiseLine(upperLine) {
  return NOISE_KEYWORDS.some((kw) => upperLine.includes(kw));
}

// True kalau nominal TERAKHIR pada baris bertanda minus. Nota Sinarmas menutup dokumen dengan
// baris rekap potongan ("PAKET SERKO SU -6,239") yang berbentuk mirip baris item; baris seperti
// ini harus dilewati. Diskon di tengah baris item (mis. "1.650 - 8.250 16.500") tetap aman
// karena yang diperiksa hanya token terakhir.
function endsWithNegativeMoney(text) {
  const tokens = findMoneyTokens(text);
  if (tokens.length === 0) return false;
  const last = tokens[tokens.length - 1];
  return /-\s*$/.test(text.slice(0, last.index));
}

// "Baris harga murni" (lanjutan baris nama di atasnya, format nota dua-baris): qty+satuan lalu angka uang, minim kata huruf lain.
function isPurePriceLine(line) {
  const startsWithQtyUnit =
    new RegExp(`^\\s*\\d{1,4}\\s*(?:${UNIT_WORDS})\\b`, 'i').test(line) ||
    /^\s*\d{1,4}\s+[xX]\s+(?:Rp|\d)/.test(line);

  // Struk kasir (Toko Sukatani) sering diawali artefak OCR — tanda hubung panjang, "+", titik,
  // atau huruf tunggal hasil salah baca angka — sehingga jangkar awal baris gagal dan barisnya
  // terbuang. Pola "X Rp" cukup khas menandai baris harga tanpa bergantung pada awalan baris.
  const berpolaKasir = /\b[xX]\s+Rp\b/i.test(line);

  if (!startsWithQtyUnit && !berpolaKasir) return false;
  if (findMoneyTokens(line).length === 0) return false;

  const alphaWords = (line.match(/[A-Za-z]{2,}/g) || []).filter(
    (w) => !new RegExp(`^(?:${UNIT_WORDS}|Rp|X)$`, 'i').test(w)
  );
  return alphaWords.length <= 1;
}

// Tentukan kuantitas dari baris harga: (1) angka+satuan, (2) pola kasir "n X Rp", (3) integer
// sebelum token uang pertama. Mengembalikan null bila ketiganya gagal, supaya pemanggil dapat
// membedakan "kuantitas memang 1" dari "kuantitas tidak terbaca" dan menerapkan pemulihan.
function detectQuantity(text) {
  let m = text.match(new RegExp(`\\b(\\d{1,4})\\s*(?:${UNIT_WORDS})\\b`, 'i'));
  if (m) return parseInt(m[1], 10) || 1;

  m = text.match(/\b(\d{1,4})\s+[xX]\s+(?:Rp|\d)/i);
  if (m) return parseInt(m[1], 10) || 1;

  const money = findMoneyTokens(text);
  if (money.length > 0) {
    const before = text.slice(0, money[0].index);
    const ints = before.match(/\b\d{1,4}\b/g);
    if (ints && ints.length) return parseInt(ints[ints.length - 1], 10) || 1;
  }
  return null;
}

// Bersihkan teks nama produk dari kode, kuantitas, satuan, dan angka sisa.
function cleanItemName(text) {
  let s = ` ${text} `;
  s = s.replace(new RegExp(`^\\s*\\d+\\s*(?:${UNIT_WORDS})\\b`, 'i'), ' ');
  s = s.replace(/^\s*\d+\s*[.)]\s*/, ' ');
  // Kode produk di awal baris (mis. "004081 CHUPA CHUPS...") — nota Mitra Grosir & Balina
  // menaruh kode barang sebagai kolom pertama, dan kode ini tidak boleh ikut jadi nama produk.
  s = s.replace(/^\s*\*?\d{3,8}\s+/, ' ');
  // Kode produk di tengah baris (mis. "10 PCS 61289 GIV HIJAB...") — semua kemunculan, bukan hanya yang pertama.
  s = s.replace(/\b\d{5,8}\b/g, ' ');
  const money = findMoneyTokens(s);
  if (money.length > 0) s = s.slice(0, s.indexOf(money[0].raw));
  s = s.replace(/>>/g, ' ');
  s = s.replace(new RegExp(`\\b\\d+\\s*(?:${UNIT_WORDS}|X)\\b`, 'ig'), ' ');
  s = s.replace(/\s+\d+(?:[.,]\d+)?\s*$/, ' ');
  s = s.replace(/[^\wÀ-ÿ()./%&\- ]/g, ' ').replace(/\s+/g, ' ').trim();
  return s;
}

// Tentukan harga kotor per satuan & diskon baris lewat verifikasi aritmatika.
// Urutan strategi: (1) hasil kali persis sama dengan jumlah -> tanpa diskon,
// (2) selisihnya cocok dengan token lain di baris -> diskon eksplisit,
// (3) fallback: token kuat pertama sebagai harga kotor, diskon disimpulkan dari selisih.
function resolvePriceAndDiscount(priceText, qty, jumlah, jumlahIndex, strictTokens) {
  const candidates = findPriceCandidates(priceText).filter((t) => t.index < jumlahIndex);

  for (const c of candidates) {
    if (c.value * qty === jumlah) return { hargaKotor: c.value, diskon: null };
  }

  for (const c of candidates) {
    const selisih = c.value * qty - jumlah;
    if (selisih > 0 && candidates.some((o) => o.index > c.index && o.value === selisih)) {
      return { hargaKotor: c.value, diskon: selisih };
    }
  }

  // Hanya ada satu nominal di baris -> nominal itu adalah total baris, harga satuan diturunkan darinya.
  if (strictTokens.length === 1) {
    return { hargaKotor: qty > 0 ? jumlah / qty : jumlah, diskon: null };
  }

  const hargaKotor = strictTokens[0].value;
  const implisit = Math.max(0, hargaKotor * qty - jumlah);

  // Diskon yang melebihi total barisnya sendiri hampir pasti salah baca (susunan kolom nota tidak
  // seperti dugaan, mis. kolom kuantitas "0.1.0" pada nota Sinarmas). Lebih aman menurunkan harga
  // satuan dari total baris — angka totalnya tetap benar dan sisanya tinggal dikoreksi pengguna.
  if (implisit > jumlah) {
    return { hargaKotor: qty > 0 ? jumlah / qty : jumlah, diskon: null };
  }

  return { hargaKotor, diskon: implisit > 0 ? implisit : null };
}

// Bangun satu objek item dari sumber nama + teks yang memuat harga. null kalau tidak ada harga valid.
function buildItem(nameSource, priceText, no) {
  const strict = findMoneyTokens(priceText);
  if (strict.length === 0) return null;

  const qtyTerbaca = detectQuantity(priceText);
  let qty = qtyTerbaca ?? 1;

  const last = strict[strict.length - 1];
  const jumlah = last.value;
  if (jumlah <= 0) return null;

  // Pemulihan kuantitas: pada struk kasir, angka kuantitas kerap salah dibaca OCR menjadi huruf
  // atau simbol ("Hh X Rp 4.000 Rp 20.000", seharusnya "5 X"). Bila jumlah baris habis dibagi
  // nominal pertama, kuantitas dapat dipulihkan dari hasil pembagian tersebut.
  if (qtyTerbaca === null && strict.length >= 2) {
    const pertama = strict[0].value;
    const hasilBagi = pertama > 0 ? jumlah / pertama : 0;
    if (Number.isInteger(hasilBagi) && hasilBagi > 1 && hasilBagi <= 9999) qty = hasilBagi;
  }

  const { hargaKotor, diskon } = resolvePriceAndDiscount(priceText, qty, jumlah, last.index, strict);
  if (!hargaKotor || hargaKotor <= 0) return null;

  const itemName = cleanItemName(nameSource) || 'Produk Tidak Terbaca';

  return {
    no,
    itemCode: '',
    itemName,
    quantityRaw: String(qty),
    quantity: qty,
    hargaBeliSatuan: hargaKotor, // KOTOR (sebelum diskon); net dihitung nanti di createItemSchema
    diskon,
  };
}

// CORE FUNCTION: parse rawText jadi { supplierName, date, status, items }.
function parseRawText(rawTextOriginal) {
  const rawText = cleanRawText(rawTextOriginal || '');
  const lines = rawText.split('\n');

  // 1. Nama Supplier
  let supplierName = 'Supplier Tidak Diketahui';
  const supplierMatch = rawText.match(/(PT\.?|CV\.?|UD\.?|TOKO)\s+([A-Za-z0-9 .&'\-]{2,40})/);
  if (supplierMatch) {
    supplierName = supplierMatch[0].replace(/\s+/g, ' ').trim().toUpperCase();
  } else {
    const firstText = lines.find((l) => (l.match(/[A-Za-z]/g) || []).length >= 5);
    if (firstText) supplierName = firstText.trim().toUpperCase();
  }

  // 2. Tanggal Transaksi. Kata kunci diperluas ke "tgl"/"date" karena tiap penerbit nota memakai
  // istilah berbeda (Sinarmas: "TGL Faktur", Mega Artha: "Date"), lalu fallback tanggal pertama.
  let date = new Date().toISOString().split('T')[0];
  const dateNear = rawText.match(
    /(?:tanggal|tgl|date)[^\d]{0,12}(\d{2}[.\-/]\d{2}[.\-/]\d{4}|\d{4}[.\-/]\d{2}[.\-/]\d{2})/i
  );
  const dateAny = rawText.match(/(\d{2}[.\-/]\d{2}[.\-/]\d{4}|\d{4}[.\-/]\d{2}[.\-/]\d{2})/);
  const chosen = (dateNear && dateNear[1]) || (dateAny && dateAny[1]);
  if (chosen) {
    const norm = chosen.replace(/[.\/]/g, '-');
    const parts = norm.split('-');
    date = parts[0].length === 2 ? `${parts[2]}-${parts[1]}-${parts[0]}` : norm;
  }

  // 3. Deteksi Item (multi-strategi, baris demi baris)
  const items = [];
  let counter = 1;
  let pendingName = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const upper = line.toUpperCase();
    if (isNoiseLine(upper) || endsWithNegativeMoney(line)) { pendingName = null; continue; }

    const money = findMoneyTokens(line);
    const hasName = (line.match(/[A-Za-z]{3,}/g) || []).length >= 1;
    const hasCode = /(^|\s)\d{5,8}(\s|$)/.test(line);

    if (isPurePriceLine(line)) {
      const item = buildItem(pendingName || line, line, counter);
      if (item) { items.push(item); counter++; }
      pendingName = null;
    } else if (money.length > 0 && (hasName || hasCode)) {
      const item = buildItem(line, line, counter);
      if (item) { items.push(item); counter++; }
      pendingName = null;
    } else if (hasName) {
      pendingName = line;
    } else {
      pendingName = null;
    }
  }

  return {
    supplierName,
    date,
    status: 'Pending',
    items,
  };
}

// Struktur kosong default saat OCR gagal / tidak ada teks terdeteksi.
const getEmptyParsedData = () => ({
  supplierName: '',
  date: new Date().toISOString().split('T')[0],
  status: 'Pending',
  items: [],
});

module.exports = {
  parseRawText,
  getEmptyParsedData,
  parseIndoNumber,
};
