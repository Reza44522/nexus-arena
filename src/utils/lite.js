import { useEffect, useState } from 'react';

/* تشخیص نسخه سبک: فقط گوشی/تبلت اندروید یا صفحه‌های کوچک.
   دسکتاپ (ویندوز/مک/لینوکس) همیشه نسخه کامل با همه انیمیشن‌ها را می‌گیرد. */
const LITE_QUERY = '(max-width: 768px)';

export function isLiteDevice() {
  if (typeof window === 'undefined') return false;
  try {
    const small = window.matchMedia?.(LITE_QUERY).matches;
    const ua = navigator.userAgent || '';
    const android = /Android/i.test(ua) && window.matchMedia?.('(pointer: coarse)').matches;
    return !!(small || android);
  } catch (e) {
    return false;
  }
}

export function applyLiteClass() {
  if (typeof document === 'undefined') return undefined;
  const sync = () => {
    try {
      document.documentElement.classList.toggle('nx-lite', isLiteDevice());
    } catch (e) {}
  };
  sync();
  window.addEventListener('resize', sync, { passive: true });
  return () => window.removeEventListener('resize', sync);
}

export function useLiteDevice() {
  const [lite, setLite] = useState(() => isLiteDevice());
  useEffect(() => {
    const sync = () => setLite(isLiteDevice());
    sync();
    window.addEventListener('resize', sync, { passive: true });
    return () => window.removeEventListener('resize', sync);
  }, []);
  return lite;
}
