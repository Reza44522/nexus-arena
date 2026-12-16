import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Bell, X, CheckCheck, AlertTriangle, Trophy, Info, MessageSquare, Megaphone, Check } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { cn } from '../../utils/cn';

/* آیکون و رنگ بر اساس نوع اعلان */
const TYPE_META = {
  warning: { icon: AlertTriangle, color: 'text-red-400', bg: 'bg-red-500/15', glow: 'shadow-[0_0_14px_rgba(248,113,113,0.25)]' },
  achievement: { icon: Trophy, color: 'text-amber-400', bg: 'bg-amber-500/15', glow: 'shadow-[0_0_14px_rgba(251,191,36,0.25)]' },
  system: { icon: Info, color: 'text-cyan-400', bg: 'bg-cyan-500/15', glow: 'shadow-[0_0_14px_rgba(34,211,238,0.25)]' },
  private: { icon: MessageSquare, color: 'text-fuchsia-400', bg: 'bg-fuchsia-500/15', glow: 'shadow-[0_0_14px_rgba(232,121,249,0.25)]' },
  public: { icon: Megaphone, color: 'text-slate-300', bg: 'bg-white/10', glow: '' },
};

const toFa = (n) => String(n ?? 0).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);

/* فرمت زمان نسبی فارسی */
function timeAgo(dateStr) {
  if (!dateStr) return '';
  const diff = Date.now() - new Date(dateStr).getTime();
  if (!Number.isFinite(diff)) return '';
  const mins = Math.floor(Math.max(0, diff) / 60000);
  if (mins < 1) return 'همین الان';
  if (mins < 60) return `${toFa(mins)} دقیقه پیش`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${toFa(hours)} ساعت پیش`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${toFa(days)} روز پیش`;
  try { return new Date(dateStr).toLocaleDateString('fa-IR'); } catch { return ''; }
}

const isDupError = (err) => !!err && (err.code === '23505' || /duplicate key|already exists/i.test(err.message || ''));

/* ─────────── NotificationBell — NEXUS UI v11 ───────────
   ✅ وضعیت خوانده‌شدن روی جدول notification_reads (برای اعلان شخصی و همگانی)
   ✅ منوی شیشه‌ای با Portal → هرگز از کادر/صفحه بیرون نمی‌زند
   ✅ «خواندن همه» + کلیک روی هر اعلان برای خوانده‌شدن همان اعلان
   ✅ Realtime + همگام‌سازی با NotificationPopup
─────────────────────────────────────────────────────── */
export default function NotificationBell() {
  const { user } = useAuth();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [readIds, setReadIds] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [pos, setPos] = useState({ top: 72, left: 12, width: 352 });
  const btnRef = useRef(null);
  const panelRef = useRef(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const load = useCallback(async (showLoader = false) => {
    if (!user?.id) return;
    if (showLoader && mountedRef.current) setLoading(true);
    const [nRes, rRes] = await Promise.all([
      supabase
        .from('notifications')
        .select('*')
        .or(`user_id.eq.${user.id},user_id.is.null`)
        .order('created_at', { ascending: false })
        .limit(40),
      supabase
        .from('notification_reads')
        .select('notification_id')
        .eq('user_id', user.id),
    ]);
    if (!mountedRef.current) return;
    if (!nRes.error) setItems(nRes.data || []);
    if (!rRes.error) setReadIds(new Set((rRes.data || []).map((r) => r.notification_id)));
    if (mountedRef.current) setLoading(false);
  }, [user?.id]);

  /* بارگذاری اولیه + Realtime + همگام‌سازی */
  useEffect(() => {
    if (!user?.id) { setItems([]); setReadIds(new Set()); setLoading(false); return undefined; }
    load(true);

    const channel = supabase
      .channel('notif-bell-' + user.id + '-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, (payload) => {
        const n = payload?.new;
        if (!n) return;
        if (n.user_id !== null && n.user_id !== user.id) return;
        setItems((prev) => [n, ...prev.filter((x) => x.id !== n.id)].slice(0, 40));
      })
      .subscribe();

    const onSync = (e) => {
      if (e?.detail?.source === 'bell') return;
      const ids = e?.detail?.ids;
      if (Array.isArray(ids) && ids.length) {
        setReadIds((prev) => {
          const next = new Set(prev);
          ids.forEach((id) => next.add(id));
          return next;
        });
      }
      load(false);
    };
    window.addEventListener('nexus-notifs-changed', onSync);

    // پشتیبان: اگر Realtime قطع بود، هر ۲۵ ثانیه تازه‌سازی بی‌صدا
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') load(false);
    }, 25000);

    return () => {
      supabase.removeChannel(channel);
      window.removeEventListener('nexus-notifs-changed', onSync);
      clearInterval(poll);
    };
  }, [user?.id, load]);

  /* بستن در تغییر مسیر */
  useEffect(() => { setOpen(false); }, [location.pathname]);

  /* موقعیت منو (Portal) — همیشه داخل کادر صفحه */
  const updatePos = useCallback(() => {
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const width = Math.min(360, vw - 24);
    const left = Math.max(12, Math.min(r.left, vw - width - 12));
    const top = Math.max(12, Math.min(r.bottom + 10, window.innerHeight - 120));
    setPos({ top, left, width });
  }, []);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      updatePos();
      load(false);
    }
  };

  /* بستن با کلیک بیرون / Escape / اسکرول */
  useEffect(() => {
    if (!open) return undefined;
    updatePos();
    const onDown = (e) => {
      if (btnRef.current?.contains(e.target)) return;
      if (panelRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    const onScroll = () => setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, updatePos]);

  const isRead = useCallback((n) => readIds.has(n.id) || n.read === true, [readIds]);
  const unreadItems = items.filter((n) => !isRead(n));
  const unreadCount = unreadItems.length;

  const persistRead = useCallback(async (list) => {
    if (!user?.id || !list.length) return;
    const rows = list.map((n) => ({ notification_id: n.id, user_id: user.id }));
    const results = await Promise.all(rows.map((row) => supabase.from('notification_reads').insert(row)));
    results.forEach((r) => {
      if (r.error && !isDupError(r.error)) console.warn('[bell] ثبت خوانده‌شدن:', r.error.message);
    });
    // سازگاری با ستون قدیمی read برای اعلان‌های شخصی
    const ownIds = list.filter((n) => n.user_id === user.id).map((n) => n.id);
    if (ownIds.length) {
      supabase.from('notifications').update({ read: true }).in('id', ownIds).eq('user_id', user.id)
        .then(() => {}, () => {});
    }
  }, [user?.id]);

  /* خواندن یک اعلان */
  const markRead = async (n) => {
    if (!user?.id || isRead(n)) return;
    setReadIds((prev) => new Set(prev).add(n.id));
    await persistRead([n]);
    window.dispatchEvent(new CustomEvent('nexus-notifs-changed', { detail: { source: 'bell' } }));
  };

  /* خواندن همه */
  const markAllRead = async () => {
    if (!user?.id || !unreadItems.length) return;
    const targets = [...unreadItems];
    setReadIds((prev) => {
      const next = new Set(prev);
      targets.forEach((n) => next.add(n.id));
      return next;
    });
    await persistRead(targets);
    window.dispatchEvent(new CustomEvent('nexus-notifs-changed', { detail: { source: 'bell' } }));
  };

  if (!user) return null;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        className={cn(
          'relative grid h-10 w-10 shrink-0 place-items-center rounded-xl border transition-all',
          open
            ? 'border-cyan-300/60 bg-cyan-400/15 text-cyan-200 shadow-[0_0_18px_-4px_rgba(34,211,238,0.7)]'
            : unreadCount > 0
              ? 'border-cyan-400/40 bg-cyan-400/10 text-cyan-300 shadow-[0_0_16px_-6px_rgba(34,211,238,0.8)] hover:bg-cyan-400/15'
              : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
        )}
        title="اعلان‌ها"
        aria-label={`اعلان‌ها${unreadCount > 0 ? ` — ${toFa(unreadCount)} خوانده‌نشده` : ''}`}
        aria-expanded={open}
      >
        <Bell size={18} />
        {unreadCount > 0 && (
          <span className="absolute -right-1.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-gradient-to-r from-red-500 to-rose-500 px-1 font-display text-[10px] font-black leading-none text-white shadow-[0_0_10px_rgba(239,68,68,0.8)]">
            {unreadCount > 99 ? '۹۹+' : toFa(unreadCount)}
          </span>
        )}
      </button>

      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {open && (
            <>
              <motion.div
                key="bell-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-[990] bg-black/25"
                onClick={() => setOpen(false)}
              />
              <motion.div
                key="bell-panel"
                ref={panelRef}
                dir="rtl"
                initial={{ opacity: 0, y: -8, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.97 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width }}
                className="z-[1000] overflow-hidden rounded-2xl border border-cyan-300/30 bg-[#060a16]/97 shadow-[0_28px_80px_-20px_rgba(0,0,0,0.95),0_0_46px_-22px_rgba(34,211,238,0.65)] backdrop-blur-2xl"
              >
                {/* درخشش بالای پنل */}
                <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/70 to-transparent" />

                {/* هدر */}
                <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <Bell size={15} className="shrink-0 text-cyan-300" />
                    <h3 className="font-display text-sm font-black text-white">اعلان‌ها</h3>
                    {unreadCount > 0 ? (
                      <span className="shrink-0 rounded-md border border-cyan-400/30 bg-cyan-400/10 px-1.5 py-0.5 text-[10px] font-bold text-cyan-300">
                        {toFa(unreadCount)} جدید
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-md border border-emerald-400/25 bg-emerald-400/10 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                        همه خوانده شد
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/5 text-slate-400 transition hover:bg-white/10 hover:text-white"
                    title="بستن"
                    aria-label="بستن اعلان‌ها"
                  >
                    <X size={15} />
                  </button>
                </div>

                {/* نوار اقدام «خواندن همه» */}
                <div className="flex items-center justify-between gap-2 border-b border-white/5 bg-white/[0.025] px-4 py-2">
                  <span className="text-[10px] text-slate-400">
                    {unreadCount > 0 ? 'روی هر اعلان بزن تا خوانده شود' : 'اعلان جدیدی نداری'}
                  </span>
                  <button
                    type="button"
                    onClick={markAllRead}
                    disabled={unreadCount === 0}
                    className={cn(
                      'flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-black transition',
                      unreadCount > 0
                        ? 'border-cyan-400/50 bg-cyan-400/15 text-cyan-200 hover:bg-cyan-400/25 shadow-[0_0_14px_-6px_rgba(34,211,238,0.9)]'
                        : 'cursor-default border-white/5 bg-white/[0.03] text-slate-600'
                    )}
                  >
                    <CheckCheck size={13} />
                    خواندن همه
                  </button>
                </div>

                {/* لیست */}
                <div className="chat-scroll max-h-[min(420px,60vh)] overflow-y-auto">
                  {loading ? (
                    <div className="space-y-2 p-4">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="skeleton h-16 w-full" />
                      ))}
                    </div>
                  ) : items.length === 0 ? (
                    <div className="p-8 text-center">
                      <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl border border-white/10 bg-white/5">
                        <Bell size={26} className="text-slate-600" />
                      </div>
                      <p className="text-sm font-bold text-slate-300">هیچ اعلانی نداری</p>
                      <p className="mt-1 text-[11px] text-slate-500">اعلان‌های جدید همین‌جا نمایش داده می‌شوند</p>
                    </div>
                  ) : (
                    items.map((n, i) => {
                      const meta = TYPE_META[n.type] || TYPE_META.public;
                      const Icon = meta.icon;
                      const read = isRead(n);
                      return (
                        <motion.button
                          key={n.id}
                          type="button"
                          initial={{ opacity: 0, x: -8 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: Math.min(i, 10) * 0.025 }}
                          onClick={() => markRead(n)}
                          className={cn(
                            'flex w-full items-start gap-3 border-b border-white/5 px-4 py-3 text-right transition',
                            read ? 'bg-transparent opacity-60 hover:bg-white/[0.03] hover:opacity-80' : 'bg-cyan-400/[0.045] hover:bg-cyan-400/10'
                          )}
                          title={read ? 'خوانده شده' : 'کلیک کن تا خوانده شود'}
                        >
                          <div className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-xl', meta.bg, meta.glow)}>
                            <Icon size={15} className={meta.color} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className={cn('truncate text-sm', read ? 'font-bold text-slate-300' : 'font-black text-white')}>
                              {n.title || 'اعلان'}
                            </p>
                            {(n.message || n.body) && (
                              <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-slate-400">{n.message || n.body}</p>
                            )}
                            <p className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-500">
                              <span>{timeAgo(n.created_at)}</span>
                              {n.sender_name ? <span>• {n.sender_name}</span> : null}
                            </p>
                          </div>
                          {read ? (
                            <span className="mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full border border-emerald-400/25 bg-emerald-400/10 text-emerald-300">
                              <Check size={11} />
                            </span>
                          ) : (
                            <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.9)]" />
                          )}
                        </motion.button>
                      );
                    })
                  )}
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}
