import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Menu, X, Home, Gamepad2, Trophy, User, Swords, Crown, Users,
  ShoppingBag, Shield, Globe, MessageSquare, Target, FileText,
  Radio, Newspaper, LifeBuoy, ChevronDown, LogIn, UserPlus, LogOut,
  Clock, ShoppingCart, ShieldCheck, Wallet, Sparkles
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { toFa, fmtNum } from '../../data/countries';
import { cn } from '../../utils/cn';
import NotificationBell from './NotificationBell';

const MAIN_ITEMS = [
  { path: '/', label: 'خانه', icon: Home },
  { path: '/games', label: 'بازی‌ها', icon: Gamepad2 },
  { path: '/tournaments', label: 'تورنمنت‌ها', icon: Trophy },
  { path: '/market', label: 'بازار', icon: ShoppingCart, protected: true, player: true },
  { path: '/dashboard', label: 'کشور من', icon: User, protected: true, player: true },
  { path: '/war', label: 'جنگ', icon: Swords, protected: true, player: true },
  { path: '/leaderboard', label: 'رتبه‌بندی', icon: Crown },
  { path: '/friends', label: 'دوستان', icon: Users, protected: true, player: true },
  { path: '/admin', label: 'مدیریت', icon: ShieldCheck, admin: true },
];

const MORE_ITEMS = [
  { path: '/store', label: 'فروشگاه', icon: ShoppingBag, player: true },
  { path: '/military', label: 'زرادخانه', icon: Shield, protected: true, player: true },
  { path: '/tech', label: 'درخت فناوری', icon: Sparkles, protected: true, player: true },
  { path: '/spy', label: 'جاسوسی', icon: Target, protected: true, player: true },
  { path: '/diplomacy', label: 'دیپلماسی', icon: Globe, protected: true, player: true },
  { path: '/alliances', label: 'اتحادها', icon: Users, protected: true, player: true },
  { path: '/alliance-chat', label: 'چت اتحاد', icon: MessageSquare, protected: true, player: true },
  { path: '/missions', label: 'مأموریت‌ها', icon: Target, protected: true, player: true },
  { path: '/statements', label: 'بیانیه‌ها', icon: FileText, protected: true, player: true },
  { path: '/stream', label: 'پخش زنده', icon: Radio },
  { path: '/times', label: 'اخبار آرنا', icon: Newspaper },
  { path: '/admin?tab=market', label: 'مدیریت بازار', icon: ShieldCheck, admin: true },
  { path: '/support', label: 'پشتیبانی', icon: LifeBuoy },
];

/* ⏱ ساعت — کامپوننت مستقل تا تیک‌زدنش باعث رندر مجدد کل نوبار نشود */
function LiveClock({ variant = 'bar' }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), variant === 'bar' ? 15000 : 30000);
    return () => clearInterval(t);
  }, [variant]);
  const timeStr = new Date(now).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
  const dateStr = new Date(now).toLocaleDateString('fa-IR', { weekday: 'long', day: 'numeric', month: 'long' });

  if (variant === 'mobile') {
    return (
      <p className="pb-1 text-center text-[9px] text-slate-500">
        {dateStr} • {timeStr} • نسخه {toFa(2086)}
      </p>
    );
  }
  return (
    <div className="hidden items-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2 xl:flex" title={`${dateStr} — ${timeStr}`}>
      <Clock size={14} className="text-cyan-300" />
      <div className="flex flex-col leading-none">
        <span className="font-display text-[12px] font-bold tabular-nums text-slate-100">{timeStr}</span>
        <span className="mt-1 text-[8px] text-slate-400">{dateStr}</span>
      </div>
    </div>
  );
}

/* 💰 کیف پول دلار جنگ — شمارش مستقل از نوبار */
function NavbarWallet() {
  const { user } = useAuth();
  const [wd, setWd] = useState(0);

  useEffect(() => {
    if (!user?.id) { setWd(0); return undefined; }
    let alive = true;
    const loadWd = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const { data } = await supabase.from('profiles').select('war_dollars').eq('id', user.id).maybeSingle();
      if (alive && data) setWd(Number(data.war_dollars || 0));
    };
    loadWd();
    const t = setInterval(loadWd, 5000);
    const onVisible = () => { if (!document.hidden) loadWd(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, [user?.id]);

  const amount = fmtNum(Math.floor(Number(wd) || 0));

  return (
    <>
      {/* دسکتاپ */}
      <div
        title="کیف پول — دلار جنگ"
        className="hidden items-center gap-2.5 rounded-xl border border-emerald-400/30 bg-emerald-400/[0.07] px-3 py-1.5 lg:flex"
      >
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-emerald-400/15 text-emerald-300">
          <Wallet size={16} />
        </span>
        <span className="flex flex-col leading-none">
          <span className="text-[9px] font-bold tracking-wide text-emerald-300/75">کیف پول • دلار جنگ</span>
          <span className="mt-1 flex items-baseline gap-1.5">
            <span className="font-display text-base font-black leading-none tracking-wide text-emerald-50 tabular-nums">{amount}</span>
            <span className="font-display text-[9px] font-black text-emerald-300/85">دلار</span>
          </span>
        </span>
      </div>
      {/* موبایل */}
      <div
        title="کیف پول — دلار جنگ"
        className="flex shrink-0 items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-400/[0.07] px-2 py-1.5 lg:hidden"
      >
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-emerald-400/15 text-emerald-300">
          <Wallet size={13} />
        </span>
        <span className="flex flex-col items-start leading-none">
          <span className="text-[8px] font-bold text-emerald-300/75">دلار جنگ</span>
          <span className="mt-1 max-w-[84px] truncate font-display text-[13px] font-black text-emerald-50 tabular-nums">{amount}</span>
        </span>
      </div>
    </>
  );
}

export default function Navbar() {
  const auth = useAuth();
  const { user, profile } = auth;
  const isAdmin = profile?.role === 'admin';
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const moreRef = useRef(null);

  /* اسکرول */
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  /* کلیک بیرون منوی «بیشتر» */
  useEffect(() => {
    if (!moreOpen) return undefined;
    const onClickOutside = (e) => {
      if (moreRef.current && !moreRef.current.contains(e.target)) setMoreOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setMoreOpen(false); };
    document.addEventListener('mousedown', onClickOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  /* بستن منوها با تغییر مسیر */
  useEffect(() => {
    setOpen(false);
    setMoreOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  /* 🚪 خروج */
  const handleLogout = async () => {
    try {
      if (auth.signOut) await auth.signOut();
      else if (auth.logout) await auth.logout();
      else await supabase.auth.signOut();
    } catch (e) {
      try { await supabase.auth.signOut(); } catch (e2) {}
    }
    setOpen(false);
    navigate('/login', { replace: true });
  };

  /* ادمین نباید آیتم‌های بازیکن (کشور، بازار، جنگ، ...) را ببیند */
  const canSee = (item) => {
    if (item.admin && !isAdmin) return false;
    if (item.player && isAdmin) return false;
    if (item.protected && !user) return false;
    return true;
  };
  const mainItems = MAIN_ITEMS.filter(canSee);
  const moreItems = MORE_ITEMS.filter(canSee);

  const isActive = (path) => {
    const base = path.split('?')[0];
    if (base === '/') return location.pathname === '/';
    return location.pathname === base;
  };

  return (
    <>
      <nav className="fixed left-0 right-0 top-0 z-[100] px-2 pt-2 sm:px-3 sm:pt-3">
        <div
          className={cn(
            'nx-nav-shell relative mx-auto max-w-7xl rounded-2xl border transition-[border-color,box-shadow] duration-300',
            scrolled ? 'border-cyan-300/20' : 'border-white/[0.08]'
          )}
        >
          {/* ═══════════ ردیف ۱: برند + وضعیت و اکشن‌ها ═══════════ */}
          <div className="relative flex items-center justify-between gap-2 px-3 py-2 sm:px-4">
            {/* برند */}
            <Link to="/" className="flex shrink-0 items-center gap-2.5" aria-label="نکسوس آرنا — خانه">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 via-sky-400 to-indigo-500 font-display text-lg font-black text-slate-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]">
                N
              </span>
              <span className="hidden min-[380px]:flex flex-col leading-none">
                <span className="font-display text-base font-black tracking-tight text-white sm:text-[17px]">
                  نکسوس<span className="text-gradient"> آرنا</span>
                </span>
                {isAdmin && (
                  <span className="mt-1 w-fit rounded-md border border-amber-300/30 bg-amber-400/10 px-1.5 py-0.5 text-[8px] font-black tracking-wide text-amber-300">
                    حالت مدیر
                  </span>
                )}
              </span>
            </Link>

            {/* اکشن‌ها */}
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              <LiveClock variant="bar" />

              {user && !isAdmin && <NavbarWallet />}

              {user && <NotificationBell />}

              {isAdmin && (
                <Link
                  to="/admin"
                  className="hidden items-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs font-bold text-amber-300 transition hover:bg-amber-400/15 lg:flex"
                >
                  <ShieldCheck size={15} />
                  پنل مدیریت
                </Link>
              )}

              {user ? (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="hidden items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-bold text-slate-300 transition hover:border-red-400/35 hover:bg-red-400/10 hover:text-red-300 lg:flex"
                >
                  <LogOut size={14} />
                  خروج
                </button>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="hidden items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-bold text-slate-200 transition hover:bg-white/[0.08] lg:flex"
                  >
                    <LogIn size={14} />
                    ورود
                  </Link>
                  <Link
                    to="/register"
                    className="hidden items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-400 to-indigo-500 px-3.5 py-2 text-xs font-black text-slate-950 transition hover:brightness-110 lg:flex"
                  >
                    <UserPlus size={14} />
                    ثبت‌نام
                  </Link>
                </>
              )}

              {/* دکمه منوی موبایل/تبلت */}
              <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-100 transition hover:bg-white/[0.08] lg:hidden"
                aria-label={open ? 'بستن منو' : 'باز کردن منو'}
                aria-expanded={open}
              >
                {open ? <X size={19} /> : <Menu size={19} />}
              </button>
            </div>
          </div>

          {/* ═══════════ ردیف ۲: منوی اصلی دسکتاپ (lg+) ═══════════ */}
          <div className="hidden border-t border-white/[0.06] px-2 py-1.5 lg:block">
            <div className="flex items-center justify-center gap-0.5">
              {mainItems.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.path);
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={cn(
                      'flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors',
                      active
                        ? 'border-cyan-300/25 bg-cyan-400/10 text-cyan-100'
                        : 'border-transparent text-slate-300 hover:bg-white/[0.05] hover:text-white'
                    )}
                  >
                    <Icon size={14} />
                    {item.label}
                  </Link>
                );
              })}

              {/* بیشتر */}
              <div className="relative" ref={moreRef}>
                <button
                  type="button"
                  onClick={() => setMoreOpen((v) => !v)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors',
                    moreOpen
                      ? 'border-indigo-300/25 bg-indigo-400/10 text-indigo-100'
                      : 'border-transparent text-slate-300 hover:bg-white/[0.05] hover:text-white'
                  )}
                  aria-expanded={moreOpen}
                >
                  <span className="tracking-[0.15em] opacity-70">•••</span>
                  بیشتر
                  <ChevronDown size={13} className={cn('transition-transform', moreOpen && 'rotate-180')} />
                </button>

                {moreOpen && (
                  <div className="nx-rise absolute left-0 top-full z-30 mt-2 w-[420px] overflow-hidden rounded-xl border border-white/10 bg-[#0b1220] p-2 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)]">
                    <div className="grid grid-cols-2 gap-1">
                      {moreItems.map((item) => {
                        const Icon = item.icon;
                        const active = isActive(item.path);
                        return (
                          <Link
                            key={item.path}
                            to={item.path}
                            onClick={() => setMoreOpen(false)}
                            className={cn(
                              'flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-bold transition-colors',
                              active
                                ? 'bg-indigo-400/12 text-indigo-200'
                                : 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
                            )}
                          >
                            <Icon size={14} className="shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ═══════════ منوی موبایل / تبلت ═══════════ */}
          {open && (
            <>
              <div className="fixed inset-0 -z-10 bg-black/55 lg:hidden" onClick={() => setOpen(false)} />
              <div className="nx-rise absolute left-0 right-0 top-full z-10 mt-2 max-h-[calc(100vh-92px)] overflow-y-auto rounded-2xl border border-white/10 bg-[#0b1220] shadow-[0_26px_70px_-28px_rgba(0,0,0,0.95)] lg:hidden">
                <div className="space-y-3 p-3.5">
                  {/* آیتم‌های اصلی */}
                  <div className="grid grid-cols-2 gap-1.5">
                    {mainItems.map((item) => {
                      const Icon = item.icon;
                      const active = isActive(item.path);
                      return (
                        <Link
                          key={item.path}
                          to={item.path}
                          onClick={() => setOpen(false)}
                          className={cn(
                            'flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-bold transition-colors',
                            active
                              ? 'border-cyan-300/25 bg-cyan-400/10 text-cyan-100'
                              : 'border-white/[0.06] bg-white/[0.025] text-slate-300 hover:bg-white/[0.06]'
                          )}
                        >
                          <Icon size={15} className="shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>

                  {/* بخش‌های بیشتر */}
                  <div>
                    <p className="mb-1.5 px-1 text-[10px] font-black tracking-wide text-slate-500">بخش‌های بیشتر</p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {moreItems.map((item) => {
                        const Icon = item.icon;
                        return (
                          <Link
                            key={item.path}
                            to={item.path}
                            onClick={() => setOpen(false)}
                            className="flex items-center gap-2 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 py-2 text-xs font-bold text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                          >
                            <Icon size={14} className="shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-t border-white/[0.07] pt-3">
                    {user ? (
                      <div className="space-y-2">
                        {isAdmin && (
                          <Link
                            to="/admin"
                            onClick={() => setOpen(false)}
                            className="flex items-center justify-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-3 text-sm font-black text-amber-300"
                          >
                            <ShieldCheck size={16} /> پنل مدیریت
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={handleLogout}
                          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-3 text-sm font-bold text-slate-300 transition hover:border-red-400/30 hover:bg-red-400/10 hover:text-red-300"
                        >
                          <LogOut size={16} /> خروج از حساب
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <Link
                          to="/login"
                          onClick={() => setOpen(false)}
                          className="flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-3 text-sm font-bold text-slate-200"
                        >
                          <LogIn size={16} /> ورود
                        </Link>
                        <Link
                          to="/register"
                          onClick={() => setOpen(false)}
                          className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-indigo-500 px-3 py-3 text-sm font-black text-slate-950"
                        >
                          <UserPlus size={16} /> ثبت‌نام
                        </Link>
                      </div>
                    )}
                  </div>
                  <LiveClock variant="mobile" />
                </div>
              </div>
            </>
          )}
        </div>
      </nav>

      {/* فاصله‌ساز هم‌اندازه با نوار ثابت */}
      <div aria-hidden="true" className="h-[64px] lg:h-[116px]" />
    </>
  );
}
