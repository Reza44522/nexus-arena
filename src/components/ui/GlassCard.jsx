import { useCallback, useRef } from 'react';
import { cn } from '../../utils/cn';

/* ─────────── GlassCard — NEXUS UI v7 ───────────
   • سطح شیشه‌ای چندلایه با لبه طیفی و نویز سینمایی
   • propهای اختیاری: glow (هاله نئونی) • vip (حاشیه طلایی)
   • spot: نور دنبال‌کننده موس (پیش‌فرض خاموش تا چیدمان‌ها نشکند)
   ─────────────────────────────────────────────── */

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
      <span aria-hidden="true" className="nx-card-corner tl" />
      <span aria-hidden="true" className="nx-card-corner tr" />
      <span aria-hidden="true" className="nx-card-corner bl" />
      <span aria-hidden="true" className="nx-card-corner br" />
      <span aria-hidden="true" className="nx-card-scan" />
      {children}
    </div>
  );
}
