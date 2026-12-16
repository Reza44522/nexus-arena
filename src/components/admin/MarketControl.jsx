import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Crown, Flame, RefreshCw, RotateCcw, ShieldAlert, Snowflake,
  TrendingDown, TrendingUp, Minus, Unlock, Lock, Power, Gauge,
  Activity, Search, Layers
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { toFa, fmtNum } from '../../data/countries';
import { cn } from '../../utils/cn';

const n = (v) => Number(v || 0);
const CLIP = '[clip-path:polygon(0_0,calc(100%-14px)_0,100%_14px,100%_100%,14px_100%,0_calc(100%-14px))]';

/* ستون‌هایی که نباید مستقیم ویرایش شوند (کلید، وضعیت بازار و زمان‌ها) */
const isEditableSetting = (key, value) => {
  if (['id', 'market_open', 'closed_reason'].includes(key)) return false;
  if (key.endsWith('_at') || key.endsWith('_by')) return false;
  if (value === null) return true;
  return ['string', 'number', 'boolean'].includes(typeof value);
};

const pickEditable = (obj) =>
  Object.fromEntries(Object.entries(obj || {}).filter(([k, v]) => isEditableSetting(k, v)));

/* خطاهایی که یعنی تابع دیتابیس بدون WHERE/موجود نیست → از مسیر جایگزین مستقیم استفاده می‌کنیم */
const isRpcBlockedError = (err) =>
  /requires a WHERE clause|could not find the function|does not exist|schema cache/i.test(err?.message || '');

export default function MarketAdmin({ embedded = false }) {
  const [resources, setResources] = useState([]);
  const [settings, setSettings] = useState(null);
  const [settingsDraft, setSettingsDraft] = useState({});
  const settingsDirtyRef = useRef(false);
  const reasonDirtyRef = useRef(false);
  const [openId, setOpenId] = useState(null);
  const [price, setPrice] = useState(0);
  const [trend, setTrend] = useState(0);
  const [vol, setVol] = useState(0.02);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [mOpen, setMOpen] = useState(true);
  const [reason, setReason] = useState('');
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    const { data } = await supabase.from('resources').select('*').order('symbol');
    if (data) setResources(data);
    const { data: ms } = await supabase.from('market_settings').select('*').eq('id', 1).maybeSingle();
    if (ms) {
      setSettings(ms);
      setMOpen(ms.market_open !== false);
      if (!reasonDirtyRef.current) setReason(ms.closed_reason || '');
      if (!settingsDirtyRef.current) setSettingsDraft(pickEditable(ms));
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  const notify = (msg, ok = true) => { setToast({ msg, ok }); setTimeout(() => setToast(null), 3200); };

  const friendlyError = (err) => {
    const msg = err?.message || '';
    if (/requires a WHERE clause/i.test(msg)) {
      return 'تابع مدیریت بازار در دیتابیس بدون WHERE تعریف شده؛ فایل supabase/08_market_admin_fix.sql را اجرا کن.';
    }
    if (err?.code === 'PGRST116' || /multiple \(or no\) rows|0 rows/i.test(msg)) {
      return 'ادمین اجازهٔ ویرایش مستقیم این جدول را ندارد (RLS)؛ فایل supabase/08_market_admin_fix.sql را اجرا کن.';
    }
    return msg;
  };

  const directUpdateResource = (id, patch) =>
    supabase.from('resources').update(patch).eq('id', id).select('id').single();

  const callWithFallback = async (fn, args, fallback) => {
    const res = await supabase.rpc(fn, args);
    if (res.error && isRpcBlockedError(res.error)) {
      try { return await fallback(); } catch (e) { return { data: null, error: e }; }
    }
    return res;
  };

  const pumpOne = (r, percent) => callWithFallback(
    'admin_pump_dump',
    { p_resource_id: r.id, p_percent: percent },
    () => {
      const cur = n(r.current_price) || n(r.base_price) || 1;
      const next = Math.max(0.01, cur * (1 + percent / 100));
      return directUpdateResource(r.id, {
        current_price: Number(next.toFixed(4)),
        trend: percent > 0 ? 1 : -1,
      });
    }
  );

  const freezeOne = (r, frozen) => callWithFallback(
    'admin_freeze_resource',
    { p_resource_id: r.id, p_frozen: frozen },
    () => directUpdateResource(r.id, { frozen })
  );

  const resetOne = (r) => callWithFallback(
    'admin_reset_resource',
    { p_resource_id: r.id },
    () => {
      const base = n(r.base_price) || n(r.open_price) || n(r.current_price) || 1;
      return directUpdateResource(r.id, {
        current_price: base,
        open_price: base,
        trend: 0,
        frozen: false,
      });
    }
  );

  const setPriceOne = (r) => callWithFallback(
    'admin_set_resource_price',
    { p_resource_id: r.id, p_price: price, p_trend: trend, p_volatility: vol },
    () => directUpdateResource(r.id, {
      current_price: n(price) || n(r.current_price),
      trend: n(trend),
      volatility: Number(vol) || 0.02,
    })
  );

  /* 🔴🟢 باز/بستن بازار: اولویت با UPDATE مستقیم و امن (همیشه WHERE دارد) و بعد RPC قدیمی */
  const changeMarketOpen = async (nextOpen) => {
    setBusy(true);
    const nextReason = nextOpen ? '' : reason.trim();
    const id = settings?.id ?? 1;
    const direct = await supabase
      .from('market_settings')
      .update({ market_open: nextOpen, closed_reason: nextReason })
      .eq('id', id)
      .select('*')
      .single();
    let res = { data: direct.data ? { ok: true, row: direct.data } : null, error: direct.error };
    if (res.error) {
      const rpc = await supabase.rpc('admin_set_market_open', { p_open: nextOpen, p_reason: nextReason });
      if (!rpc.error && rpc.data?.ok !== false) res = rpc;
    }
    setBusy(false);
    if (res.error) { notify('❌ ' + friendlyError(res.error), false); return; }
    if (res.data?.ok === false) { notify('❌ ' + (res.data.error || 'عملیات انجام نشد'), false); return; }
    reasonDirtyRef.current = false;
    setMOpen(nextOpen);
    setReason(nextReason);
    notify(nextOpen ? '✅ بازار باز شد — معاملات فعال شد' : '✅ بازار بسته شد — قیمت‌ها و معاملات قفل شد');
    load();
  };

  const runTick = async () => {
    setBusy(true);
    let res = await supabase.rpc('market_tick');
    if (res.error && isRpcBlockedError(res.error)) {
      const fb = await supabase.rpc('update_resource_prices');
      if (!fb.error) res = fb;
    }
    setBusy(false);
    if (res.error) notify('❌ ' + friendlyError(res.error), false);
    else if (res.data?.ok === false) notify('❌ ' + res.data.error, false);
    else notify('✅ نبض بازار اجرا شد');
    load();
  };

  const applyAction = async (label, promise) => {
    setBusy(true);
    const { data, error } = await promise;
    setBusy(false);
    if (error) notify('❌ ' + friendlyError(error), false);
    else if (data?.ok === false) notify('❌ ' + (data.error || 'عملیات انجام نشد'), false);
    else notify(label);
    load();
  };

  const runBulk = async (label, fn) => {
    if (!resources.length) return;
    if (!window.confirm(`${label} برای ${toFa(resources.length)} منبع اعمال شود؟`)) return;
    setBusy(true);
    let ok = 0;
    let fail = 0;
    let lastErr = null;
    for (const r of resources) {
      const { data, error } = await fn(r);
      if (error || data?.ok === false) { fail += 1; lastErr = error || { message: data?.error }; }
      else ok += 1;
    }
    setBusy(false);
    notify(fail ? `⚠ ${toFa(ok)} موفق / ${toFa(fail)} ناموفق${lastErr ? ' — ' + friendlyError(lastErr) : ''}` : `✅ ${toFa(ok)} منبع به‌روزرسانی شد`, !fail);
    load();
  };

  const edit = (r) => {
    setOpenId(r.id);
    setPrice(n(r.current_price));
    setTrend(n(r.trend));
    setVol(n(r.volatility) || 0.02);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return resources;
    return resources.filter((r) =>
      `${r.name_fa || ''} ${r.symbol || ''}`.toLowerCase().includes(q)
    );
  }, [resources, query]);

  const stats = useMemo(() => {
    let up = 0, down = 0, frozen = 0;
    resources.forEach((r) => {
      const ch = n(r.current_price) - n(r.open_price);
      if (ch > 0) up += 1;
      else if (ch < 0) down += 1;
      if (r.frozen) frozen += 1;
    });
    return { up, down, frozen };
  }, [resources]);

  const settingEntries = useMemo(() => {
    if (!settings) return [];
    return Object.entries(settings).filter(([k, v]) =>
      !isEditableSetting(k, v) && k !== 'id' &&
      (v === null || ['string', 'number', 'boolean'].includes(typeof v))
    );
  }, [settings]);

  const draftEntries = useMemo(() => Object.entries(settingsDraft), [settingsDraft]);

  const changeSetting = (key, value) => {
    settingsDirtyRef.current = true;
    setSettingsDraft((prev) => ({ ...prev, [key]: value }));
  };

  const saveSettings = async () => {
    if (!settings || !draftEntries.length) return;
    setBusy(true);
    const { error } = await supabase
      .from('market_settings')
      .update(settingsDraft)
      .eq('id', settings.id ?? 1);
    setBusy(false);
    if (error) {
      notify('❌ ' + error.message, false);
      return;
    }
    settingsDirtyRef.current = false;
    notify('✅ تنظیمات بازار ذخیره شد');
    load();
  };

  return (
    <div className={cn('relative mx-auto space-y-5 pb-16', embedded ? 'max-w-none px-0 pt-0' : 'max-w-5xl px-4 pt-24')}>
      {/* هدر */}
      <div className={cn('relative overflow-hidden border border-amber-400/30 bg-amber-400/5 p-5', CLIP)}>
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-300/80 to-transparent" />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 font-display text-2xl font-black text-amber-300">
              <Crown size={22} /> کنترل مرکزی بازار جهانی
            </h1>
            <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-400">
              <ShieldAlert size={12} className="text-red-400" /> منطقه ممنوعه — فقط ادمین (قفل دوتایی: Route + دیتابیس)
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={load} title="تازه‌سازی" className="rounded-lg border border-white/10 bg-white/5 p-2 text-white hover:bg-white/10"><RefreshCw size={14} /></button>
            {!embedded && (
              <Link to="/admin" className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-slate-300 hover:bg-white/10">بازگشت به پنل</Link>
            )}
          </div>
        </div>
      </div>

      {/* آمار لحظه‌ای بازار */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {[
          { icon: Layers, label: 'منابع فعال', value: toFa(resources.length), color: 'text-cyan-300 border-cyan-400/30 bg-cyan-400/5' },
          { icon: TrendingUp, label: 'صعودی', value: toFa(stats.up), color: 'text-emerald-300 border-emerald-400/30 bg-emerald-400/5' },
          { icon: TrendingDown, label: 'نزولی', value: toFa(stats.down), color: 'text-red-300 border-red-400/30 bg-red-400/5' },
          { icon: Snowflake, label: 'فریز شده', value: toFa(stats.frozen), color: 'text-cyan-200 border-cyan-300/30 bg-cyan-300/5' },
        ].map((s) => (
          <div key={s.label} className={cn('border p-3', CLIP, s.color)}>
            <s.icon size={14} className="mb-1" />
            <p className="font-display text-lg font-black tabular-nums text-white">{s.value}</p>
            <p className="text-[9px] opacity-70">{s.label}</p>
          </div>
        ))}
      </div>

      {/* 🔴🟢 کلید باز/بسته کردن بازار */}
      <div className={cn('rounded-xl border-2 p-5', mOpen ? 'border-emerald-400/40 bg-emerald-400/5' : 'border-red-500/50 bg-red-500/10')}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 font-display text-lg font-black text-white">
              <Power size={18} className={mOpen ? 'text-emerald-300' : 'text-red-400'} />
              وضعیت بازار: {mOpen ? <span className="text-emerald-300">باز و زنده</span> : <span className="text-red-300">بسته</span>}
            </p>
            <p className="mt-1 text-[10px] text-slate-400">
              بستن بازار = توقف کامل قیمت‌ها + قفل شدن خرید/فروش برای همه پلیرها
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={reason}
              onChange={(e) => { reasonDirtyRef.current = true; setReason(e.target.value); }}
              placeholder="دلیل بستن (اختیاری)"
              className="w-44 rounded-lg border border-white/10 bg-black/50 px-3 py-2 text-[10px] text-white outline-none focus:border-red-400/50"
            />
            {!mOpen && (
              <button
                onClick={() => changeMarketOpen(false)}
                disabled={busy}
                className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-[10px] font-bold text-slate-300 hover:bg-white/10 disabled:opacity-40"
              >
                ثبت دلیل
              </button>
            )}
            {mOpen ? (
              <button
                onClick={() => changeMarketOpen(false)}
                disabled={busy}
                className="flex items-center gap-1 rounded-lg bg-gradient-to-r from-red-500 to-rose-500 px-4 py-2 text-xs font-black text-slate-950 disabled:opacity-40"
              >
                <Lock size={13} /> بستن بازار
              </button>
            ) : (
              <button
                onClick={() => changeMarketOpen(true)}
                disabled={busy}
                className="flex items-center gap-1 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-400 px-4 py-2 text-xs font-black text-slate-950 disabled:opacity-40"
              >
                <Unlock size={13} /> باز کردن بازار
              </button>
            )}
          </div>
        </div>
      </div>

      {/* فرمان‌های سریع کل بازار */}
      <div className={cn('border border-cyan-400/20 bg-[#070b18]/70 p-4', CLIP)}>
        <p className="mb-3 flex items-center gap-2 font-display text-[10px] font-black uppercase tracking-[0.28em] text-cyan-300">
          <Activity size={12} /> فرمان‌های سریع کل بازار
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            disabled={busy}
            onClick={() => runBulk('پامپ +۵٪ کل بازار', (r) => pumpOne(r, 5))}
            className="flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-400/10 px-3 py-2 text-[10px] font-black text-emerald-300 hover:bg-emerald-400/20 disabled:opacity-40"
          >
            <TrendingUp size={13} /> پامپ +۵٪ همه
          </button>
          <button
            disabled={busy}
            onClick={() => runBulk('اصلاح −۵٪ کل بازار', (r) => pumpOne(r, -5))}
            className="flex items-center gap-1.5 rounded-lg border border-red-400/40 bg-red-400/10 px-3 py-2 text-[10px] font-black text-red-300 hover:bg-red-400/20 disabled:opacity-40"
          >
            <TrendingDown size={13} /> اصلاح −۵٪ همه
          </button>
          <button
            disabled={busy}
            onClick={() => runBulk('فریز کل بازار', (r) => freezeOne(r, true))}
            className="flex items-center gap-1.5 rounded-lg border border-cyan-400/40 bg-cyan-400/10 px-3 py-2 text-[10px] font-black text-cyan-300 hover:bg-cyan-400/20 disabled:opacity-40"
          >
            <Snowflake size={13} /> فریز همه
          </button>
          <button
            disabled={busy}
            onClick={() => runBulk('آزادسازی کل بازار', (r) => freezeOne(r, false))}
            className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-[10px] font-black text-slate-300 hover:bg-white/10 disabled:opacity-40"
          >
            <Unlock size={13} /> آزادسازی همه
          </button>
          <button
            disabled={busy}
            onClick={() => runBulk('ریست قیمت کل بازار', (r) => resetOne(r))}
            className="flex items-center gap-1.5 rounded-lg border border-fuchsia-400/40 bg-fuchsia-400/10 px-3 py-2 text-[10px] font-black text-fuchsia-300 hover:bg-fuchsia-400/20 disabled:opacity-40"
          >
            <RotateCcw size={13} /> ریست همه
          </button>
          <button
            disabled={busy}
            onClick={runTick}
            className="flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-[10px] font-black text-amber-300 hover:bg-amber-400/20 disabled:opacity-40"
          >
            <Gauge size={13} /> اجرای نبض بازار
          </button>
        </div>
        <p className="mt-2 text-[9px] leading-4 text-slate-500">
          فرمان‌های گروهی با تأیید مرورگر اجرا می‌شوند. برای تغییر دقیق هر منبع از «تنظیم دقیق» استفاده کن.
        </p>
      </div>

      {/* تنظیمات موتور بازار — ویرایش مستقیم همه ستون‌های ساده */}
      {draftEntries.length > 0 && (
        <div className={cn('border border-cyan-400/20 bg-[#070b18]/70 p-4', CLIP)}>
          <p className="mb-3 flex items-center gap-2 font-display text-[10px] font-black uppercase tracking-[0.28em] text-cyan-300">
            <Gauge size={12} /> تنظیمات موتور بازار
            <span className="mr-auto font-mono text-[8px] font-normal tracking-normal text-slate-500">
              {toFa(draftEntries.length)} پارامتر
            </span>
          </p>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {draftEntries.map(([k, v]) => (
              <label key={k} className="rounded-lg border border-white/10 bg-black/30 p-2.5">
                <span className="block truncate font-mono text-[9px] uppercase tracking-widest text-slate-500">{k}</span>
                {typeof v === 'boolean' ? (
                  <button
                    type="button"
                    onClick={() => changeSetting(k, !v)}
                    className={cn(
                      'mt-1.5 flex w-full items-center justify-between rounded-md border px-3 py-1.5 text-[10px] font-black transition',
                      v
                        ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300'
                        : 'border-white/15 bg-white/5 text-slate-400'
                    )}
                  >
                    {v ? 'فعال' : 'غیرفعال'}
                    <span className={cn('h-2 w-2 rounded-full', v ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]' : 'bg-slate-600')} />
                  </button>
                ) : (
                  <input
                    type={typeof v === 'number' ? 'number' : 'text'}
                    step="any"
                    value={v ?? ''}
                    onChange={(e) =>
                      changeSetting(k, typeof v === 'number' ? Number(e.target.value) : e.target.value)
                    }
                    className="mt-1.5 w-full rounded-md border border-white/10 bg-black/50 px-2.5 py-1.5 font-mono text-[11px] text-cyan-200 outline-none focus:border-cyan-400/50"
                  />
                )}
              </label>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              onClick={saveSettings}
              disabled={busy}
              className="rounded-lg bg-gradient-to-r from-cyan-400 to-teal-400 px-4 py-2 text-[11px] font-black text-slate-950 disabled:opacity-40"
            >
              {busy ? '⏳ ...' : '💾 ذخیره تنظیمات'}
            </button>
            <p className="text-[9px] leading-4 text-slate-500">
              تغییرات با تأیید شما مستقیماً روی جدول market_settings ذخیره می‌شود. اگر خطای دسترسی (RLS) دیدی،
              سیاست UPDATE این جدول برای ادمین لازم است.
            </p>
          </div>
          {settingEntries.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/5 pt-2">
              {settingEntries.map(([k, v]) => (
                <span key={k} className="rounded border border-white/10 bg-black/30 px-1.5 py-0.5 font-mono text-[8px] text-slate-500">
                  {k}: <span className="text-slate-400">{String(v)}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <AnimatePresence>
        {toast && (
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className={cn('rounded-lg border p-3 text-center text-sm font-bold',
              toast.ok ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : 'border-red-400/40 bg-red-400/10 text-red-300')}>
            {toast.msg}
          </motion.div>
        )}
      </AnimatePresence>

      {/* جستجو در منابع */}
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="جستجوی منبع یا نماد..."
          className="w-full rounded-lg border border-white/10 bg-black/40 py-2.5 pr-9 pl-3 text-xs text-white outline-none focus:border-cyan-400/50"
        />
      </div>

      {/* لیست منابع */}
      <div className="space-y-3">
        {filtered.map((r) => {
          const ch = ((n(r.current_price) - n(r.open_price)) / (n(r.open_price) || 1)) * 100;
          const open = openId === r.id;
          return (
            <div key={r.id} className={cn('rounded-xl border p-4 transition-all', open ? 'border-amber-400/50 bg-amber-400/5' : 'border-white/10 bg-white/[0.03]')}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="text-2xl">{r.icon}</span>
                  <div>
                    <p className="font-display text-sm font-black text-white">{r.name_fa} <span className="text-[9px] text-slate-500">{r.symbol}</span></p>
                    <p className="flex items-center gap-2 text-[9px]">
                      <span className={ch >= 0 ? 'text-emerald-400' : 'text-red-400'}>{toFa(Math.abs(ch).toFixed(2))}٪</span>
                      {r.frozen && <span className="flex items-center gap-1 text-cyan-300"><Snowflake size={10} /> فریز</span>}
                      {n(r.trend) > 0 && <span className="text-emerald-300">صعودی</span>}
                      {n(r.trend) < 0 && <span className="text-red-300">نزولی</span>}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-mono text-lg font-black text-amber-300">{fmtNum(n(r.current_price).toFixed(2))}</p>
                  <button title="پامپ +۱۰٪" onClick={() => applyAction('✅ پامپ +۱۰٪ اعمال شد', pumpOne(r, 10))}
                    className="rounded-lg border border-emerald-400/40 bg-emerald-400/10 p-2 text-emerald-300 hover:bg-emerald-400/20"><Flame size={14} /></button>
                  <button title="دامپ −۱۰٪" onClick={() => applyAction('✅ دامپ −۱۰٪ اعمال شد', pumpOne(r, -10))}
                    className="rounded-lg border border-red-400/40 bg-red-400/10 p-2 text-red-300 hover:bg-red-400/20"><TrendingDown size={14} /></button>
                  <button title="فریز/آزاد" onClick={() => applyAction(r.frozen ? '✅ منبع آزاد شد' : '✅ منبع فریز شد', freezeOne(r, !r.frozen))}
                    className={cn('rounded-lg border p-2', r.frozen ? 'border-cyan-400/40 bg-cyan-400/10 text-cyan-300' : 'border-white/10 bg-white/5 text-slate-400')}>
                    <Snowflake size={14} />
                  </button>
                  <button title="ریست" onClick={() => applyAction('✅ منبع ریست شد', resetOne(r))}
                    className="rounded-lg border border-white/10 bg-white/5 p-2 text-slate-300 hover:bg-white/10"><RotateCcw size={14} /></button>
                  <button onClick={() => (open ? setOpenId(null) : edit(r))}
                    className={cn('rounded-lg px-3 py-2 text-xs font-bold', open ? 'bg-amber-400/20 text-amber-300' : 'bg-white/5 text-slate-300 hover:bg-white/10')}>
                    {open ? 'بستن' : 'تنظیم دقیق'}
                  </button>
                </div>
              </div>

              <AnimatePresence>
                {open && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                    <div className="mt-4 grid gap-4 border-t border-white/10 pt-4 md:grid-cols-3">
                      <div>
                        <label className="text-[10px] text-slate-500">قیمت دستی</label>
                        <input type="number" value={price} onChange={(e) => setPrice(parseFloat(e.target.value) || 0)}
                          className="mt-1 w-full rounded-lg border border-white/10 bg-black/50 px-3 py-2 font-mono text-sm text-white outline-none focus:border-amber-400/50" />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500">ترند بازار</label>
                        <div className="mt-1 grid grid-cols-3 gap-1">
                          <button onClick={() => setTrend(-1)} className={cn('rounded py-2 text-[10px] font-bold', trend === -1 ? 'bg-red-400/20 text-red-300' : 'bg-white/5 text-slate-400')}><TrendingDown size={12} className="mx-auto" /></button>
                          <button onClick={() => setTrend(0)} className={cn('rounded py-2 text-[10px] font-bold', trend === 0 ? 'bg-slate-400/20 text-slate-200' : 'bg-white/5 text-slate-400')}><Minus size={12} className="mx-auto" /></button>
                          <button onClick={() => setTrend(1)} className={cn('rounded py-2 text-[10px] font-bold', trend === 1 ? 'bg-emerald-400/20 text-emerald-300' : 'bg-white/5 text-slate-400')}><TrendingUp size={12} className="mx-auto" /></button>
                        </div>
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500">نوسان: {toFa((vol * 100).toFixed(1))}٪</label>
                        <input type="range" min="0" max="0.3" step="0.005" value={vol} onChange={(e) => setVol(parseFloat(e.target.value))} className="mt-3 w-full accent-amber-400" />
                      </div>
                      <div className="md:col-span-3">
                        <button onClick={() => applyAction('✅ دستور ادمین اعمال شد', setPriceOne(r))} disabled={busy}
                          className="w-full rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 py-3 font-display text-sm font-black text-slate-950 disabled:opacity-40">
                          {busy ? '⏳ ...' : '👑 اعمال دستور ادمین'}
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
        {filtered.length === 0 && (
          <p className="rounded-xl border border-white/10 bg-white/[0.03] p-6 text-center text-xs text-slate-500">
            منبعی با این جستجو پیدا نشد.
          </p>
        )}
      </div>
    </div>
  );
}
