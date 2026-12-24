import { Loader2 } from 'lucide-react';
import { cn } from '../../utils/cn';

/* ─────────── NeonButton — NEXUS UI v7 ───────────
   • حلقه گرادیانی هولوگرافیک
   • جاروی نور در هاور
   • حالت‌ها: primary | ghost | gold | danger | outline
   • سایزها: sm | md | lg
   • propها: loading
   ─────────────────────────────────────────────── */

const SIZES = {
  sm: 'gap-1.5 rounded-lg px-3.5 py-1.5 text-xs',
  md: 'gap-2 rounded-xl px-5 py-2.5 text-sm',
  lg: 'gap-2.5 rounded-xl px-7 py-3.5 text-base',
};

const VARIANTS = {
  primary:
    'bg-gradient-to-r from-cyan-400 via-sky-400 to-fuchsia-500 text-slate-950 ' +
    'shadow-[0_10px_30px_-12px_rgba(34,211,238,0.9),inset_0_1px_0_rgba(255,255,255,0.45)] ' +
    'hover:shadow-[0_16px_44px_-14px_rgba(34,211,238,1),0_0_48px_-18px_rgba(232,121,249,0.8)] hover:brightness-110',
  ghost:
    'border border-white/12 bg-white/[0.06] text-slate-200 backdrop-blur-md ' +
    'hover:border-cyan-300/45 hover:bg-cyan-400/10 hover:text-cyan-100',
  gold:
    'bg-gradient-to-r from-amber-300 via-yellow-400 to-orange-500 text-slate-950 ' +
    'shadow-[0_10px_30px_-12px_rgba(251,191,36,0.95),inset_0_1px_0_rgba(255,255,255,0.5)] ' +
    'hover:shadow-[0_16px_44px_-14px_rgba(251,191,36,1)] hover:brightness-110',
  danger:
    'bg-gradient-to-r from-rose-500 via-red-500 to-orange-600 text-white ' +
    'shadow-[0_10px_30px_-12px_rgba(244,63,94,0.9),inset_0_1px_0_rgba(255,255,255,0.3)] ' +
    'hover:shadow-[0_16px_44px_-14px_rgba(244,63,94,1)] hover:brightness-110',
  outline:
    'border border-cyan-300/40 bg-transparent text-cyan-200 ' +
    'hover:border-cyan-200/70 hover:bg-cyan-400/10 hover:text-cyan-100',
};

export default function NeonButton({
  size = 'md',
  variant = 'primary',
  loading = false,
  disabled,
  className,
  children,
  ...rest
}) {
  return (
    <button
      className={cn(
        'nx-holo-border group relative inline-flex select-none items-center justify-center overflow-hidden font-bold transition-all duration-300 active:scale-[0.985]',
        SIZES[size] || SIZES.md,
        VARIANTS[variant] || VARIANTS.primary,
        (disabled || loading) && 'pointer-events-none opacity-45 saturate-50 shadow-none',
        className
      )}
      disabled={disabled || loading}
      {...rest}
    >
      <span className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500 group-hover:opacity-100"
        style={{ background: 'radial-gradient(120px circle at 50% 120%, rgba(255,255,255,.35), transparent 70%)' }}
      />
      {loading && <Loader2 size={15} className="animate-spin" />}
      <span className="relative z-[2] inline-flex items-center gap-2">{children}</span>
    </button>
  );
}
