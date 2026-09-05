// Kunci scroll body selama `active` true. Pakai reference-count supaya aman dipakai
// berbarengan oleh beberapa panel sekaligus (mis. Sidebar mobile terbuka lalu Modal dibuka
// di atasnya) — panel yang tutup duluan tidak akan salah membuka scroll body untuk panel lain
// yang masih terbuka.
import { useEffect } from 'react';

let lockCount = 0;
let previousOverflow = '';

function lock() {
  if (lockCount === 0) {
    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  lockCount += 1;
}

function unlock() {
  lockCount = Math.max(0, lockCount - 1);
  if (lockCount === 0) {
    document.body.style.overflow = previousOverflow;
  }
}

export default function useBodyScrollLock(active) {
  useEffect(() => {
    if (!active) return undefined;
    lock();
    return unlock;
  }, [active]);
}
