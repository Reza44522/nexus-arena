/* ═══════════════════════════════════════════════════════════════
   SystemHUD v11 — minimal desktop frame.
   Pure decoration on large screens only; no clock interval, no
   animation, no pointer capture.
   ═══════════════════════════════════════════════════════════════ */

const TICKS = Array.from({ length: 12 });

function Rail({ side = 'left' }) {
  const isLeft = side === 'left';
  return (
    <div
      className={`pointer-events-none fixed inset-y-0 z-[45] hidden w-10 xl:block ${isLeft ? 'left-0' : 'right-0'}`}
      aria-hidden="true"
    >
      <div className="absolute inset-y-28 left-1/2 w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-slate-400/15 to-transparent" />
      <div className="absolute inset-y-28 left-1/2 flex -translate-x-1/2 flex-col justify-between">
        {TICKS.map((_, i) => (
          <span key={i} className={i % 3 === 0 ? 'h-px w-2.5 bg-slate-300/25' : 'h-px w-1.5 bg-slate-300/10'} />
        ))}
      </div>
      <span
        className={`absolute top-1/2 -translate-y-1/2 font-mono text-[7px] tracking-[0.42em] text-slate-400/25 [writing-mode:vertical-rl] ${
          isLeft ? 'left-1.5 rotate-180' : 'right-1.5'
        }`}
      >
        {isLeft ? 'NEXUS ARENA // SECTOR 07' : 'SECURE LINK // 99.9%'}
      </span>
    </div>
  );
}

export default function SystemHUD() {
  return (
    <>
      <Rail side="left" />
      <Rail side="right" />
    </>
  );
}
