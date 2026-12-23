import { Link } from 'react-router-dom';
import { ArrowUp, ArrowLeft, Sparkles } from 'lucide-react';
import DateTimeBadge from '../ui/DateTimeBadge';
import { useAuth } from '../../context/AuthContext';

const socials = [
  {
    label: 'X',
    hover: 'hover:border-white/30 hover:text-white',
    icon: <path d="M5 5l14 14M19 5L5 19" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
  },
  {
    label: 'YouTube',
    hover: 'hover:border-red-400/40 hover:text-red-300',
    icon: <path d="M10 9.5v5l4.5-2.5L10 9.5zM3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" fill="currentColor" />,
  },
  {
    label: 'Twitch',
    hover: 'hover:border-violet-400/40 hover:text-violet-300',
    icon: <path d="M5 3h15v11l-4 4h-4l-3 3v-3H5V3zm11 10h2V6h-2v7zm-5 0h2V6h-2v7z" fill="currentColor" />,
  },
];

/* ─────────── Footer — NEXUS ORBIT v11 ─────────── */
export default function Footer() {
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

  const community = [
    { label: 'تورنمنت‌ها', to: '/tournaments' },
    { label: 'اخبار آرنا', to: '/times' },
    { label: 'مرکز پشتیبانی', to: '/support' },
    { label: 'سرور دیسکورد', to: null },
  ];

  const scrollTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });

  return (
    <footer className="relative mt-20 border-t border-white/[0.07] bg-[#05080f]">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/40 to-transparent" />

      {/* نوار دعوت به آرنا — فقط برای مهمان‌ها */}
      {!user && (
        <div className="relative mx-auto max-w-7xl px-4 pt-10 sm:px-6">
          <div className="nx-surface relative overflow-hidden p-6 md:p-8">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(560px_220px_at_85%_0%,rgba(56,189,248,0.12),transparent_70%),radial-gradient(420px_200px_at_10%_100%,rgba(129,140,248,0.10),transparent_70%)]" />
            <div className="relative flex flex-col items-start justify-between gap-5 md:flex-row md:items-center">
              <div>
                <p className="nx-kicker">به آرنا بپیوند</p>
                <h3 className="mt-2 font-display text-2xl font-black text-white md:text-3xl">هنوز کشورت را نساخته‌ای؟</h3>
                <p className="mt-2 max-w-md text-sm leading-7 text-slate-400">ثبت‌نام کن، پرچمت را بالا ببر و اولین نبردت را شروع کن.</p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link to="/register" className="rounded-xl bg-gradient-to-r from-cyan-400 to-indigo-500 px-6 py-3 text-sm font-black text-slate-950 transition hover:brightness-110">
                  ساخت کشور
                </Link>
                <Link to="/times" className="rounded-xl border border-white/10 bg-white/[0.04] px-6 py-3 text-sm font-bold text-slate-100 transition hover:bg-white/[0.08]">
                  خواندن اخبار
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="relative mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-3">
        {/* برند */}
        <div>
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 via-sky-400 to-indigo-500 font-display text-lg font-black text-slate-950">
              N
            </span>
            <span className="font-display text-lg font-bold tracking-[0.18em] text-white">
              NEXUS<span className="text-gradient">ARENA</span>
            </span>
          </div>
          <p className="mt-4 max-w-xs text-sm leading-7 text-slate-400">
            پلتفرم نسل جدید بازی و رقابت؛ تورنمنت‌های رتبه‌بندی‌شده، پخش زنده و جامعه‌ای که هیچ‌وقت متوقف نمی‌شود.
          </p>
          <div className="mt-5 flex items-center gap-2.5">
            {socials.map((s) => (
              <a
                key={s.label}
                href="#"
                aria-label={s.label}
                className={`grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-slate-400 transition-colors ${s.hover}`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">{s.icon}</svg>
              </a>
            ))}
            <span className="rounded-xl border border-cyan-300/20 bg-cyan-400/[0.06] px-3 py-2 font-display text-[10px] font-bold uppercase tracking-widest text-cyan-300">
              ◉ Aparat
            </span>
          </div>
        </div>

        {/* لینک‌های سریع */}
        <div>
          <h4 className="font-display text-[11px] font-bold uppercase tracking-[0.25em] text-slate-500">دسترسی سریع</h4>
          <ul className="mt-4 space-y-2.5 text-sm">
            {quickLinks.map((l) => (
              <li key={l.to}>
                <Link to={l.to} className="group inline-flex items-center gap-2 text-slate-400 transition-colors hover:text-cyan-300">
                  <ArrowLeft size={13} className="text-slate-600 transition-transform group-hover:-translate-x-0.5 group-hover:text-cyan-300" />
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        {/* جامعه */}
        <div>
          <h4 className="font-display text-[11px] font-bold uppercase tracking-[0.25em] text-slate-500">انجمن</h4>
          <ul className="mt-4 space-y-2.5 text-sm text-slate-400">
            {community.map((c) => (
              <li key={c.label}>
                {c.to ? (
                  <Link to={c.to} className="inline-flex items-center gap-2 transition-colors hover:text-slate-100">
                    <span className="h-1 w-1 rounded-full bg-cyan-400/70" />
                    {c.label}
                  </Link>
                ) : (
                  <span className="inline-flex items-center gap-2">
                    <span className="h-1 w-1 rounded-full bg-slate-500" />
                    {c.label}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* امضای سازنده */}
      <div dir="ltr" className="relative border-t border-white/[0.06] py-6 text-center">
        <span className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-wide md:text-xl">
          <Sparkles size={15} className="text-cyan-300/70" />
          <span className="footer-name bg-gradient-to-r from-cyan-300 via-sky-300 to-indigo-300 bg-clip-text text-transparent">
            Created by Reza Pourrafezi Nobarian
          </span>
        </span>
      </div>

      {/* تاریخ و ساعت */}
      <div className="relative mx-auto max-w-3xl px-4 pb-2">
        <DateTimeBadge />
      </div>

      {/* کپی‌رایت */}
      <div className="relative border-t border-white/[0.06] py-4 text-center font-display text-[11px] tracking-[0.18em] text-slate-500">
        © ۲۰۲۶ نکسوس آرنا — تمامی حقوق محفوظ است
      </div>

      {/* دکمه بازگشت به بالا */}
      <button
        type="button"
        onClick={scrollTop}
        title="بازگشت به بالا"
        aria-label="بازگشت به بالا"
        className="nx-surface absolute bottom-6 left-4 grid h-10 w-10 place-items-center text-slate-300 transition-colors hover:border-cyan-300/30 hover:text-cyan-200 sm:left-6"
      >
        <ArrowUp size={16} />
      </button>

      {/* فضای امن موبایل */}
      <div aria-hidden="true" className="h-16 md:hidden" />
    </footer>
  );
}
