import { useEffect, useRef } from 'react';

/* ─────────── CursorGlow — هاله نوری دنبال‌کننده موس (سراسری) ───────────
   روی همه صفحات یک نور نرم همراه نشانگر حرکت می‌کند؛ روی موبایل و
   حالت reduced-motion غیرفعال است و هیچ کلیکی را نمی‌گیرد.
─────────────────────────────────────────────────────────────────────── */
export default function CursorGlow() {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const fine = window.matchMedia('(pointer: fine)').matches;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!fine || reduced) return;

    let raf = 0;
    let x = window.innerWidth / 2;
    let y = window.innerHeight / 2;
    let tx = x;
    let ty = y;

    const tick = () => {
      raf = 0;
      x += (tx - x) * 0.14;
      y += (ty - y) * 0.14;
      el.style.transform = `translate3d(${x - 240}px, ${y - 240}px, 0)`;
      if (Math.abs(tx - x) > 0.5 || Math.abs(ty - y) > 0.5) {
        raf = requestAnimationFrame(tick);
      }
    };

    const move = (e) => {
      tx = e.clientX;
      ty = e.clientY;
      if (!raf) raf = requestAnimationFrame(tick);
    };

    window.addEventListener('mousemove', move, { passive: true });
    return () => {
      window.removeEventListener('mousemove', move);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none fixed left-0 top-0 z-[2] hidden h-[480px] w-[480px] rounded-full opacity-60 mix-blend-screen md:block"
      style={{
        background:
          'radial-gradient(circle, rgba(34,211,238,0.10), rgba(129,140,248,0.06) 42%, transparent 68%)',
        willChange: 'transform',
      }}
    />
  );
}
