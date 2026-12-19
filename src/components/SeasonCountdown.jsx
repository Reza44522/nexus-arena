import { Fragment } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { CalendarClock } from 'lucide-react';
import { useSeason } from '../context/SeasonContext';
import { formatJalali, toFa, pad2 } from '../utils/jalali';
import { cn } from '../utils/cn';

const CLIP = '[clip-path:polygon(0_0,calc(100%-18px)_0,100%_18px,100%_100%,18px_100%,0_calc(100%-18px))]';

const HERO_SIZE = {
  2: 'text-[2.15rem] sm:text-6xl md:text-7xl',
  3: 'text-[1.6rem] sm:text-5xl md:text-6xl',
  4: 'text-[1.25rem] sm:text-4xl md:text-5xl',
};
const PANEL_SIZE = {
  2: 'text-2xl sm:text-4xl',
  3: 'text-xl sm:text-3xl',
  4: 'text-base sm:text-2xl',
};

/* تقسیم زمان باقی‌مانده به روز/ساعت/دقیقه/ثانیه — هم‌گام با ساعت سرور در SeasonContext */
export function countdownParts(targetMs, nowMs) {
  const target = Number(targetMs);
  const now = Number(nowMs);
  const diff = Number.isFinite(target) && Number.isFinite(now) ? Math.max(0, target - now) : 0;
  return {
    total: diff,
    days: Math.floor(diff / 86400000),
    hours: Math.floor((diff % 86400000) / 3600000),
    minutes: Math.floor((diff % 3600000) / 60000),
    seconds: Math.floor((diff % 60000) / 1000),
  };
}

/* متن کوتاه فارسی برای نوار وضعیت */
export function formatCountdownShort(parts) {
  const clock = `${pad2(parts.hours)}:${pad2(parts.minutes)}:${pad2(parts.seconds)}`;
  if (parts.days > 0) return `${toFa(parts.days)} روز و ${toFa(clock)}`;
  return toFa(clock);
}

/* جداکنندهٔ چشمک‌زن بین خانه‌ها */
function CountSep({ hero }) {
  const dot = cn(
    'rounded-full bg-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.95)]',
    hero ? 'h-1.5 w-1.5 sm:h-2 sm:w-2' : 'h-1 w-1'
  );
  return (
    <span aria-hidden="true" className={cn('nxcd-colon flex flex-col items-center justify-center', hero ? 'gap-1.5 sm:gap-2' : 'gap-1')}>
      <span className={dot} />
      <span className={dot} />
    </span>
  );
}

/* یک خانهٔ عددی با انیمیشن تعویض رقم */
function CountUnit({ display, label, hero, reduce, index }) {
  const len = display.length;
  const table = hero ? HERO_SIZE : PANEL_SIZE;
  const sizeClass = table[len >= 4 ? 4 : len === 3 ? 3 : 2];
  return (
    <div
      className={cn(
        'relative min-w-0 overflow-hidden rounded-2xl border border-amber-400/35 bg-gradient-to-b from-amber-400/20 via-amber-500/10 to-[#120c1c]/60 text-center',
        hero ? 'px-1 py-3 sm:px-2 sm:py-5' : 'px-0.5 py-2.5 sm:py-4'
      )}
      style={{ boxShadow: '0 12px 40px -14px rgba(245,158,11,0.55), inset 0 1px 0 rgba(255,255,255,0.12)' }}
    >
      {/* نور عبوری روی خانه */}
      <span
        aria-hidden="true"
        className="nxcd-sweep pointer-events-none absolute inset-y-0 left-0 w-1/2"
        style={{ animationDelay: `${index * 0.45}s` }}
      />
      <span aria-hidden="true" className="pointer-events-none absolute right-1.5 top-1.5 h-2 w-2 border-r border-t border-amber-200/60" />
      <span aria-hidden="true" className="pointer-events-none absolute bottom-1.5 left-1.5 h-2 w-2 border-b border-l border-amber-200/60" />

      <p className={cn('relative mb-1.5 font-bold tracking-wide text-amber-200/80', hero ? 'text-[9px] sm:text-[11px]' : 'text-[8px] sm:text-[10px]')}>
        {label}
      </p>

      <div className={cn('relative flex items-center justify-center leading-none', sizeClass)} aria-hidden="true">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={display}
            dir="ltr"
            initial={reduce ? { opacity: 0 } : { y: '-0.85em', opacity: 0, scale: 0.82, filter: 'blur(6px)' }}
            animate={{ y: 0, opacity: 1, scale: 1, filter: 'blur(0px)' }}
            exit={reduce ? { opacity: 0 } : { y: '0.85em', opacity: 0, scale: 0.82, filter: 'blur(6px)' }}
            transition={{ duration: reduce ? 0 : 0.34, ease: [0.22, 1, 0.36, 1] }}
            className="nxcd-digit inline-block font-display text-[1em] font-black leading-none tabular-nums text-amber-50"
            style={{ textShadow: '0 0 18px rgba(251,191,36,0.65), 0 0 44px rgba(245,158,11,0.45)' }}
          >
            {display}
          </motion.span>
        </AnimatePresence>
      </div>
    </div>
  );
}

/* نمای خالص شمارش معکوس — بدون وابستگی به Context (قابل استفاده در پیش‌نمایش/تست) */
export function CountdownView({
  parts,
  startsAt,
  seasonName = 'سیزن',
  variant = 'hero',
  showHeader = true,
  reduce = false,
  className,
}) {
  const hero = variant === 'hero';
  const units = [
    { key: 'days', label: 'روز', value: parts.days },
    { key: 'hours', label: 'ساعت', value: parts.hours },
    { key: 'minutes', label: 'دقیقه', value: parts.minutes },
    { key: 'seconds', label: 'ثانیه', value: parts.seconds },
  ];
  const remainingShort = formatCountdownShort(parts);

  return (
    <section
      dir="rtl"
      role="timer"
      aria-label={`زمان باقی‌مانده تا شروع سیزن: ${remainingShort}`}
      className={cn('relative mx-auto w-full', hero ? 'max-w-3xl' : 'max-w-md', className)}
    >
      {/* هالهٔ چرخان پشت پنل */}
      {hero && (
        <div aria-hidden="true" className="pointer-events-none absolute -inset-3 z-0 opacity-70">
          <div className="nxcd-orbit absolute inset-0 rounded-[2rem] bg-[conic-gradient(from_0deg,rgba(251,191,36,0.3),transparent_28%,rgba(232,121,249,0.24)_52%,transparent_76%,rgba(251,191,36,0.3))] blur-2xl" />
        </div>
      )}

      <div
        className={cn(
          'relative z-10 overflow-hidden border border-amber-400/35 bg-[#0a0a16]/90 backdrop-blur-2xl',
          CLIP,
          hero ? 'px-4 py-5 sm:px-7 sm:py-7' : 'px-3 py-4 sm:px-4 sm:py-5'
        )}
        style={{ boxShadow: '0 0 70px -20px rgba(245,158,11,0.5), inset 0 0 70px -34px rgba(251,191,36,0.4)' }}
      >
        {/* نوار خطر متحرک بالای پنل */}
        <div
          aria-hidden="true"
          className="nxcd-stripe pointer-events-none absolute inset-x-0 top-0 h-1 bg-[repeating-linear-gradient(45deg,#f59e0b_0,#f59e0b_10px,#78350f_10px,#78350f_20px)] opacity-80"
        />
        {/* هاله‌های داخلی */}
        <div aria-hidden="true" className="pointer-events-none absolute -top-24 left-1/2 h-56 w-[120%] -translate-x-1/2 rounded-full bg-amber-500/15 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-24 right-1/4 h-48 w-72 rounded-full bg-fuchsia-600/10 blur-3xl" />
        {/* براکت‌های گوشه */}
        <span aria-hidden="true" className="pointer-events-none absolute right-2 top-3 h-4 w-4 border-r-2 border-t-2 border-amber-300/70" />
        <span aria-hidden="true" className="pointer-events-none absolute bottom-2 left-2 h-4 w-4 border-b-2 border-l-2 border-fuchsia-400/60" />

        <div className="relative">
          {showHeader && (
            <div className={cn('flex flex-col items-center text-center', hero ? 'mb-4 gap-2 sm:mb-5' : 'mb-3 gap-1.5')}>
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 font-bold text-amber-200',
                  hero ? 'px-3 py-1 text-[10px] sm:text-[11px]' : 'px-2.5 py-0.5 text-[9px]'
                )}
              >
                <span className="nxcd-dot h-1.5 w-1.5 rounded-full bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,1)]" />
                شمارش معکوس آغاز سیزن
              </span>
              {hero ? (
                <h2 className="font-display text-lg font-black text-white sm:text-2xl">
                  تا آغاز سیزن <span className="text-amber-300">«{seasonName}»</span>
                </h2>
              ) : (
                <p className="text-[11px] font-bold text-amber-100/90">
                  تا آغاز سیزن «{seasonName}»
                </p>
              )}
            </div>
          )}

          <div
            className={cn(
              'grid w-full grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] items-stretch',
              hero ? 'gap-x-1 sm:gap-x-2' : 'gap-x-0.5 sm:gap-x-1.5'
            )}
          >
            {units.map((u, i) => (
              <Fragment key={u.key}>
                {i > 0 && <CountSep hero={hero} />}
                <CountUnit
                  display={toFa(pad2(u.value))}
                  label={u.label}
                  hero={hero}
                  reduce={reduce}
                  index={i}
                />
              </Fragment>
            ))}
          </div>

          <div
            className={cn(
              'mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center',
              hero ? 'text-[11px] sm:text-xs' : 'text-[10px]'
            )}
          >
            <span className="inline-flex items-center gap-1.5 font-bold text-amber-100/90">
              <CalendarClock size={hero ? 14 : 12} className="text-amber-300" />
              زمان شروع: {formatJalali(startsAt)}
            </span>
            <span aria-hidden="true" className="hidden h-3 w-px bg-white/15 sm:inline-block" />
            <span className="text-slate-400">
              به وقت ایران • <span className="font-bold text-amber-200">{remainingShort}</span> مانده
            </span>
          </div>

          {/* خط نورانی متحرک */}
          <div aria-hidden="true" className="relative mt-4 h-1 w-full overflow-hidden rounded-full bg-white/5">
            <div className="nxcd-shimmer absolute inset-0" />
          </div>
        </div>
      </div>
    </section>
  );
}

/* شمارش معکوس بزرگ و انیمیشنی شروع سیزن.
   فقط وقتی وضعیت سیزن «در انتظار شروع» (waiting) باشد نمایش داده می‌شود و
   ثانیه‌شمار آن از ساعت همگام‌شدهٔ سرور در SeasonContext می‌آید. */
export default function SeasonCountdown({ variant = 'hero', showHeader = true, className }) {
  const { season, status, now } = useSeason();
  const reduce = useReducedMotion();

  if (status !== 'waiting' || !season?.starts_at) return null;
  const targetMs = new Date(season.starts_at).getTime();
  if (!Number.isFinite(targetMs)) return null;

  return (
    <CountdownView
      parts={countdownParts(targetMs, now)}
      startsAt={season.starts_at}
      seasonName={season.season_name || 'سیزن'}
      variant={variant}
      showHeader={showHeader}
      reduce={Boolean(reduce)}
      className={className}
    />
  );
}
