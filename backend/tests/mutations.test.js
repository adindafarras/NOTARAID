// Menguji transaksi stok, kepemilikan nota dan antrean marketplace.
const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const { createItemSchema } = require("../models/schema");

// Simulasi commit atomik dan retry optimistis, tanpa inisialisasi Firebase.
function memoryFirestore() {
  const documents = new Map();
  let revision = 0;
  let id = 0;
  let failCommit = false;
  let retries = 0;
  const save = (path, value) => {
    const createTime = documents.get(path)?.createTime ?? revision + 1;
    documents.set(path, { value: structuredClone(value), version: ++revision, createTime });
  };
  const snapshot = (ref) => {
    const entry = documents.get(ref.path);
    return { id: ref.id, ref, exists: Boolean(entry), createTime: entry?.createTime, data: () => structuredClone(entry?.value) };
  };
  const refFor = (collection, docId = `generated-${++id}`) => {
    const ref = { id: docId, path: `${collection}/${docId}`, get: async () => snapshot(ref) };
    return ref;
  };
  const query = (name, filters = []) => ({
    select: () => query(name, filters),
    where: (field, operator, value) => {
      assert.equal(operator, "==");
      return query(name, [...filters, [field, value]]);
    },
    get: async () => ({
      docs: [...documents].filter(([path, entry]) => path.startsWith(`${name}/`) &&
        filters.every(([field, value]) => entry.value[field] === value))
        .map(([path]) => snapshot(refFor(name, path.slice(name.length + 1)))),
    }),
  });

  return {
    seed: save,
    data: (path) => documents.get(path)?.value,
    failNextCommit: () => { failCommit = true; },
    retries: () => retries,
    collection: (name) => ({
      doc: (docId) => refFor(name, docId),
      add: async (value) => {
        const ref = refFor(name);
        save(ref.path, value);
        return ref;
      },
      where: query(name).where,
    }),
    async runTransaction(callback) {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const reads = new Map();
        const writes = [];
        const read = async (ref) => {
          assert.equal(writes.length, 0, "all Firestore reads precede writes");
          if (!ref.path) return ref.get();
          const stored = documents.get(ref.path);
          reads.set(ref.path, stored?.version);
          return { id: ref.id, exists: Boolean(stored), createTime: stored?.createTime, data: () => structuredClone(stored?.value) };
        };
        const tx = {
          get: read,
          getAll: (...refs) => Promise.all(refs.map(read)),
          set: (ref, value) => writes.push(["set", ref.path, value]),
          create: (ref, value) => writes.push(["create", ref.path, value]),
          update: (ref, value) => writes.push(["update", ref.path, value]),
          delete: (ref) => writes.push(["delete", ref.path]),
        };
        const result = await callback(tx);
        if ([...reads].some(([path, version]) => documents.get(path)?.version !== version)) {
          retries += 1;
          continue;
        }
        if (failCommit) {
          failCommit = false;
          throw new Error("simulated commit failure");
        }
        for (const [operation, path] of writes) {
          if (operation === "update") assert.ok(documents.has(path));
          if (operation === "create") assert.ok(!documents.has(path));
        }
        for (const [operation, path, value] of writes) {
          if (operation === "delete") documents.delete(path);
          else if (operation === "update") save(path, { ...documents.get(path).value, ...value });
          else save(path, value);
        }
        return result;
      }
      throw new Error("too many retries");
    },
  };
}

let fake;
const firebasePath = require.resolve("../firebase");
require.cache[firebasePath] = {
  id: firebasePath,
  filename: firebasePath,
  loaded: true,
  exports: { get db() { return fake; } },
};

const account = "test-owner";
const productId = `${account}_teh`;
const productPath = `products/${productId}`;
const receiptPath = "receipts/nota-uji";
const date = "2026-12-17";
const item = (fields = {}) => createItemSchema({ itemName: "Teh", qty: 2, hargaBeli: 4000, markupPercent: 20, ...fields });
let service;

beforeEach(() => {
  fake = memoryFirestore();
  delete require.cache[require.resolve("../services/firestoreService")];
  service = require("../services/firestoreService");
  fake.seed(receiptPath, { userId: account, status: "Draft", date, items: [item(), item({ qty: 3, hargaBeli: 5000 })] });
  fake.seed(productPath, { userId: account, itemName: "Teh", stok: 10, hargaBeli: 3000, kategori: "Minuman" });
});

test("marketplace jobs claim each platform once, isolate users and preserve a failed platform cache", async (t) => {
  const settings = { MARKETPLACE_SOURCE: "sample", MARKETPLACE_PLATFORMS: "shopee,tokopedia" };
  for (const [key, value] of Object.entries(settings)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  const { requestJobs } = require("../services/marketplaceJobs");
  const { nextJob, finish } = require("../scripts/marketplaceWorker");
  const old = { userId: account, productId, source: "sample", scrapedAt: "2020-01-01T00:00:00Z" };
  fake.seed("marketplace_prices/old-shopee", { ...old, platform: "shopee", harga: 50000 });
  fake.seed("marketplace_prices/old-tokopedia", { ...old, platform: "tokopedia", harga: 60000 });
  fake.seed("marketplace_prices/live-shopee", { ...old, source: "live", platform: "shopee", harga: 61000 });
  fake.seed("marketplace_prices/other-shopee", { ...old, userId: "other", platform: "shopee", harga: 62000 });
  await assert.rejects(requestJobs("other", productId, true), { status: 404 });
  const requests = await Promise.all([requestJobs(account, productId, true), requestJobs(account, productId, true)]);
  assert.ok(requests.every(({ jobs }) => jobs.every(job => job.status === "queued")));
  const claimed = await Promise.all([nextJob(), nextJob()]);
  assert.deepEqual(new Set(claimed.map(job => job.platform)), new Set(["shopee", "tokopedia"]));
  const shopee = claimed.find(job => job.platform === "shopee");
  await finish({ ...shopee, token: "old-worker" }, [{ harga: 1 }]);
  assert.equal(fake.data("marketplace_prices/old-shopee").harga, 50000);
  await finish(shopee, [{ harga: 54000, scrapedAt: old.scrapedAt }]);
  await finish(claimed.find(job => job.platform === "tokopedia"), []);
  const data = await service.getMarketplacePrices(account, productId);
  assert.deepEqual(data.map(row => row.harga).sort(), [54000, 60000]);
  assert.equal(fake.data("marketplace_prices/live-shopee").harga, 61000);
  assert.equal(fake.data("marketplace_prices/other-shopee").harga, 62000);
  const cached = await requestJobs(account, productId, true);
  assert.deepEqual(cached.jobs.map(job => job.status), ["done", "failed"]);
  assert.equal(await nextJob(), null);
});

test("recorded marketplace prices stay scoped to their account and survive a successful refresh", async (t) => {
  const flags = { MARKETPLACE_SOURCE: "live", MARKETPLACE_PLATFORMS: "shopee", MARKETPLACE_PROVIDER: "browser" };
  for (const [name, value] of Object.entries(flags)) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
  }
  const jobsPath = require.resolve("../services/marketplaceJobs");
  const workerPath = require.resolve("../scripts/marketplaceWorker");
  delete require.cache[jobsPath];
  delete require.cache[workerPath];
  const { saveObservedPrice, requestJobs } = require(jobsPath);
  const { nextJob, finish } = require(workerPath);
  const listing = {
    url: "https://shopee.co.id/product/100/200?tracking=one",
    namaProduk: "Teh 24 pcs",
    namaToko: "Toko uji",
    harga: 24000,
    isiPerKemasan: 24,
  };
  await assert.rejects(saveObservedPrice("another-account", productId, listing), { status: 404 });
  await assert.rejects(saveObservedPrice(account, productId, { ...listing, url: "https://shopee.co.id.evil.test/product/100/200" }), { status: 400 });
  await assert.rejects(saveObservedPrice(account, productId, { ...listing, harga: 0 }), { status: 400 });
  const first = await saveObservedPrice(account, productId, listing);
  const updated = await saveObservedPrice(account, productId, {
    ...listing, url: "https://www.shopee.co.id/product/100/200?tracking=two", harga: 23000,
  });
  const unknown = await saveObservedPrice(account, productId, {
    ...listing, url: "https://www.tokopedia.com/toko-uji/teh-uji", isiPerKemasan: null,
  });
  assert.equal(first.id, updated.id);
  assert.equal(unknown.statusIsi, "tidak_pasti");
  assert.equal((await requestJobs(account, productId, true)).jobs[0].status, "queued");
  const job = await nextJob();
  await finish(job, [{ harga: 30000 }]);
  const prices = await service.getMarketplacePrices(account, productId);
  assert.equal(prices.length, 3);
  assert.equal(prices.find(row => row.id === updated.id).harga, 23000);
  assert.equal(prices.find(row => row.id === updated.id).entryMethod, "manual");
  assert.equal(prices.find(row => row.id === unknown.id).platform, "tokopedia");
});

test("provider jobs wait for a configured token and skip the browser job cooldown", async (t) => {
  const settings = { MARKETPLACE_SOURCE: "live", MARKETPLACE_PLATFORMS: "shopee", MARKETPLACE_PROVIDER: "apify", APIFY_API_TOKEN: "" };
  for (const [name, value] of Object.entries(settings)) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
  }
  const jobsPath = require.resolve("../services/marketplaceJobs");
  delete require.cache[jobsPath];
  const { requestJobs } = require(jobsPath);
  const missing = await requestJobs(account, productId, true);
  assert.equal(missing.jobs[0].errorCode, "provider_unconfigured");
  assert.equal((await fake.collection("scrape_jobs").where("status", "==", "queued").get()).docs.length, 0);
  process.env.MARKETPLACE_PROVIDER = "browser";
  await requestJobs(account, productId, true);
  process.env.MARKETPLACE_PROVIDER = "apify";
  process.env.APIFY_API_TOKEN = "test-only";
  assert.equal((await requestJobs(account, productId, true)).jobs[0].status, "queued");
  const queued = await fake.collection("scrape_jobs").where("status", "==", "queued").get();
  assert.deepEqual(queued.docs.map(doc => doc.data().provider).sort(), ["apify", "browser"]);
  delete require.cache[require.resolve("../scripts/marketplaceWorker")];
  const { nextJob, finish } = require("../scripts/marketplaceWorker");
  const job = await nextJob();
  const listing = { namaProduk: "ABC", harga: 27000, url: "https://shopee.co.id/product/12/34", scrapedAt: new Date().toISOString() };
  const count = await finish(job, [listing, { ...listing, url: listing.url + "?utm_source=abc" }, { ...listing, harga: null }]);
  assert.equal(count, 1);
  assert.equal((await requestJobs(account, productId)).jobs[0].status, "done");
  fake.seed(productPath, {userId:account, itemName:"Nama baru"});
  assert.equal((await requestJobs(account, productId, true)).jobs[0].status,"queued");
  assert.deepEqual(await service.getMarketplacePrices(account,productId), []);
});

test("system profile requests wait for setup and retry after the operator renews a session", async (t) => {
  const { mkdtempSync, mkdirSync, writeFileSync, unlinkSync, rmdirSync, utimesSync } = require("node:fs");
  const { join } = require("node:path");
  const root = mkdtempSync(join(require("node:os").tmpdir(), "notaraid-session-"));
  const directory = join(root, "tokopedia");
  const marker = join(directory, ".session-ready");
  const flags = { MARKETPLACE_SOURCE: "live", MARKETPLACE_PROVIDER: "system_browser",
    MARKETPLACE_PLATFORMS: "tokopedia", MARKETPLACE_PROFILE_ROOT: root };
  for (const [name, value] of Object.entries(flags)) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
  }
  t.after(() => { unlinkSync(marker); rmdirSync(directory); rmdirSync(root); });
  const jobsPath = require.resolve("../services/marketplaceJobs");
  const workerPath = require.resolve("../scripts/marketplaceWorker");
  delete require.cache[jobsPath];
  delete require.cache[workerPath];
  const { requestJobs } = require(jobsPath);
  const { finish, nextJob } = require(workerPath);
  mkdirSync(directory);
  assert.equal((await requestJobs(account, productId, true)).jobs[1].errorCode, "session_required");
  assert.equal(await nextJob(), null);
  writeFileSync(marker, "operator-ready");
  assert.equal((await requestJobs(account, productId, true)).jobs[1].status, "queued");
  await finish(await nextJob(), [], "session_required");
  assert.equal((await requestJobs(account, productId, true)).jobs[1].status, "failed");
  const newer = new Date(Date.now() + 2000);
  utimesSync(marker, newer, newer);
  assert.equal((await requestJobs(account, productId, true)).jobs[1].status, "queued");
});

test("parallel finalization commits stock once and preserves the last price for repeated products", async () => {
  await Promise.all([service.verifyReceipt(account, "nota-uji"), service.verifyReceipt(account, "nota-uji")]);
  assert.equal(fake.data(productPath).stok, 15);
  assert.equal(fake.data(productPath).hargaBeli, 5000);
  assert.equal(fake.data(productPath).kategori, "Minuman");
  assert.equal(fake.data(receiptPath).status, "Terverifikasi");
  assert.ok(fake.retries() > 0);

  await service.addItemToReceipt(account, "nota-uji", item());
  await service.verifyReceipt(account, "nota-uji");
  assert.equal(fake.data(productPath).stok, 17);
});

test("a competing item edit does not undo stock synchronization", async () => {
  await Promise.all([
    service.verifyReceipt(account, "nota-uji"),
    service.updateItemMargin(account, "nota-uji", 0, 25),
  ]);
  assert.ok(fake.data(receiptPath).items.every((row) => row.stockSynced));
  assert.equal(fake.data(receiptPath).items[0].markupPercent, 25);
  await service.verifyReceipt(account, "nota-uji");
  assert.equal(fake.data(productPath).stok, 15);
});

test("failed finalization leaves both receipt and stock intact", async () => {
  fake.failNextCommit();
  await assert.rejects(service.verifyReceipt(account, "nota-uji"), /commit failure/);
  assert.equal(fake.data(receiptPath).status, "Draft");
  assert.equal(fake.data(productPath).stok, 10);
});

test("concurrent expiry reports cannot overdraw stock and deletion restores it once", async () => {
  const reports = await Promise.allSettled([
    service.addExpiredLog(account, productId, { quantity: 6, date }),
    service.addExpiredLog(account, productId, { quantity: 6, date }),
  ]);
  assert.equal(reports.filter(({ status }) => status === "fulfilled").length, 1);
  const { id } = reports.find(({ status }) => status === "fulfilled").value;
  assert.equal(fake.data(productPath).stok, 4);
  assert.equal(fake.data(`expired_logs/${id}`).totalRugi, 18000);

  fake.failNextCommit();
  await assert.rejects(service.deleteExpiredLog(account, id), /commit failure/);
  assert.equal(fake.data(productPath).stok, 4);
  assert.ok(fake.data(`expired_logs/${id}`));

  const deletes = await Promise.allSettled([service.deleteExpiredLog(account, id), service.deleteExpiredLog(account, id)]);
  assert.equal(deletes.filter(({ status }) => status === "fulfilled").length, 1);
  assert.deepEqual(deletes.find(({ status }) => status === "fulfilled").value, { id, stockRestored: true });
  assert.equal(fake.data(productPath).stok, 10);
  assert.equal(fake.data(`expired_logs/${id}`), undefined);
});

test("deleting logs reports whether stock was restored and respects ownership", async () => {
  fake.seed("expired_logs/orphan", { userId: account, productId: "missing", quantity: 6 });
  fake.seed("expired_logs/foreign", { userId: "other-owner", productId, quantity: 6 });
  fake.seed("products/foreign", { userId: "other-owner", stok: 3 });
  fake.seed("expired_logs/stale-reference", { userId: account, productId: "foreign", quantity: 6 });
  fake.seed("expired_logs/old-product", { userId: account, productId: "reused-id", quantity: 4 });
  fake.seed("products/reused-id", { userId: account, stok: 1 });
  assert.deepEqual(await service.deleteExpiredLog(account, "orphan"), { id: "orphan", stockRestored: false });
  assert.equal(fake.data("expired_logs/orphan"), undefined);
  assert.deepEqual(await service.deleteExpiredLog(account, "stale-reference"), { id: "stale-reference", stockRestored: false });
  assert.deepEqual(await service.deleteExpiredLog(account, "old-product"), { id: "old-product", stockRestored: false });
  assert.equal(fake.data("products/reused-id").stok, 1);
  assert.equal(fake.data("products/foreign").stok, 3);
  await assert.rejects(service.deleteExpiredLog(account, "foreign"), { status: 404 });
  assert.ok(fake.data("expired_logs/foreign"));
  assert.equal(fake.data(productPath).stok, 10);
});

test("public receipt creation forces Draft while preserving OCR and an explicit synthetic job", async () => {
  const draft = await service.addReceipt(account, {
    date, supplierName: "Nota OCR", status: "Terverifikasi", isSynthetic: true, ocrRawText: "fixture", items: [],
  });
  assert.equal(draft.status, "Draft");
  assert.equal(draft.isSynthetic, false);
  assert.equal(draft.ocrRawText, "fixture");
  assert.deepEqual(draft.items, []);

  const flagged = await service.addReceipt(account, { date, items: [item({ stockSynced: true, marginDivalidasi: true })] });
  assert.equal(flagged.items[0].stockSynced, false);
  assert.equal(flagged.items[0].marginDivalidasi, false);
  const synthetic = await service.addReceipt(account, { date, items: [item()] }, { synthetic: true });
  assert.equal(synthetic.status, "Terverifikasi");
  assert.equal(synthetic.isSynthetic, true);
});

test("invalid dates, amounts, stock and discounts fail without modifying stored data", async () => {
  const invalid = [
    () => service.addReceipt(account, { items: [{ ...item(), qty: Infinity }] }),
    () => service.addReceipt(account, { items: {} }),
    () => service.updateReceiptDate(account, "nota-uji", "2026-02-30"),
    () => service.updateItemMargin(account, "nota-uji", 0, ""),
    () => service.updateAllItemsMargin(account, "nota-uji", 101),
    () => service.updateReceiptItem(account, "nota-uji", 0, { diskon: 8001 }),
    () => service.setOperationalExpense(account, { monthYear: "2026-13", biayaOperasional: 150 }),
    () => service.setOperationalExpense(account, { monthYear: "2026-12", pendapatanLain: false }),
    () => service.upsertProduct(account, { id: productId, stok: -1 }),
    () => service.addExpiredLog(account, productId, { quantity: true, date }),
  ];
  for (const apply of invalid) await assert.rejects(apply, { status: 400 });
  await assert.rejects(service.upsertProduct(account, { id: "missing", itemName: "Produk" }), { status: 404 });
  assert.equal(fake.data(productPath).stok, 10);
  assert.equal(fake.data(receiptPath).items[0].markupPercent, 20);

  fake.seed(receiptPath, { userId: account, status: "Draft", items: [item({ diskon: 8001 })] });
  await assert.rejects(service.verifyReceipt(account, "nota-uji"), { status: 400 });
  assert.equal(fake.data(productPath).stok, 10);
});

test("legitimate zero cost and very small package conversion rounding still finalize", async () => {
  fake.seed(receiptPath, { userId: account, status: "Draft", items: [
    item({ qty: 49, hargaBeli: 1000 / 49, diskon: 1000 }),
    item({ qty: 1, hargaBeli: 0 }),
  ] });
  const finalized = await service.verifyReceipt(account, "nota-uji");
  assert.equal(finalized.totalBelanja, 0);
  assert.equal(fake.data(productPath).stok, 60);
});

test("changing a verified quantity applies only the delta and removing the item reverses its remainder", async () => {
  const first = await service.verifyReceipt(account, "nota-uji");
  assert.deepEqual(first.items[0].stockAllocation, {
    productId,
    quantity: 2,
    revision: fake.data(productPath).stockRevision,
  });
  const updated = await service.updateReceiptItem(account, "nota-uji", 0, { qty: 1 });
  assert.equal(updated.item.stockAllocation.quantity, 1);
  assert.equal(fake.data(productPath).stok, 14);

  await service.updateAllItemsMargin(account, "nota-uji", 25);
  await service.verifyReceipt(account, "nota-uji");
  assert.equal(fake.data(productPath).stok, 14);
  await service.deleteReceiptItem(account, "nota-uji", 0);
  assert.equal(fake.data(productPath).stok, 13);
  await service.deleteReceipt(account, "nota-uji");
  assert.equal(fake.data(productPath).stok, 10);
  assert.equal(fake.data(receiptPath), undefined);
});

test("moving an item transfers stock between products without overriding the destination's catalog price", async () => {
  const coffeeId = `${account}_kopi`;
  const coffeePath = `products/${coffeeId}`;
  fake.seed(coffeePath, { userId: account, itemName: "Kopi", stok: 7, hargaBeli: 8000 });
  await service.verifyReceipt(account, "nota-uji");
  const result = await service.updateReceiptItem(account, "nota-uji", 0, { itemName: "Kopi", qty: 4 });
  assert.equal(fake.data(productPath).stok, 13);
  assert.equal(fake.data(coffeePath).stok, 11);
  assert.equal(fake.data(coffeePath).hargaBeli, 8000);
  assert.equal(result.item.stockAllocation.productId, coffeeId);
  assert.equal(result.item.stockAllocation.quantity, 4);

  await service.updateReceiptItem(account, "nota-uji", 0, { itemName: "Kakao", qty: 3 });
  assert.equal(fake.data(coffeePath).stok, 7);
  assert.equal(fake.data(`products/${account}_kakao`).stok, 3);
  await service.deleteReceipt(account, "nota-uji");
  assert.equal(fake.data(productPath).stok, 10);
  assert.equal(fake.data(`products/${account}_kakao`).stok, 0);
});

test("removing a verified receipt reverses repeated product allocations in a single commit", async () => {
  await service.verifyReceipt(account, "nota-uji");
  fake.failNextCommit();
  await assert.rejects(service.deleteReceipt(account, "nota-uji"), /commit failure/);
  assert.equal(fake.data(productPath).stok, 15);
  assert.equal(fake.data(receiptPath).items.length, 2);

  const deletions = await Promise.allSettled([
    service.deleteReceipt(account, "nota-uji"), service.deleteReceipt(account, "nota-uji"),
  ]);
  assert.equal(deletions.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(fake.data(productPath).stok, 10);
  assert.equal(fake.data(receiptPath), undefined);
});

test("legacy receipts require explicit approval to change their recorded quantity without changing stock", async () => {
  fake.seed(receiptPath, { userId: account, status: "Terverifikasi", items: [item({ stockSynced: true })] });
  await service.updateReceiptItem(account, "nota-uji", 0, { markupPercent: 30 });
  await service.verifyReceipt(account, "nota-uji");
  assert.equal(fake.data(receiptPath).items[0].stockAllocation, undefined);
  await assert.rejects(service.updateReceiptItem(account, "nota-uji", 0, { qty: 4 }), { status: 409, code: "STOCK_ADJUSTMENT_REQUIRED" });
  assert.equal(fake.data(receiptPath).items[0].qty, 2);
  const updated = await service.updateReceiptItem(account, "nota-uji", 0, { qty: 4 }, { skipStockAdjustment: true });
  assert.equal(updated.stockAdjustmentSkipped, true);
  assert.equal(fake.data(receiptPath).items[0].qty, 4);
  await assert.rejects(service.deleteReceipt(account, "nota-uji"), { status: 409 });
  assert.equal((await service.deleteReceipt(account, "nota-uji", { skipStockAdjustment: true })).stockAdjustmentSkipped, true);
  assert.equal(fake.data(productPath).stok, 10);
});

test("manual stock changes and insufficient stock block automatic reversal", async () => {
  await service.verifyReceipt(account, "nota-uji");
  await service.upsertProduct(account, { id: productId, stok: 12 });
  await assert.rejects(service.deleteReceiptItem(account, "nota-uji", 0), { status: 409 });
  const corrected = await service.updateReceiptItem(account, "nota-uji", 0, { qty: 3 }, { skipStockAdjustment: true });
  assert.equal(corrected.item.stockAllocation, undefined);
  assert.equal(corrected.item.stockSynced, true);
  assert.equal(fake.data(productPath).stok, 12);

  fake.seed(receiptPath, { userId: account, status: "Draft", items: [item({ qty: 5 })] });
  await service.verifyReceipt(account, "nota-uji");
  await service.addExpiredLog(account, productId, { date, quantity: 15 });
  await assert.rejects(service.deleteReceipt(account, "nota-uji"), { status: 409 });
  assert.equal(fake.data(productPath).stok, 2);
  assert.equal(fake.data(receiptPath).items.length, 1);
});

test("a deleted or replaced product blocks automatic reversal of the entire receipt", async () => {
  const coffeeId = `${account}_kopi`;
  const coffeePath = `products/${coffeeId}`;
  fake.seed(receiptPath, { userId: account, status: "Draft", items: [item(), item({ itemName: "Kopi", qty: 4 })] });
  await service.verifyReceipt(account, "nota-uji");
  await fake.runTransaction(async (tx) => tx.delete(fake.collection("products").doc(coffeeId)));

  await assert.rejects(service.deleteReceipt(account, "nota-uji"), { status: 409 });
  assert.equal(fake.data(productPath).stok, 12);
  assert.equal(fake.data(receiptPath).items.length, 2);
  await service.verifyReceipt(account, "nota-uji");
  assert.equal(fake.data(coffeePath), undefined);

  await service.upsertProduct(account, { itemName: "Kopi", stok: 1 });
  await assert.rejects(service.deleteReceipt(account, "nota-uji"), { status: 409 });
  assert.equal(fake.data(coffeePath).stok, 1);
  assert.equal(fake.data(productPath).stok, 12);
});

test("server-owned stock snapshots ignore client payloads and pending items do not alter stock before finalization", async () => {
  await service.verifyReceipt(account, "nota-uji");
  const forged = { productId: "different", quantity: 100, revision: "someone-elses" };
  const added = await service.addItemToReceipt(account, "nota-uji", { ...item(), stockAllocation: forged });
  assert.equal(added.item.stockAllocation, undefined);
  await service.updateReceiptItem(account, "nota-uji", added.itemIndex, { qty: 8, stockAllocation: forged });
  await service.deleteReceiptItem(account, "nota-uji", added.itemIndex);
  assert.equal(fake.data(productPath).stok, 15);
  const result = await service.updateReceiptItem(account, "nota-uji", 0, { stockAllocation: forged });
  assert.equal(result.item.stockAllocation.productId, productId);
  assert.equal(result.item.stockAllocation.quantity, 2);
});

test("invoice price follows the latest verified purchase using recorded IDs and legacy product slugs", () => {
  const product = { id: productId, itemName: "Teh baru", hargaBeli: 813, stok: 35 };
  const note = (id, date, items, extra = {}) => ({ id, date, items, userId: account, status: "Terverifikasi", ...extra });
  const packing = { itemName: "Nama OCR berbeda", qty: 48, hargaBeli: 820, diskon: 336, isiPerSatuan: 24, satuanKemasan: "Box" };
  const receipts = [
    note("older", "2026-11-20", [item({ itemName: "Teh", hargaBeli: 800 })]),
    note("own", "2026-12-05", [item({ ...packing, stockAllocation: { productId } })]),
    note("draft", "2026-12-16", [item()], { status: "Draft" }),
    note("synthetic", "2026-12-17", [item()], { isSynthetic: true }),
    note("foreign", "2026-12-17", [item({ stockAllocation: { productId } })], { userId: "other" }),
  ];
  const [result] = service.attachLatestInvoicePrices(account, [product], receipts);
  assert.deepEqual(result.invoicePrice, { price: 19680, unit: "Box", packageSize: 24, netUnitPrice: 813, receiptId: "own", date: "2026-12-05", supplierName: "" });
  assert.equal(result.hargaBeli, 813);
  assert.equal(result.stok, 35);

  const [legacy] = service.attachLatestInvoicePrices(account, [product], [receipts[0]]);
  assert.equal(legacy.invoicePrice.price, 800);
  assert.equal(service.attachLatestInvoicePrices(account, [product], [receipts[2]])[0].invoicePrice, null);
});

test("concurrent image pages are preserved and another owner cannot append", async () => {
  await Promise.all(["page1","page2"].map(page => service.addReceiptImage(account,"nota-uji",page)));
  assert.deepEqual(fake.data(receiptPath).imageUrls.sort(), ["page1","page2"]);
  await assert.rejects(service.addReceiptImage("other","nota-uji","page3"));
});

test("synthetic cleanup requires an explicit flag, date, owner and no stock changes", () => {
  const { eligible } = require("../scripts/deleteSyntheticReceipts");
  const row = { userId: account, status:"Terverifikasi", createdAt: date, items:[], imageUrls:["nota.png"] };
  assert.equal(eligible(row,account,0),false);
  row.isSynthetic = true;
  assert.equal(eligible(row,account,0),true);
  assert.equal(eligible(row,"other",0),false);
  assert.equal(eligible(row,account,Date.parse("2027-01-01")),false);
  row.items.push({ stockSynced:true });
  assert.equal(eligible(row,account,0),false);
});

test("image paths cannot cross account folders", () => {
  const { objectPath } = require("../services/storageService");
  const name = require("node:crypto").randomUUID()+".png";
  assert.notEqual(objectPath(account,name),objectPath("other",name));
  assert.throws(() => objectPath(account,"../"+name));
});
