import { useCallback, useRef } from 'react';
import { cn } from '../../utils/cn';

/* ─────────── GlassCard — NEXUS ORBIT v11 ───────────
   کارت پایه با سطوح لایه‌ای؛ نور دنبال‌کننده موس فقط روی دسکتاپ.
──────────────────────────────────────────────────── */
export default function GlassCard({ className, children, glow = false, vip = false, spot = false, ...rest }) {
  const ref = useRef(null);

  const onMove = useCallback(
    (e) => {
      if (!spot || !ref.current) return;
      const r = ref.current.getBoundingClientRect();
      ref.current.style.setProperty('--mx', `${e.clientX - r.left}px`);
      ref.current.style.setProperty('--my', `${e.clientY - r.top}px`);
    },
    [spot]
  );

  return (
    <div
      ref={ref}
      onMouseMove={spot ? onMove : undefined}
      className={cn(
        'glass nx-glass relative rounded-2xl',
        glow && 'glass-glow',
        vip && 'card-vip',
        spot && 'nx-spot',
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}
