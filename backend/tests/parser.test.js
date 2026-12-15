// Tes manual parser OCR (murni logika, tanpa Firebase/Tesseract). Jalankan: node tests/parser.test.js
// Terhubung ke: services/regexParserService.js, models/schema.js, services/receiptValidation.js
const {
  parseRawText,
  parseStructuredLines,
  parseIndoNumber,
} = require('../services/regexParserService');
const {
  PRODUCT_CATEGORIES,
  createReceiptSchema,
  createItemSchema,
  createProductSchema,
} = require('../models/schema');
const {
  assertReceiptReadyToFinalize,
  mergeReceiptImageUrls,
  shouldAddItemStockOnFinalize,
} = require('../services/receiptValidation');

let pass = 0;
let fail = 0;

// Assertion helper sederhana (tanpa dependency test runner).
function expect(label, got, exp) {
  const ok = got === exp;
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} | ${label}: ${JSON.stringify(got)}${ok ? '' : ` (harusnya ${JSON.stringify(exp)})`}`);
  ok ? pass++ : fail++;
}

// 1. Konversi angka gaya Indonesia/US
console.log('\n[parseIndoNumber]');
expect('2.846', parseIndoNumber('2.846'), 2846);
expect('53,500.00', parseIndoNumber('53,500.00'), 53500);
expect('2.748,43', parseIndoNumber('2.748,43'), 2748);
expect('155.000', parseIndoNumber('155.000'), 155000);
expect('107,000.00', parseIndoNumber('107,000.00'), 107000);
expect('8.700', parseIndoNumber('8.700'), 8700);

// Contoh teks per format nota (menyerupai hasil OCR). Tujuh format = tujuh penerbit nota berbeda
// yang benar-benar ditemukan pada data Kios Nadya.
const samples = {
  DISTRIBUSINDO: `PT Depok Distribusindo Raya
No.NPWP : 07.106.142.5-641.2000
Tgl.Pengukuhan PKP : 20.10.2015
SURAT PENGANTAR  2153288346
Tanggal 22.10.2025
QUANTITY KODE BARANG BATCH NAMA BARANG ISI HARGA PROMO DISCOUNT JUMLAH
3 PCS 62988 SEDAAP MIE GORENG ALA CHEF BAG 936R >> 1 PCS 2.846 8.538
3 PCS 20030 SEDAAP MIE GORENG BAG 91GR 1 PCS 2.846 8.538
1 BOX 20292 FOODRTD FLORIDINA COCO 350ML ISI 12 12 PCS 30.000 30.000
1 BOX 1020353 ISOPLUS COCO BTL 350ML BANDED PROMO 12 PCS 28.500 570 27.930
End OF Document
SUB TOTAL 459.927`,

  // Format sama, tetapi memuat harga satuan DI BAWAH Rp1.000 (ditulis tanpa pemisah ribuan)
  // dan diskon regular pada kolom tengah.
  DISTRIBUSINDO_MURAH: `PT. Depok Distribusindo Raya
Jl. Raya Bogor KM 37 No.107 Depok
Tgl. Pengukuhan PKP : 20.10.2015
SURAT PENGANTAR 2152927024
Tanggal : 16.01.2025
QUANTITY KODE BARANG BATCH NAMA BARANG ISI HARGA PROMO DISCOUNT JUMLAH
10 PCS 61289 GIV HIJAB BAR SOAP TIK & ZAITUN KTK 72G 1 PCS 2.515 25.150
10 PCS 1060823 SOKLIN LANTAI HIJAUMUDA APEL PCH 52ML 1 PCS 800 8.000
35 PCS 80539 SOKLIN LIQ DET PERFUME JUMBO SC 40ML R7 1 PCS 775 3.875 23.250
15 PCS 20402 KOPI TOP MOKACHINNO 22G 1SR FF 1 PCS 1.650 8.250 16.500
SUB TOTAL 283.822`,

  SUKATANI: `TOKO SUKATANI
Perumahan Pondok Sukatani Permai
2026-03-31 Kasir : ******
Sun Kara TCA 65ml
1 X Rp 155.000 Rp 155.000
Sambal Terasi ABC
2 X Rp 13.000 Rp 26.000
Gula Merah
2 X Rp 16.000 Rp 32.000
Sub Total Rp 265.500
Total Rp 265.500`,

  BALINA: `NOTA PENJUALAN (ASLI)
PT BALINA AGUNG PERKASA
NO. NOTA : 348-250560697A019
TANGGAL : 2025-10-21 Rit 2
KODE NAMA BARANG QTY HARGA DISKON JUMLAH
12111 AQ.1500ML 1X12 2 53,500.00 0.00 107,000.00
12312 AQ.600ML 1X24 4 47,000.00 0.00 188,000.00
TOTAL : Rp 295.000.00`,

  FASTRATA: `PT. FASTRATA BUANA
FAKTUR PENJUALAN
No.Faktur : 101141775_0019693.1001
Tanggal : 08-10-2025 / 11:00
Qty Harga Potongan Jumlah(INC PPN)
1. SP MERAH (50 X 60 GR) (JW/PG/BT)
10 Bks 8.700 0 87.000
Total(Inc PPN) : Rp. 87.000`,

  // Struk termal dua-baris, kode produk di awal baris nama, harga memakai koma sebagai pemisah ribuan.
  MITRA_GROSIR: `Mitra Grosir
Jl Raya Bogor km 34 Jl Nangka RT 06/03 Suk
Telp : 081295690401
Tanggal: 21/07/2026 14:19:57
Faktur : JL0535738
Kepada : CASH
Kasir : Kasir 3 / JAMILA
004081 CHUPA CHUPS LOLIPOP PLES (8)
1 PCS x 23,800 =Rp. 23,800
006268 FRUZ GUMY APEL BOX (12)
2 BOX x 10,600 =Rp. 21,200
009951 NABATI WFR E2000 COKLAT (100)
30 PCS x 1,800 =Rp. 54,000`,

  // Struk termal dengan kata kunci tanggal berbahasa Inggris ("Date") dan blok rekap di bawah.
  MEGA_ARTHA: `CV. Mega Artha Semesta
Jl. Jend. A. Yani No.62D Kota Bo
gor. Jawa Barat
Telp 0251 - 8348850
NPWP 74.940.227.7-404.000
No : PF4026011918007
Date : 19-01-2026
Sales : PF40-ADITIA FAHLANI
Customer : 30204125
KIOS NADYA
Address : JALAN BELIMBING 4 PERUMAHAN SUK
TOP ID : Cash On Delivery (OD)
TONG TJI CELUP JASMINE TANPA AMPLOP
10 PCS x 9.350 93.500
Total Items : 1
Total Qty : 10
Subtotal : 93.500
Total Discount: 0
Total : 93.500`,

  // TEKS OCR ASLI (bukan idealisasi) dari foto nota Toko Sukatani 19 April 2026. Sengaja disimpan
  // apa adanya — lengkap dengan artefak awal baris ("~—", "+", "."), pemisah ribuan yang terpisah
  // spasi ("Rp 100. 000"), dan angka kuantitas yang salah terbaca jadi huruf ("Hh X", "i X").
  SUKATANI_OCR_ASLI: `TOKO SURATANT
Perumahan Pondok Sukatani Permai
Blok A2 No.12 Tapos - Depok
¢c 2026-04-19 Kasir : *kxff5x
j 15:16:19
Paseo Smart 260s
~— 10 X Rp 10.000 Rp 100. 000
Paseo Travel/ Tessa
- 10 X Rp 2.000 Rp 20. 000
+ Ultra 125m
— 1 X Rp 118.000 Rp 118. 000
Mi Telor 3 Avam
— Hh X Rp 4.000 Rp 20. 000
K A Special 6,hgr
~ 3 X Rp 9.500 Rp 28. 500
Teh Rin
— 1 X Rp 20.000 Rp 20.000
Mami Poko L/M (Gs)
2 X Rp 10.000 Rp 20. 000
Mi Gelas
. X Rp Lida Rp 13.000
— Tepung oasa
i X Rp 23.000 Rp 23. 000
~ Sub Total Rp 362. 500
Total Rp 362. 600
Bayar (Cash) Rp 362. 500`,

  // Format paling rumit: kolom Jumlah RP | Diskon | Diskon% | Total Rp, plus baris rekap potongan
  // bertanda minus di bagian bawah yang bentuknya menyerupai baris item.
  SINARMAS: `SDN DISTRIBUTION
PT. SINARMAS DISTRIBUSI NUSANTARA DEPOK
Komplek Pergudangan Malaktex Jl. Raya Jakarta Bogor KM.30 Kel.
Telp. : 0218710290
Salesman : 57-ESERBU 4 M. FAIRUZ
Driver Name : DRIVER 33
No. Faktur : 25005700084
TGL Faktur : 11/08/2025
PCODE Nama Barang HRG.KRT+PPN KRT.LSN.SAT Jumlah RP Diskon Diskon% Total Rp KET
64316118 BUAVITA GUAVA RL WD 24X245ML 178,275 0.0.8 59,425 7,131 12.00% 52,294 2
62752713 MOLTO AIO PINK (6+1) PROMO 216X18ML 175,744 0.5.0 48,818 3,417 7.00% 45,401 3
3441537 PAKET SERKO SU -6,239
3452306 BUAVITA 245 12 -21,392
DPP : 375,683`,
};

// 2. Hasil parsing tiap format
console.log('\n[DISTRIBUSINDO]');
let r = parseRawText(samples.DISTRIBUSINDO);
expect('supplier', r.supplierName, 'PT DEPOK DISTRIBUSINDO RAYA');
expect('date', r.date, '2025-10-22');
expect('jumlah item', r.items.length, 4);
expect('item#1 tanpa diskon -> diskon null', r.items[0]?.diskon, null);
expect('item#4 harga beli KOTOR (sebelum diskon)', r.items[3]?.hargaBeliSatuan, 28500);
expect('item#4 diskon (eksplisit, token tengah)', r.items[3]?.diskon, 570);

console.log('\n[SUKATANI]');
r = parseRawText(samples.SUKATANI);
expect('supplier', r.supplierName, 'TOKO SUKATANI');
expect('date', r.date, '2026-03-31');
expect('jumlah item', r.items.length, 3);
expect('item#1 harga beli', r.items[0]?.hargaBeliSatuan, 155000);
expect('item#2 kuantitas', r.items[1]?.quantity, 2);

console.log('\n[BALINA]');
r = parseRawText(samples.BALINA);
expect('supplier', r.supplierName, 'PT BALINA AGUNG PERKASA');
expect('date', r.date, '2025-10-21');
expect('jumlah item', r.items.length, 2);
expect('item#1 kuantitas', r.items[0]?.quantity, 2);
expect('item#1 harga beli', r.items[0]?.hargaBeliSatuan, 53500);

console.log('\n[FASTRATA]');
r = parseRawText(samples.FASTRATA);
expect('supplier', r.supplierName, 'PT. FASTRATA BUANA');
expect('date', r.date, '2025-10-08');
expect('jumlah item', r.items.length, 1);
expect('item#1 kuantitas', r.items[0]?.quantity, 10);
expect('item#1 harga beli', r.items[0]?.hargaBeliSatuan, 8700);

console.log('\n[DISTRIBUSINDO — harga di bawah Rp1.000 & diskon regular]');
r = parseRawText(samples.DISTRIBUSINDO_MURAH);
expect('date', r.date, '2025-01-16');
expect('jumlah item', r.items.length, 4);
expect('item#1 nama tanpa kode produk', r.items[0]?.itemName, 'GIV HIJAB BAR SOAP TIK & ZAITUN KTK 72G');
expect('item#1 harga beli', r.items[0]?.hargaBeliSatuan, 2515);
expect('item#1 diskon null', r.items[0]?.diskon, null);
// Harga Rp800 ditulis tanpa pemisah ribuan — sebelumnya luput terbaca sehingga diskon salah hitung.
expect('item#2 harga Rp800 terbaca', r.items[1]?.hargaBeliSatuan, 800);
expect('item#2 diskon null (bukan 72.000)', r.items[1]?.diskon, null);
expect('item#3 harga Rp775 terbaca', r.items[2]?.hargaBeliSatuan, 775);
expect('item#3 diskon regular', r.items[2]?.diskon, 3875);
expect('item#4 harga beli', r.items[3]?.hargaBeliSatuan, 1650);
expect('item#4 diskon', r.items[3]?.diskon, 8250);

console.log('\n[MITRA GROSIR]');
r = parseRawText(samples.MITRA_GROSIR);
expect('supplier', r.supplierName, 'MITRA GROSIR');
expect('date', r.date, '2026-07-21');
expect('jumlah item', r.items.length, 3);
expect('item#1 nama tanpa kode produk', r.items[0]?.itemName, 'CHUPA CHUPS LOLIPOP PLES (8)');
expect('item#1 kuantitas', r.items[0]?.quantity, 1);
expect('item#1 harga beli', r.items[0]?.hargaBeliSatuan, 23800);
expect('item#2 kuantitas (BOX)', r.items[1]?.quantity, 2);
expect('item#2 harga beli', r.items[1]?.hargaBeliSatuan, 10600);
expect('item#3 kuantitas', r.items[2]?.quantity, 30);
expect('item#3 harga beli', r.items[2]?.hargaBeliSatuan, 1800);

console.log('\n[MEGA ARTHA]');
r = parseRawText(samples.MEGA_ARTHA);
expect('supplier', r.supplierName, 'CV. MEGA ARTHA SEMESTA');
expect('date (kata kunci "Date")', r.date, '2026-01-19');
expect('jumlah item', r.items.length, 1);
expect('item#1 nama', r.items[0]?.itemName, 'TONG TJI CELUP JASMINE TANPA AMPLOP');
expect('item#1 kuantitas', r.items[0]?.quantity, 10);
expect('item#1 harga beli', r.items[0]?.hargaBeliSatuan, 9350);
expect('item#1 diskon null', r.items[0]?.diskon, null);

console.log('\n[SUKATANI — teks OCR asli yang kotor]');
r = parseRawText(samples.SUKATANI_OCR_ASLI);
expect('date', r.date, '2026-04-19');
// Sebelum perbaikan hanya 3 item terbaca (nama rusak "Rp" dan ". X Rp Lida Rp"); kini utuh 9 item.
expect('jumlah item', r.items.length, 9);
expect('item#1 nama dari baris sebelumnya', r.items[0]?.itemName, 'Paseo Smart 260s');
expect('item#1 kuantitas (awalan "~—" diabaikan)', r.items[0]?.quantity, 10);
expect('item#1 harga', r.items[0]?.hargaBeliSatuan, 10000);
expect('item#2 kuantitas', r.items[1]?.quantity, 10);
expect('item#2 harga', r.items[1]?.hargaBeliSatuan, 2000);
expect('item#3 harga', r.items[2]?.hargaBeliSatuan, 118000);
// "Hh X Rp 4.000 Rp 20.000" -> kuantitas dipulihkan dari 20.000 / 4.000 = 5.
expect('item#4 kuantitas dipulihkan dari pembagian', r.items[3]?.quantity, 5);
expect('item#4 harga', r.items[3]?.hargaBeliSatuan, 4000);
// Produk "K A Special" sempat terbuang karena kata kunci noise "SPECIAL" yang terlalu luas.
expect('item#5 produk "Special" tidak terbuang', r.items[4]?.itemName, 'K A Special 6 hgr');
expect('item#5 kuantitas', r.items[4]?.quantity, 3);
expect('item#5 harga', r.items[4]?.hargaBeliSatuan, 9500);
// "Rp 20. 000" (pemisah ribuan terpisah spasi) harus terbaca sebagai satu nominal.
expect('item#7 harga (spasi setelah pemisah ribuan)', r.items[6]?.hargaBeliSatuan, 10000);
expect('item#7 kuantitas', r.items[6]?.quantity, 2);
// ". X Rp Lida Rp 13.000" -> nama tetap diambil dari baris di atasnya.
expect('item#8 nama tidak tertukar teks harga', r.items[7]?.itemName, 'Mi Gelas');
expect('item#8 harga', r.items[7]?.hargaBeliSatuan, 13000);
expect('item#9 nama', r.items[8]?.itemName, 'Tepung oasa');
expect('item#9 harga', r.items[8]?.hargaBeliSatuan, 23000);
// Baris Sub Total / Total / Bayar tidak boleh ikut terbaca sebagai barang.
expect(
  'total seluruh baris = Rp362.500 (cocok Sub Total nota)',
  r.items.reduce((s, it) => s + it.hargaBeliSatuan * it.quantity, 0),
  362500
);

console.log('\n[SINARMAS]');
r = parseRawText(samples.SINARMAS);
expect('supplier', r.supplierName, 'PT. SINARMAS DISTRIBUSI NUSANTARA DEPOK');
expect('date (kata kunci "TGL")', r.date, '2025-08-11');
// Baris rekap potongan bertanda minus tidak boleh terbaca sebagai item.
expect('jumlah item (baris minus diabaikan)', r.items.length, 2);
expect('item#1 nama tanpa kode produk', r.items[0]?.itemName, 'BUAVITA GUAVA RL WD 24X245ML');
// Kolom: Jumlah RP 59.425 | Diskon 7.131 | Total Rp 52.294 -> diskon harus 7.131, bukan 66.556.
expect('item#1 harga (Jumlah RP)', r.items[0]?.hargaBeliSatuan, 59425);
expect('item#1 diskon (kolom Diskon saja)', r.items[0]?.diskon, 7131);
expect('item#2 harga (Jumlah RP)', r.items[1]?.hargaBeliSatuan, 48818);
expect('item#2 diskon', r.items[1]?.diskon, 3417);

// 3. createItemSchema: diskon -> hargaBeliBersih -> hargaJualSatuan
console.log('\n[createItemSchema — diskon per baris]');

// Tanpa diskon: hargaBeliBersih identik hargaBeli lama.
let item = createItemSchema({ itemName: 'A', qty: 10, hargaBeli: 9350, markupPercent: 20 });
expect('tanpa diskon: hargaBeliBersih === hargaBeli', item.hargaBeliBersih, 9350);
expect('tanpa diskon: diskon tetap null', item.diskon, null);
expect('tanpa diskon: hargaJualSatuan', item.hargaJualSatuan, Math.round(9350 * 1.2));

// Diskon total 570 dibagi qty 1.
item = createItemSchema({ itemName: 'B', qty: 1, hargaBeli: 28500, diskon: 570, markupPercent: 0 });
expect('qty=1: hargaBeliBersih = hargaBeli - diskon', item.hargaBeliBersih, 27930);

// Diskon total 1000 dibagi qty 10.
item = createItemSchema({ itemName: 'C', qty: 10, hargaBeli: 1000, diskon: 1000, markupPercent: 10 });
expect('qty=10: hargaBeliBersih = hargaBeli - (diskon/qty)', item.hargaBeliBersih, 900);
expect('qty=10: hargaJualSatuan ikut basis hargaBeliBersih', item.hargaJualSatuan, Math.round(900 * 1.1));

// diskon="" diperlakukan sama seperti null, bukan 0.
item = createItemSchema({ itemName: 'D', qty: 5, hargaBeli: 2000, diskon: '', markupPercent: 0 });
expect('diskon string kosong -> null', item.diskon, null);
expect('diskon string kosong -> hargaBeliBersih = hargaBeli', item.hargaBeliBersih, 2000);

// 3a-2. Fix Rounding Chain: hargaBeliBersih presisi penuh, tidak dibulatkan sebelum dipakai hitung laba.
console.log('\n[createItemSchema — Fix Rounding Chain]');
item = createItemSchema({
  itemName: 'LIRDISHW', qty: 12, hargaBeli: 8925, diskon: 9639, markupPercent: 20,
});
expect('Fix Rounding Chain: hargaBeliBersih presisi penuh', item.hargaBeliBersih, 8121.75);
expect('Fix Rounding Chain: hargaJualSatuan tetap dibulatkan', item.hargaJualSatuan, 9746);
const potensiLabaLirdishw = (item.hargaJualSatuan - item.hargaBeliBersih) * item.qty;
expect('Fix Rounding Chain: Potensi Laba = Rp19.491 (bukan Rp19.488)', potensiLabaLirdishw, 19491);

// 3b. isiPerSatuan/satuanKemasan: murni metadata, tidak mengubah rumus.
console.log('\n[createItemSchema — isiPerSatuan/satuanKemasan metadata]');

item = createItemSchema({ itemName: 'E', qty: 10, hargaBeli: 9350, markupPercent: 20 });
expect('default isiPerSatuan = 1', item.isiPerSatuan, 1);
expect('default satuanKemasan = ""', item.satuanKemasan, '');

// Kasus qty/hargaBeli sudah dikonversi ke basis per-pcs oleh frontend sebelum sampai sini.
item = createItemSchema({
  itemName: 'FOODRTD KOPI HONGKRONG', qty: 72, hargaBeli: 812.5, diskon: 1170, markupPercent: 20,
  isiPerSatuan: 24, satuanKemasan: 'Bok',
});
expect('Fix Kuantitas Belum Dikalikan: hargaBeliBersih = 796,25', item.hargaBeliBersih, 796.25);
expect('Fix Kuantitas Belum Dikalikan: hargaJualSatuan = 956', item.hargaJualSatuan, 956);
const hargaBeliFinalFoodrtd = item.hargaBeliBersih * item.qty;
expect('Fix Kuantitas Belum Dikalikan: Harga Beli final baris = Rp57.330', hargaBeliFinalFoodrtd, 57330);
const potensiLabaFoodrtd = (item.hargaJualSatuan - item.hargaBeliBersih) * item.qty;
expect('Fix Kuantitas Belum Dikalikan: Potensi Laba = Rp11.502', potensiLabaFoodrtd, 11502);

item = createItemSchema({
  itemName: 'Box Item', qty: 12, hargaBeli: 4350, diskon: 570, markupPercent: 0,
  isiPerSatuan: 12, satuanKemasan: 'Box',
});
expect('konversi kemasan: hargaBeliBersih presisi penuh (tidak dibulatkan)', item.hargaBeliBersih, 4302.5);
expect('isiPerSatuan tersimpan sesuai input', item.isiPerSatuan, 12);
expect('satuanKemasan tersimpan sesuai input', item.satuanKemasan, 'Box');

// 4. assertReceiptReadyToFinalize (state machine Draft/Terverifikasi)
console.log('\n[assertReceiptReadyToFinalize]');

function expectThrows(label, fn, expectedSubstring) {
  try {
    fn();
    console.log(`  FAIL | ${label}: tidak throw (harusnya throw mengandung "${expectedSubstring}")`);
    fail++;
  } catch (e) {
    const ok = e.message.includes(expectedSubstring);
    console.log(`  ${ok ? 'OK  ' : 'FAIL'} | ${label}: ${JSON.stringify(e.message)}`);
    ok ? pass++ : fail++;
  }
}

function expectNoThrow(label, fn) {
  try {
    fn();
    console.log(`  OK   | ${label}`);
    pass++;
  } catch (e) {
    console.log(`  FAIL | ${label}: throw tak terduga: ${e.message}`);
    fail++;
  }
}

expectThrows('array kosong -> ditolak', () => assertReceiptReadyToFinalize([]), 'minimal satu item');

const itemLengkap = createItemSchema({ itemName: 'A', qty: 1, hargaBeli: 1000, markupPercent: 0 });
const namaKosong = createItemSchema({ itemName: '', qty: 1, hargaBeli: 1000, markupPercent: 0 });

expectThrows(
  'nama produk kosong -> ditolak',
  () => assertReceiptReadyToFinalize([namaKosong]),
  'belum lengkap'
);
expectNoThrow('semua item lengkap -> lolos', () => assertReceiptReadyToFinalize([itemLengkap]));

console.log('\n[parseStructuredLines & format tambahan PaddleOCR]');
let sr = parseStructuredLines([
  { text: 'PD. SUMBER REJEKI', confidence: 0.96 },
  { text: 'Tanggal: 19 Jan 2026', confidence: 0.94 },
  { text: 'Indomie Goreng', confidence: 0.98 },
  { text: '2x Rp10.000 Rp20.000', confidence: 0.84 },
]);
expect('supplier PD.', sr.supplierName, 'PD. SUMBER REJEKI');
expect('tanggal nama bulan (19 Jan 2026)', sr.date, '2026-01-19');
expect('jumlah item', sr.items.length, 1);
expect('item#1 nama', sr.items[0]?.itemName, 'Indomie Goreng');
expect('item#1 qty (2x tanpa spasi)', sr.items[0]?.quantity, 2);
expect('item#1 harga beli', sr.items[0]?.hargaBeliSatuan, 10000);
expect('item#1 ocrConfidence rata-rata 2 baris (98 & 84)', sr.items[0]?.ocrConfidence, 91);
expect('ocrConfidenceAvg nota', sr.ocrConfidenceAvg, 91);

sr = parseStructuredLines([
  { text: 'TOKO MAKMUR', confidence: 0.95 },
  { text: 'Tgl 22/10/25', confidence: 0.92 },
  { text: 'Beras Ramos 5kg 1 PCS 65.000 65.000', confidence: 0.91 },
]);
expect('tanggal 2-digit tahun (22/10/25)', sr.date, '2025-10-22');
expect('item#1 ocrConfidence', sr.items[0]?.ocrConfidence, 91);

console.log('\n[Temuan 7 Screenshot PaddleOCR]');
// 1. CV Mega Artha Semesta (tanpa spasi setelah CV., alamat ada TOKO RIDHA, baris harga 10PCSx9.350)
sr = parseStructuredLines([
  { text: 'TONG', confidence: 0.9 },
  { text: 'CV.Mega Artha Semesta', confidence: 0.97 },
  { text: 'Jl.JendA Yani No.62D Kota Bo', confidence: 0.95 },
  { text: 'Date 19-01-2026', confidence: 0.96 },
  { text: 'KIOS NADYA', confidence: 0.98 },
  { text: 'Address SIALAN BELIMBING 4 PERUMAHAN SUK', confidence: 0.92 },
  { text: 'ATANI DEKAT TOKO RIDHA', confidence: 0.93 },
  { text: 'TONG TJI CELUP JASMINE TANPA AMPLOP', confidence: 0.96 },
  { text: '10PCSx9.350 93.500', confidence: 0.97 },
  { text: 'Total Di scount: 0', confidence: 0.95 },
  { text: 'Total 93.500', confidence: 0.98 },
]);
expect('Mega Artha supplier (tanpa tertukar TOKO RIDHA)', sr.supplierName, 'CV. MEGA ARTHA SEMESTA');
expect('Mega Artha jumlah item', sr.items.length, 1);
expect('Mega Artha nama produk (bukan 10PCSx)', sr.items[0]?.itemName, 'TONG TJI CELUP JASMINE TANPA AMPLOP');
expect('Mega Artha qty', sr.items[0]?.quantity, 10);
expect('Mega Artha harga beli', sr.items[0]?.hargaBeliSatuan, 9350);

// 2. PT Fastrata Buana (header gibberish EXP/**1IS**/eeeel + PASAAAASSSAANPA)
sr = parseStructuredLines([
  { text: 'EXP', confidence: 0.6 },
  { text: '**1IS**', confidence: 0.55 },
  { text: 'eeeel', confidence: 0.5 },
  { text: 'FASTRATA BUANA PASAAAASSSAANPA', confidence: 0.85 },
  { text: 'PUSAT JL.SuCi No.75RT.009/RW.04', confidence: 0.9 },
  { text: 'AA - Tanggal 08-10-2025/11:00', confidence: 0.92 },
  { text: 'SP MERAH 50X60 GR JW/PG/BT', confidence: 0.88 },
  { text: '10 Bks 8.700 0 87.000', confidence: 0.84 },
]);
expect('Fastrata supplier (bukan EEEEL)', sr.supplierName, 'FASTRATA BUANA');
expect('Fastrata tanggal', sr.date, '2025-10-08');
expect('Fastrata jumlah item', sr.items.length, 1);

// 3. PT Sinarmas (12.00% terbaca 12.008 + kemasan (480 24)X10G)
sr = parseStructuredLines([
  { text: 'PT. SINARMAS DISTRIBUSI NUSANTARA', confidence: 0.96 },
  { text: 'TGL Faktur 11/08/2025', confidence: 0.95 },
  { text: '64316118 BUAVITA GUAVA RL WD 24X245ML 178,275 0.0.8 59,425 7,131 12.008 52,294 2', confidence: 0.96 },
  { text: 'SUNSILK SHP GLOSSYBLACK (480 24)X10G 175,744 0.1.0 24.333', confidence: 0.95 },
]);
expect('Sinarmas item#1 harga abaikan 12.008', sr.items[0]?.hargaBeliSatuan, 59425);
expect('Sinarmas item#1 diskon', sr.items[0]?.diskon, 7131);
expect('Sinarmas item#2 qty bukan 24 dari (480 24)X10G', sr.items[1]?.quantity, 1);

// 4. PT Depok Distribusindo (P7 prefix + CASH/BARANG/TOTAAAANG)
sr = parseStructuredLines([
  { text: 'P7 DEPOK DISTRIBUSINDO RAYA', confidence: 0.88 },
  { text: 'Tanggal: 16.01.2025', confidence: 0.92 },
  { text: 'Rifan 158131577 CASH 16.01.2025', confidence: 0.96 },
  { text: 'BARANG PCS 10 2.515 25.150', confidence: 0.98 },
  { text: '10 PCS 61289 GIV HIJAB BAR SOAP TIK & ZAITUN KTK 72G 2.515 25.150', confidence: 0.9 },
  { text: 'C3000 16.01. 16 TOTAAAANG', confidence: 0.64 },
]);
expect('Depok supplier normalisasi P7 -> PT', sr.supplierName, 'PT DEPOK DISTRIBUSINDO RAYA');
expect('Depok item hanya 1 (Rifan/BARANG/TOTAAAANG ditolak)', sr.items.length, 1);
expect('Depok item#1 nama', sr.items[0]?.itemName, 'GIV HIJAB BAR SOAP TIK & ZAITUN KTK 72G');

// 5. Mitra Grosir (1PCSx19,500, PCS X Rp., dan OREO 36.8G ISI 3 BLUEBERRY)
sr = parseStructuredLines([
  { text: 'MITRA GROSIR', confidence: 0.95 },
  { text: 'Tanggal: 21/07/2026', confidence: 0.94 },
  { text: '004081 CHUPA CHUPS LOLIPOP', confidence: 0.92 },
  { text: '1PCSx19,500 =Rp. 19,500', confidence: 0.88 },
  { text: '006268 OREO 36.8G ISI 3 BLUEBERRY', confidence: 0.91 },
  { text: 'PCS X Rp. 21.300', confidence: 0.85 },
]);
expect('Mitra Grosir supplier', sr.supplierName, 'MITRA GROSIR');
expect('Mitra Grosir jumlah item', sr.items.length, 2);
expect('Mitra Grosir item#1 nama (bukan PCS)', sr.items[0]?.itemName, 'CHUPA CHUPS LOLIPOP');
expect('Mitra Grosir item#1 qty', sr.items[0]?.quantity, 1);
expect('Mitra Grosir item#2 nama (bukan PCS X Rp.)', sr.items[1]?.itemName, 'OREO 36.8G ISI 3 BLUEBERRY');
expect('Mitra Grosir item#2 qty bukan 36 dari 36.8G', sr.items[1]?.quantity, 1);
expect('Mitra Grosir item#2 harga', sr.items[1]?.hargaBeliSatuan, 21300);

console.log('\n[Schema Fase 1 — field baru]');
expect('PRODUCT_CATEGORIES jumlah', PRODUCT_CATEGORIES.length, 12);
const rSchema = createReceiptSchema({
  userId: 'u1',
  ocrEngine: 'PaddleOCR',
  ocrConfidenceAvg: 91.5,
  ocrRawText: 'test',
  isSynthetic: false,
});
expect('receipt ocrEngine', rSchema.ocrEngine, 'PaddleOCR');
expect('receipt ocrConfidenceAvg', rSchema.ocrConfidenceAvg, 91.5);
expect('receipt isSynthetic default false', rSchema.isSynthetic, false);

const itSchema = createItemSchema({
  itemName: 'Indomie',
  qty: 10,
  hargaBeli: 2500,
  markupPercent: 15,
  kategori: 'Mi Instan',
  ocrConfidence: 88.4,
  ocrChecked: true,
  marginDivalidasi: true,
  sumberMargin: 'manual',
});
expect('item kategori', itSchema.kategori, 'Mi Instan');
expect('item ocrConfidence', itSchema.ocrConfidence, 88.4);
expect('item ocrChecked', itSchema.ocrChecked, true);
expect('item marginDivalidasi', itSchema.marginDivalidasi, true);
expect('item sumberMargin', itSchema.sumberMargin, 'manual');

const pSchema = createProductSchema({
  userId: 'u1',
  itemName: 'Indomie',
  hargaBeli: 2500,
  hargaJual: 2875,
  stok: 10,
  kategori: 'Mi Instan',
  satuanKemasan: 'Dus',
  isiPerSatuan: 40,
  lastSupplier: 'PT INDOFOOD',
});
expect('product kategori', pSchema.kategori, 'Mi Instan');
expect('product satuanKemasan', pSchema.satuanKemasan, 'Dus');
expect('product isiPerSatuan', pSchema.isiPerSatuan, 40);
expect('product lastSupplier', pSchema.lastSupplier, 'PT INDOFOOD');

console.log('\n[TOKO MINUMAN VIVI — Struk Termal POS (qtyx harga total & tanggal 1 digit)]');
sr = parseStructuredLines([
  { text: 'TOKO MINUMAN VIVI', confidence: 0.99 },
  { text: 'Jl. Dongkal rt 3 rw 8', confidence: 0.97 },
  { text: '081316248588', confidence: 0.99 },
  { text: '29/9/2026 06:17 #725', confidence: 0.98 },
  { text: 'Rudi Juice', confidence: 0.98 },
  { text: 'Meja:-', confidence: 0.95 },
  { text: 'AQUAVIVA MINI', confidence: 0.99 },
  { text: '5x 20.000 100.000', confidence: 0.98 },
  { text: 'CLEO IMUT', confidence: 0.99 },
  { text: '5x 19.000 95.000', confidence: 0.98 },
  { text: 'NIPIS MADU BOTOL', confidence: 0.99 },
  { text: '1x 42.000 42.000', confidence: 0.98 },
  { text: 'PUCUK', confidence: 0.99 },
  { text: '1x 62.000 62.000', confidence: 0.98 },
  { text: 'WINAIR GELAS', confidence: 0.99 },
  { text: '2x 16.000 32.000', confidence: 0.98 },
  { text: 'Total Rp331.000', confidence: 0.99 },
  { text: 'Tunai Rp331.000', confidence: 0.99 },
  { text: 'Lunas', confidence: 0.99 },
  { text: 'Terima kasih', confidence: 0.99 },
]);
expect('Vivi supplier', sr.supplierName, 'TOKO MINUMAN VIVI');
expect('Vivi tanggal 1-digit bulan (29/9/2026)', sr.date, '2026-09-29');
expect('Vivi jumlah item', sr.items.length, 5);
expect('Vivi item#1 nama', sr.items[0]?.itemName, 'AQUAVIVA MINI');
expect('Vivi item#1 qty', sr.items[0]?.quantity, 5);
expect('Vivi item#1 harga', sr.items[0]?.hargaBeliSatuan, 20000);
expect('Vivi item#2 nama', sr.items[1]?.itemName, 'CLEO IMUT');
expect('Vivi item#2 qty', sr.items[1]?.quantity, 5);
expect('Vivi item#2 harga', sr.items[1]?.hargaBeliSatuan, 19000);
expect('Vivi item#3 nama', sr.items[2]?.itemName, 'NIPIS MADU BOTOL');
expect('Vivi item#3 qty', sr.items[2]?.quantity, 1);
expect('Vivi item#3 harga', sr.items[2]?.hargaBeliSatuan, 42000);
expect('Vivi item#4 nama', sr.items[3]?.itemName, 'PUCUK');
expect('Vivi item#4 harga', sr.items[3]?.hargaBeliSatuan, 62000);
expect('Vivi item#5 nama', sr.items[4]?.itemName, 'WINAIR GELAS');
expect('Vivi item#5 qty', sr.items[4]?.quantity, 2);
expect('Vivi item#5 harga', sr.items[4]?.hargaBeliSatuan, 16000);

// Variasi tanpa spasi ("5x20.000") & tanda kali Unicode ("×")
sr = parseStructuredLines([
  { text: 'TOKO MINUMAN VIVI', confidence: 0.99 },
  { text: 'AQUAVIVA MINI', confidence: 0.99 },
  { text: '5x20.000 100.000', confidence: 0.97 },
  { text: 'WINAIR GELAS', confidence: 0.99 },
  { text: '2× 16.000 32.000', confidence: 0.97 },
]);
expect('Vivi tanpa spasi qty', sr.items[0]?.quantity, 5);
expect('Vivi tanpa spasi harga', sr.items[0]?.hargaBeliSatuan, 20000);
expect('Vivi simbol × qty', sr.items[1]?.quantity, 2);
expect('Vivi simbol × harga', sr.items[1]?.hargaBeliSatuan, 16000);

// Variasi baris terpisah antara "5x 20.000" dan total kanan "100.000"
sr = parseStructuredLines([
  { text: 'TOKO MINUMAN VIVI', confidence: 0.99 },
  { text: 'AQUAVIVA MINI', confidence: 0.99 },
  { text: '5x 20.000', confidence: 0.97 },
  { text: '100.000', confidence: 0.98 },
]);
expect('Vivi baris terpisah tetap 1 item', sr.items.length, 1);
expect('Vivi baris terpisah qty', sr.items[0]?.quantity, 5);
expect('Vivi baris terpisah harga satuan', sr.items[0]?.hargaBeliSatuan, 20000);

console.log('\n[CV. MEGA ARTHA SEMESTA — Nama Produk Panjang 2 Baris (Wrapped)]');
sr = parseStructuredLines([
  { text: 'CV. Mega Artha Semesta', confidence: 0.97 },
  { text: 'Jl. Jend. A. Yani No.62D Kota Bo', confidence: 0.95 },
  { text: 'gor. Jawa Barat', confidence: 0.93 },
  { text: 'Telp 0251 - 8348850', confidence: 0.96 },
  { text: 'NPWP 74.940.227.7-404.000', confidence: 0.95 },
  { text: 'No : PF4026100531013', confidence: 0.97 },
  { text: 'Date : 05-10-2026', confidence: 0.98 },
  { text: 'Sales : PF40-GINDA ASRIZAL', confidence: 0.96 },
  { text: 'Customer : 30204125', confidence: 0.97 },
  { text: 'KIOS NADYA', confidence: 0.99 },
  { text: 'Address : JALAN BELIMBING 4 PER', confidence: 0.95 },
  { text: 'UMAHAN SUKATANI (DEKAT TOKO RIDH', confidence: 0.93 },
  { text: 'A)', confidence: 0.9 },
  { text: 'TOP ID : Cash On Delivery (OD)', confidence: 0.96 },
  { text: 'TONG TJI CELUP JASMINE SACHET EC', confidence: 0.96 },
  { text: 'ONOMIS 4', confidence: 0.94 },
  { text: '30 PCS x 1,500 45,000', confidence: 0.97 },
  { text: 'TONG TJI CELUP JASMINE TANPA AMP', confidence: 0.97 },
  { text: 'LOP', confidence: 0.95 },
  { text: '10 PCS x 9,800 98,000', confidence: 0.98 },
  { text: 'Total Items : 2', confidence: 0.99 },
  { text: 'Total Qty : 40', confidence: 0.99 },
  { text: 'Subtotal : 143,000', confidence: 0.98 },
  { text: 'Total Discount: 0', confidence: 0.98 },
  { text: 'Total : 143,000', confidence: 0.99 },
]);
expect('Mega Artha wrapped supplier', sr.supplierName, 'CV. MEGA ARTHA SEMESTA');
expect('Mega Artha wrapped tanggal', sr.date, '2026-10-05');
expect('Mega Artha wrapped jumlah item', sr.items.length, 2);
expect(
  'Mega Artha wrapped item#1 nama utuh (bukan ONOMIS4)',
  sr.items[0]?.itemName.includes('TONG TJI CELUP JASMINE SACHET EC ONOMIS'),
  true
);
expect('Mega Artha wrapped item#1 qty', sr.items[0]?.quantity, 30);
expect('Mega Artha wrapped item#1 harga', sr.items[0]?.hargaBeliSatuan, 1500);
expect(
  'Mega Artha wrapped item#2 nama utuh (bukan LOP)',
  sr.items[1]?.itemName,
  'TONG TJI CELUP JASMINE TANPA AMP LOP'
);
expect('Mega Artha wrapped item#2 qty', sr.items[1]?.quantity, 10);
expect('Mega Artha wrapped item#2 harga', sr.items[1]?.hargaBeliSatuan, 9800);

// Variasi potongan baris kedua sangat pendek (2 huruf: "IS")
sr = parseStructuredLines([
  { text: 'CV. Mega Artha Semesta', confidence: 0.97 },
  { text: 'TONG TJI CELUP JASMINE EKONOM', confidence: 0.96 },
  { text: 'IS', confidence: 0.92 },
  { text: '5 PCS x 1,500 7,500', confidence: 0.97 },
]);
expect('Mega Artha potongan 2 huruf digabung', sr.items[0]?.itemName, 'TONG TJI CELUP JASMINE EKONOM IS');

console.log('\n[PROFORMA SURAT JALAN — Depok Distribusindo / Garda Trimitra format baru]');
sr = parseStructuredLines([
  { text: 'PROFORMA SURAT JALAN', confidence: 0.98 },
  { text: 'JDIO236946', confidence: 0.94 },
  { text: 'Pembeli : Kirim Ke :', confidence: 0.95 },
  { text: '110350632 - KIOS NADY 110350632 - KIOS NADY', confidence: 0.96 },
  { text: 'A A', confidence: 0.91 },
  { text: 'JL BELIMBING 4 RT 002 Jl Belimbing 4 RT 002', confidence: 0.95 },
  { text: 'RW DEPOK 16457 RW 015 Bb 4 1', confidence: 0.94 },
  { text: 'Salesman : Freight Order :', confidence: 0.96 },
  { text: 'Regy Wirwan 3200398917', confidence: 0.95 },
  { text: 'No Order : Jatuh Tempo :', confidence: 0.96 },
  { text: 'A2T0014009 25 Sep 2026', confidence: 0.97 },
  { text: 'Dikirim oleh : Nomor PO :', confidence: 0.96 },
  { text: 'B9640TCH 26123134531.110350632', confidence: 0.94 },
  { text: 'UJS-GARDA TRIMITRA UT', confidence: 0.95 },
  { text: 'AMA, PT', confidence: 0.96 },
  { text: 'QTY HARGA PROMO JUMLAH', confidence: 0.98 },
  { text: '20032', confidence: 0.97 },
  { text: 'Sedaap Mie Bag 76Gr Soto (isi 1 PCS) (SEQ 002)', confidence: 0.95 },
  { text: '5 PCS 2.710 0 13.548', confidence: 0.91 },
  { text: '20434', confidence: 0.97 },
  { text: 'Japota Reguler Bag 14Gr Original (isi 10 PCS) (S', confidence: 0.93 },
  { text: 'EQ 002)', confidence: 0.92 },
  { text: '2 RTG 16.600 0 33.200', confidence: 0.96 },
  { text: '20262', confidence: 0.97 },
  { text: 'Kopi Top Sct 22Gr Gula Aren 2PX1 (isi 15 PCS) (S', confidence: 0.95 },
  { text: 'EQ 002)', confidence: 0.92 },
  { text: '3 RTG 25.200 26.460 49.140', confidence: 0.96 },
  { text: '10748', confidence: 0.97 },
  { text: 'Zinc Shp Sct 10Ml Db Ref Cool 240PX12 (isi 12 PC', confidence: 0.94 },
  { text: 'S) (SEQ 001)', confidence: 0.92 },
  { text: '1 RTG 4.680 223 4.457', confidence: 0.95 },
  { text: 'TOTAL PENJUALAN 278.563', confidence: 0.98 },
  { text: 'TOTAL YANG DIBAYAR 278.563', confidence: 0.98 },
]);
expect('Proforma supplier bukan KIOS NADY', sr.supplierName, 'UJS-GARDA TRIMITRA UTAMA, PT');
expect('Proforma tanggal Jatuh Tempo (25 Sep 2026)', sr.date, '2026-09-25');
expect('Proforma jumlah item (tanpa B9640TCH)', sr.items.length, 4);
expect(
  'Proforma item#1 nama bersih tanpa SEQ',
  sr.items[0]?.itemName,
  'Sedaap Mie Bag 76Gr Soto (isi 1 PCS)'
);
expect('Proforma item#1 qty', sr.items[0]?.quantity, 5);
expect('Proforma item#1 harga', sr.items[0]?.hargaBeliSatuan, 2710);
expect('Proforma item#2 qty', sr.items[1]?.quantity, 2);
expect('Proforma item#2 harga', sr.items[1]?.hargaBeliSatuan, 16600);
expect('Proforma item#3 harga kopi top', sr.items[2]?.hargaBeliSatuan, 25200);
expect('Proforma item#3 diskon promo', sr.items[2]?.diskon, 26460);
expect('Proforma item#4 harga zinc', sr.items[3]?.hargaBeliSatuan, 4680);
expect('Proforma item#4 diskon zinc', sr.items[3]?.diskon, 223);

// Pastikan Nomor PO panjang tidak terpotong menjadi nominal 531.110
const poCheck = parseRawText('QTY HARGA JUMLAH\nB9640TCH 26123134531.110350632');
expect('Nomor PO panjang tidak jadi item B9640TCH', poCheck.items.length, 0);

// Kasus OCR kotor dari foto terkompresi: kolom jumlah kanan hilang -> "5 PCS 2.710 0", nama hanya angka "1 .543", ekor "PCSS EQ002) J"
sr = parseStructuredLines([
  { text: 'UJS-GARDA TRIMITRA UT', confidence: 0.95 },
  { text: 'AMA, PT', confidence: 0.96 },
  { text: 'QTY HARGA PROMO JUMLAH', confidence: 0.98 },
  { text: '1 .543', confidence: 0.69 },
  { text: '5 PCS 2.710 0', confidence: 0.85 },
  { text: 'Japota Reguler Bag 14Gr Original (isi 10 PCSS EQ002) J', confidence: 0.84 },
  { text: '2 RTG 16.600 0 33.200', confidence: 0.95 },
]);
expect('Nama hanya angka fallback ke Produk Tidak Terbaca', sr.items[0]?.itemName, 'Produk Tidak Terbaca');
expect('Harga diikuti kolom 0 tetap 2710 (bukan 542)', sr.items[1 - 1]?.hargaBeliSatuan, 2710);
expect('Qty tetap 5 saat kolom jumlah kanan hilang', sr.items[0]?.quantity, 5);
expect(
  'Ekor OCR kotor PCSS EQ002) J dibersihkan',
  sr.items[1]?.itemName,
  'Japota Reguler Bag 14Gr Original'
);

console.log('\n[PROFORMA SURAT JALAN — Full 12 Item + Centang ✓ + Baris Terpisah Lipatan]');
sr = parseStructuredLines([
  { text: 'PROFORMA SURAT JALAN', confidence: 0.98 },
  { text: 'JDIO236946', confidence: 0.94 },
  { text: 'Pembeli : Kirim Ke :', confidence: 0.95 },
  { text: '110350632 - KIOS NADY 110350632 - KIOS NADY', confidence: 0.96 },
  { text: 'A A', confidence: 0.91 },
  { text: 'Jatuh Tempo : 25 Sep. 2026', confidence: 0.97 },
  { text: 'Dikirim oleh : Nomor PO :', confidence: 0.96 },
  { text: 'B9640TCH 26123134531.110350632', confidence: 0.94 },
  { text: 'UJS-GARDA TRIMITRA UT', confidence: 0.95 },
  { text: 'AMA, PT', confidence: 0.96 },
  { text: 'QTY HARGA PROMO JUMLAH', confidence: 0.98 },
  { text: '20032', confidence: 0.97 },
  { text: 'Sedaap Mie Bag 76Gr Soto (isi 1 PCS) (SEQ 002)', confidence: 0.95 },
  { text: '5 PCS ✓ 2.710 0 13.548', confidence: 0.93 },
  { text: '20434', confidence: 0.97 },
  { text: 'Japota Reguler Bag 14Gr Original (isi 10 PCS) (S', confidence: 0.93 },
  { text: 'EQ 002) ✓', confidence: 0.92 },
  { text: '2 RTG 16.600 0 33.200', confidence: 0.96 },
  { text: '20154', confidence: 0.97 },
  { text: 'Potabee Reg Bag 15Gr Grill Seaweed Rlc (isi 10 P', confidence: 0.94 },
  { text: 'CS) (SEQ 002)', confidence: 0.92 },
  { text: '1 RTG 16.600 ✓ 0 16.600', confidence: 0.96 },
  { text: '20252', confidence: 0.97 },
  { text: 'Olala Cup 150Ml Jambu (isi 24 PCS)', confidence: 0.96 },
  { text: '1 BOX 19.500 ✓ 0 19.500', confidence: 0.96 },
  { text: '50036', confidence: 0.97 },
  { text: 'Teh Rio Cup 180Ml Gula Batu (isi 24 PCS)', confidence: 0.96 },
  { text: '3 BOX 19.300 ✓ 0 57.900', confidence: 0.96 },
  { text: '20262', confidence: 0.97 },
  { text: 'Kopi Top Sct 22Gr Gula Aren 2PX1 (isi 15 PCS) (S', confidence: 0.95 },
  { text: 'EQ 002)', confidence: 0.92 },
  { text: '3 RTG vJ 25.200 26.460 49.140', confidence: 0.96 },
  { text: '10706', confidence: 0.97 },
  { text: 'Mama Lemon Dwl Pch 230Gr Jeruk Nps (isi 1 PCS) (', confidence: 0.95 },
  { text: 'SEQ 001)', confidence: 0.93 },
  { text: '5 PCS ✓ 3.000 0 15.000', confidence: 0.96 },
  { text: '1210513', confidence: 0.97 },
  { text: 'Mama Lemon Dwl Pch 107Gr Jeruk Nipis (isi 1 PCS)', confidence: 0.96 },
  { text: '(SEQ 001)', confidence: 0.94 },
  { text: '5 PCS ✓ 1.500 0 7.500', confidence: 0.96 },
  { text: '1110515', confidence: 0.97 },
  { text: 'Mama Lemon Dwl Pch 610Gr Jeruk Nipis (isi 1 PCS)', confidence: 0.96 },
  { text: '(SEQ 001)', confidence: 0.94 },
  { text: '3 PCS ✓ 7.900 1.422 22.278', confidence: 0.96 },
  { text: '10748', confidence: 0.97 },
  { text: 'Zinc Shp Sct 10Ml Db Ref Cool 240PX12 (isi 12 PC', confidence: 0.94 },
  { text: 'S) (SEQ 001)', confidence: 0.92 },
  { text: '1 RTG ✓ 4.680 223 4.457', confidence: 0.95 },
  { text: '80539', confidence: 0.97 },
  { text: 'Soklin Liq Sct 40Gr Perfume 6PX1 (isi 7 PCS) (SE', confidence: 0.95 },
  { text: 'Q 001)', confidence: 0.92 },
  { text: '3 RTG ✓ 5.460 2.340 14.040', confidence: 0.96 },
  { text: '60870', confidence: 0.97 },
  { text: 'Daia Pwd Sct 43Gr Rmnt Pink (isi 6 PCS) (SEQ 001', confidence: 0.95 },
  { text: ')', confidence: 0.92 },
  { text: '5 RTG ✓ 4.680 0 23.400', confidence: 0.96 },
  { text: 'TOTAL PENJUALAN 278.563', confidence: 0.98 },
  { text: 'TOTAL YANG DIBAYAR 278.563', confidence: 0.98 },
]);
expect('Full Proforma jumlah item = 12', sr.items.length, 12);
expect('Full Proforma tanggal 25 Sep. 2026', sr.date, '2026-09-25');
expect('Full Proforma Sedaap Mie diskon = null (pembulatan 2 perak)', sr.items[0]?.diskon, null);
expect(
  'Full Proforma Potabee nama bersih (isi 10 PCS)',
  sr.items[2]?.itemName,
  'Potabee Reg Bag 15Gr Grill Seaweed Rlc (isi 10 PCS)'
);
expect('Full Proforma Kopi Top diskon', sr.items[5]?.diskon, 26460);
expect('Full Proforma Mama Lemon 610Gr diskon', sr.items[8]?.diskon, 1422);
expect(
  'Full Proforma Zinc nama bersih (isi 12 PCS)',
  sr.items[9]?.itemName,
  'Zinc Shp Sct 10Ml Db Ref Cool 240PX12 (isi 12 PCS)'
);
expect('Full Proforma Zinc diskon', sr.items[9]?.diskon, 223);
expect('Full Proforma Soklin diskon', sr.items[10]?.diskon, 2340);
expect(
  'Full Proforma Daia nama bersih (tutup kurung SEQ)',
  sr.items[11]?.itemName,
  'Daia Pwd Sct 43Gr Rmnt Pink (isi 6 PCS)'
);

// Uji lipatan memisahkan baris qty+satuan dari baris nominal, atau qty hilang
sr = parseStructuredLines([
  { text: 'UJS-GARDA TRIMITRA UTAMA, PT', confidence: 0.96 },
  { text: 'QTY HARGA PROMO JUMLAH', confidence: 0.98 },
  { text: 'Sedaap Mie Bag 76Gr Soto (isi 1 PCS)', confidence: 0.95 },
  { text: '5 PCS', confidence: 0.91 },
  { text: '2.710 0 13.548', confidence: 0.92 },
  { text: 'Teh Rio Cup 180Ml Gula Batu (isi 24 PCS)', confidence: 0.95 },
  { text: '19.300 0 57.900', confidence: 0.93 },
]);
expect('Lipatan qty terpisah jumlah item = 2', sr.items.length, 2);
expect('Lipatan qty terpisah Sedaap qty = 5', sr.items[0]?.quantity, 5);
expect('Lipatan qty terpisah Sedaap harga = 2710', sr.items[0]?.hargaBeliSatuan, 2710);
expect('Lipatan qty hilang Teh Rio qty dipulihkan = 3', sr.items[1]?.quantity, 3);
expect('Lipatan qty hilang Teh Rio harga = 19300', sr.items[1]?.hargaBeliSatuan, 19300);

console.log('\n[PT Depok Distr Raya — Proforma Foto Berlatar Luas & Variasi Tanpa Kurung]');
sr = parseStructuredLines([
  { text: 'PT Depok Distr Raya', confidence: 0.98 },
  { text: 'PROFORMA SURAT JALAN', confidence: 0.98 },
  { text: 'Jatuh Tempo : 08 Okt 2026', confidence: 0.95 },
  { text: 'QTY HARGA PROMO JUMLAH', confidence: 0.98 },
  { text: '1020369', confidence: 0.97 },
  { text: 'Jas Jus Sct 6Gr Cincau isi 10 PCS SEQ 002', confidence: 0.93 },
  { text: '1 RTG 3.000 0 3.000', confidence: 0.96 },
  { text: '1260010', confidence: 0.97 },
  { text: 'Ekonomi Crm Bag 325Gr Lemon isi 12 PCS', confidence: 0.95 },
  { text: '1 BOX 52.200 0 52.200', confidence: 0.96 },
  { text: '1080362', confidence: 0.97 },
  { text: 'Soklin Liq Sct 40Gr Violet 6PX1 isi 7 PCS SEQ', confidence: 0.94 },
  { text: '001)', confidence: 0.91 },
  { text: '2 RTG 5.460 1.560 9.360', confidence: 0.96 },
]);
expect('Depok Distr Raya supplier', sr.supplierName, 'PT DEPOK DISTR RAYA');
expect('Depok Distr Raya tanggal 08 Okt 2026', sr.date, '2026-10-08');
expect('Depok Distr Raya jumlah item', sr.items.length, 3);
expect(
  'Jas Jus Cincau tanpa kurung -> tidak terpotong jadi isi',
  sr.items[0]?.itemName,
  'Jas Jus Sct 6Gr Cincau (isi 10 PCS)'
);
expect(
  'Ekonomi Crm tanpa kurung dinormalkan',
  sr.items[1]?.itemName,
  'Ekonomi Crm Bag 325Gr Lemon (isi 12 PCS)'
);
expect(
  'Soklin SEQ terpisah 001) bersih & tidak hilang',
  sr.items[2]?.itemName,
  'Soklin Liq Sct 40Gr Violet 6PX1 (isi 7 PCS)'
);
expect('Soklin qty', sr.items[2]?.quantity, 2);
expect('Soklin harga', sr.items[2]?.hargaBeliSatuan, 5460);
expect('Soklin diskon', sr.items[2]?.diskon, 1560);

console.log('\n[Nota Multi-Halaman — stockSynced, mergeReceiptImageUrls, & Re-finalisasi]');
const defaultSyncItem = createItemSchema({ itemName: 'Item Lama', qty: 2, hargaBeli: 1000, markupPercent: 10 });
expect('createItemSchema default stockSynced = null', defaultSyncItem.stockSynced, null);

const pendingSyncItem = createItemSchema({
  itemName: 'Item Halaman 2',
  qty: 3,
  hargaBeli: 2000,
  markupPercent: 10,
  stockSynced: false,
});
expect('createItemSchema explicit stockSynced = false', pendingSyncItem.stockSynced, false);

const syncedItem = createItemSchema({
  itemName: 'Item Terfinalisasi',
  qty: 3,
  hargaBeli: 2000,
  markupPercent: 10,
  stockSynced: true,
});
expect('createItemSchema explicit stockSynced = true', syncedItem.stockSynced, true);

// mergeReceiptImageUrls menjaga halaman 1 pada nota lama (imageUrl tunggal) & mencegah duplikat.
const mergedLegacy = mergeReceiptImageUrls({ imageUrl: 'https://cdn/hal1.jpg' }, 'https://cdn/hal2.jpg');
expect('mergeReceiptImageUrls nota lama jumlah = 2', mergedLegacy.length, 2);
expect('mergeReceiptImageUrls nota lama hal 1 tetap ada', mergedLegacy[0], 'https://cdn/hal1.jpg');
expect('mergeReceiptImageUrls nota lama hal 2 ditambahkan', mergedLegacy[1], 'https://cdn/hal2.jpg');

const mergedNew = mergeReceiptImageUrls(
  { imageUrls: ['https://cdn/hal1.jpg', 'https://cdn/hal2.jpg'] },
  'https://cdn/hal3.jpg'
);
expect('mergeReceiptImageUrls nota baru jumlah = 3', mergedNew.length, 3);
expect('mergeReceiptImageUrls nota baru hal 3 ditambahkan', mergedNew[2], 'https://cdn/hal3.jpg');

const mergedDup = mergeReceiptImageUrls(
  { imageUrls: ['https://cdn/hal1.jpg'] },
  '  https://cdn/hal1.jpg  '
);
expect('mergeReceiptImageUrls deduplikasi URL sama', mergedDup.length, 1);

// shouldAddItemStockOnFinalize: finalisasi pertama tambah semua; re-finalisasi cuma tambah yang stockSynced === false.
expect('finalisasi pertama (undefined) -> tambah stok', shouldAddItemStockOnFinalize(false, {}), true);
expect('finalisasi pertama (false) -> tambah stok', shouldAddItemStockOnFinalize(false, { stockSynced: false }), true);
expect('re-finalisasi item lama (undefined) -> tidak dobel stok', shouldAddItemStockOnFinalize(true, {}), false);
expect('re-finalisasi item lama (null) -> tidak dobel stok', shouldAddItemStockOnFinalize(true, { stockSynced: null }), false);
expect('re-finalisasi item lama (true) -> tidak dobel stok', shouldAddItemStockOnFinalize(true, { stockSynced: true }), false);
expect('re-finalisasi item halaman ke-2 (false) -> tambah stok', shouldAddItemStockOnFinalize(true, { stockSynced: false }), true);

console.log('\n[Proforma Depok Distr Raya — Typo isi/Isi, Centang Menempel, Coretan Tangan, Tanggal, & Auto-Kemasan]');
sr = parseStructuredLines([
  { text: 'PT Depok Distr Raya', confidence: 0.98 },
  { text: 'Jatuh Tempo : 03Des2026', confidence: 0.94 },
  { text: 'QTY HARGA PROMO JUMLAH', confidence: 0.97 },
  { text: '20310', confidence: 0.97 },
  { text: 'Sedaap Mie Bag 83Gr Sgp Spcy Lksa (lsi 1 PCS) (SEQ 003)', confidence: 0.92 },
  { text: '5 PCS 2.807 0 14.035', confidence: 0.95 },
  { text: '20088', confidence: 0.97 },
  { text: 'Sukses Mie Bag 133Gr Ayam Kremes (Isi 24PCS)', confidence: 0.93 },
  { text: '1 BOX 86.950 0 86.950', confidence: 0.96 },
  { text: '20453 Mll 2300 J 3500', confidence: 0.72 },
  { text: 'Teh Lemon Madu Btl 350Ml 12P (is1 12 P CS)', confidence: 0.93 },
  { text: '1 BOXJ 27.600 828 26.772', confidence: 0.91 },
  { text: '1210513', confidence: 0.97 },
  { text: 'Mama Lemon Dwl Pch 107Gr Jeruk Nps (Isi )', confidence: 0.91 },
  { text: '12 PCSv 1.530 0 18.360', confidence: 0.92 },
  { text: '1080362', confidence: 0.97 },
  { text: 'Soklin Liq Sct 40Gr Violet 6PX1 (isi 7 PCS) (SEQ', confidence: 0.93 },
  { text: '002', confidence: 0.90 },
  { text: '3 RTGv 5.460 2.340 14.040', confidence: 0.94 },
]);
expect('Tanggal 03Des2026 terbaca 2026-12-03', sr.date, '2026-12-03');
expect('Proforma typo+centang+coretan jumlah item = 5', sr.items.length, 5);
expect(
  'lsi 1 PCS dinormalkan ke (isi 1 PCS)',
  sr.items[0]?.itemName,
  'Sedaap Mie Bag 83Gr Sgp Spcy Lksa (isi 1 PCS)'
);
expect('5 PCS (isi 1 PCS) bukan kemasan -> satuanKemasan kosong', sr.items[0]?.satuanKemasan, '');
expect('5 PCS (isi 1 PCS) -> isiPerSatuan = 1', sr.items[0]?.isiPerSatuan, 1);
expect(
  'Isi 24PCS tanpa spasi dinormalkan ke (isi 24 PCS)',
  sr.items[1]?.itemName,
  'Sukses Mie Bag 133Gr Ayam Kremes (isi 24 PCS)'
);
expect('1 BOX + (isi 24 PCS) -> auto satuanKemasan Box', sr.items[1]?.satuanKemasan, 'Box');
expect('1 BOX + (isi 24 PCS) -> auto isiPerSatuan 24', sr.items[1]?.isiPerSatuan, 24);
expect(
  'Coretan tangan 20453 Mll 2300 J 3500 tidak masuk nama & (is1 12 P CS) bersih',
  sr.items[2]?.itemName,
  'Teh Lemon Madu Btl 350Ml 12P (isi 12 PCS)'
);
expect('1 BOXJ 27.600 centang menempel -> qty = 1', sr.items[2]?.quantity, 1);
expect('1 BOXJ 27.600 -> harga = 27600 & diskon = 828', sr.items[2]?.hargaBeliSatuan, 27600);
expect('1 BOXJ -> auto satuanKemasan Box & isi = 12', `${sr.items[2]?.satuanKemasan}:${sr.items[2]?.isiPerSatuan}`, 'Box:12');
expect(
  'Sisa kurung kosong (Isi ) dibersihkan',
  sr.items[3]?.itemName,
  'Mama Lemon Dwl Pch 107Gr Jeruk Nps'
);
expect('12 PCSv 1.530 centang menempel -> qty = 12', sr.items[3]?.quantity, 12);
expect('12 PCSv 1.530 -> harga = 1530', sr.items[3]?.hargaBeliSatuan, 1530);
expect(
  'SEQ terpisah 002 tanpa tutup kurung -> Soklin tetap utuh',
  sr.items[4]?.itemName,
  'Soklin Liq Sct 40Gr Violet 6PX1 (isi 7 PCS)'
);
expect('3 RTGv -> auto satuanKemasan Rtg & isi = 7', `${sr.items[4]?.satuanKemasan}:${sr.items[4]?.isiPerSatuan}`, 'Rtg:7');

const srDateSpace = parseRawText('PT Depok Distr Raya\nJatuh Tempo : 03 Des 2026\n1 BOX 10.000 0 10.000');
expect('Tanggal 03 Des 2026 terbaca 2026-12-03', srDateSpace.date, '2026-12-03');

console.log('\n[BUKTI PENGELUARAN — Nota Bilingual Mandarin/Indonesia]');
sr = parseStructuredLines([
  { text: '出库单编号 No: 41583', confidence: 0.90 },
  { text: '出库单 / Bukti Pengeluaran', confidence: 0.96 },
  { text: '销售员 / Sales: DC 13 ARIEF(28) 配送员 / Kurir:', confidence: 0.93 },
  { text: '店铺 / Toko: KIOS NADYA(8528) 订单时间 / Waktu Pesanan: 2026-10-29 12:22:02', confidence: 0.94 },
  { text: 'Rak Kecil(1672) 打印人员 / Dicetak oleh: ADM 1(34)', confidence: 0.93 },
  { text: '商品名称 / Nama Produk 数量 / 数量 单价 / Harga 总销售额 / 赠送 / Produk', confidence: 0.95 },
  { text: 'Jumlah satuan Omzet gratis', confidence: 0.94 },
  { text: '雪米饼 (Rice Crackers) 30 1,700 51,000 0', confidence: 0.95 },
  { text: '香辣味锅巴 (Crispy Rice 20 1,700 34,000 0', confidence: 0.94 },
  { text: 'Rasa Pedas)', confidence: 0.93 },
  { text: '总金额 / Total: 85,000', confidence: 0.96 },
  { text: '仓库签字 / Gudang: 配送员签字 / Kurir:', confidence: 0.92 },
  { text: '客户签字 / Pelanggan:', confidence: 0.92 },
]);
expect('Bukti Pengeluaran tanggal 2026-10-29', sr.date, '2026-10-29');
expect('Bukti Pengeluaran jumlah item = 2', sr.items.length, 2);
expect('Bukti Pengeluaran item#1 Mandarin dibuang -> Rice Crackers', sr.items[0]?.itemName, 'Rice Crackers');
expect('Bukti Pengeluaran item#1 qty = 30', sr.items[0]?.quantity, 30);
expect('Bukti Pengeluaran item#1 harga = 1700', sr.items[0]?.hargaBeliSatuan, 1700);
expect('Bukti Pengeluaran item#1 diskon = null', sr.items[0]?.diskon, null);
expect(
  'Bukti Pengeluaran item#2 Alignment A lanjut ke Rasa Pedas',
  sr.items[1]?.itemName,
  'Crispy Rice Rasa Pedas'
);
expect('Bukti Pengeluaran item#2 qty = 20', sr.items[1]?.quantity, 20);
expect('Bukti Pengeluaran item#2 harga = 1700', sr.items[1]?.hargaBeliSatuan, 1700);
expect('Bukti Pengeluaran item#2 diskon = null', sr.items[1]?.diskon, null);

// Simulasi hasil PaddleOCR lang="en" di mana huruf Mandarin terbaca gibberish ASCII di depan kurung (Alignment B).
sr = parseStructuredLines([
  { text: 'k#m / Bukti Pengeluaran', confidence: 0.88 },
  { text: 'Waktu Pesanan: 2026-10-29 12:22:02', confidence: 0.92 },
  { text: 'Nama Produk Jumlah Harga satuan Omzet Produk gratis', confidence: 0.93 },
  { text: 'M4t (Rice Crackers) 30 1,700 51,000 0', confidence: 0.89 },
  { text: 'f#1x (Crispy Rice', confidence: 0.86 },
  { text: 'Rasa Pedas) 20 1,700 34,000 0', confidence: 0.91 },
  { text: 'Total: 85,000', confidence: 0.94 },
]);
expect('Bilingual gibberish PaddleOCR en jumlah item = 2', sr.items.length, 2);
expect('Bilingual gibberish item#1 tanpa M4t -> Rice Crackers', sr.items[0]?.itemName, 'Rice Crackers');
expect(
  'Bilingual gibberish item#2 Alignment B tanpa f#1x -> Crispy Rice Rasa Pedas',
  sr.items[1]?.itemName,
  'Crispy Rice Rasa Pedas'
);

console.log(`\n================ RINGKASAN: ${pass} lulus, ${fail} gagal ================`);
process.exit(fail === 0 ? 0 : 1);
