// Ringkasan kesiapan dan kualitas model untuk akun yang membuka Dashboard.
import { useEffect, useState } from 'react';
import api from '../../services/api';
import { onDataChanged } from '../../services/liveSync';

const labels = {
  empty: 'Belum ada data yang memenuhi syarat',
  collecting: 'Mengumpulkan data · riwayat belum cukup',
  ready: 'Siap dilatih',
  training: 'Pelatihan sedang berjalan',
  active: 'Model personal aktif',
  pending: 'Menunggu tambahan data',
  update: 'Model perlu diperbarui',
  failed: 'Pelatihan gagal · model sebelumnya dipertahankan',
  rejected: 'Kandidat tidak memenuhi syarat · model sebelumnya dipertahankan',
};

function ModelRow({ name, data, ridge }) {
  const metrics = data.metrics;
  const rejected = data.lastResult === 'rejected' && data.evaluation;
  return <section style={{ flex: '1 1 260px', minWidth: 0, lineHeight: 1.7 }}>
    <strong>{name}</strong>
    <div>{labels[data.state] || 'Status belum tersedia'}</div>
    <progress style={{ width: '100%', accentColor: '#b94b71' }} value={data.progress} max="100" aria-label={name} />
    <div>{data.count}/{data.minimum} {ridge ? 'bulan selesai dengan nota' : 'item tervalidasi'}
      {!ridge && ` · ${data.receipts}/5 nota`} · {data.progress}%</div>
    <div>{data.personal ? 'Personal' : 'Bawaan'} · {data.version}</div>
    <div>{data.added} baru · {data.changes} perubahan
      {(data.personal || data.state === 'pending') && ` · ambang ${data.threshold}`} {ridge ? 'nota' : 'item'}</div>
    <div>Terakhir dilatih {data.trainedAt || 'belum diketahui'} · {data.trained ?? '—'} {ridge ? 'observasi' : 'item'}</div>
    {data.lastResult === 'success' && <div>Pelatihan berhasil</div>}
    {data.lastAttempt && <div>Upaya terakhir {new Date(data.lastAttempt).toLocaleString('id-ID')}</div>}
    {rejected && <div>Uji terakhir ({rejected.testCount}) · MAE kandidat {rejected.mae.toFixed(2)} vs aktif {rejected.previousMae.toFixed(2)} · RMSE {rejected.rmse.toFixed(2)} vs {rejected.previousRmse.toFixed(2)} · R² {rejected.r2?.toFixed(3) ?? '—'} vs {rejected.previousR2?.toFixed(3) ?? '—'}</div>}
    {rejected && rejected.previousR2 < 0 && <div>Model aktif kurang akurat pada periode uji ini. Periksa riwayat sebelum memakai estimasi.</div>}
    {metrics && <div>Uji {metrics.testCount} {ridge ? 'bulan (Rp)' : 'item (poin persen)'} · MAE {metrics.mae.toFixed(2)} · RMSE {metrics.rmse.toFixed(2)} · R² {metrics.r2?.toFixed(3) ?? 'tidak terdefinisi'}</div>}
  </section>;
}

export default function ModelStatus() {
  const [result, setResult] = useState(null);
  useEffect(() => {
    let controller;
    let timer;
    async function refresh() {
      controller?.abort();
      clearTimeout(timer);
      controller = new AbortController();
      const { signal } = controller;
      try {
        const { data } = await api.get('/predict/status', { signal, timeout: 20000 });
        if (!signal.aborted) {
          setResult(data);
          const training = Object.values(data.data).some(row => row.state === 'training');
          timer = setTimeout(refresh, training ? 15000 : 300000);
        }
      } catch {
        if (!signal.aborted) {
          setResult(false);
          timer = setTimeout(refresh, 60000);
        }
      }
    }
    window.addEventListener("model-updated", refresh);
    refresh();
    const unsubscribe = onDataChanged(refresh);
    return () => { window.removeEventListener("model-updated", refresh); unsubscribe(); controller?.abort(); clearTimeout(timer); };
  }, []);
  return <details style={{ background: 'white', border: '1px solid #ffd0dc', borderRadius: 16, padding: 18, fontSize: 14 }}>
    <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Status model
      {result === false ? ' · layanan belum tersedia' : result?.data &&
        Object.values(result.data).some(row => row.progress < 100) ? ' · riwayat akun belum cukup untuk semua model' : ''}
    </summary>
    {result?.data && <>
      <p>{result.automatic ? 'Sistem memeriksa nota terverifikasi setiap 6 jam.' : 'Pelatihan otomatis dinonaktifkan.'} Selama data belum cukup, aplikasi menggunakan model bawaan atau estimasi awal jika tersedia.</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24 }}>
        <ModelRow name="Potensi laba · Ridge" data={result.data.ridge} ridge />
        <ModelRow name="Margin · Random Forest" data={result.data.rf_margin} />
      </div>
    </>}
  </details>;
}
