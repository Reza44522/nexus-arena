import { useEffect, useRef } from 'react';
import { useLiteDevice } from '../../utils/lite';

/* ═══════════════════════════════════════════════════════════════
   Particles v3 — میدان ستاره‌ای عمقدار NEXUS
   • ستاره‌های چندلایه با عمق و سوسو
   • پالایش رنگ (سایان / فوشیا / کهربا / سفید)
   • پارالاکس ملایم با موس
   • اتصال خطوط فقط بین ذرات نزدیک
   • توقف خودکار در تب مخفی + احترام به reduced-motion
   ═══════════════════════════════════════════════════════════════ */

const PALETTE = [
  [34, 211, 238],   // cyan
  [103, 232, 249],  // sky
  [232, 121, 249],  // fuchsia
  [129, 140, 248],  // indigo
  [251, 191, 36],   // amber
  [226, 232, 240],  // white-ish
];

export default function Particles({ count = 56 }) {
  const canvasRef = useRef(null);
  const lite = useLiteDevice();

  useEffect(() => {
    if (lite) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const mobile = window.matchMedia('(max-width: 768px)').matches;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const COUNT = mobile ? Math.min(count, 20) : count;
    const LINK_DIST = mobile ? 0 : 130;
    const LINK_DIST_SQ = LINK_DIST * LINK_DIST;

    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const particles = [];
    let raf = 0;
    let running = true;
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    let w = 0;
    let h = 0;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = w + 'px';
      canvas.style.height = h + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const spawn = () => {
      particles.length = 0;
      for (let i = 0; i < COUNT; i++) {
        const depth = 0.35 + Math.random() * 0.9; // هرچه بیشتر، نزدیک‌تر
        const c = PALETTE[(Math.random() * PALETTE.length) | 0];
        particles.push({
          x: Math.random() * w,
          y: Math.random() * h,
          vx: (Math.random() - 0.5) * 0.34 * depth,
          vy: (Math.random() - 0.5) * 0.34 * depth,
          r: (0.6 + Math.random() * 1.7) * depth,
          depth,
          c,
          base: 0.22 + Math.random() * 0.5,
          phase: Math.random() * Math.PI * 2,
          twinkle: 0.4 + Math.random() * 1.2,
        });
      }
    };

    resize();
    spawn();

    const onResize = () => {
      resize();
      spawn();
    };
    const onMouse = (e) => {
      mouse.tx = (e.clientX / w - 0.5) * 26;
      mouse.ty = (e.clientY / h - 0.5) * 26;
    };
    const onVisibility = () => {
      running = !document.hidden;
      if (running) raf = requestAnimationFrame(frame);
      else cancelAnimationFrame(raf);
    };

    let t = 0;
    const frame = () => {
      if (!running) return;
      t += 0.016;

      // پارالاکس نرم
      mouse.x += (mouse.tx - mouse.x) * 0.05;
      mouse.y += (mouse.ty - mouse.y) * 0.05;

      ctx.clearRect(0, 0, w, h);

      // ستاره‌ها
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < -20) p.x = w + 20;
        if (p.x > w + 20) p.x = -20;
        if (p.y < -20) p.y = h + 20;
        if (p.y > h + 20) p.y = -20;

        const px = p.x + mouse.x * p.depth;
        const py = p.y + mouse.y * p.depth;
        const flicker = 0.6 + 0.4 * Math.sin(t * p.twinkle + p.phase);
        const alpha = p.base * flicker;

        // هاله
        ctx.beginPath();
        ctx.arc(px, py, p.r * 3.2, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${p.c[0]},${p.c[1]},${p.c[2]},${alpha * 0.10})`;
        ctx.fill();

        // هسته
        ctx.beginPath();
        ctx.arc(px, py, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${p.c[0]},${p.c[1]},${p.c[2]},${alpha})`;
        ctx.fill();
      }

      // خطوط اتصال
      if (LINK_DIST) {
        for (let i = 0; i < particles.length; i++) {
          const a = particles[i];
          if (a.depth < 0.6) continue;
          const ax = a.x + mouse.x * a.depth;
          const ay = a.y + mouse.y * a.depth;
          for (let j = i + 1; j < particles.length; j++) {
            const b = particles[j];
            if (b.depth < 0.6) continue;
            const dx = ax - (b.x + mouse.x * b.depth);
            const dy = ay - (b.y + mouse.y * b.depth);
            const d2 = dx * dx + dy * dy;
            if (d2 < LINK_DIST_SQ) {
              const o = (1 - d2 / LINK_DIST_SQ) * 0.16;
              ctx.beginPath();
              ctx.moveTo(ax, ay);
              ctx.lineTo(b.x + mouse.x * b.depth, b.y + mouse.y * b.depth);
              ctx.strokeStyle = `rgba(103,232,249,${o})`;
              ctx.lineWidth = 0.6;
              ctx.stroke();
            }
          }
        }
      }

      raf = requestAnimationFrame(frame);
    };

    if (reduced) {
      // نسخه ثابت: یک فریم بدون انیمیشن
      running = false;
      ctx.clearRect(0, 0, w, h);
      particles.forEach((p) => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${p.c[0]},${p.c[1]},${p.c[2]},${p.base * 0.7})`;
        ctx.fill();
      });
    } else {
      raf = requestAnimationFrame(frame);
      window.addEventListener('mousemove', onMouse, { passive: true });
    }

    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('mousemove', onMouse);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [count, lite]);

  if (lite) return null;

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none fixed inset-0 -z-10"
      aria-hidden="true"
    />
  );
}
