import { useEffect, useState } from 'react';

/* ═══════════════════════════════════════════════════════════════
   SystemHUD — قاب تله‌متری «عرشه فرماندهی»
   ریل‌های عمودی چپ/راست + نوار مختصات پایین؛ فقط دسکتاپ بزرگ.
   همه‌چیز pointer-events:none است تا هیچ تعاملی را نگیرد.
   ═══════════════════════════════════════════════════════════════ */

const TICKS = Array.from({ length: 14 });

function Rail({ side = 'left' }) {
  const isLeft = side === 'left';
  return (
    <div
      className={`pointer-events-none fixed inset-y-0 z-[45] hidden w-11 xl:block ${isLeft ? 'left-0' : 'right-0'}`}
      aria-hidden="true"
    >
      <div className="absolute inset-y-24 left-1/2 w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-cyan-400/25 to-transparent" />
      <div className="absolute inset-y-24 left-1/2 flex -translate-x-1/2 flex-col justify-between">
        {TICKS.map((_, i) => (
          <span
            key={i}
            className={i % 4 === 0 ? 'h-px w-3 bg-cyan-300/40' : 'h-px w-1.5 bg-cyan-300/20'}
          />
        ))}
      </div>
      <span
        className={`absolute top-1/2 -translate-y-1/2 font-mono text-[7px] tracking-[0.42em] text-cyan-200/25 [writing-mode:vertical-rl] ${
          isLeft ? 'left-1.5 rotate-180' : 'right-1.5'
        }`}
      >
        {isLeft ? 'هسته نکسوس // ۲۰۸۶' : 'اتصال پایدار // ۹۹.۹٪'}
      </span>
    </div>
  );
}

export default function SystemHUD() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const time = now.toLocaleTimeString('fa-IR', { hour12: false });

  return (
    <>
      <Rail side="left" />
      <Rail side="right" />

      {/* نوار مختصات پایین — بالای موبایل مخفی می‌شود تا با پلیر قاطی نشود */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed bottom-2 left-1/2 z-[45] hidden -translate-x-1/2 items-center gap-3 font-mono text-[7px] tracking-[0.3em] text-slate-500/45 md:flex"
      >
        <span className="h-px w-10 bg-gradient-to-r from-transparent to-cyan-400/40" />
        <span className="text-cyan-300/45">بخش ۰۷</span>
        <span>·</span>
        <span>عرض ۳۵.۶۹ / طول ۵۱.۳۸</span>
        <span>·</span>
        <span className="text-fuchsia-300/40">زمان + {time}</span>
        <span className="h-px w-10 bg-gradient-to-l from-transparent to-fuchsia-400/40" />
      </div>
    </>
  );
}
