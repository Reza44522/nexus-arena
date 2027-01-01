/* ═══════════════════════════════════════════════════════════════════════
   NEXUS ARENA — مرکز انتقال منابع و تجهیزات (نسخهٔ جدید)
   • انتقال شخصی (منابع + تجهیزات جنگی) یا از خزانهٔ اتحاد (فقط لیدر/ادمین اتحاد، منابع)
   • کارمزد و کول‌داون را ادمین تعیین می‌کند (transfer_settings)
   • رسید گرافیکی مدرن با جزئیات کامل + فید عمومی انتقال‌های همگانی
   • انتقال غیرمحرمانه (is_public) در سایت و کانال‌های تلگرام/روبیکا اعلام می‌شود
   • RPC امن: transfer_assets — هیچ نوشتن مستقیمی روی جدول‌ها انجام نمی‌شود
   ═══════════════════════════════════════════════════════════════════════ */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeftRight, BadgeCheck, Boxes, CheckCircle2, EyeOff, Globe2, Lock,
  Package, RefreshCw, Send, Shield, Sparkles, Timer, TrendingDown, User, X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { notifyEvent } from '../lib/notify';
import { useAuth } from '../context/AuthContext';
import { RESOURCES, fmtNum, toFa } from '../data/countries';
import { cn } from '../utils/cn';

const CLIP = '[clip-path:polygon(0_0,calc(100%-18px)_0,100%_18px,100%_100%,18px_100%,0_calc(100%-18px))]';
const CLIP_SM = '[clip-path:polygon(0_0,calc(100%-10px)_0,100%_10px,100%_100%,10px_100%,0_calc(100%-10px))]';
const inputCls = 'w-full rounded-md border border-white/10 bg-black/45 px-3 py-2 text-xs text-white outline-none transition focus:border-cyan-400/60';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const fa = (v) => String(v ?? '').replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const round2 = (n) => Math.round(num(n) * 100) / 100;

function dateFa(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
  } catch { return String(iso); }
}

function fmtQty(v) {
  const n = round2(v);
  return n.toLocaleString('fa-IR', { maximumFractionDigits: 2 });
}

function fmtCountdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${fa(h)}:${String(m).padStart(2, '0').replace(/\d/g, (d) => FA_DIGITS[Number(d)])}:${String(s).padStart(2, '0').replace(/\d/g, (d) => FA_DIGITS[Number(d)])}`;
  return `${fa(String(m).padStart(2, '0'))}:${fa(String(s).padStart(2, '0'))}`;
}

function itemIcon(kind, key) {
  if (kind === 'military') return '🎖️';
  return RESOURCES[key]?.icon || '📦';
}

function itemLabel(kind, key, fallback) {
  if (kind === 'military') return fallback || key;
  return RESOURCES[key]?.label || fallback || key;
}

async function enrichTransfers(rows) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return [];
  const userIds = [...new Set(list.flatMap((r) => [r.from_user, r.to_user]).filter(Boolean))];
  const countryIds = [...new Set(list.flatMap((r) => [r.from_country, r.to_country]).filter(Boolean))];
  const users = new Map();
  const countries = new Map();
  await Promise.all([
    userIds.length
      ? supabase.from('profiles').select('id,username').in('id', userIds).then(({ data }) => { (data || []).forEach((p) => users.set(p.id, p)); })
      : Promise.resolve(),
    countryIds.length
      ? supabase.from('player_countries').select('id,name_fa,flag').in('id', countryIds).then(({ data }) => { (data || []).forEach((c) => countries.set(c.id, c)); })
      : Promise.resolve(),
  ]);
  return list.map((r) => ({
    ...r,
    from_username: users.get(r.from_user)?.username || '',
    to_username: users.get(r.to_user)?.username || '',
    from_country_fa: countries.get(r.from_country) || null,
    to_country_fa: countries.get(r.to_country) || null,
  }));
}

function publicChannelText(result) {
  if (!result) return '';
  if (result.ok && result.sent && !result.duplicate) return '✅ هم‌زمان در کانال‌های تلگرام و روبیکا هم منتشر شد';
  if (result.ok && result.duplicate) return 'ℹ️ این انتقال قبلاً در کانال‌ها منتشر شده بود';
  if (result.ok && result.skipped) return 'ℹ️ ارسال کانال انجام نشد (کانال‌ها تنظیم نشده یا این رویداد خاموش است)';
  if (result.ok === false) return `⚠️ انتشار در کانال‌ها ناموفق بود (${result.error || 'خطای نامشخص'}) — در سایت نمایش داده می‌شود`;
  return '';
}

export default function TransferCenter({ onChanged } = {}) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState('');
  const [myCountry, setMyCountry] = useState(null);
  const [myName, setMyName] = useState('');
  const [membership, setMembership] = useState(null);
  const [settings, setSettings] = useState({ fee_pct: 5, cooldown_seconds: 60, found: false });
  const [recipients, setRecipients] = useState([]);
  const [military, setMilitary] = useState([]);
  const [lastTransfer, setLastTransfer] = useState(null);
  const [feed, setFeed] = useState([]);
  const [feedLoading, setFeedLoading] = useState(false);

  const [scope, setScope] = useState('personal');
  const [kind, setKind] = useState('resource');
  const [itemKey, setItemKey] = useState('wood');
  const [qty, setQty] = useState('');
  const [toUser, setToUser] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState('');
  const [notice, setNotice] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const flash = (m, err = false) => {
    if (err) { setFormErr(m); setNotice(''); } else { setNotice(m); setFormErr(''); }
    setTimeout(() => { setNotice(''); setFormErr(''); }, 6000);
  };

  const loadFeed = useCallback(async () => {
    setFeedLoading(true);
    try {
      const { data, error } = await supabase
        .from('resource_transfers')
        .select('*')
        .eq('is_public', true)
        .eq('status', 'completed')
        .order('created_at', { ascending: false })
        .limit(12);
      if (error) { if (aliveRef.current) setFeed([]); return; }
      const enriched = await enrichTransfers(data || []);
      if (aliveRef.current) setFeed(enriched);
    } catch { if (aliveRef.current) setFeed([]); }
    finally { if (aliveRef.current) setFeedLoading(false); }
  }, []);

  const loadData = useCallback(async (silent = false) => {
    if (!user?.id) { setLoading(false); return; }
    if (!silent) setLoading(true);
    try {
      const [pcRes, profRes, memRes, setRes, recRes, lastRes] = await Promise.all([
        supabase.from('player_countries').select('id,user_id,name_fa,flag,resources').eq('user_id', user.id).maybeSingle(),
        supabase.from('profiles').select('id,username').eq('id', user.id).maybeSingle(),
        supabase.from('alliance_members').select('role,alliance_id,alliance:alliances(id,name,emblem,resources)').eq('user_id', user.id).maybeSingle(),
        supabase.from('transfer_settings').select('fee_pct,cooldown_seconds').eq('id', 1).maybeSingle(),
        supabase.from('profiles').select('id,username').is('deleted_at', null).neq('id', user.id).order('username', { ascending: true }).limit(500),
        supabase.from('resource_transfers').select('created_at').eq('from_user', user.id).eq('status', 'completed').order('created_at', { ascending: false }).limit(1),
      ]);
      if (!aliveRef.current) return;
      const pc = pcRes.data || null;
      setMyCountry(pc);
      setMyName(profRes.data?.username || '');
      setMembership(memRes.data || null);
      const st = setRes.data;
      setSettings(st ? { fee_pct: num(st.fee_pct), cooldown_seconds: Math.round(num(st.cooldown_seconds)), found: true } : { fee_pct: 5, cooldown_seconds: 60, found: false });
      setLastTransfer(lastRes.data?.[0]?.created_at || null);

      // کشور گیرنده‌ها برای نمایش در فهرست
      const recs = recRes.data || [];
      let countryByUser = new Map();
      if (recs.length) {
        const { data: pcs } = await supabase.from('player_countries').select('user_id,name_fa,flag').in('user_id', recs.map((r) => r.id));
        (pcs || []).forEach((c) => { if (c.user_id) countryByUser.set(c.user_id, c); });
      }
      if (aliveRef.current) {
        setRecipients(recs.map((r) => ({ ...r, country: countryByUser.get(r.id) || null })));
      }

      // تجهیزات نظامی کشور خودم (تجمیع ردیف‌های هم‌کلید)
      if (pc?.id) {
        const { data: inv, error: invErr } = await supabase
          .from('military_inventory')
          .select('item_key,name,qty,health,destroyed_at')
          .eq('country_id', pc.id);
        if (!invErr) {
          const map = new Map();
          (inv || []).forEach((r) => {
            const key = String(r.item_key || '').trim().toLowerCase();
            if (!key) return;
            const q = num(r.qty);
            const prev = map.get(key) || { key, name: r.name || key, qty: 0, health: 100 };
            prev.qty += q;
            if (r.name) prev.name = r.name;
            prev.health = Math.min(prev.health, num(r.health ?? 100));
            map.set(key, prev);
          });
          if (aliveRef.current) {
            setMilitary([...map.values()].filter((m) => m.qty > 0).sort((a, b) => b.qty - a.qty));
          }
        }
      } else if (aliveRef.current) {
        setMilitary([]);
      }
    } catch {
      if (aliveRef.current) setLoadErr('بارگذاری اطلاعات انتقال ناموفق بود');
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadData(false);
    loadFeed();
    // eslint-disable-next-line
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return undefined;
    let ch = null;
    try {
      ch = supabase
        .channel('nx-transfer-feed-' + user.id)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'resource_transfers' }, () => {
          loadFeed();
          loadData(true);
        })
        .subscribe();
    } catch { /* realtime اختیاری است */ }
    return () => { if (ch) { try { supabase.removeChannel(ch); } catch { /* ignore */ } } };
  }, [user?.id, loadFeed, loadData]);

  const canAlliance = Boolean(membership?.alliance && (membership.role === 'leader' || membership.role === 'admin'));

  useEffect(() => {
    if (scope === 'alliance' && !canAlliance) setScope('personal');
    if (scope === 'alliance' && kind === 'military') setKind('resource');
  }, [scope, canAlliance, kind]);

  const resourceSource = scope === 'alliance' ? (membership?.alliance?.resources || {}) : (myCountry?.resources || {});

  const resourceItems = useMemo(() => (
    Object.entries(RESOURCES).map(([key, meta]) => ({
      key,
      name: meta.label,
      icon: meta.icon,
      available: num(resourceSource?.[key]),
    }))
  ), [resourceSource]);

  const militaryItems = useMemo(() => (
    military.map((m) => ({ key: m.key, name: m.name, icon: '🎖️', available: num(m.qty), health: m.health }))
  ), [military]);

  const items = kind === 'military' && scope === 'personal' ? militaryItems : resourceItems;

  useEffect(() => {
    const list = kind === 'military' && scope === 'personal' ? militaryItems : resourceItems;
    if (!list.some((i) => i.key === itemKey)) {
      const first = list.find((i) => i.available > 0) || list[0];
      setItemKey(first?.key || '');
    }
  }, [kind, scope, resourceItems, militaryItems, itemKey]);

  const selectedItem = items.find((i) => i.key === itemKey) || null;
  const available = selectedItem?.available ?? 0;
  const qtyNum = num(qty);
  const isMilitary = kind === 'military' && scope === 'personal';

  // محاسبهٔ دقیق کارمزد مطابق سرور
  const feePreview = useMemo(() => {
    const feePct = num(settings.fee_pct);
    const q = isMilitary ? Math.floor(qtyNum) : round2(qtyNum);
    let fee = round2(q * feePct / 100);
    if (isMilitary) {
      fee = Math.floor(fee);
      if (feePct > 0 && fee < 1 && q >= 2) fee = 1;
    }
    const received = round2(q - fee);
    return { qty: q, feePct, fee, received };
  }, [qtyNum, isMilitary, settings.fee_pct]);

  // کول‌داون
  const cooldownMs = Math.max(0, settings.cooldown_seconds) * 1000;
  const nextAvailableAt = lastTransfer ? new Date(lastTransfer).getTime() + cooldownMs : 0;
  const cooldownLeft = Math.max(0, nextAvailableAt - now);

  useEffect(() => {
    if (cooldownLeft <= 0) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [cooldownLeft > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshNow = () => setNow(Date.now());

  const submit = async () => {
    setFormErr('');
    if (!toUser) return flash('❌ گیرنده را انتخاب کن', true);
    if (toUser === user?.id) return flash('❌ انتقال به خودت مجاز نیست', true);
    if (!itemKey || !selectedItem) return flash('❌ قلم انتقال را انتخاب کن', true);
    if (!(qtyNum > 0)) return flash('❌ مقدار باید بزرگ‌تر از صفر باشد', true);
    if (isMilitary && (!Number.isInteger(qtyNum) || qtyNum < 1)) return flash('❌ تعداد تجهیزات باید عدد صحیح و حداقل ۱ باشد', true);
    if (qtyNum > available) return flash(`❌ موجودی کافی نیست (موجودی قابل انتقال: ${fmtQty(available)})`, true);
    if (feePreview.received <= 0) return flash('❌ مقدار برای پوشش کارمزد کافی نیست؛ مقدار بیشتری وارد کن', true);
    if (cooldownLeft > 0) return flash(`⏳ تا انتقال بعدی ${fmtCountdown(cooldownLeft)} باقی مانده است`, true);

    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('transfer_assets', {
        p_to_user: toUser,
        p_scope: scope,
        p_kind: kind,
        p_item_key: itemKey,
        p_qty: qtyNum,
        p_is_public: Boolean(isPublic),
        p_note: note.trim(),
        p_item_name: selectedItem.name || '',
      });
      if (error) {
        const missing = /Could not find the function|PGRST202|schema cache|does not exist/i.test(error.message || '');
        setBusy(false);
        return flash(missing
          ? '❌ تابع انتقال در دیتابیس نصب نشده است — فایل supabase/14_urgent_transfers_war_health.sql را اجرا کن'
          : '❌ ' + (error.message || 'خطای نامشخص'), true);
      }
      if (!data || data.ok === false) {
        setBusy(false);
        if (data?.cooldown && data?.retry_after) {
          setLastTransfer(new Date(Date.now() - Math.max(0, settings.cooldown_seconds - num(data.retry_after)) * 1000).toISOString());
          refreshNow();
        }
        return flash('❌ ' + (data?.error || 'انتقال ناموفق بود'), true);
      }

      const transfer = data.transfer || {};
      const rec = recipients.find((r) => r.id === toUser);
      const fromCountryObj = scope === 'alliance'
        ? { name_fa: `خزانهٔ اتحاد ${membership?.alliance?.name || ''}`.trim(), flag: membership?.alliance?.emblem || '🏛' }
        : (myCountry ? { name_fa: myCountry.name_fa, flag: myCountry.flag } : null);
      const enriched = {
        ...transfer,
        from_username: myName || 'شما',
        to_username: rec?.username || 'گیرنده',
        from_country_fa: fromCountryObj,
        to_country_fa: rec?.country ? { name_fa: rec.country.name_fa, flag: rec.country.flag } : null,
      };

      let channelText = '';
      if (transfer.id && isPublic) {
        const nRes = await notifyEvent('public_transfer', transfer.id);
        channelText = publicChannelText(nRes);
      }
      if (!aliveRef.current) return;
      setReceipt({ ...enriched, channelText, requested: qtyNum });
      setQty('');
      setNote('');
      setLastTransfer(data.transfer?.created_at || new Date().toISOString());
      setNow(Date.now());
      flash('✅ انتقال با موفقیت انجام شد');
      loadData(true);
      loadFeed();
      onChanged?.();
    } catch (e) {
      flash('❌ ' + (e?.message || 'خطای شبکه'), true);
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  if (!user?.id) return null;

  const feePct = num(settings.fee_pct);
  const canSubmit = !busy && cooldownLeft <= 0 && !!toUser && !!selectedItem && qtyNum > 0 && qtyNum <= available && feePreview.received > 0;

  return (
    <div className="space-y-5" dir="rtl">
      {/* هدر */}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 font-display text-sm font-black uppercase tracking-[0.25em] text-white">
            <ArrowLeftRight size={15} className="text-cyan-300" /> مرکز انتقال منابع و تجهیزات
          </h3>
          <p className="mt-1 text-[10px] leading-5 text-slate-500">
            انتقال شخصی منابع و تجهیزات جنگی، یا انتقال از خزانهٔ اتحاد (فقط لیدر/ادمین اتحاد).
            کارمزد و کول‌داون را مدیریت تعیین می‌کند؛ رسید کامل پس از هر انتقال صادر می‌شود.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { loadData(true); loadFeed(); refreshNow(); }}
          className={cn('flex items-center gap-1.5 border border-white/10 bg-white/5 px-3 py-2 text-[10px] font-bold text-slate-300 transition hover:bg-white/10', CLIP_SM)}
        >
          <RefreshCw size={11} /> بروزرسانی
        </button>
      </div>

      {(notice || formErr) && (
        <div className={cn('border px-4 py-2.5 text-[11px] leading-6', CLIP_SM, formErr ? 'border-red-400/40 bg-red-400/10 text-red-200' : 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200')}>
          {formErr || notice}
        </div>
      )}
      {loadErr && <div className={cn('border border-red-400/40 bg-red-400/10 px-4 py-2.5 text-[11px] text-red-200', CLIP_SM)}>{loadErr}</div>}

      <div className="grid gap-5 lg:grid-cols-5">
        {/* فرم انتقال */}
        <div className={cn('border border-cyan-400/25 bg-[#070b18]/85 p-4 backdrop-blur-xl sm:p-5 lg:col-span-3', CLIP)}>
          {loading ? (
            <div className="grid place-items-center py-12"><div className="h-8 w-8 animate-spin rounded-full border-2 border-cyan-400 border-t-transparent" /></div>
          ) : (
            <div className="space-y-3.5">
              {!settings.found && (
                <div className="border border-amber-400/30 bg-amber-400/[0.06] px-3 py-2 text-[10px] leading-5 text-amber-200">
                  ⚠️ تنظیمات انتقال از دیتابیس خوانده نشد؛ مقادیر پیش‌فرض (کارمزد {fa(5)}٪ و کول‌داون {fa(60)} ثانیه) نمایش داده می‌شود. فایل <span dir="ltr" className="font-mono">14_urgent_transfers_war_health.sql</span> را اجرا کن.
                </div>
              )}

              {/* دامنه */}
              <div>
                <p className="mb-1.5 text-[10px] font-black text-slate-400">۱) منبع انتقال</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setScope('personal')}
                    className={cn('flex items-center justify-center gap-1.5 border px-3 py-2.5 text-[11px] font-black transition', CLIP_SM, scope === 'personal' ? 'border-cyan-400/60 bg-cyan-400/15 text-cyan-100' : 'border-white/10 bg-white/[0.03] text-slate-400 hover:bg-white/[0.06]')}
                  >
                    <User size={13} /> شخصی {myCountry ? `(${myCountry.flag} ${myCountry.name_fa})` : ''}
                  </button>
                  <button
                    type="button"
                    disabled={!canAlliance}
                    onClick={() => setScope('alliance')}
                    title={canAlliance ? '' : 'فقط لیدر یا ادمین اتحاد می‌تواند از خزانهٔ اتحاد انتقال دهد'}
                    className={cn('flex items-center justify-center gap-1.5 border px-3 py-2.5 text-[11px] font-black transition disabled:cursor-not-allowed disabled:opacity-40', CLIP_SM, scope === 'alliance' ? 'border-amber-400/60 bg-amber-400/15 text-amber-100' : 'border-white/10 bg-white/[0.03] text-slate-400 hover:bg-white/[0.06]')}
                  >
                    <Shield size={13} /> خزانهٔ اتحاد {membership?.alliance ? `(${membership.alliance.emblem} ${membership.alliance.name})` : ''}
                  </button>
                </div>
                {!canAlliance && membership?.alliance && (
                  <p className="mt-1 text-[9px] text-slate-500">انتقال از خزانهٔ اتحاد فقط برای لیدر یا ادمین اتحاد فعال است.</p>
                )}
                {!myCountry && scope === 'personal' && (
                  <p className="mt-1 text-[9px] text-amber-300/80">هنوز کشوری انتخاب نکرده‌ای؛ برای انتقال شخصی ابتدا کشورت را انتخاب کن.</p>
                )}
              </div>

              {/* نوع */}
              <div>
                <p className="mb-1.5 text-[10px] font-black text-slate-400">۲) نوع اقلام</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setKind('resource')}
                    className={cn('flex items-center justify-center gap-1.5 border px-3 py-2.5 text-[11px] font-black transition', CLIP_SM, kind === 'resource' ? 'border-emerald-400/60 bg-emerald-400/15 text-emerald-100' : 'border-white/10 bg-white/[0.03] text-slate-400 hover:bg-white/[0.06]')}
                  >
                    <Boxes size={13} /> منابع (چوب، نفت، طلا و…)
                  </button>
                  <button
                    type="button"
                    disabled={scope === 'alliance'}
                    onClick={() => setKind('military')}
                    title={scope === 'alliance' ? 'انتقال تجهیزات نظامی فقط به‌صورت شخصی امکان‌پذیر است' : ''}
                    className={cn('flex items-center justify-center gap-1.5 border px-3 py-2.5 text-[11px] font-black transition disabled:cursor-not-allowed disabled:opacity-40', CLIP_SM, kind === 'military' ? 'border-fuchsia-400/60 bg-fuchsia-400/15 text-fuchsia-100' : 'border-white/10 bg-white/[0.03] text-slate-400 hover:bg-white/[0.06]')}
                  >
                    <Package size={13} /> تجهیزات جنگی
                  </button>
                </div>
              </div>

              {/* قلم */}
              <div>
                <p className="mb-1.5 text-[10px] font-black text-slate-400">۳) انتخاب قلم</p>
                {items.length === 0 ? (
                  <div className={cn('border border-white/10 bg-white/[0.02] px-3 py-4 text-center text-[10px] text-slate-500', CLIP_SM)}>
                    {kind === 'military' ? 'هیچ تجهیزات جنگی در انبار کشورت موجود نیست.' : 'هیچ منبعی برای انتقال موجود نیست.'}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {items.map((it) => {
                      const active = it.key === itemKey;
                      return (
                        <button
                          key={it.key}
                          type="button"
                          onClick={() => setItemKey(it.key)}
                          className={cn('relative border px-2 py-2 text-right transition', CLIP_SM, active ? 'border-cyan-400/70 bg-cyan-400/15' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]', it.available <= 0 && 'opacity-45')}
                        >
                          <p className="flex items-center gap-1 text-[10px] font-black text-white"><span>{it.icon}</span> <span className="truncate">{it.name}</span></p>
                          <p className="mt-0.5 font-mono text-[9px] text-slate-400">موجودی: <span className={cn('font-bold', active ? 'text-cyan-200' : 'text-slate-300')}>{fmtQty(it.available)}</span></p>
                          {kind === 'military' && it.health != null && it.health < 100 && (
                            <p className="mt-0.5 text-[8px] font-bold text-amber-300">سلامت: {fa(Math.round(it.health))}٪</p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* گیرنده + مقدار */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="mb-1.5 text-[10px] font-black text-slate-400">۴) گیرنده</p>
                  <select value={toUser} onChange={(e) => setToUser(e.target.value)} className={inputCls} style={{ colorScheme: 'dark' }}>
                    <option value="">انتخاب بازیکن...</option>
                    {recipients.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.username}{r.country ? ` — ${r.country.flag || ''} ${r.country.name_fa || ''}` : ' — بدون کشور'}
                      </option>
                    ))}
                  </select>
                  {toUser && !recipients.find((r) => r.id === toUser)?.country && (
                    <p className="mt-1 text-[9px] text-amber-300/80">این بازیکن هنوز کشوری انتخاب نکرده؛ انتقال به او ممکن نیست.</p>
                  )}
                </div>
                <div>
                  <p className="mb-1.5 text-[10px] font-black text-slate-400">۵) مقدار {isMilitary ? '(تعداد صحیح)' : ''}</p>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min={isMilitary ? 1 : 0.01}
                      step={isMilitary ? 1 : 'any'}
                      value={qty}
                      onChange={(e) => setQty(e.target.value)}
                      placeholder="مثلاً 100"
                      className={inputCls}
                    />
                    {selectedItem && (
                      <>
                        <button type="button" onClick={() => setQty(String(isMilitary ? Math.floor(available) : round2(available)))} className={cn('shrink-0 border border-white/10 bg-white/5 px-2 text-[9px] font-black text-slate-300 hover:bg-white/10', CLIP_SM)}>همه</button>
                        <button type="button" onClick={() => setQty(String(Math.max(isMilitary ? 1 : 1, Math.floor(available / 2))))} className={cn('shrink-0 border border-white/10 bg-white/5 px-2 text-[9px] font-black text-slate-300 hover:bg-white/10', CLIP_SM)}>نصف</button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* محرمانه / عمومی */}
              <div>
                <p className="mb-1.5 text-[10px] font-black text-slate-400">۶) سطح انتشار</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setIsPublic(true)}
                    className={cn('flex items-start gap-2 border px-3 py-2.5 text-right transition', CLIP_SM, isPublic ? 'border-emerald-400/60 bg-emerald-400/15' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]')}
                  >
                    <Globe2 size={15} className={cn('mt-0.5 shrink-0', isPublic ? 'text-emerald-300' : 'text-slate-500')} />
                    <span>
                      <span className={cn('block text-[11px] font-black', isPublic ? 'text-emerald-100' : 'text-slate-300')}>🌐 همگانی (غیرمحرمانه)</span>
                      <span className="mt-0.5 block text-[9px] leading-4 text-slate-400">در سایت و کانال‌های تلگرام و روبیکا اعلام می‌شود</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsPublic(false)}
                    className={cn('flex items-start gap-2 border px-3 py-2.5 text-right transition', CLIP_SM, !isPublic ? 'border-amber-400/60 bg-amber-400/15' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]')}
                  >
                    <Lock size={15} className={cn('mt-0.5 shrink-0', !isPublic ? 'text-amber-300' : 'text-slate-500')} />
                    <span>
                      <span className={cn('block text-[11px] font-black', !isPublic ? 'text-amber-100' : 'text-slate-300')}>🔒 محرمانه</span>
                      <span className="mt-0.5 block text-[9px] leading-4 text-slate-400">فقط فرستنده و گیرنده می‌بینند؛ در کانال‌ها منتشر نمی‌شود</span>
                    </span>
                  </button>
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[10px] font-black text-slate-400">۷) یادداشت (اختیاری)</p>
                <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="مثلاً: کمک برای بازسازی ارتش" className={inputCls} />
              </div>

              {/* پیش‌نمایش مالی */}
              <div className={cn('grid gap-2 border border-white/10 bg-black/35 p-3 sm:grid-cols-4', CLIP_SM)}>
                <div>
                  <p className="flex items-center gap-1 text-[9px] font-black text-slate-500"><TrendingDown size={10} /> کارمزد مدیریت</p>
                  <p className="mt-0.5 font-mono text-sm font-black text-amber-300">{fa(feePct)}٪</p>
                </div>
                <div>
                  <p className="text-[9px] font-black text-slate-500">مبلغ ارسالی از حساب تو</p>
                  <p className="mt-0.5 font-mono text-sm font-black text-white">{fmtQty(feePreview.qty || 0)}</p>
                </div>
                <div>
                  <p className="text-[9px] font-black text-slate-500">کسر کارمزد</p>
                  <p className="mt-0.5 font-mono text-sm font-black text-red-300">− {fmtQty(feePreview.fee || 0)}</p>
                </div>
                <div>
                  <p className="text-[9px] font-black text-slate-500">دریافتی گیرنده</p>
                  <p className="mt-0.5 font-mono text-sm font-black text-emerald-300">{fmtQty(feePreview.received || 0)}</p>
                </div>
              </div>

              {cooldownLeft > 0 && (
                <div className="flex items-center gap-2 border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-[10px] font-bold text-amber-200">
                  <Timer size={13} className="shrink-0" />
                  <span>کول‌داون انتقال فعال است — تا انتقال بعدی <span className="font-mono text-sm font-black">{fmtCountdown(cooldownLeft)}</span> باقی مانده.</span>
                </div>
              )}

              <button
                type="button"
                onClick={submit}
                disabled={!canSubmit}
                className={cn(
                  'flex w-full items-center justify-center gap-2 bg-gradient-to-r from-cyan-400 via-sky-400 to-fuchsia-500 py-3 font-display text-xs font-black uppercase tracking-widest text-slate-950 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40',
                  CLIP_SM,
                )}
              >
                {busy ? '⏳ در حال انتقال...' : cooldownLeft > 0 ? `⏳ کول‌داون: ${fmtCountdown(cooldownLeft)}` : (<><Send size={14} /> ثبت انتقال {isPublic ? 'و انتشار همگانی' : 'محرمانه'}</>)}
              </button>
              <p className="text-center text-[9px] leading-4 text-slate-500">
                موجودی قابل انتقال: <span className="font-mono font-bold text-slate-300">{fmtQty(available)}</span> {selectedItem ? `از ${selectedItem.name}` : ''} •
                کول‌داون هر انتقال: <span className="font-mono font-bold text-slate-300">{fa(settings.cooldown_seconds)}</span> ثانیه
              </p>
            </div>
          )}
        </div>

        {/* فید عمومی */}
        <div className={cn('border border-emerald-400/25 bg-[#070b18]/85 p-4 backdrop-blur-xl sm:p-5 lg:col-span-2', CLIP)}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 font-display text-[11px] font-black uppercase tracking-[0.2em] text-emerald-300">
              <Sparkles size={13} /> انتقال‌های همگانی اخیر
            </p>
            <span className="inline-flex items-center gap-1 border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[8px] font-black text-emerald-200">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" /> زنده
            </span>
          </div>
          {feedLoading && feed.length === 0 ? (
            <p className="py-8 text-center text-[10px] text-slate-500">در حال بارگذاری…</p>
          ) : feed.length === 0 ? (
            <div className={cn('border border-white/10 bg-white/[0.02] p-5 text-center text-[10px] leading-5 text-slate-500', CLIP_SM)}>
              هنوز هیچ انتقال همگانی ثبت نشده است. اولین انتقال غیرمحرمانه را ثبت کن تا اینجا و در کانال‌ها نمایش داده شود.
            </div>
          ) : (
            <div className="space-y-2">
              {feed.map((t) => {
                const mil = t.kind === 'military';
                return (
                  <motion.div
                    key={t.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={cn('border border-white/10 bg-white/[0.03] p-2.5', CLIP_SM)}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-base">{itemIcon(t.kind, t.item_key)}</span>
                      <span className="min-w-0 flex-1 truncate text-[10px] font-black text-white">
                        {itemLabel(t.kind, t.item_key, t.item_name)} <span className="font-mono text-emerald-300">{fmtQty(t.qty)}</span>
                      </span>
                      <span className={cn('border px-1.5 py-0.5 text-[8px] font-black', CLIP_SM, mil ? 'border-fuchsia-400/40 bg-fuchsia-400/10 text-fuchsia-200' : 'border-cyan-400/40 bg-cyan-400/10 text-cyan-200')}>
                        {mil ? 'تجهیزات' : 'منابع'}
                      </span>
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-1 text-[9px] leading-5 text-slate-400">
                      <span className="font-bold text-slate-200">{t.from_username || 'فرمانده'}</span>
                      {t.scope === 'alliance' ? <span>🏛 خزانهٔ اتحاد</span> : t.from_country_fa ? <span>{t.from_country_fa.flag} {t.from_country_fa.name_fa}</span> : null}
                      <ArrowLeftRight size={9} className="text-cyan-300" />
                      <span className="font-bold text-slate-200">{t.to_username || 'فرمانده'}</span>
                      {t.to_country_fa ? <span>{t.to_country_fa.flag} {t.to_country_fa.name_fa}</span> : null}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[8px] text-slate-500">
                      <span>💸 کارمزد {fa(round2(t.fee_pct))}٪ ({fmtQty(t.fee_amount)})</span>
                      <span>✅ دریافتی {fmtQty(t.received)}</span>
                      <span className="mr-auto">{dateFa(t.created_at)}</span>
                    </p>
                    {t.note && <p className="mt-1 truncate text-[9px] text-slate-400">📝 {t.note}</p>}
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ─────────── رسید گرافیکی انتقال ─────────── */}
      <AnimatePresence>
        {receipt && (
          <motion.div
            key="receipt"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[18000] grid place-items-center overflow-y-auto bg-black/85 px-3 py-8 backdrop-blur-md"
            onClick={() => setReceipt(null)}
            dir="rtl"
          >
            <motion.div
              initial={{ scale: 0.9, y: 24, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.92, y: 18, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 260, damping: 24 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-lg"
            >
              <div className="absolute -inset-[1.5px] rounded-2xl bg-gradient-to-br from-cyan-400 via-emerald-400 to-fuchsia-500 opacity-80 blur-[0.5px]" />
              <div className="relative max-h-[88vh] overflow-y-auto rounded-2xl border border-white/10 bg-gradient-to-br from-[#071018] via-[#050a12] to-[#0b0716] p-0 shadow-[0_0_80px_rgba(34,211,238,0.25)]">
                {/* هدر */}
                <div className="relative overflow-hidden border-b border-white/10 bg-gradient-to-l from-emerald-500/15 via-cyan-500/10 to-fuchsia-500/15 px-5 py-4">
                  <motion.div
                    aria-hidden
                    className="pointer-events-none absolute inset-0"
                    initial={{ x: '-120%' }}
                    animate={{ x: '120%' }}
                    transition={{ duration: 1.8, ease: 'easeInOut' }}
                    style={{ background: 'linear-gradient(105deg, transparent 35%, rgba(255,255,255,0.18) 50%, transparent 65%)' }}
                  />
                  <div className="relative flex items-center gap-3">
                    <motion.div
                      initial={{ scale: 0, rotate: -30 }}
                      animate={{ scale: 1, rotate: 0 }}
                      transition={{ type: 'spring', stiffness: 320, damping: 16, delay: 0.08 }}
                      className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gradient-to-br from-emerald-400 to-cyan-500 text-slate-950 shadow-[0_0_28px_rgba(52,211,153,0.55)]"
                    >
                      <CheckCircle2 size={26} />
                    </motion.div>
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-sm font-black text-white">رسید انتقال با موفقیت ثبت شد</p>
                      <p className="mt-0.5 text-[10px] text-emerald-200/90">
                        {receipt.is_public ? '🌐 انتقال همگانی — در سایت و کانال‌ها قابل مشاهده است' : '🔒 انتقال محرمانه — فقط فرستنده و گیرنده'}
                      </p>
                    </div>
                    <button type="button" onClick={() => setReceipt(null)} className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/15 bg-black/40 text-slate-300 transition hover:bg-white/10 hover:text-white" aria-label="بستن">
                      <X size={15} />
                    </button>
                  </div>
                  {/* مبلغ بزرگ */}
                  <div className="relative mt-4 flex items-end justify-between gap-2">
                    <div>
                      <p className="text-[9px] font-black uppercase tracking-[0.25em] text-white/50">قلم انتقال‌یافته</p>
                      <p className="mt-1 flex items-center gap-2 text-lg font-black text-white">
                        <span className="text-2xl">{itemIcon(receipt.kind, receipt.item_key)}</span>
                        {itemLabel(receipt.kind, receipt.item_key, receipt.item_name)}
                      </p>
                    </div>
                    <div className="text-left">
                      <p className="text-[9px] font-black uppercase tracking-[0.2em] text-white/50">مقدار ارسالی</p>
                      <p className="mt-0.5 font-mono text-2xl font-black text-cyan-200">{fmtQty(receipt.qty)}</p>
                    </div>
                  </div>
                </div>

                {/* بدنه */}
                <div className="space-y-2.5 px-5 py-4">
                  {/* مسیر انتقال */}
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                    <div className="rounded-xl border border-cyan-400/25 bg-cyan-400/[0.06] p-3">
                      <p className="flex items-center gap-1 text-[9px] font-black text-cyan-300"><Send size={10} /> فرستنده</p>
                      <p className="mt-1 truncate text-xs font-black text-white">{receipt.from_username || 'شما'}</p>
                      <p className="mt-0.5 truncate text-[9px] text-slate-400">
                        {receipt.scope === 'alliance'
                          ? `🏛 ${receipt.from_country_fa?.name_fa || 'خزانهٔ اتحاد'}`
                          : receipt.from_country_fa ? `${receipt.from_country_fa.flag} ${receipt.from_country_fa.name_fa}` : '—'}
                      </p>
                    </div>
                    <motion.div animate={{ x: [0, -4, 0] }} transition={{ duration: 1.2, repeat: Infinity }} className="grid h-9 w-9 place-items-center rounded-full border border-emerald-400/40 bg-emerald-400/15 text-emerald-300">
                      <ArrowLeftRight size={16} />
                    </motion.div>
                    <div className="rounded-xl border border-emerald-400/25 bg-emerald-400/[0.06] p-3 text-left">
                      <p className="flex items-center justify-end gap-1 text-[9px] font-black text-emerald-300"><User size={10} /> گیرنده</p>
                      <p className="mt-1 truncate text-xs font-black text-white">{receipt.to_username || 'گیرنده'}</p>
                      <p className="mt-0.5 truncate text-[9px] text-slate-400">
                        {receipt.to_country_fa ? `${receipt.to_country_fa.flag} ${receipt.to_country_fa.name_fa}` : '—'}
                      </p>
                    </div>
                  </div>

                  {/* جزئیات مالی */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5 text-center">
                      <p className="text-[8px] font-black text-slate-500">مقدار ارسالی</p>
                      <p className="mt-1 font-mono text-sm font-black text-white">{fmtQty(receipt.qty)}</p>
                    </div>
                    <div className="rounded-xl border border-amber-400/25 bg-amber-400/[0.06] p-2.5 text-center">
                      <p className="text-[8px] font-black text-amber-300/80">کارمزد ({fa(round2(receipt.fee_pct))}٪)</p>
                      <p className="mt-1 font-mono text-sm font-black text-amber-300">− {fmtQty(receipt.fee_amount)}</p>
                    </div>
                    <div className="rounded-xl border border-emerald-400/30 bg-emerald-400/[0.08] p-2.5 text-center">
                      <p className="text-[8px] font-black text-emerald-300/80">دریافتی گیرنده</p>
                      <p className="mt-1 font-mono text-sm font-black text-emerald-300">{fmtQty(receipt.received)}</p>
                    </div>
                  </div>

                  {/* جدول جزئیات */}
                  <div className="overflow-hidden rounded-xl border border-white/10 bg-black/30">
                    {[
                      ['نوع اقلام', receipt.kind === 'military' ? '🎖️ تجهیزات نظامی' : '📦 منابع'],
                      ['منبع انتقال', receipt.scope === 'alliance' ? '🏛 خزانهٔ اتحاد' : '👤 حساب شخصی'],
                      ['کارمزد', `${fa(round2(receipt.fee_pct))}٪ — ${fmtQty(receipt.fee_amount)} واحد`],
                      ['کول‌داون بعدی', `${fa(receipt.cooldown_seconds ?? settings.cooldown_seconds)} ثانیه`],
                      ['سطح انتشار', receipt.is_public ? '🌐 همگانی (سایت + تلگرام + روبیکا)' : '🔒 محرمانه (فقط سایت، بین فرستنده و گیرنده)'],
                      ...(receipt.note ? [['یادداشت', receipt.note]] : []),
                      ['زمان ثبت', dateFa(receipt.created_at || new Date().toISOString())],
                    ].map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between gap-3 border-b border-white/5 px-3 py-2 text-[10px] last:border-b-0">
                        <span className="shrink-0 font-bold text-slate-500">{k}</span>
                        <span className="min-w-0 truncate text-left font-bold text-slate-200">{v}</span>
                      </div>
                    ))}
                  </div>

                  {receipt.is_public && receipt.channelText && (
                    <p className={cn('rounded-lg border px-3 py-2 text-[10px] leading-5', receipt.channelText.startsWith('✅') ? 'border-emerald-400/30 bg-emerald-400/[0.07] text-emerald-200' : 'border-amber-400/30 bg-amber-400/[0.07] text-amber-200')}>
                      {receipt.channelText}
                    </p>
                  )}
                  {receipt.is_public && (
                    <p className="flex items-center gap-1 text-[9px] leading-4 text-slate-500">
                      <Globe2 size={11} className="shrink-0 text-emerald-300" /> این انتقال در فید «انتقال‌های همگانی اخیر» همین صفحه برای همهٔ بازیکنان نمایش داده می‌شود.
                    </p>
                  )}
                  {!receipt.is_public && (
                    <p className="flex items-center gap-1 text-[9px] leading-4 text-slate-500">
                      <EyeOff size={11} className="shrink-0 text-amber-300" /> انتقال محرمانه در هیچ کانال یا فید عمومی نمایش داده نمی‌شود.
                    </p>
                  )}

                  <p className="text-center font-mono text-[8px] text-slate-600" dir="ltr">ID: {receipt.id || '—'}</p>

                  <button
                    type="button"
                    onClick={() => setReceipt(null)}
                    className={cn('flex w-full items-center justify-center gap-2 bg-gradient-to-r from-cyan-400 to-fuchsia-500 py-2.5 font-display text-[11px] font-black uppercase tracking-widest text-slate-950 transition hover:brightness-110', CLIP_SM)}
                  >
                    <BadgeCheck size={14} /> بستن رسید
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
