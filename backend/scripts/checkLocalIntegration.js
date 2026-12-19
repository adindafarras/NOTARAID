// Uji lintas proses HTTP lokal tanpa mengirim data atau menulis model akun asli.
const {spawn} = require('node:child_process');
const {join,resolve}=require('node:path');
const {randomUUID}=require('node:crypto');
const assert=require('node:assert/strict');
const {setTimeout:pause}=require('node:timers/promises');

async function check(){
  const cwd=resolve(__dirname,'../../ml-service');
  const python=join(cwd,process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python');
  const processes=[];
  const secret=randomUUID();
  process.env.ML_SERVICE_URL='http://127.0.0.1:18121';
  process.env.ML_SERVICE_TOKEN=secret;
  const opts={windowsHide:true,stdio:'ignore',env:{...process.env,PORT:'18122',ML_AUTO_RETRAIN:'false'}};
  try {
    processes.push(spawn(python,['-m','uvicorn','app:app','--host','127.0.0.1','--port','18121'],{...opts,cwd}));
    processes.push(spawn(process.execPath,['index.js'],{...opts,cwd:resolve(__dirname,'..')}));
    const base='http://127.0.0.1:18122';
    for(const url of [base+'/api/health',process.env.ML_SERVICE_URL+'/health']){
      let ok=false;
      for(let i=0;i<100 && !ok;i++){
        assert.ok(processes.every(p=>p.exitCode===null));
        ok=await fetch(url).then(r=>r.ok).catch(()=>false);
        if(!ok)await pause(500);
      }
      assert.ok(ok);
    }
    for(const endpoint of ['/api/receipts','/api/predict/status','/api/receipt-images/'+randomUUID()+'.jpg']){
      assert.equal((await fetch(base+endpoint)).status,401);
    }
    const page=await (await fetch(base+'/dashboard')).text();
    assert.ok(page.includes('id="root"'));
    const ml=require('../services/mlServiceClient');
    // Mode opsional membaca Firestore, tanpa menjadwalkan training atau scraping.
    if(process.argv.includes('--read-live')){
      const {db}=require('../firebase');
      const store=require('../services/firestoreService');
      const {dataset}=require('../services/trainingScheduler');
      try {
        const profiles=await db.collection('users').select().get();
        const prices=await db.collection('marketplace_prices').select('userId','productId').get();
        let images=0, listings=0;
        for(const user of profiles.docs){
          const uid=user.id;
          const data=await dataset(uid);
          const status=await ml.modelOperation(uid,data);
          assert.ok(status.ridge.state && status.rf_margin.state);
          if(status.ridge.count>=4){
            const forecast=await ml.predictRidgeMonthly({userId:uid,receipts:data.receipts});
            assert.ok(forecast.predictionAvailable && forecast.modelMeta.engine.includes('ml-service'));
          }
          const products=await store.getProductsWithInvoicePrices(uid);
          const ids=new Set(prices.docs.map(d=>d.data()).filter(row=>row.userId===uid).map(row=>row.productId));
          for(const id of ids){
            assert.ok(products.some(p=>p.id===id));
            listings+=(await store.getMarketplacePrices(uid,id)).length;
          }
          const receipts=await store.getAllReceipts(uid,{includeSynthetic:true});
          const sample=receipts.find(r=>r.imageUrls?.length);
          if(sample){
            const other=profiles.docs.find(p=>p.id!==uid);
            assert.ok((await store.getReceiptById(uid,sample.id)).imageUrls[0].startsWith('/receipt-images/'));
            if(other)assert.equal(await store.getReceiptById(other.id,sample.id),null);
            images++;
          }
        }
        console.log('PASS Firestore + FastAPI',{profiles:profiles.size,photoOwners:images,listings});
      } finally { await db.terminate(); }
    }
    const userId=randomUUID();
    const state=await ml.modelOperation(userId,{receipts:[],items:[]});
    assert.equal(state.ridge.state,'empty');
    assert.equal(state.rf_margin.state,'empty');
    const receipts=Array.from({length:9},(_,i)=>({date:'2024-0'+(i+1)+'-12',totalPotensiLaba:1000+i,totalKuantitas:10}));
    const ridge=await ml.predictRidgeMonthly({userId,receipts,asOfMonth:'2024-10'});
    assert.ok(ridge.predictionAvailable && ridge.modelMeta.engine.includes('ml-service'));
    const rf=await ml.recommendMargins({userId,items:[{itemName:'Produk uji',hargaBeliBersih:5000,qty:2}],validatedItemCount:120});
    assert.equal(rf.recommendations[0].source,'random_forest');
    console.log('PASS Express, dashboard HTML, anonymous 401 x3, Node -> FastAPI status, Ridge, RF');
  } finally {
    for(const child of processes)if(child.exitCode===null)child.kill();
  }
}
check().catch(error=>{console.error(error.code||error.name,error.stack?.split('\n').find(l=>l.includes('checkLocalIntegration.js:')));process.exitCode=1});
