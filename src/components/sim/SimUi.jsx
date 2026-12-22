/* اجزای رابط کاربری مشترک شبیه‌ساز کشور — هم‌سبک با طراحی نئونی NEXUS ARENA */
import { motion } from 'framer-motion';
import { cn } from '../../utils/cn';

export const CLIP = '[clip-path:polygon(0_0,calc(100%-22px)_0,100%_22px,100%_100%,22px_100%,0_calc(100%-22px))]';
export const CLIP_SM = '[clip-path:polygon(0_0,calc(100%-12px)_0,100%_12px,100%_100%,12px_100%,0_calc(100%-12px))]';
export const SHIMMER = {
  backgroundImage: 'linear-gradient(110deg, rgba(255,255,255,0) 35%, rgba(255,255,255,.28) 50%, rgba(255,255,255,0) 65%)',
  backgroundSize: '200% 100%',
  animation: 'simShimmer 2.6s linear infinite',
};

export const ACCENTS = {
  amber: { border: 'border-amber-400/30', text: 'text-amber-300', soft: 'bg-amber-400/10', bar: 'from-amber-400 to-orange-500', glow: 'shadow-[0_0_24px_rgba(251,191,36,0.16)]' },
  emerald: { border: 'border-emerald-400/30', text: 'text-emerald-300', soft: 'bg-emerald-400/10', bar: 'from-emerald-400 to-cyan-500', glow: 'shadow-[0_0_24px_rgba(52,211,153,0.16)]' },
  cyan: { border: 'border-cyan-400/30', text: 'text-cyan-300', soft: 'bg-cyan-400/10', bar: 'from-cyan-400 to-blue-500', glow: 'shadow-[0_0_24px_rgba(34,211,238,0.16)]' },
  red: { border: 'border-red-400/30', text: 'text-red-300', soft: 'bg-red-400/10', bar: 'from-red-500 to-rose-400', glow: 'shadow-[0_0_24px_rgba(248,113,113,0.16)]' },
  blue: { border: 'border-blue-400/30', text: 'text-blue-300', soft: 'bg-blue-400/10', bar: 'from-blue-500 to-cyan-400', glow: 'shadow-[0_0_24px_rgba(59,130,246,0.16)]' },
  fuchsia: { border: 'border-fuchsia-400/30', text: 'text-fuchsia-300', soft: 'bg-fuchsia-400/10', bar: 'from-fuchsia-500 to-purple-500', glow: 'shadow-[0_0_24px_rgba(232,121,249,0.16)]' },
  slate: { border: 'border-white/10', text: 'text-slate-300', soft: 'bg-white/5', bar: 'from-slate-400 to-slate-500', glow: '' },
};

const BTN = {
  amber: 'bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950',
  emerald: 'bg-gradient-to-r from-emerald-400 to-cyan-500 text-slate-950',
  cyan: 'bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950',
  red: 'bg-gradient-to-r from-red-500 to-rose-500 text-white',
  blue: 'bg-gradient-to-r from-blue-500 to-cyan-400 text-slate-950',
  fuchsia: 'bg-gradient-to-r from-fuchsia-500 to-purple-500 text-white',
  ghost: 'border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10',
};

export function SimCard({ title, icon: Icon, accent = 'amber', right, className, bodyClass, children }) {
  const a = ACCENTS[accent] || ACCENTS.amber;
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn('relative border bg-[#0a0c08]/85 p-4 backdrop-blur-xl sm:p-5', a.border, CLIP, className)}
    >
      {(title || right) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title ? (
            <h3 className={cn('flex items-center gap-2 font-display text-[11px] font-black uppercase tracking-[0.22em]', a.text)}>
              {Icon ? <Icon size={13} /> : null} {title}
            </h3>
          ) : <span />}
          {right}
        </div>
      )}
      <div className={bodyClass}>{children}</div>
    </motion.section>
  );
}

export function Btn({ children, onClick, disabled, busy, variant = 'amber', className, type = 'button', title, style }) {
  return (
    <button
      type={type}
      title={title}
      onClick={onClick}
      disabled={disabled || busy}
      style={style}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 px-3 py-2 font-display text-[10px] font-black uppercase tracking-wider transition-all hover:brightness-110 active:scale-[0.97]',
        CLIP_SM, BTN[variant] || BTN.amber,
        (disabled || busy) && 'cursor-not-allowed opacity-40 hover:brightness-100',
        className,
      )}
    >
      {busy ? '⏳ ...' : children}
    </button>
  );
}

export function Chip({ children, className, tone }) {
  const a = tone ? ACCENTS[tone] : null;
  return (
    <span className={cn('inline-flex items-center gap-1 border px-2 py-0.5 text-[9px] font-bold', CLIP_SM, a ? cn(a.border, a.soft, a.text) : 'border-white/10 bg-white/5 text-slate-300', className)}>
      {children}
    </span>
  );
}

export function Bar({ value, max = 100, tone = 'auto', colorClass, className }) {
  const raw = max > 0 ? (Number(value) / max) * 100 : 0;
  const p = Math.max(0, Math.min(100, raw));
  const auto = p >= 65 ? 'from-emerald-400 to-cyan-500' : p >= 40 ? 'from-amber-400 to-orange-500' : 'from-red-500 to-rose-400';
  return (
    <div className={cn('h-2 overflow-hidden rounded-full bg-white/10', className)}>
      <div className={cn('h-full rounded-full bg-gradient-to-r transition-all duration-700', colorClass || auto)} style={{ width: `${p}%` }} />
    </div>
  );
}

export function MeterRow({ label, value, suffix = '٪', hint, max = 100, colorClass, danger = false }) {
  const p = max > 0 ? Math.max(0, Math.min(100, (Number(value) / max) * 100)) : 0;
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2 text-[10px]">
        <span className="text-slate-400">{label}</span>
        <span className={cn('font-display font-black tabular-nums', danger ? 'text-red-300' : 'text-white')}>
          {suffix === '٪' ? `${Math.round(Number(value) || 0).toLocaleString('en-US').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d])}٪` : `${Math.round(Number(value) || 0).toLocaleString('en-US').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d])}${suffix}`}
        </span>
      </div>
      <Bar value={value} max={max} colorClass={colorClass} />
      {hint ? <p className="mt-1 text-[9px] leading-4 text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function SimError({ children, className }) {
  if (!children) return null;
  return (
    <div className={cn('border border-red-400/40 bg-red-400/10 px-3 py-2 text-[11px] leading-5 text-red-200', CLIP_SM, className)}>
      {children}
    </div>
  );
}

export function SimInfo({ children, className }) {
  if (!children) return null;
  return (
    <div className={cn('border border-cyan-400/30 bg-cyan-400/10 px-3 py-2 text-[11px] leading-5 text-cyan-100', CLIP_SM, className)}>
      {children}
    </div>
  );
}

export function SimEmpty({ icon = '📭', children }) {
  return (
    <div className="rounded-lg border border-dashed border-white/10 bg-white/[0.02] px-4 py-7 text-center text-[11px] leading-6 text-slate-500">
      <span className="mb-1 block text-2xl opacity-70">{icon}</span>
      {children}
    </div>
  );
}

export function SimLoading({ label = 'در حال بارگذاری داده‌های شبیه‌ساز...' }) {
  return (
    <div className="flex items-center justify-center gap-3 border border-white/10 bg-[#0a0c08]/85 px-4 py-10 text-xs text-slate-400">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-amber-400 border-t-transparent" />
      {label}
    </div>
  );
}

export const inputCls = 'w-full rounded-md border border-white/10 bg-black/40 px-3 py-2 text-xs text-white outline-none transition focus:border-amber-400/50';
export const selectCls = 'w-full rounded-md border border-white/10 bg-black/40 px-3 py-2 text-xs text-white outline-none transition focus:border-amber-400/50';
