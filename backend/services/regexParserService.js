// Parse teks mentah hasil OCR jadi data terstruktur (supplier, tanggal, item: nama/qty/harga/diskon).
// Multi-strategi karena format nota bervariasi (satu-baris vs dua-baris). Terhubung ke: controllers/ocrController.js
//
// Penentuan harga & diskon TIDAK lagi mengandalkan posisi token semata, tapi diverifikasi dengan
// aritmatika baris: cari kandidat harga yang memenuhi (harga x qty) == jumlah, atau yang selisihnya
// (harga x qty - jumlah) cocok dengan token diskon lain di baris yang sama. Cara ini otomatis menolak
// kode produk (tidak pernah memenuhi persamaan) dan tahan terhadap nota yang punya kolom tambahan
// (mis. SDN: Jumlah RP | Diskon | Diskon% | Total Rp).

// Pola angka uang KUAT: minimal ada kelompok 3 digit setelah pemisah ribuan.
// Pakai batas digit (?<!\d)...(?!\d) supaya angka di tengah Nomor PO / kode panjang
// (mis. "26123134531.110350632") tidak terpotong dan salah dikira nominal ("531.110").
const MONEY_PATTERN = '(?<!\\d)\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d{1,2})?(?!\\d)';

// Pola angka POLOS 3-7 digit (mis. "775", "800"). Hanya dipakai sebagai kandidat harga satuan di
// dalam buildItem, TIDAK untuk klasifikasi baris. Nota Depok Distribusindo menulis harga di bawah
// Rp1.000 tanpa pemisah ribuan, sehingga tanpa pola ini harganya luput terbaca.
const LOOSE_NUMBER_PATTERN = '\\b\\d{3,7}(?:[.,]\\d{1,2})?\\b';

const UNIT_WORDS =
  'PCS|PSC|PACK|PAK|BOX|BKS|DUS|KTK|KRT|BTL|SET|LSN|LUSIN|POUCH|RCG|RTG|ROLL|KOLI|KL|SCH|SAC|RENCENG|KTN|KARTON|SLOP|BAL|BALL|RENTENG|GALON|GLN|BOTOL|STRIP|TUBE|KALENG|KLG|SACHET|BUNGKUS|KTG';

const KEMASAN_UNIT_MAP = {
  BOX: 'Box',
  RTG: 'Rtg',
  RCG: 'Rtg',
  RENCENG: 'Renceng',
  RENTENG: 'Renteng',
  DUS: 'Dus',
  KTK: 'Ktk',
  KRT: 'Krt',
  KTN: 'Karton',
  KARTON: 'Karton',
  PACK: 'Pack',
  PAK: 'Pak',
  LSN: 'Lusin',
  LUSIN: 'Lusin',
  SLOP: 'Slop',
  BAL: 'Bal',
  BALL: 'Bal',
  KOLI: 'Koli',
};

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
  // Tambahan dari temuan PaddleOCR (Depok, Sinarmas, Fastrata, Mega Artha).
  'CASH', 'TUNAI', 'DEKAT TOKO', 'SURAT PENGANTAR', 'QUANTITY BARANG', 'KODE BATCH',
  'NO.SHIPMENT', 'SALES ORDER', 'CARA BAYAR', 'TGL JTEMPO', 'JTEMPO', 'KEPADA YTH',
  'KODE NAMA BARANG', 'TOTAL DI SCOUNT', 'DI SCOUNT', 'TOTAAA',
  // Tambahan struk kasir termal POS.
  'LUNAS', 'KEMBALI', 'KEMBALIAN', 'MEJA:', 'SALDO POIN',
  // Tambahan Proforma / Surat Jalan.
  'PROFORMA', 'SURAT JALAN', 'DIKIRIM OLEH', 'FREIGHT ORDER', 'NOMOR PO', 'NO ORDER',
  'TOTAL PENJUALAN', 'CREDIT MEMO', 'TOTAL STLH POT', 'RETUR', 'TOTAL YANG DIBAYAR', 'NOTES',
  // Tambahan nota bilingual Mandarin/Indonesia (Bukti Pengeluaran).
  'BUKTI PENGELUARAN', 'WAKTU PESANAN', 'DICETAK OLEH', 'KURIR', 'GUDANG',
  'OMZET', 'PRODUK GRATIS', 'NAMA PRODUK', 'HARGA SATUAN',
];
// Catatan: kata kunci harus cukup spesifik. "SPECIAL" (dari "Special Discount RP" pada nota
// Sinarmas) sempat dipakai dan ternyata ikut membuang produk sah "K A Special 6,5gr" pada nota
// Toko Sukatani, sehingga dipersempit menjadi "SPECIAL DISCOUNT" di daftar di atas.

// Bersihkan noise OCR (karakter Mandarin/CJK, garis tabel, simbol acak) sebelum diproses.
const cleanRawText = (rawText) =>
  rawText
    .replace(/\uff08/g, '(')
    .replace(/\uff09/g, ')')
    .replace(/\uff1a/g, ':')
    .replace(/\uff0c/g, ',')
    .replace(/\uff0f/g, '/')
    .replace(/[\u2e80-\u2eff\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g, ' ')
    .replace(/\u00d7/g, 'x')
    .replace(/[✓✔√]/g, ' ')
    .replace(/[|│┃‖¦]/g, ' ')
    .replace(/[\[\]{}]/g, ' ')
    .replace(/[`~^_]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/^[ \t]*\/+[ \t]*/gm, '')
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

// Tutupi token tanggal dengan spasi berpanjang sama agar tidak salah terbaca sebagai nominal rupiah.
function maskDateTokens(text) {
  return String(text || '')
    .replace(/\b(?:19|20)\d{2}[.\-/]\d{1,2}[.\-/]\d{1,2}\b/g, (m) => ' '.repeat(m.length))
    .replace(/\b\d{1,2}[.\-/]\d{1,2}[.\-/](?:19|20)\d{2}\b/g, (m) => ' '.repeat(m.length));
}

// True untuk angka persen yang tanda "%" di ujungnya salah terbaca OCR menjadi "8" (mis. "12.00%" -> "12.008").
function isMisreadPercentToken(raw) {
  const m = String(raw).match(/^(\d{1,3})\.008$/);
  return m ? Number(m[1]) <= 100 : false;
}

// Ambil token uang KUAT (cocok MONEY_PATTERN) beserta posisinya.
function findMoneyTokens(text) {
  const masked = maskDateTokens(text);
  const re = new RegExp(MONEY_PATTERN, 'g');
  const tokens = [];
  let m;
  while ((m = re.exec(masked)) !== null) {
    tokens.push({ raw: m[0], index: m.index, value: parseIndoNumber(m[0]) });
  }
  if (tokens.length >= 2) {
    const nonPercent = tokens.filter((t) => !isMisreadPercentToken(t.raw));
    if (nonPercent.length > 0) return nonPercent;
  }
  return tokens;
}

// Kandidat harga = token kuat + bilangan polos 3-7 digit, kecuali yang diikuti tanda persen
// (kolom "Diskon%" pada nota Sinarmas berisi 12.00% dan bukan nominal rupiah).
function findPriceCandidates(text) {
  const masked = maskDateTokens(text);
  const re = new RegExp(`${MONEY_PATTERN}|${LOOSE_NUMBER_PATTERN}`, 'g');
  const tokens = [];
  let m;
  while ((m = re.exec(masked)) !== null) {
    if (isMisreadPercentToken(m[0])) continue;
    const after = masked.slice(m.index + m[0].length, m.index + m[0].length + 3);
    if (/^\s*%/.test(after)) continue;
    const value = parseIndoNumber(m[0]);
    if (value > 0) tokens.push({ raw: m[0], index: m.index, value });
  }
  return tokens;
}

// True kalau baris mengandung kata noise (header/total/alamat).
function isNoiseLine(upperLine) {
  return (
    NOISE_KEYWORDS.some((kw) => upperLine.includes(kw)) ||
    /^(?:KODE\s+|QUANTITY\s+)?BARANG\b/i.test(upperLine) ||
    /TOTA[LA]{2,}/i.test(upperLine)
  );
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

function isQtyUnitOnlyLine(line) {
  return (
    new RegExp(`^\\s*\\d{1,4}\\s*(?:${UNIT_WORDS})(?:\\s+[A-Za-z/]{1,2})?\\s*$`, 'i').test(line) &&
    findMoneyTokens(line).length === 0
  );
}

// "Baris harga murni" (lanjutan baris nama di atasnya, format nota dua-baris): qty+satuan lalu angka uang, minim kata huruf lain.
function isPurePriceLine(line) {
  const unitBoundary = '(?:\\b|[xX*]|[vVJ/](?=\\s+\\d))';
  const startsWithQtyUnit =
    new RegExp(`^\\s*\\d{1,4}\\s*(?:${UNIT_WORDS})${unitBoundary}`, 'i').test(line) ||
    new RegExp(`^\\s*(?:[A-Za-z~\\-+.,*]{1,2}\\s+)?(?:${UNIT_WORDS})\\s*[xX*]\\s*(?:Rp|IDR|\\d)`, 'i').test(line) ||
    /^\s*\d{1,4}\s*[xX*@]\s*(?:Rp\.?\s*)?\d/i.test(line) ||
    /^\s*(?:Rp\.?\s*)?\d{1,3}(?:[.,]\d{3})+\s*[xX*]\s*\d{1,4}\b/i.test(line);

  // Struk kasir (Toko Sukatani / Mitra Grosir) sering diawali artefak OCR atau simbol "="/"x".
  const berpolaKasir = /\b[xX*]\s*Rp(?:\.|\s|\d)|=\s*Rp(?:\.|\s|\d)/i.test(line);

  if (!startsWithQtyUnit && !berpolaKasir) return false;
  if (findMoneyTokens(line).length === 0) return false;

  const startsWithUnitPattern = new RegExp(`^\\s*\\d{1,4}\\s*(?:${UNIT_WORDS})`, 'i').test(line);
  const alphaWords = (line.match(/[A-Za-z]{2,}/g) || []).filter((w) => {
    if (new RegExp(`^(?:${UNIT_WORDS})[xXvVJ]?$|^(?:Rp|IDR|X)$`, 'i').test(w)) return false;
    if (startsWithUnitPattern && w.length <= 2) return false;
    return true;
  });
  return alphaWords.length <= 1;
}

// Tentukan kuantitas dari baris harga: (1) angka+satuan, (2) pola kasir "n X Rp" atau "n x harga",
// (3) integer sebelum token uang pertama (setelah membuang ukuran/berat kemasan).
function detectQuantity(text) {
  let m = text.match(
    new RegExp(`\\b(\\d{1,4})\\s*(?:${UNIT_WORDS})(?:\\b|[xX*]|[vVJ/](?=\\s+\\d))`, 'i')
  );
  if (m) return parseInt(m[1], 10) || 1;

  m =
    text.match(/\b(\d{1,4})\s*[xX*@]\s*Rp(?:\.|\s|\d)/i) ||
    text.match(/\b(\d{1,4})\s*[xX*@]\s*(?:\d{1,3}(?:[.,]\d{3})+)(?!\s*(?:ML|GR|G|KG|L|LTR|CM|MM|S)\b)/i) ||
    text.match(/^\s*(\d{1,4})\s*[xX*@]\s*\d+(?!\s*[a-zA-Z])/i) ||
    text.match(/(?:Rp\.?\s*)?\d{1,3}(?:[.,]\d{3})+\s*[xX*]\s*(\d{1,4})\b(?!\s*(?:ML|GR|G|KG|L|LTR|CM|MM|S)\b)/i) ||
    text.match(/\b(\d{1,4})\s+[xX*@]\s+\d+(?!\s*(?:ML|GR|G|KG|L|LTR|CM|MM|S)\b)/i);
  if (m) return parseInt(m[1], 10) || 1;

  const money = findMoneyTokens(text);
  if (money.length > 0) {
    let before = maskDateTokens(text).slice(0, money[0].index);
    // Hapus isi kurung, dimensi/kemasan, desimal ukuran, dan berat/volume agar tidak dikira qty.
    before = before
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\b\d+\s*[xX]\s*\d+(?:[a-zA-Z]+)?\b/g, ' ')
      .replace(/\b\d+[.,]\d+\s*[a-zA-Z]*\b/g, ' ')
      .replace(/\b\d+\s*(?:ML|GR|G|KG|L|LTR|CM|MM|S)\b/gi, ' ')
      .replace(/\bISI\s+\d+\b/gi, ' ');
    const ints = before.match(/\b\d{1,4}\b/g);
    if (ints && ints.length) return parseInt(ints[ints.length - 1], 10) || 1;
  }
  return null;
}

// True jika nama produk hasil pembersihan kosong atau hanya berisi sisa kata satuan/mata uang.
function isMeaninglessItemName(name) {
  if (!name || name === 'Produk Tidak Terbaca') return true;
  const alphaOnly = name.replace(/[^A-Za-z]/g, '');
  if (alphaOnly.length < 2) return true;
  const stripped = name
    .replace(new RegExp(`\\b(?:${UNIT_WORDS})[xX]?\\b`, 'ig'), ' ')
    .replace(/\b(?:Rp|IDR|X)\b/ig, ' ')
    .replace(/[^A-Za-z]/g, '');
  return stripped.length < 2;
}

// Deteksi satuan kemasan dari baris harga (mis. "1 BOX", "2 RTG", termasuk bila ada artefak centang menempel).
function detectKemasanUnit(priceText) {
  const m = String(priceText || '').match(
    new RegExp(`\\b\\d{1,4}\\s*(${UNIT_WORDS})(?=\\b|[xX*]|[vVJ/](?:\\s+\\d|$))`, 'i')
  );
  if (!m) return '';
  return KEMASAN_UNIT_MAP[m[1].toUpperCase()] || '';
}

// Ekstrak angka "isi X PCS" dari nama produk (mendukung typo OCR seperti lsi/1si/is1 atau tanpa spasi).
function extractIsiPerSatuan(nameSource) {
  const m = String(nameSource || '').match(
    /(?:\(\s*)?(?:isi|lsi|1si|is1)\s*[:.]?\s*(\d{1,4})\s*(?:P\s*C\s*S|P\s*S\s*C|PC)\b\s*\)?/i
  );
  if (!m) return 1;
  const val = parseInt(m[1], 10);
  return Number.isInteger(val) && val > 1 ? val : 1;
}

function hasUnclosedParen(text) {
  let depth = 0;
  for (const ch of String(text || '')) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
  }
  return depth > 0;
}

function hasDanglingCloseParen(text) {
  let depth = 0;
  for (const ch of String(text || '')) {
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth < 0) return true;
    }
  }
  return false;
}

// Ambil potongan nama sebelum token uang/qty di ujung baris untuk penggabungan nama terpotong.
function extractRawNamePrefix(nameSource) {
  let s = String(nameSource || '').trim();
  const money = findMoneyTokens(s);
  if (money.length > 0) {
    s = s.slice(0, money[0].index).trim();
  }
  s = s.replace(new RegExp(`\\s+\\d{1,4}\\s*(?:${UNIT_WORDS})?\\s*$`, 'i'), '').trim();
  return s;
}

// Bersihkan teks nama produk dari kode, kuantitas, satuan, dan angka sisa.
function cleanItemName(text, { preferParenthesizedName = false } = {}) {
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
  s = s.replace(/\(\s*(?:isi|lsi|1si|is1)\s*[:.]?\s*(\d+)\s*(?:P\s*C\s*S|P\s*S\s*C|PC)\s*\)/gi, '(isi $1 PCS)');
  s = s.replace(/(?<!\()\b(?:isi|lsi|1si|is1)\s*[:.]?\s*(\d+)\s*(?:P\s*C\s*S|P\s*S\s*C|PC)\b(?!\))/gi, '(isi $1 PCS)');
  s = s.replace(/\bPCSS\s*EQ\d*\)?(?:\s+[A-Z])?\b/gi, ' ');
  s = s.replace(/\(\s*S\s*E\s*Q\s*\d*\s*\)?/gi, ' ');
  s = s.replace(/\bS\s*E\s*Q(?:\s*\d+)?\b\)?/gi, ' ');
  s = s.replace(/\(\s*(?:isi|lsi|1si|is1)\s+\d+\s+P\s*$/i, ' ');
  s = s.replace(/>>/g, ' ');
  s = s.replace(new RegExp(`(?<!\\bisi\\s)\\b\\d+\\s*(?:${UNIT_WORDS}|X)\\b`, 'ig'), ' ');
  s = s.replace(/\s+(?:rp\.?|idr|@|=|x)\s*$/i, ' ');
  s = s.replace(/\s+\d+(?:[.,]\d+)?\s*$/, ' ');
  s = s.replace(/\(\s*(?:isi|lsi|1si|is1)?\s*\)/gi, ' ');
  s = s.replace(/\(\s*(?:isi|lsi|1si|is1)(?:\s+\d+(?:\s+[A-Za-z]+)?)?\s*$/i, ' ');
  s = s.replace(/\b(?:isi|lsi|1si|is1)\s*$/i, ' ');
  s = s.replace(/\s*\(\s*$/g, ' ');
  s = s.replace(/\)\s+[A-Za-z]\s*$/, ')');
  s = s.replace(/[^\wÀ-ÿ()./%&\- ]/g, ' ').replace(/\s+/g, ' ').trim();

  if (preferParenthesizedName) {
    const parenMatches = [...s.matchAll(/\(([^()]+)\)/g)];
    const candidate = parenMatches.find((m) => {
      const inner = m[1].trim();
      return (
        !/^(?:isi|seq|\d)/i.test(inner) &&
        (inner.match(/[A-Za-z]/g) || []).length >= 3
      );
    });
    if (candidate) {
      return candidate[1].replace(/\s+/g, ' ').trim();
    }
    const openOnly = s.match(/\(([^()]+)$/);
    if (openOnly) {
      const inner = openOnly[1].trim();
      if (!/^(?:isi|seq|\d)/i.test(inner) && (inner.match(/[A-Za-z]/g) || []).length >= 3) {
        return inner.replace(/\s+/g, ' ').trim();
      }
    }
  }

  const wrapped = s.match(/^\(([^()]+)\)$/);
  if (wrapped && !/^(?:isi|seq)\b/i.test(wrapped[1].trim())) {
    return wrapped[1].trim();
  }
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

  // Hanya ada satu nominal di baris: jika didahului pola "qty x " atau diikuti kolom promo "0",
  // nominal tsb adalah harga satuan (bukan total baris yang perlu dibagi qty).
  if (strictTokens.length === 1) {
    const beforeSingle = priceText.slice(0, strictTokens[0].index);
    const afterSingle = priceText.slice(strictTokens[0].index + strictTokens[0].raw.length);
    const precededByQtyMultiply = new RegExp(
      `\\b\\d{1,4}\\s*(?:(?:${UNIT_WORDS})\\s*)?[xX*@]\\s*(?:Rp\\.?\\s*)?$`,
      'i'
    ).test(beforeSingle);
    const followedByZeroColumn = /^\s+0(?:\s|$)/.test(afterSingle);
    if (precededByQtyMultiply || followedByZeroColumn) {
      return { hargaKotor: jumlah, diskon: null };
    }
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

  const hasZeroPromoColumn = /^\s+0(?:\s|$)/.test(
    priceText.slice(strictTokens[0].index + strictTokens[0].raw.length, jumlahIndex)
  );
  if (implisit > 0 && implisit <= qty && hasZeroPromoColumn) {
    return { hargaKotor, diskon: null };
  }

  return { hargaKotor, diskon: implisit > 0 ? implisit : null };
}

// Bangun satu objek item dari sumber nama + teks yang memuat harga. null kalau tidak ada harga valid.
function buildItem(nameSource, priceText, no, { preferParenthesizedName = false } = {}) {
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

  const cleanedName = cleanItemName(nameSource, { preferParenthesizedName });
  const itemName = isMeaninglessItemName(cleanedName) ? 'Produk Tidak Terbaca' : cleanedName;
  const detectedUnit = detectKemasanUnit(priceText);
  const detectedIsi = extractIsiPerSatuan(nameSource);
  const hasKemasan = Boolean(detectedUnit) && detectedIsi > 1;

  return {
    no,
    itemCode: '',
    itemName,
    quantityRaw: String(qty),
    quantity: qty,
    hargaBeliSatuan: hargaKotor, // KOTOR (sebelum diskon); net dihitung nanti di createItemSchema
    diskon,
    satuanKemasan: hasKemasan ? detectedUnit : '',
    isiPerSatuan: hasKemasan ? detectedIsi : 1,
  };
}

const MONTH_NAME_MAP = {
  jan: '01', januari: '01', january: '01',
  feb: '02', februari: '02', february: '02',
  mar: '03', maret: '03', march: '03',
  apr: '04', april: '04',
  mei: '05', may: '05',
  jun: '06', juni: '06', june: '06',
  jul: '07', juli: '07', july: '07',
  agu: '08', agt: '08', agustus: '08', aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  okt: '10', oktober: '10', oct: '10', october: '10',
  nov: '11', november: '11',
  des: '12', desember: '12', dec: '12', december: '12',
};

function parseNumericDateCandidate(raw) {
  const parts = String(raw || '').replace(/[.\/]/g, '-').split('-');
  if (parts.length !== 3) return null;
  if (parts[0].length === 4) {
    const year = Number(parts[0]);
    const month = Number(parts[1]);
    const day = Number(parts[2]);
    if (year >= 2000 && year <= 2099 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return null;
  }
  const yearNum = parts[2].length === 2 ? Number(`20${parts[2]}`) : Number(parts[2]);
  const month = Number(parts[1]);
  const day = Number(parts[0]);
  if (yearNum >= 2000 && yearNum <= 2099 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
    return `${yearNum}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  return null;
}

// Ekstrak tanggal (YYYY-MM-DD) dari berbagai format nota distributor Indonesia & struk kasir.
function extractDate(rawText) {
  const numericPattern =
    '\\b(\\d{1,2}[.\\-/]\\d{1,2}[.\\-/](?:\\d{4}|\\d{2})|(?:19|20)\\d{2}[.\\-/]\\d{1,2}[.\\-/]\\d{1,2})\\b';
  const dateNear = rawText.match(new RegExp(`(?:tanggal|tgl|date)[^\\d]{0,12}${numericPattern}`, 'i'));
  if (dateNear) {
    const parsedNear = parseNumericDateCandidate(dateNear[1]);
    if (parsedNear) return parsedNear;
  }

  const allNumeric = new RegExp(numericPattern, 'g');
  let m;
  while ((m = allNumeric.exec(rawText)) !== null) {
    const parsedAny = parseNumericDateCandidate(m[1]);
    if (parsedAny) return parsedAny;
  }

  // Fallback nama bulan (mis. "03Des2026", "19 Jan 2026", "25 Sep. 2026", atau "22 Oktober 2025").
  const monthNames = Object.keys(MONTH_NAME_MAP).join('|');
  const namedMatch =
    rawText.match(
      new RegExp(`\\b(\\d{1,2})[\\s\\-./]*(${monthNames})[\\s\\-.,/]*((?:19|20)\\d{2})\\b`, 'i')
    ) ||
    rawText.match(
      new RegExp(`\\b(\\d{1,2})[\\s\\-./]+(${monthNames})[\\s\\-.,/]+(\\d{2,4})\\b`, 'i')
    );
  if (namedMatch) {
    const day = String(parseInt(namedMatch[1], 10)).padStart(2, '0');
    const month = MONTH_NAME_MAP[namedMatch[2].toLowerCase()];
    const year = namedMatch[3].length === 2 ? `20${namedMatch[3]}` : namedMatch[3];
    if (month) return `${year}-${month}-${day}`;
  }

  return new Date().toISOString().split('T')[0];
}

function normalizeConfidencePct(conf) {
  if (conf === null || conf === undefined || Number.isNaN(Number(conf))) return null;
  const num = Number(conf);
  const pct = num <= 1 ? num * 100 : num;
  return Math.round(pct * 10) / 10;
}

function combineLineConfidence(entries) {
  const vals = entries
    .map((e) => (e ? normalizeConfidencePct(e.confidence) : null))
    .filter((v) => v !== null);
  if (vals.length === 0) return null;
  const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
  return Math.round(avg * 10) / 10;
}

const ADDRESS_OR_BUYER_RE =
  /\b(ADDRESS|ALAMAT|JALAN|JL\.?|DEKAT|PERUMAHAN|KECAMATAN|KELURAHAN|KIRIM KE|PELANGGAN|CUSTOMER|QISTOMER|KIOS\s*NAD[IY]A?|NPWP|TELP|FAKS|NO\.?\s*NOTA|NO\.?\s*FAKTUR|PROFORMA|SURAT\s*JALAN|DIKIRIM\s*OLEH|FREIGHT\s*ORDER|NOMOR\s*PO|NO\.?\s*ORDER|JATUH\s*TEMPO|BUKTI\s*PENGELUARAN|WAKTU\s*PESANAN|DICETAK\s*OLEH|KURIR\b|GUDANG\b|SALES\b|DRIVER\b|HELPER\b|MOBIL\b|VEHICLE\b)/i;

function isAddressOrBuyerLine(upper) {
  return ADDRESS_OR_BUYER_RE.test(upper);
}

// Deteksi baris header kolom tabel (mis. "QTY HARGA PROMO JUMLAH", "Nama Produk Jumlah Harga satuan Omzet Produk gratis").
function isTableHeaderLine(upperLine) {
  if (/\bSATUAN\b/.test(upperLine) && /\bGRATIS\b/.test(upperLine)) return true;
  let matches = 0;
  if (/\b(?:QTY|QUANTITY)\b/.test(upperLine)) matches += 1;
  if (/\b(?:HARGA|HRG)\b/.test(upperLine)) matches += 1;
  if (/\b(?:JUMLAH|TOTAL\s*RP)\b/.test(upperLine)) matches += 1;
  if (/\bOMZET\b/.test(upperLine)) matches += 1;
  if (/\b(?:PROMO|DISKON|DISCOUNT|POTONGAN|PRODUK\s*GRATIS)\b/.test(upperLine)) matches += 1;
  if (/\b(?:NAMA\s*BARANG|NAMA\s*PRODUK|KODE\s*BARANG|PCODE)\b/.test(upperLine)) matches += 1;
  return matches >= 2;
}

// Hapus kata gibberish hasil halusinasi OCR (mis. "PASAAAASSSAANPA", "eeeel").
function cleanGibberishWords(text) {
  return text
    .split(/\s+/)
    .filter((w) => !/(.)\1{2,}/i.test(w))
    .join(' ')
    .trim();
}

// Deteksi nama supplier dari baris-baris header teratas (kecualikan baris alamat/pembeli/noise).
function extractSupplier(lines) {
  const topLines = lines
    .slice(0, 22)
    .filter((l) => !isAddressOrBuyerLine(l.toUpperCase()) && !isTableHeaderLine(l.toUpperCase()));
  const headerText = topLines.join('\n');

  const dotPrefixRe = /\b(PT|P7|CV|UD|PD|TB)\.[ \t]*([A-Za-z0-9 .&'\-]{2,40})/i;
  const spacePrefixRe = /\b(PT|P7|CV|UD|PD|TB|TOKO)[ \t]+([A-Za-z0-9 .&'\-]{2,40})/i;

  const match = headerText.match(dotPrefixRe) || headerText.match(spacePrefixRe);
  if (match) {
    let sup = match[0].replace(/\s+/g, ' ').trim().toUpperCase();
    sup = sup.replace(/^P7\b/, 'PT');
    sup = sup.replace(/^(PT|CV|UD|PD|TB)\.(?=[A-Z0-9])/, '$1. ');
    return sup;
  }

  // Format akhiran badan usaha (mis. "UJS-GARDA TRIMITRA UTAMA, PT", termasuk yang terbungkus 2 baris).
  for (let i = 0; i < topLines.length; i++) {
    const cur = topLines[i].trim();
    if (/,\s*(?:PT|CV|UD|PD|TB)\.?$/i.test(cur)) {
      const beforeComma = cur.split(',')[0].trim();
      if (i > 0 && beforeComma.length <= 8) {
        const prev = topLines[i - 1].trim();
        const prevUpper = prev.toUpperCase();
        if (
          prev &&
          !isNoiseLine(prevUpper) &&
          !/^[A-Z]{1,3}\d{3,5}[A-Z]{1,4}$/.test(prevUpper) &&
          /[A-Za-z]{3,}/.test(prev)
        ) {
          const glue = /[A-Z]$/.test(prev) && /^[A-Z]/.test(cur) && beforeComma.length <= 5 ? '' : ' ';
          return `${prev}${glue}${cur}`.replace(/\s+/g, ' ').trim().toUpperCase();
        }
      }
      return cur.replace(/\s+/g, ' ').trim().toUpperCase();
    }
  }

  for (const l of topLines) {
    const upper = l.toUpperCase();
    if (isNoiseLine(upper)) continue;
    const cleaned = cleanGibberishWords(l);
    const alpha = cleaned.replace(/[^A-Za-z]/g, '');
    const uniqueLetters = new Set(alpha.toUpperCase()).size;
    if (alpha.length >= 6 && uniqueLetters >= 4 && !/(.)\1{3,}/i.test(cleaned)) {
      return cleaned.toUpperCase();
    }
  }

  const firstText = lines.find(
    (l) => !isNoiseLine(l.toUpperCase()) && (l.match(/[A-Za-z]/g) || []).length >= 5
  );
  return firstText ? firstText.trim().toUpperCase() : 'Supplier Tidak Diketahui';
}

function isSupplierHeaderLine(line, supplierName) {
  const upper = String(line || '').trim().toUpperCase();
  if (!upper) return false;
  if (/^(?:PT|P7|CV|UD|PD|TB|TOKO)(?:\.|\s)/.test(upper)) return true;
  const sup = String(supplierName || '').trim().toUpperCase();
  return Boolean(sup && sup !== 'SUPPLIER TIDAK DIKETAHUI' && upper === sup);
}

function isHeaderMetaLine(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed) return false;
  if (/^(?:NO|DATE|TGL|TANGGAL|REF|INV|ORDER|ID|MEJA)\s*[:.#-]/i.test(trimmed)) return true;
  if (
    /\b\d{1,2}[.\-/]\d{1,2}[.\-/](?:\d{4}|\d{2})\b/.test(trimmed) ||
    /\b(?:19|20)\d{2}[.\-/]\d{1,2}[.\-/]\d{1,2}\b/.test(trimmed) ||
    /\b\d{1,2}:\d{2}(?::\d{2})?\b/.test(trimmed)
  ) {
    return true;
  }
  if (/^(?:\+62|0)\d[\d\s\-]{7,}$/.test(trimmed) || /^#\d+$/.test(trimmed)) return true;
  return false;
}

function isShortNameContinuation(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed || trimmed.length > 24) return false;
  if (/[:#]/.test(trimmed)) return false;
  return /[A-Za-z]/.test(trimmed) && !/^[-=_.*~+]+$/.test(trimmed);
}

// Pipeline inti bersama: dipakai parseRawText (string datar) maupun parseStructuredLines (PaddleOCR berkoordinat).
function parseLinesInternal(lineEntries, { includeConfidence = false } = {}) {
  const hasCjkInRaw = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(
    lineEntries.map((entry) => entry.text || '').join('\n')
  );
  const cleanedEntries = lineEntries
    .map((entry) => ({
      text: cleanRawText(entry.text || ''),
      confidence: entry.confidence ?? null,
    }))
    .filter((entry) => entry.text.length > 0);

  const lines = cleanedEntries.map((e) => e.text);
  const rawText = lines.join('\n');
  const isBilingualDoc =
    hasCjkInRaw ||
    /\b(?:BUKTI\s+PENGELUARAN|WAKTU\s+PESANAN|PRODUK\s+GRATIS|OMZET)\b/i.test(rawText);

  // 1. Nama Supplier
  const supplierName = extractSupplier(lines);

  // 2. Tanggal Transaksi
  const date = extractDate(rawText);

  // 3. Deteksi Item (multi-strategi, baris demi baris; mendukung nama produk terpotong 2-3 baris)
  const items = [];
  let counter = 1;
  let pendingEntries = [];
  let lastAddedItem = null;
  let lastAddedRawName = '';

  // Jika nota memiliki baris header kolom tabel (mis. "QTY HARGA PROMO JUMLAH"),
  // mulai ekstraksi item setelah baris tersebut agar metadata di atasnya tidak salah terbaca.
  const searchLimit = Math.max(1, Math.ceil(cleanedEntries.length * 0.6));
  let tableHeaderIdx = -1;
  for (let i = 0; i < searchLimit; i++) {
    if (isTableHeaderLine(cleanedEntries[i].text.toUpperCase())) {
      tableHeaderIdx = i;
      break;
    }
  }
  const itemEntries = tableHeaderIdx !== -1 ? cleanedEntries.slice(tableHeaderIdx + 1) : cleanedEntries;

  for (const entry of itemEntries) {
    const line = entry.text.trim();
    if (!line) continue;

    const upper = line.toUpperCase();
    if (isNoiseLine(upper) || endsWithNegativeMoney(line) || isTableHeaderLine(upper)) {
      pendingEntries = [];
      lastAddedItem = null;
      lastAddedRawName = '';
      continue;
    }

    const lastPendingText = pendingEntries.length > 0 ? pendingEntries[pendingEntries.length - 1].text : '';
    if (
      pendingEntries.length > 0 &&
      (/^[\s)\],.;:\-]+$/.test(line) ||
        /^\d{1,3}\)\s*$/.test(line) ||
        (/\bS\s*E\s*Q\b/i.test(lastPendingText) && /^\d{1,3}\)?\s*$/.test(line)))
    ) {
      continue;
    }

    const money = findMoneyTokens(line);
    if (/^\d{4,8}\b/.test(line) && money.length === 0 && !/[A-Za-z]{4,}/.test(line)) {
      pendingEntries = [];
      lastAddedItem = null;
      lastAddedRawName = '';
      continue;
    }

    // Lanjutan nama berkurung di bawah baris harga (mis. "香辣味锅巴 (Crispy Rice 20 1,700 34,000 0" lalu "Rasa Pedas)").
    if (
      money.length === 0 &&
      lastAddedItem &&
      hasUnclosedParen(lastAddedRawName) &&
      hasDanglingCloseParen(line)
    ) {
      lastAddedRawName = `${lastAddedRawName} ${line}`;
      const mergedName = cleanItemName(lastAddedRawName, { preferParenthesizedName: isBilingualDoc });
      if (!isMeaninglessItemName(mergedName)) {
        lastAddedItem.itemName = mergedName;
      }
      continue;
    }

    const hasName = (line.match(/[A-Za-z]{3,}/g) || []).length >= 1;
    const hasCode = /(^|\s)\d{5,8}(\s|$)/.test(line);

    if (isPurePriceLine(line)) {
      const nameSource =
        pendingEntries.length > 0 ? pendingEntries.map((e) => e.text).join(' ') : line;
      const item = buildItem(nameSource, line, counter, { preferParenthesizedName: isBilingualDoc });
      if (item) {
        if (includeConfidence) {
          item.ocrConfidence = combineLineConfidence([...pendingEntries, entry]);
        }
        items.push(item);
        counter++;
        lastAddedItem = item;
        lastAddedRawName = extractRawNamePrefix(nameSource);
      } else {
        lastAddedItem = null;
        lastAddedRawName = '';
      }
      pendingEntries = [];
    } else if (money.length > 0 && (hasName || hasCode)) {
      const pendingText = pendingEntries.map((e) => e.text).join(' ');
      const beforeMoney = line.slice(0, money[0].index);
      const closesPendingParen =
        pendingEntries.length > 0 &&
        hasUnclosedParen(pendingText) &&
        hasDanglingCloseParen(beforeMoney);
      const candidateName = cleanItemName(line, { preferParenthesizedName: isBilingualDoc });
      const usePending =
        closesPendingParen || (pendingEntries.length > 0 && isMeaninglessItemName(candidateName));
      const nameSource = closesPendingParen
        ? `${pendingText} ${line}`
        : usePending
          ? pendingText
          : line;
      const item = buildItem(nameSource, line, counter, { preferParenthesizedName: isBilingualDoc });
      if (item) {
        if (includeConfidence) {
          item.ocrConfidence = combineLineConfidence(
            usePending ? [...pendingEntries, entry] : [entry]
          );
        }
        items.push(item);
        counter++;
        lastAddedItem = item;
        lastAddedRawName = extractRawNamePrefix(nameSource);
      } else {
        lastAddedItem = null;
        lastAddedRawName = '';
      }
      pendingEntries = [];
    } else if (money.length > 0 && pendingEntries.length > 0) {
      // Pemulihan baris harga terpisah akibat lipatan kertas (qty+satuan di baris sebelumnya, atau nominal saja).
      const lastPending = pendingEntries[pendingEntries.length - 1];
      const qtyStub = isQtyUnitOnlyLine(lastPending.text) ? pendingEntries.pop() : null;
      if (qtyStub || money.length >= 2) {
        const nameSource =
          pendingEntries.length > 0 ? pendingEntries.map((e) => e.text).join(' ') : line;
        const priceText = qtyStub ? `${qtyStub.text} ${line}` : line;
        const item = buildItem(nameSource, priceText, counter, { preferParenthesizedName: isBilingualDoc });
        if (item) {
          if (includeConfidence) {
            item.ocrConfidence = combineLineConfidence([
              ...pendingEntries,
              ...(qtyStub ? [qtyStub] : []),
              entry,
            ]);
          }
          items.push(item);
          counter++;
          lastAddedItem = item;
          lastAddedRawName = extractRawNamePrefix(nameSource);
        } else {
          lastAddedItem = null;
          lastAddedRawName = '';
        }
      } else {
        lastAddedItem = null;
        lastAddedRawName = '';
      }
      pendingEntries = [];
    } else if (
      isAddressOrBuyerLine(upper) ||
      isSupplierHeaderLine(line, supplierName) ||
      isHeaderMetaLine(line)
    ) {
      pendingEntries = [];
      lastAddedItem = null;
      lastAddedRawName = '';
    } else if (hasName || (pendingEntries.length > 0 && isShortNameContinuation(line))) {
      pendingEntries.push(entry);
      if (pendingEntries.length > 3) pendingEntries.shift();
      lastAddedItem = null;
      lastAddedRawName = '';
    } else {
      pendingEntries = [];
      lastAddedItem = null;
      lastAddedRawName = '';
    }
  }

  const result = {
    supplierName,
    date,
    status: 'Pending',
    items,
  };

  if (includeConfidence) {
    const itemConfs = items.map((it) => it.ocrConfidence).filter((v) => v !== null);
    const lineConfs = cleanedEntries
      .map((e) => normalizeConfidencePct(e.confidence))
      .filter((v) => v !== null);
    const basis = itemConfs.length > 0 ? itemConfs : lineConfs;
    result.ocrConfidenceAvg =
      basis.length > 0
        ? Math.round((basis.reduce((s, v) => s + v, 0) / basis.length) * 10) / 10
        : null;
  }

  return result;
}

// CORE FUNCTION: parse rawText jadi { supplierName, date, status, items }.
function parseRawText(rawTextOriginal) {
  const rawText = cleanRawText(rawTextOriginal || '');
  const entries = rawText.split('\n').map((text) => ({ text, confidence: null }));
  return parseLinesInternal(entries, { includeConfidence: false });
}

// Parse baris terstruktur hasil rekonstruksi koordinat PaddleOCR: [{ text, confidence }].
function parseStructuredLines(structuredLines = []) {
  return parseLinesInternal(structuredLines, { includeConfidence: true });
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
  parseStructuredLines,
  getEmptyParsedData,
  parseIndoNumber,
};
