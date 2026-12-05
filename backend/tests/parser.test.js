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
const { assertReceiptReadyToFinalize } = require('../services/receiptValidation');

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

console.log(`\n================ RINGKASAN: ${pass} lulus, ${fail} gagal ================`);
process.exit(fail === 0 ? 0 : 1);
