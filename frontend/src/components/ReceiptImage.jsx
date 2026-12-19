// Foto privat diambil memakai Bearer. Foto lama dan pratinjau lokal tetap didukung.
import { useEffect, useState } from 'react';
import api from '../services/api';

export default function ReceiptImage({ src, alt, ...props }) {
  const [result, setResult] = useState(null);
  const privateImage = typeof src === 'string' && /^\/receipt-images\/[a-f0-9-]{36}\.(jpg|png)$/.test(src);
  useEffect(() => {
    if (!privateImage) return;
    const controller = new AbortController();
    let url;
    api.get(src, { responseType: 'blob', signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) {
        url = URL.createObjectURL(data);
        setResult({ src, url });
      }
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ src, error: true });
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [privateImage, src]);
  if (privateImage && result?.src !== src) return <span>Memuat foto nota…</span>;
  if (privateImage && result?.error) return <span>Foto nota tidak tersedia</span>;
  return <img {...props} referrerPolicy="no-referrer" src={privateImage ? result.url : src} alt={alt} />;
}
