import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Activity, Clock, Crosshair, Eye, Flame, FlaskConical, Globe2, Maximize2, Minimize2,
  Pause, Play, Radar, Rocket, Shield, Snowflake, Sparkles, Swords,
  Target, Trophy, Zap, Radio, Orbit,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { toFa, fmtNum } from '../../data/countries';
import { cn } from '../../utils/cn';
import { posOf } from '../../lib/worldGeo';
import earthSatellite from '../../assets/earth-satellite.jpg';

/* ═══════════════════════════════════════════════════════════════
   WarLiveMap — نقشه زنده نبرد (نمای ماهواره‌ای)
   • تصویر واقعی زمین (NASA Blue Marble) + گره کشورها روی مختصات جغرافیایی
   • رویدادهای واقعی war_matches / sanctions / war_live_events
   • هیچ شلیک خودکار/تصادفی بین کشورها انجام نمی‌شود
   • رزمایش فقط با دکمهٔ «رزمایش» و بین کشور من ↔ اهداف واقعی
   ═══════════════════════════════════════════════════════════════ */

const CLIP = '[clip-path:polygon(0_0,calc(100%-22px)_0,100%_22px,100%_100%,22px_100%,0_calc(100%-22px))]';
const CLIP_SM = '[clip-path:polygon(0_0,calc(100%-12px)_0,100%_12px,100%_100%,12px_100%,0_calc(100%-12px))]';

const TYPE_META = {
  launch: { label: 'شلیک موشک', short: 'LAUNCH', icon: Rocket, tone: 'text-red-300', border: 'border-red-400/40', bg: 'bg-red-500/10', color: '#fb7185' },
  intercept: { label: 'رهگیری پدافند', short: 'INTERCEPT', icon: Shield, tone: 'text-cyan-300', border: 'border-cyan-400/40', bg: 'bg-cyan-500/10', color: '#22d3ee' },
  impact: { label: 'برخورد و انفجار', short: 'IMPACT', icon: Flame, tone: 'text-amber-300', border: 'border-amber-400/40', bg: 'bg-amber-500/10', color: '#fbbf24' },
  victory: { label: 'پیروزی نبرد', short: 'VICTORY', icon: Trophy, tone: 'text-amber-300', border: 'border-amber-400/40', bg: 'bg-amber-500/10', color: '#fbbf24' },
  spy: { label: 'عملیات جاسوسی', short: 'INTEL', icon: Eye, tone: 'text-fuchsia-300', border: 'border-fuchsia-400/40', bg: 'bg-fuchsia-500/10', color: '#e879f9' },
  sanction: { label: 'تحریم بین‌المللی', short: 'SANCTION', icon: Snowflake, tone: 'text-sky-300', border: 'border-sky-400/40', bg: 'bg-sky-500/10', color: '#38bdf8' },
  patrol: { label: 'گشت راداری', short: 'PATROL', icon: Radar, tone: 'text-slate-300', border: 'border-white/15', bg: 'bg-white/5', color: '#94a3b8' },
};

const DEMO_COUNTRIES = [
  { id: 'demo-ir', name_fa: 'ایران', name_en: 'iran', flag: '🇮🇷' },
  { id: 'demo-us', name_fa: 'آمریکا', name_en: 'united states', flag: '🇺🇸' },
  { id: 'demo-ru', name_fa: 'روسیه', name_en: 'russia', flag: '🇷🇺' },
  { id: 'demo-cn', name_fa: 'چین', name_en: 'china', flag: '🇨🇳' },
  { id: 'demo-tr', name_fa: 'ترکیه', name_en: 'turkey', flag: '🇹🇷' },
  { id: 'demo-de', name_fa: 'آلمان', name_en: 'germany', flag: '🇩🇪' },
  { id: 'demo-sa', name_fa: 'عربستان', name_en: 'saudi arabia', flag: '🇸🇦' },
  { id: 'demo-in', name_fa: 'هند', name_en: 'india', flag: '🇮🇳' },
];

let liveTableState = 'unknown';

function hashStr(s) {
  let h = 0;
  for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 100003;
  return h;
}


function buildNodes(country, targets, matches) {
  const map = new Map();
  const add = (c) => {
    if (!c) return;
    const id = String(c.id ?? c.uid ?? '');
    if (!id || map.has(id)) return;
    map.set(id, c);
  };
  add(country);
  (targets || []).forEach(add);
  (matches || []).forEach((m) => {
    for (const id of [m.attacker_country, m.defender_country, m.winner_country]) {
      if (!id || map.has(String(id))) continue;
      map.set(String(id), { id, name_fa: `کشور ${String(id).slice(0, 5)}`, flag: '🏳️', ghost: true });
    }
  });

  let arr = [...map.values()].slice(0, 18);

  /* کشورهای آموزشی نباید دوباره روی کشورهای واقعی سوار شوند
     (مثلاً ایران واقعی + ایران دمو ⇒ دو گره تکراری روی نقشه) */
  const collides = (demo) =>
    arr.some((c) => {
      const dfa = String(demo.name_fa || '').trim();
      const cfa = String(c.name_fa || '').trim();
      const den = String(demo.name_en || '').trim().toLowerCase();
      const cen = String(c.name_en || '').trim().toLowerCase();
      const faHit = dfa && cfa && (dfa.includes(cfa) || cfa.includes(dfa));
      const enHit = den && cen && (den.includes(cen) || cen.includes(den));
      return faHit || enHit;
    });

  if (arr.length < 3) {
    for (const demo of DEMO_COUNTRIES) {
      if (arr.length >= 8) break;
      if (!collides(demo)) arr.push(demo);
    }
    arr = arr.slice(0, 8);
  }

  return arr.map((c) => {
    const base = posOf(c);
    const jx = ((hashStr('x' + c.id) % 9) - 4) * 0.9;
    const jy = ((hashStr('y' + c.id) % 9) - 4) * 0.8;
    const x = Math.max(7, Math.min(93, base.x + jx));
    const y = Math.max(12, Math.min(86, base.y + jy));
    return {
      ...c,
      uid: String(c.id),
      x,
      y,
      isMine: !!country && String(c.id) === String(country.id),
      demo: !!c.id?.toString().startsWith('demo-'),
      depth: 0.72 + (y / 100) * 0.55,
    };
  });
}

function modeOf(m) {
  return m.mode === 'blitz' ? 'BLITZ' : m.mode === 'duel' ? 'DUEL' : m.mode === 'tournament' ? 'CUP' : 'WAR';
}

function buildPool(matches, sanctions, dbEvents, nodes) {
  const ids = new Set(nodes.map((n) => n.uid));
  const nameOf = (id) => nodes.find((n) => n.uid === String(id))?.name_fa || 'ناشناس';
  const real = [];

  const dbPool = (dbEvents || []).map((e) => {
    const from = e.country_from ? String(e.country_from) : null;
    const to = e.country_to ? String(e.country_to) : null;
    if (!from || !to || !ids.has(from) || !ids.has(to)) return null;
    const type = TYPE_META[e.event_type] ? e.event_type : 'patrol';
    return {
      uid: 'db-' + e.id,
      type,
      from,
      to,
      title: e.title || TYPE_META[type].label,
      meta: 'رویداد زنده',
      at: e.created_at,
      real: true,
      matchId: e.match_id ? String(e.match_id) : null,
      training: false,
    };
  }).filter(Boolean);
  const dbMatchIds = new Set(dbPool.map((e) => e.matchId).filter(Boolean));

  (matches || []).forEach((m) => {
    const from = m.attacker_country ? String(m.attacker_country) : null;
    const to = m.defender_country ? String(m.defender_country) : null;
    if (!from || !to || !ids.has(from) || !ids.has(to)) return;
    if (m.id && dbMatchIds.has(String(m.id))) return;
    const finished = m.status === 'finished';
    const attWon = m.winner_country && String(m.winner_country) === from;
    const defWon = m.winner_country && String(m.winner_country) === to;
    const type = finished ? (attWon ? 'victory' : defWon ? 'intercept' : 'impact') : 'launch';
    real.push({
      uid: 'match-' + m.id + '-' + type,
      type,
      from,
      to,
      title: finished
        ? (m.public_result || 'نبرد پایان یافت')
        : `عملیات ترکیبی علیه ${nameOf(to)}`,
      meta: modeOf(m),
      at: m.created_at,
      real: true,
      training: false,
      matchId: m.id ? String(m.id) : null,
    });
  });

  (sanctions || []).forEach((s) => {
    const to = s.defender_country ? String(s.defender_country) : null;
    const from = s.attacker_country ? String(s.attacker_country) : null;
    if (!to || !ids.has(to)) return;
    real.push({
      uid: 'sanction-' + s.id,
      type: 'sanction',
      from: from && ids.has(from) ? from : null,
      to,
      title: 'تحریم بین‌المللی جدید علیه ' + nameOf(to),
      meta: String(s.type || 'SANCTION').toUpperCase(),
      at: s.created_at,
      real: true,
      training: false,
    });
  });

  real.push(...dbPool);
  real.sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));

  /* فقط رویدادهای واقعی — هیچ رویداد آموزشی/تصادفی اینجا ساخته نمی‌شود.
     رزمایش فقط با دکمهٔ کاربر و بین «کشور من ↔ اهداف انتخاب‌شده» اجرا می‌شود. */
  const seen = new Set();
  const unique = real.filter((e) => (seen.has(e.uid) ? false : (seen.add(e.uid), true)));
  return { real: unique, realCount: unique.length };
}

/* ─────────── مسیر پرواز ─────────── */
function arcPoints(a, b, lift = 18) {
  const sy = (v) => v * 0.56;
  const x0 = a.x, y0 = sy(a.y);
  const x1 = b.x, y1 = sy(b.y);
  const mx = (x0 + x1) / 2 + (y1 - y0) * 0.14;
  const my = Math.min(y0, y1) - lift - Math.abs(x1 - x0) * 0.08;
  const pts = [];
  for (let i = 0; i <= 22; i++) {
    const t = i / 22;
    const u = 1 - t;
    pts.push({
      x: u * u * x0 + 2 * u * t * mx + t * t * x1,
      y: u * u * y0 + 2 * u * t * my + t * t * y1,
    });
  }
  return { d: `M ${x0} ${y0} Q ${mx} ${my} ${x1} ${y1}`, pts };
}

/* ─────────── موشک / رویداد در پرواز ─────────── */
function Shot({ shot, onDone }) {
  const { from, to, ev } = shot;
  const meta = TYPE_META[ev.type] || TYPE_META.launch;
  const intercepted = shot.intercepted;
  const endFrac = intercepted ? 0.62 : 1;
  const pts = useMemo(() => arcPoints(from, to, ev.type === 'sanction' ? 28 : 16), [from, to, ev.type]);
  const cut = Math.max(2, Math.floor((pts.pts.length - 1) * endFrac));
  const flight = shot.duration;
  const end = pts.pts[cut];
  const [burst, setBurst] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setBurst(true), flight * 1000 - 60);
    const done = setTimeout(() => onDone(shot.uid, intercepted ? 'رهگیری شد' : 'برخورد'), flight * 1000 + 700);
    return () => { clearTimeout(t); clearTimeout(done); };
  }, [flight, intercepted, onDone, shot.uid]);

  const travel = pts.pts.slice(0, cut + 1);
  const times = travel.map((_, i) => i / Math.max(1, travel.length - 1));

  return (
    <g>
      {/* رد نورانی مسیر */}
      <motion.path
        d={pts.d}
        fill="none"
        stroke={meta.color}
        strokeWidth="0.28"
        strokeDasharray="0.8 1.4"
        opacity="0.32"
        vectorEffect="non-scaling-stroke"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: endFrac }}
        transition={{ duration: flight, ease: 'linear' }}
      />
      <motion.path
        d={pts.d}
        fill="none"
        stroke={meta.color}
        strokeWidth="0.55"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        style={{ filter: `drop-shadow(0 0 3px ${meta.color})` }}
        initial={{ pathLength: 0, opacity: 0.95 }}
        animate={{ pathLength: endFrac, opacity: 0.85 }}
        transition={{ duration: flight, ease: 'linear' }}
      />
      {/* سر موشک */}
      <motion.circle
        r={ev.type === 'victory' ? 1.5 : 1.15}
        fill={meta.color}
        style={{ filter: `drop-shadow(0 0 4px ${meta.color})` }}
        initial={{ cx: travel[0].x, cy: travel[0].y }}
        animate={{ cx: travel.map((p) => p.x), cy: travel.map((p) => p.y) }}
        transition={{ duration: flight, times, ease: 'linear' }}
      />
      {/* دنباله کوتاه */}
      <motion.circle
        r="2.1"
        fill="none"
        stroke={meta.color}
        strokeWidth="0.25"
        opacity="0.55"
        initial={{ cx: travel[0].x, cy: travel[0].y }}
        animate={{ cx: travel.map((p) => p.x), cy: travel.map((p) => p.y) }}
        transition={{ duration: flight, times, ease: 'linear' }}
      />
      {/* انفجار / رهگیری */}
      {burst && (
        <>
          <motion.circle
            cx={end.x}
            cy={end.y}
            fill="none"
            stroke={intercepted ? '#22d3ee' : meta.color}
            strokeWidth="0.35"
            initial={{ r: 0.5, opacity: 0.95 }}
            animate={{ r: [0.5, 5.5], opacity: [0.95, 0] }}
            transition={{ duration: 0.9, ease: 'easeOut' }}
          />
          <motion.circle
            cx={end.x}
            cy={end.y}
            fill={intercepted ? '#67e8f9' : '#fbbf24'}
            initial={{ r: 0.4, opacity: 1 }}
            animate={{ r: [0.4, 2.4], opacity: [1, 0] }}
            transition={{ duration: 0.55, ease: 'easeOut' }}
          />
          {!intercepted && (
            <motion.circle
              cx={end.x}
              cy={end.y}
              fill="none"
              stroke="#fbbf24"
              strokeWidth="0.25"
              initial={{ r: 1, opacity: 0.7 }}
              animate={{ r: [1, 8], opacity: [0.7, 0] }}
              transition={{ duration: 1.1, ease: 'easeOut' }}
            />
          )}
          {intercepted && (
            <motion.circle
              cx={end.x}
              cy={end.y}
              fill="none"
              stroke="#67e8f9"
              strokeWidth="0.22"
              strokeDasharray="0.7 0.8"
              initial={{ r: 2, opacity: 0.9, rotate: 0 }}
              animate={{ r: [2, 6.5], opacity: [0.9, 0], rotate: 120 }}
              transition={{ duration: 1, ease: 'easeOut' }}
            />
          )}
        </>
      )}
    </g>
  );
}

/* ─────────── کارت فید رویداد ─────────── */
function FeedRow({ item }) {
  const meta = TYPE_META[item.type] || TYPE_META.patrol;
  const Icon = meta.icon;
  const t = item.at ? new Date(item.at) : new Date(item.ts || Date.now());
  const time = isNaN(t.getTime()) ? '--:--' : t.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: 26, scale: 0.97 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: -20, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 320, damping: 30 }}
      className={cn('relative flex items-start gap-2.5 border p-2.5', CLIP_SM, meta.border, meta.bg)}
    >
      <span className={cn('mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md border border-white/10 bg-black/40', meta.tone)}>
        <Icon size={13} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className={cn('truncate text-[10px] font-black', meta.tone)}>{meta.label}</p>
          {item.training ? (
            <span className="shrink-0 rounded border border-amber-400/30 bg-amber-400/10 px-1 py-px text-[7px] font-black tracking-wider text-amber-300">رزمایش</span>
          ) : (
            <span className="shrink-0 rounded border border-emerald-400/30 bg-emerald-400/10 px-1 py-px text-[7px] font-black tracking-wider text-emerald-300">واقعی</span>
          )}
          {item.status && (
            <span className={cn('mr-auto shrink-0 text-[7px] font-bold', item.status === 'در پرواز' ? 'text-slate-400' : item.status === 'رهگیری شد' ? 'text-cyan-300' : 'text-amber-300')}>
              {item.status}
            </span>
          )}
        </div>
        <p className="mt-0.5 truncate text-[10px] font-bold text-white">{item.title}</p>
        <div className="mt-0.5 flex items-center justify-between gap-2 text-[8px] text-slate-500">
          <span className="truncate">{item.fromName ? `${item.fromName} ← ${item.toName}` : item.meta}</span>
          <span className="shrink-0 font-mono">{time}</span>
        </div>
      </div>
    </motion.div>
  );
}

/* ═══════════════════════════════════════════════════════════════ */
function WarLiveMap({ country, targets = [], matches = [], sanctions = [], powerMap = {} }) {
  const wrapRef = useRef(null);
  const stageRef = useRef(null);
  const nodes = useMemo(() => buildNodes(country, targets, matches), [country, targets, matches]);
  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.uid, n])), [nodes]);
  const nodeMapRef = useRef(nodeMap);
  const nodesRef = useRef(nodes);
  useEffect(() => { nodeMapRef.current = nodeMap; nodesRef.current = nodes; }, [nodeMap, nodes]);

  const [dbEvents, setDbEvents] = useState(null);
  const [shots, setShots] = useState([]);
  const [feed, setFeed] = useState([]);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [full, setFull] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [stats, setStats] = useState({ seen: 0, intercepted: 0, impact: 0 });
  const [hover, setHover] = useState(null);
  const [focus, setFocus] = useState(null);

  const speedRef = useRef(speed);
  useEffect(() => { speedRef.current = speed; }, [speed]);

  const [simOn, setSimOn] = useState(false);

  const { real: realEvents, realCount } = useMemo(
    () => buildPool(matches, sanctions, dbEvents, nodes),
    [matches, sanctions, dbEvents, nodes]
  );

  const mineNode = nodes.find((n) => n.isMine) || null;
  const strikeTargets = useMemo(
    () => nodes.filter((n) => !n.demo && !n.ghost && n.uid !== mineNode?.uid),
    [nodes, mineNode?.uid]
  );

  const queueRef = useRef([]);
  const seenRef = useRef(new Set());
  const bootedRef = useRef(false);
  const trainIdxRef = useRef(0);
  const seqRef = useRef(0);

  const nameOf = useCallback((id) => nodeMapRef.current.get(String(id))?.name_fa || 'ناشناس', []);
  const flagOf = useCallback((id) => nodeMapRef.current.get(String(id))?.flag || '🏳️', []);

  /* فید اختیاری SQL — اگر جدول ساخته نشده باشد، فقط یک‌بار بررسی و رد می‌شود */
  useEffect(() => {
    let alive = true;
    let ch = null;
    const loadDb = async () => {
      if (liveTableState === 'no') { setDbEvents([]); return; }
      const { data, error } = await supabase
        .from('war_live_events')
        .select('id,event_type,country_from,country_to,match_id,title,created_at')
        .order('created_at', { ascending: false })
        .limit(25);
      if (!alive) return;
      if (error) {
        liveTableState = 'no';
        setDbEvents([]);
        return;
      }
      liveTableState = 'yes';
      setDbEvents(data || []);
      ch = supabase
        .channel('war-live-map-' + Math.random().toString(36).slice(2))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'war_live_events' }, (p) => {
          if (p.new) setDbEvents((prev) => [p.new, ...(prev || [])].slice(0, 25));
        })
        .subscribe();
    };
    loadDb();
    return () => {
      alive = false;
      if (ch) supabase.removeChannel(ch);
    };
  }, []);

  /* ساعت زنده */
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  /* شلیک / رویداد بعدی */
  const finishShot = useCallback((uid, status) => {
    setShots((s) => s.filter((x) => x.uid !== uid));
    setFeed((f) => f.map((x) => (x.uid === uid ? { ...x, status } : x)));
    setStats((st) => ({
      ...st,
      intercepted: st.intercepted + (status === 'رهگیری شد' ? 1 : 0),
      impact: st.impact + (status === 'برخورد' ? 1 : 0),
    }));
  }, []);

  /* ── ساخت رویداد رزمایش: فقط کشور من → اهداف واقعی ── */
  const makeTraining = useCallback(() => {
    const mine = nodesRef.current.find((n) => n.isMine);
    const realTargets = nodesRef.current.filter((n) => !n.demo && !n.ghost && n.uid !== mine?.uid);
    if (!mine || !realTargets.length) return null;
    const i = trainIdxRef.current++;
    const to = realTargets[i % realTargets.length];
    const type = ['launch', 'intercept', 'spy', 'sanction', 'victory'][i % 5];
    const title = type === 'intercept'
      ? `رهگیری پدافند ${to.name_fa}`
      : type === 'spy'
        ? `رهگیری سیگنال جاسوسی ${to.name_fa}`
        : type === 'sanction'
          ? `تحریم شبیه‌سازی‌شده علیه ${to.name_fa}`
          : type === 'victory'
            ? `پیروزی تاکتیکی ${mine.name_fa}`
            : `شلیک موشک از ${mine.name_fa} به ${to.name_fa}`;
    return {
      uid: `train-${i}-${Date.now()}`,
      type,
      from: mine.uid,
      to: to.uid,
      title,
      meta: 'TRAINING',
      training: true,
      real: false,
      at: new Date(),
    };
  }, []);

  /* ── شلیک؛ بدون انتخاب تصادفی کشور ── */
  const fire = useCallback((ev) => {
    if (!ev) return;
    const map = nodeMapRef.current;
    const from = ev.from ? map.get(String(ev.from)) : null;
    const to = ev.to ? map.get(String(ev.to)) : null;
    if (!from || !to || from.uid === to.uid) return;
    const meta = TYPE_META[ev.type] || TYPE_META.launch;
    const id = `shot-${++seqRef.current}`;
    const intercepted = ev.type === 'intercept';
    const duration = (speedRef.current === 2 ? 1.25 : 2.15) + Math.random() * 0.35;
    const shot = { uid: id, ev, from, to, intercepted, duration };
    setShots((s) => [...s.slice(-2), shot]);
    setFeed((f) => [
      {
        uid: id,
        type: ev.type,
        title: ev.title || meta.label,
        fromName: from.name_fa,
        toName: to.name_fa,
        meta: ev.meta,
        training: !!ev.training,
        at: ev.at || new Date(),
        status: 'در پرواز',
      },
      ...f,
    ].slice(0, 12));
    setStats((st) => ({ ...st, seen: st.seen + 1 }));
  }, []);

  /* ── تاریخچه واقعی: یک‌بار در فید، بدون بازپخش خودکار ── */
  useEffect(() => {
    if (!realEvents.length) return;
    if (!bootedRef.current) {
      bootedRef.current = true;
      realEvents.forEach((e) => seenRef.current.add(e.uid));
      setFeed((f) => {
        const seeded = realEvents.slice(0, 5).map((e) => ({
          uid: 'seed-' + e.uid,
          type: e.type,
          title: e.title,
          fromName: e.from ? nameOf(e.from) : 'ستاد کل',
          toName: nameOf(e.to),
          meta: e.meta,
          training: false,
          at: e.at,
          status: 'ثبت‌شده',
        }));
        return [...seeded, ...f].slice(0, 12);
      });
      return;
    }
    const fresh = realEvents.filter((e) => !seenRef.current.has(e.uid)).reverse();
    if (!fresh.length) return;
    fresh.forEach((e) => seenRef.current.add(e.uid));
    queueRef.current = [...queueRef.current, ...fresh].slice(-8);
  }, [realEvents, nameOf]);

  /* ── رویدادهای واقعی جدید، یکی‌یکی ── */
  useEffect(() => {
    if (paused) return undefined;
    const iv = setInterval(() => {
      const next = queueRef.current.shift();
      if (next) fire(next);
    }, 900);
    return () => clearInterval(iv);
  }, [paused, fire]);

  /* ── رزمایش اختیاری (پیش‌فرض خاموش) ── */
  useEffect(() => {
    if (paused || !simOn) return undefined;
    const first = setTimeout(() => {
      const ev = makeTraining();
      if (ev) fire(ev);
    }, 650);
    const iv = setInterval(() => {
      const ev = makeTraining();
      if (ev) fire(ev);
    }, speed === 2 ? 2200 : 4200);
    return () => { clearTimeout(first); clearInterval(iv); };
  }, [paused, simOn, speed, fire, makeTraining]);

  const testShot = useCallback(() => {
    if (!mineNode || !strikeTargets.length) return;
    const target = strikeTargets.find((t) => t.uid === focus) || strikeTargets[0];
    fire({
      uid: `test-${Date.now()}`,
      type: 'launch',
      from: mineNode.uid,
      to: target.uid,
      title: `شلیک آزمایشی ${mineNode.name_fa} به ${target.name_fa}`,
      meta: 'TEST',
      training: true,
      real: false,
      at: new Date(),
    });
  }, [fire, mineNode, strikeTargets, focus]);

  /* افکت سه‌بعدی ماوس */
  const onMove = (e) => {
    if (window.matchMedia('(max-width: 768px)').matches) return;
    const el = stageRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--ry', (px * 7).toFixed(2) + 'deg');
    el.style.setProperty('--rx', (-py * 5).toFixed(2) + 'deg');
  };
  const onLeave = () => {
    const el = stageRef.current;
    if (!el) return;
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--rx', '0deg');
  };

  /* فول‌اسکرین */
  const toggleFull = async () => {
    try {
      if (!document.fullscreenElement) {
        await wrapRef.current?.requestFullscreen?.();
        setFull(true);
      } else {
        await document.exitFullscreen?.();
        setFull(false);
      }
    } catch {
      setFull((v) => !v);
    }
  };
  useEffect(() => {
    const onFs = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const focusNode = nodes.find((n) => n.uid === (focus || hover)) || null;
  const time = new Date(now).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const active = shots.length;
  const waiting = nodes.length < 2;
  const canTest = !!(mineNode && strikeTargets.length);
  const linkState = simOn ? 'رزمایش' : realCount > 0 ? 'فعال' : 'آماده‌باش';

  return (
    <div ref={wrapRef} className={cn('nx-live-wrap relative overflow-hidden border border-cyan-300/20 bg-[#050810]/85 p-3 backdrop-blur-2xl md:p-5', CLIP)}>
      <style>{`
        @keyframes nlvSweep { to { transform: rotate(360deg); } }
        @keyframes nlvBlink { 0%,100% { opacity: 1; } 50% { opacity: .25; } }
        @keyframes nlvFloat { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }
        @keyframes nlvScan { 0% { top: 0%; opacity: 0; } 12% { opacity: .7; } 88% { opacity: .7; } 100% { top: 100%; opacity: 0; } }
        .nx-live-plane {
          transform: perspective(1400px) rotateX(calc(9deg + var(--rx, 0deg))) rotateY(var(--ry, 0deg)) scale(0.96);
          transform-style: preserve-3d;
          transition: transform .35s cubic-bezier(.22,1,.36,1);
          will-change: transform;
        }
        .nx-live-wrap:fullscreen { background: #04060f; overflow: auto; padding: 1rem; }
        .nx-live-wrap:fullscreen .nx-live-stage { min-height: calc(100vh - 250px); }
        @media (prefers-reduced-motion: reduce) {
          .nx-live-plane { transform: none !important; }
        }
      `}</style>

      {/* هدر */}
      <div className="relative z-20 mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
        <div className="flex items-center gap-3">
          <span className="relative grid h-10 w-10 place-items-center rounded-xl border border-cyan-300/30 bg-cyan-400/10 text-cyan-300 shadow-[0_0_26px_-8px_rgba(34,211,238,0.9)]">
            <Globe2 size={20} />
            <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,1)]" style={{ animation: 'nlvBlink 1.4s infinite' }} />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-black tracking-wide text-white md:text-2xl">نقشه زنده نبرد</h2>
              <span className="rounded border border-red-400/40 bg-red-500/10 px-1.5 py-0.5 font-mono text-[8px] font-black tracking-[0.2em] text-red-300" style={{ animation: 'nlvBlink 1.8s infinite' }}>زنده</span>
            </div>
            <p className="mt-0.5 text-[9px] text-slate-400 md:text-[10px]">اتاق فرماندهی ماهواره‌ای • تصویر زنده زمین، رصد شلیک، رهگیری، جاسوسی و تحریم</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="hidden items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2 py-1 font-mono text-[9px] text-slate-300 sm:flex">
            <Clock size={10} /> {time}
          </span>
          <button onClick={() => setPaused((v) => !v)} className={cn('flex items-center gap-1 border px-2.5 py-1.5 text-[9px] font-black transition', CLIP_SM, paused ? 'border-amber-400/40 bg-amber-400/10 text-amber-300' : 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300')}>
            {paused ? <Play size={11} /> : <Pause size={11} />} {paused ? 'ادامه' : 'توقف'}
          </button>
          <button onClick={() => setSpeed((s) => (s === 1 ? 2 : 1))} className={cn('flex items-center gap-1 border px-2.5 py-1.5 text-[9px] font-black transition', CLIP_SM, speed === 2 ? 'border-fuchsia-400/40 bg-fuchsia-400/10 text-fuchsia-300' : 'border-white/10 bg-white/5 text-slate-300')}>
            <Zap size={11} /> {speed}×
          </button>
          <button
            onClick={() => setSimOn((v) => !v)}
            title="رزمایش فقط بین کشور تو و اهداف انتخاب‌شده اجرا می‌شود"
            className={cn('flex items-center gap-1 border px-2.5 py-1.5 text-[9px] font-black transition', CLIP_SM, simOn ? 'border-amber-400/40 bg-amber-400/10 text-amber-300' : 'border-white/10 bg-white/5 text-slate-400 hover:text-white')}
          >
            <FlaskConical size={11} /> رزمایش {simOn ? 'روشن' : 'خاموش'}
          </button>
          <button
            onClick={testShot}
            disabled={!canTest}
            title={canTest ? 'شلیک آزمایشی از کشور تو به هدف انتخاب‌شده' : 'کشور هدفی انتخاب نشده است'}
            className={cn('flex items-center gap-1 border px-2.5 py-1.5 text-[9px] font-black transition', CLIP_SM, canTest ? 'border-red-400/40 bg-red-500/10 text-red-300 hover:bg-red-500/20' : 'cursor-not-allowed border-white/10 bg-white/5 text-slate-600')}
          >
            <Rocket size={11} /> شلیک آزمایشی
          </button>
          <button onClick={toggleFull} className={cn('grid h-7 w-7 place-items-center border border-white/10 bg-white/5 text-slate-300 transition hover:text-white', CLIP_SM)} title="تمام‌صفحه">
            {full ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
          </button>
        </div>
      </div>

      {/* آمار */}
      <div className="relative z-20 mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        {[
          { icon: Activity, label: 'رویداد واقعی', value: realCount, cls: 'text-emerald-300 border-emerald-400/25' },
          { icon: Rocket, label: 'در پرواز', value: active, cls: 'text-red-300 border-red-400/25' },
          { icon: Shield, label: 'رهگیری موفق', value: stats.intercepted, cls: 'text-cyan-300 border-cyan-400/25' },
          { icon: Flame, label: 'برخورد ثبت‌شده', value: stats.impact, cls: 'text-amber-300 border-amber-400/25' },
        ].map((s) => (
          <div key={s.label} className={cn('flex items-center gap-2 border bg-black/25 px-2.5 py-2', CLIP_SM, s.cls)}>
            <s.icon size={13} />
            <span className="text-[8px] font-bold text-slate-400">{s.label}</span>
            <span className="mr-auto font-display text-base font-black">{toFa(s.value)}</span>
          </div>
        ))}
      </div>

      <div className="relative grid gap-3 lg:grid-cols-[minmax(0,1fr)_330px]">
        {/* ═══ صحنه نقشه ═══ */}
        <div
          ref={stageRef}
          onPointerMove={onMove}
          onPointerLeave={onLeave}
          className="nx-live-stage relative min-h-[260px] overflow-hidden border border-cyan-300/15 bg-[#03050c] sm:min-h-[380px] md:min-h-[520px]"
          style={{ clipPath: 'polygon(0 0,calc(100% - 26px) 0,100% 26px,100% 100%,26px 100%,0 calc(100% - 26px))' }}
        >
          {/* ستاره‌ها */}
          <div className="pointer-events-none absolute inset-0 opacity-60" style={{ backgroundImage: 'radial-gradient(1px 1px at 18% 22%, rgba(255,255,255,.5), transparent), radial-gradient(1px 1px at 72% 14%, rgba(255,255,255,.4), transparent), radial-gradient(1px 1px at 44% 68%, rgba(255,255,255,.35), transparent), radial-gradient(1.5px 1.5px at 86% 62%, rgba(34,211,238,.4), transparent), radial-gradient(1px 1px at 26% 84%, rgba(232,121,249,.35), transparent)' }} />
          <div className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(ellipse at 50% 45%, rgba(34,211,238,.10), transparent 58%), radial-gradient(ellipse at 78% 88%, rgba(232,121,249,.09), transparent 55%)' }} />

          {/* صحنه سه‌بعدی — تصویر ماهواره‌ای زمین */}
          <div className="nx-live-plane absolute -inset-[5%]">
            {/* سیاره ۲:۱ — تصویر و مختصات گره‌ها دقیقاً هم‌تراز می‌مانند */}
            <div className="nx-live-globe absolute left-0 right-0 top-1/2 aspect-[2/1] -translate-y-1/2">
              <img
                src={earthSatellite}
                alt=""
                draggable={false}
                className="pointer-events-none absolute inset-0 h-full w-full select-none object-fill opacity-[0.78]"
                style={{ filter: 'saturate(.7) contrast(1.1) brightness(.8)' }}
              />
              {/* تیرگی و فضای رنگی اتاق جنگ */}
              <div className="pointer-events-none absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(2,7,18,.74) 0%, rgba(3,10,22,.10) 24%, rgba(3,10,22,.12) 74%, rgba(2,7,18,.8) 100%)' }} />
              <div className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(ellipse at 50% 50%, rgba(34,211,238,.10) 0%, transparent 46%, rgba(2,5,13,.5) 100%)' }} />
              <div className="pointer-events-none absolute inset-0 mix-blend-soft-light" style={{ background: 'linear-gradient(115deg, rgba(34,211,238,.35), transparent 38%, rgba(232,121,249,.22) 100%)' }} />
              <div className="pointer-events-none absolute inset-0" style={{ boxShadow: 'inset 0 0 80px 14px rgba(2,5,14,.72)' }} />
              <div className="pointer-events-none absolute inset-0 border border-cyan-300/15" />

              {/* شبکه مختصات ماهواره‌ای */}
              <svg viewBox="0 0 360 180" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full opacity-60">
                <g stroke="#22d3ee" strokeOpacity=".16" strokeWidth=".5" vectorEffect="non-scaling-stroke">
                  {[...Array(11)].map((_, i) => <line key={'v' + i} x1={(i + 1) * 30} y1="0" x2={(i + 1) * 30} y2="180" />)}
                  {[...Array(5)].map((_, i) => <line key={'h' + i} x1="0" y1={(i + 1) * 30} x2="360" y2={(i + 1) * 30} />)}
                </g>
                <line x1="0" y1="90" x2="360" y2="90" stroke="#22d3ee" strokeOpacity=".25" strokeWidth=".7" vectorEffect="non-scaling-stroke" />
              </svg>

              {/* مدارها */}
              <div className="pointer-events-none absolute left-1/2 top-1/2 aspect-square h-[94%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-cyan-300/10" />
              <div className="pointer-events-none absolute left-1/2 top-1/2 aspect-square h-[64%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-cyan-300/[0.12]" />
              <div className="pointer-events-none absolute left-1/2 top-1/2 aspect-square h-[34%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-cyan-300/[0.18]" />
              <div className="pointer-events-none absolute left-1/2 top-1/2 aspect-square h-[94%] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-40" style={{ background: 'conic-gradient(from 0deg, transparent 0deg, rgba(34,211,238,.5) 22deg, transparent 50deg)', maskImage: 'radial-gradient(circle, transparent 68%, black 69%, black 71%, transparent 72%)', WebkitMaskImage: 'radial-gradient(circle, transparent 68%, black 69%, black 71%, transparent 72%)', animation: 'nlvSweep 9s linear infinite' }} />

              {/* اتصال شبکه: فقط کشور من ↔ اهداف واقعی (بدون جفت‌های تصادفی) */}
              <svg viewBox="0 0 100 56" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
                <defs>
                  <linearGradient id="nlvArc" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0" stopColor="#22d3ee" stopOpacity="0.85" />
                    <stop offset="1" stopColor="#e879f9" stopOpacity="0.85" />
                  </linearGradient>
                </defs>
                {mineNode && strikeTargets.slice(0, 6).map((t) => {
                  const { d } = arcPoints(mineNode, t, 9);
                  return <path key={'c' + t.uid} d={d} fill="none" stroke="url(#nlvArc)" strokeWidth="0.18" strokeDasharray="0.6 1.6" opacity="0.32" vectorEffect="non-scaling-stroke" />;
                })}
                {shots.map((s) => <Shot key={s.uid} shot={s} onDone={finishShot} />)}
              </svg>

              {/* خط اسکن */}
              <div className="pointer-events-none absolute inset-x-0 h-px bg-gradient-to-r from-transparent via-cyan-300/50 to-transparent" style={{ animation: 'nlvScan 7s linear infinite' }} />

              {/* گره‌های کشور */}
            {nodes.map((n) => {
              const selected = focusNode?.uid === n.uid;
              const hovered = hover === n.uid;
              const size = n.isMine ? 46 : 34;
              return (
                <button
                  key={n.uid}
                  type="button"
                  onMouseEnter={() => setHover(n.uid)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(n.uid)}
                  onBlur={() => setHover(null)}
                  onClick={() => setFocus((v) => (v === n.uid ? null : n.uid))}
                  className="group absolute -translate-x-1/2 -translate-y-1/2 overflow-visible outline-none after:hidden"
                  style={{ left: n.x + '%', top: n.y + '%', zIndex: 10 + Math.round(n.y), transform: `translate(-50%, -50%) scale(${n.depth})` }}
                  title={n.name_fa}
                >
                  <span className={cn(
                    'relative grid place-items-center rounded-full border backdrop-blur-md transition-all duration-300',
                    n.isMine ? 'border-cyan-300/70 bg-cyan-400/15 text-cyan-100 shadow-[0_0_30px_rgba(34,211,238,0.75)]'
                      : n.demo ? 'border-white/20 bg-white/5 text-white/70'
                        : 'border-fuchsia-300/45 bg-fuchsia-500/10 text-white shadow-[0_0_22px_rgba(232,121,249,0.35)]',
                    (hovered || selected) && 'scale-125 border-white/70 shadow-[0_0_34px_rgba(255,255,255,0.5)]'
                  )} style={{ width: size, height: size }}>
                    <span className="absolute inset-0 rounded-full border border-current opacity-30" style={{ animation: 'nlvBlink 2.4s infinite' }} />
                    <span style={{ fontSize: n.isMine ? 22 : 16 }}>{n.flag || '🏳️'}</span>
                    {n.isMine && <span className="absolute -bottom-1 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-cyan-300 shadow-[0_0_8px_rgba(34,211,238,1)]" />}
                  </span>
                  <span className={cn(
                    'absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap rounded border px-1.5 py-0.5 text-[7px] font-bold backdrop-blur-sm transition-opacity',
                    'border-white/10 bg-black/65 text-slate-200',
                    (hovered || selected || n.isMine) ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  )}>
                    {n.flag} {n.name_fa}
                    {powerMap[n.id] ? <span className="mr-1 text-amber-300">⚡{fmtNum(powerMap[n.id])}</span> : null}
                  </span>
                </button>
              );
            })}

            </div>

            {waiting && (
              <div className="absolute inset-0 z-20 grid place-items-center">
                <div className="text-center">
                  <Radar size={34} className="mx-auto text-cyan-300/60" />
                  <p className="mt-2 text-xs font-bold text-slate-400">در انتظار داده جهانی...</p>
                </div>
              </div>
            )}
          </div>

          {/* HUD گوشه‌ها */}
          <span className="pointer-events-none absolute left-3 top-3 h-5 w-5 border-l border-t border-cyan-300/50" />
          <span className="pointer-events-none absolute right-3 top-3 h-5 w-5 border-r border-t border-cyan-300/50" />
          <span className="pointer-events-none absolute bottom-3 left-3 h-5 w-5 border-b border-l border-cyan-300/50" />
          <span className="pointer-events-none absolute bottom-3 right-3 h-5 w-5 border-b border-r border-cyan-300/50" />
          <div className="pointer-events-none absolute left-4 top-4 font-mono text-[8px] leading-4 tracking-[0.25em] text-cyan-300/60">
            <p>تصویر ماهواره‌ای // کره آبی</p>
            <p className="text-slate-500">اتصال ماهواره {linkState}</p>
          </div>
          <div className="pointer-events-none absolute bottom-14 right-4 text-right font-mono text-[8px] leading-4 tracking-[0.25em] text-cyan-300/60">
            <p>قفل مدار</p>
            <p className="text-slate-500">{toFa(nodes.length)} گره</p>
          </div>

          {/* کارت کشور انتخابی */}
          <AnimatePresence>
            {focusNode && (
              <motion.div
                initial={{ opacity: 0, y: 12, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.96 }}
                className={cn('absolute right-3 top-12 z-30 w-44 border border-cyan-300/25 bg-[#050810]/95 p-2.5 backdrop-blur-xl', CLIP_SM)}
              >
                <div className="flex items-center gap-2">
                  <span className="text-xl">{focusNode.flag || '🏳️'}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-black text-white">{focusNode.name_fa}</p>
                    <p className="text-[8px] text-slate-500">{focusNode.name_en || 'نامشخص'}</p>
                  </div>
                  {focusNode.isMine && <span className="rounded border border-cyan-400/40 bg-cyan-400/10 px-1 py-px text-[7px] font-black text-cyan-300">من</span>}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1 text-[8px]">
                  <div className="rounded bg-white/5 p-1.5"><p className="text-slate-500">قدرت نظامی</p><p className="font-black text-amber-300">{fmtNum(powerMap[focusNode.id] || 0)}</p></div>
                  <div className="rounded bg-white/5 p-1.5"><p className="text-slate-500">مختصات</p><p className="font-mono text-cyan-300">{toFa(Math.round(focusNode.x))}:{toFa(Math.round(focusNode.y))}</p></div>
                </div>
                <p className="mt-1.5 flex items-center gap-1 text-[7px] text-slate-500"><Target size={8} /> برای بستن دوباره کلیک کن</p>
              </motion.div>
            )}
          </AnimatePresence>

          {/* نوار وضعیت پایین */}
          <div className="absolute inset-x-3 bottom-3 z-20 flex items-center justify-between gap-2 border-t border-white/10 pt-2 text-[8px] text-slate-500">
            <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-red-400" /> مهاجم</span>
            <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-cyan-400" /> پدافند</span>
            <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-fuchsia-400" /> جاسوسی</span>
            <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-sky-400" /> تحریم</span>
            <span className="mr-auto hidden items-center gap-1 sm:flex"><Orbit size={9} className="text-cyan-300/70" /> {simOn ? 'رزمایش فعال' : realCount > 0 ? 'فید واقعی' : 'حالت آماده‌باش'}</span>
          </div>
        </div>

        {/* ═══ فید رویدادها ═══ */}
        <div className="flex min-h-[360px] flex-col border border-white/10 bg-black/30 p-3">
          <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-2">
            <p className="flex items-center gap-1.5 font-display text-[10px] font-black uppercase tracking-[0.2em] text-cyan-300">
              <Radio size={11} /> فید زنده رویدادها
            </p>
            <span className="flex items-center gap-1 text-[8px] text-slate-500">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" style={{ animation: 'nlvBlink 1.2s infinite' }} /> {toFa(stats.seen)} رویداد
            </span>
          </div>
          <div className="chat-scroll min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5" style={{ maxHeight: 430 }}>
            <AnimatePresence initial={false}>
              {feed.length === 0 ? (
                <motion.p key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="py-10 text-center text-[10px] text-slate-600">
                  {simOn ? 'رزمایش روشن است — اولین شلیک آموزشی...' : 'در انتظار رویداد واقعی...'}
                </motion.p>
              ) : (
                feed.map((item) => <FeedRow key={item.uid} item={item} />)
              )}
            </AnimatePresence>
          </div>
          <div className={cn('mt-3 border p-2', CLIP_SM, simOn ? 'border-amber-400/25 bg-amber-400/5' : realCount > 0 ? 'border-cyan-400/20 bg-cyan-400/5' : 'border-white/10 bg-white/[0.03]')}>
            <p className="flex items-center gap-1.5 text-[8px] font-bold text-slate-400">
              <Sparkles size={9} className={simOn ? 'text-amber-300' : realCount > 0 ? 'text-cyan-300' : 'text-slate-500'} />
              {simOn
                ? 'رزمایش روشن — شلیک‌ها فقط بین کشور تو و اهداف انتخاب‌شده'
                : realCount > 0
                  ? 'فید واقعی متصل — هیچ شلیک خودکاری بین کشورها انجام نمی‌شود'
                  : 'حالت آماده‌باش — رزمایش خاموش است و منتظر رویداد واقعی هستیم'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default memo(WarLiveMap);
