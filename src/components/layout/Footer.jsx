import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUp } from 'lucide-react';
import DateTimeBadge from '../ui/DateTimeBadge';
import { useAuth } from '../../context/AuthContext';
import { useLiteDevice } from '../../utils/lite';

const MARQUEE_REPEAT = 3;

const socials = [
  {
    label: 'X',
    hover: 'hover:border-white/40 hover:text-white hover:shadow-[0_0_18px_rgba(255,255,255,0.25)]',
    icon: <path d="M5 5l14 14M19 5L5 19" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
  },
  {
    label: 'YouTube',
    hover: 'hover:border-red-400/50 hover:text-red-400 hover:shadow-[0_0_18px_rgba(248,113,113,0.35)]',
    icon: <path d="M10 9.5v5l4.5-2.5L10 9.5zM3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" fill="currentColor" />,
  },
  {
    label: 'Twitch',
    hover: 'hover:border-purple-400/50 hover:text-purple-400 hover:shadow-[0_0_18px_rgba(168,85,247,0.35)]',
    icon: <path d="M5 3h15v11l-4 4h-4l-3 3v-3H5V3zm11 10h2V6h-2v7zm-5 0h2V6h-2v7z" fill="currentColor" />,
  },
];

function MarqueeHalf({ hidden = false }) {
  return (
    <div aria-hidden={hidden} className="flex shrink-0 items-center">
      {Array.from({ length: MARQUEE_REPEAT }).map((_, i) => (
        <span key={i} className="flex items-center whitespace-nowrap font-display text-2xl font-bold tracking-wide md:text-4xl">
          <span className="nx-footer__name">
            Created by Reza Pourrafezi Nobarian
          </span>
          <span className="mx-6 text-xl text-cyan-400/70">✦</span>
        </span>
      ))}
    </div>
  );
}

/* ─────────── Footer — NEXUS UI v12 «AURORA / OBSIDIAN» ───────────
   دسکتاپ: مارکی GSAP با همه جلوه‌ها
   موبایل/اندروید (nx-lite): مارکی CSS سبک بدون GSAP */
export default function Footer() {
  const scopeRef = useRef(null);
  const trackRef = useRef(null);
  const lite = useLiteDevice();
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';

  const quickLinks = [
    { to: '/', label: 'خانه' },
    { to: '/stream', label: 'پخش زنده' },
    ...(isAdmin ? [{ to: '/admin', label: 'اتاق فرماندهی' }] : [{ to: '/dashboard', label: 'داشبورد' }]),
    ...(user ? [] : [
      { to: '/login', label: 'ورود' },
      { to: '/register', label: 'ثبت‌نام' },
    ]),
  ];

  useEffect(() => {
    if (lite) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    let cancelled = false;
    let ctx;
    (async () => {
      try {
        const mod = await import('gsap');
        if (cancelled) return;
        const gsap = mod.default || mod.gsap;
        ctx = gsap.context(() => {
          gsap.to(trackRef.current, { xPercent: -50, duration: 30, ease: 'none', repeat: -1 });
        }, scopeRef);
      } catch (e) {}
    })();
    return () => {
      cancelled = true;
      if (ctx) ctx.revert();
    };
  }, [lite]);

  const scrollTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });

  return (
    <footer ref={scopeRef} className="nx-footer relative">
      {/* خط نئونی بالا با هاله */}
      <div className="nx-footer__topline" aria-hidden="true" />
      {/* اسکن‌لاین محو */}
      <div className="scanlines pointer-events-none absolute inset-0 opacity-[0.04]" aria-hidden="true" />

      {/* نوار دعوت به آرنا — فقط برای مهمان‌ها (کاربر کشورساخته این را نمی‌بیند) */}
      {!user && (
        <div className="relative mx-auto max-w-7xl px-6 pt-12">
          <div className="nx-footer__cta nx-holo-border">
            <div className="pointer-events-none absolute -left-10 -top-16 h-40 w-40 rounded-full bg-cyan-400/20 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-16 -right-10 h-40 w-40 rounded-full bg-fuchsia-500/20 blur-3xl" />
            <div className="relative flex flex-col items-start justify-between gap-4 md:flex-row md:items-center">
              <div>
                <p className="nx-kicker">به آرنا بپیوند</p>
                <h3 className="mt-2 font-display text-2xl font-black text-white md:text-3xl">هنوز کشورت را نساخته‌ای؟</h3>
                <p className="mt-2 text-sm text-slate-300">ثبت‌نام کن، پرچمت را بالا ببر و اولین نبردت را شروع کن.</p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link to="/register" className="rounded-xl bg-gradient-to-r from-cyan-400 to-fuchsia-500 px-6 py-3 text-sm font-black text-slate-950 shadow-[0_12px_36px_-14px_rgba(34,211,238,0.9)] transition hover:brightness-110">
                  ساخت کشور
                </Link>
                <Link to="/times" className="rounded-xl border border-white/15 bg-white/5 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/10">
                  خواندن اخبار
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="nx-footer__grid">
        {/* برند */}
        <div>
          <div className="nx-footer__brandline">
            <div className="relative grid h-10 w-10 place-items-center">
              <span className="absolute inset-0 rounded-xl bg-gradient-to-br from-cyan-400 to-fuchsia-500 opacity-70 blur-[7px]" />
              <span className="relative grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 to-fuchsia-500 font-display text-lg font-black text-slate-950">
                N
              </span>
            </div>
            <span className="font-display text-lg font-bold tracking-[0.2em] text-white">
              NEXUS<span className="text-gradient">ARENA</span>
            </span>
          </div>
          <p className="mt-4 max-w-xs text-sm leading-6 text-slate-400">
            پلتفرم نسل جدید بازی و رقابت؛ تورنمنت‌های رتبه‌بندی‌شده، پخش زنده و جامعه‌ای که هیچ‌وقت متوقف نمی‌شود.
          </p>
          <div className="mt-5 flex items-center gap-3">
            {socials.map((s) => (
              <a
                key={s.label}
                href="#"
                aria-label={s.label}
                className={`nx-footer__social ${s.hover}`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">{s.icon}</svg>
              </a>
            ))}
            <span className="glass rounded-xl px-3 py-2 font-display text-[11px] font-bold uppercase tracking-widest text-cyan-300 shadow-[0_0_14px_rgba(34,211,238,0.2)]">
              ◉ Aparat
            </span>
          </div>
        </div>

        {/* لینک‌های سریع */}
        <div>
          <h4 className="nx-footer__heading">دسترسی سریع</h4>
          <ul className="mt-4 space-y-2.5 text-sm">
            {quickLinks.map((l) => (
              <li key={l.to}>
                <Link to={l.to} className="nx-footer__link">
                  <span>→</span>
                  <span>{l.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>

        {/* جامعه */}
        <div>
          <h4 className="nx-footer__heading">انجمن</h4>
          <ul className="mt-4 space-y-2.5 text-sm text-slate-400">
            {['سرور دیسکورد', 'انجمن گفتگو', 'تورنمنت‌ها', 'مرکز پشتیبانی'].map((c) => (
              <li key={c} className="nx-footer__community cursor-default">
                {c}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* مارکی متحرک با لبه‌های محو — dir=ltr تا حرکت از چپ به راست بدون پرش باشد */}
      <div dir="ltr" className="nx-footer__marquee">
        <div ref={trackRef} className="nx-footer__track">
          <MarqueeHalf />
          <MarqueeHalf hidden />
        </div>
      </div>

      {/* تاریخ و ساعت */}
      <div className="relative mx-auto my-6 flex max-w-3xl justify-center px-6">
        <div className="w-full">
          <DateTimeBadge />
        </div>
      </div>

      {/* کپی‌رایت */}
      <div className="nx-footer__bottom relative">
        © ۲۰۲۶ نکسوس آرنا — تمامی حقوق محفوظ است
      </div>

      {/* دکمه بازگشت به بالا */}
      <button
        type="button"
        onClick={scrollTop}
        title="بازگشت به بالا"
        aria-label="بازگشت به بالا"
        className="nx-footer__top-btn"
      >
        <ArrowUp size={16} />
      </button>

      {/* فضای امن موبایل تا دکمه‌های شناور روی کپی‌رایت نیفتند */}
      <div aria-hidden="true" className="h-16 md:hidden" />
    </footer>
  );
}
