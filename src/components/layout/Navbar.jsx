import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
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

/* 💰 کیف پول دلار جنگ — نسخه دسکتاپ (بزرگ و خوانا) */
function WalletPill({ value }) {
  return (
    <div
      title="کیف پول — دلار جنگ"
      className="flex items-center gap-2.5 rounded-xl border border-emerald-400/45 bg-gradient-to-l from-emerald-400/20 via-emerald-400/10 to-emerald-500/[0.06] px-3 py-1.5 shadow-[0_0_26px_-10px_rgba(52,211,153,0.85)]"
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-emerald-300/35 bg-emerald-400/15 text-emerald-200 shadow-[inset_0_0_12px_rgba(52,211,153,0.25)]">
        <Wallet size={18} />
      </span>
      <span className="flex flex-col leading-none">
        <span className="text-[9px] font-bold tracking-wide text-emerald-300/80">کیف پول • دلار جنگ</span>
        <span className="mt-1 flex items-baseline gap-1.5">
          <span
            className="font-display text-lg font-black leading-none tracking-wide text-emerald-50 tabular-nums"
            style={{ textShadow: '0 0 16px rgba(52,211,153,0.55)' }}
          >
            {fmtNum(Math.floor(Number(value) || 0))}
          </span>
          <span className="font-display text-[10px] font-black text-emerald-300/90">دلار</span>
        </span>
      </span>
    </div>
  );
}

/* 💰 کیف پول — نسخه فشرده موبایل */
function WalletPillCompact({ value }) {
  return (
    <div
      title="کیف پول — دلار جنگ"
      className="flex shrink-0 items-center gap-1.5 rounded-xl border border-emerald-400/45 bg-emerald-400/10 px-2 py-1.5 shadow-[0_0_18px_-8px_rgba(52,211,153,0.9)]"
    >
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-emerald-400/15 text-emerald-300">
        <Wallet size={13} />
      </span>
      <span className="flex flex-col items-start leading-none">
        <span className="text-[8px] font-bold text-emerald-300/75">دلار جنگ</span>
        <span className="mt-1 max-w-[86px] truncate font-display text-[13px] font-black text-emerald-100 tabular-nums">
          {fmtNum(Math.floor(Number(value) || 0))}
        </span>
      </span>
    </div>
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
  const [now, setNow] = useState(Date.now());
  const [wd, setWd] = useState(0);
  const moreRef = useRef(null);

  /* ساعت */
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  /* اسکرول */
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  /* کلیک بیرون منوی «بیشتر» */
  useEffect(() => {
    const onClickOutside = (e) => {
      if (moreRef.current && !moreRef.current.contains(e.target)) setMoreOpen(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  /* بستن منوها با تغییر مسیر */
  useEffect(() => {
    setOpen(false);
    setMoreOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  /* 💰 دلار جنگ — هر ۵ ثانیه تازه می‌شود */
  useEffect(() => {
    if (!user?.id) { setWd(0); return undefined; }
    const loadWd = async () => {
      const { data } = await supabase.from('profiles').select('war_dollars').eq('id', user.id).maybeSingle();
      if (data) setWd(Number(data.war_dollars || 0));
    };
    loadWd();
    const t = setInterval(loadWd, 5000);
    return () => clearInterval(t);
  }, [user?.id]);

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

  const timeStr = new Date(now).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
  const dateStr = new Date(now).toLocaleDateString('fa-IR', { weekday: 'long', day: 'numeric', month: 'long' });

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
      <motion.nav
        initial={{ y: -90, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        className="fixed left-0 right-0 top-0 z-[100] px-2 pt-2 sm:px-3 sm:pt-3"
      >
        <div
          className={cn(
            'nx-nav-shell relative mx-auto max-w-7xl overflow-visible rounded-2xl border transition-all duration-500',
            scrolled
              ? 'border-cyan-300/25 bg-[#050810]/95 shadow-[0_26px_70px_-28px_rgba(0,0,0,0.95),0_0_55px_-18px_rgba(34,211,238,0.5)] backdrop-blur-2xl'
              : 'border-white/10 bg-[#050810]/75 shadow-[0_22px_60px_-34px_rgba(0,0,0,0.9)] backdrop-blur-xl'
          )}
        >
          <div className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/60 to-transparent" />

          {/* ═══════════ ردیف ۱: برند + وضعیت و اکشن‌ها ═══════════ */}
          <div className="relative flex items-center justify-between gap-2 px-3 py-2 sm:px-4">
            {/* برند */}
            <Link to="/" className="group flex shrink-0 items-center gap-2.5" aria-label="نکسوس آرنا — خانه">
              <div className="relative grid h-10 w-10 place-items-center">
                <span className="absolute inset-0 rounded-xl bg-gradient-to-br from-cyan-400 via-sky-400 to-fuchsia-500 opacity-80 blur-[7px] transition-opacity group-hover:opacity-100" />
                <span className="relative grid h-10 w-10 place-items-center rounded-xl border border-white/25 bg-gradient-to-br from-cyan-400 via-sky-500 to-fuchsia-500 font-display text-lg font-black text-slate-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.5)]">
                  N
                </span>
              </div>
              <span className="hidden min-[380px]:flex flex-col leading-none">
                <span className="font-display text-base font-black tracking-tight text-white sm:text-lg">
                  نکسوس<span className="bg-gradient-to-r from-cyan-300 to-fuchsia-400 bg-clip-text text-transparent"> آرنا</span>
                </span>
                {isAdmin && (
                  <span className="mt-1 w-fit rounded-md border border-amber-300/40 bg-amber-400/10 px-1.5 py-0.5 text-[8px] font-black tracking-wide text-amber-300">
                    حالت مدیر
                  </span>
                )}
              </span>
            </Link>

            {/* اکشن‌ها — مجموعه واحد واکنش‌گرا (بدون رندر تکراری زنگوله) */}
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              {/* ساعت — فقط دسکتاپ بزرگ */}
              <div className="hidden items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 xl:flex">
                <Clock size={14} className="text-cyan-300" />
                <div className="flex flex-col leading-none">
                  <span className="font-display text-[13px] font-bold tabular-nums text-cyan-200">{timeStr}</span>
                  <span className="mt-1 text-[8px] text-slate-400">{dateStr}</span>
                </div>
              </div>

              {/* 💰 دلار جنگ — فقط بازیکن */}
              {user && !isAdmin && (
                <>
                  <div className="hidden lg:block"><WalletPill value={wd} /></div>
                  <div className="lg:hidden"><WalletPillCompact value={wd} /></div>
                </>
              )}

              {/* 🔔 زنگ اعلان‌ها — یک نمونه در همه اندازه‌ها */}
              {user && <NotificationBell />}

              {/* 👑 پنل مدیریت — فقط ادمین (دسکتاپ) */}
              {isAdmin && (
                <Link
                  to="/admin"
                  className="hidden items-center gap-1.5 rounded-xl border border-amber-400/45 bg-amber-400/10 px-3.5 py-2.5 text-xs font-black text-amber-300 shadow-[0_0_18px_-4px_rgba(251,191,36,0.45)] transition hover:bg-amber-400/20 lg:flex"
                >
                  <ShieldCheck size={15} />
                  پنل مدیریت
                </Link>
              )}

              {/* خروج / ورود / ثبت‌نام (دسکتاپ) */}
              {user ? (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="hidden items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs font-bold text-slate-300 transition hover:border-red-400/40 hover:bg-red-400/10 hover:text-red-300 lg:flex"
                >
                  <LogOut size={14} />
                  خروج
                </button>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="hidden items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-xs font-bold text-slate-200 transition hover:bg-white/10 hover:text-white lg:flex"
                  >
                    <LogIn size={14} />
                    ورود
                  </Link>
                  <Link
                    to="/register"
                    className="hidden items-center gap-1.5 rounded-xl bg-gradient-to-r from-purple-500 to-cyan-500 px-4 py-2.5 text-xs font-black text-white shadow-[0_0_22px_-4px_rgba(139,92,246,0.65)] transition hover:brightness-110 lg:flex"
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
                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/5 text-white transition hover:bg-white/10 lg:hidden"
                aria-label={open ? 'بستن منو' : 'باز کردن منو'}
                aria-expanded={open}
              >
                {open ? <X size={19} /> : <Menu size={19} />}
              </button>
            </div>
          </div>

          {/* ═══════════ ردیف ۲: منوی اصلی دسکتاپ (lg+) ═══════════ */}
          <div className="hidden border-t border-white/[0.07] px-2 py-1.5 lg:block">
            <div className="flex items-center justify-center gap-0.5">
              {mainItems.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.path);
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={cn(
                      'relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all',
                      active
                        ? 'border border-cyan-300/40 bg-gradient-to-b from-cyan-400/25 to-cyan-500/5 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_0_26px_-10px_rgba(34,211,238,1)]'
                        : 'border border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white'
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
                    'relative flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-all',
                    moreOpen
                      ? 'border-fuchsia-300/40 bg-gradient-to-b from-fuchsia-400/25 to-fuchsia-500/5 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.15),0_0_26px_-10px_rgba(232,121,249,1)]'
                      : 'border-transparent text-slate-300 hover:bg-white/[0.06] hover:text-white'
                  )}
                  aria-expanded={moreOpen}
                >
                  <span className="tracking-[0.15em]">•••</span>
                  بیشتر
                  <ChevronDown size={13} className={cn('transition-transform', moreOpen && 'rotate-180')} />
                </button>

                <AnimatePresence>
                  {moreOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -8, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -8, scale: 0.96 }}
                      transition={{ duration: 0.18 }}
                      className="absolute left-0 top-full z-30 mt-2 w-[420px] overflow-hidden rounded-xl border border-fuchsia-400/30 bg-[#050810]/97 shadow-[0_24px_70px_-16px_rgba(0,0,0,0.95),0_0_40px_-22px_rgba(232,121,249,0.6)] backdrop-blur-2xl"
                    >
                      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-fuchsia-300/60 to-transparent" />
                      <div className="grid grid-cols-2 gap-1 p-2.5">
                        {moreItems.map((item) => {
                          const Icon = item.icon;
                          const active = isActive(item.path);
                          return (
                            <Link
                              key={item.path}
                              to={item.path}
                              onClick={() => setMoreOpen(false)}
                              className={cn(
                                'flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-bold transition-all',
                                active
                                  ? 'border border-fuchsia-400/25 bg-fuchsia-400/15 text-fuchsia-200'
                                  : 'border border-transparent text-slate-300 hover:bg-white/5 hover:text-white'
                              )}
                            >
                              <Icon size={14} className="shrink-0" />
                              <span className="truncate">{item.label}</span>
                            </Link>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </div>

        {/* ═══════════ منوی موبایل / تبلت ═══════════ */}
        <AnimatePresence>
          {open && (
            <>
              <motion.div
                key="mobile-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 top-0 z-[-1] bg-black/60 backdrop-blur-[2px] lg:hidden"
                onClick={() => setOpen(false)}
              />
              <motion.div
                key="mobile-menu"
                initial={{ opacity: 0, y: -10, height: 0 }}
                animate={{ opacity: 1, y: 0, height: 'auto' }}
                exit={{ opacity: 0, y: -10, height: 0 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="absolute left-2 right-2 top-full mx-auto mt-2 max-h-[calc(100vh-92px)] max-w-7xl overflow-y-auto rounded-2xl border border-cyan-300/20 bg-[#050810]/97 shadow-[0_26px_70px_-28px_rgba(0,0,0,0.95)] backdrop-blur-2xl sm:left-3 sm:right-3 lg:hidden"
              >
                <div className="space-y-3 p-3.5">
                  {/* کیف پول بزرگ در منوی موبایل */}
                  {user && !isAdmin && (
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-400/40 bg-gradient-to-l from-emerald-400/15 to-emerald-500/[0.04] px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <span className="grid h-10 w-10 place-items-center rounded-xl border border-emerald-300/30 bg-emerald-400/15 text-emerald-200">
                          <Wallet size={18} />
                        </span>
                        <div className="flex flex-col leading-none">
                          <span className="text-[10px] font-bold text-emerald-300/80">کیف پول</span>
                          <span className="mt-1 text-xs font-black text-emerald-100">دلار جنگ</span>
                        </div>
                      </div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-display text-2xl font-black leading-none text-emerald-50 tabular-nums" style={{ textShadow: '0 0 16px rgba(52,211,153,0.5)' }}>
                          {fmtNum(Math.floor(Number(wd) || 0))}
                        </span>
                        <span className="font-display text-[10px] font-black text-emerald-300/90">دلار</span>
                      </div>
                    </div>
                  )}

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
                            'flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-bold transition',
                            active
                              ? 'border-cyan-400/35 bg-cyan-400/15 text-cyan-200'
                              : 'border-white/5 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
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
                    <p className="mb-1.5 px-1 text-[10px] font-black tracking-wide text-fuchsia-300/80">بخش‌های بیشتر</p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {moreItems.map((item) => {
                        const Icon = item.icon;
                        return (
                          <Link
                            key={item.path}
                            to={item.path}
                            onClick={() => setOpen(false)}
                            className="flex items-center gap-2 rounded-xl border border-white/5 bg-white/[0.02] px-3 py-2 text-xs font-bold text-slate-400 transition hover:bg-white/[0.06] hover:text-white"
                          >
                            <Icon size={14} className="shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-3">
                    {user ? (
                      <div className="space-y-2">
                        {isAdmin && (
                          <Link
                            to="/admin"
                            onClick={() => setOpen(false)}
                            className="flex items-center justify-center gap-2 rounded-xl border border-amber-400/45 bg-amber-400/10 px-3 py-3 text-sm font-black text-amber-300"
                          >
                            <ShieldCheck size={16} /> پنل مدیریت
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={handleLogout}
                          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-3 text-sm font-bold text-slate-300 transition hover:border-red-400/35 hover:bg-red-400/10 hover:text-red-300"
                        >
                          <LogOut size={16} /> خروج از حساب
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <Link
                          to="/login"
                          onClick={() => setOpen(false)}
                          className="flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-3 text-sm font-bold text-slate-200"
                        >
                          <LogIn size={16} /> ورود
                        </Link>
                        <Link
                          to="/register"
                          onClick={() => setOpen(false)}
                          className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-purple-500 to-cyan-500 px-3 py-3 text-sm font-black text-white"
                        >
                          <UserPlus size={16} /> ثبت‌نام
                        </Link>
                      </div>
                    )}
                  </div>
                  <p className="pb-1 text-center text-[9px] text-slate-600">
                    {dateStr} • {timeStr} • نسخه {toFa(2086)}
                  </p>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </motion.nav>

      {/* فاصله‌ساز: هم‌اندازه با ارتفاع واقعی نوار ثابت (تک‌ردیف موبایل / دوردیفه دسکتاپ) */}
      <div aria-hidden="true" className="h-[68px] lg:h-[124px]" />
    </>
  );
}
