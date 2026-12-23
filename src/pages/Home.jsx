import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Swords, Trophy, Snowflake, Search, Activity, Users, Banknote, Radar, Medal,
  Zap, Skull, ChevronLeft, Flame, Newspaper
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { toFa } from '../data/countries';
import { cn } from '../utils/cn';
import HomeWorldMap from '../components/HomeWorldMap';
import SeasonCountdown from '../components/SeasonCountdown';

const pad = (n) => String(n).padStart(2, '0');

const timeAgo = (ts) => {
  const m = Math.floor((Date.now() - new Date(ts).getTime()) / 60000);
  if (m < 1) return 'همین حالا';
  if (m < 60) return `${toFa(m)} دقیقه پیش`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${toFa(h)} ساعت پیش`;
  return `${toFa(Math.floor(h / 24))} روز پیش`;
};

function countdownText(ts, now) {
  const d = new Date(ts).getTime() - now;
  if (d <= 0) return 'در حال برگزاری!';
  return `${pad(Math.floor(d / 3600000))}:${pad(Math.floor((d % 3600000) / 60000))}:${pad(Math.floor((d % 60000) / 1000))}`;
}

/* کارت جام — شمارش معکوس مستقل تا کل صفحه هر ثانیه رندر نشود */
function TournamentItem({ t, onJoin }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!t.next_round_at) return undefined;
    const target = new Date(t.next_round_at).getTime();
    if (!Number.isFinite(target) || target <= Date.now()) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [t.next_round_at]);

  return (
    <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3.5 transition-colors hover:border-cyan-300/20">
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-2 text-xs font-bold text-white">
          <Trophy size={14} className="shrink-0 text-amber-300" />
          <span className="truncate">{t.title}</span>
        </p>
        <span className="shrink-0 font-display text-[11px] font-bold tabular-nums text-amber-300" dir="ltr">
          {t.next_round_at ? `⏱ ${countdownText(t.next_round_at, now)}` : '—'}
        </span>
      </div>
      <button
        type="button"
        onClick={onJoin}
        className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-bold text-cyan-300 transition-colors hover:text-white"
      >
        شرکت در نبردها <ChevronLeft size={12} />
      </button>
    </div>
  );
}

/* ─────────── Home v11 «ORBIT» — نبض زنده آرنا ─────────── */
export default function Home() {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const navigate = useNavigate();
  const [matches, setMatches] = useState([]);
  const [sanctions, setSanctions] = useState([]);
  const [spies, setSpies] = useState([]);
  const [newUsers, setNewUsers] = useState([]);
  const [tours, setTours] = useState([]);
  const [countries, setCountries] = useState([]);

  const load = async () => {
    const since = new Date(Date.now() - 24 * 3600000).toISOString();
    const [mR, sR, spR, uR, tR, cR] = await Promise.all([
      supabase.from('war_matches').select('*').gte('created_at', since).order('created_at', { ascending: false }).limit(120),
      supabase.from('sanctions').select('*').gte('created_at', since).order('created_at', { ascending: false }).limit(60),
      supabase.from('spy_ops').select('*').gte('created_at', since).order('created_at', { ascending: false }).limit(60),
      supabase.from('profiles').select('username').gte('created_at', since).limit(60),
      supabase.from('war_tournaments').select('*').eq('status', 'open').limit(3),
      supabase.from('player_countries').select('id, name_fa, flag').limit(200),
    ]);
    setMatches(mR.data || []);
    setSanctions(sR.data || []);
    setSpies(spR.data || []);
    setNewUsers(uR.data || []);
    setTours(tR.data || []);
    setCountries(cR.data || []);
  };

  useEffect(() => {
    load();
    const ch = supabase
      .channel('home-live-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'war_matches' }, () => load())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'sanctions' }, () => load())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'spy_ops' }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
    // eslint-disable-next-line
  }, []);

  const nameOf = (id) => { const c = countries.find((x) => x.id === id); return c ? `${c.flag} ${c.name_fa}` : '—'; };

  /* نمودار ۲۴ ساعت */
  const hours = useMemo(() => {
    const H = Array.from({ length: 24 }, (_, i) => ({ i, count: 0 }));
    const bump = (ts) => {
      const d = new Date(ts);
      const idx = 23 - Math.floor((Date.now() - d.getTime()) / 3600000);
      if (idx >= 0 && idx < 24) H[idx].count += 1;
    };
    matches.forEach((m) => bump(m.created_at));
    sanctions.forEach((s) => bump(s.created_at));
    spies.forEach((s) => bump(s.created_at));
    return H;
  }, [matches, sanctions, spies]);
  const maxCount = Math.max(1, ...hours.map((h) => h.count));

  /* فید زنده */
  const feed = useMemo(() => {
    const ev = [
      ...matches.filter((m) => m.status === 'finished').map((m) => ({ t: m.finished_at || m.created_at, icon: Swords, cls: 'text-red-300 bg-red-400/10', txt: `نبرد ${nameOf(m.attacker_country)} ⚔ ${nameOf(m.defender_country)} — برنده: ${nameOf(m.winner_country)}` })),
      ...matches.filter((m) => m.status !== 'finished').map((m) => ({ t: m.created_at, icon: Flame, cls: 'text-amber-300 bg-amber-400/10', txt: `🚨 اعلام جنگ: ${nameOf(m.attacker_country)} ⚔ ${nameOf(m.defender_country)}` })),
      ...sanctions.map((s) => ({ t: s.created_at, icon: Snowflake, cls: 'text-cyan-300 bg-cyan-400/10', txt: `🥶 تحریم جدید روی ${nameOf(s.defender_country)}` })),
      ...spies.map((s) => ({ t: s.created_at, icon: Search, cls: 'text-violet-300 bg-violet-400/10', txt: `🕵️ جاسوسی ${nameOf(s.spy_country)} از ${nameOf(s.target_country)}` })),
    ];
    return ev.sort((a, b) => new Date(b.t) - new Date(a.t)).slice(0, 10);
    // eslint-disable-next-line
  }, [matches, sanctions, spies, countries]);

  /* فرماندهان برتر واقعی */
  const top = useMemo(() => {
    const all = {};
    matches.forEach((m) => { if (m.status === 'finished' && m.winner_country) all[m.winner_country] = (all[m.winner_country] || 0) + 1; });
    return Object.entries(all).sort((a, b) => b[1] - a[1]).slice(0, 3);
  }, [matches]);

  const activeWars = matches.filter((m) => m.status !== 'finished').length;
  const finishedWars = matches.filter((m) => m.status === 'finished').length;

  const liveStats = [
    { icon: Swords, label: 'نبردهای جاری', value: activeWars, tone: 'text-red-300 bg-red-400/10' },
    { icon: Snowflake, label: 'تحریم‌های فعال', value: sanctions.length, tone: 'text-cyan-300 bg-cyan-400/10' },
    { icon: Search, label: 'عملیات جاسوسی', value: spies.length, tone: 'text-violet-300 bg-violet-400/10' },
    { icon: Trophy, label: 'جام‌های فعال', value: tours.length, tone: 'text-amber-300 bg-amber-400/10' },
  ];

  const activity = [
    { icon: Swords, label: 'نبرد در ۲۴ ساعت', value: matches.length, tone: 'text-red-300 bg-red-400/10' },
    { icon: Snowflake, label: 'تحریم جدید', value: sanctions.length, tone: 'text-cyan-300 bg-cyan-400/10' },
    { icon: Search, label: 'عملیات جاسوسی', value: spies.length, tone: 'text-violet-300 bg-violet-400/10' },
    { icon: Users, label: 'فرمانده جدید', value: newUsers.length, tone: 'text-emerald-300 bg-emerald-400/10' },
    { icon: Trophy, label: 'جام فعال', value: tours.length, tone: 'text-amber-300 bg-amber-400/10' },
    { icon: Banknote, label: 'جوایز پرداختی (WD)', value: finishedWars * 150, tone: 'text-fuchsia-300 bg-fuchsia-400/10' },
  ];

  return (
    <div className="relative min-h-screen overflow-hidden px-4 pb-20 pt-6 sm:pt-8">
      <div className="relative mx-auto max-w-7xl">
        {/* ─────────── HERO ─────────── */}
        <section className="relative overflow-hidden rounded-3xl border border-white/[0.07] bg-gradient-to-b from-white/[0.035] to-transparent px-5 py-8 sm:px-9 sm:py-12">
          {/* تزئینات ثابت و سبک */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(560px_300px_at_88%_-10%,rgba(56,189,248,0.14),transparent_65%),radial-gradient(420px_260px_at_8%_110%,rgba(129,140,248,0.10),transparent_65%)]" />
          <svg aria-hidden="true" className="pointer-events-none absolute -left-24 top-1/2 hidden h-[460px] w-[460px] -translate-y-1/2 text-cyan-300/15 lg:block" viewBox="0 0 460 460" fill="none">
            <circle cx="230" cy="230" r="210" stroke="currentColor" strokeWidth="1" strokeDasharray="4 10" />
            <circle cx="230" cy="230" r="160" stroke="currentColor" strokeWidth="1" />
            <circle cx="230" cy="230" r="108" stroke="currentColor" strokeWidth="1" strokeDasharray="2 8" />
            <circle cx="230" cy="230" r="62" stroke="currentColor" strokeWidth="1" />
            <path d="M230 20v420M20 230h420" stroke="currentColor" strokeWidth="0.6" strokeDasharray="2 12" />
            <circle cx="230" cy="70" r="4" fill="rgb(125 211 252 / 0.55)" />
            <circle cx="362" cy="320" r="3" fill="rgb(165 180 252 / 0.5)" />
            <circle cx="112" cy="300" r="3" fill="rgb(125 211 252 / 0.35)" />
          </svg>

          <div className="relative max-w-3xl">
            <span className="nx-chip">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              سرورها آنلاین • فصل ۱۲ زنده است
            </span>

            <h1 className="mt-5 text-4xl font-black leading-[1.2] text-white sm:text-5xl lg:text-6xl">
              نبض <span className="text-gradient">نبرد</span> در دستان تو
            </h1>

            <p className="mt-3 font-display text-[11px] font-bold tracking-[0.18em] text-cyan-300/75 sm:text-xs">
              دیپلماسی • جاسوسی • تحریم • جنگ تمام‌عیار
            </p>

            <p className="mt-5 max-w-xl text-sm leading-8 text-slate-400">
              یک کشور بساز، اتحاد ببند، جاسوسی کن، تحریم بزن و در نبردهای تن‌به‌تن، جام‌های بزرگ و جنگ‌های مختصاتی، تاریخ دیجیتال را تو بنویس.
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => navigate(user ? '/war' : '/register')}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-indigo-500 px-6 py-3.5 text-sm font-black text-slate-950 shadow-[0_14px_36px_-18px_rgba(56,189,248,0.9)] transition hover:brightness-110 active:scale-[0.985]"
              >
                <Swords size={16} />
                ورود به اتاق جنگ
              </button>
              <button
                type="button"
                onClick={() => navigate('/rankings', { state: user ? undefined : undefined })}
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-6 py-3.5 text-sm font-black text-slate-100 transition-colors hover:border-cyan-300/30 hover:bg-cyan-400/10 hover:text-cyan-100 active:scale-[0.985]"
              >
                <Medal size={16} />
                رتبه‌بندی جهانی
              </button>
              <button
                type="button"
                onClick={() => navigate('/times')}
                className="inline-flex items-center gap-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.07] px-6 py-3.5 text-sm font-black text-amber-200 transition-colors hover:bg-amber-400/15 active:scale-[0.985]"
              >
                <Newspaper size={16} />
                نکسوس تایمز
              </button>
            </div>
          </div>
        </section>

        {/* ─────────── شمارش معکوس آغاز سیزن ─────────── */}
        <SeasonCountdown variant="hero" className="mt-8" />

        {/* ─────────── نوار وضعیت زنده ─────────── */}
        <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {liveStats.map((s) => (
            <div key={s.label} className="nx-surface flex items-center gap-3 p-4">
              <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl', s.tone)}>
                <s.icon size={17} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[10px] font-bold tracking-wide text-slate-400">{s.label}</span>
                <span className="mt-0.5 block font-display text-2xl font-black leading-none text-white">{toFa(s.value)}</span>
              </span>
            </div>
          ))}
        </div>

        {/* ─────────── 🛰 نقشه ماهواره‌ای تصرف جهانی ─────────── */}
        <HomeWorldMap />

        {/* ─────────── آمار ۲۴ ساعت ─────────── */}
        <section className="mt-16">
          <div className="mb-5 flex items-center gap-3">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-cyan-400/10 text-cyan-300">
              <Activity size={15} />
            </span>
            <h2 className="font-display text-base font-black text-white sm:text-lg">ضربان ۲۴ ساعت گذشته آرنا</h2>
            <span className="h-px flex-1 bg-gradient-to-l from-transparent via-white/10 to-transparent" />
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {activity.map((a) => (
              <div key={a.label} className="nx-surface p-4">
                <span className={cn('grid h-9 w-9 place-items-center rounded-lg', a.tone)}>
                  <a.icon size={16} />
                </span>
                <p className="mt-3 font-display text-2xl font-black tabular-nums text-white">{toFa(a.value)}</p>
                <p className="mt-1 text-[11px] text-slate-400">{a.label}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ─────────── نمودار + فید زنده ─────────── */}
        <div className="mt-8 grid gap-5 lg:grid-cols-2">
          <div className="nx-surface p-5 sm:p-6">
            <p className="mb-5 flex items-center gap-2 font-display text-[11px] font-bold uppercase tracking-[0.18em] text-cyan-300">
              <Zap size={13} /> نمودار فعالیت ساعت‌به‌ساعت
            </p>
            <div className="flex h-40 items-end gap-1" dir="ltr">
              {hours.map((h, i) => (
                <div key={i} className="group relative flex h-full flex-1 items-end" title={`${toFa(h.count)} رویداد`}>
                  <div
                    className={cn(
                      'w-full rounded-t-[3px] transition-colors',
                      h.count ? 'bg-gradient-to-t from-cyan-500/45 to-indigo-400/80 group-hover:to-indigo-300' : 'bg-white/[0.06]'
                    )}
                    style={{ height: `${Math.max(3, (h.count / maxCount) * 100)}%` }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-2 flex justify-between font-mono text-[9px] text-slate-500">
              <span>۲۴ ساعت پیش</span><span>۱۲ ساعت پیش</span><span>اکنون</span>
            </div>
          </div>

          <div className="nx-surface p-5 sm:p-6">
            <p className="mb-5 flex items-center gap-2 font-display text-[11px] font-bold uppercase tracking-[0.18em] text-rose-300">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-400" /> فید زنده رویدادها
            </p>
            <div className="chat-scroll max-h-64 space-y-2 overflow-y-auto pl-1">
              {feed.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">آرنا آرام است... اولین اتفاق را تو بساز!</p>
              ) : feed.map((e, i) => (
                <div key={i} className="flex items-center gap-3 rounded-xl border border-white/[0.05] bg-white/[0.02] p-2.5">
                  <span className={cn('grid h-7 w-7 shrink-0 place-items-center rounded-lg', e.cls)}>
                    <e.icon size={13} />
                  </span>
                  <span className="flex-1 text-[11px] leading-5 text-slate-300">{e.txt}</span>
                  <span className="shrink-0 text-[9px] text-slate-500">{timeAgo(e.t)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ─────────── برترین‌ها + جام‌ها ─────────── */}
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <div className="nx-surface p-5 sm:p-6">
            <p className="mb-4 flex items-center gap-2 font-display text-[11px] font-bold uppercase tracking-[0.18em] text-amber-300">
              <Medal size={13} /> فرماندهان برتر ۲۴ ساعت
            </p>
            {top.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">هنوز نبردی تمام نشده — اولین قهرمان باش!</p>
            ) : top.map(([id, w], i) => (
              <div
                key={id}
                className={cn(
                  'mb-2 flex items-center gap-3 rounded-xl border p-3.5 last:mb-0',
                  i === 0 ? 'border-amber-400/25 bg-amber-400/[0.06]' : 'border-white/[0.05] bg-white/[0.02]'
                )}
              >
                <span className="font-display text-base font-black text-slate-400">#{toFa(i + 1)}</span>
                <span className="flex-1 truncate text-xs font-bold text-white">{nameOf(id)}</span>
                <span className="text-[11px] font-bold text-amber-300">{toFa(w)} پیروزی</span>
                {i === 0 && <Skull size={14} className="text-amber-300" />}
              </div>
            ))}
          </div>

          <div className="nx-surface p-5 sm:p-6">
            <p className="mb-4 flex items-center gap-2 font-display text-[11px] font-bold uppercase tracking-[0.18em] text-cyan-300">
              <Trophy size={13} /> جام‌های در حال برگزاری
            </p>
            {tours.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">جامی فعال نیست — ادمین به‌زودی شروع می‌کند!</p>
            ) : (
              <div className="space-y-2">
                {tours.map((t) => (
                  <TournamentItem key={t.id} t={t} onJoin={() => navigate('/war')} />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* ─────────── CTA پایانی ─────────── */}
        <section className="relative mt-12 overflow-hidden rounded-3xl border border-white/[0.07] bg-gradient-to-l from-cyan-500/[0.08] via-indigo-500/[0.08] to-fuchsia-500/[0.06] p-8 text-center sm:p-12">
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/50 to-transparent" />
          <h2 className="font-display text-2xl font-black text-white sm:text-3xl">امپراتوری‌ات را همین حالا بساز</h2>
          <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-slate-400">
            {toFa(countries.length)} کشور فعال در آرنا منتظر چالش تو هستند. تاریخ را قهرمانان می‌نویسند — نه تماشاگران.
          </p>
          <button
            type="button"
            onClick={() => navigate(user ? (isAdmin ? '/admin?tab=warroom' : '/war') : '/claim')}
            className="mt-7 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-indigo-500 px-8 py-3.5 text-sm font-black text-slate-950 shadow-[0_16px_40px_-18px_rgba(56,189,248,0.9)] transition hover:brightness-110 active:scale-[0.985]"
          >
            <Flame size={16} />
            شروع فرماندهی
          </button>
        </section>
      </div>
    </div>
  );
}
