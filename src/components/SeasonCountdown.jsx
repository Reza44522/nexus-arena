import { Fragment, useEffect, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { useSeason } from '../context/SeasonContext';
import { formatJalali, toFa, pad2 } from '../utils/jalali';
import { cn } from '../utils/cn';

const HERO_SIZE = {
  2: 'text-[2rem] sm:text-5xl md:text-6xl',
  3: 'text-[1.5rem] sm:text-4xl md:text-5xl',
  4: 'text-[1.15rem] sm:text-3xl md:text-4xl',
};
const PANEL_SIZE = {
  2: 'text-2xl sm:text-3xl',
  3: 'text-xl sm:text-2xl',
  4: 'text-base sm:text-xl',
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

/* جداکنندهٔ بین خانه‌ها */
function CountSep({ hero }) {
  const dot = cn('rounded-full bg-amber-300/70', hero ? 'h-1 w-1 sm:h-1.5 sm:w-1.5' : 'h-1 w-1');
  return (
    <span aria-hidden="true" className={cn('nxcd-colon flex flex-col items-center justify-center', hero ? 'gap-1.5' : 'gap-1')}>
      <span className={dot} />
      <span className={dot} />
    </span>
  );
}

/* یک خانهٔ عددی */
function CountUnit({ display, label, hero }) {
  const len = display.length;
  const table = hero ? HERO_SIZE : PANEL_SIZE;
  const sizeClass = table[len >= 4 ? 4 : len === 3 ? 3 : 2];
  return (
    <div
      className={cn(
        'relative min-w-0 overflow-hidden rounded-xl border border-amber-400/20 bg-gradient-to-b from-amber-400/[0.09] to-amber-500/[0.02] text-center',
        hero ? 'px-1 py-3 sm:px-2 sm:py-4' : 'px-0.5 py-2.5 sm:py-3.5'
      )}
    >
      <p className={cn('mb-1.5 font-bold tracking-wide text-amber-200/70', hero ? 'text-[9px] sm:text-[10px]' : 'text-[8px] sm:text-[10px]')}>
        {label}
      </p>
      <div className={cn('flex items-center justify-center leading-none', sizeClass)} aria-hidden="true">
        <span dir="ltr" className="nxcd-digit inline-block font-display text-[1em] font-black leading-none tabular-nums text-amber-50">
          {display}
        </span>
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
      data-reduced={reduce ? 'true' : undefined}
      className={cn('relative mx-auto w-full', hero ? 'max-w-3xl' : 'max-w-md', className)}
    >
      <div
        className={cn(
          'relative overflow-hidden rounded-2xl border border-amber-400/20 bg-[#0c0e19]/90',
          hero ? 'px-4 py-5 sm:px-7 sm:py-6' : 'px-3 py-4 sm:px-4 sm:py-5'
        )}
      >
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-amber-300/50 to-transparent" />

        <div className="relative">
          {showHeader && (
            <div className={cn('flex flex-col items-center text-center', hero ? 'mb-4 gap-2' : 'mb-3 gap-1.5')}>
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-400/[0.08] font-bold text-amber-200',
                  hero ? 'px-3 py-1 text-[10px] sm:text-[11px]' : 'px-2.5 py-0.5 text-[9px]'
                )}
              >
                <span className="nxcd-dot h-1.5 w-1.5 rounded-full bg-amber-300" />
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
                <CountUnit display={toFa(pad2(u.value))} label={u.label} hero={hero} />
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
            <span aria-hidden="true" className="hidden h-3 w-px bg-white/10 sm:inline-block" />
            <span className="text-slate-400">
              به وقت ایران • <span className="font-bold text-amber-200">{remainingShort}</span> مانده
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

/* شمارش معکوس شروع سیزن — فقط در وضعیت waiting نمایش داده می‌شود.
   ثانیه‌شمار از ساعت همگام‌شدهٔ سرور در SeasonContext می‌آید. */
export default function SeasonCountdown({ variant = 'hero', showHeader = true, className }) {
  const { season, status, now } = useSeason();
  const [reduce, setReduce] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return undefined;
    const apply = () => setReduce(mq.matches);
    apply();
    mq.addEventListener ? mq.addEventListener('change', apply) : mq.addListener(apply);
    return () => {
      mq.removeEventListener ? mq.removeEventListener('change', apply) : mq.removeListener(apply);
    };
  }, []);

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
      reduce={reduce}
      className={className}
    />
  );
}
