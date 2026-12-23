import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Crown, MapPin, Globe, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { toFa } from '../data/countries';

const HomeWorldMapCanvas = lazy(() => import('./HomeWorldMapCanvas'));

/* ─────────── HomeWorldMap — پوستهٔ سبک + بارگذاری تنبل Leaflet/topojson ───────────
   فقط وقتی نقشه به دید کاربر می‌رسد، چانک نقشه و داده‌ها بارگذاری می‌شوند.
──────────────────────────────────────────────────────────────────── */
export default function HomeWorldMap() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const wrapRef = useRef(null);
  const [mounted, setMounted] = useState(false);
  const [claimedCount, setClaimedCount] = useState(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || mounted) return undefined;
    if (typeof IntersectionObserver === 'undefined') { setMounted(true); return undefined; }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setMounted(true);
          io.disconnect();
        }
      },
      { rootMargin: '240px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [mounted]);

  return (
    <section className="mt-14">
      {/* تیتر */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="nx-chip">
            <span className="h-1.5 w-1.5 rounded-full bg-cyan-300" />
            نقشه تصرف جهانی
          </span>
          <h2 className="mt-3 font-display text-2xl font-black text-white sm:text-3xl">
            نقشه <span className="text-gradient">جهان آرنا</span>
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-7 text-slate-400">
            کشورهای انتخاب‌شده توسط فرماندهان — قرمز یعنی تصرف‌شده، فیروزه‌ای یعنی منتظر تو!
          </p>
        </div>
        {claimedCount != null && (
          <span className="inline-flex items-center gap-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.07] px-3.5 py-2 text-xs font-bold text-amber-200">
            <Crown size={14} /> {toFa(claimedCount)} کشور تصرف‌شده
          </span>
        )}
      </div>

      {/* نقشه (lazy) */}
      <div ref={wrapRef} className="relative">
        {mounted ? (
          <Suspense
            fallback={
              <div className="grid h-[56vh] min-h-[320px] place-items-center rounded-2xl border border-white/[0.07] bg-[#070b14]">
                <div className="flex flex-col items-center gap-3 text-slate-400">
                  <Loader2 size={22} className="animate-spin text-cyan-300" />
                  <span className="text-xs font-bold">در حال آماده‌سازی نقشه ماهواره‌ای…</span>
                </div>
              </div>
            }
          >
            <HomeWorldMapCanvas onClaimedCount={setClaimedCount} />
          </Suspense>
        ) : (
          <button
            type="button"
            onClick={() => setMounted(true)}
            className="group relative flex h-[56vh] min-h-[320px] w-full flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl border border-white/[0.07] bg-[radial-gradient(700px_300px_at_50%_0%,rgba(56,189,248,0.10),transparent_70%),#070b14] text-center"
          >
            <span className="grid h-14 w-14 place-items-center rounded-2xl border border-cyan-300/20 bg-cyan-400/10 text-cyan-200 transition-transform group-hover:scale-105">
              <Globe size={26} />
            </span>
            <span className="font-display text-sm font-black text-white">نمایش نقشه تصرف جهانی</span>
            <span className="text-xs text-slate-400">برای صرفه‌جویی در مصرف داده، نقشه فقط هنگام دیدن بارگذاری می‌شود</span>
          </button>
        )}
      </div>

      {/* CTA — ادمین کشور نمی‌سازد */}
      {!isAdmin && (
        <div className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={() => navigate('/claim')}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-indigo-500 px-6 py-3 text-sm font-black text-slate-950 shadow-[0_14px_36px_-18px_rgba(56,189,248,0.9)] transition hover:brightness-110 active:scale-[0.985]"
          >
            <MapPin size={15} /> کشور خودت را تصرف کن
          </button>
        </div>
      )}
    </section>
  );
}
