import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useLiteDevice } from '../../utils/lite';

/* ─────────── MotionReveal — ورود زنده کارت‌ها با اسکرول ───────────
   همه پنل‌های اصلی سایت (کلاس‌های bg-[#070b18] و bg-[#0a0c08] و glass)
   را در اولین برخورد با ویوپورت با یک حرکت نرم بالا می‌آورد. فقط opacity
   و transform انیمیت می‌شود و در پایان کلاس حذف می‌گردد؛ بنابراین هیچ
   استایل دائمی یا محتوای پنهانی باقی نمی‌ماند (حتی اگر JS قطع شود).
─────────────────────────────────────────────────────────────────── */

const MATCH = '[class*="bg-[#070b18]"], [class*="bg-[#0a0c08]"], .glass, .glass-strong';
const CLS = 'nx-motion-in';
const MAX_ITEMS = 44;

const isReduced = () =>
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function MotionReveal() {
  const { pathname } = useLocation();
  const lite = useLiteDevice();

  useEffect(() => {
    if (lite || isReduced()) return undefined;

    let io = null;
    let mo = null;
    let debounce = 0;
    const timers = [];

    const collect = () => {
      const root = document.querySelector('main');
      if (!root) return [];
      const vh = window.innerHeight || 800;
      const out = [];
      for (const el of root.querySelectorAll(MATCH)) {
        if (out.length >= MAX_ITEMS) break;
        if (!el.isConnected || el.dataset.nxSeen === '1') continue;
        const cs = window.getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        if (cs.position === 'fixed' || cs.position === 'absolute' || cs.position === 'sticky') continue;
        if (cs.pointerEvents === 'none') continue;
        if (el.closest('[role="dialog"], [aria-hidden="true"], nav, footer, .leaflet-container, .nx-no-reveal')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 150 || r.height < 40 || r.height > 1500) continue;
        if (r.top > vh * 1.35) {
          // دور از ویوپورت؛ فقط برای اسکرول بعدی رصد شود
          out.push(el);
          continue;
        }
        out.push(el);
      }
      return out;
    };

    const reveal = (el, delay = 0) => {
      if (!el || el.classList.contains(CLS) || el.dataset.nxSeen === '1') return;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      el.dataset.nxSeen = '1';
      el.style.setProperty('--nx-delay', `${delay}ms`);
      el.classList.add(CLS);
      const done = () => {
        el.classList.remove(CLS);
        el.style.removeProperty('--nx-delay');
      };
      el.addEventListener('animationend', done, { once: true });
      // اگر انیمیشن به هر دلیلی اجرا نشد، کلاس در نهایت حذف شود
      timers.push(setTimeout(done, delay + 1400));
    };

    io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          reveal(entry.target, 0);
          io.unobserve(entry.target);
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -4% 0px' }
    );

    const run = (initial) => {
      const els = collect();
      const vh = window.innerHeight || 800;
      let k = 0;
      els.forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.bottom > 0 && r.top < vh * 0.96) {
          reveal(el, initial ? Math.min(k++, 7) * 55 : 0);
        } else {
          io.observe(el);
        }
      });
    };

    // محتوای صفحات lazy است؛ دو بار (پس از mount و بعد از لود) اجرا می‌شود.
    timers.push(setTimeout(() => run(true), 90));
    timers.push(setTimeout(() => run(false), 700));

    // کارت‌هایی که بعداً (نتیجه جستجو، رفرش زنده، مودال) اضافه می‌شوند
    const main = document.querySelector('main');
    if (main) {
      mo = new MutationObserver(() => {
        clearTimeout(debounce);
        debounce = setTimeout(() => run(false), 180);
      });
      mo.observe(main, { childList: true, subtree: true });
    }

    return () => {
      if (io) io.disconnect();
      if (mo) mo.disconnect();
      clearTimeout(debounce);
      timers.forEach((t) => clearTimeout(t));
      document.querySelectorAll('.' + CLS).forEach((el) => {
        el.classList.remove(CLS);
        el.style.removeProperty('--nx-delay');
      });
    };
  }, [pathname, lite]);

  return null;
}
