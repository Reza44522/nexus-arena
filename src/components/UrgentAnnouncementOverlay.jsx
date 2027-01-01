/* ═══════════════════════════════════════════════════════════════════════
   NEXUS ARENA — اعلان بسیار فوری سراسری (غیرقابل بستن)
   • اعلان‌های فعالِ جدول urgent_announcements را در هر جای سایت نشان می‌دهد.
   • تا وقتی ادمین آن را غیرفعال نکند یا زمان اعتبارش تمام نشود باقی می‌ماند.
   • با Realtime + polling جایگزین هم‌زمان می‌شود (بدون نیاز به رفرش).
   • هیچ کلیک/تعاملی را نمی‌بلعد (pointer-events-none) مگر خودِ بنر.
   ═══════════════════════════════════════════════════════════════════════ */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Siren, TriangleAlert, Megaphone, Radio, Timer } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { cn } from '../utils/cn';

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const fa = (v) => String(v ?? '').replace(/\d/g, (d) => FA_DIGITS[Number(d)]);

const LEVELS = {
  critical: {
    label: 'بحرانی',
    badge: 'border-red-400/80 bg-red-500/25 text-red-50',
    card: 'border-red-500/80 bg-gradient-to-br from-[#3a070b]/97 via-[#1a0406]/97 to-[#2a0508]/97',
    glow: 'shadow-[0_0_45px_rgba(239,68,68,0.55),0_0_120px_rgba(239,68,68,0.25)]',
    title: 'text-red-50',
    body: 'text-red-100/90',
    icon: 'text-red-300',
    bar: 'from-red-500 via-rose-400 to-red-500',
    frame: 'border-red-500/80',
    Icon: Siren,
  },
  warning: {
    label: 'هشدار مهم',
    badge: 'border-amber-400/80 bg-amber-400/25 text-amber-50',
    card: 'border-amber-400/80 bg-gradient-to-br from-[#3a2607]/97 via-[#1a1203]/97 to-[#2a1c05]/97',
    glow: 'shadow-[0_0_45px_rgba(251,191,36,0.5),0_0_120px_rgba(251,191,36,0.22)]',
    title: 'text-amber-50',
    body: 'text-amber-100/90',
    icon: 'text-amber-300',
    bar: 'from-amber-400 via-yellow-300 to-amber-400',
    frame: 'border-amber-400/80',
    Icon: TriangleAlert,
  },
  info: {
    label: 'اطلاعیهٔ فوری',
    badge: 'border-cyan-400/80 bg-cyan-400/25 text-cyan-50',
    card: 'border-cyan-400/80 bg-gradient-to-br from-[#062a36]/97 via-[#03141a]/97 to-[#05202a]/97',
    glow: 'shadow-[0_0_45px_rgba(34,211,238,0.5),0_0_120px_rgba(34,211,238,0.22)]',
    title: 'text-cyan-50',
    body: 'text-cyan-100/90',
    icon: 'text-cyan-300',
    bar: 'from-cyan-400 via-sky-300 to-cyan-400',
    frame: 'border-cyan-400/80',
    Icon: Megaphone,
  },
};

function fmtRemaining(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const parts = [];
  if (d) parts.push(`${fa(d)} روز`);
  if (h || d) parts.push(`${fa(h)} ساعت`);
  if (m || h || d) parts.push(`${fa(m)} دقیقه`);
  if (!d && !h) parts.push(`${fa(s)} ثانیه`);
  return parts.join(' و ');
}

function fmtWhen(iso) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
  } catch {
    return '';
  }
}

export default function UrgentAnnouncementOverlay() {
  const { user, profile } = useAuth();
  // 🛡 اعلان بسیار فوری برای خودِ ادمین نمایش داده نمی‌شود (فقط بازیکنان آن را می‌بینند)
  const isAdmin = profile?.role === 'admin';
  const profileReady = Boolean(profile);
  const [rows, setRows] = useState([]);
  const [now, setNow] = useState(() => Date.now());
  const aliveRef = useRef(true);
  const loadedOnceRef = useRef(false);

  const load = useCallback(async () => {
    if (!user?.id || !profileReady || isAdmin) {
      if (aliveRef.current) setRows([]);
      return;
    }
    try {
      const { data, error } = await supabase
        .from('urgent_announcements')
        .select('id,title,message,level,active,sender_name,created_at,expires_at')
        .eq('active', true)
        .order('created_at', { ascending: false })
        .limit(5);
      if (error) return; // جدول هنوز نصب نشده یا دسترسی نیست → بی‌صدا
      if (!aliveRef.current) return;
      loadedOnceRef.current = true;
      setRows(Array.isArray(data) ? data : []);
    } catch { /* ignore */ }
  }, [user?.id, profileReady, isAdmin]);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  useEffect(() => {
    if (!user?.id || !profileReady || isAdmin) { setRows([]); return undefined; }
    load();
    // polling جایگزین در صورت غیرفعال بودن Realtime
    const poll = setInterval(load, 20000);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);

    let ch = null;
    try {
      ch = supabase
        .channel('nx-urgent-announcements')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'urgent_announcements' }, () => { load(); })
        .subscribe();
    } catch { /* realtime اختیاری است */ }

    return () => {
      clearInterval(poll);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      if (ch) { try { supabase.removeChannel(ch); } catch { /* ignore */ } }
    };
  }, [user?.id, profileReady, isAdmin, load]);

  const active = useMemo(() => {
    return (rows || [])
      .filter((r) => r && r.active !== false)
      .filter((r) => !r.expires_at || new Date(r.expires_at).getTime() > now)
      .slice(0, 2);
  }, [rows, now]);

  const hasActive = active.length > 0;

  // تیک زمان فقط وقتی اعلانی فعال است
  useEffect(() => {
    if (!hasActive) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [hasActive]);

  const top = active[0];
  const topLevel = LEVELS[top?.level] || LEVELS.critical;

  // تا وقتی نقش کاربر مشخص نشده یا کاربر ادمین است، هیچ بنری (حتی لحظه‌ای) رندر نمی‌شود
  if (!user?.id || !profileReady || isAdmin) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[17000] flex select-none flex-col items-center justify-end" dir="rtl" aria-live="assertive">
      {/* کادر هشدار سراسری (بدون بلوک کردن صفحه) */}
      <AnimatePresence>
        {hasActive && (
          <motion.div
            key={`frame-${top?.id}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: [0.55, 1, 0.55] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
            className={cn('pointer-events-none absolute inset-0 border-[3px]', topLevel.frame)}
            style={{ boxShadow: 'inset 0 0 90px rgba(239,68,68,0.18)' }}
          />
        )}
      </AnimatePresence>

      {/* بنر پایین صفحه — منوی بالا را نمی‌پوشاند و هیچ کلیکی را هم نمی‌گیرد (pointer-events-none) */}
      <div className="pointer-events-none relative flex w-full max-w-2xl flex-col items-stretch gap-2 px-2 pb-2 sm:px-4 sm:pb-3" style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}>
        <AnimatePresence initial={false}>
          {active.map((a, idx) => {
            const lv = LEVELS[a.level] || LEVELS.critical;
            const Icon = lv.Icon;
            const expMs = a.expires_at ? new Date(a.expires_at).getTime() - now : null;
            return (
              <motion.div
                key={a.id}
                layout
                initial={{ opacity: 0, y: 40, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 24, scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                className="pointer-events-none relative overflow-hidden rounded-xl"
              >
                {/* نوار انیمیشنی بالای کارت */}
                <div className={cn('h-1 w-full bg-gradient-to-r bg-[length:200%_100%] animate-[nxUrgentBar_2.2s_linear_infinite]', lv.bar)} />
                <div className={cn('relative max-h-[38vh] overflow-hidden border-2 backdrop-blur-xl', lv.card, lv.glow)}>
                  {/* افکت اسکن خطی */}
                  <motion.div
                    aria-hidden
                    className="pointer-events-none absolute inset-0"
                    initial={{ x: '-120%' }}
                    animate={{ x: '120%' }}
                    transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
                    style={{ background: 'linear-gradient(105deg, transparent 35%, rgba(255,255,255,0.12) 50%, transparent 65%)' }}
                  />
                  <div className="relative flex items-start gap-3 p-3 sm:p-4">
                    <motion.div
                      animate={{ scale: [1, 1.12, 1], rotate: [0, -4, 4, 0] }}
                      transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
                      className={cn('mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-full border bg-black/40', lv.badge)}
                    >
                      <Icon size={20} className={lv.icon} />
                    </motion.div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={cn('inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[9px] font-black tracking-wide', lv.badge)}>
                          <span className="relative flex h-1.5 w-1.5">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-70" />
                            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-current" />
                          </span>
                          {lv.label}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[9px] font-bold text-white/60">
                          <Radio size={10} /> اعلان بسیار فوری مدیریت
                        </span>
                        {idx === 0 && active.length > 1 && (
                          <span className="rounded-md border border-white/15 bg-black/30 px-1.5 py-0.5 text-[8px] text-white/60">
                            +{fa(active.length - 1)} اعلان دیگر
                          </span>
                        )}
                      </div>

                      <p className={cn('mt-1.5 text-sm font-black leading-6 sm:text-base', lv.title)}>{a.title || 'اعلان فوری'}</p>
                      <p className={cn('mt-1 whitespace-pre-line text-[11px] leading-6 sm:text-xs', lv.body)}>{a.message}</p>

                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[9px] text-white/65">
                        {a.sender_name && <span>✍️ {a.sender_name}</span>}
                        {a.created_at && <span>🕒 {fmtWhen(a.created_at)}</span>}
                        {expMs != null && expMs > 0 && (
                          <span className={cn('inline-flex items-center gap-1 font-black', lv.icon)}>
                            <Timer size={10} /> باقی‌مانده: {fmtRemaining(expMs)}
                          </span>
                        )}
                        {expMs == null && <span className="font-black text-white/70">⏳ این اعلان تا اعلام پایان از طرف مدیریت باقی می‌ماند</span>}
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
