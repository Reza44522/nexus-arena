import { useEffect, useState, useCallback } from 'react';
import { Banknote, ShoppingBag, Backpack, Check, Target } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { cn } from '../utils/cn';

const CLIP = '[clip-path:polygon(0_0,calc(100%-22px)_0,100%_22px,100%_100%,22px_100%,0_calc(100%-22px))]';
const CLIP_SM = '[clip-path:polygon(0_0,calc(100%-12px)_0,100%_12px,100%_100%,12px_100%,0_calc(100%-12px))]';

const TYPE_LABEL = {
  frame: { label: 'قاب آواتار', cls: 'border-cyan-400/40 bg-cyan-400/10 text-cyan-300' },
  title: { label: 'تایتل', cls: 'border-fuchsia-400/40 bg-fuchsia-400/10 text-fuchsia-300' },
  badge: { label: 'بج', cls: 'border-amber-400/40 bg-amber-400/10 text-amber-300' },
  theme: { label: 'تم چت', cls: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' }
};

/* ✅ قیمت WD آیتم (از DB یا تبدیل خودکار) */
const priceWD = (item) => Number(item.price_wd ?? Math.max(1, Math.ceil(Number(item.price) / 10)));

/* ─────────── Store v8 — NEXUS ARMORY با دلار جنگ ─────────── */
export default function Store() {
  const { user } = useAuth();
  const [tab, setTab] = useState('shop');
  const [wd, setWd] = useState(0);
  const [items, setItems] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState('');

  const flash = (m) => { setNotice(m); setTimeout(() => setNotice(''), 3000); };

  const load = useCallback(async () => {
    if (!user?.id) return;
    const [profRes, itemsRes, invRes] = await Promise.all([
      supabase.from('profiles').select('war_dollars').eq('id', user.id).single(),
      supabase.from('store_items').select('*').eq('active', true).order('price_wd', { ascending: true }),
      supabase.from('user_inventory').select('*, item:store_items(*)').eq('user_id', user.id),
    ]);
    setWd(profRes.data?.war_dollars ?? 0);
    setItems(itemsRes.data || []);
    setInventory(invRes.data || []);
    setLoading(false);
  }, [user?.id]);

  /* آپدیت زنده WD و کوله */
  useEffect(() => {
    load();
    const ch = supabase
      .channel('store-' + user?.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'user_inventory', filter: `user_id=eq.${user?.id}` }, () => load())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${user?.id}` }, () => load())
      .subscribe();
    return () => supabase.removeChannel(ch);
  }, [load, user?.id]);

  const ownedIds = new Set(inventory.map((v) => v.item_id));

  const buy = async (item) => {
    setBusy(item.id);
    const { data, error } = await supabase.rpc('buy_item', { p_item_id: item.id });
    if (error) flash('❌ ' + error.message);
    else if (data && data.ok === false) flash('❌ ' + data.error);
    else flash(`✅ «${item.name}» با ${priceWD(item)} WD خریداری شد! 🎉`);
    setBusy(null);
    load();
  };

  const equip = async (item) => {
    setBusy(item.id);
    const { data, error } = await supabase.rpc('equip_item', { p_item_id: item.id });
    if (error) flash('❌ ' + error.message);
    else if (data && data.ok === false) flash('❌ ' + data.error);
    else flash(`✅ «${item.name}» فعال شد!`);
    setBusy(null);
    load();
  };

  return (
    <div className="relative min-h-screen overflow-hidden px-4 pb-16 pt-24">

      {/* صحنه */}

      {/* Toast */}
      {notice && (
        <div className="pointer-events-none fixed left-0 right-0 top-24 z-[70] flex justify-center px-4">
          <div className={cn('border bg-slate-950/95 px-5 py-2.5 text-sm text-white shadow-[0_0_25px_rgba(52,211,153,0.3)]', CLIP_SM)}>
            {notice}
          </div>
        </div>
      )}

      <div className="relative mx-auto max-w-6xl">
        {/* هدر HUD */}
        <div className="mb-8 text-center">
          <p className="flex items-center justify-center gap-2 font-display text-[9px] uppercase tracking-[0.35em] text-emerald-400/80">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
            فروشگاه // اقتصاد جنگ
          </p>
          <h1 className="mt-2 font-display text-3xl font-black tracking-[0.1em] text-white md:text-5xl">
            زرادخانه <span className="text-gradient">نکسوس</span>
          </h1>
          <p className="mt-3 text-sm text-slate-500">همه خریدها فقط با دلار جنگ (WD) — از مالیات، بازار، ماموریت و جنگ WD دربیار!</p>
        </div>

        {/* موجودی WD */}
        <div className={cn('relative mb-8 flex flex-wrap items-center gap-4 border border-emerald-400/30 bg-[#070b18]/85 p-5 backdrop-blur-xl', CLIP)}>
          <span className="pointer-events-none absolute left-2 top-2 h-4 w-4 border-l-2 border-t-2 border-emerald-400/60" />
          <span className="pointer-events-none absolute bottom-2 right-2 h-4 w-4 border-b-2 border-r-2 border-cyan-400/60" />
          <div className="pointer-events-none absolute left-0 right-0 h-px bg-gradient-to-r from-transparent via-emerald-400/50 to-transparent" />
          <div className="relative">
            <span className="absolute inset-0 rounded-xl bg-emerald-400/30 blur-[10px]" />
            <div className={cn('relative grid h-14 w-14 place-items-center bg-gradient-to-br from-emerald-300 to-cyan-600 text-2xl shadow-lg', CLIP_SM)}>💵</div>
          </div>
          <div className="flex-1">
            <p className="font-display text-2xl font-black text-emerald-300">{Number(wd).toLocaleString('fa-IR')} WD</p>
            <p className="text-xs text-slate-400">مالیات روزانه + بازار + ماموریت‌ها + پیروزی در جنگ = درآمد WD</p>
          </div>
          <button onClick={() => (window.location.href = '/missions')} className={cn('flex items-center gap-2 border border-cyan-400/40 bg-cyan-400/10 px-4 py-2.5 text-xs font-bold text-cyan-300 transition hover:bg-cyan-400/20 hover:shadow-[0_0_18px_rgba(34,211,238,0.35)]', CLIP_SM)}>
            <Target size={14} /> برو WD دربیار!
          </button>
        </div>

        {/* تب‌ها */}
        <div className="mb-8 flex flex-wrap gap-2">
          <button onClick={() => setTab('shop')} className={cn('flex items-center gap-2 border px-6 py-3 font-display text-xs font-bold uppercase tracking-wider transition-all', CLIP_SM, tab === 'shop' ? 'border-cyan-400/50 bg-cyan-400/10 text-cyan-300 shadow-[0_0_20px_rgba(34,211,238,0.3)]' : 'border-white/10 bg-white/5 text-slate-400 hover:border-white/25 hover:text-white')}>
            <ShoppingBag size={14} /> فروشگاه
          </button>
          <button onClick={() => setTab('inv')} className={cn('flex items-center gap-2 border px-6 py-3 font-display text-xs font-bold uppercase tracking-wider transition-all', CLIP_SM, tab === 'inv' ? 'border-fuchsia-400/50 bg-fuchsia-400/10 text-fuchsia-300 shadow-[0_0_20px_rgba(232,121,249,0.3)]' : 'border-white/10 bg-white/5 text-slate-400 hover:border-white/25 hover:text-white')}>
            <Backpack size={14} /> کوله‌پشتی من
            {inventory.length > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-fuchsia-500/20 px-1.5 text-[10px] font-bold text-fuchsia-300">{inventory.length}</span>}
          </button>
        </div>

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="relative h-56 overflow-hidden rounded-md bg-white/5">
                <span className="absolute inset-0" style={{ background: 'linear-gradient(90deg, transparent, rgba(34,211,238,.12), transparent)' }} />
              </div>
            ))}
          </div>
        ) : tab === 'shop' ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {items.map((item, i) => {
              const owned = ownedIds.has(item.id);
              const price = priceWD(item);
              const canBuy = wd >= price;
              const t = TYPE_LABEL[item.type] || TYPE_LABEL.badge;
              return (
                <div key={item.id} className={cn('group relative flex flex-col border border-white/10 bg-[#070b18]/85 p-5 text-center backdrop-blur-xl transition-colors hover:border-emerald-400/40 hover:shadow-[0_0_35px_rgba(52,211,153,0.15)]', CLIP)}>
                  <span className="pointer-events-none absolute left-2 top-2 h-3 w-3 border-l-2 border-t-2 border-emerald-400/40 opacity-0 transition-opacity group-hover:opacity-100" />
                  <span className="pointer-events-none absolute bottom-2 right-2 h-3 w-3 border-b-2 border-r-2 border-cyan-400/40 opacity-0 transition-opacity group-hover:opacity-100" />
                  <div className="relative mx-auto">
                    <span className="absolute inset-0 rounded-xl bg-white/10 blur-[12px]" />
                    <div className={cn('relative grid h-16 w-16 place-items-center bg-gradient-to-br text-3xl shadow-lg', item.accent, CLIP_SM)}>{item.icon}</div>
                  </div>
                  <p className="mt-3 font-display text-sm font-bold text-white">{item.name}</p>
                  <p className="mt-1 flex-1 text-[11px] leading-5 text-slate-400">{item.description}</p>
                  <div className="mt-2"><span className={cn('border px-2 py-0.5 text-[9px] font-bold', CLIP_SM, t.cls)}>{t.label}</span></div>
                  <p className="mt-3 font-display text-lg font-black text-emerald-300">💵 {Number(price).toLocaleString('fa-IR')} WD</p>
                  <div className="mt-3">
                    {owned ? (
                      <button onClick={() => setTab('inv')} className={cn('flex w-full items-center justify-center gap-1.5 border border-emerald-400/40 bg-emerald-400/10 py-2 text-xs font-bold text-emerald-300 transition hover:bg-emerald-400/20', CLIP_SM)}>
                        <Check size={13} /> خریداری شد
                      </button>
                    ) : (
                      <button disabled={busy === item.id || !canBuy} onClick={() => buy(item)} className={cn('w-full py-2 text-xs font-black uppercase tracking-wider transition-all disabled:opacity-40', CLIP_SM, canBuy ? 'bg-gradient-to-r from-emerald-400 to-cyan-500 text-slate-950 shadow-[0_0_18px_rgba(52,211,153,0.35)] hover:shadow-[0_0_28px_rgba(52,211,153,0.55)]' : 'border border-white/10 bg-white/5 text-slate-500')}>
                        {busy === item.id ? '⏳ ...' : canBuy ? '🛒 خرید' : '🔒 WD کافی نیست'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : inventory.length === 0 ? (
          <div className={cn('border border-white/10 bg-[#070b18]/80 p-14 text-center text-slate-400', CLIP)}>🎒 کوله‌ات خالیه! از فروشگاه خرید کن.</div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {inventory.map((v, i) => {
              const item = v.item;
              if (!item) return null;
              const t = TYPE_LABEL[item.type] || TYPE_LABEL.badge;
              return (
                <div key={v.id} className={cn('relative flex flex-col border bg-[#070b18]/85 p-5 text-center backdrop-blur-xl', CLIP, v.is_equipped ? 'border-emerald-400/50 shadow-[0_0_35px_rgba(74,222,128,0.2)]' : 'border-white/10')}>
                  {v.is_equipped && <span className="pointer-events-none absolute left-0 right-0 top-0 h-px bg-gradient-to-r from-transparent via-emerald-400/70 to-transparent" />}
                  <div className={cn('mx-auto grid h-16 w-16 place-items-center bg-gradient-to-br text-3xl shadow-lg', item.accent, CLIP_SM)}>{item.icon}</div>
                  <p className="mt-3 font-display text-sm font-bold text-white">{item.name}</p>
                  <div className="mt-2"><span className={cn('border px-2 py-0.5 text-[9px] font-bold', CLIP_SM, t.cls)}>{t.label}</span></div>
                  <div className="mt-3">
                    {v.is_equipped ? (
                      <span className={cn('inline-flex items-center gap-1.5 border border-emerald-400/40 bg-emerald-400/10 px-4 py-2 text-xs font-bold text-emerald-300', CLIP_SM)}>
                        <Check size={13} /> فعال
                      </span>
                    ) : (
                      <button disabled={busy === item.id} onClick={() => equip(item)} className={cn('w-full bg-gradient-to-r from-cyan-400 to-fuchsia-500 py-2 text-xs font-black uppercase tracking-wider text-slate-950 shadow-[0_0_18px_rgba(34,211,238,0.35)] transition-all hover:shadow-[0_0_28px_rgba(34,211,238,0.55)] disabled:opacity-40', CLIP_SM)}>
                        فعال‌سازی
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}