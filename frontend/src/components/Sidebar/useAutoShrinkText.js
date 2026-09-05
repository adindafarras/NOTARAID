// Hook auto-shrink font nama warung di Sidebar supaya muat satu baris. Terhubung ke: components/Sidebar/Sidebar.jsx
import { useLayoutEffect, useRef, useState } from 'react';

// Harus sinkron dengan font-size .sidebar-brand di Sidebar.css.
export const BRAND_FONT_MAX = 20;
export const BRAND_FONT_MIN = 14;

// Perkecil font bertahap sampai muat satu baris utuh; kalau masih kepanjangan di font minimum, CSS ellipsis yang menangani sisanya.
export function useAutoShrinkText(text) {
  const textRef = useRef(null);
  const [fontSize, setFontSize] = useState(BRAND_FONT_MAX);

  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;

    let size = BRAND_FONT_MAX;
    el.style.fontSize = `${size}px`;

    const shrinkToFit = () => {
      let current = BRAND_FONT_MAX;
      el.style.fontSize = `${current}px`;
      while (el.scrollWidth > el.clientWidth && current > BRAND_FONT_MIN) {
        current -= 1;
        el.style.fontSize = `${current}px`;
      }
      setFontSize(current);
    };

    shrinkToFit();

    // Lebar sidebar bisa berubah (breakpoint mobile) — recompute supaya font bisa membesar lagi.
    window.addEventListener('resize', shrinkToFit);
    return () => window.removeEventListener('resize', shrinkToFit);
  }, [text]);

  return { textRef, fontSize };
}
