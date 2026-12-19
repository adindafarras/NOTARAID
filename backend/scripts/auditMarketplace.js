// Audit baca-saja untuk riwayat Actor dan ringkasan koleksi tanpa identitas pengguna.
require('dotenv').config({path: require('node:path').join(__dirname, '../.env'),quiet:true});
const {db}=require('../firebase');
async function read(path) {
  const r=await fetch('https://api.apify.com/v2/'+path,{headers:{Authorization:'Bearer '+process.env.APIFY_API_TOKEN},signal:AbortSignal.timeout(15000)});
  if(!r.ok) throw Error('HTTP '+r.status);
  return r.json();
}
async function inspectActor(platform) {
  const actor=process.env['APIFY_'+platform+'_ACTOR'];
  const runs=(await read('acts/'+encodeURIComponent(actor)+'/runs?desc=1&limit=5')).data.items;
  console.log(platform,runs.map(r=>r.status));
  const stored = await db.collection('marketplace_prices').where('platform','==',platform.toLowerCase()).limit(250).get();
  const saved = stored.docs.map(d=>d.data());
  const cwd = require('node:path').resolve(__dirname,'../../marketplace-worker');
  const python = process.env.MARKETPLACE_PYTHON || require('node:path').join(cwd,process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python');
  for (const run of runs.filter(r=>r.status==='SUCCEEDED')) {
    const rows=[];
    for(let offset=0; offset<100; offset+=10){
      const page=await read('datasets/'+encodeURIComponent(run.defaultDatasetId)+'/items?limit=10&offset='+offset);
      rows.push(...page);
      if(page.length<10) break;
    }
    const replay = require('node:child_process').spawnSync(python,['-c',`
import json, sys
from marketplace_provider import normalize_rows
rows=json.load(sys.stdin.buffer)
term=next((r.get("keyword") or r.get("searchTerm") for r in rows if r.get("keyword") or r.get("searchTerm")),None)
print(json.dumps(normalize_rows(sys.argv[1],term,rows,"") if term else []))
`,platform.toLowerCase()],{cwd,input:JSON.stringify(rows),encoding:'utf8',windowsHide:true});
    if(replay.status!==0) throw Error('replay');
    const valid=JSON.parse(replay.stdout).filter(row=>row.harga>0);
    const matched=valid.filter(row=>saved.some(d=>d.url===row.url && d.harga===row.harga));
    console.log(platform,run.finishedAt,'raw',rows.length,'priced',valid.length,'stored URL+price',matched.length,
      'notices/errors', rows.filter(r=>r.notice||r.error).length);
  }
}
async function inspectCollection(name){
  const s=await db.collection(name).limit(250).get();
  const counts={}; const unique=new Set();
  for(const doc of s.docs){
    const d=doc.data();
    const key=[d.provider||d.entryMethod,d.platform,d.status,d.errorCode].join('/');
    counts[key]=(counts[key]||0)+1;
    unique.add(JSON.stringify([d.userId,d.productId,d.platform,d.url?.split('?')[0]]));
  }
  console.log(name,s.size,counts,'unique',unique.size);
}
Promise.allSettled([inspectActor('SHOPEE'),inspectActor('TOKOPEDIA'),inspectCollection('marketplace_prices'),inspectCollection('scrape_jobs')]).then(results=>{
  for(const r of results) if(r.status==='rejected'){console.error(/^HTTP \d+$/.test(r.reason.message)?r.reason.message:r.reason.code||'network error');process.exitCode=1;}
  return db.terminate();
});
