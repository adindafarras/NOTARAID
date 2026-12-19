// Migrasi bertahap foto nota. Manifest lokal memungkinkan verifikasi dan pengulangan setelah interupsi.
const { db } = require('../firebase');
const { resolveBucket, objectPath, readImage } = require('../services/storageService');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const manifest = path.join(__dirname, 'output', 'private-migration.json');
const mode = process.argv[2] || 'check';
const hash = (data, algorithm='sha256') => createHash(algorithm).update(data).digest('base64');
const urls = r => [...new Set([r.imageUrl, ...(r.imageUrls || [])].filter(Boolean))];
const fields = r => ({imageUrl:r.imageUrl, imageUrls:r.imageUrls});
const json = x => JSON.stringify(x);
function business(r) {
  const {imageUrl, imageUrls, ...data} = r;
  return hash(JSON.stringify(data, (_,v)=>v && v.constructor===Object ? Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))) : v));
}

// Batasi jumlah unduhan simultan dan tunggu semua proses sebelum keluar.
async function pool(items, fn) {
  const queue = items.slice();
  let failure;
  await Promise.all(Array.from({length:6},async () => {
    while(queue.length && !failure) {
      const item = queue.shift();
      try { await fn(item); } catch (e) { failure = e; }
    }
  }));
  if (failure) throw failure;
}

// Uji pengendali nyata dengan UID dari snapshot, tanpa membuat sesi login atas nama pengguna.
async function preview(uid, name, expected) {
  let code, bytes;
  const res = { set(){}, type(){return this;}, send(b){code=200; bytes=b;}, sendStatus(s){code=s;} };
  await readImage({user:{uid},params:{name}}, res);
  if (!expected) return assert.equal(code,404);
  assert.equal(code,200);
  assert.equal(hash(bytes,'md5'),expected);
  const meta=await sharp(bytes).metadata();
  assert.ok(meta.width && meta.height && ['jpeg','png'].includes(meta.format));
}
function privateAcl(meta) {
  return Array.isArray(meta.acl) && !meta.acl.some(a=>['allUsers','allAuthenticatedUsers'].includes(a.entity)) &&
    !meta.metadata?.firebaseStorageDownloadTokens;
}
async function run() {
  assert.ok(['check','stage','commit','revoke','verify'].includes(mode));
  const bucket=await resolveBucket();
  const prefix='https://storage.googleapis.com/'+bucket.name+'/';
  const [policy]=await bucket.iam.getPolicy();
  assert.ok(!policy.bindings.some(r=>r.members.some(v=>['allUsers','allAuthenticatedUsers'].includes(v))));
  const docs=await db.collection('receipts').get();
  const current=new Map(docs.docs.map(d=>[d.id,d]));
  const list=async folder=>new Map((await bucket.getFiles({prefix:folder+'/',projection:'full'}))[0].map(f=>[f.name,f.metadata]));
  const originals=await list('receipts');
  let plan;
  if(fs.existsSync(manifest)) plan=JSON.parse(fs.readFileSync(manifest,'utf8'));
  else {
    assert.ok(['check','stage'].includes(mode));
    plan={bucket:bucket.name,docs:[],images:[]};
    const seen=new Set();
    for(const d of docs.docs){
      const r=d.data();
      assert.ok(r.userId);
      const replacements=new Map();
      for(const url of urls(r)){
        if(url.startsWith('/receipt-images/')) continue;
        assert.ok(url.startsWith(prefix) && !seen.has(url));
        seen.add(url);
        const old=url.slice(prefix.length);
        assert.match(old,/^receipts\/[0-9]+-[a-z0-9]+\.(jpg|jpeg|png)$/i);
        const meta=originals.get(old);
        assert.ok(meta?.md5Hash && ['image/jpeg','image/png'].includes(meta.contentType));
        const name=randomUUID()+(meta.contentType==='image/png'?'.png':'.jpg');
        plan.images.push({uid:r.userId,old,name,md5:meta.md5Hash,generation:meta.generation});
        replacements.set(url,'/receipt-images/'+name);
      }
      if(!replacements.size) continue;
      const changes={};
      if(r.imageUrl) changes.imageUrl=replacements.get(r.imageUrl)||r.imageUrl;
      if(r.imageUrls) changes.imageUrls=r.imageUrls.map(u=>replacements.get(u)||u);
      plan.docs.push({id:d.id,uid:r.userId,before:fields(r),after:changes,business:business(r)});
    }
    if(mode==='stage'){
      assert.ok(plan.docs.length && plan.docs.length<=500);
      fs.mkdirSync(path.dirname(manifest),{recursive:true});
      fs.writeFileSync(manifest,json(plan),{flag:'wx',mode:0o600});
    }
  }
  assert.equal(plan.bucket,bucket.name);
  const users=[...new Set(plan.images.map(i=>i.uid))];
  console.log(mode,{docs:plan.docs.length,images:plan.images.length,users:users.length});
  if(mode==='check')return;
  const targets=await list('private-receipts');
  for(const p of plan.docs){
    const r=current.get(p.id).data();
    assert.equal(r.userId,p.uid);
    assert.equal(business(r),p.business);
    assert.equal(json(fields(r)),json(['stage','commit'].includes(mode)?p.before:p.after));
  }
  for(const i of plan.images){
    const old=originals.get(i.old);
    assert.equal(old.generation,i.generation);
    assert.equal(old.md5Hash,i.md5);
    if(mode!=='stage'){
      const target=targets.get(objectPath(i.uid,i.name));
      assert.ok(target && target.md5Hash===i.md5 && privateAcl(target));
    }
    if(mode==='verify')assert.ok(privateAcl(old));
  }
  if(mode==='stage'||mode==='verify'){
    let count=0;
    await pool(plan.images,async i=>{
      const dest=objectPath(i.uid,i.name);
      const target=bucket.file(dest);
      if(mode==='stage' && !targets.has(dest)){
        const src=bucket.file(i.old,{generation:i.generation});
        await src.copy(target,{predefinedAcl:'private',cacheControl:'private, no-store',metadata:{},preconditionOpts:{ifGenerationMatch:0}});
      }
      const meta=targets.get(dest)||(await target.getMetadata({projection:'full'}))[0];
      assert.ok(privateAcl(meta) && meta.md5Hash===i.md5);
      await preview(i.uid,i.name,i.md5);
      if(++count%50===0)console.log('verified',count);
    });
    for(const uid of users){
      const other=plan.images.find(i=>i.uid!==uid);
      if(other)await preview(uid,other.name);
    }
    console.log('previews',count,'cross-owner checks',users.length);
  }
  if(mode==='commit'){
    const batch=db.batch();
    for(const p of plan.docs){
      const d=current.get(p.id);
      batch.update(d.ref,p.after,{lastUpdateTime:d.updateTime});
    }
    console.log('updated',(await batch.commit()).length);
  }
  if(mode==='revoke'){
    const refs=new Set(docs.docs.flatMap(d=>urls(d.data())));
    for(const i of plan.images)assert.ok(!refs.has(prefix+i.old));
    let revoked=0;
    await pool(plan.images,async i=>{
      const old=originals.get(i.old);
      if(!old.acl.some(a=>a.entity==='allUsers'))return;
      await bucket.file(i.old,{generation:i.generation}).acl.delete({entity:'allUsers'});
      revoked++;
    });
    console.log('revoked',revoked);
  }
}
run().catch(e=>{ console.error('Stopped',e.code||e.name,e.stack?.split('\n').filter(l=>l.includes('privateReceiptBatch.js:')).slice(-1));process.exitCode=1; }).finally(()=>db.terminate());
