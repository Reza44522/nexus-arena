import { Loader2 } from 'lucide-react';
import { cn } from '../../utils/cn';

/* ─────────── NeonButton — NEXUS ORBIT v11 ───────────
   دکمه پایه؛ واریانت‌ها: primary | ghost | gold | danger | outline
   سایزها: sm | md | lg — پراپ loading
──────────────────────────────────────────────────── */

const SIZES = {
  sm: 'gap-1.5 rounded-lg px-3.5 py-1.5 text-xs',
  md: 'gap-2 rounded-xl px-5 py-2.5 text-sm',
  lg: 'gap-2.5 rounded-xl px-7 py-3.5 text-base',
};

const VARIANTS = {
  primary:
    'bg-gradient-to-r from-cyan-400 to-indigo-500 text-slate-950 shadow-[0_10px_28px_-14px_rgba(56,189,248,0.85)] hover:brightness-110',
  ghost:
    'border border-white/10 bg-white/[0.04] text-slate-200 hover:border-cyan-300/35 hover:bg-cyan-400/10 hover:text-cyan-100',
  gold:
    'bg-gradient-to-r from-amber-300 to-orange-400 text-slate-950 shadow-[0_10px_28px_-14px_rgba(251,191,36,0.85)] hover:brightness-105',
  danger:
    'bg-gradient-to-r from-rose-500 to-red-500 text-white shadow-[0_10px_28px_-14px_rgba(244,63,94,0.85)] hover:brightness-110',
  outline:
    'border border-cyan-300/35 bg-transparent text-cyan-200 hover:border-cyan-200/60 hover:bg-cyan-400/10 hover:text-cyan-100',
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
        'inline-flex select-none items-center justify-center font-bold transition-[filter,background-color,border-color,color,transform] duration-200 active:scale-[0.985]',
        SIZES[size] || SIZES.md,
        VARIANTS[variant] || VARIANTS.primary,
        (disabled || loading) && 'pointer-events-none opacity-45 saturate-50',
        className
      )}
      disabled={disabled || loading}
      {...rest}
    >
      {loading && <Loader2 size={15} className="animate-spin" />}
      <span className="inline-flex items-center gap-2">{children}</span>
    </button>
  );
}
