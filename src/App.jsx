import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertTriangle, ShieldX, Map as MapIcon } from 'lucide-react';
import * as AuthModule from './context/AuthContext';
import { supabase } from './lib/supabase';
import SpyRadarAlert from './components/SpyRadarAlert';
import WarningAlert from './components/WarningAlert';
import NotificationPopup from './components/NotificationPopup';
import PresenceHeartbeat from './components/PresenceHeartbeat';
import VoiceRoom from './components/calls/VoiceRoom';
import PrivateCallOverlay from './components/calls/PrivateCallOverlay';
import FriendMessagePopup from './components/FriendMessagePopup';
import GlobalWarAlert from './components/GlobalWarAlert';
import UrgentAnnouncementOverlay from './components/UrgentAnnouncementOverlay';
import SiteLockdown from './components/SiteLockdown';
import SeasonAccessGate from './components/SeasonAccessGate';
import SeasonStatusBar from './components/SeasonStatusBar';
import SiteLockControl from './components/admin/SiteLockControl';
import MarketAdmin from './components/admin/MarketControl';
// layout
import Navbar from './components/layout/Navbar';
import Footer from './components/layout/Footer';
import BackgroundFX from './components/fx/BackgroundFX';
import Particles from './components/fx/Particles';
import ScrollProgress from './components/fx/ScrollProgress';
import CursorGlow from './components/fx/CursorGlow';
import RouteWatermark from './components/fx/RouteWatermark';
import RouteAtmosphere from './components/fx/RouteAtmosphere';
import { applyRouteTheme } from './utils/routeFx';
import MotionReveal from './components/fx/MotionReveal';
import SystemHUD from './components/fx/SystemHUD';
import MusicPlayer from './components/music/MusicPlayer';
import ScrollToTop from './components/ScrollToTop';
import ProtectedRoute from './components/ProtectedRoute';
import AdminRoute from './components/AdminRoute';
import ErrorBoundary from './components/ErrorBoundary';
// pages — lazy loaded (کاهش حجم بارگذاری اولیه)
const Home = lazy(() => import('./pages/Home'));
const Games = lazy(() => import('./pages/Games'));
const Store = lazy(() => import('./pages/Store'));
const Tournaments = lazy(() => import('./pages/Tournaments'));
const News = lazy(() => import('./pages/News'));
const NexusTimes = lazy(() => import('./pages/NexusTimes'));
const Statements = lazy(() => import('./pages/Statements'));
const Alliances = lazy(() => import('./pages/Alliances'));
const War = lazy(() => import('./pages/War'));
const Diplomacy = lazy(() => import('./pages/Diplomacy'));
const Rankings = lazy(() => import('./pages/Rankings'));
const AllianceChat = lazy(() => import('./pages/AllianceChat'));
const Missions = lazy(() => import('./pages/Missions'));
const Intel = lazy(() => import('./pages/Intel'));
const Stream = lazy(() => import('./pages/Stream'));
const Friends = lazy(() => import('./pages/Friends'));
const Support = lazy(() => import('./pages/Support'));
const Admin = lazy(() => import('./pages/Admin'));
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const NotFound = lazy(() => import('./pages/NotFound'));
const ClaimCountry = lazy(() => import('./pages/ClaimCountry'));
const Country = lazy(() => import('./pages/Country'));
const TechTree = lazy(() => import('./pages/TechTree'));
const UNCouncil = lazy(() => import('./pages/UNCouncil'));
const SpyOps = lazy(() => import('./pages/SpyOps'));
const WorldMap = lazy(() => import('./pages/WorldMap'));
const Market = lazy(() => import('./pages/Market'));
const Profile = lazy(() => import('./pages/Profile'));
const MilitaryStore = lazy(() => import('./pages/MilitaryStore'));
const useAuth = AuthModule.useAuth;

/* ─────────── نگهبان حساب حذف‌شده ─────────── */
function DeletedAccountGuard() {
  const auth = useAuth();
  const { user } = auth;
  const navigate = useNavigate();
  const [showMessage, setShowMessage] = useState(false);
  useEffect(() => { if (!user) setShowMessage(false); }, [user]);
  useEffect(() => {
    if (!user) return;
    const doLogout = async () => {
      setShowMessage(true);
      setTimeout(async () => {
        try {
          if (auth.signOut) await auth.signOut();
          else if (auth.logout) await auth.logout();
          else await supabase.auth.signOut();
        } catch (e) {}
        navigate('/login', { replace: true });
      }, 2500);
    };
    const checkAccount = async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('deleted_at, status')
        .eq('id', user.id)
        .maybeSingle();
      if (error) return;
      if (!data || data?.deleted_at || data?.status === 'deleted') doLogout();
    };
    checkAccount();
    const interval = setInterval(checkAccount, 30000);
    const channel = supabase
      .channel('deleted-guard-' + user.id)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${user.id}` },
        (payload) => { if (payload.new?.deleted_at || payload.new?.status === 'deleted') doLogout(); })
      .subscribe();
    return () => { clearInterval(interval); supabase.removeChannel(channel); };
  }, [user]);
  return (
    <AnimatePresence>
      {showMessage && user && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          className="fixed inset-0 z-[9999] grid place-items-center bg-black/95 backdrop-blur-xl">
          <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }}
            className="glass-strong max-w-md rounded-2xl border-2 border-red-500/40 p-8 text-center shadow-[0_0_60px_rgba(239,68,68,0.4)]">
            <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-full bg-red-500/20">
              <AlertTriangle className="h-8 w-8 text-red-400" />
            </div>
            <h2 className="font-display text-xl font-bold text-white">حساب شما حذف شده است</h2>
            <p className="mt-2 text-sm text-slate-400">این حساب توسط ادمین حذف شده و دیگر قابل دسترسی نیست.</p>
            <p className="mt-4 text-xs text-slate-500">در حال انتقال به صفحه ورود...</p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ─────────── بررسی بن ────────── */
function BanChecker() {
  const auth = useAuth();
  const { user, profile } = auth;
  const navigate = useNavigate();
  const [now, setNow] = useState(Date.now());
  const [live, setLive] = useState(null);
  const sirenPlayedRef = useRef(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => {
    if (!user?.id) return;
    setLive(null);
    const channel = supabase.channel('restriction-' + user.id)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${user.id}` },
        (payload) => { if (payload.new) setLive(payload.new); })
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [user?.id]);
  const p = live || profile;
  const isBanned = p?.status === 'banned';
  const isPermLock = isBanned && !p?.restrict_until;
  const until = p?.restrict_until ? new Date(p.restrict_until).getTime() : null;
  const isTemp = isBanned && until && until > now;
  const isExpired = isBanned && until && until <= now;
  useEffect(() => {
    if (!isPermLock) { sirenPlayedRef.current = false; return; }
    if (sirenPlayedRef.current) return;
    sirenPlayedRef.current = true;
    window.dispatchEvent(new CustomEvent('nexus-music-pause'));
    const audio = new Audio('/audio/block-siren.mp3');
    audio.volume = 1;
    let played = 0;
    const play = () => {
      audio.play().then(() => { played += 1; }).catch(() => {
        const unlock = () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); play(); };
        window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
      });
    };
    audio.onended = () => { if (played < 2) play(); };
    play();
  }, [isPermLock]);
  if (!user || !p) return null;
  if (!isBanned) return null;
  if (isExpired) return null;
  const remain = isTemp ? until - now : 0;
  const h = Math.floor(remain / 3600000);
  const m = Math.floor((remain % 3600000) / 60000);
  const s = Math.floor((remain % 60000) / 1000);
  const doLogout = async () => {
    try { if (auth.signOut) await auth.signOut(); else if (auth.logout) await auth.logout(); else await supabase.auth.signOut(); } catch (e) {}
    navigate('/login', { replace: true });
  };
  return (
    <div className="fixed inset-0 z-[9998] grid place-items-center bg-black/95 backdrop-blur-xl">
      <motion.div initial={{ scale: 0.9, y: 20 }} animate={{ scale: 1, y: 0 }}
        className="glass-strong max-w-md rounded-2xl border-2 border-red-500/40 p-8 text-center shadow-[0_0_60px_rgba(239,68,68,0.4)]">
        <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-full bg-red-500/20">
          <ShieldX className="h-8 w-8 text-red-400" />
        </div>
        <h2 className="font-display text-xl font-bold text-white">حساب شما مسدود شده است</h2>
        <p className="mt-2 text-sm text-slate-400">دلیل: {p.restrict_reason || 'تخلف از قوانین'}</p>
        {isTemp ? (
          <div className="mt-4">
            <p className="text-xs text-slate-500">زمان باقی‌مانده:</p>
            <p className="font-display text-2xl font-bold text-red-400">{h > 0 && `${h}:`}{String(m).padStart(2, '0')}:{String(s).padStart(2, '0')}</p>
          </div>
        ) : (<p className="mt-4 text-sm font-bold text-red-400">مسدودیت دائمی</p>)}
        <button onClick={doLogout} className="mt-6 w-full rounded-xl border border-white/10 bg-white/5 py-3 text-sm font-bold text-white transition hover:bg-white/10">خروج از حساب</button>
      </motion.div>
    </div>
  );
}

/* ─────────── درِ کشور ───────── */
function CountryGate() {
  const { user, profile } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (!user?.id) return;
    // ادمین حساب بازیکن ندارد؛ از مسیرهای اختصاصی بازیکن به پنل فرماندهی هدایت می‌شود.
    if (profile?.role === 'admin') {
      const playerPaths = ['/claim', '/dashboard', '/country', '/worldmap', '/market'];
      const hit = playerPaths.find((p) => location.pathname === p || location.pathname.startsWith(p + '/'));
      if (hit) navigate(hit === '/market' ? '/admin?tab=market' : '/admin', { replace: true });
      return;
    }
    const openPaths = ['/claim', '/login', '/register', '/support', '/admin'];
    if (openPaths.some((p) => location.pathname.startsWith(p))) return;
    const check = async () => {
      const { data } = await supabase.from('player_countries').select('id').eq('user_id', user.id).maybeSingle();
      if (!data) navigate('/claim', { replace: true });
    };
    check();
  }, [user?.id, location.pathname, profile?.role]);
  return null;
}

/* 🗺 دکمه شناور نقشه جهان */
function WorldMapFab() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  if (!user || profile?.role === 'admin') return null;
  return (
    <motion.button whileHover={{ scale: 1.12, rotate: 6 }} whileTap={{ scale: 0.9 }}
      onClick={() => navigate('/worldmap')} title="نقشه جهان"
      className="fixed bottom-24 right-4 z-[60] grid h-12 w-12 place-items-center rounded-full border border-cyan-400/50 bg-cyan-400/15 text-cyan-200 shadow-[0_0_24px_rgba(34,211,238,0.45)] backdrop-blur-md transition hover:bg-cyan-400/30">
      <MapIcon size={20} />
    </motion.button>
  );
}

function RouteLoader() {
  return (
    <div className="grid min-h-[60vh] place-items-center">
      <div className="flex flex-col items-center gap-4">
        <div className="relative h-14 w-14">
          <div className="absolute inset-0 animate-spin rounded-full border-2 border-cyan-400/20 border-t-cyan-300" />
          <div className="absolute inset-2 animate-[spin_1.6s_linear_infinite_reverse] rounded-full border-2 border-fuchsia-400/20 border-b-fuchsia-300" />
          <div className="absolute inset-0 m-auto h-2 w-2 rounded-full bg-cyan-300 shadow-[0_0_18px_rgba(34,211,238,0.9)]" />
        </div>
        <p className="font-display text-[10px] tracking-[0.3em] text-cyan-300/70">در حال بارگذاری آرنا</p>
      </div>
    </div>
  );
}

function AppRoutes() {
  const location = useLocation();
  return (
    <Suspense fallback={<RouteLoader />}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 18, filter: 'blur(10px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={{ opacity: 0, y: -12, filter: 'blur(8px)' }}
          transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
          className="min-h-full"
        >
      <Routes location={location}>
      <Route path="/" element={<Home />} />
      <Route path="/games" element={<Games />} />
      <Route path="/store" element={<Store />} />
      <Route path="/tournaments" element={<Tournaments />} />
      <Route path="/leaderboard" element={<Rankings />} />
      <Route path="/news" element={<News />} />
      <Route path="/times" element={<NexusTimes />} />
      <Route path="/statements" element={<ProtectedRoute><Statements /></ProtectedRoute>} />
      <Route path="/alliances" element={<ProtectedRoute><Alliances /></ProtectedRoute>} />
      <Route path="/war" element={<ProtectedRoute><War /></ProtectedRoute>} />
      <Route path="/tech" element={<ProtectedRoute><TechTree /></ProtectedRoute>} />
      <Route path="/market" element={<ProtectedRoute><Market /></ProtectedRoute>} />
      <Route path="/military" element={<ProtectedRoute><MilitaryStore /></ProtectedRoute>} />
      <Route path="/diplomacy" element={<ProtectedRoute><Diplomacy /></ProtectedRoute>} />
      <Route path="/rankings" element={<ProtectedRoute><Rankings /></ProtectedRoute>} />
      <Route path="/council" element={<ProtectedRoute><UNCouncil /></ProtectedRoute>} />
      <Route path="/spy" element={<ProtectedRoute><SpyOps /></ProtectedRoute>} />
      <Route path="/alliance-chat" element={<ProtectedRoute><AllianceChat /></ProtectedRoute>} />
      <Route path="/missions" element={<ProtectedRoute><Missions /></ProtectedRoute>} />
      <Route path="/intel/:id" element={<ProtectedRoute><Intel /></ProtectedRoute>} />
      <Route path="/stream" element={<Stream />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/friends" element={<ProtectedRoute><Friends /></ProtectedRoute>} />
      <Route path="/dashboard" element={<ProtectedRoute><Country /></ProtectedRoute>} />
      <Route path="/profile/:id" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
      <Route path="/support" element={<ProtectedRoute><Support /></ProtectedRoute>} />
      <Route path="/admin/lock" element={<AdminRoute><div className="mx-auto w-full max-w-3xl px-4 py-10"><SiteLockControl /></div></AdminRoute>} />
      <Route path="/admin" element={<AdminRoute><Admin /></AdminRoute>} />
<Route path="/admin/market" element={<AdminRoute><MarketAdmin /></AdminRoute>} />
      <Route path="/claim" element={<ProtectedRoute><ClaimCountry /></ProtectedRoute>} />
      <Route path="/country" element={<ProtectedRoute><Country /></ProtectedRoute>} />
      <Route path="/worldmap" element={<ProtectedRoute><WorldMap /></ProtectedRoute>} />
      <Route path="*" element={<NotFound />} />
      </Routes>
        </motion.div>
      </AnimatePresence>
    </Suspense>
  );
}

export default function App() {
  const location = useLocation();
  const isAuthPage = location.pathname === '/login' || location.pathname === '/register';
  useEffect(() => {
    applyRouteTheme(location.pathname);
  }, [location.pathname]);
  return (
    <div className="relative flex min-h-screen flex-col">
      <SiteLockdown />
      <SeasonAccessGate />
      <BanChecker />
      <DeletedAccountGuard />
      <SpyRadarAlert />
      <WarningAlert />
      <NotificationPopup />
      <PresenceHeartbeat />
      <CountryGate />
      <VoiceRoom />
      <PrivateCallOverlay />
      <FriendMessagePopup />
      <GlobalWarAlert />
      <UrgentAnnouncementOverlay />
      <BackgroundFX />
      <RouteAtmosphere />
      <CursorGlow />
      <RouteWatermark />
      <SystemHUD />
      <MotionReveal />
      <Particles count={56} />
      <ScrollProgress />
      <ScrollToTop />
      <SeasonStatusBar />
      <Navbar />
      <main className="flex-1">
        <ErrorBoundary>
          <AppRoutes />
        </ErrorBoundary>
      </main>
      {!isAuthPage && <Footer />}
      <MusicPlayer />
      <WorldMapFab />
    </div>
  );
}