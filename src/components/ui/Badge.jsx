import { cn } from '../../utils/cn';

/* ─────────── Badge — NEXUS ORBIT v11 ───────────
   رنگ‌ها: cyan | magenta | green | red | amber | gold | blue | violet
──────────────────────────────────────────────── */

const COLORS = {
  cyan: 'border-cyan-400/30 bg-cyan-400/10 text-cyan-300',
  magenta: 'border-fuchsia-400/30 bg-fuchsia-400/10 text-fuchsia-300',
  green: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  red: 'border-red-400/30 bg-red-400/10 text-red-300',
  amber: 'border-amber-400/30 bg-amber-400/10 text-amber-300',
  gold: 'border-yellow-400/35 bg-yellow-400/10 text-yellow-300',
  blue: 'border-blue-400/30 bg-blue-400/10 text-blue-300',
  violet: 'border-violet-400/30 bg-violet-400/10 text-violet-300',
};

export default function Badge({ color = 'cyan', pulse = false, className, children, ...rest }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors duration-200',
        COLORS[color] || COLORS.cyan,
        className
      )}
      {...rest}
    >
      {pulse && (
        <span className="relative flex h-1.5 w-1.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-50" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-current" />
        </span>
      )}
      {children}
    </span>
  );
}
