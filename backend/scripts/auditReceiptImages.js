// Inventaris baca-saja referensi lama sebelum migrasi Storage. Tidak membaca isi gambar.
const { db } = require('../firebase');
async function main() {
  const counts = { documents: 0, legacy: 0, privateRefs: 0, other: 0, ownerMissing: 0, shared: 0 };
  const owners = new Map();
  for await (const doc of db.collection('receipts').select('userId','imageUrl','imageUrls').stream()) {
    const row = doc.data();
    counts.documents++;
    if (!row.userId) counts.ownerMissing++;
    const images = Array.isArray(row.imageUrls) ? row.imageUrls : [];
    for (const url of new Set([...images,row.imageUrl].filter(Boolean))) {
      if (/^https:\/\/storage\.googleapis\.com\//.test(url)) {
        counts.legacy++;
        if (owners.has(url) && owners.get(url) !== row.userId) counts.shared++;
        owners.set(url,row.userId);
      } else if (/^\/receipt-images\//.test(url)) counts.privateRefs++;
      else counts.other++;
    }
  }
  console.log(counts);
  if (process.argv.includes('--metadata')) {
    const bucket = await require('../services/storageService').resolveBucket();
    const [meta] = await bucket.getMetadata();
    const prefix = 'https://storage.googleapis.com/' + bucket.name + '/';
    const protection = { uniform: !!meta.iamConfiguration?.uniformBucketLevelAccess?.enabled,
      publicAccessPrevention: meta.iamConfiguration?.publicAccessPrevention, publicRead: 0, checked: 0, failed: 0 };
    for (const url of [...owners.keys()].slice(0, 5)) {
      if (!url.startsWith(prefix)) continue;
      try {
        const [acl] = await bucket.file(url.slice(prefix.length)).acl.get();
        protection.checked++;
        if (acl.some(rule=>rule.entity==='allUsers' && rule.role==='READER')) protection.publicRead++;
      } catch { protection.failed++; }
    }
    console.log(protection);
  }
}
main().catch(error => { console.error('Audit gagal', error.code); process.exitCode=1; }).finally(() => db.terminate());
