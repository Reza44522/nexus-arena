import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Routes, Route, useNavigate, useLocation } from 'react-router-dom';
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
import SiteLockdown from './components/SiteLockdown';
import SeasonAccessGate from './components/SeasonAccessGate';
import SeasonStatusBar from './components/SeasonStatusBar';
import SiteLockControl from './components/admin/SiteLockControl';
import MarketAdmin from './components/admin/MarketControl';
// layout
import Navbar from './components/layout/Navbar';
import Footer from './components/layout/Footer';
import BackgroundFX from './components/fx/BackgroundFX';
import ScrollProgress from './components/fx/ScrollProgress';
import RouteWatermark from './components/fx/RouteWatermark';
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
  if (!showMessage || !user) return null;
  return (
    <div className="fixed inset-0 z-[9999] grid place-items-center bg-[#03050b]/92 p-4">
      <div className="glass-strong w-full max-w-md rounded-2xl border border-red-500/35 p-8 text-center">
        <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-red-500/15">
          <AlertTriangle className="h-7 w-7 text-red-400" />
        </div>
        <h2 className="font-display text-xl font-bold text-white">حساب شما حذف شده است</h2>
        <p className="mt-2 text-sm text-slate-400">این حساب توسط ادمین حذف شده و دیگر قابل دسترسی نیست.</p>
        <p className="mt-4 text-xs text-slate-500">در حال انتقال به صفحه ورود...</p>
      </div>
    </div>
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
    <div className="fixed inset-0 z-[9998] grid place-items-center bg-[#03050b]/92 p-4">
      <div className="glass-strong w-full max-w-md rounded-2xl border border-red-500/35 p-8 text-center">
        <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-red-500/15">
          <ShieldX className="h-7 w-7 text-red-400" />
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
      </div>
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
    <button
      type="button"
      onClick={() => navigate('/worldmap')}
      title="نقشه جهان"
      aria-label="نقشه جهان"
      className="nx-fab fixed bottom-24 right-4 z-[60] h-11 w-11"
    >
      <MapIcon size={19} />
    </button>
  );
}

function RouteLoader() {
  return (
    <div className="grid min-h-[60vh] place-items-center">
      <div className="flex flex-col items-center gap-4">
        <div className="relative grid h-14 w-14 place-items-center">
          <span className="absolute inset-0 animate-spin rounded-full border-2 border-cyan-400/15 border-t-cyan-300" />
          <span className="font-display text-sm font-black text-cyan-200">N</span>
        </div>
        <p className="font-display text-[10px] tracking-[0.3em] text-slate-400">در حال بارگذاری آرنا</p>
      </div>
    </div>
  );
}

function AppRoutes() {
  const location = useLocation();
  return (
    <Suspense fallback={<RouteLoader />}>
      <div key={location.pathname} className="nx-page-enter min-h-full">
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
      </div>
    </Suspense>
  );
}

export default function App() {
  const location = useLocation();
  const isAuthPage = location.pathname === '/login' || location.pathname === '/register';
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
      <BackgroundFX />
      <RouteWatermark />
      <SystemHUD />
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
