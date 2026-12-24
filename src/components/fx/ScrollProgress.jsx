import { useEffect, useRef, useState } from 'react';

/* ─────────── ScrollProgress — نوار پیشرفت اسکرول نئونی ─────────── */
export default function ScrollProgress() {
  const barRef = useRef(null);
  const [visible, setVisible] = useState(false);
  const raf = useRef(0);

  useEffect(() => {
    const update = () => {
      raf.current = 0;
      const doc = document.documentElement;
      const max = doc.scrollHeight - doc.clientHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, doc.scrollTop / max)) : 0;
      if (barRef.current) barRef.current.style.transform = `scaleX(${p})`;
      setVisible(doc.scrollTop > 24);
    };
    const onScroll = () => {
      if (!raf.current) raf.current = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[1001] h-[2px] transition-opacity duration-500"
      style={{ opacity: visible ? 1 : 0 }}
    >
      <div
        ref={barRef}
        className="h-full w-full origin-left bg-gradient-to-r from-cyan-300 via-fuchsia-400 to-amber-300 shadow-[0_0_14px_rgba(34,211,238,.85),0_0_28px_rgba(232,121,249,.55)]"
        style={{ transform: 'scaleX(0)' }}
      />
    </div>
  );
}
