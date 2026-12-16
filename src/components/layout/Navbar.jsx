import { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Menu, X, Home, Gamepad2, Trophy, User, Swords, Crown, Users,
  ShoppingBag, Shield, Globe, MessageSquare, Target, FileText,
  Radio, Newspaper, LifeBuoy, ChevronDown, LogIn, UserPlus, LogOut,
  Clock, Bell, ShoppingCart, ShieldCheck, Wallet
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { toFa, fmtNum } from '../../data/countries';
import { cn } from '../../utils/cn';

const MAIN_ITEMS = [
  { path: '/', label: 'HOME', icon: Home },
  { path: '/games', label: 'GAMES', icon: Gamepad2 },
  { path: '/tournaments', label: 'TOURNAMENTS', icon: Trophy },
  { path: '/market', label: 'MARKET', icon: ShoppingCart, protected: true, player: true },
  { path: '/dashboard', label: 'MY COUNTRY', icon: User, protected: true, player: true },
  { path: '/war', label: 'WAR', icon: Swords, protected: true, player: true },
  { path: '/leaderboard', label: 'RANKINGS', icon: Crown },
  { path: '/friends', label: 'FRIENDS', icon: Users, protected: true, player: true },
  { path: '/admin', label: 'ADMIN', icon: ShieldCheck, admin: true },
];

const MORE_ITEMS = [
  { path: '/store', label: 'Store', icon: ShoppingBag, player: true },
  { path: '/arsenal', label: 'Arsenal', icon: Shield, protected: true, player: true },
  { path: '/diplomacy', label: 'Diplomacy', icon: Globe, protected: true, player: true },
  { path: '/alliances', label: 'Alliances', icon: Users, protected: true, player: true },
  { path: '/alliance-chat', label: 'Alliance Chat', icon: MessageSquare, protected: true, player: true },
  { path: '/missions', label: 'Missions', icon: Target, protected: true, player: true },
  { path: '/statements', label: 'Statements', icon: FileText, protected: true, player: true },
  { path: '/stream', label: 'Stream', icon: Radio },
  { path: '/times', label: 'News', icon: Newspaper },
  { path: '/admin/market', label: 'مدیریت بازار', icon: ShieldCheck, admin: true },
  { path: '/support', label: 'Support', icon: LifeBuoy },
];

const isUnread = (n) => n.read === false || n.is_read === false;

export default function Navbar() {
  const auth = useAuth();
  const { user, profile } = auth;
  const isAdmin = profile?.role === 'admin';
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [wd, setWd] = useState(0);
  const [notifs, setNotifs] = useState([]);
  const moreRef = useRef(null);
  const bellRef = useRef(null);

  /* ساعت */
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  /* اسکرول */
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', onScroll);
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  /* کلیک بیرون منوها */
  useEffect(() => {
    const onClickOutside = (e) => {
      if (moreRef.current && !moreRef.current.contains(e.target)) setMoreOpen(false);
      if (bellRef.current && !bellRef.current.contains(e.target)) setNotifOpen(false);
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  useEffect(() => {
    setOpen(false);
    setMoreOpen(false);
    setNotifOpen(false);
  }, [location.pathname]);

  /* 💰 دلار جنگ — هر ۵ ثانیه تازه می‌شود */
  useEffect(() => {
    if (!user?.id) { setWd(0); return; }
    const loadWd = async () => {
      const { data } = await supabase.from('profiles').select('war_dollars').eq('id', user.id).maybeSingle();
      if (data) setWd(Number(data.war_dollars || 0));
    };
    loadWd();
    const t = setInterval(loadWd, 5000);
    return () => clearInterval(t);
  }, [user?.id]);

  /* 🔔 اعلان‌ها */
  const loadNotifs = async () => {
    if (!user?.id) return;
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(15);
    if (!error && data) setNotifs(data);
  };

  useEffect(() => {
    if (!user?.id) { setNotifs([]); return; }
    loadNotifs();
    const ch = supabase
      .channel('nav-notifs-' + user.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, () => loadNotifs())
      .subscribe();
    return () => supabase.removeChannel(ch);
    // eslint-disable-next-line
  }, [user?.id]);

  const markAllRead = async () => {
    const ids = notifs.filter(isUnread).map((n) => n.id);
    if (!ids.length) return;
    await supabase.from('notifications').update({ read: true }).in('id', ids).then(() => {}).catch(() => {});
    loadNotifs();
  };

  /* 🚪 خروج ضدگلوله */
  const handleLogout = async () => {
    try {
      if (auth.signOut) await auth.signOut();
      else if (auth.logout) await auth.logout();
      else await supabase.auth.signOut();
    } catch (e) {
      try { await supabase.auth.signOut(); } catch (e2) {}
    }
    navigate('/login', { replace: true });
  };

  const unread = notifs.filter(isUnread).length;
  const timeStr = new Date(now).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const dateStr = new Date(now).toLocaleDateString('fa-IR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  /* ادمین نباید آیتم‌های بازیکن (کشور، بازار، جنگ، ...) را ببیند */
  const canSee = (item) => {
    if (item.admin && !isAdmin) return false;
    if (item.player && isAdmin) return false;
    if (item.protected && !user) return false;
    return true;
  };
  const mainItems = MAIN_ITEMS.filter(canSee);
  const moreItems = MORE_ITEMS.filter(canSee);

  return (
    <>
      <motion.nav
        initial={{ y: -90, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        className="fixed left-0 right-0 top-0 z-[100] px-3 pt-3"
      >
        <div
          className={cn(
            'nx-nav-shell relative mx-auto flex max-w-7xl items-center justify-between rounded-2xl border px-4 py-2.5 transition-all duration-500',
            scrolled
              ? 'border-cyan-300/25 bg-[#050810]/95 shadow-[0_26px_70px_-28px_rgba(0,0,0,0.95),0_0_55px_-18px_rgba(34,211,238,0.5)] backdrop-blur-2xl'
              : 'border-white/10 bg-[#050810]/65 shadow-[0_22px_60px_-34px_rgba(0,0,0,0.9)] backdrop-blur-xl'
          )}
        >
          <div className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/60 to-transparent" />
          {/* لوگو */}
          <Link to="/" className="flex items-center gap-2 group">
            <div className="relative grid h-10 w-10 place-items-center">
              <span className="absolute inset-0 rounded-xl bg-gradient-to-br from-cyan-400 via-sky-400 to-fuchsia-500 opacity-80 blur-[7px] transition-opacity group-hover:opacity-100" />
              <span className="relative grid h-10 w-10 place-items-center rounded-xl border border-white/25 bg-gradient-to-br from-cyan-400 via-sky-500 to-fuchsia-500 font-display text-lg font-black text-slate-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.5)]">
                N
              </span>
            </div>
            <span className="font-display text-lg font-black tracking-[0.18em] text-white">
              NEXUS<span className="bg-gradient-to-r from-cyan-300 to-fuchsia-400 bg-clip-text text-transparent">ARENA</span>
            </span>
            {isAdmin && (
              <span className="hidden rounded-md border border-amber-300/40 bg-amber-400/10 px-2 py-0.5 font-mono text-[8px] font-black tracking-[0.22em] text-amber-300 shadow-[0_0_14px_rgba(251,191,36,0.25)] md:inline-block">
                ADMIN MODE
              </span>
            )}
          </Link>

          {/* منوی اصلی دسکتاپ */}
          <div className="hidden items-center gap-1 lg:flex">
            {mainItems.map((item) => {
              const Icon = item.icon;
              const active = location.pathname === item.path;
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={cn(
                    'relative flex items-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-bold tracking-wider transition-all',
                    active
                      ? 'border border-cyan-300/40 bg-gradient-to-b from-cyan-400/25 to-cyan-500/5 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_0_26px_-10px_rgba(34,211,238,1)]'
                      : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                  )}
                >
                  <Icon size={13} />
                  {item.label}
                </Link>
              );
            })}
            {/* MORE */}
            <div className="relative" ref={moreRef}>
              <button
                onClick={() => setMoreOpen(!moreOpen)}
                className={cn(
                  'relative flex items-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-bold tracking-wider transition-all',
                  moreOpen
                    ? 'border border-fuchsia-300/40 bg-gradient-to-b from-fuchsia-400/25 to-fuchsia-500/5 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.15),0_0_26px_-10px_rgba(232,121,249,1)]'
                    : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                )}
              >
                <span>•••</span> MORE <ChevronDown size={12} className={cn('transition-transform', moreOpen && 'rotate-180')} />
              </button>
              <AnimatePresence>
                {moreOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -10, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -10, scale: 0.95 }}
                    transition={{ duration: 0.2 }}
                    className="absolute right-0 top-full mt-2 w-[420px] border border-purple-400/30 bg-black/95 backdrop-blur-xl rounded-xl shadow-[0_20px_60px_rgba(0,0,0,0.8)] overflow-hidden"
                  >
                    <div className="grid grid-cols-2 gap-1 p-3">
                      {moreItems.map((item) => {
                        const Icon = item.icon;
                        const active = location.pathname === item.path;
                        return (
                          <Link
                            key={item.path}
                            to={item.path}
                            className={cn(
                              'flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-bold transition-all',
                              active
                                ? 'bg-purple-400/15 text-purple-300 border border-purple-400/20'
                                : 'text-slate-300 hover:bg-white/5 hover:text-white'
                            )}
                          >
                            <Icon size={14} />
                            {item.label}
                          </Link>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* ───── بخش کاربر: ساعت + دلار جنگ + زنگ + ادمین + خروج ───── */}
          <div className="hidden items-center gap-2 lg:flex">
            {/* ساعت */}
            <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5">
              <Clock size={12} className="text-cyan-400" />
              <span className="font-mono text-[10px] text-cyan-300">{timeStr}</span>
              <span className="text-[9px] text-slate-500">{dateStr}</span>
            </div>

            {user && (
              <>
                {/* 💰 دلار جنگ — فقط بازیکن */}
                {!isAdmin && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-1.5">
                    <Wallet size={12} className="text-emerald-300" />
                    <span className="font-mono text-[10px] font-black text-emerald-300">{fmtNum(Math.floor(wd))} WD</span>
                  </div>
                )}

                {/* 🔔 زنگ اعلان‌ها */}
                <div className="relative" ref={bellRef}>
                  <button
                    onClick={() => setNotifOpen(!notifOpen)}
                    className={cn(
                      'relative rounded-lg border p-2 transition',
                      notifOpen
                        ? 'border-cyan-400/40 bg-cyan-400/10 text-cyan-300'
                        : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                    )}
                  >
                    <Bell size={14} />
                    {unread > 0 && (
                      <span className="absolute -right-1.5 -top-1.5 grid h-4 w-4 place-items-center rounded-full bg-red-500 text-[8px] font-black text-white shadow-[0_0_10px_rgba(239,68,68,0.8)]">
                        {toFa(unread)}
                      </span>
                    )}
                  </button>
                  <AnimatePresence>
                    {notifOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: -10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -10, scale: 0.95 }}
                        transition={{ duration: 0.2 }}
                        className="absolute right-0 top-full mt-2 w-[320px] overflow-hidden rounded-xl border border-cyan-400/30 bg-black/95 backdrop-blur-xl shadow-[0_20px_60px_rgba(0,0,0,0.8)]"
                      >
                        <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
                          <p className="flex items-center gap-1.5 text-[11px] font-black text-cyan-300">
                            <Bell size={12} /> اعلان‌ها
                          </p>
                          <button onClick={markAllRead} className="text-[9px] font-bold text-slate-400 hover:text-white">
                            خواندن همه
                          </button>
                        </div>
                        <div className="max-h-72 overflow-y-auto p-2">
                          {notifs.length === 0 ? (
                            <p className="py-6 text-center text-[10px] text-slate-500">اعلانی نداری 🔕</p>
                          ) : (
                            notifs.map((n) => (
                              <div
                                key={n.id}
                                className={cn(
                                  'mb-1.5 rounded-lg border p-2.5 text-[10px] leading-5',
                                  isUnread(n)
                                    ? 'border-cyan-400/30 bg-cyan-400/10 text-white'
                                    : 'border-white/5 bg-white/5 text-slate-400'
                                )}
                              >
                                <p className="font-bold">{n.title || n.type || 'اعلان'}</p>
                                {(n.message || n.body) && <p className="mt-0.5">{n.message || n.body}</p>}
                                <p className="mt-1 text-[8px] text-slate-500">
                                  {new Date(n.created_at).toLocaleString('fa-IR')}
                                </p>
                              </div>
                            ))
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* 👑 دکمه پنل ادمین — فقط برای ادمین */}
                {profile?.role === 'admin' && (
                  <Link
                    to="/admin"
                    className="flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs font-black text-amber-300 shadow-[0_0_15px_rgba(251,191,36,0.25)] transition hover:bg-amber-400/20"
                  >
                    <ShieldCheck size={13} />
                    پنل ادمین
                  </Link>
                )}

                {/* خروج */}
                <button
                  onClick={handleLogout}
                  className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-slate-300 hover:bg-red-400/10 hover:text-red-300 hover:border-red-400/30 transition"
                >
                  <LogOut size={13} />
                  خروج
                </button>
              </>
            )}

            {!user && (
              <>
                <Link
                  to="/login"
                  className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-slate-300 hover:bg-white/10 transition"
                >
                  <LogIn size={13} />
                  Login
                </Link>
                <Link
                  to="/register"
                  className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-purple-500 to-cyan-500 px-4 py-2 text-xs font-black text-white shadow-[0_0_20px_rgba(139,92,246,0.4)] hover:shadow-[0_0_30px_rgba(139,92,246,0.6)] transition"
                >
                  <UserPlus size={13} />
                  Register
                </Link>
              </>
            )}
          </div>

          {/* دکمه موبایل */}
          <button
            onClick={() => setOpen(!open)}
            className="lg:hidden rounded-lg border border-white/10 bg-white/5 p-2 text-white hover:bg-white/10 transition"
          >
            {open ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>

        {/* منوی موبایل */}
        <AnimatePresence>
          {open && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="mt-2 overflow-hidden rounded-2xl border border-cyan-300/20 bg-[#050810]/95 shadow-[0_26px_70px_-28px_rgba(0,0,0,0.95)] backdrop-blur-2xl lg:hidden"
            >
              <div className="space-y-1 px-4 py-3">
                {/* دلار جنگ موبایل — فقط بازیکن */}
                {user && !isAdmin && (
                  <div className="mb-2 flex items-center justify-between rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-2">
                    <span className="flex items-center gap-1.5 text-[10px] font-bold text-emerald-300">
                      <Wallet size={12} /> دلار جنگ
                    </span>
                    <span className="font-mono text-xs font-black text-emerald-300">{fmtNum(Math.floor(wd))} WD</span>
                  </div>
                )}
                {mainItems.map((item) => {
                  const Icon = item.icon;
                  const active = location.pathname === item.path;
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      onClick={() => setOpen(false)}
                      className={cn(
                        'flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-bold transition',
                        active ? 'bg-cyan-400/15 text-cyan-300' : 'text-slate-300 hover:bg-white/5'
                      )}
                    >
                      <Icon size={15} />
                      {item.label}
                    </Link>
                  );
                })}
                <div className="my-2 border-t border-white/10" />
                <p className="px-3 text-[9px] font-black uppercase tracking-widest text-purple-400">MORE</p>
                {moreItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      onClick={() => setOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold text-slate-400 hover:bg-white/5 hover:text-white transition"
                    >
                      <Icon size={13} />
                      {item.label}
                    </Link>
                  );
                })}
                <div className="my-2 border-t border-white/10" />
                {user ? (
                  <>
                    {profile?.role === 'admin' && (
                      <Link
                        to="/admin"
                        onClick={() => setOpen(false)}
                        className="flex items-center gap-2 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2.5 text-sm font-black text-amber-300"
                      >
                        <ShieldCheck size={15} /> پنل ادمین
                      </Link>
                    )}
                    <button
                      onClick={() => { handleLogout(); setOpen(false); }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-bold text-slate-300 hover:bg-red-400/10 hover:text-red-300 transition"
                    >
                      <LogOut size={15} /> خروج
                    </button>
                  </>
                ) : (
                  <>
                    <Link to="/login" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-bold text-slate-300 hover:bg-white/5">
                      <LogIn size={15} /> Login
                    </Link>
                    <Link to="/register" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-purple-500 to-cyan-500 px-3 py-2.5 text-sm font-black text-white">
                      <UserPlus size={15} /> Register
                    </Link>
                  </>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.nav>
      <div className="h-16" />
    </>
  );
}