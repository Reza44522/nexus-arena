import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Swords, Trophy, Snowflake, Search, Activity, Users, Banknote, Radar, Medal,
  Skull, ChevronLeft, Flame, Newspaper, Map as MapIcon, Radio, Clock,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { toFa } from '../data/countries';
import { cn } from '../utils/cn';
import SeasonCountdown from '../components/SeasonCountdown';

/* نقشه ماهواره‌ای فقط نزدیک ویوپورت و به‌صورت lazy بارگذاری می‌شود
   (سرعت اولیه موبایل/دسکتاپ بالاتر، بدون حذف هیچ قابلیتی) */
const HomeWorldMap = lazy(() => import('../components/HomeWorldMap'));

const TICKER_ITEMS = [
  'دیپلماسی هوشمند',
  'شورای امنیت سازمان ملل',
  'اقتصاد و تجارت جهانی',
  'بلایای طبیعی',
  'جاسوسی سایبری',
  'جنگ‌های مختصاتی',
  'بازار تسلیحات',
  'مهاجرت و جمعیت',
];

const pad = (n) => String(n).padStart(2, '0');

/* شمارنده انیمیشنی */
function useCountUp(target, dur = 1400) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const goal = Math.max(0, Number(target) || 0);
    let start = null;
    let raf = 0;
    const step = (t) => {
      if (!start) start = t;
      const p = Math.min(1, (t - start) / dur);
      setV(Math.round(goal * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, dur]);
  return v;
}

const timeAgo = (ts) => {
  const m = Math.floor((Date.now() - new Date(ts).getTime()) / 60000);
  if (m < 1) return 'همین حالا';
  if (m < 60) return `${toFa(m)} دقیقه پیش`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${toFa(h)} ساعت پیش`;
  return `${toFa(Math.floor(h / 24))} روز پیش`;
};

/* کارت آماری ۲۴ ساعته */
function MetricCard({ icon: Icon, label, value, hint, accent, delay }) {
  const v = useCountUp(value, 1200);
  return (
    <motion.div
      initial={{ opacity: 0, y: 22 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] }}
      className="nx-metric"
      style={{ '--accent': accent }}
    >
      <div className="nx-metric__top">
        <span className="nx-metric__icon"><Icon size={15} /></span>
        <span className="nx-metric__hint">{hint}</span>
      </div>
      <p className="nx-metric__value">{toFa(v)}</p>
      <p className="nx-metric__label">{label}</p>
    </motion.div>
  );
}

/* کارت وضعیت زنده بالای صفحه */
function LiveCard({ icon: Icon, label, value, tag, accent, delay }) {
  const v = useCountUp(value, 1100);
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] }}
      className="nx-live-card"
      style={{ '--accent': accent }}
    >
      <div className="nx-live-card__head">
        <span className="nx-live-card__icon"><Icon size={17} /></span>
        <span className="nx-live-card__tag">{tag}</span>
      </div>
      <p className="nx-live-card__value">{toFa(v)}</p>
      <p className="nx-live-card__label">{label}</p>
    </motion.div>
  );
}

function MapSkeleton() {
  return (
    <div className="nx-map-skeleton" role="status" aria-label="در حال بارگذاری نقشه تصرف جهانی">
      <div className="nx-map-head">
        <span className="nx-eyebrow"><i /> GLOBAL OCCUPATION // LIVE SATELLITE</span>
        <h2 className="nx-section-title">نقشه <em>تصرف جهانی</em></h2>
        <p className="nx-section-sub mx-auto">
          کشورهای انتخاب‌شده توسط فرماندهان آرنا — قرمز یعنی تصرف‌شده، فیروزه‌ای یعنی منتظر تو!
        </p>
      </div>
      <div className="nx-map-skeleton__frame">
        <div className="flex flex-col items-center">
          <span className="nx-map-skeleton__pulse"><MapIcon size={24} /></span>
          <p className="nx-map-skeleton__text">در حال اتصال به ماهواره آرنا...</p>
        </div>
      </div>
    </div>
  );
}

/* بارگذاری تنبل نقشه وقتی کاربر به نزدیکی آن می‌رسد */
function DeferredWorldMap() {
  const ref = useRef(null);
  const [show, setShow] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || show) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setShow(true);
      return undefined;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShow(true);
          io.disconnect();
        }
      },
      { rootMargin: '560px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [show]);

  return (
    <div ref={ref}>
      {show ? (
        <Suspense fallback={<MapSkeleton />}>
          <HomeWorldMap />
        </Suspense>
      ) : (
        <MapSkeleton />
      )}
    </div>
  );
}

/* ─────────── Home v12 — AURORA COMMAND DECK ─────────── */
export default function Home() {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const navigate = useNavigate();
  const [now, setNow] = useState(Date.now());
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
    const t = setInterval(() => setNow(Date.now()), 1000);
    const ch = supabase
      .channel('home-live-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'war_matches' }, () => load())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'sanctions' }, () => load())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'spy_ops' }, () => load())
      .subscribe();
    return () => { clearInterval(t); supabase.removeChannel(ch); };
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
      ...matches.filter((m) => m.status === 'finished').map((m) => ({
        t: m.finished_at || m.created_at, icon: Swords, accent: '248 113 113',
        txt: `نبرد ${nameOf(m.attacker_country)} ⚔ ${nameOf(m.defender_country)} — برنده: ${nameOf(m.winner_country)}`,
      })),
      ...matches.filter((m) => m.status !== 'finished').map((m) => ({
        t: m.created_at, icon: Flame, accent: '251 191 36',
        txt: `🚨 اعلام جنگ: ${nameOf(m.attacker_country)} ⚔ ${nameOf(m.defender_country)}`,
      })),
      ...sanctions.map((s) => ({
        t: s.created_at, icon: Snowflake, accent: '56 189 248',
        txt: `🥶 تحریم جدید روی ${nameOf(s.defender_country)}`,
      })),
      ...spies.map((s) => ({
        t: s.created_at, icon: Search, accent: '192 132 252',
        txt: `🕵️ جاسوسی ${nameOf(s.spy_country)} از ${nameOf(s.target_country)}`,
      })),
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

  const countdown = (ts) => {
    const d = new Date(ts).getTime() - now;
    if (d <= 0) return 'در حال برگزاری!';
    return `${pad(Math.floor(d / 3600000))}:${pad(Math.floor((d % 3600000) / 60000))}:${pad(Math.floor((d % 60000) / 1000))}`;
  };

  const ongoingMatches = matches.filter((m) => m.status !== 'finished').length;
  const totalEvents = matches.length + sanctions.length + spies.length;
  const finishedPayout = matches.filter((m) => m.status === 'finished').length * 150;

  const liveStats = [
    { icon: Swords, label: 'نبردهای جاری', value: ongoingMatches, tag: 'LIVE OPS', accent: '248 113 113' },
    { icon: Snowflake, label: 'تحریم‌های فعال', value: sanctions.length, tag: 'SANCTIONS', accent: '56 189 248' },
    { icon: Search, label: 'عملیات جاسوسی', value: spies.length, tag: 'INTEL', accent: '192 132 252' },
    { icon: Trophy, label: 'جام‌های فعال', value: tours.length, tag: 'TOURNAMENT', accent: '251 191 36' },
  ];

  const metrics = [
    { icon: Swords, label: 'نبرد در ۲۴ ساعت', value: matches.length, hint: 'BATTLES', accent: '248 113 113' },
    { icon: Snowflake, label: 'تحریم جدید', value: sanctions.length, hint: 'SANCTIONS', accent: '56 189 248' },
    { icon: Search, label: 'عملیات جاسوسی', value: spies.length, hint: 'INTEL', accent: '192 132 252' },
    { icon: Users, label: 'فرمانده جدید', value: newUsers.length, hint: 'PLAYERS', accent: '52 211 153' },
    { icon: Trophy, label: 'جام فعال', value: tours.length, hint: 'CUPS', accent: '251 191 36' },
    { icon: Banknote, label: 'جوایز پرداختی (WD)', value: finishedPayout, hint: 'PAYOUT', accent: '244 114 182' },
  ];

  return (
    <div className="nx-home">
      <style>{`
        @keyframes gridFloor { to { background-position: 0 44px; } }
        @keyframes nxSpin { to { transform: rotate(360deg); } }
        @keyframes scanY { 0% { top: -10%; } 100% { top: 110%; } }
        @keyframes aurora { from { transform: translate3d(-40px,0,0) scale(1); } to { transform: translate3d(60px,30px,0) scale(1.15); } }
      `}</style>

      {/* صحنه سینمایی اولترا — فقط دسکتاپ (روی اندروید/موبایل با پس‌زمینه سبک جایگزین می‌شود) */}
      <div className="nx-home-scene pointer-events-none fixed inset-0 hidden md:block" aria-hidden="true">
        <div className="absolute inset-x-0 bottom-0 h-[46vh]" style={{ maskImage: 'linear-gradient(to top, black 15%, transparent 92%)', WebkitMaskImage: 'linear-gradient(to top, black 15%, transparent 92%)' }}>
          <div className="absolute inset-0 opacity-[0.13]" style={{ backgroundImage: 'linear-gradient(rgba(34,211,238,.5) 1px, transparent 1px), linear-gradient(90deg, rgba(232,121,249,.4) 1px, transparent 1px)', backgroundSize: '44px 44px', transform: 'perspective(700px) rotateX(56deg) scale(1.25)', transformOrigin: 'bottom', animation: 'gridFloor 2.2s linear infinite' }} />
        </div>
        <div className="absolute -top-32 left-1/4 h-[380px] w-[520px] rounded-full bg-cyan-500/10 blur-[130px]" style={{ animation: 'aurora 9s ease-in-out infinite alternate' }} />
        <div className="absolute right-1/4 top-10 h-[320px] w-[460px] rounded-full bg-fuchsia-600/10 blur-[120px]" style={{ animation: 'aurora 11s ease-in-out infinite alternate-reverse' }} />
        <div className="absolute right-[10%] top-[22%] h-[360px] w-[360px] rounded-full opacity-25 blur-[80px]" style={{ background: 'conic-gradient(from 0deg, rgba(34,211,238,.55), transparent 30%, rgba(232,121,249,.45) 62%, transparent 88%)', animation: 'nxSpin 44s linear infinite' }} />
        <div className="nx-scanbeam" />
        <div className="absolute inset-0 opacity-[0.05]" style={{ backgroundImage: 'url("data:image/svg+xml,%3Csvg width=\'56\' height=\'64\' viewBox=\'0 0 56 64\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cpath d=\'M28 0L56 16v32L28 64 0 48V16z\' fill=\'none\' stroke=\'%2322d3ee\' stroke-width=\'1\'/%3E%3C/svg%3E")', backgroundSize: '56px 64px' }} />
        <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,.6) 100%)' }} />
        <div className="absolute left-0 right-0 h-px bg-gradient-to-r from-transparent via-cyan-400/30 to-transparent" style={{ animation: 'scanY 7s linear infinite' }} />
      </div>
      <div className="nx-home-scene-lite" aria-hidden="true" />

      <div className="relative mx-auto max-w-7xl">
        <div className="nx-watermark hidden md:block" aria-hidden="true">NEXUS</div>

        {/* ─────────── HERO ─────────── */}
        <section className="nx-hero">
          <div className="nx-hero__grid">
            <div className="nx-hero__copy">
              <div className="nx-hero-pill">
                <span className="nx-live-dot" />
                <span>سرورها آنلاین</span>
                <span className="nx-hero-pill__divider" />
                <span>فصل <b>۱۲</b> زنده است</span>
              </div>

              <h1 className="nx-hero-title">
                نبض <span className="nx-hero-gradient">نبرد</span><br />
                در دستان تو
              </h1>

              <p className="nx-hero-type">
                <span>دیپلماسی</span><i>//</i>
                <span>جاسوسی</span><i>//</i>
                <span>تحریم</span><i>//</i>
                <span>جنگ تمام‌عیار</span>
              </p>

              <p className="nx-hero-desc">
                یک کشور بساز، اتحاد ببند، جاسوسی کن، تحریم بزن و در نبردهای تن‌به‌تن، جام‌های بزرگ و جنگ‌های مختصاتی، تاریخ دیجیتال را تو بنویس.
              </p>

              <div className="nx-hero-actions">
                <button type="button" onClick={() => navigate(user ? '/war' : '/register')} className="nx-btn nx-btn--primary">
                  <Swords size={16} /> ورود به اتاق جنگ
                </button>
                <button type="button" onClick={() => navigate('/rankings')} className="nx-btn nx-btn--ghost">
                  <Medal size={16} /> رتبه‌بندی جهانی
                </button>
                <button type="button" onClick={() => navigate('/times')} className="nx-btn nx-btn--amber">
                  <Newspaper size={16} /> نکسوس تایمز
                </button>
              </div>

              <div className="nx-hero-proof">
                <div><b>{toFa(countries.length)}</b><span>کشور فعال در آرنا</span></div>
                <i />
                <div><b>{toFa(totalEvents)}</b><span>رویداد ۲۴ ساعت گذشته</span></div>
                <i />
                <div><b>۹۹.۹٪</b><span>پایداری شبکه فرماندهی</span></div>
              </div>
            </div>

            {/* رادار فرماندهی مدرن */}
            <div className="nx-radar-wrap" aria-hidden="true">
              <div className="nx-radar">
                <span className="nx-radar__halo" />
                <span className="nx-radar__ring nx-radar__ring--1" />
                <span className="nx-radar__ring nx-radar__ring--2" />
                <span className="nx-radar__ring nx-radar__ring--3" />
                <span className="nx-radar__ring nx-radar__ring--4" />
                <span className="nx-radar__ticks" />
                <span className="nx-radar__cross" />
                <span className="nx-radar__sweep" />
                <span className="nx-radar__sweep nx-radar__sweep--b" />

                <span className="nx-radar__orbit">
                  <i className="nx-radar__sat nx-radar__sat--a" />
                  <i className="nx-radar__sat nx-radar__sat--b" />
                  <i className="nx-radar__sat nx-radar__sat--c" />
                </span>
                <span className="nx-radar__orbit nx-radar__orbit--rev">
                  <i className="nx-radar__sat nx-radar__sat--d" />
                  <i className="nx-radar__sat nx-radar__sat--e" />
                </span>

                <span className="nx-radar__ping nx-radar__ping--a" />
                <span className="nx-radar__ping nx-radar__ping--b" />
                <span className="nx-radar__ping nx-radar__ping--c" />

                <span className="nx-radar__core">
                  <span className="nx-radar__core-ring" />
                  <Radar size={28} />
                </span>

                <span className="nx-radar__corner nx-radar__corner--tl" />
                <span className="nx-radar__corner nx-radar__corner--tr" />
                <span className="nx-radar__corner nx-radar__corner--bl" />
                <span className="nx-radar__corner nx-radar__corner--br" />

                <div className="nx-radar-chip nx-radar-chip--a">
                  <small>THREAT // تهدید</small>
                  <b>بحرانی // ۸۸</b>
                </div>
                <div className="nx-radar-chip nx-radar-chip--b">
                  <small>SIGNAL // سیگنال</small>
                  <b>قفل // ۹۸٪</b>
                </div>
                <div className="nx-radar-chip nx-radar-chip--c">
                  <small>ORBIT // مداری</small>
                  <b>۱۲ شیء فعال</b>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ─────────── شمارش معکوس آغاز سیزن ─────────── */}
        <SeasonCountdown variant="hero" className="mt-10" />

        {/* ─────────── نوار متحرک توانایی‌ها ─────────── */}
        <div className="nx-ticker" dir="ltr" aria-hidden="true">
          <div className="nx-ticker__track">
            {[0, 1].map((g) => (
              <div className="nx-ticker__group" key={g}>
                {TICKER_ITEMS.map((t, i) => (
                  <span className="nx-ticker__item" key={`${g}-${i}`}>
                    <span className="nx-ticker__sep" />
                    <b>{t}</b>
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>

        {/* ─────────── نوار وضعیت زنده ─────────── */}
        <div className="nx-live-grid">
          {liveStats.map((s, i) => (
            <LiveCard key={s.label} icon={s.icon} label={s.label} value={s.value} tag={s.tag} accent={s.accent} delay={i * 0.06} />
          ))}
        </div>

        {/* ─────────── نقشه ماهواره‌ای تصرف جهانی (Lazy) ─────────── */}
        <DeferredWorldMap />

        {/* ─────────── آمار ۲۴ ساعت ─────────── */}
        <section className="nx-section">
          <div className="nx-section-head">
            <div>
              <span className="nx-eyebrow"><i /> ARENA PULSE // LIVE TELEMETRY</span>
              <h2 className="nx-section-title">ضربان <em>۲۴ ساعت گذشته</em> آرنا</h2>
            </div>
            <div className="nx-section-tools">
              <span className="nx-chip nx-chip--live"><i /> به‌روزرسانی زنده</span>
              <span className="nx-chip">کل رویدادها: <b>{toFa(totalEvents)}</b></span>
            </div>
          </div>

          <div className="nx-metric-grid">
            {metrics.map((m, i) => (
              <MetricCard key={m.label} icon={m.icon} label={m.label} value={m.value} hint={m.hint} accent={m.accent} delay={i * 0.05} />
            ))}
          </div>
        </section>

        {/* ─────────── نمودار + فید زنده ─────────── */}
        <div className="nx-two-col mt-6">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="nx-panel"
          >
            <div className="nx-panel__head">
              <p className="nx-panel__title">
                <span className="nx-panel__icon"><Activity size={15} /></span>
                نمودار فعالیت ساعت‌به‌ساعت
              </p>
              <span className="nx-panel__badge">۲۴ ساعت اخیر • <b>{toFa(totalEvents)}</b> رویداد</span>
            </div>
            <div className="nx-chart" role="img" aria-label="نمودار فعالیت ۲۴ ساعت گذشته آرنا">
              {hours.map((h, i) => (
                <div key={i} className={cn('nx-bar group', !h.count && 'nx-bar--empty')}>
                  <motion.div
                    initial={{ height: 0 }}
                    whileInView={{ height: `${Math.max(4, Math.round((h.count / maxCount) * 100))}%` }}
                    viewport={{ once: true }}
                    transition={{ delay: i * 0.028, duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                    className="nx-bar__fill"
                  />
                  <span className="nx-bar__tip">{toFa(h.count)} رویداد</span>
                </div>
              ))}
            </div>
            <div className="nx-chart__axis">
              <span>۲۴ ساعت پیش</span>
              <span>۱۲ ساعت پیش</span>
              <span>اکنون</span>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.6, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="nx-panel"
          >
            <div className="nx-panel__head">
              <p className="nx-panel__title">
                <span className="nx-panel__icon"><Radio size={15} /></span>
                فید زنده رویدادها
              </p>
              <span className="nx-panel__badge nx-panel__badge--rose"><i /> LIVE FEED</span>
            </div>
            <div className="nx-feed chat-scroll">
              {feed.length === 0 ? (
                <div className="nx-empty">
                  <span className="nx-empty__icon"><Radio size={18} /></span>
                  آرنا آرام است... اولین اتفاق را تو بساز!
                </div>
              ) : feed.map((e, i) => (
                <motion.div
                  key={`${e.t}-${i}`}
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: Math.min(i, 8) * 0.045, duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                  className="nx-feed-item"
                  style={{ '--accent': e.accent }}
                >
                  <span className="nx-feed-item__icon"><e.icon size={13} /></span>
                  <span className="nx-feed-item__text">{e.txt}</span>
                  <span className="nx-feed-item__time">{timeAgo(e.t)}</span>
                </motion.div>
              ))}
            </div>
          </motion.div>
        </div>

        {/* ─────────── برترین‌ها + جام‌ها ─────────── */}
        <div className="nx-two-col mt-5">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="nx-panel"
          >
            <div className="nx-panel__head">
              <p className="nx-panel__title">
                <span className="nx-panel__icon" style={{ color: '#fcd34d', borderColor: 'rgba(251,191,36,.28)', background: 'linear-gradient(150deg, rgba(251,191,36,.16), rgba(251,146,60,.06))' }}>
                  <Medal size={15} />
                </span>
                فرماندهان برتر ۲۴ ساعت
              </p>
              <span className="nx-panel__badge">TOP COMMANDERS</span>
            </div>
            {top.length === 0 ? (
              <div className="nx-empty">
                <span className="nx-empty__icon"><Medal size={18} /></span>
                هنوز نبردی تمام نشده — اولین قهرمان باش!
              </div>
            ) : top.map(([id, w], i) => (
              <div key={id} className={cn('nx-commander', i === 0 && 'nx-commander--first')}>
                <span className="nx-commander__rank">#{toFa(i + 1)}</span>
                <span className="nx-commander__name">{nameOf(id)}</span>
                <span className="nx-commander__wins">{toFa(w)} پیروزی</span>
                {i === 0 && <Skull size={15} className="nx-commander__crown" />}
              </div>
            ))}
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.6, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="nx-panel"
          >
            <div className="nx-panel__head">
              <p className="nx-panel__title">
                <span className="nx-panel__icon" style={{ color: '#fcd34d', borderColor: 'rgba(251,191,36,.28)', background: 'linear-gradient(150deg, rgba(251,191,36,.16), rgba(251,146,60,.06))' }}>
                  <Trophy size={15} />
                </span>
                جام‌های در حال برگزاری
              </p>
              <span className="nx-panel__badge">ACTIVE CUPS • <b>{toFa(tours.length)}</b></span>
            </div>
            {tours.length === 0 ? (
              <div className="nx-empty">
                <span className="nx-empty__icon"><Trophy size={18} /></span>
                جامی فعال نیست — ادمین به‌زودی شروع می‌کند!
              </div>
            ) : tours.map((t) => (
              <div key={t.id} className="nx-tour-card">
                <div className="nx-tour-card__head">
                  <p className="nx-tour-card__title">
                    <Trophy size={14} className="shrink-0 text-amber-300" />
                    <span>🏆 {t.title}</span>
                  </p>
                  <span className="nx-tour-card__timer"><Clock size={10} /> {t.next_round_at ? countdown(t.next_round_at) : '—'}</span>
                </div>
                <button type="button" onClick={() => navigate('/war')} className="nx-tour-card__cta">
                  شرکت در نبردها <ChevronLeft size={12} />
                </button>
              </div>
            ))}
          </motion.div>
        </div>

        {/* ─────────── CTA پایانی ─────────── */}
        <motion.div
          initial={{ opacity: 0, y: 26 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
          className="nx-cta"
        >
          <span className="nx-cta__orbit" aria-hidden="true" />
          <span className="nx-cta__hazard" aria-hidden="true" />
          <span className="nx-eyebrow"><i /> YOUR EMPIRE AWAITS</span>
          <h2 className="nx-cta__title mt-4">امپراتوری‌ات را همین حالا <em>بساز</em></h2>
          <p className="nx-cta__text">
            {toFa(countries.length || 0)} کشور فعال در آرنا منتظر چالش تو هستند. تاریخ را قهرمانان می‌نویسند — نه تماشاگران.
          </p>
          <button
            type="button"
            onClick={() => navigate(user ? (isAdmin ? '/admin?tab=warroom' : '/war') : '/claim')}
            className="nx-btn nx-cta__btn"
          >
            <Flame size={16} /> شروع فرماندهی <ChevronLeft size={15} />
          </button>
        </motion.div>
      </div>
    </div>
  );
}
