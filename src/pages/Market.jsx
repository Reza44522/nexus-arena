import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Activity, ArrowDownRight, ArrowUpRight, Bell, Briefcase, CheckCircle2,
  ChevronDown, Flame, Gauge, Info, Lock, Package, RefreshCw, Search,
  Snowflake, Star, TrendingDown, TrendingUp, Wallet, X
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { toFa, fmtNum } from '../data/countries';
import { cn } from '../utils/cn';

const STYLE = `
@keyframes mkt-ticker {0%{transform:translateX(0)}100%{transform:translateX(-50%)}}
@keyframes mkt-flash-up {0%{background-color:rgba(16,185,129,.28)}100%{background-color:transparent}}
@keyframes mkt-flash-down {0%{background-color:rgba(239,68,68,.28)}100%{background-color:transparent}}
@keyframes mkt-pulse {0%,100%{opacity:1;transform:scale(1)}50%{opacity:.3;transform:scale(.8)}}
@keyframes mkt-scan {0%{top:-10%}100%{top:110%}}
@keyframes mkt-glow {0%,100%{box-shadow:0 0 16px rgba(34,211,238,.2)}50%{box-shadow:0 0 34px rgba(34,211,238,.5)}}
@keyframes mkt-float {0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}
@keyframes mkt-shine {0%{background-position:-200% 0}100%{background-position:200% 0}}
.mkt-ticker{animation:mkt-ticker 45s linear infinite}
.mkt-ticker:hover{animation-play-state:paused}
.mkt-flash-up{animation:mkt-flash-up .7s ease-out}
.mkt-flash-down{animation:mkt-flash-down .7s ease-out}
.mkt-pulse{animation:mkt-pulse 1.5s ease-in-out infinite}
.mkt-scan{animation:mkt-scan 5s linear infinite}
.mkt-glow{animation:mkt-glow 3s ease-in-out infinite}
.mkt-float{animation:mkt-float 5s ease-in-out infinite}
.mkt-shine{background:linear-gradient(110deg,transparent 40%,rgba(255,255,255,.12) 50%,transparent 60%);background-size:200% 100%;animation:mkt-shine 3.5s linear infinite}
@media (prefers-reduced-motion: reduce){
  .mkt-ticker,.mkt-scan,.mkt-float,.mkt-glow,.mkt-shine{animation:none!important}
}
`;

/* ─────────── helpers ─────────── */
const n = (v, d = 0) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : d;
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/* جلوگیری از معلق ماندن بی‌پایان درخواست‌ها روی شبکهٔ کند */
const timeoutSignal = (ms = 12000) => {
  try {
    if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) return AbortSignal.timeout(ms);
    const c = new AbortController();
    setTimeout(() => c.abort(), ms);
    return c.signal;
  } catch { return undefined; }
};
const fmtPrice = (v) => n(v).toLocaleString('fa-IR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtPct = (v) => toFa(Math.abs(n(v)).toFixed(2));
const signedPct = (v, digits = 1) => `${n(v) >= 0 ? '+' : '−'}${toFa(Math.abs(n(v)).toFixed(digits))}٪`;

/* بعضی ردیف‌های resources فقط Variation Selector دارند و آیکن خالی دیده می‌شود */
const FALLBACK_ICONS = {
  copper: '🟠', gas: '🔥', gold: '🥇', iron: '⛓️',
  oil: '🛢️', silver: '🥈', uranium: '☢️', wood: '🪵',
};
const iconOf = (r) => {
  const raw = String(r?.icon || '').replace(/\uFE0F/g, '').trim();
  if (raw) return r.icon;
  return FALLBACK_ICONS[r?.symbol] || '🪙';
};
const timeFa = (ts) => {
  const t = new Date(ts).getTime();
  if (!Number.isFinite(t)) return '—';
  try { return new Date(t).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }); } catch { return '—'; }
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function useFlash(value) {
  const prev = useRef(n(value));
  const [flash, setFlash] = useState(null);
  useEffect(() => {
    const next = n(value);
    if (prev.current !== next) {
      setFlash(next > prev.current ? 'up' : 'down');
      prev.current = next;
      const t = setTimeout(() => setFlash(null), 700);
      return () => clearTimeout(t);
    }
  }, [value]);
  return flash;
}

/* عدد انیمیشنی با حفظ اعشار */
function AnimatedNumber({ value, decimals = 0, className }) {
  const target = n(value);
  const [disp, setDisp] = useState(target);
  const fromRef = useRef(target);
  const rafRef = useRef(0);
  useEffect(() => {
    cancelAnimationFrame(rafRef.current);
    const from = fromRef.current;
    const to = target;
    if (Math.abs(from - to) < 1e-9) {
      fromRef.current = to;
      setDisp(to);
      return;
    }
    const start = performance.now();
    const dur = 700;
    const step = (t) => {
      const p = Math.min(1, (t - start) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      const v = from + (to - from) * e;
      fromRef.current = v;
      setDisp(v);
      if (p < 1) rafRef.current = requestAnimationFrame(step);
      else fromRef.current = to;
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [target]);
  const text = decimals > 0
    ? Number(disp).toLocaleString('fa-IR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    : fmtNum(Math.round(disp));
  return <span className={className}>{text}</span>;
}

/* اسپارک‌لاین با گرادیان و رزولوشن رتینا */
function Sparkline({ points, up, w = 88, h = 28 }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const pts = (points || []).map((p) => n(p)).filter((p) => p > 0);
    if (pts.length < 2) {
      ctx.strokeStyle = 'rgba(148,163,184,.18)';
      ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
      return;
    }
    const min = Math.min(...pts), max = Math.max(...pts), rg = (max - min) || 1;
    const xy = pts.map((p, i) => [(i / (pts.length - 1)) * (w - 4), h - 3 - ((p - min) / rg) * (h - 6)]);
    const col = up ? '#34d399' : '#f87171';
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, up ? 'rgba(16,185,129,.30)' : 'rgba(239,68,68,.30)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.beginPath();
    xy.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.lineTo(w - 4, h); ctx.lineTo(0, h); ctx.closePath();
    ctx.fillStyle = grad; ctx.fill();
    ctx.beginPath();
    ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
    xy.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    const [lx, ly] = xy[xy.length - 1];
    ctx.fillStyle = col;
    ctx.shadowColor = col; ctx.shadowBlur = 6;
    ctx.beginPath(); ctx.arc(lx, ly, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
  }, [points, up, w, h]);
  return <canvas ref={ref} style={{ width: w, height: h }} className="shrink-0" />;
}

/* چارت کندلی زنده با کراس‌هیر */
function CandlesChart({ candles, height = 340 }) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const [w, setW] = useState(800);
  const [hover, setHover] = useState(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(300, el.clientWidth || 800)));
    ro.observe(el);
    setW(Math.max(300, el.clientWidth || 800));
    return () => ro.disconnect();
  }, []);

  const data = useMemo(() => (candles || []).map((c) => {
    const open = n(c.open), close = n(c.close);
    return {
      open, close,
      high: n(c.high) > 0 ? n(c.high) : Math.max(open, close),
      low: n(c.low) > 0 ? n(c.low) : Math.min(open, close),
      volume: n(c.volume),
      timestamp: c.timestamp,
    };
  }).filter((c) => c.close > 0 && c.high > 0 && c.low > 0), [candles]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || data.length < 2) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.round(w * dpr);
    c.height = Math.round(height * dpr);
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, height);

    const padTop = 10, padBottom = 22, volH = height * 0.15;
    const bodyH = height - padTop - padBottom - volH - 6;
    let min = Math.min(...data.map((k) => k.low));
    let max = Math.max(...data.map((k) => k.high));
    if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
      min = Math.max(0, min * 0.99); max = max * 1.01 + 0.01;
    }
    const padding = (max - min) * 0.04 || 1;
    min -= padding; max += padding;
    const rg = (max - min) || 1;
    const spacing = w / data.length;
    const cw = clamp(spacing * 0.62, 2, 26);
    const yOf = (p) => padTop + bodyH - ((p - min) / rg) * bodyH;

    ctx.lineWidth = 1;
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (let i = 0; i <= 4; i++) {
      const y = padTop + (bodyH / 4) * i;
      ctx.strokeStyle = 'rgba(148,163,184,.07)';
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    for (let i = 0; i <= 5; i++) {
      const x = (w / 5) * i;
      ctx.strokeStyle = 'rgba(148,163,184,.045)';
      ctx.beginPath(); ctx.moveTo(x, padTop); ctx.lineTo(x, padTop + bodyH); ctx.stroke();
    }

    const maxVol = Math.max(...data.map((k) => k.volume), 1);
    data.forEach((k, i) => {
      const x = i * spacing + spacing / 2;
      const vh = (k.volume / maxVol) * (volH - 2);
      ctx.fillStyle = k.close >= k.open ? 'rgba(16,185,129,.28)' : 'rgba(239,68,68,.28)';
      ctx.fillRect(x - cw / 2, height - padBottom - vh, cw, vh);
    });

    /* کلیپ ناحیهٔ کندل‌ها تا دادهٔ پرت از کادر بیرون نزند */
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, padTop, w, bodyH);
    ctx.clip();
    data.forEach((k, i) => {
      const x = i * spacing + spacing / 2;
      const col = k.close >= k.open ? '#10b981' : '#ef4444';
      const yO = yOf(k.open), yC = yOf(k.close), yH = yOf(k.high), yL = yOf(k.low);
      ctx.strokeStyle = col; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(x, yH); ctx.lineTo(x, yL); ctx.stroke();
      ctx.fillStyle = col;
      ctx.fillRect(x - cw / 2, Math.min(yO, yC), cw, Math.max(Math.abs(yC - yO), 1.5));
    });
    ctx.restore();

    // price labels after candles so they stay readable
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '10px ui-monospace, monospace';
    for (let i = 0; i <= 4; i++) {
      const y = padTop + (bodyH / 4) * i;
      const text = toFa((max - (rg / 4) * i).toFixed(2));
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(2,6,23,.72)';
      ctx.fillRect(0, y - 7, tw + 8, 14);
      ctx.fillStyle = 'rgba(148,163,184,.62)';
      ctx.fillText(text, 4, y);
    }

    const idxs = [...new Set([0, Math.floor((data.length - 1) / 3), Math.floor(((data.length - 1) * 2) / 3), data.length - 1])];
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(148,163,184,.5)';
    ctx.font = '9px ui-monospace, monospace';
    idxs.forEach((i) => {
      const x = clamp(i * spacing + spacing / 2, 22, w - 22);
      ctx.fillText(timeFa(data[i].timestamp), x, height - 7);
    });

    const last = data[data.length - 1];
    const ly = yOf(last.close);
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(251,191,36,.75)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, ly); ctx.lineTo(w, ly); ctx.stroke();
    ctx.setLineDash([]);
    const tagW = 76;
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(w - tagW, ly - 10, tagW, 20);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 10px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(toFa(last.close.toFixed(2)), w - tagW + 5, ly + 4);

    if (hover != null && data[hover]) {
      const x = hover * spacing + spacing / 2;
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(34,211,238,.4)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, padTop); ctx.lineTo(x, padTop + bodyH); ctx.stroke();
      const hy = yOf(data[hover].close);
      ctx.strokeStyle = 'rgba(34,211,238,.22)';
      ctx.beginPath(); ctx.moveTo(0, hy); ctx.lineTo(w, hy); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 1.5;
      const hyO = yOf(data[hover].open), hyC = yOf(data[hover].close);
      ctx.strokeRect(x - cw / 2 - 1, Math.min(hyO, hyC) - 1, cw + 2, Math.max(Math.abs(hyC - hyO), 2) + 2);
    }
  }, [data, w, height, hover]);

  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!data.length || rect.width <= 0) return;
    const i = clamp(Math.floor(((e.clientX - rect.left) / rect.width) * data.length), 0, data.length - 1);
    setHover(i);
  };

  const hc = hover != null ? data[hover] : null;
  const hoverX = hc ? (hover + 0.5) * (w / data.length) : 0;

  return (
    <div ref={wrapRef} className="relative w-full select-none overflow-hidden rounded-lg" style={{ height }}>
      <canvas
        ref={canvasRef}
        className="block w-full cursor-crosshair"
        style={{ height }}
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
      />
      <div className="mkt-scan pointer-events-none absolute left-0 h-[2px] w-full bg-gradient-to-r from-transparent via-cyan-400/40 to-transparent" />
      <div className="pointer-events-none absolute right-2 top-2 flex items-center gap-1 rounded bg-black/60 px-2 py-0.5 text-[9px] font-bold text-emerald-300">
        <span className="mkt-pulse h-1.5 w-1.5 rounded-full bg-emerald-400" /> زنده
      </div>
      {data.length < 2 && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-[10px] text-slate-500">
          دادهٔ کافی برای نمودار وجود ندارد
        </div>
      )}
      {hc && (
        <div
          className="pointer-events-none absolute top-8 z-10 w-[176px] rounded-lg border border-cyan-400/30 bg-black/90 p-2 text-[9px] shadow-[0_10px_30px_rgba(0,0,0,.5)]"
          style={{ left: clamp(hoverX - 88, 6, Math.max(6, w - 182)) }}
        >
          <p className="mb-1 flex items-center justify-between border-b border-white/10 pb-1 font-mono text-slate-400">
            <span>{timeFa(hc.timestamp)}</span>
            <span>{toFa(hover + 1)}/{toFa(data.length)}</span>
          </p>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 font-mono">
            <span className="text-slate-500">باز <b className="text-slate-200">{fmtPrice(hc.open)}</b></span>
            <span className="text-slate-500">بسته <b className={hc.close >= hc.open ? 'text-emerald-300' : 'text-red-300'}>{fmtPrice(hc.close)}</b></span>
            <span className="text-slate-500">بالا <b className="text-emerald-300">{fmtPrice(hc.high)}</b></span>
            <span className="text-slate-500">پایین <b className="text-red-300">{fmtPrice(hc.low)}</b></span>
          </div>
        </div>
      )}
    </div>
  );
}

/* نوار تیکر */
function TickerTape({ resources, onPick, marketOpen, changes }) {
  if (!resources.length) return null;
  const items = [...resources, ...resources];
  return (
    <div className="relative overflow-hidden rounded-lg border border-cyan-400/20 bg-black/70 py-2 backdrop-blur">
      <div
        className="pointer-events-none absolute inset-0 z-10"
        style={{ background: 'linear-gradient(90deg, rgba(0,0,0,.92), transparent 7%, transparent 93%, rgba(0,0,0,.92))' }}
      />
      <span className={cn('absolute right-2 top-1/2 z-20 -translate-y-1/2 rounded px-1.5 py-0.5 text-[8px] font-black',
        marketOpen ? 'bg-emerald-400/15 text-emerald-300' : 'bg-red-400/15 text-red-300')}>
        {marketOpen ? 'LIVE' : 'CLOSED'}
      </span>
      {/* dir=ltr: ریبون باید از چپ شروع شود؛ در RTL کل محتوا بیرون کادر می‌افتاد */}
      <div dir="ltr" className="overflow-hidden pr-14">
        <div className="mkt-ticker flex w-max gap-8">
          {items.map((r, i) => {
            const ch = n(changes?.[r.id]);
            return (
              <button key={r.id + '-' + i} onClick={() => onPick(r)} className="flex shrink-0 items-center gap-2 text-[11px] font-bold hover:opacity-80">
                <span className="text-base">{iconOf(r)}</span>
                <span className="text-slate-300">{r.symbol}</span>
                <span className="font-mono text-white">{fmtPrice(r.current_price)}</span>
                <span className={cn('flex items-center gap-0.5', ch >= 0 ? 'text-emerald-400' : 'text-red-400')}>
                  {ch >= 0 ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
                  {fmtPct(ch)}٪
                </span>
                {r.frozen && <Snowflake size={11} className="text-cyan-300" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* عمق بازار + فشار واقعی معاملات اخیر */
function MarketDepth({ resource, trades }) {
  const price = Math.max(n(resource?.current_price), 0.01);
  const vol = Math.max(n(resource?.volatility), 0.005);
  const vol24 = Math.max(n(resource?.volume_24h), 1000);

  const book = useMemo(() => {
    const step = Math.max(price * Math.max(vol, 0.005) * 0.12, 0.01);
    const base = Math.max(vol24 / 160, 2);
    const make = (side) => Array.from({ length: 7 }, (_, i) => {
      const seed = Math.sin((i + 1) * 12.9898 + price * 0.73 + (side === 'ask' ? 4.2 : 0)) * 43758.5453;
      const rnd = seed - Math.floor(seed);
      const dist = (i + 1) * (0.75 + rnd * 0.6) * step;
      return { p: Math.max(side === 'ask' ? price + dist : price - dist, 0.01), amt: base * (0.45 + rnd * 1.55) * (1 - i * 0.05) };
    });
    const asks = make('ask').reverse();
    const bids = make('bid');
    const max = Math.max(...asks.map((a) => a.amt), ...bids.map((b) => b.amt), 1);
    return { asks, bids, max, step };
  }, [price, vol, vol24]);

  const pressure = useMemo(() => {
    let buy = 0, sell = 0;
    (trades || []).forEach((t) => {
      const total = n(t.total) || n(t.price) * n(t.amount);
      if (t.buyer_id && !t.seller_id) buy += total;
      else if (t.seller_id && !t.buyer_id) sell += total;
    });
    const sum = buy + sell;
    return { buy, sell, pct: sum > 0 ? (buy / sum) * 100 : 50, sum };
  }, [trades]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2 text-center text-[9px]">
        <div className="rounded border border-white/10 bg-white/5 p-1.5">
          <p className="text-slate-500">وسط بازار</p>
          <p className="font-mono font-bold text-amber-300">{fmtPrice(price)}</p>
        </div>
        <div className="rounded border border-white/10 bg-white/5 p-1.5">
          <p className="text-slate-500">اسپرد</p>
          <p className="font-mono font-bold text-slate-300">{fmtPrice(book.step * 2)}</p>
        </div>
        <div className="rounded border border-white/10 bg-white/5 p-1.5">
          <p className="text-slate-500">نمونهٔ معاملات</p>
          <p className="font-mono font-bold text-cyan-300">{pressure.sum > 0 ? fmtNum(pressure.sum.toFixed(0)) + ' WD' : '—'}</p>
        </div>
      </div>

      <div className="rounded-lg border border-white/10 bg-white/5 p-2.5">
        <div className="mb-1 flex items-center justify-between text-[9px] font-bold">
          <span className="text-emerald-300">فشار خرید {toFa(pressure.pct.toFixed(0))}٪</span>
          <span className="text-red-300">فروش {toFa((100 - pressure.pct).toFixed(0))}٪</span>
        </div>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-red-500/25">
          <div className="h-full bg-gradient-to-l from-emerald-400 to-teal-300 transition-all duration-700" style={{ width: `${pressure.pct}%` }} />
        </div>
        <p className="mt-1 text-[8px] text-slate-500">بر اساس معاملات واقعی اخیر — عمق، شبیه‌سازی است</p>
      </div>

      <div className="grid grid-cols-2 gap-3 text-[10px]">
        <div>
          <p className="mb-1 flex items-center gap-1 font-black text-red-300"><ArrowUpRight size={10} /> فروشندگان</p>
          <div className="space-y-0.5">
            {book.asks.map((a, i) => (
              <div key={i} className="relative flex justify-between overflow-hidden rounded px-1.5 py-0.5 font-mono">
                <div className="absolute inset-y-0 right-0 rounded bg-red-500/15" style={{ width: `${(a.amt / book.max) * 100}%` }} />
                <span className="relative text-red-300">{fmtPrice(a.p)}</span>
                <span className="relative text-slate-400">{fmtNum(a.amt.toFixed(0))}</span>
              </div>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1 flex items-center gap-1 font-black text-emerald-300"><ArrowDownRight size={10} /> خریداران</p>
          <div className="space-y-0.5">
            {book.bids.map((b, i) => (
              <div key={i} className="relative flex justify-between overflow-hidden rounded px-1.5 py-0.5 font-mono">
                <div className="absolute inset-y-0 right-0 rounded bg-emerald-500/15" style={{ width: `${(b.amt / book.max) * 100}%` }} />
                <span className="relative text-emerald-300">{fmtPrice(b.p)}</span>
                <span className="relative text-slate-400">{fmtNum(b.amt.toFixed(0))}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <p className="flex items-start gap-1 text-[8px] leading-4 text-slate-500">
        <Info size={9} className="mt-0.5 shrink-0" />
        عمق بازار از نوسان و حجم ۲۴ساعته شبیه‌سازی می‌شود؛ فشار خرید/فروش از معاملات واقعی محاسبه شده است.
      </p>
    </div>
  );
}

/* مودال ساخت هشدار قیمت */
function AlertsModal({ open, resource, livePrice, onClose, onCreate }) {
  const [dir, setDir] = useState('above');
  const [price, setPrice] = useState(0);
  const live = Math.max(n(livePrice), 0);

  useEffect(() => {
    if (open) {
      setDir('above');
      setPrice(Number((live * 1.01).toFixed(2)));
    }
    // فقط هنگام باز شدن؛ تغییر زندهٔ قیمت نباید ورودی کاربر را پاک کند
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, resource?.id]);

  useEffect(() => {
    if (!open) return;
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = old;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const chooseDir = (d) => {
    setDir(d);
    setPrice(Number((live * (1 + (d === 'above' ? 0.01 : -0.01))).toFixed(2)));
  };
  const valid = n(price) > 0;
  const submit = () => {
    if (!valid || !resource) return;
    onCreate({ price: n(price), dir });
  };

  return (
    <AnimatePresence>
      {open && resource && (
        <>
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[20000] bg-black/75 backdrop-blur-sm"
          />
          <div className="fixed inset-0 z-[20001] grid place-items-center p-4">
            <motion.div
              role="dialog" aria-modal="true" aria-label="هشدار قیمت"
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 320, damping: 26 }}
              className="w-full max-w-sm overflow-hidden rounded-2xl border border-amber-400/30 bg-[#080d16] shadow-[0_30px_90px_rgba(0,0,0,.8)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-white/10 bg-amber-400/5 px-4 py-3">
                <p className="flex items-center gap-2 font-display text-sm font-black text-amber-300">
                  <Bell size={15} /> هشدار قیمت
                </p>
                <button onClick={onClose} aria-label="بستن" className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white">
                  <X size={16} />
                </button>
              </div>

              <div className="space-y-3 p-4">
                <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3 py-2">
                  <span className="flex items-center gap-2 text-xs font-bold text-white">
                    <span className="text-lg">{iconOf(resource)}</span> {resource.name_fa} <span className="text-[9px] text-slate-500">{resource.symbol}</span>
                  </span>
                  <span className="font-mono text-xs font-bold text-amber-300">{fmtPrice(live)}</span>
                </div>

                <div>
                  <p className="mb-1 text-[10px] text-slate-500">وقتی قیمت…</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button onClick={() => chooseDir('above')}
                      className={cn('flex items-center justify-center gap-1 rounded-lg border py-2 text-[11px] font-bold transition',
                        dir === 'above' ? 'border-emerald-400/50 bg-emerald-400/15 text-emerald-300' : 'border-white/10 bg-white/5 text-slate-400 hover:bg-white/10')}>
                      <ArrowUpRight size={13} /> بالاتر رفت
                    </button>
                    <button onClick={() => chooseDir('below')}
                      className={cn('flex items-center justify-center gap-1 rounded-lg border py-2 text-[11px] font-bold transition',
                        dir === 'below' ? 'border-red-400/50 bg-red-400/15 text-red-300' : 'border-white/10 bg-white/5 text-slate-400 hover:bg-white/10')}>
                      <ArrowDownRight size={13} /> پایین‌تر آمد
                    </button>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[10px] text-slate-500">قیمت هدف (USD)</label>
                  <input
                    type="number" step="0.01" min="0.01" value={price} autoFocus dir="ltr"
                    onChange={(e) => setPrice(parseFloat(e.target.value) || 0)}
                    className="w-full rounded-lg border border-white/10 bg-black/60 px-3 py-2 text-left font-mono text-sm text-white outline-none focus:border-amber-400/60"
                  />
                  <div className="mt-2 flex gap-1.5">
                    {[1, 2, 5].map((p) => {
                      const delta = dir === 'above' ? p : -p;
                      return (
                        <button key={p} onClick={() => setPrice(Number((live * (1 + delta / 100)).toFixed(2)))}
                          className="flex-1 rounded border border-white/10 bg-white/5 py-1 text-[9px] font-bold text-slate-300 transition hover:border-amber-400/40 hover:text-amber-300">
                          {dir === 'above' ? '+' : '−'}{toFa(p)}٪
                        </button>
                      );
                    })}
                  </div>
                </div>

                <p className="flex items-start gap-1 text-[9px] leading-4 text-slate-500">
                  <Info size={10} className="mt-0.5 shrink-0" />
                  هشدار فقط تا زمانی که صفحهٔ بازار باز باشد بررسی می‌شود و در همین مرورگر ذخیره می‌شود.
                </p>

                <div className="flex gap-2 pt-1">
                  <button onClick={submit} disabled={!valid}
                    className="flex-1 rounded-lg bg-gradient-to-r from-amber-400 to-orange-400 py-2.5 font-display text-xs font-black text-slate-950 transition disabled:opacity-40">
                    ثبت هشدار
                  </button>
                  <button onClick={onClose}
                    className="rounded-lg border border-white/10 bg-white/5 px-4 py-2.5 text-xs font-bold text-slate-300 hover:bg-white/10">
                    انصراف
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
}

/* پنل معامله */
function TradePanel({ resource, balance, holdings, marketOpen, onDone }) {
  const [type, setType] = useState('buy');
  const [amount, setAmount] = useState(10);
  const [lockMarket, setLockMarket] = useState(true);
  const [manualPrice, setManualPrice] = useState(() => n(resource?.current_price));
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(0);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  if (!marketOpen) {
    return (
      <div className="rounded-xl border-2 border-red-500/40 bg-red-500/10 p-6 text-center backdrop-blur">
        <Lock size={28} className="mx-auto text-red-300" />
        <p className="mt-2 font-display text-sm font-black text-red-300">بازار بسته است</p>
        <p className="mt-1 text-[10px] leading-5 text-slate-400">خرید و فروش تا باز شدن بازار توسط ادمین غیرفعال است.</p>
      </div>
    );
  }

  const live = Math.max(n(resource?.current_price), 0);
  const manual = n(manualPrice);
  const minPrice = type === 'buy' ? live : live * 0.975;
  const maxPrice = type === 'buy' ? live * 1.025 : live;
  const manualValid = lockMarket || (manual > 0 && manual >= minPrice - 1e-9 && manual <= maxPrice + 1e-9);
  const price = lockMarket ? live : (manual > 0 ? manual : 0);
  const effPrice = price;
  const amt = Math.max(n(amount), 0);
  const total = amt * effPrice;
  const max = type === 'buy' ? (price > 0 ? balance / price : 0) : holdings;
  const over = type === 'buy' ? total > balance + 1e-9 : amt > holdings + 1e-9;
  const dev = live > 0 ? ((price - live) / live) * 100 : 0;
  const canSubmit = !busy && amt > 0 && price > 0 && manualValid && !over;

  const setPct = (p) => setAmount(Math.floor((max * p) / 100 * 100) / 100);
  const setMax = () => setAmount(Math.floor(max * 100) / 100);

  const toggleManual = () => {
    setLockMarket((v) => !v);
    setManualPrice(Number(live.toFixed(2)));
  };

  const changeType = (next) => {
    setType(next);
    if (!lockMarket) setManualPrice(Number(live.toFixed(2)));
  };

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    const qty = Number(amt.toFixed(4));
    const px = Number(effPrice.toFixed(4));
    const { data, error } = await supabase.rpc(type === 'buy' ? 'buy_resource' : 'sell_resource', {
      p_resource_id: resource.id,
      p_amount: qty,
      p_price: px,
    }).abortSignal(timeoutSignal(20000));
    setBusy(false);
    clearTimeout(toastTimer.current);
    if (error) setToast({ ok: false, msg: error.message });
    else if (data?.ok === false) setToast({ ok: false, msg: data.error || 'معامله انجام نشد' });
    else {
      setToast({ ok: true, msg: `${type === 'buy' ? 'خرید' : 'فروش'} ${fmtNum(qty)} ${resource.symbol} ثبت شد` });
      onDone?.();
    }
    toastTimer.current = setTimeout(() => setToast(null), 4500);
  };

  return (
    <div className="relative overflow-hidden rounded-xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur">
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className={cn('mb-3 flex items-start gap-2 rounded-lg border p-2 text-[10px] font-bold leading-5',
              toast.ok ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : 'border-red-400/40 bg-red-400/10 text-red-300')}
          >
            {toast.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <X size={14} className="mt-0.5 shrink-0" />}
            <span className="break-all">{toast.msg}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mb-4 grid grid-cols-2 gap-2">
        <button onClick={() => changeType('buy')}
          className={cn('rounded-lg py-2.5 font-display text-xs font-black tracking-widest transition-all',
            type === 'buy' ? 'bg-gradient-to-r from-emerald-500 to-teal-400 text-slate-950 shadow-[0_0_20px_rgba(16,185,129,.4)]' : 'bg-white/5 text-slate-400 hover:bg-white/10')}>
          خرید LONG
        </button>
        <button onClick={() => changeType('sell')}
          className={cn('rounded-lg py-2.5 font-display text-xs font-black tracking-widest transition-all',
            type === 'sell' ? 'bg-gradient-to-r from-red-500 to-rose-400 text-slate-950 shadow-[0_0_20px_rgba(239,68,68,.4)]' : 'bg-white/5 text-slate-400 hover:bg-white/10')}>
          فروش SELL
        </button>
      </div>

      <div className="mb-2 flex items-center justify-between rounded-lg border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-[10px]">
        <span className="flex items-center gap-1 text-slate-400"><Wallet size={11} /> کیف پول</span>
        <AnimatedNumber value={balance} decimals={2} className="font-mono font-black text-amber-300" />
      </div>
      <div className="mb-3 flex items-center justify-between text-[10px]">
        <span className="text-slate-500">موجودی {resource.symbol}</span>
        <span className="font-mono font-bold text-cyan-300">{fmtNum(holdings.toFixed(2))}</span>
      </div>

      <div className="mb-1 flex items-center justify-between">
        <label className="text-[10px] text-slate-500">مقدار</label>
        <button onClick={setMax} className="text-[9px] font-bold text-cyan-300 hover:text-cyan-200">
          حداکثر {fmtNum(max.toFixed(2))}
        </button>
      </div>
      <input
        type="number" value={amount} min="0" step="any" inputMode="decimal" dir="ltr"
        onChange={(e) => setAmount(Math.max(0, parseFloat(e.target.value) || 0))}
        className="mb-2 w-full rounded-lg border border-white/10 bg-black/50 px-3 py-2 text-left font-mono text-sm text-white outline-none focus:border-cyan-400/50"
      />

      <div className="mb-3 grid grid-cols-4 gap-1">
        {[25, 50, 75, 100].map((p) => (
          <button key={p} onClick={() => setPct(p)} disabled={max <= 0}
            className="rounded border border-white/10 bg-white/5 py-1 text-[9px] font-bold text-slate-300 transition hover:border-cyan-400/40 hover:text-cyan-300 disabled:opacity-30">
            {toFa(p)}٪
          </button>
        ))}
      </div>

      <div className="mb-3 rounded-lg border border-white/10 bg-black/40 p-2.5">
        <div className="flex items-center justify-between">
          <button onClick={toggleManual}
            className={cn('flex items-center gap-1 text-[10px] font-bold', lockMarket ? 'text-emerald-300' : 'text-amber-300')}>
            {lockMarket ? <Lock size={11} /> : <Gauge size={11} />}
            {lockMarket ? 'قیمت زندهٔ بازار' : 'تلورانس لغزش'}
          </button>
          <span className="font-mono text-sm font-black text-white">{fmtPrice(live)}</span>
        </div>
        {!lockMarket && (
          <div className="mt-2 space-y-1">
            <input
              type="number" step="0.01" min="0.01" value={manualPrice} dir="ltr"
              onChange={(e) => setManualPrice(parseFloat(e.target.value) || 0)}
              className={cn('w-full rounded border bg-black/60 px-2 py-1.5 text-left font-mono text-xs text-white outline-none',
                manualValid ? 'border-white/10 focus:border-amber-400/50' : 'border-red-400/60')}
            />
            <div className="flex items-center justify-between text-[9px]">
              <span className={manualValid ? 'text-slate-500' : 'text-red-300'}>
                مجاز: {fmtPrice(minPrice)} تا {fmtPrice(maxPrice)}
              </span>
              <span className={cn('font-mono font-bold', Math.abs(dev) < 0.01 ? 'text-slate-500' : dev > 0 ? 'text-emerald-300' : 'text-red-300')}>
                {dev >= 0 ? '+' : '−'}{fmtPct(dev)}٪
              </span>
            </div>
            <p className="text-[8px] leading-4 text-slate-500">
              خرید فقط با قیمت ≥ بازار و فروش فقط با قیمت ≤ بازار مجاز است؛ برای جلوگیری از لغزش.
            </p>
          </div>
        )}
      </div>

      <div className="mb-2 space-y-1 rounded-lg border border-white/10 bg-white/5 p-3 text-[10px]">
        <div className="flex justify-between"><span className="text-slate-500">{type === 'buy' ? 'مبلغ پرداختی' : 'دریافتی (قبل از کارمزد)'}</span><span className="font-mono font-bold text-white">{fmtNum(total.toFixed(2))} WD</span></div>
        <div className="flex justify-between"><span className="text-slate-500">قیمت اجرا</span><span className="font-mono text-slate-300">{fmtPrice(effPrice)}</span></div>
      </div>

      {over && (
        <p className="mb-2 rounded border border-red-400/30 bg-red-400/10 px-2 py-1 text-[9px] font-bold text-red-300">
          {type === 'buy' ? 'موجودی کیف پول برای این معامله کافی نیست.' : 'موجودی این منبع کافی نیست.'}
        </p>
      )}

      <motion.button whileTap={{ scale: 0.97 }} onClick={submit} disabled={!canSubmit}
        className={cn('mkt-glow w-full rounded-lg py-3.5 font-display text-sm font-black tracking-widest text-slate-950 transition disabled:opacity-40',
          type === 'buy' ? 'bg-gradient-to-r from-emerald-400 to-cyan-400' : 'bg-gradient-to-r from-red-500 to-orange-400')}>
        {busy ? '⏳ در حال اجرا...' : type === 'buy' ? '⚡ خرید آنی' : '⚡ فروش آنی'}
      </motion.button>
    </div>
  );
}

/* ردیف منبع با فلش قیمت */
function ResourceRow({ r, active, watched, points, ch, onSelect, onWatch }) {
  const flash = useFlash(r.current_price);
  return (
    <motion.div
      whileHover={{ x: -2 }}
      onClick={onSelect}
      className={cn('group relative flex w-full cursor-pointer items-center gap-2 overflow-hidden rounded-lg border p-2.5 text-right transition-colors',
        active ? 'border-cyan-400/50 bg-cyan-400/10 shadow-[0_0_18px_rgba(34,211,238,.22)]' : 'border-white/10 bg-white/[0.03] hover:border-white/25',
        flash === 'up' && 'mkt-flash-up', flash === 'down' && 'mkt-flash-down')}
    >
      {active && <span className="absolute inset-y-1 right-0 w-0.5 rounded-full bg-cyan-400" />}
      <button
        onClick={(e) => { e.stopPropagation(); onWatch(); }}
        aria-label="افزودن به علاقه‌مندی"
        className={cn('shrink-0 transition', watched ? 'text-amber-300' : 'text-slate-600 hover:text-slate-400')}
      >
        <Star size={12} fill={watched ? 'currentColor' : 'none'} />
      </button>
      <span className="shrink-0 text-xl">{iconOf(r)}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[11px] font-black text-white">{r.name_fa}</p>
        <p className="flex items-center gap-1 text-[8px] text-slate-500">
          {r.symbol}/USD
          {r.frozen && <Snowflake size={8} className="text-cyan-300" />}
        </p>
      </div>
      <div className="hidden sm:block"><Sparkline points={points} up={ch >= 0} /></div>
      <div className="w-[74px] shrink-0 text-left">
        <p className="font-mono text-[11px] font-bold text-white">{fmtPrice(r.current_price)}</p>
        <p className={cn('flex items-center justify-end gap-0.5 text-[9px] font-bold', ch >= 0 ? 'text-emerald-400' : 'text-red-400')}>
          {ch >= 0 ? <TrendingUp size={9} /> : <TrendingDown size={9} />}{fmtPct(ch)}٪
        </p>
      </div>
    </motion.div>
  );
}

/* ─────────── کامپوننت اصلی ─────────── */
export default function Market() {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';

  const [resources, setResources] = useState([]);
  const [selected, setSelected] = useState(null);
  const [rawCandles, setRawCandles] = useState([]);
  const [candlesLoading, setCandlesLoading] = useState(true);
  const [sparkMap, setSparkMap] = useState({});
  const [sparkBase, setSparkBase] = useState({});
  const [trades, setTrades] = useState([]);
  const [myTrades, setMyTrades] = useState([]);
  const [balance, setBalance] = useState(0);
  const [holdingsMap, setHoldingsMap] = useState({});
  const [tf, setTf] = useState('1m');
  const [tab, setTab] = useState('book');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('default');
  const [onlyWatch, setOnlyWatch] = useState(false);
  const [watch, setWatch] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [alertModal, setAlertModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [lastTick, setLastTick] = useState(null);
  const [alertToast, setAlertToast] = useState(null);
  const [marketOpen, setMarketOpen] = useState(true);
  const [closedReason, setClosedReason] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const selectedId = selected?.id;
  const alertsRef = useRef([]);
  const alertTimerRef = useRef(0);
  const marketOpenRef = useRef(true);
  const resourcesRef = useRef([]);
  const sparkInitRef = useRef(false);
  const retryAtRef = useRef(0);
  const candleReq = useRef(0);
  const tradeReq = useRef(0);
  const myTradeReq = useRef(0);

  const watchKey = useMemo(() => `nexus-watch${user?.id ? ':' + user.id : ''}`, [user?.id]);
  const alertsKey = useMemo(() => `nexus-alerts${user?.id ? ':' + user.id : ''}`, [user?.id]);

  /* نقاط امن اسپارک‌لاین: داده‌های سپتامبر با قیمت‌های ۱e9 و ۱e-7 باید حذف شوند */
  const sparkSafe = useMemo(() => {
    const out = {};
    resources.forEach((r) => {
      const cur = n(r.current_price);
      const pts = (sparkMap[r.id] || []).filter((p) => cur > 0 && p >= cur / 5 && p <= cur * 5);
      out[r.id] = pts;
    });
    return out;
  }, [sparkMap, resources]);

  /* تغییر ۲۴ساعته از آخرین خوشهٔ دادهٔ همان منبع؛ open_price قدیمی ملاک نیست */
  const changeMap = useMemo(() => {
    const map = {};
    resources.forEach((r) => {
      const cur = n(r.current_price);
      if (!(cur > 0)) { map[r.id] = 0; return; }
      const base = n(sparkBase[r.id]);
      if (base > 0) {
        map[r.id] = ((cur - base) / base) * 100;
        return;
      }
      const open = n(r.open_price);
      const ratio = open > 0 ? cur / open : 0;
      map[r.id] = ratio >= 0.5 && ratio <= 2 ? (ratio - 1) * 100 : 0;
    });
    return map;
  }, [resources, sparkBase]);

  /* واکشی واچ‌لیست/هشدارها؛ سازگار با کلیدهای قدیمی */
  useEffect(() => {
    const read = (key, legacy) => {
      try {
        const raw = localStorage.getItem(key) ?? localStorage.getItem(legacy);
        if (!raw) return [];
        const v = JSON.parse(raw);
        return Array.isArray(v) ? v : [];
      } catch { return []; }
    };
    setWatch(read(watchKey, 'nexus-watch'));
    const a = read(alertsKey, 'nexus-alerts');
    setAlerts(a);
    alertsRef.current = a;
  }, [watchKey, alertsKey]);

  useEffect(() => () => { clearTimeout(alertTimerRef.current); }, []);
  useEffect(() => { marketOpenRef.current = marketOpen; }, [marketOpen]);

  const saveWatch = useCallback((next) => {
    setWatch(next);
    try {
      localStorage.setItem(watchKey, JSON.stringify(next));
      if (watchKey !== 'nexus-watch') localStorage.removeItem('nexus-watch');
    } catch { /* storage disabled */ }
  }, [watchKey]);

  const saveAlerts = useCallback((next) => {
    setAlerts(next);
    alertsRef.current = next;
    try {
      localStorage.setItem(alertsKey, JSON.stringify(next));
      if (alertsKey !== 'nexus-alerts') localStorage.removeItem('nexus-alerts');
    } catch { /* storage disabled */ }
  }, [alertsKey]);

  const showToast = useCallback((msg) => {
    setAlertToast(msg);
    clearTimeout(alertTimerRef.current);
    alertTimerRef.current = setTimeout(() => setAlertToast(null), 5000);
  }, []);

  const closeAlertModal = useCallback(() => setAlertModal(false), []);

  const loadWallet = useCallback(async () => {
    if (!user?.id) return;
    try {
      const [{ data: pc }, { data: pf }] = await Promise.all([
        supabase.from('player_countries').select('resources').eq('user_id', user.id).maybeSingle().abortSignal(timeoutSignal()),
        supabase.from('profiles').select('war_dollars').eq('id', user.id).maybeSingle().abortSignal(timeoutSignal()),
      ]);
      if (pc?.resources && typeof pc.resources === 'object' && !Array.isArray(pc.resources)) setHoldingsMap(pc.resources);
      if (pf) setBalance(n(pf.war_dollars));
    } catch { /* ignore transient */ }
  }, [user?.id]);

  const loadSettings = useCallback(async () => {
    try {
      const { data } = await supabase.from('market_settings').select('*').eq('id', 1).maybeSingle().abortSignal(timeoutSignal());
      if (data) {
        setMarketOpen(data.market_open !== false);
        setClosedReason(data.closed_reason || '');
      }
    } catch { /* ignore */ }
  }, []);

  const loadCandles = useCallback(async (id) => {
    if (!id) return;
    const req = ++candleReq.current;
    try {
      const { data } = await supabase.from('resource_prices').select('*')
        .eq('resource_id', id).order('timestamp', { ascending: false }).limit(140).abortSignal(timeoutSignal());
      if (req !== candleReq.current) return;
      if (data) setRawCandles([...data].reverse());
    } catch { /* ignore */ }
    finally {
      if (req === candleReq.current) setCandlesLoading(false);
    }
  }, []);

  const loadTrades = useCallback(async (id) => {
    if (!id) return;
    const req = ++tradeReq.current;
    try {
      const { data } = await supabase.from('resource_transactions').select('*')
        .eq('resource_id', id).order('created_at', { ascending: false }).limit(18).abortSignal(timeoutSignal());
      if (req === tradeReq.current && data) setTrades(data);
    } catch { /* ignore */ }
  }, []);

  const loadMyTrades = useCallback(async () => {
    if (!user?.id) return;
    const req = ++myTradeReq.current;
    try {
      const base = supabase.from('resource_transactions').select('*, resources(symbol, icon)')
        .or(`buyer_id.eq.${user.id},seller_id.eq.${user.id}`)
        .order('created_at', { ascending: false }).limit(200).abortSignal(timeoutSignal());
      let { data, error } = await base;
      if (error) {
        const fb = await supabase.from('resource_transactions').select('*')
          .or(`buyer_id.eq.${user.id},seller_id.eq.${user.id}`)
          .order('created_at', { ascending: false }).limit(200).abortSignal(timeoutSignal());
        data = fb.data;
      }
      if (req === myTradeReq.current && data) setMyTrades(data);
    } catch { /* ignore */ }
  }, [user?.id]);

  const loadSparks = useCallback(async () => {
    try {
      const { data } = await supabase.from('resource_prices').select('resource_id, close, timestamp')
        .order('timestamp', { ascending: false }).limit(900).abortSignal(timeoutSignal());
      if (!data) return;
      const series = {};
      data.forEach((d) => {
        const p = n(d.close);
        const t = new Date(d.timestamp).getTime();
        if (!(p > 0) || !Number.isFinite(t)) return;
        if (!series[d.resource_id]) series[d.resource_id] = [];
        series[d.resource_id].push({ p, t });
      });
      const map = {};
      const bases = {};
      Object.keys(series).forEach((k) => {
        const arr = series[k].reverse();
        const cur = n(resourcesRef.current.find((r) => r.id === k)?.current_price);
        const safe = arr.filter((x) => !(cur > 0) || (x.p >= cur / 5 && x.p <= cur * 5));
        map[k] = (safe.length ? safe : arr).slice(-28).map((x) => x.p);
        if (safe.length) {
          const newest = safe[safe.length - 1].t;
          const day = safe.filter((x) => x.t >= newest - 24 * 60 * 60 * 1000);
          bases[k] = (day.length ? day : safe.slice(-2))[0].p;
        }
      });
      setSparkMap(map);
      setSparkBase(bases);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    loadWallet(); loadSparks(); loadMyTrades(); loadSettings();
  }, [loadWallet, loadSparks, loadMyTrades, loadSettings]);

  useEffect(() => {
    if (!selectedId) return;
    /* هنگام عوض شدن منبع، نمودار قبلی نباید به‌عنوان دادهٔ منبع جدید بماند */
    setRawCandles([]);
    setCandlesLoading(true);
    loadCandles(selectedId);
    loadTrades(selectedId);
  }, [selectedId, loadCandles, loadTrades]);

  /* رفرش دوره‌ای — وابسته به شناسهٔ منبع (باگ قبلی: شیء selected هر تیک عوض می‌شد و تایمر ریست می‌شد) */
  useEffect(() => {
    const id = setInterval(() => {
      if (document.hidden || Date.now() < retryAtRef.current) return;
      loadWallet(); loadSparks(); loadMyTrades(); loadSettings();
      if (selectedId) { loadCandles(selectedId); loadTrades(selectedId); }
    }, 6000);
    return () => clearInterval(id);
  }, [selectedId, loadWallet, loadSparks, loadMyTrades, loadSettings, loadCandles, loadTrades]);

  /* موتور زنده + بررسی هشدارها (بدون ری‌استارت با هر تغییر هشدار) */
  useEffect(() => {
    let alive = true;
    let busy = false;

    const apply = (payload) => {
      if (!alive) return;
      const arr = Array.isArray(payload) ? payload : Array.isArray(payload?.resources) ? payload.resources : null;
      if (!arr) return;
      const merged = arr.map((r) => {
        const old = resourcesRef.current.find((x) => x.id === r.id);
        return old ? { ...old, ...r } : r;
      });
      resourcesRef.current = merged;
      setResources(merged);
      if (!sparkInitRef.current && merged.length) {
        sparkInitRef.current = true;
        loadSparks();
      }
      setSelected((prev) => (prev ? merged.find((r) => r.id === prev.id) || merged[0] || null : merged[0] || null));
      setLastTick(Date.now());
      setLoading(false);
      setLoadError('');
      retryAtRef.current = 0;

      if (marketOpenRef.current) {
        const hits = (alertsRef.current || []).filter((al) => {
          const r = merged.find((x) => x.symbol === al.symbol);
          if (!r) return false;
          const p = n(r.current_price), target = n(al.price);
          if (!(target > 0)) return false;
          return al.dir === 'below' ? p <= target : p >= target;
        });
        if (hits.length) {
          const first = hits[0];
          const r = merged.find((x) => x.symbol === first.symbol);
          showToast(`🔔 ${r?.name_fa || first.symbol} به ${fmtPrice(first.price)} رسید`);
          saveAlerts((alertsRef.current || []).filter((x) => !hits.some((h) => h.id === x.id)));
        }
      }
    };

    const tick = async () => {
      if (!alive || busy || document.hidden || Date.now() < retryAtRef.current) return;
      busy = true;
      try {
        if (marketOpenRef.current) {
          const { data, error } = await supabase.rpc('market_tick').abortSignal(timeoutSignal());
          const rows = Array.isArray(data) ? data : Array.isArray(data?.resources) ? data.resources : null;
          if (!error && rows) { apply(rows); return; }
          if (error && /abort|timed?\s*out|timeout/i.test(error.message || '')) throw error;
          try { await supabase.rpc('update_resource_prices').abortSignal(timeoutSignal(8000)); } catch { /* optional */ }
        }
        const { data, error } = await supabase.from('resources').select('*').order('symbol').abortSignal(timeoutSignal());
        if (error) throw error;
        if (data) apply(data);
        else setLoading(false);
      } catch (e) {
        if (alive) {
          const aborted = e?.name === 'AbortError' || e?.name === 'TimeoutError' || /abort|timed?\s*out|timeout/i.test(e?.message || '');
          setLoadError(aborted ? 'ارتباط با سرور بازار کند است؛ در حال تلاش دوباره…' : (e?.message || 'ارتباط با بازار برقرار نشد'));
          retryAtRef.current = Date.now() + 10000;
          setLoading(false);
        }
      } finally {
        busy = false;
      }
    };

    tick();
    const id = setInterval(tick, 2500);
    const onVis = () => { if (!document.hidden) tick(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [saveAlerts, showToast, reloadKey, loadSparks]);

  /* ─────────── داده‌های مشتق ─────────── */
  const candles = useMemo(() => {
    const size = tf === '1m' ? 1 : tf === '5m' ? 5 : tf === '15m' ? 15 : 60;
    const src = (rawCandles || []).map((c) => {
      const open = n(c.open), close = n(c.close);
      return {
        ...c,
        _t: new Date(c.timestamp).getTime(),
        open,
        close,
        high: n(c.high) > 0 ? n(c.high) : Math.max(open, close),
        low: n(c.low) > 0 ? n(c.low) : Math.min(open, close),
        volume: n(c.volume),
      };
    }).filter((c) => Number.isFinite(c._t) && c.close > 0).sort((a, b) => a._t - b._t);

    /* تاریخچهٔ سپتامبر (۴ ماه قبل) با قیمت‌های ۱e9 / ۱e-7 باید کنار گذاشته شود؛
       فقط خوشهٔ دادهٔ اخیر نسبت به آخرین کندل نمایش داده می‌شود. */
    const newest = src.length ? src[src.length - 1]._t : 0;
    const recent = src.filter((c) => c._t >= newest - 3 * 24 * 60 * 60 * 1000);
    const fresh = recent.length >= 2 ? recent : src;

    const cur = n(selected?.current_price);
    const usable = cur > 0
      ? fresh.filter((c) => c.close >= cur / 20 && c.close <= cur * 20)
      : fresh;

    const out = [];
    usable.forEach((c) => {
      const close = c.close;
      /* open/high/low معیوب را به محدودهٔ منطقی نزدیک close محدود کن */
      const open = c.open >= close / 3 && c.open <= close * 3 ? c.open : close;
      const high = Math.min(Math.max(c.high, open, close), Math.max(open, close) * 1.6);
      const low = Math.max(Math.min(c.low, open, close), Math.min(open, close) / 1.6);
      const key = Math.floor(c._t / (size * 60000));
      const last = out[out.length - 1];
      if (last && last.key === key) {
        last.high = Math.max(last.high, high);
        last.low = Math.min(last.low, low);
        last.close = close;
        last.volume += c.volume;
        last.timestamp = c.timestamp;
      } else {
        out.push({ key, timestamp: c.timestamp, open, high, low, close, volume: c.volume });
      }
    });

    const live = n(selected?.current_price);
    if (live > 0 && out.length) {
      const lb = out[out.length - 1];
      return [...out.slice(0, -1), { ...lb, close: live, high: Math.max(lb.high, live), low: Math.min(lb.low, live) }];
    }
    return out;
  }, [rawCandles, tf, selected?.current_price]);

  const marketStats = useMemo(() => {
    const val = (r) => n(changeMap[r.id]);
    const changes = resources.map(val);
    const avg = changes.length ? changes.reduce((a, b) => a + b, 0) / changes.length : 0;
    const up = changes.filter((x) => x > 0.01).length;
    const down = changes.filter((x) => x < -0.01).length;
    const sorted = [...resources].sort((a, b) => val(b) - val(a));
    const topGain = sorted[0] || null;
    const topLose = sorted[sorted.length - 1] || null;
    return {
      avg,
      up,
      down,
      flat: Math.max(0, changes.length - up - down),
      topGain,
      topGainCh: topGain ? val(topGain) : 0,
      topLose,
      topLoseCh: topLose ? val(topLose) : 0,
    };
  }, [resources, changeMap]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = resources.filter((r) => {
      if (onlyWatch && !watch.includes(r.symbol)) return false;
      if (!q) return true;
      return (r.name_fa || '').toLowerCase().includes(q)
        || (r.symbol || '').toLowerCase().includes(q)
        || (r.name_en || '').toLowerCase().includes(q);
    });
    if (sort === 'gain') return [...list].sort((a, b) => n(changeMap[b.id]) - n(changeMap[a.id]));
    if (sort === 'loss') return [...list].sort((a, b) => n(changeMap[a.id]) - n(changeMap[b.id]));
    if (sort === 'cheap') return [...list].sort((a, b) => n(a.current_price) - n(b.current_price));
    if (sort === 'expensive') return [...list].sort((a, b) => n(b.current_price) - n(a.current_price));
    if (sort === 'name') return [...list].sort((a, b) => (a.name_fa || '').localeCompare(b.name_fa || '', 'fa'));
    return list;
  }, [resources, onlyWatch, watch, query, sort, changeMap]);

  const portfolioValue = useMemo(() => Object.entries(holdingsMap).reduce((s, [sym, amt]) => {
    const r = resources.find((x) => x.symbol === sym);
    return s + (r ? n(amt) * n(r.current_price) : 0);
  }, 0), [holdingsMap, resources]);

  const { costBook, costTotal } = useMemo(() => {
    const book = {};
    [...myTrades].reverse().forEach((t) => {
      const sym = t.resources?.symbol || resources.find((r) => r.id === t.resource_id)?.symbol;
      if (!sym) return;
      const amt = n(t.amount), px = n(t.price);
      if (!(amt > 0) || !(px > 0)) return;
      const b = book[sym] || { qty: 0, cost: 0 };
      if (t.buyer_id === user?.id) {
        b.qty += amt;
        b.cost += amt * px;
      } else if (t.seller_id === user?.id) {
        const avg = b.qty > 0 ? b.cost / b.qty : px;
        const q = Math.min(b.qty, amt);
        b.qty -= q;
        b.cost -= avg * q;
      }
      book[sym] = b;
    });
    Object.keys(book).forEach((k) => { if (!(book[k].qty > 0.00001)) delete book[k]; });
    let total = 0;
    Object.entries(holdingsMap).forEach(([sym, amt]) => {
      const b = book[sym];
      if (b && b.qty > 0) total += (b.cost / b.qty) * n(amt);
    });
    return { costBook: book, costTotal: total };
  }, [myTrades, holdingsMap, resources, user?.id]);

  const portfolioPnl = portfolioValue - costTotal;
  const hasBasis = costTotal > 0 && portfolioValue > 0;
  const selectedAlerts = selected ? alerts.filter((a) => a.symbol === selected.symbol) : [];
  const selFlash = useFlash(selected?.current_price);
  const holdings = selected ? n(holdingsMap[selected.symbol]) : 0;
  const breadthTotal = marketStats.up + marketStats.down + marketStats.flat || 1;

  const range = useMemo(() => {
    const cur = n(selected?.current_price);
    const bandOk = (x) => (cur > 0 ? x >= cur / 4 && x <= cur * 4 : true);
    const valid = candles.filter((c) => c.high > 0 && c.low > 0 && bandOk(c.high) && bandOk(c.low));
    const hi = valid.length ? Math.max(...valid.map((c) => c.high)) : cur;
    const lo = valid.length ? Math.min(...valid.map((c) => c.low)) : cur;
    const first = valid.length ? valid[0].open : cur;
    return { hi, lo, base: bandOk(first) ? first : cur };
  }, [candles, selected?.current_price]);

  /* ─────────── اکشن‌ها ─────────── */
  const addAlert = ({ price, dir }) => {
    if (!selected) return;
    saveAlerts([...alerts, { id: uid(), symbol: selected.symbol, price: n(price), dir }]);
    showToast(`🔔 هشدار ${selected.name_fa} ثبت شد`);
  };

  const onTradeDone = useCallback(() => {
    loadWallet(); loadMyTrades();
    if (selectedId) { loadTrades(selectedId); loadCandles(selectedId); }
  }, [selectedId, loadWallet, loadMyTrades, loadTrades, loadCandles]);

  const toggleWatch = (sym) => {
    saveWatch(watch.includes(sym) ? watch.filter((x) => x !== sym) : [...watch, sym]);
  };

  return (
    <div className="relative min-h-screen overflow-hidden px-3 pb-16 pt-24 md:px-4">
      <style>{STYLE}</style>
      <div className="pointer-events-none fixed inset-0">
        <div className="absolute inset-0 bg-[linear-gradient(rgba(34,211,238,.04)_1px,transparent_1px),linear-gradient(90deg,rgba(34,211,238,.04)_1px,transparent_1px)] bg-[size:44px_44px]" />
        <div className="mkt-float absolute -top-32 left-1/3 h-[400px] w-[700px] rounded-full bg-cyan-500/10 blur-[130px]" />
        <div className="mkt-float absolute bottom-0 right-1/4 h-[350px] w-[500px] rounded-full bg-emerald-500/10 blur-[120px]" style={{ animationDelay: '2s' }} />
        <div className="mkt-float absolute left-10 top-1/3 h-[250px] w-[250px] rounded-full bg-purple-500/10 blur-[100px]" style={{ animationDelay: '4s' }} />
      </div>

      <AnimatePresence>
        {alertToast && (
          <motion.div
            initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="fixed left-1/2 top-24 z-[20000] flex max-w-[90vw] -translate-x-1/2 items-center gap-2 rounded-lg border border-amber-400/50 bg-black/95 px-5 py-2.5 text-xs font-bold text-amber-300 shadow-[0_0_30px_rgba(251,191,36,.4)]"
          >
            <Bell size={14} className="shrink-0" /> {alertToast}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="relative mx-auto max-w-[1500px] space-y-4">
        <TickerTape resources={resources} onPick={setSelected} marketOpen={marketOpen} changes={changeMap} />

        {!marketOpen && (
          <motion.div
            initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }}
            className="relative overflow-hidden rounded-xl border-2 border-red-500/50 bg-gradient-to-r from-red-500/15 via-black/70 to-red-500/15 p-5 text-center shadow-[0_0_50px_rgba(239,68,68,0.35)]"
          >
            <p className="font-display text-xl font-black text-red-300">🔒 بازار جهانی منابع موقتاً بسته است</p>
            <p className="mt-1 text-xs text-slate-300">{closedReason || 'توسط ادمین بسته شده — خرید و فروش غیرفعال و قیمت‌ها ثابت هستند.'}</p>
            <p className="mt-1 text-[10px] text-slate-500">با باز شدن بازار توسط ادمین، قیمت‌ها دوباره زنده می‌شوند.</p>
          </motion.div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-black text-white md:text-3xl">
              🌍 بازار <span className="bg-gradient-to-r from-cyan-300 via-emerald-300 to-amber-300 bg-clip-text text-transparent">جهانی منابع</span>
              <span className={cn('mr-3 rounded border px-2 py-0.5 text-[9px] font-black',
                marketOpen ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : 'border-red-400/40 bg-red-400/10 text-red-300')}>
                {marketOpen ? 'باز است' : 'بسته است'}
              </span>
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
              <span className={cn('inline-block h-2 w-2 rounded-full', marketOpen ? 'mkt-pulse bg-emerald-400' : 'bg-red-400')} />
              {marketOpen ? 'تیک زنده هر ۲.۵ ثانیه' : 'بازار بسته — قیمت‌ها ثابت'}
              {lastTick && <span className="font-mono text-slate-500">• آخرین: {new Date(lastTick).toLocaleTimeString('fa-IR')}</span>}
              {resources.length > 0 && (
                <span className={cn('rounded border px-1.5 py-0.5 text-[9px] font-bold',
                  marketStats.avg >= 0 ? 'border-emerald-400/25 bg-emerald-400/5 text-emerald-300' : 'border-red-400/25 bg-red-400/5 text-red-300')}>
                  شاخص {marketStats.avg >= 0 ? '+' : '−'}{fmtPct(marketStats.avg)}٪
                </span>
              )}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {marketStats.topGain && (
              <button onClick={() => setSelected(marketStats.topGain)} className="rounded-lg border border-emerald-400/20 bg-emerald-400/5 px-3 py-2 text-center transition hover:bg-emerald-400/10">
                <p className="flex items-center justify-center gap-1 text-[9px] text-slate-500"><Flame size={10} /> {marketStats.topGainCh >= 0 ? 'بیشترین رشد' : 'کمترین ریزش'}</p>
                <p className={cn('font-display text-sm font-black', marketStats.topGainCh >= 0 ? 'text-emerald-300' : 'text-red-300')}>{iconOf(marketStats.topGain)} {signedPct(marketStats.topGainCh)}</p>
              </button>
            )}
            {marketStats.topLose && (
              <button onClick={() => setSelected(marketStats.topLose)} className="rounded-lg border border-red-400/20 bg-red-400/5 px-3 py-2 text-center transition hover:bg-red-400/10">
                <p className="flex items-center justify-center gap-1 text-[9px] text-slate-500"><TrendingDown size={10} /> {marketStats.topLoseCh < 0 ? 'بیشترین ریزش' : 'کمترین رشد'}</p>
                <p className={cn('font-display text-sm font-black', marketStats.topLoseCh >= 0 ? 'text-emerald-300' : 'text-red-300')}>{iconOf(marketStats.topLose)} {signedPct(marketStats.topLoseCh)}</p>
              </button>
            )}
            <div className="rounded-lg border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-center">
              <p className="flex items-center justify-center gap-1 text-[9px] text-slate-500"><Wallet size={10} /> کیف پول</p>
              <AnimatedNumber value={balance} decimals={0} className="font-display text-sm font-black text-amber-300" />
            </div>
            <div className="rounded-lg border border-purple-400/20 bg-purple-400/5 px-3 py-2 text-center">
              <p className="flex items-center justify-center gap-1 text-[9px] text-slate-500"><Briefcase size={10} /> پورتفولیو</p>
              <AnimatedNumber value={portfolioValue} decimals={0} className="font-display text-sm font-black text-purple-300" />
            </div>
          </div>
        </div>

        {resources.length > 0 && (
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 backdrop-blur">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
              <span className="flex items-center gap-1 text-slate-400"><Activity size={11} /> شاخص بازار (میانگین)</span>
              <span className={cn('font-mono font-black', marketStats.avg >= 0 ? 'text-emerald-300' : 'text-red-300')}>
                {marketStats.avg >= 0 ? '+' : '−'}{fmtPct(marketStats.avg)}٪
              </span>
              <span className="flex items-center gap-2 text-[9px]">
                <b className="text-emerald-300">{toFa(marketStats.up)} رشد</b>
                <b className="text-slate-400">{toFa(marketStats.flat)} ثابت</b>
                <b className="text-red-300">{toFa(marketStats.down)} ریزش</b>
              </span>
            </div>
            <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-white/5">
              <div className="h-full bg-gradient-to-l from-emerald-400 to-teal-300 transition-all duration-700" style={{ width: `${(marketStats.up / breadthTotal) * 100}%` }} />
              <div className="h-full bg-slate-500/40 transition-all duration-700" style={{ width: `${(marketStats.flat / breadthTotal) * 100}%` }} />
              <div className="h-full bg-gradient-to-l from-rose-400 to-red-500 transition-all duration-700" style={{ width: `${(marketStats.down / breadthTotal) * 100}%` }} />
            </div>
          </div>
        )}

        {resources.length > 0 && (
          <div className="flex gap-1.5 overflow-x-auto pb-1 xl:hidden" style={{ scrollbarWidth: 'thin' }}>
            {resources.map((r) => {
              const ch = n(changeMap[r.id]);
              const active = selected?.id === r.id;
              return (
                <button key={r.id} onClick={() => setSelected(r)}
                  className={cn('flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[10px] font-bold transition',
                    active ? 'border-cyan-400/50 bg-cyan-400/10 text-white shadow-[0_0_14px_rgba(34,211,238,.18)]' : 'border-white/10 bg-white/[0.03] text-slate-300')}>
                  <span>{iconOf(r)}</span>
                  <span>{r.name_fa}</span>
                  <span className={ch >= 0 ? 'text-emerald-400' : 'text-red-400'}>{ch >= 0 ? '+' : '−'}{fmtPct(ch)}٪</span>
                </button>
              );
            })}
          </div>
        )}

        {!loading && resources.length === 0 ? (
          <div className="rounded-xl border border-red-400/30 bg-red-500/5 p-8 text-center">
            <Package size={36} className="mx-auto text-slate-600" />
            <p className="mt-3 font-display text-sm font-black text-white">داده‌ای از بازار دریافت نشد</p>
            <p className="mt-1 text-[10px] leading-5 text-slate-400">{loadError || 'جدول resources در دسترس نیست یا سیاست‌های RLS اجازهٔ خواندن نمی‌دهند.'}</p>
            <button onClick={() => setReloadKey((k) => k + 1)}
              className="mt-4 inline-flex items-center gap-1 rounded-lg border border-cyan-400/40 bg-cyan-400/10 px-4 py-2 text-xs font-bold text-cyan-300 hover:bg-cyan-400/20">
              <RefreshCw size={13} /> تلاش دوباره
            </button>
          </div>
        ) : (
          <div className="grid gap-4 xl:grid-cols-12">
            {/* لیست منابع */}
            <div className="order-3 space-y-2 xl:order-none xl:col-span-3">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="جستجوی منبع..."
                    className="w-full rounded-lg border border-white/10 bg-white/5 py-2 pl-8 pr-3 text-xs text-white placeholder-slate-500 outline-none focus:border-cyan-400/40" />
                </div>
                <button onClick={() => setOnlyWatch(!onlyWatch)}
                  aria-label="فقط علاقه‌مندی‌ها"
                  className={cn('relative rounded-lg border px-3 py-2 transition', onlyWatch ? 'border-amber-400/50 bg-amber-400/10 text-amber-300' : 'border-white/10 bg-white/5 text-slate-400')}>
                  <Star size={13} fill={onlyWatch ? 'currentColor' : 'none'} />
                  {watch.length > 0 && (
                    <span className="absolute -left-1 -top-1 grid h-4 min-w-[16px] place-items-center rounded-full bg-amber-400 px-1 text-[8px] font-black text-slate-950">{toFa(watch.length)}</span>
                  )}
                </button>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <select value={sort} onChange={(e) => setSort(e.target.value)}
                    className="w-full appearance-none rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-[10px] text-slate-300 outline-none focus:border-cyan-400/40">
                    <option value="default">مرتب‌سازی: پیش‌فرض</option>
                    <option value="gain">بیشترین رشد</option>
                    <option value="loss">بیشترین ریزش</option>
                    <option value="cheap">ارزان‌ترین</option>
                    <option value="expensive">گران‌ترین</option>
                    <option value="name">نام</option>
                  </select>
                  <ChevronDown size={11} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-slate-500" />
                </div>
                <span className="shrink-0 text-[9px] text-slate-500">{toFa(filtered.length)} منبع</span>
              </div>

              <div className="space-y-1.5">
                {loading ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="h-[54px] animate-pulse rounded-lg border border-white/5 bg-white/[0.03]" />
                  ))
                ) : filtered.length === 0 ? (
                  <div className="rounded-lg border border-white/10 bg-white/[0.03] p-6 text-center text-[10px] text-slate-500">
                    منبعی با این فیلتر پیدا نشد
                  </div>
                ) : filtered.map((r) => (
                  <ResourceRow
                    key={r.id}
                    r={r}
                    active={selected?.id === r.id}
                    watched={watch.includes(r.symbol)}
                    points={sparkSafe[r.id]}
                    ch={n(changeMap[r.id])}
                    onSelect={() => setSelected(r)}
                    onWatch={() => toggleWatch(r.symbol)}
                  />
                ))}
              </div>
            </div>

            {/* چارت مرکزی */}
            <div className="order-1 xl:order-none xl:col-span-6">
              {selected ? (
                <div className="rounded-xl border border-white/10 bg-black/50 p-4 backdrop-blur">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span className="mkt-float text-3xl">{iconOf(selected)}</span>
                      <div>
                        <p className="font-display text-base font-black text-white">
                          {selected.name_fa} <span className="text-[10px] text-slate-500">/ USD</span>
                        </p>
                        <p className="flex flex-wrap items-center gap-1.5 text-[9px] text-slate-500">
                          <span className="flex items-center gap-1"><Gauge size={10} /> نوسان {toFa((n(selected.volatility) * 100).toFixed(1))}٪</span>
                          <span>•</span>
                          <span>حجم {fmtNum(n(selected.volume_24h))}</span>
                          {selected.frozen && <span className="flex items-center gap-1 text-cyan-300"><Snowflake size={9} /> فریز</span>}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => setAlertModal(true)} aria-label="ساخت هشدار قیمت"
                        className="relative rounded-lg border border-amber-400/40 bg-amber-400/10 p-2 text-amber-300 transition hover:bg-amber-400/20">
                        <Bell size={14} />
                        {selectedAlerts.length > 0 && (
                          <span className="absolute -left-1 -top-1 grid h-4 min-w-[16px] place-items-center rounded-full bg-amber-400 px-1 text-[8px] font-black text-slate-950">{toFa(selectedAlerts.length)}</span>
                        )}
                      </button>
                      <div className={cn('rounded-lg px-3 py-1.5 text-left', selFlash === 'up' && 'mkt-flash-up', selFlash === 'down' && 'mkt-flash-down')}>
                        <AnimatedNumber value={selected.current_price} decimals={2} className="font-mono text-2xl font-black text-amber-300" />
                        <p className={cn('flex items-center justify-end gap-1 text-[10px] font-bold', n(changeMap[selected.id]) >= 0 ? 'text-emerald-400' : 'text-red-400')}>
                          {n(changeMap[selected.id]) >= 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
                          {fmtPct(changeMap[selected.id])}٪
                        </p>
                      </div>
                    </div>
                  </div>

                  {selectedAlerts.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-1">
                      {selectedAlerts.map((a) => (
                        <span key={a.id} className="flex items-center gap-1 rounded border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[9px] font-bold text-amber-300">
                          {a.dir === 'below' ? <ArrowDownRight size={9} /> : <ArrowUpRight size={9} />}
                          {fmtPrice(a.price)}
                          <button onClick={() => saveAlerts(alerts.filter((x) => x.id !== a.id))} aria-label="حذف هشدار"><X size={9} /></button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mb-2 flex items-center justify-between">
                    <div className="flex gap-1">
                      {[['1m', '۱د'], ['5m', '۵د'], ['15m', '۱۵د'], ['1h', '۱س']].map(([k, l]) => (
                        <button key={k} onClick={() => setTf(k)}
                          className={cn('rounded px-3 py-1 text-[10px] font-bold transition', tf === k ? 'border border-cyan-400/40 bg-cyan-400/20 text-cyan-300' : 'bg-white/5 text-slate-400 hover:bg-white/10')}>
                          {l}
                        </button>
                      ))}
                    </div>
                    <span className="text-[9px] text-slate-500">{candlesLoading ? 'در حال بارگذاری…' : `نمودار ${toFa(candles.length)} کندل`}</span>
                  </div>

                  {candlesLoading ? (
                    <div className="grid rounded-lg border border-white/5 bg-white/[0.02]" style={{ height: 330 }}>
                      <div className="m-auto text-center">
                        <div className="mx-auto mb-2 h-6 w-6 animate-spin rounded-full border-2 border-cyan-400/20 border-t-cyan-400" />
                        <p className="text-[9px] text-slate-500">در حال دریافت کندل‌ها…</p>
                      </div>
                    </div>
                  ) : (
                    <CandlesChart candles={candles} height={330} />
                  )}

                  <div className="mt-3 grid grid-cols-3 gap-2 text-center text-[9px]">
                    <div className="rounded border border-white/10 bg-white/5 p-2"><p className="text-slate-500">بالاترین بازه</p><p className="font-mono font-bold text-emerald-300">{fmtPrice(range.hi)}</p></div>
                    <div className="rounded border border-white/10 bg-white/5 p-2"><p className="text-slate-500">پایین‌ترین بازه</p><p className="font-mono font-bold text-red-300">{fmtPrice(range.lo)}</p></div>
                    <div className="rounded border border-white/10 bg-white/5 p-2"><p className="text-slate-500">بازگشایی</p><p className="font-mono font-bold text-slate-300">{fmtPrice(range.base)}</p></div>
                  </div>

                  <div className="mt-4 flex gap-1 overflow-x-auto border-b border-white/10">
                    {[['book', '📊 عمق بازار'], ['trades', '⚡ معاملات زنده'], ['mine', '💼 تاریخچه من']].map(([k, l]) => (
                      <button key={k} onClick={() => setTab(k)}
                        className={cn('shrink-0 px-3 py-2 text-[10px] font-bold transition', tab === k ? 'border-b-2 border-cyan-400 text-cyan-300' : 'text-slate-500 hover:text-white')}>
                        {l}
                      </button>
                    ))}
                  </div>
                  <div className="pt-3">
                    {tab === 'book' && <MarketDepth resource={selected} trades={trades} />}
                    {tab === 'trades' && (
                      <div className="max-h-56 space-y-1 overflow-y-auto text-[10px]">
                        {trades.length === 0 ? <p className="py-6 text-center text-slate-500">معامله‌ای ثبت نشده</p> : trades.map((t) => {
                          const side = t.buyer_id && !t.seller_id ? 'buy' : t.seller_id && !t.buyer_id ? 'sell' : null;
                          return (
                            <div key={t.id} className="grid grid-cols-[2.6rem_1fr_auto_auto] items-center gap-2 rounded bg-white/5 px-2 py-1.5 font-mono">
                              <span className={side === 'buy' ? 'text-emerald-300' : side === 'sell' ? 'text-red-300' : 'text-slate-400'}>
                                {side === 'buy' ? 'خرید' : side === 'sell' ? 'فروش' : 'معامله'}
                              </span>
                              <span className="text-white">{fmtPrice(t.price)}</span>
                              <span className="text-slate-400">×{fmtNum(n(t.amount).toFixed(2))}</span>
                              <span className="text-slate-600">{timeFa(t.created_at)}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {tab === 'mine' && (
                      <div className="max-h-56 space-y-1 overflow-y-auto text-[10px]">
                        {myTrades.length === 0 ? <p className="py-6 text-center text-slate-500">هنوز معامله‌ای نداری</p> : myTrades.slice(0, 15).map((t) => {
                          const isBuy = t.buyer_id === user?.id;
                          const sym = t.resources?.symbol || resources.find((r) => r.id === t.resource_id)?.symbol || '—';
                          return (
                            <div key={t.id} className="grid grid-cols-[2.6rem_2.4rem_1fr_auto_auto] items-center gap-2 rounded bg-white/5 px-2 py-1.5 font-mono">
                              <span className={isBuy ? 'text-emerald-300' : 'text-red-300'}>{isBuy ? 'خرید' : 'فروش'}</span>
                              <span className="text-slate-300">{sym}</span>
                              <span className="text-white">{fmtNum(n(t.amount).toFixed(2))}</span>
                              <span className="text-slate-500">{fmtNum(n(t.total).toFixed(0))} WD</span>
                              <span className="text-slate-600">{timeFa(t.created_at)}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="grid h-80 place-items-center rounded-xl border border-white/10 bg-white/5">
                  <div className="text-center">
                    <Package size={40} className="mx-auto text-slate-600" />
                    <p className="mt-2 text-[10px] text-slate-500">یک منبع انتخاب کن</p>
                  </div>
                </div>
              )}
            </div>

            {/* ستون معامله + پورتفولیو */}
            <div className="order-2 space-y-4 xl:order-none xl:col-span-3 xl:sticky xl:top-24 xl:self-start">
              {/* حساب ادمین معامله نمی‌کند؛ فقط از تب «کنترل بازار» پنل فرماندهی مدیریت می‌شود. */}
              {isAdmin ? (
                <div className="rounded-xl border border-amber-400/40 bg-amber-400/5 p-4 text-center">
                  <Lock size={22} className="mx-auto mb-2 text-amber-300" />
                  <p className="font-display text-xs font-black text-amber-300">حالت فرماندهی</p>
                  <p className="mt-1 text-[10px] leading-5 text-slate-400">
                    حساب ادمین اجازه معامله ندارد. کنترل بازار از مسیر «پنل فرماندهی ← کنترل بازار» انجام می‌شود.
                  </p>
                </div>
              ) : selected && (
                <TradePanel
                  key={selected.id}
                  resource={selected}
                  balance={balance}
                  holdings={holdings}
                  marketOpen={marketOpen}
                  onDone={onTradeDone}
                />
              )}

              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur">
                <div className="mb-3 flex items-center justify-between">
                  <p className="flex items-center gap-2 font-display text-xs font-black text-purple-300"><Briefcase size={14} /> پورتفولیو من</p>
                  {hasBasis && (
                    <span className={cn('rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold',
                      portfolioPnl >= 0 ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300' : 'border-red-400/30 bg-red-400/10 text-red-300')}>
                      {portfolioPnl >= 0 ? '+' : '−'}{fmtNum(Math.abs(portfolioPnl).toFixed(0))}
                    </span>
                  )}
                </div>

                {Object.entries(holdingsMap).filter(([, a]) => n(a) > 0).length === 0 ? (
                  <div className="rounded border border-dashed border-white/10 p-4 text-center text-[10px] leading-5 text-slate-500">
                    هنوز منبعی نداری — از پنل خرید شروع کن!
                  </div>
                ) : (
                  <div className="space-y-2">
                    {Object.entries(holdingsMap).filter(([, a]) => n(a) > 0).map(([sym, amt]) => {
                      const r = resources.find((x) => x.symbol === sym);
                      if (!r) return null;
                      const qty = n(amt);
                      const value = qty * n(r.current_price);
                      const b = costBook[sym];
                      const avg = b && b.qty > 0 ? b.cost / b.qty : 0;
                      const rowPnl = avg > 0 ? value - avg * qty : null;
                      return (
                        <motion.div key={sym} whileHover={{ scale: 1.01 }} className="mkt-shine rounded-lg border border-white/10 bg-white/5 p-2.5 text-[10px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-1.5 font-bold text-white">
                              <span>{iconOf(r)}</span><span className="truncate">{r.name_fa}</span>
                            </span>
                            <AnimatedNumber value={value} decimals={0} className="shrink-0 font-mono font-bold text-amber-300" />
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[9px] text-slate-500">
                            <span className="truncate">
                              {fmtNum(qty.toFixed(2))} واحد{avg > 0 ? ` @ ${fmtPrice(avg)}` : ''}
                            </span>
                            {rowPnl !== null && (
                              <span className={cn('shrink-0 font-mono', rowPnl >= 0 ? 'text-emerald-400' : 'text-red-400')}>
                                {rowPnl >= 0 ? '+' : '−'}{fmtNum(Math.abs(rowPnl).toFixed(0))} WD
                              </span>
                            )}
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                )}

                <div className="mt-2 flex items-center justify-between border-t border-white/10 pt-2 text-[10px]">
                  <span className="text-slate-500">ارزش کل</span>
                  <span className="font-mono font-black text-purple-300">{fmtNum(portfolioValue.toFixed(0))} WD</span>
                </div>
                {hasBasis && (
                  <div className="mt-1 flex items-center justify-between text-[9px]" title="برآورد بر اساس تاریخچهٔ معاملات اخیر شما">
                    <span className="text-slate-500">سود/زیان (برآورد)</span>
                    <span className={cn('font-mono', portfolioPnl >= 0 ? 'text-emerald-400' : 'text-red-400')}>
                      {portfolioPnl >= 0 ? '+' : '−'}{fmtNum(Math.abs(portfolioPnl).toFixed(0))} WD
                    </span>
                  </div>
                )}
                {!hasBasis && Object.values(holdingsMap).some((a) => n(a) > 0) && (
                  <p className="mt-1 text-[8px] leading-4 text-slate-600">
                    برای نمایش سود/زیان، تاریخچهٔ خرید این منابع لازم است.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        <p className="text-center text-[9px] leading-5 text-slate-600">
          قیمت‌ها هر ۲.۵ ثانیه از سرور تازه می‌شوند • معاملات از توابع اتمیک دیتابیس انجام می‌شوند • هشدارها فقط تا وقتی این صفحه باز است فعال‌اند
        </p>
      </div>

      <AlertsModal
        open={alertModal}
        resource={selected}
        livePrice={selected?.current_price}
        onClose={closeAlertModal}
        onCreate={(payload) => { addAlert(payload); closeAlertModal(); }}
      />
    </div>
  );
}
