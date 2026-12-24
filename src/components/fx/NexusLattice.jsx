import { useEffect, useRef } from 'react';

/* NEXUS v13 — desktop-only living lattice.
   A lightweight canvas layer behind the DOM FX: drifting data nodes, synaptic
   links, travelling trade packets, rotating radar arcs and cursor interaction.
   Rendered only inside the desktop branch of BackgroundFX (never on nx-lite). */

function parseColor(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(String(hex || '').trim());
  if (!m) return [34, 211, 238];
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

export default function NexusLattice({ accent = '#22d3ee', accent2 = '#e879f9' }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return undefined;

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const A = parseColor(accent);
    const B = parseColor(accent2);
    const rgba = (c, a) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;

    let w = 0;
    let h = 0;
    let dpr = 1;
    let raf = 0;
    let running = true;
    let last = 0;
    let time = 0;
    let nodes = [];
    let packets = [];
    const mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999, on: false };

    const pick = () => [Math.floor(Math.random() * nodes.length), Math.floor(Math.random() * nodes.length)];

    const seed = () => {
      const count = w >= 1680 ? 58 : w >= 1280 ? 48 : 36;
      nodes = Array.from({ length: count }, (_, i) => {
        const c = Math.random() < 0.56 ? A : B;
        return {
          x: Math.random() * w,
          y: Math.random() * h,
          vx: (Math.random() - 0.5) * 0.38,
          vy: (Math.random() - 0.5) * 0.38,
          r: 0.8 + Math.random() * 2.1,
          depth: 0.42 + Math.random() * 0.85,
          tw: Math.random() * Math.PI * 2,
          c,
          hub: i < Math.max(4, Math.floor(count * 0.12)),
        };
      });

      packets = Array.from({ length: w >= 1280 ? 9 : 6 }, () => {
        const [from, to] = pick();
        return { from, to, p: Math.random(), speed: 0.055 + Math.random() * 0.11, c: Math.random() < 0.5 ? A : B };
      });
    };

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
    };

    const drawRadar = (cx, cy, radius, dir, speed, alpha) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(dir * time * speed);
      ctx.lineWidth = 1;

      ctx.beginPath();
      ctx.setLineDash([2, 13]);
      ctx.strokeStyle = rgba(A, alpha * 0.55);
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.setLineDash([38, 22]);
      ctx.strokeStyle = rgba(B, alpha * 0.45);
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.76, 0, Math.PI * 2);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.strokeStyle = rgba(A, alpha * 0.5);
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.5, 0, Math.PI * 2);
      ctx.stroke();

      // rotating sweep wedge
      const g = ctx.createConicGradient ? ctx.createConicGradient(0, 0, 0) : null;
      if (g) {
        try {
          g.addColorStop(0, rgba(A, 0));
          g.addColorStop(0.08, rgba(A, alpha * 0.85));
          g.addColorStop(0.16, rgba(A, 0));
          g.addColorStop(1, rgba(A, 0));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, radius, 0, Math.PI * 2);
          ctx.fill();
        } catch (e) { /* older engines */ }
      } else {
        ctx.strokeStyle = rgba(A, alpha * 0.75);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(radius, 0);
        ctx.stroke();
      }

      // ticks on outer ring
      ctx.strokeStyle = rgba(A, alpha * 0.6);
      for (let i = 0; i < 24; i++) {
        const ang = (i / 24) * Math.PI * 2;
        const len = i % 6 === 0 ? 9 : 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * radius, Math.sin(ang) * radius);
        ctx.lineTo(Math.cos(ang) * (radius + len), Math.sin(ang) * (radius + len));
        ctx.stroke();
      }
      ctx.restore();
    };

    const render = (dt) => {
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';

      // radar arcs behind the network
      const big = Math.max(w, 900);
      drawRadar(w * 0.8, h * 0.24, Math.min(360, big * 0.25), 1, 0.000045, 0.5);
      drawRadar(w * 0.1, h * 0.82, Math.min(280, big * 0.19), -1, 0.000065, 0.42);

      // cursor easing
      mouse.x += (mouse.tx - mouse.x) * 0.12;
      mouse.y += (mouse.ty - mouse.y) * 0.12;

      // drift nodes
      for (const n of nodes) {
        n.x += n.vx * (dt / 16.67) * n.depth;
        n.y += n.vy * (dt / 16.67) * n.depth;
        if (n.x < -30) n.x = w + 30;
        if (n.x > w + 30) n.x = -30;
        if (n.y < -30) n.y = h + 30;
        if (n.y > h + 30) n.y = -30;
      }

      const linkDist = w >= 1280 ? 168 : 136;
      const linkSq = linkDist * linkDist;

      // synaptic links
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 > linkSq) continue;
          const strength = 1 - d2 / linkSq;
          if (strength < 0.1) continue;
          ctx.strokeStyle = rgba(a.c, strength * 0.2);
          ctx.lineWidth = strength > 0.62 ? 1.05 : 0.6;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }

      // cursor links (bright, interactive)
      if (mouse.on) {
        const md = 210;
        const md2 = md * md;
        for (const n of nodes) {
          const dx = n.x - mouse.x;
          const dy = n.y - mouse.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < md2) {
            const s = 1 - d2 / md2;
            ctx.strokeStyle = rgba(A, s * 0.32);
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(mouse.x, mouse.y);
            ctx.lineTo(n.x, n.y);
            ctx.stroke();
          }
        }
        const g = ctx.createRadialGradient(mouse.x, mouse.y, 0, mouse.x, mouse.y, 100);
        g.addColorStop(0, rgba(A, 0.08));
        g.addColorStop(0.5, rgba(B, 0.035));
        g.addColorStop(1, rgba(A, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(mouse.x, mouse.y, 100, 0, Math.PI * 2);
        ctx.fill();
      }

      // nodes
      for (const n of nodes) {
        const twinkle = 0.55 + 0.4 * Math.sin(time * 0.0018 + n.tw);
        const r = n.r * (n.hub ? 1.35 : 1);

        ctx.fillStyle = rgba(n.c, 0.09 * twinkle);
        ctx.beginPath();
        ctx.arc(n.x, n.y, r * 4.6, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = rgba(n.c, 0.32 * twinkle);
        ctx.beginPath();
        ctx.arc(n.x, n.y, r * 1.9, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = rgba([255, 255, 255], 0.78 * twinkle);
        ctx.beginPath();
        ctx.arc(n.x, n.y, Math.max(0.55, r * 0.55), 0, Math.PI * 2);
        ctx.fill();

        if (n.hub) {
          ctx.strokeStyle = rgba(n.c, 0.3 * twinkle);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(n.x, n.y, r * 4 + 3 * twinkle, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // travelling packets
      for (const p of packets) {
        p.p += p.speed * (dt / 16.67);
        if (p.p >= 1) {
          p.p = 0;
          const [from, to] = pick();
          p.from = from;
          p.to = to;
          if (p.from === p.to) p.to = (p.to + 1 + Math.floor(Math.random() * (nodes.length - 1))) % nodes.length;
        }
        const a = nodes[p.from];
        const b = nodes[p.to];
        if (!a || !b) continue;
        const x = a.x + (b.x - a.x) * p.p;
        const y = a.y + (b.y - a.y) * p.p;
        const fade = Math.sin(Math.PI * p.p);
        ctx.strokeStyle = rgba(p.c, 0.12 * fade);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(a.x + (b.x - a.x) * Math.max(0, p.p - 0.16), a.y + (b.y - a.y) * Math.max(0, p.p - 0.16));
        ctx.lineTo(x, y);
        ctx.stroke();

        ctx.fillStyle = rgba(p.c, 0.2 * fade);
        ctx.beginPath();
        ctx.arc(x, y, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rgba([255, 255, 255], 0.85 * fade);
        ctx.beginPath();
        ctx.arc(x, y, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalCompositeOperation = 'source-over';
    };

    const loop = (now) => {
      if (!running) return;
      const dt = Math.min(42, Math.max(8, now - last || 16.67));
      last = now;
      time += dt;
      render(dt);
      raf = requestAnimationFrame(loop);
    };

    const start = () => {
      if (reduced) {
        render(16.67);
        return;
      }
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(loop);
      }
    };

    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };

    const onResize = () => {
      resize();
      if (reduced) render(16.67);
    };

    const onPointer = (e) => {
      if (e.pointerType === 'touch') return;
      mouse.tx = e.clientX;
      mouse.ty = e.clientY;
      if (!mouse.on) {
        mouse.x = mouse.tx;
        mouse.y = mouse.ty;
        mouse.on = true;
      }
    };

    const onLeave = () => { mouse.on = false; };
    const onVisibility = () => {
      running = !document.hidden;
      if (running) {
        last = performance.now();
        if (!raf && !reduced) raf = requestAnimationFrame(loop);
      } else {
        stop();
      }
    };

    resize();
    start();

    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('pointermove', onPointer, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    window.addEventListener('blur', onLeave);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      running = false;
      stop();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointer);
      document.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('blur', onLeave);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [accent, accent2]);

  return <canvas ref={canvasRef} className="nx-lattice" aria-hidden="true" />;
}
