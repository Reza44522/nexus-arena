import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Clock, LockKeyhole, LogOut, ShieldAlert, Hourglass } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSeason } from '../context/SeasonContext';
import { formatJalali, toFa, pad2 } from '../utils/jalali';
import { cn } from '../utils/cn';

/* ⛔ نگهبان دسترسی بازیکنان هنگام انتظار/پایان/بسته‌بودن سیزن.
   فقط برای کاربران غیرادمینی که وارد شده‌اند نمایش داده می‌شود؛
   ادمین همیشه آزاد است و مهمان‌ها صفحات عمومی را می‌بینند. */
export default function SeasonAccessGate() {
  const { user, profile, profileLoading, logout, isAdmin } = useAuth();
  const { loaded, season, status, statusLabel, playersAllowed, now, closedMessage } = useSeason();
  const [splashDone, setSplashDone] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setSplashDone(true), 2800);
    return () => clearTimeout(t);
  }, []);

  const admin = isAdmin || profile?.role === 'admin';
  if (admin || !user) return null;

  // تا مشخص‌شدن نقش کاربر (ادمین یا بازیکن) و وضعیت سیزن، اسپلش کوتاه نشان بده
  if (!loaded && !splashDone) return <Splash />;
  if (profileLoading && !playersAllowed && !splashDone) return <Splash />;
  if (!season) return null;
  if (playersAllowed) return null;

  const waiting = status === 'waiting';
  const tone = waiting
    ? {
        border: 'border-amber-500/40',
        bg: 'from-amber-500/20 to-orange-500/10',
        text: 'text-amber-200',
        glow: 'rgba(245,158,11,0.35)',
        bar: 'bg-[repeating-linear-gradient(45deg,#f59e0b_0,#f59e0b_12px,#78350f_12px,#78350f_24px)]',
      }
    : {
        border: 'border-rose-500/40',
        bg: 'from-rose-500/20 to-fuchsia-500/10',
        text: 'text-rose-200',
        glow: 'rgba(244,63,94,0.35)',
        bar: 'bg-[repeating-linear-gradient(45deg,#f43f5e_0,#f43f5e_12px,#7f1d1d_12px,#7f1d1d_24px)]',
      };

  let cd = null;
  if (waiting && season.starts_at) {
    const diff = Math.max(0, new Date(season.starts_at).getTime() - now);
    cd = {
      d: Math.floor(diff / 86400000),
      h: Math.floor((diff % 86400000) / 3600000),
      m: Math.floor((diff % 3600000) / 60000),
      s: Math.floor((diff % 60000) / 1000),
    };
  }

  const title = waiting
    ? `سیزن «${season.season_name}» به‌زودی آغاز می‌شود`
    : status === 'ended'
      ? `سیزن «${season.season_name}» به پایان رسیده است`
      : status === 'closed'
        ? 'سیزن در حال حاضر غیرفعال است'
        : 'ورود بازیکنان در حال حاضر بسته است';

  return (
    <div className="fixed inset-0 z-[19000] overflow-y-auto bg-[#050510]">
      <style>{`@keyframes season-stripe { to { background-position: 24px 0; } }`}</style>
      <div className={cn('fixed inset-x-0 top-0 z-10 h-1.5 animate-[season-stripe_1s_linear_infinite]', tone.bar)} />
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_20%_10%,rgba(34,211,238,0.10),transparent_50%),radial-gradient(circle_at_80%_90%,rgba(232,121,249,0.10),transparent_50%)]" />

      <div className="relative mx-auto flex min-h-full w-full max-w-lg flex-col items-center justify-center gap-5 px-4 py-10">
        <div className="relative h-24 w-24">
          <motion.span
            animate={{ scale: [1, 1.5], opacity: [0.4, 0] }}
            transition={{ duration: 1.6, repeat: Infinity }}
            className={cn('absolute inset-0 rounded-full', waiting ? 'bg-amber-500/30' : 'bg-rose-500/30')}
          />
          <div className={cn('relative grid h-24 w-24 place-items-center rounded-3xl border-2 bg-gradient-to-br', tone.border, tone.bg)} style={{ boxShadow: `0 0 60px ${tone.glow}` }}>
            {waiting ? <Hourglass className={cn('h-10 w-10', tone.text)} /> : status === 'ended' ? <Clock className={cn('h-10 w-10', tone.text)} /> : <LockKeyhole className={cn('h-10 w-10', tone.text)} />}
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[10px] font-bold text-slate-300">
          <ShieldAlert size={12} className={tone.text} />
          وضعیت سیزن: <span className={tone.text}>{statusLabel}</span>
        </div>

        <h1 className="text-center font-display text-2xl font-black text-white sm:text-3xl">{title}</h1>

        {waiting ? (
          <>
            {cd && (
              <div className="grid w-full grid-cols-4 gap-2">
                {[
                  { v: cd.d, l: 'روز' },
                  { v: cd.h, l: 'ساعت' },
                  { v: cd.m, l: 'دقیقه' },
                  { v: cd.s, l: 'ثانیه' },
                ].map((x) => (
                  <div key={x.l} className="rounded-2xl border border-amber-500/30 bg-amber-500/10 py-3 text-center">
                    <p className="font-display text-2xl font-black tabular-nums text-amber-300">{toFa(pad2(x.v))}</p>
                    <p className="mt-1 text-[10px] text-slate-400">{x.l}</p>
                  </div>
                ))}
              </div>
            )}
            <p className="text-center text-xs text-amber-200/80">
              ⏳ زمان شروع: {formatJalali(season.starts_at)}
            </p>
            <div className="w-full rounded-2xl border border-white/10 bg-white/5 p-4 text-center text-xs leading-6 text-slate-300">
              ثبت‌نام: <b className={season.registration_open ? 'text-emerald-300' : 'text-rose-300'}>{season.registration_open ? 'باز' : 'بسته'}</b>
              {' • '}
              ورود: <b className={season.login_open ? 'text-emerald-300' : 'text-rose-300'}>{season.login_open ? 'باز' : 'بسته'}</b>
              <br />
              دسترسی به داده‌های بازی هم‌زمان با شروع سیزن فعال می‌شود.
            </div>
          </>
        ) : (
          <>
            <div className="w-full rounded-2xl border border-white/10 bg-white/5 p-4 text-center">
              <p className={cn('text-sm font-bold leading-7', tone.text)}>{closedMessage}</p>
              {status === 'ended' && season.ends_at && (
                <p className="mt-2 text-[11px] text-slate-400">⏹ پایان سیزن: {formatJalali(season.ends_at)}</p>
              )}
            </div>
            <p className="text-center text-[11px] leading-6 text-slate-500">
              برای دسترسی مجدد، منتظر اعلام مدیریت بمان یا بعداً دوباره تلاش کن.
            </p>
          </>
        )}

        <button
          onClick={logout}
          className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-[11px] font-bold text-slate-400 transition hover:border-rose-400/40 hover:bg-rose-500/10 hover:text-rose-300"
        >
          <LogOut size={13} />
          خروج از حساب
        </button>
      </div>
    </div>
  );
}

function Splash() {
  return (
    <div className="fixed inset-0 z-[19000] grid place-items-center bg-[#050510]">
      <div className="relative">
        <span className="absolute inset-0 animate-ping rounded-2xl bg-cyan-400/20" />
        <div className="relative grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-cyan-400 to-fuchsia-500 font-display text-2xl font-black text-slate-950 shadow-[0_0_60px_rgba(34,211,238,0.5)]">
          N
        </div>
      </div>
    </div>
  );
}
