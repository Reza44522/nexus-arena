import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Swords, Crosshair, Shield, Trophy, Banknote, Flame, Radar, X, ScrollText, Snowflake, Eye, BookOpen, Activity, Globe, Search, Terminal, Medal, FlaskConical, Zap, ShoppingCart, Gauge, LayoutDashboard, AlertTriangle, RefreshCw, ShieldCheck, Crown, Clock, TrendingUp, LockKeyhole, Building2, Lightbulb, Coins, Handshake, Sparkles, CircleDollarSign, Scale, Radio, Truck, Siren, Briefcase, BarChart2, PackageOpen, ListChecks, Star, Boxes, Layers, ShieldAlert, Hourglass, FileText, Map as MapIcon } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { analyzeBattle } from '../lib/battleEngine';
import { isAiBattleMode, requestBattleAi, requestBattleJudge, persistBattleReport, normalizeReport, reportForSide } from '../lib/battleAi';
import { notifyEvent } from '../lib/notify';
import AllianceWarTab from '../components/war/AllianceWarTab';
import CoordWarTab from '../components/war/CoordWarTab';
import WarLiveMap from '../components/war/WarLiveMap';
import ScenarioStudio from '../components/war/ScenarioStudio';
import { RESOURCES, toFa, fmtNum } from '../data/countries';
import { MILITARY_FALLBACK } from '../data/militaryCatalog';
import { cn } from '../utils/cn';

const CLIP = '[clip-path:polygon(0_0,calc(100%-22px)_0,100%_22px,100%_100%,22px_100%,0_calc(100%-22px))]';
const CLIP_SM = '[clip-path:polygon(0_0,calc(100%-12px)_0,100%_12px,100%_100%,12px_100%,0_calc(100%-12px))]';
const HAZARD = { background: 'repeating-linear-gradient(45deg, rgba(239,68,68,.14) 0 10px, transparent 10px 20px)' };
const pad = (n) => String(n).padStart(2, '0');
/* 🟢 پنجرهٔ آنلاین‌بودن بازیکن — هم‌راستا با PresenceHeartbeat (هر ۳۰ ثانیه) و پنل ادمین/دوست‌ها */
const ONLINE_WINDOW_MS = 90000;
const isProfileOnlineNow = (p, ts = Date.now()) => {
  if (!p || p.deleted_at || p.status !== 'active' || !p.last_seen) return false;
  const seen = new Date(p.last_seen).getTime();
  return Number.isFinite(seen) && (ts - seen) < ONLINE_WINDOW_MS;
};

const MATCH_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;
/* خطای «تابع/جدول مهاجرت ۱۳ روی سرور نصب نیست» → پیش‌نویس محلی و ادامهٔ جریان فعلی */
function isMissingRpcError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '');
  return code === 'PGRST202' || code === '42P01' || code === '42883'
    || /could not find the (function|table)|does not exist|schema cache|relation .* does not exist/i.test(msg);
}
/* پاسخ RPCهای جنگ ممکن است رشتهٔ id، آبجکت match یا خود رکورد باشد. */
function extractWarMatchId(data) {
  if (!data) return '';
  if (typeof data === 'string') return MATCH_ID_RE.test(data) ? data : '';
  if (typeof data !== 'object') return '';
  const queue = [data.match, data.match_id, data.matchId, data.id, data.war_match, data.war];
  for (const c of queue) {
    if (typeof c === 'string' && MATCH_ID_RE.test(c)) return c;
    if (c && typeof c === 'object') {
      const id = c.id || c.match_id || c.matchId || c.war_match_id;
      if (typeof id === 'string' && MATCH_ID_RE.test(id)) return id;
    }
  }
  return '';
}

/* ─────────── 👑 دیبریف شخصی رئیس‌جمهور (نمایش/فال‌بک سمت کلاینت) ─────────── */
const DEBRIEF_GREETING = 'رئیس‌جمهور گرامی';

function cleanDebriefView(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const list = (v, max) => (Array.isArray(v) ? v.map((x) => str(x, 240)).filter(Boolean).slice(0, max) : []);
  const headline = str(raw.headline, 140);
  let message = str(raw.message, 720);
  if (message && !message.startsWith(DEBRIEF_GREETING)) message = `${DEBRIEF_GREETING}، ${message}`.slice(0, 720);
  if (!headline && !message) return null;
  return {
    headline: headline || 'دیبریف محرمانهٔ ستاد کل',
    message,
    keyDecisions: list(raw.keyDecisions, 4),
    risks: list(raw.risks, 4),
    recommendations: list(raw.recommendations, 4),
    nextSteps: list(raw.nextSteps, 4),
  };
}

/* اگر گزارش AI قدیمی دیبریف نداشت یا خروجی مدل ناقص بود، دیبریفی از روی همان گزارش ساخته می‌شود */
function buildDebriefFallback(rep, side, attName, defName) {
  const r = rep && typeof rep === 'object' ? rep : {};
  const wanted = side === 'def' ? 'def' : 'att';
  const myName = wanted === 'att' ? (attName || 'کشور شما') : (defName || 'کشور شما');
  const foeName = wanted === 'att' ? (defName || 'حریف') : (attName || 'حریف');
  const sideLabel = wanted === 'att' ? 'مهاجم' : 'مدافع';
  const scores = r.scores && typeof r.scores === 'object' ? r.scores : {};
  const sa = Number(scores.att);
  const sd = Number(scores.def);
  const hasScores = Number.isFinite(sa) && Number.isFinite(sd);
  const winner = ['att', 'def', 'draw'].includes(r.winnerSide)
    ? r.winnerSide
    : (hasScores ? (sa > sd ? 'att' : sd > sa ? 'def' : 'draw') : '');
  const outcome = winner === wanted ? 'win' : winner === 'draw' ? 'draw' : winner ? 'loss' : 'unknown';
  const myScore = wanted === 'att' ? sa : sd;
  const foeScore = wanted === 'att' ? sd : sa;
  const strengths = Array.isArray(r.myStrengths) ? r.myStrengths.filter(Boolean) : [];
  const weaknesses = Array.isArray(r.myWeaknesses) ? r.myWeaknesses.filter(Boolean) : [];
  const lessons = Array.isArray(r.lessons) ? r.lessons.filter(Boolean) : [];
  const phases = Array.isArray(r.phases) ? r.phases.filter(Boolean) : [];
  const wonPhases = phases.filter((p) => p?.winner === wanted).length;
  const resultLine = hasScores
    ? (outcome === 'win'
      ? `نبرد به سود ${myName} پایان یافت؛ امتیاز نهایی ${toFa(Math.round(myScore))} در برابر ${toFa(Math.round(foeScore))}.`
      : outcome === 'draw'
        ? `نبرد با تساوی ${toFa(Math.round(myScore))} در برابر ${toFa(Math.round(foeScore))} و بدون برندهٔ قطعی پایان یافت.`
        : `نبرد با امتیاز ${toFa(Math.round(myScore))} در برابر ${toFa(Math.round(foeScore))} به زیان ${myName} تمام شد.`)
    : (r.verdict || 'نتیجهٔ نبرد توسط هوش مصنوعی اعلام شد.');
  const headline = r.title
    ? `دیبریف محرمانه: ${String(r.title).trim()}`
    : outcome === 'win'
      ? `${myName} در میدان پیروز شد؛ دیبریف محرمانه برای رئیس‌جمهور`
      : outcome === 'draw'
        ? `تساوی نفس‌گیر ${myName}؛ دیبریف محرمانه برای رئیس‌جمهور`
        : `${myName} در این نبرد شکست خورد؛ دیبریف محرمانه برای رئیس‌جمهور`;
  const message = [
    `${DEBRIEF_GREETING}،`,
    `در نقش ${sideLabel}، ${resultLine}`,
    phases.length ? `در ${toFa(phases.length)} فاز نبرد، ${toFa(wonPhases)} فاز به سود فرماندهی شما ثبت شد.` : '',
    r.turning ? `نقطهٔ عطف نبرد: ${r.turning}` : '',
    outcome === 'win'
      ? 'این پیروزی حاصل انسجام فرماندهی و اجرای دقیق طرح عملیاتی بود؛ اما حفظ آن نیازمند هوشیاری در برابر خطرهای پیش‌رو است.'
      : outcome === 'draw'
        ? 'نتیجهٔ مساوی نشان می‌دهد ظرفیت پیروزی در هر دو سوی میدان وجود داشت؛ تصمیم‌های بعدی مسیر آینده را تعیین می‌کند.'
        : 'این شکست پایان راه نیست؛ شناخت دقیق کاستی‌ها و اصلاح سریع آن‌ها می‌تواند صحنهٔ نبرد بعدی را دگرگون کند.',
  ].filter(Boolean).join(' ').slice(0, 720);
  return {
    headline: headline.slice(0, 140),
    message,
    keyDecisions: (strengths.length ? strengths : [`اجرای طرح عملیاتی ${sideLabel} در برابر ${foeName}`, 'حفظ انسجام فرماندهی و هماهنگی یگان‌ها تا پایان نبرد']).slice(0, 4),
    risks: (weaknesses.length ? weaknesses : ['آسیب‌پذیری خطوط پشتیبانی و لجستیک در برابر فشار طولانی', 'احتمال غافلگیری در جناحین یا محورهای پدافندی پوشش‌داده‌نشده']).slice(0, 4),
    recommendations: (lessons.length ? lessons : ['بازبینی دقیق نقاط ضعف شناسایی‌شده و تخصیص منابع به رفع آن‌ها', 'تنوع‌بخشی به تاکتیک‌ها و تقویت پدافند لایه‌ای در سناریوی بعدی']).slice(0, 4),
    nextSteps: [
      `بررسی کارنامهٔ این نبرد و به‌روزرسانی اولویت‌های راهبردی ${myName}`,
      `آماده‌سازی سناریوی بعدی با تمرکز بر ${weaknesses[0] ? 'رفع ضعف شناسایی‌شده' : 'افزایش عمق تاکتیکی و لجستیک'}`,
      `پایش تحرکات ${foeName} و تقویت آمادگی نیروهای ذخیره`,
    ],
  };
}

/* دیبریف معتبر گزارش AI را برای یک طرف برمی‌گرداند؛ در نبود آن، از روی گزارش می‌سازد */
function resolveDebriefFor(rep, side, attName, defName) {
  if (!rep || typeof rep !== 'object' || rep.source !== 'ai') return null;
  const wanted = side === 'def' ? 'def' : 'att';
  const direct = cleanDebriefView(rep.presidentDebrief)
    || cleanDebriefView(rep.perspectives?.[wanted]?.presidentDebrief);
  if (direct) return direct;
  return buildDebriefFallback(rep, wanted, attName, defName);
}

/* نرمال‌سازی اقلام کاتالوگ نظامی (DB یا فال‌بک) برای بازار نظامی */
function normalizeMilItem(x) {
  if (!x || typeof x !== 'object') return null;
  let costs = x.costs;
  if (typeof costs === 'string') { try { costs = JSON.parse(costs); } catch { costs = {}; } }
  if (!costs || typeof costs !== 'object' || Array.isArray(costs)) costs = {};
  const key = x.key || x.item_key || x.slug || '';
  const name = x.name || x.name_fa || x.title || key;
  if (!key || !name) return null;
  return {
    ...x,
    key,
    name,
    icon: x.icon || '🎖',
    category: x.category || 'سایر',
    power: Number(x.power) || 0,
    cost_wd: Number(x.cost_wd ?? x.cost ?? 0) || 0,
    costs,
    descr: x.descr || x.description || '',
  };
}

const SANCTIONS = [
  { key: 'oil', icon: '🛢️', title: 'تحریم نفتی', cost: 150, def: 'قیمت فروش هدف −۴۰٪', att: 'خرید خودت +۱۰٪ (۲۴س)' },
  { key: 'financial', icon: '🏦', title: 'محاصره مالی', cost: 120, def: 'مالیات هدف −۵۰٪', att: 'مالیات خودت −۱٪ (۲۴س)' },
  { key: 'naval', icon: '🚢', title: 'محاصره دریایی', cost: 180, def: 'استخراج هدف −۳۰٪', att: 'استخراج خودت −۱۰٪ (۲۴س)' },
  { key: 'arms', icon: '🎖', title: 'تحریم تسلیحاتی', cost: 200, def: 'هزینه تجهیزات هدف +۵۰٪', att: 'هزینه خودت +۱۰٪ (۲۴س)' },
  { key: 'cyber', icon: '🕹', title: 'جنگ سایبری', cost: 100, def: 'سرقت ۵٪ منبع تصادفی', att: '۲۵٪ احتمال نتیجه معکوس' },
];
const SAN_LABEL = { sell_mult: 'فروش بازار', buy_mult: 'خرید بازار', tax_mult: 'مالیات روزانه', collect_mult: 'استخراج شرکت‌ها', buy_cost_mult: 'خرید تجهیزات' };

/* ─────────── 🎖 درجه‌های نظامی — مدل ایران ─────────── */
const IR_RANKS = [
  { w: 0, t: 'سرباز دوم', s: {} },
  { w: 1, t: 'سرباز اول', s: { chevrons: 1 } },
  { w: 2, t: 'گروهبان سوم', s: { chevrons: 2 } },
  { w: 4, t: 'گروهبان دوم', s: { chevrons: 3 } },
  { w: 6, t: 'گروهبان یکم', s: { chevrons: 3, arcs: 1 } },
  { w: 8, t: 'استوار دوم', s: { chevrons: 3, arcs: 2 } },
  { w: 10, t: 'استوار یکم', s: { chevrons: 3, arcs: 3 } },
  { w: 12, t: 'ستوان سوم', s: { stars: 1 } },
  { w: 15, t: 'ستوان دوم', s: { stars: 2 } },
  { w: 18, t: 'ستوان یکم', s: { stars: 3 } },
  { w: 21, t: 'سروان', s: { stars: 1, sword: true } },
  { w: 24, t: 'سرگرد', s: { stars: 2, sword: true } },
  { w: 28, t: 'سرهنگ دوم', s: { stars: 3, sword: true } },
  { w: 32, t: 'سرهنگ', s: { stars: 3, sword: true, arcs: 1 } },
  { w: 36, t: 'سرتیپ دوم', s: { stars: 1, wreath: true } },
  { w: 40, t: 'سرتیپ', s: { stars: 2, wreath: true } },
  { w: 45, t: 'سرلشکر', s: { stars: 3, wreath: true } },
  { w: 50, t: 'سپهبد', s: { stars: 4, wreath: true } },
  { w: 55, t: 'ارتشبد', s: { stars: 5, wreath: true } },
];
/* ─────────── 🎖 درجه‌های نظامی — مدل بین‌المللی ─────────── */
const INTL_RANKS = [
  { w: 0, t: 'Private', s: {} },
  { w: 1, t: 'Private First Class', s: { chevrons: 1 } },
  { w: 3, t: 'Corporal', s: { chevrons: 2 } },
  { w: 5, t: 'Sergeant', s: { chevrons: 3 } },
  { w: 8, t: 'Staff Sergeant', s: { chevrons: 3, arcs: 1 } },
  { w: 11, t: 'Sergeant First Class', s: { chevrons: 3, arcs: 2 } },
  { w: 14, t: 'Master Sergeant', s: { chevrons: 3, arcs: 3 } },
  { w: 17, t: 'Second Lieutenant', s: { bars: 1 } },
  { w: 20, t: 'First Lieutenant', s: { bars: 1, silver: true } },
  { w: 23, t: 'Captain', s: { bars: 2 } },
  { w: 26, t: 'Major', s: { leaf: true } },
  { w: 29, t: 'Lieutenant Colonel', s: { leaf: true, silver: true } },
  { w: 32, t: 'Colonel', s: { eagle: true } },
  { w: 36, t: 'Brigadier General', s: { stars: 1 } },
  { w: 40, t: 'Major General', s: { stars: 2 } },
  { w: 45, t: 'Lieutenant General', s: { stars: 3 } },
  { w: 50, t: 'General', s: { stars: 4 } },
];
const rankOf = (list, w) => { let r = list[0]; list.forEach((x) => { if (w >= x.w) r = x; }); return r; };
const nextRank = (list, w) => list.find((x) => w < x.w) || null;

function starPts(cx, cy, r) {
  const p = [];
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    p.push((cx + rad * Math.cos(a)).toFixed(1) + ',' + (cy + rad * Math.sin(a)).toFixed(1));
  }
  return p.join(' ');
}

function RankInsignia({ s = {}, size = 96 }) {
  const gold = '#fbbf24';
  const silver = '#cbd5e1';
  const col = s.silver ? silver : gold;
  const els = [];
  const n = s.stars || 0;
  if (n) {
    const xs = n === 1 ? [50] : n === 2 ? [36, 64] : n === 3 ? [26, 50, 74] : n === 4 ? [20, 40, 60, 80] : [14, 32, 50, 68, 86];
    xs.forEach((x, i) => els.push(<polygon key={'s' + i} points={starPts(x, s.wreath ? 30 : 24, s.wreath ? 9 : 8)} fill={col} />));
  }
  for (let i = 0; i < (s.chevrons || 0); i++) els.push(<path key={'c' + i} d={`M24 ${64 + i * 9} L50 ${54 + i * 9} L76 ${64 + i * 9}`} fill="none" stroke={col} strokeWidth="5" strokeLinecap="round" />);
  for (let i = 0; i < (s.arcs || 0); i++) els.push(<path key={'a' + i} d={`M28 ${94 - i * 7} Q50 ${87 - i * 7} 72 ${94 - i * 7}`} fill="none" stroke={col} strokeWidth="4" strokeLinecap="round" />);
  if (s.bars === 1) els.push(<rect key="b" x="38" y="20" width="24" height="9" rx="2" fill={col} />);
  if (s.bars === 2) els.push(<rect key="b1" x="28" y="20" width="19" height="9" rx="2" fill={col} />, <rect key="b2" x="53" y="20" width="19" height="9" rx="2" fill={col} />);
  if (s.leaf) els.push(<path key="l" d="M50 14 C63 22 63 38 50 45 C37 38 37 22 50 14 Z M50 18 L50 43" fill="none" stroke={col} strokeWidth="2.5" />);
  if (s.eagle) els.push(<text key="e" x="50" y="38" textAnchor="middle" fontSize="28">🦅</text>);
  if (s.sword) els.push(<path key="sw" d="M28 44 L72 44 M33 39 L33 49 M67 39 L67 49" stroke={col} strokeWidth="3" strokeLinecap="round" />);
  if (s.wreath) els.push(<path key="w1" d="M26 20 C18 32 20 44 33 49" fill="none" stroke={col} strokeWidth="3" />, <path key="w2" d="M74 20 C82 32 80 44 67 49" fill="none" stroke={col} strokeWidth="3" />);
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className="drop-shadow-[0_0_16px_rgba(251,191,36,0.4)]">
      {els.length ? els : <circle cx="50" cy="50" r="5" fill={col} opacity="0.5" />}
    </svg>
  );
}

/* ─────────── موتور محلی شبیه‌ساز ─────────── */
const TERMS = ['حمله', 'دفاع', 'پدافند', 'هوایی', 'زرهی', 'موشک', 'پهپاد', 'الکترونیک', 'لجستیک', 'اطلاعات', 'جاسوسی', 'چریک', 'کمین', 'محاصره', 'بمباران', 'ضدحمله', 'سنگر', 'عقب‌نشینی', 'تدارکات', 'غافلگیری', 'خط مقدم', 'توپخانه', 'زیردریایی', 'شب', 'روحیه', 'پشتیبانی', 'ضد هوایی', 'جنگ الکترونیک', 'عملیات ویژه', 'بازشناسی'];
function scoreScenarioJS(t) {
  if (!t || !t.trim()) return 0;
  let s = Math.min(20, Math.floor(t.length / 60));
  let n = 0;
  TERMS.forEach((k) => { if (t.includes(k)) n += 1; });
  s += Math.min(40, n * 4);
  if (/[0-9۰-۹]/.test(t)) s += 10;
  if (t.includes('حمله') && t.includes('دفاع')) s += 15;
  if (t.includes('اگر') || t.includes('در صورت')) s += 10;
  if (/(۱|۲|۳|1|2|3)[.)]/.test(t)) s += 5;
  return Math.min(100, s);
}

/* ───────────  نوار خبری متحرک ─────────── */
function Ticker({ items }) {
  if (!items.length) return null;
  const row = items.join('  ◆  ');
  return (
    <div className="relative mb-6 overflow-hidden border-y border-red-400/20 bg-black/60 py-1.5">
      <style>{`@keyframes warTick { from { transform: translateX(100%); } to { transform: translateX(-100%); } }`}</style>
      <p className="whitespace-nowrap font-display text-[10px] tracking-widest text-red-300/80" style={{ animation: 'warTick 40s linear infinite' }}>📡 {row}</p>
    </div>
  );
}

/* ─────────── 📡 رادار زنده ─────────── */
function RadarPanel({ active, nameOf, spyAlert }) {
  const alertOn = !!spyAlert;
  return (
    <div className={cn('relative border bg-[#0a0c08]/85 p-4 transition-all', CLIP, alertOn ? 'border-purple-400/70 shadow-[0_0_40px_rgba(168,85,247,0.45)]' : 'border-red-400/30')}>
      <style>{`@keyframes nxSpin { to { transform: rotate(360deg); } } @keyframes blip { 0%,100% { opacity: .9; } 50% { opacity: .25; } } @keyframes spyPulse { 0%,100% { box-shadow: 0 0 0 0 rgba(168,85,247,.55); } 50% { box-shadow: 0 0 0 16px rgba(168,85,247,0); } }`}</style>
      <p className={cn('mb-2 flex items-center gap-2 font-display text-[9px] uppercase tracking-[0.3em]', alertOn ? 'text-purple-300' : 'text-red-400')}>
        <Radar size={11} /> رادار میدان نبرد
        {alertOn && <span className="animate-pulse text-[8px] font-black text-purple-300">⚠ شناسایی دشمن</span>}
      </p>
      <div className="relative mx-auto h-60 w-60 rounded-full md:h-64 md:w-64" style={alertOn ? { animation: 'spyPulse 1s infinite' } : undefined}>
        <div className={cn('absolute inset-0 rounded-full border', alertOn ? 'border-purple-400/40' : 'border-red-400/30')} />
        <div className={cn('absolute inset-5 rounded-full border', alertOn ? 'border-purple-400/30' : 'border-red-400/20')} />
        <div className={cn('absolute inset-11 rounded-full border', alertOn ? 'border-purple-400/20' : 'border-red-400/15')} />
        <div className={cn('absolute left-1/2 top-0 h-full w-px', alertOn ? 'bg-purple-400/15' : 'bg-red-400/10')} />
        <div className={cn('absolute left-0 top-1/2 h-px w-full', alertOn ? 'bg-purple-400/15' : 'bg-red-400/10')} />
        <div className="absolute inset-0 rounded-full" style={{ background: `conic-gradient(from 0deg, ${alertOn ? 'rgba(168,85,247,.55)' : 'rgba(239,68,68,.45)'}, transparent 80deg)`, animation: `nxSpin ${alertOn ? '1.1s' : '3s'} linear infinite` }} />
        {active.slice(0, 6).map((m, i) => {
          const ang = (i * 137) % 360;
          const rad = 28 + ((i * 53) % 55);
          const x = 50 + rad * Math.cos((ang * Math.PI) / 180) * 0.9;
          const y = 50 + rad * Math.sin((ang * Math.PI) / 180) * 0.9;
          return <span key={m.id} title={nameOf(m.attacker_country) + ' ⚔ ' + nameOf(m.defender_country)} className={cn('absolute h-2 w-2 rounded-full', alertOn ? 'bg-purple-400 shadow-[0_0_10px_rgba(168,85,247,1)]' : 'bg-red-400 shadow-[0_0_10px_rgba(239,68,68,1)]')} style={{ left: x + '%', top: y + '%', animation: `blip ${1 + (i % 3)}s infinite` }} />;
        })}
        {alertOn && <span className="absolute left-[62%] top-[30%] h-3 w-3 animate-ping rounded-full bg-purple-400 shadow-[0_0_16px_rgba(168,85,247,1)]" />}
        <span className="absolute left-1/2 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,1)]" />
      </div>
      {alertOn ? (
        <p className="mt-2 animate-pulse text-center text-[10px] font-black text-purple-300">🕵️ جاسوس دشمن: {spyAlert.name} در حال اسکن کشور توست!</p>
      ) : (
        <p className="mt-2 text-center text-[9px] text-slate-500">{toFa(active.length)} نبرد فعال در جهان</p>
      )}
    </div>
  );
}

/* ─────────── 🖥 کنسول رویدادها ─────────── */
function BattleConsole({ lines }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [lines]);
  return (
    <div className={cn('border border-emerald-400/20 bg-black/80 p-3', CLIP)}>
      <p className="mb-2 flex items-center gap-2 font-display text-[9px] uppercase tracking-[0.3em] text-emerald-400"><Terminal size={11} /> کنسول فرماندهی</p>
      <div ref={ref} className="chat-scroll h-36 overflow-y-auto font-mono text-[9px] leading-4 text-emerald-300/80">
        {lines.map((l, i) => (<p key={i}><span className="text-emerald-600">[{l.t}]</span> {l.m}</p>))}
        <p className="animate-pulse">▮</p>
      </div>
    </div>
  );
}

/* ─────────── ⚔️ War v5 — MEGA ULTRA + BLITZ ─────────── */
export default function War() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [country, setCountry] = useState(null);
  const [wd, setWd] = useState(0);
  const [targets, setTargets] = useState([]);
  const [onlineMap, setOnlineMap] = useState({});
  const [powerMap, setPowerMap] = useState({});
  const [milMap, setMilMap] = useState({});
  const [milCatalog, setMilCatalog] = useState(MILITARY_FALLBACK);
  const [milCat, setMilCat] = useState('همه');
  const [spiesOnMe, setSpiesOnMe] = useState([]);
  const [matches, setMatches] = useState([]);
  const [myMatches, setMyMatches] = useState([]);
  const [tours, setTours] = useState([]);
  const [settings, setSettings] = useState(null);
  const [sanctions, setSanctions] = useState([]);
  const [tab, setTab] = useState('live');
  const [now, setNow] = useState(Date.now());
  const [target, setTarget] = useState(null);
  const [sanTarget, setSanTarget] = useState(null);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState('');
  const [plan, setPlan] = useState(null);
  const [studioOpen, setStudioOpen] = useState(false);
  const studioRef = useRef(null);
  const effectsRequestedRef = useRef(new Set());
  const [commit, setCommit] = useState(50);
  const [attText, setAttText] = useState('');
  const [defText, setDefText] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [aiState, setAiState] = useState(null); // { matchId, status: 'loading'|'judging'|'done'|'error'|'skipped', model?, provider? }
  const [verdictWait, setVerdictWait] = useState(null); // { matchId, attName, defName, mode, side, phase } — تا اعلام داوری AI نتیجه‌ای نمایش داده نمی‌شود
  const openAnalysisRef = useRef(null);
  const judgePendingRef = useRef(new Set()); // نبردهایی که همین کلاینت در حال داوری/ثبت نتیجهٔ آن‌هاست
  const verdictGateRef = useRef(new Map()); // matchId -> Promise انتظار برای اعلام نتیجه توسط AI
  const matchesRef = useRef([]);
  const targetsRef = useRef([]);
  const [help, setHelp] = useState(false);
  const [spy, setSpy] = useState(null);
  const [spyData, setSpyData] = useState(null);
  const [sim, setSim] = useState(false);
  const [simA, setSimA] = useState('');
  const [simD, setSimD] = useState('');
  const [simCA, setSimCA] = useState(50);
  const [simCD, setSimCD] = useState(50);
  const [simRes, setSimRes] = useState(null);
  const [log, setLog] = useState([]);
    const audioRef = useRef(null);
  const lastPlanIdRef = useRef(null);
  const [spyAlert, setSpyAlert] = useState(null);
  const [blitzPoll, setBlitzPoll] = useState(false);
  const countryRef = useRef(null);
  const openBlitzPlanRef = useRef(null);
  const noticeTimerRef = useRef(null);
  const loadSeqRef = useRef(0);
  const resolvingRef = useRef(new Map());
  const blitzFinishingRef = useRef(false);
  const submittingPlanRef = useRef(false);
  const RESOLVE_RETRY_MS = 60000;

  const flash = (m) => {
    setNotice(m);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => { setNotice(''); noticeTimerRef.current = null; }, 4000);
  };
  useEffect(() => () => { if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current); }, []);
  // به‌روزرسانی Refs برای استفاده در closure ها
  const pushLog = (m) => setLog((L) => [...L.slice(-40), { t: new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }), m }]);
  // با باز/بسته شدن مودال برنامه نبرد یا تغییر نبرد/طرف، میز طراحی از حالت بازِ قبلی باقی نماند
  useEffect(() => { setStudioOpen(false); }, [plan?.id, plan?.side]);

  /* 📦 اعمال یک‌بارهٔ اثر طرح عملیاتی (تخصیص منابع/تجهیزات، رضایت و بودجه) پس از پایان نبرد.
     سرور با دفتر یکتای اثرها از کسر دوباره جلوگیری می‌کند؛ در نبود مهاجرت ۱۳ بی‌صدا نادیده گرفته می‌شود. */
  const applyPlanEffects = async (matchId) => {
    if (!matchId) return null;
    try {
      const { data, error } = await supabase.rpc('war_apply_plan_effects', { p_match: matchId });
      if (error) {
        // اگر مهاجرت ۱۳ نصب نشده باشد، RPC وجود ندارد — بی‌صدا رد می‌شویم.
        if (/function .* does not exist|could not find the function/i.test(error.message || '')) return null;
        pushLog(`⚠️ اعمال اثر طرح ناموفق: ${error.message}`);
        return null;
      }
      if (!data || data.ok === false) {
        if (data?.error) pushLog(`⚠️ اعمال اثر طرح: ${data.error}`);
        return null;
      }
      const applied = Array.isArray(data.applied) ? data.applied : [];
      if (applied.length) {
        pushLog(`📦 اثر طرح عملیاتی اعمال شد (${toFa(applied.length)} مورد)`);
        flash('📦 اثر طرح عملیاتی روی منابع، رضایت و بودجه اعمال شد');
      }
      return data;
    } catch { return null; }
  };

  /* خواندن طرح ثبت‌شدهٔ طرف خودم (فقط برای تزریق به AI؛ سرور هم مستقل از این، طرح‌ها را می‌خواند) */
  const loadOwnPlan = async (matchId, side) => {
    if (!matchId || (side !== 'att' && side !== 'def')) return null;
    try {
      const { data, error } = await supabase.from('war_scenario_plans')
        .select('markers, zones, allocations, commit_pct, status, att_text, def_text')
        .eq('match_id', matchId).eq('side', side).maybeSingle();
      if (error || !data) return null;
      const markers = Array.isArray(data.markers) ? data.markers : [];
      const zones = Array.isArray(data.zones) ? data.zones : [];
      const allocations = Array.isArray(data.allocations) ? data.allocations : [];
      const attText = String(data.att_text || '');
      const defText = String(data.def_text || '');
      if (!markers.length && !zones.length && !allocations.length && !attText.trim() && !defText.trim()) return null;
      return { markers, zones, allocations, attText, defText, commitPct: data.commit_pct };
    } catch { return null; }
  };

  /* 📣 اعلام نبردهای تازه‌تمام‌شده در کانال‌های رسمی (روبیکا/تلگرام)، بدون بلاک‌کردن UI.
     فقط نبردهایی که حداکثر ۱۰ دقیقه پیش تمام شده‌اند؛ سرور هم تازگی (۶۰ دقیقه) و
     دسترسی کاربر را بررسی و ضدتکرار را در دیتابیس اعمال می‌کند. */
  const announceFinishedMatches = (rows) => {
    if (!Array.isArray(rows)) return;
    const cutoff = Date.now() - 10 * 60 * 1000;
    for (const m of rows) {
      if (!m?.id || m.status !== 'finished') continue;
      const ts = m.finished_at ? new Date(m.finished_at).getTime() : 0;
      if (!ts || ts < cutoff) continue;
      notifyEvent('war_finished', m.id);
    }
  };

  const load = async () => {
    if (!user?.id) return;
    // جلوگیری از بازنویسی داده‌های تازه با پاسخ‌های قدیمی‌ترِ درخواست‌های هم‌زمان
    const seq = ++loadSeqRef.current;
    const cRes = await supabase.from('player_countries').select('*').eq('user_id', user.id).maybeSingle();
    if (seq !== loadSeqRef.current) return;
    const c = cRes.data || null;
    countryRef.current = c;
    setCountry(c);
    const myMatchesQuery = c?.id
      ? supabase.from('war_matches').select('*')
        .or(`attacker_country.eq.${c.id},defender_country.eq.${c.id}`)
        .order('created_at', { ascending: false })
        .limit(80)
      : Promise.resolve({ data: [] });
    // نبردهای تازه‌تمام‌شده (برای اعلام در کانال‌ها؛ مستقل از اینکه در ۶۰ ردیف آخر باشند)
    const recentFinQuery = supabase.from('war_matches').select('id, status, finished_at')
      .eq('status', 'finished')
      .gte('finished_at', new Date(Date.now() - 10 * 60 * 1000).toISOString())
      .order('finished_at', { ascending: false })
      .limit(20);
    const [prRes, tgRes, mRes, tRes, sRes, saRes, invRes, myRes, finRes, catRes, spyRes] = await Promise.all([
      supabase.from('profiles').select('war_dollars').eq('id', user.id).single(),
      supabase.from('player_countries').select('id, name_fa, name_en, flag, user_id').neq('user_id', user.id),
      supabase.from('war_matches').select('*').order('created_at', { ascending: false }).limit(60),
      supabase.from('war_tournaments').select('*').order('created_at', { ascending: false }).limit(5),
      supabase.from('war_settings').select('*').eq('id', 1).maybeSingle(),
      supabase.from('sanctions').select('*').order('created_at', { ascending: false }).limit(20),
      supabase.from('military_inventory').select('country_id, name, power, qty, item_key'),
      myMatchesQuery,
      recentFinQuery,
      supabase.from('military_catalog').select('*'),
      c?.id ? supabase.from('spy_ops').select('*').eq('target_country', c.id).order('created_at', { ascending: false }).limit(12) : Promise.resolve({ data: [] }),
    ]);
    if (seq !== loadSeqRef.current) return;
    setWd(prRes.data?.war_dollars ?? 0);
    const tgRows = tgRes.data || [];
    targetsRef.current = tgRows;
    setTargets(tgRows);
    // 🟢 وضعیت آنلاین مالک هر کشور هدف (برای قفل کردن نبرد تن‌به‌تن با بازیکنان آفلاین)
    const ownerIds = [...new Set(tgRows.map((t) => t.user_id).filter(Boolean))];
    if (ownerIds.length) {
      try {
        const { data: profRows } = await supabase
          .from('profiles')
          .select('id, status, last_seen, deleted_at')
          .in('id', ownerIds);
        if (seq !== loadSeqRef.current) return;
        setOnlineMap(Object.fromEntries((profRows || []).map((r) => [r.id, r])));
      } catch { /* وضعیت آنلاین اختیاری است */ }
    } else {
      setOnlineMap({});
    }
    const ms = mRes.data || [];
    setMatches(ms);
    announceFinishedMatches(finRes?.data || []);
    setMyMatches(Array.isArray(myRes?.data) ? myRes.data : []);
    setTours(tRes.data || []);
    setSettings(sRes.data || null);
    setSanctions(saRes.data || []);
    const catRows = Array.isArray(catRes?.data) ? catRes.data : [];
    const catNorm = catRows.map(normalizeMilItem).filter(Boolean);
    setMilCatalog(catNorm.length ? catNorm : MILITARY_FALLBACK);
    setSpiesOnMe(Array.isArray(spyRes?.data) ? spyRes.data : []);
    const pm = {}; const mm = {};
    (invRes.data || []).forEach((x) => {
      const qty = Number(x.qty) || 0;
      const pw = Number(x.power) || 0;
      pm[x.country_id] = (pm[x.country_id] || 0) + pw * qty;
      if (!mm[x.country_id]) mm[x.country_id] = [];
      mm[x.country_id].push({ ...x, qty, power: pw });
    });
    setPowerMap(pm);
    setMilMap(mm);
    ms.forEach((m) => {
      if (m.status === 'finished' || !m.scheduled_at) return;
      if (new Date(m.scheduled_at).getTime() >= Date.now() - 10 * 60000) return;
      // هر نبرد حداکثر هر ۶۰ ثانیه یک‌بار به‌صورت خودکار حل می‌شود تا حلقهٔ بی‌پایان ایجاد نشود
      const lastTry = resolvingRef.current.get(m.id) || 0;
      if (Date.now() - lastTry < RESOLVE_RETRY_MS) return;
      const side = c ? (m.attacker_country === c.id ? 'att' : m.defender_country === c.id ? 'def' : null) : null;
      if (isAiBattleMode(m.mode)) {
        // نبردهای AI (تن‌به‌تن/سریع) فقط توسط شرکت‌کننده و پس از داوری AI حل می‌شوند؛
        // اگر AI خطا داد، resolveStoredMatch خودش به موتور محلی برمی‌گردد.
        if (!side) return;
        resolvingRef.current.set(m.id, Date.now());
        resolveStoredMatch(m, side)
          .then((ok) => {
            if (ok) load();
            else resolvingRef.current.delete(m.id);
          })
          .catch(() => resolvingRef.current.delete(m.id));
        return;
      }
      resolvingRef.current.set(m.id, Date.now());
      Promise.resolve(supabase.rpc('war_resolve_match', { p_id: m.id }))
        .then(async ({ data, error } = {}) => {
          if (error || data?.ok === false) {
            resolvingRef.current.delete(m.id);
            return;
          }
          await applyPlanEffects(m.id);
          load();
        })
        .catch(() => resolvingRef.current.delete(m.id));
    });
  };

   useEffect(() => {
    if (!user?.id) return undefined;
    load();
    pushLog('سیستم فرماندهی آنلاین شد. منتظر دستورات...');
    const t = setInterval(() => setNow(Date.now()), 1000);
    
    const ch = supabase
      .channel('war-ultra-' + user?.id + '-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'war_matches' }, async (p) => {
        if (p.eventType === 'UPDATE' && p.new?.status === 'finished' && isAiBattleMode(p.new?.mode)) {
          // نتیجهٔ نبردهای هوش‌مصنوعی‌محور را پیش از داوری AI در لاگ اعلام نمی‌کنیم
          pushLog('⚔️ نبرد ' + (p.new?.mode === 'blitz' ? 'سریع' : 'تن‌به‌تن') + ' به پایان رسید — نتیجه توسط هوش مصنوعی اعلام می‌شود');
        } else {
          pushLog(p.eventType === 'UPDATE' && p.new?.status === 'finished' ? '⚔️ یک نبرد به پایان رسید: ' + (p.new?.public_result || '') : '📡 رویداد جدید نبرد ثبت شد');
        }

        // ✅ ۱. اگر نبرد تمام شده و مربوط به کاربر است، نتیجه را فقط از مسیر گیتِ داوری AI نشان بده
        if (
          p.eventType === 'UPDATE' &&
          p.new?.status === 'finished' &&
          countryRef.current?.id &&
          (p.new.attacker_country === countryRef.current.id || p.new.defender_country === countryRef.current.id) &&
          !judgePendingRef.current.has(p.new.id)
        ) {
          openAnalysisRef.current?.(p.new);
        }

        // ✅ ۲. اگر نبرد بلیتز جدید ساخته شده و مربوط به کاربر است، مودال سناریو را باز کن
        if (
          p.eventType === 'INSERT' &&
          p.new?.mode === 'blitz' &&
          p.new?.status !== 'finished' &&
          countryRef.current?.id &&
          (p.new.attacker_country === countryRef.current.id || p.new.defender_country === countryRef.current.id)
        ) {
          if (openBlitzPlanRef.current) {
            openBlitzPlanRef.current(p.new.id);
          }
        }

        // ✅ ۲.۵. اعلام شروع هر نبرد تازه (دوئل/بلیتز/تورنمنت) در کانال‌ها
        if (
          p.eventType === 'INSERT' &&
          p.new?.id &&
          p.new?.status !== 'finished' &&
          countryRef.current?.id &&
          (p.new.attacker_country === countryRef.current.id || p.new.defender_country === countryRef.current.id)
        ) {
          notifyEvent('war_started', p.new.id);
        }

        load();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sanctions' }, () => { 
        pushLog('🥶 یک تحریم جدید در جهان ثبت شد'); 
        load(); 
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, (p) => {
        const row = p.new;
        if (!row?.id) return;
        setOnlineMap((prev) => (prev && Object.prototype.hasOwnProperty.call(prev, row.id)
          ? { ...prev, [row.id]: { ...prev[row.id], ...row } }
          : prev));
      })
      .subscribe();

    return () => { 
      clearInterval(t); 
      supabase.removeChannel(ch); 
    };
    // eslint-disable-next-line
  }, [user?.id]);
  /* 🕵️ واکنش رادار به جاسوسی از کشور من */
  useEffect(() => {
    if (!country?.id) return undefined;
    const ch = supabase
      .channel('spy-radar-' + country.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'spy_ops', filter: `target_country=eq.${country.id}` }, async (p) => {
        const { data } = await supabase.from('player_countries').select('name_fa, flag').eq('id', p.new?.spy_country).maybeSingle();
        const nm = (data?.flag || '🕵️') + ' ' + (data?.name_fa || 'دشمن ناشناس');
        setSpyAlert({ name: nm });
        pushLog('🚨 شناسایی راداری دشمن: ' + nm);
        flash('🕵️ هشدار: ' + nm + ' در حال جاسوسی از کشور توست!');
        setTimeout(() => setSpyAlert(null), 10000);
      })
      .subscribe();
    return () => supabase.removeChannel(ch);
    // eslint-disable-next-line
  }, [country?.id]);

  /* ─────────── ⚡ حالت جنگ سریع (BLITZ) ─────────── */
  const openBlitzPlan = async (matchOrId) => {
    const matchId = typeof matchOrId === 'string' ? matchOrId : matchOrId?.id;
    if (!matchId) return;
    const { data: m } = await supabase.from('war_matches').select('*').eq('id', matchId).single();
    const me = countryRef.current || country;
    if (!m || !me) return;
    const side = m.attacker_country === me.id ? 'att' : m.defender_country === me.id ? 'def' : null;
    if (!side) return;
    setPlan({ id: m.id, side, mode: 'blitz', deadline: m.scheduled_at });
  };
  const joinBlitz = async () => {
    setBusy('blitz');
    const { data, error } = await supabase.rpc('war_blitz_queue_join', { p_join: true });
    setBusy(null);
    if (error) return flash('❌ ' + error.message);
    if (data?.ok === false) return flash('❌ ' + data.error);
    const found = data?.match || data?.match_id;
    if (found) {
      setBlitzPoll(false);
      pushLog('⚡ حریف بلیتز پیدا شد — نبرد ۹۰ ثانیه‌ای آغاز شد!');
      flash('⚡ حریف پیدا شد! فقط ۹۰ ثانیه مهلت داری!');
      notifyWarStarted(found, { mode: 'blitz' });
      load();
      openBlitzPlan(found);
    } else {
      setBlitzPoll(true);
      flash('⚡ در صف جنگ سریع — دنبال حریف آنلاین...');
    }
  };
  const leaveBlitz = async () => {
    setBlitzPoll(false);
    await supabase.rpc('war_blitz_queue_join', { p_join: false });
    flash('🚪 از صف جنگ سریع خارج شدی');
  };
  useEffect(() => {
    if (!blitzPoll) return undefined;
    const t = setInterval(async () => {
      const { data } = await supabase.rpc('war_blitz_queue_join', { p_join: true });
      const found = data?.match || data?.match_id;
      if (found) {
        setBlitzPoll(false);
        pushLog('⚡ حریف بلیتز پیدا شد — نبرد ۹۰ ثانیه‌ای آغاز شد!');
        flash('⚡ حریف پیدا شد! فقط ۹۰ ثانیه مهلت داری!');
        notifyWarStarted(found, { mode: 'blitz' });
        load();
        openBlitzPlanRef.current?.(found);
      }
    }, 3000);
    return () => clearInterval(t);
    // eslint-disable-next-line
  }, [blitzPoll]);
  useEffect(() => {
  countryRef.current = country;
  targetsRef.current = targets;
  openBlitzPlanRef.current = openBlitzPlan;
}, [country, targets, openBlitzPlan]);

  useEffect(() => { matchesRef.current = matches; }, [matches]);

  /* 🟢 تازه‌سازی دوره‌ای وضعیت آنلاین هدف‌ها (در کنار Realtime و تیک هر ثانیه) */
  useEffect(() => {
    if (!user?.id) return undefined;
    const tick = async () => {
      const ids = [...new Set((targetsRef.current || []).map((t) => t.user_id).filter(Boolean))];
      if (!ids.length) return;
      try {
        const { data } = await supabase
          .from('profiles')
          .select('id, status, last_seen, deleted_at')
          .in('id', ids);
        if (Array.isArray(data)) {
          setOnlineMap(Object.fromEntries(data.map((r) => [r.id, r])));
        }
      } catch { /* ignore */ }
    };
    const iv = setInterval(tick, 15000);
    return () => clearInterval(iv);
  }, [user?.id]);

  /* ⚡ حل خودکار نبردهای بلیتز بعد از ۹۰ ثانیه + توزیع غنایم
     اگر هر دو طرف سناریو فرستاده باشند، ابتدا داوری AI انجام می‌شود؛ فقط در صورت
     خطای AI یا کامل‌نبودن سناریوها موتور محلی نتیجه را نهایی می‌کند. */
  const blitzDue = matches.some((m) => m.mode === 'blitz' && m.status !== 'finished' && m.scheduled_at && new Date(m.scheduled_at).getTime() < Date.now());
  useEffect(() => {
    if (!blitzDue) return undefined;
    let stopped = false;
    const tick = async () => {
      if (blitzFinishingRef.current || stopped) return;
      blitzFinishingRef.current = true;
      try {
        const cId = countryRef.current?.id;
        const nowMs = Date.now();
        const due = (matchesRef.current || []).filter((m) => m.mode === 'blitz' && m.status !== 'finished' && m.scheduled_at && new Date(m.scheduled_at).getTime() < nowMs);
        if (!due.length) return;
        const mineDue = due.filter((m) => cId && (m.attacker_country === cId || m.defender_country === cId));
        const mineBoth = mineDue.filter((m) => m.att_sub && m.def_sub);
        if (mineBoth.length) {
          for (const m of mineBoth) {
            if (stopped) return;
            if (judgePendingRef.current.has(m.id)) continue; // submitPlan خودش با AI داوری و ثبت می‌کند
            const last = resolvingRef.current.get(m.id) || 0;
            if (Date.now() - last < 5000) continue;
            resolvingRef.current.set(m.id, Date.now());
            const side = m.attacker_country === cId ? 'att' : 'def';
            try {
              const ok = await resolveStoredMatch(m, side, { blitzExpired: true });
              if (ok) {
                const { data: mFin } = await supabase.from('war_matches').select('*').eq('id', m.id).maybeSingle();
                if (mFin?.status === 'finished' && !stopped) openAnalysisRef.current?.(mFin);
              } else {
                resolvingRef.current.delete(m.id);
              }
            } catch {
              resolvingRef.current.delete(m.id);
            }
          }
          if (!stopped) load();
          // تا وقتی نبردهای من با هر دو سناریو در صف داوری/حل هستند، تابع سراسری
          // finish_expired صدا زده نمی‌شود تا نبرد را با موتور محلی نبندد.
          return;
        }
        if (mineDue.some((m) => judgePendingRef.current.has(m.id))) return;
        // نبردهای بلیتزِ دارای هر دو سناریو (حتی متعلق به کاربران دیگر) تا ۴۵ ثانیه پس از
        // پایان مهلت فرصت دارند توسط کلاینتِ شرکت‌کننده با داوری AI بسته شوند؛ تابع سراسری
        // دیتابیس نباید زودتر آن‌ها را با منطق محلی حل کند.
        const judgeGrace = due.some((m) => m.att_sub && m.def_sub && (nowMs - new Date(m.scheduled_at).getTime() < 45000));
        if (judgeGrace) return;
        const { error } = await supabase.rpc('war_blitz_finish_expired');
        if (!error && !stopped) load();
      } finally {
        blitzFinishingRef.current = false;
      }
    };
    tick();
    const t = setInterval(tick, 4000);
    return () => { stopped = true; clearInterval(t); };
    // eslint-disable-next-line
  }, [blitzDue]);
  /* 🎵 موسیقی جنگ برای همه نبردها (blitz/duel/tournament) با resume هوشمند */
  useEffect(() => {
    if (!plan) {
      // plan بسته شد — pause کن (ولی currentTime حفظ می‌شود)
      if (audioRef.current) {
        audioRef.current.pause();
      }
      return;
    }
    // plan باز شد
    if (lastPlanIdRef.current !== plan.id) {
      // plan جدید — از اول شروع کن
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
      window.dispatchEvent(new CustomEvent('nexus-music-pause'));
      const audio = new Audio('/audio/musicplaying_war.mp3');
      audio.loop = true;
      audio.volume = 0.9;
      audioRef.current = audio;
      lastPlanIdRef.current = plan.id;
      audio.play().catch(() => {
        const un = () => { window.removeEventListener('pointerdown', un); audio.play().catch(() => {}); };
        window.addEventListener('pointerdown', un);
      });
    } else {
      // همان plan — از ادامه پخش کن (resume)
      if (audioRef.current) {
        audioRef.current.play().catch(() => {});
      }
    }
    // eslint-disable-next-line
  }, [plan?.id]);

  /* 🎵 توقف موسیقی وقتی نبرد تمام شد */
  useEffect(() => {
    if (analysis && audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
      lastPlanIdRef.current = null;
    }
  }, [analysis]);
  useEffect(() => () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
  }, []);
  /* ⏱ پایان زمان بلیتز: بستن مودال + قطع موسیقی + اعلام نتیجه */
  useEffect(() => {
    if (!plan || plan.mode !== 'blitz') return undefined;
    let stopped = false;
    const t = setInterval(async () => {
      if (stopped) return;
      const { data: m } = await supabase.from('war_matches').select('*').eq('id', plan.id).single();
      if (stopped) return;
      if (!m) { setPlan(null); return; }
      const expired = m.scheduled_at && new Date(m.scheduled_at).getTime() < Date.now();
      if (m.status === 'finished') {
        stopped = true;
        clearInterval(t);
        setPlan(null);
        openAnalysisRef.current?.(m);
        flash('🏁 زمان تمام شد — نتیجهٔ نبرد سریع در حال اعلام است…');
        load();
      } else if (expired) {
        stopped = true;
        clearInterval(t);
        const cNow = countryRef.current || country;
        const sideNow = cNow ? (m.attacker_country === cNow.id ? 'att' : m.defender_country === cNow.id ? 'def' : null) : null;
        // اگر هر دو طرف سناریو فرستاده‌اند، پیش از هر حل محلی ابتدا هوش مصنوعی داوری می‌کند
        if (isAiBattleMode(m.mode) && m.att_sub && m.def_sub && sideNow && !judgePendingRef.current.has(m.id)) {
          const attNm = nameOf(m.attacker_country);
          const defNm = m.defender_country ? nameOf(m.defender_country) : '—';
          judgePendingRef.current.add(m.id);
          setPlan(null);
          setVerdictWait({ matchId: m.id, attName: attNm, defName: defNm, mode: m.mode, side: sideNow, phase: 'judging' });
          flash('⚖️ زمان تمام شد — هوش مصنوعی در حال داوری نبرد سریع است…');
          try {
            await resolveStoredMatch(m, sideNow);
            const { data: mDone } = await supabase.from('war_matches').select('*').eq('id', m.id).maybeSingle();
            judgePendingRef.current.delete(m.id);
            if (mDone?.status === 'finished') {
              openAnalysisRef.current?.(mDone);
              flash('🏁 زمان تمام شد — نتیجهٔ نبرد سریع توسط هوش مصنوعی اعلام شد');
            } else {
              setVerdictWait((w) => (w && w.matchId === m.id ? null : w));
              flash('🏁 زمان تمام شد — نتیجه نبرد سریع به‌زودی اعلام می‌شود');
            }
          } catch {
            judgePendingRef.current.delete(m.id);
            setVerdictWait((w) => (w && w.matchId === m.id ? null : w));
          }
          load();
          return;
        }
        const { error: finErr } = await supabase.rpc('war_blitz_finish_expired');
        const { data: m2 } = await supabase.from('war_matches').select('*').eq('id', m.id).single();
        setPlan(null);
        if (m2?.status === 'finished') {
          await applyPlanEffects(m.id);
          openAnalysisRef.current?.(m2);
          flash('🏁 زمان تمام شد — نتیجهٔ نبرد سریع در حال اعلام است…');
        } else if (finErr) {
          flash('⏱ زمان تمام شد — نتیجه‌گیری خودکار ناموفق بود و دوباره تلاش می‌شود');
        } else {
          flash('🏁 زمان تمام شد — نتیجه نبرد سریع به‌زودی اعلام می‌شود');
        }
        load();
      }
    }, 1000);
    return () => { stopped = true; clearInterval(t); };
    // eslint-disable-next-line
  }, [plan?.id, plan?.mode]);

  const mySide = (m) => (country && m.attacker_country === country.id ? 'att' : country && m.defender_country === country.id ? 'def' : null);
  const nameOf = (id) => {
    const c = countryRef.current || country;
    if (c && id === c.id) return c.name_fa;
    const t = (targetsRef.current || targets).find((x) => x.id === id);
    return t?.name_fa || '—';
  };
  // همهٔ نبردهای من (از جمله قدیمی‌تر از ۶۰ نبرد اخیر جهانی) + نبردهای زنده
  const myAll = (() => {
    const map = new Map();
    [...myMatches, ...matches].forEach((m) => { if (m?.id) map.set(m.id, m); });
    return [...map.values()].sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
  })();
  const finishedMine = myAll.filter((m) => m.status === 'finished' && mySide(m));
  const wins = finishedMine.filter((m) => m.winner_country && m.winner_country === country?.id).length;
  const decidedMine = finishedMine.filter((m) => m.winner_country === m.attacker_country || m.winner_country === m.defender_country);
  const draws = finishedMine.length - decidedMine.length;
  const losses = decidedMine.length - wins;
  const [rankModel, setRankModel] = useState(() => {
    try { return localStorage.getItem('nexus-rank-model-' + (user?.id || 'x')) || 'ir'; } catch { return 'ir'; }
  });
  const switchModel = (m) => {
    setRankModel(m);
    try { localStorage.setItem('nexus-rank-model-' + (user?.id || 'x'), m); } catch { /* ignore */ }
  };
  const RLIST = rankModel === 'ir' ? IR_RANKS : INTL_RANKS;
  const rank = rankOf(RLIST, wins);
  const nxt = nextRank(RLIST, wins);
  const hall = (() => {
    const c = {};
    matches.filter((m) => m.status === 'finished' && m.winner_country).forEach((m) => { c[m.winner_country] = (c[m.winner_country] || 0) + 1; });
    return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 3);
  })();

  /* اعلام شروع نبرد در کانال‌ها؛ اگر RPC شناسه نداد، تازه‌ترین نبرد مرتبط را پیدا می‌کنیم. */
  const notifyWarStarted = async (data, fallback = {}) => {
    let mid = extractWarMatchId(data);
    if (!mid) {
      try {
        const me = countryRef.current || country;
        const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
        let q = supabase.from('war_matches')
          .select('id, status, created_at, mode, attacker_country, defender_country')
          .gte('created_at', since)
          .order('created_at', { ascending: false })
          .limit(12);
        if (fallback.mode) q = q.eq('mode', fallback.mode);
        if (fallback.defender) q = q.eq('defender_country', fallback.defender);
        const { data: rows } = await q;
        const row = (rows || []).find((m) => {
          if (m.status === 'finished') return false;
          if (fallback.attacker && me?.id && m.attacker_country !== me.id) return false;
          if (fallback.defender && m.defender_country !== fallback.defender) return false;
          if (!fallback.defender && me?.id) {
            return m.attacker_country === me.id || m.defender_country === me.id;
          }
          return true;
        });
        mid = row?.id || '';
      } catch { mid = ''; }
    }
    if (mid) notifyEvent('war_started', mid);
  };

  const declareDuel = async () => {
    if (!target) return flash('❌ اول هدف را انتخاب کن');
    // ⛔ نبرد تن‌به‌تن فقط با بازیکن آنلاین (سرور هم با تریگر همین را بررسی می‌کند)
    const freshTarget = (targetsRef.current || []).find((x) => x.id === target.id) || target;
    if (!isProfileOnlineNow(onlineMap[freshTarget.user_id], Date.now())) {
      return flash('❌ حریف آفلاین است — نبرد تن‌به‌تن فقط با بازیکنان آنلاین ممکن است');
    }
    setBusy('duel');
    const { data, error } = await supabase.rpc('war_declare_duel', { p_defender: target.id });
    setBusy(null);
    if (error) return flash('❌ ' + (error.message || 'اعلام جنگ ناموفق بود'));
    if (data && data.ok === false) return flash('❌ ' + (data.error || 'اعلام جنگ ناموفق بود'));
    notifyWarStarted(data, { defender: target.id });
    pushLog('⚔️ اعلام جنگ به ' + target.name_fa + ' — آژیر سراسری فعال شد');
    flash('🚨 اعلام جنگ! آژیر سراسری پخش شد — نبرد به‌زودی');
    load();
  };
  const forfeit = async (id) => {
    if (!window.confirm('از این نبرد انصراف می‌دهی؟ حریف برنده می‌شود!')) return;
    setBusy('ff' + id);
    const { data, error } = await supabase.rpc('war_forfeit', { p_match: id });
    setBusy(null);
    if (error) return flash('❌ ' + error.message);
    if (data && data.ok === false) return flash('❌ ' + data.error);
    pushLog('🏳️ انصراف ثبت شد');
    flash('🏳️ انصراف ثبت شد — نبرد بسته شد');
    load();
  };
  const doSpy = async (t) => {
    setBusy('spy' + t.id);
    const { data, error } = await supabase.rpc('war_spy', { p_target: t.id });
    setBusy(null);
    if (error) return flash('❌ ' + error.message);
    if (data && data.ok === false) return flash('❌ ' + data.error);
    pushLog('🕵️ عملیات جاسوسی روی ' + t.name_fa + ' ' + (data.free ? '(رایگان — قبلاً انجام شده)' : '(−۵۰ WD)') + ' موفق شد');
    setSpy(t);
    setSpyData(data.intel);
    load();
  };
  const applySanction = async (type) => {
    if (!sanTarget) return flash('❌ اول هدف تحریم را انتخاب کن');
    setBusy('san' + type);
    const { data, error } = await supabase.rpc('war_apply_sanction', { p_defender: sanTarget.id, p_type: type });
    setBusy(null);
    if (error) return flash('❌ ' + error.message);
    if (data && data.ok === false) return flash('❌ ' + data.error);
    pushLog('🥶 تحریم ' + SANCTIONS.find((s) => s.key === type)?.title + ' روی ' + sanTarget.name_fa + ' اعمال شد');
    flash('🥶 تحریم اعمال شد — جنگ سرد آغاز شد');
    load();
  };

  /* 🎖 خرید تجهیزات از بازار نظامی داخل اتاق جنگ — RPC buy_military */
  const buyMilitary = async (item) => {
    if (!item?.key || busy) return;
    const costWd = Number(item.cost_wd ?? item.cost ?? 0);
    const costs = item.costs && typeof item.costs === 'object' ? item.costs : {};
    if (wd < costWd) return flash('❌ دلار جنگ (WD) کافی نیست');
    const lacks = Object.entries(costs).find(([k, v]) => (Number(country?.resources?.[k]) || 0) < Number(v));
    if (lacks) return flash('❌ منبع کافی نیست: ' + (RESOURCES[lacks[0]]?.label || lacks[0]));
    setBusy('mil-' + item.key);
    try {
      const { data, error } = await supabase.rpc('buy_military', { p_item_key: item.key, p_qty: 1 });
      if (error) return flash('❌ فروشگاه نظامی در دسترس نیست: ' + error.message);
      if (data && data.ok === false) return flash('❌ ' + (data.error || 'خرید ناموفق بود'));
      pushLog('🎖 تجهیز نظامی «' + (item.name || item.key) + '» از بازار نظامی خریداری شد');
      flash('✅ ' + (item.name || 'تجهیز نظامی') + ' به زرادخانه اضافه شد');
      await load();
    } finally {
      setBusy(null);
    }
  };

  /* 🤖 ابزارهای مشترک تحلیل/داوری هوش مصنوعی — فقط برای «نبرد تن‌به‌تن» و «جنگ سریع» */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const buildBaseLocal = (m, side) => {
    try {
      return analyzeBattle({
        attName: nameOf(m.attacker_country),
        defName: m.defender_country ? nameOf(m.defender_country) : '—',
        attScenario: m.att_scenario || '',
        defScenario: m.def_scenario || '',
        attCommit: m.att_commit ?? 50,
        defCommit: m.def_commit ?? 50,
        playerSide: side === 'def' ? 'def' : 'att',
      });
    } catch { return null; }
  };
  const patchMatchInLists = (matchId, patch) => {
    if (!matchId) return;
    setMatches((prev) => prev.map((x) => (x.id === matchId ? { ...x, ...patch } : x)));
    setMyMatches((prev) => prev.map((x) => (x.id === matchId ? { ...x, ...patch } : x)));
  };

  /* گزارش/دیدِ AI را برای نبرد می‌گیرد، در مودال می‌گذارد و ذخیره می‌کند. اگر گزارش داوری AI
     از قبل موجود باشد ولی دیدِ اختصاصی این طرف را نداشته باشد، نتیجه/عنوان/امتیاز همان داوری
     حفظ می‌شود و فقط دید این طرف تکمیل می‌شود. */
  const applyAiToMatch = async (m, side, opts = {}) => {
    if (!m || !isAiBattleMode(m.mode) || (side !== 'att' && side !== 'def')) return null;
    const existing = normalizeReport(m.ai_report);
    // اگر گزارش AI ذخیره‌شده برای دیدِ همین طرف آماده است، درخواست تازه نمی‌فرستیم
    if (existing?.source === 'ai') {
      const forSide = reportForSide(existing, side);
      if (forSide) {
        setAiState({ matchId: m.id, status: 'done', model: forSide.model, provider: forSide.provider });
        return forSide;
      }
    }
    const base = buildBaseLocal(m, side);
    setAiState((prev) => (prev?.matchId === m.id ? { ...prev, status: 'loading' } : { matchId: m.id, status: 'loading' }));
    const res = await requestBattleAi(m, {
      attName: opts.attName || nameOf(m.attacker_country),
      defName: opts.defName || nameOf(m.defender_country),
      playerSide: side,
      baseReport: opts.baseReport || base?.report,
      plan: opts.plan || await loadOwnPlan(m.id, side),
    });
    if (!res?.report) {
      const error = res?.error || 'failed';
      if (existing?.source === 'ai') {
        // گزارش و نتیجهٔ اصلی AI از قبل موجود است؛ فقط دید اختصاصی این طرف کامل نشد
        setAiState((prev) => (prev?.matchId === m.id ? { matchId: m.id, status: 'done', model: existing.model, provider: existing.provider, perspectiveError: error } : prev));
      } else {
        setAiState((prev) => (prev?.matchId === m.id ? { matchId: m.id, status: error === 'no_scenario' ? 'skipped' : 'error', error } : prev));
      }
      return null;
    }
    const merged = res.report;
    // اگر گزارش قبلی AI برای طرف مقابل ساخته شده بود، دیدِ او را هم نگه دار تا با ذخیرهٔ جدید از دست نرود
    if (existing?.source === 'ai') {
      const prevPersp = existing.perspectives && typeof existing.perspectives === 'object' ? { ...existing.perspectives } : {};
      const prevSide = existing.perspectiveSide === 'def' ? 'def' : existing.perspectiveSide === 'att' ? 'att' : null;
      if (prevSide) {
        // دیدِ طرف مقابل (قوت/ضعف/درس‌ها و دیبریف شخصی رئیس‌جمهورش) نباید با ذخیرهٔ گزارش جدید از دست برود
        const existingDebrief = cleanDebriefView(existing.presidentDebrief)
          || cleanDebriefView(prevPersp[prevSide]?.presidentDebrief);
        if (!prevPersp[prevSide]) {
          prevPersp[prevSide] = {
            myStrengths: existing.myStrengths || [],
            myWeaknesses: existing.myWeaknesses || [],
            lessons: existing.lessons || [],
            ...(existingDebrief ? { presidentDebrief: existingDebrief } : {}),
          };
        } else if (existingDebrief && !prevPersp[prevSide].presidentDebrief) {
          prevPersp[prevSide] = { ...prevPersp[prevSide], presidentDebrief: existingDebrief };
        }
      }
      merged.perspectives = { ...prevPersp, ...(merged.perspectives || {}) };
      // اگر برای طرف مقابل دیبریفی در ریشهٔ گزارش قبلی بود و در perspectives نیامد، حفظ شود
      if (prevSide && existing.presidentDebrief && existing.perspectiveSide === prevSide && !merged.perspectives[prevSide]?.presidentDebrief) {
        merged.perspectives[prevSide] = { ...(merged.perspectives[prevSide] || {}), presidentDebrief: existing.presidentDebrief };
      }
      // نتیجه/امتیاز/عنوانِ اعلام‌شده توسط AI (داوری) با گزارش تکمیلی تغییر نمی‌کند
      if (existing.verdict) merged.verdict = existing.verdict;
      if (existing.scores && typeof existing.scores === 'object') merged.scores = existing.scores;
      if (existing.winnerSide) merged.winnerSide = existing.winnerSide;
      if (existing.title) merged.title = existing.title;
    }
    // اگر مودال همین نبرد باز است، فوراً گزارش را جایگزین کن
    setAnalysis((prev) => (prev && prev.id === m.id ? { ...prev, ai_report: merged } : prev));
    // ذخیره در دیتابیس (فقط شرکت‌کننده‌ها/ادمین موفق می‌شوند؛ برای بقیه خطا نادیده گرفته می‌شود)
    const saved = await persistBattleReport(m.id, merged);
    if (saved) patchMatchInLists(m.id, { ai_report: merged });
    setAiState((prev) => (prev?.matchId === m.id ? { matchId: m.id, status: 'done', model: merged.model, provider: merged.provider, saved } : prev));
    flash('🤖 تحلیل هوش مصنوعی نبرد آماده شد');
    return merged;
  };

  /* فقط پس از خطا/عدم‌دسترسی هوش مصنوعی (یا نبود سناریو) نتیجه و گزارش موتور داخلی ستاد کل نمایش داده می‌شود */
  const showLocalFallback = (m, error) => {
    if (!m) return;
    const c = countryRef.current || country;
    const side = c ? (m.attacker_country === c.id ? 'att' : m.defender_country === c.id ? 'def' : null) : null;
    const rep0 = normalizeReport(m.ai_report);
    let finalM = m;
    // گزارش موتور محلی قطعی است؛ اگر گزارش ذخیره‌شده در دسترس نبود، همان را برای نمایش می‌سازیم
    if (rep0?.source !== 'staff') {
      const base = buildBaseLocal(m, side || 'att');
      if (base?.report) finalM = { ...m, ai_report: base.report };
    }
    setVerdictWait((w) => (w && w.matchId === m.id ? null : w));
    setAnalysis(finalM);
    setAiState({ matchId: m.id, status: error === 'no_scenario' ? 'skipped' : 'error', error: error || 'judge_failed' });
  };

  /* نمایش نتیجه‌ای که هوش مصنوعی اعلام کرده است */
  const revealAiAnalysis = (m, side, aiReport) => {
    if (!m) return;
    const rep = normalizeReport(aiReport || m.ai_report);
    if (!rep || rep.source !== 'ai') { showLocalFallback(m, 'judge_failed'); return; }
    const finalM = { ...m, ai_report: rep };
    setVerdictWait((w) => (w && w.matchId === m.id ? null : w));
    setAnalysis(finalM);
    setAiState({ matchId: m.id, status: 'done', model: rep.model, provider: rep.provider });
    // اگر دیدِ اختصاصی این طرف در گزارش داوری نبود، در پس‌زمینه تکمیل می‌شود؛ در این مدت
    // گزارش و نتیجهٔ مشترک AI نمایش داده می‌شود (نه گزارش موتور محلی).
    if ((side === 'att' || side === 'def') && isAiBattleMode(finalM.mode) && !reportForSide(rep, side)) {
      applyAiToMatch(finalM, side, { baseReport: buildBaseLocal(finalM, side)?.report });
    }
  };

  /* حل خودکار نبرد سررسیدشده با اولویت داوری AI؛ در صورت خطای AI یا کامل‌نبودن سناریوها،
     موتور محلی قطعی نتیجه را نهایی می‌کند. */
  const resolveStoredMatch = async (m, side) => {
    if (!m || m.status === 'finished') return false;
    const bothSubmitted = Boolean(m.att_sub && m.def_sub);
    if (isAiBattleMode(m.mode) && bothSubmitted && (side === 'att' || side === 'def')) {
      let judged = null;
      try {
        judged = await requestBattleJudge(m, {
          playerSide: side,
          attName: nameOf(m.attacker_country),
          defName: m.defender_country ? nameOf(m.defender_country) : '—',
          baseReport: buildBaseLocal(m, side)?.report,
          plan: await loadOwnPlan(m.id, side),
        });
      } catch { judged = null; }
      if (judged?.ok) {
        const res = await supabase.rpc('war_resolve_match', {
          p_id: m.id,
          p_ai_sa: judged.sa,
          p_ai_sd: judged.sd,
          p_ai_att: judged.att || '',
          p_ai_def: judged.def || '',
          p_ai_pub: judged.pub || '',
        });
        if (!res.error && res.data?.ok !== false) {
          if (judged.report) {
            const saved = await persistBattleReport(m.id, judged.report);
            if (saved) patchMatchInLists(m.id, { ai_report: judged.report });
          }
          await applyPlanEffects(m.id);
          return true;
        }
        // ممکن است طرف مقابل هم‌زمان نبرد را حل کرده باشد؛ گزارش داوری را ذخیره کن
        const { data: after } = await supabase.from('war_matches').select('*').eq('id', m.id).maybeSingle();
        if (after?.status === 'finished') {
          const repAfter = normalizeReport(after.ai_report);
          if (repAfter?.source !== 'ai' && judged.report) {
            const saved = await persistBattleReport(m.id, judged.report);
            if (saved) patchMatchInLists(m.id, { ai_report: judged.report });
          }
        }
        return false;
      }
      if (judged?.error === 'match_already_finished') return false;
      // خطای AI → سقوط به موتور محلی قطعی
      const local = buildBaseLocal(m, side);
      if (!local) return false;
      const res = await supabase.rpc('war_resolve_match', {
        p_id: m.id,
        p_ai_sa: local.sa,
        p_ai_sd: local.sd,
        p_ai_att: local.att,
        p_ai_def: local.def,
        p_ai_pub: local.pub,
      });
      if (res.error || res.data?.ok === false) return false;
      const saved = await persistBattleReport(m.id, local.report);
      if (saved) patchMatchInLists(m.id, { ai_report: local.report });
      await applyPlanEffects(m.id);
      return true;
    }
    // بدون سناریوی کامل هر دو طرف (یا حالت‌های غیر AI): حل قطعی موتور داخلی
    const { data, error } = await supabase.rpc('war_resolve_match', { p_id: m.id });
    if (error || data?.ok === false) return false;
    await applyPlanEffects(m.id);
    return true;
  };

  /* گیت اعلام نتیجه: برای نبرد AI تمام‌شده با هر دو سناریو، تا زمانی که هوش مصنوعی
     نتیجه/گزارش را اعلام نکرده هیچ نتیجه یا گزارش محلی نمایش داده نمی‌شود. */
  const waitForAiVerdict = (m, side) => {
    const id = m.id;
    if (!id || !isAiBattleMode(m.mode) || m.status !== 'finished' || (side !== 'att' && side !== 'def')) return Promise.resolve();
    if (verdictGateRef.current.has(id)) return verdictGateRef.current.get(id);
    const initialRep = normalizeReport(m.ai_report);
    if (initialRep?.source === 'ai') {
      revealAiAnalysis(m, side, initialRep);
      return Promise.resolve();
    }
    const setWaitPhase = (row, phase) => {
      setAnalysis((prev) => (prev && prev.id === id ? null : prev));
      setVerdictWait((w) => (w && w.matchId === id
        ? { ...w, phase }
        : {
          matchId: id,
          attName: nameOf(row.attacker_country),
          defName: row.defender_country ? nameOf(row.defender_country) : '—',
          mode: row.mode,
          side,
          phase,
        }));
    };
    const run = (async () => {
      if (judgePendingRef.current.has(id)) {
        setWaitPhase(m, 'judging');
        return;
      }
      const finishedAt = m.finished_at ? new Date(m.finished_at).getTime() : 0;
      const freshFinish = !finishedAt || (Date.now() - finishedAt < 15000);
      let fresh = m;
      const readRow = async () => {
        try {
          const { data } = await supabase.from('war_matches').select('*').eq('id', id).maybeSingle();
          return data || null;
        } catch { return null; }
      };
      const applyRow = (row, allowStaff) => {
        if (!row) return false;
        fresh = row;
        const rep = normalizeReport(row.ai_report);
        if (rep?.source === 'ai') { revealAiAnalysis(row, side, rep); return true; }
        if (allowStaff && rep?.source === 'staff') { showLocalFallback(row, 'judge_failed'); return true; }
        return false;
      };
      // ابتدا ردیف تازهٔ دیتابیس را می‌خوانیم (ممکن است گزارش AI از طرف مقابل ذخیره شده باشد)
      // تا اگر گزارش آماده است، حتی یک لحظه مودال انتظار نمایش داده نشود
      if (applyRow(await readRow(), !freshFinish)) return;
      setWaitPhase(fresh, 'judging');
      if (freshFinish) {
        // نبرد همین چند لحظه پیش تمام شده؛ کمی صبر می‌کنیم تا گزارش داوری AI طرف مقابل ذخیره شود
        const startedAt = Date.now();
        while (Date.now() - startedAt < 5500) {
          await sleep(400);
          const row = await readRow();
          if (!row) continue;
          fresh = row;
          const rep = normalizeReport(row.ai_report);
          if (rep?.source === 'ai') { revealAiAnalysis(row, side, rep); return; }
        }
        const rowAfter = await readRow();
        if (rowAfter) fresh = rowAfter;
        const repAfter = normalizeReport(fresh.ai_report);
        if (repAfter?.source === 'ai') { revealAiAnalysis(fresh, side, repAfter); return; }
        if (repAfter?.source === 'staff') { showLocalFallback(fresh, 'judge_failed'); return; }
      }
      // مرحلهٔ ۲: نبرد بدون گزارش AI تمام شده؛ ابتدا AI باید نتیجه/گزارش را اعلام کند
      setWaitPhase(fresh, 'analyzing');
      const base = buildBaseLocal(fresh, side);
      const res = await requestBattleAi(fresh, {
        attName: nameOf(fresh.attacker_country),
        defName: fresh.defender_country ? nameOf(fresh.defender_country) : '—',
        playerSide: side,
        baseReport: base?.report,
        plan: await loadOwnPlan(fresh.id, side),
      });
      if (res?.report) {
        // اگر در این فاصله گزارش داوری AI ذخیره شده باشد، همان را ترجیح می‌دهیم تا بازنویسی نشود
        const latest = (await readRow()) || fresh;
        const latestRep = normalizeReport(latest.ai_report);
        if (latestRep?.source === 'ai') {
          revealAiAnalysis(latest, side, latestRep);
        } else {
          const saved = await persistBattleReport(fresh.id, res.report);
          if (saved) patchMatchInLists(fresh.id, { ai_report: res.report });
          revealAiAnalysis({ ...latest, ai_report: res.report }, side, res.report);
          flash('🤖 هوش مصنوعی نتیجه و تحلیل نبرد را اعلام کرد');
        }
      } else {
        const err = res?.error || 'failed';
        showLocalFallback(fresh, err);
        flash(err === 'no_scenario'
          ? '⚖️ سناریوی کامل برای داوری هوش مصنوعی ثبت نشده بود — نتیجه توسط موتور داخلی ستاد کل اعلام شد'
          : err === 'timeout'
            ? '⏱ هوش مصنوعی دیر پاسخ داد — نتیجه توسط موتور داخلی ستاد کل اعلام شد'
            : '⚙️ هوش مصنوعی در دسترس نبود — نتیجه توسط موتور داخلی ستاد کل اعلام شد');
      }
    })();
    let task;
    task = run
      .catch(() => { showLocalFallback(m, 'network'); })
      .finally(() => { if (verdictGateRef.current.get(id) === task) verdictGateRef.current.delete(id); });
    verdictGateRef.current.set(id, task);
    return task;
  };

  /* باز کردن مودال تحلیل: در duel/blitz تمام‌شده تا وقتی هوش مصنوعی داوری/گزارش را
     اعلام نکرده باشد، نتیجه و گزارش موتور محلی نمایش داده نمی‌شود؛ فقط اگر AI خطا کند
     یا سناریوی هر دو طرف کامل نباشد، موتور محلی نتیجه را اعلام می‌کند. */
  const openAnalysis = (m) => {
    if (!m) return;
    // اثرهای طرح عملیاتی نبردـ تمام‌شده (مثلاً اگر دستگاه دیگری نبرد را حل کرده) یک‌بار و به‌صورت idempotent اعمال می‌شود
    if (m.id && m.status === 'finished' && !effectsRequestedRef.current.has(m.id)) {
      effectsRequestedRef.current.add(m.id);
      applyPlanEffects(m.id)
        .then((res) => { if (Array.isArray(res?.applied) && res.applied.length) load(); })
        .catch(() => {});
    }
    const c = countryRef.current || country;
    const side = c ? (m.attacker_country === c.id ? 'att' : m.defender_country === c.id ? 'def' : null) : null;
    const rep = normalizeReport(m.ai_report);
    const aiEligible = isAiBattleMode(m.mode);
    // نبرد AI با هر دو سناریوی ثبت‌شده: تا اعلام نتیجه توسط AI هیچ نتیجه‌ای نشان داده نمی‌شود
    if (aiEligible && m.status === 'finished' && side && m.att_sub && m.def_sub && rep?.source !== 'ai') {
      if (rep?.source === 'staff') {
        // گزارش محلی یعنی داوری AI قبلاً خطا داده؛ اما ممکن است گزارش AI جدیدتر در دیتابیس
        // ذخیره شده باشد، پس ابتدا ردیف تازه را می‌خوانیم تا نتیجهٔ AI از دست نرود.
        (async () => {
          let row = null;
          try {
            const { data } = await supabase.from('war_matches').select('*').eq('id', m.id).maybeSingle();
            row = data || null;
          } catch { row = null; }
          const dbRep = normalizeReport(row?.ai_report);
          if (dbRep?.source === 'ai') { revealAiAnalysis(row, side, dbRep); return; }
          if (dbRep?.source === 'staff') { showLocalFallback(row || m, 'judge_failed'); return; }
          waitForAiVerdict(m, side);
        })();
        return;
      }
      waitForAiVerdict(m, side);
      return;
    }
    setVerdictWait((w) => (w && w.matchId === m.id ? null : w));
    setAnalysis(m);
    if (aiEligible && rep?.source === 'ai') {
      setAiState({ matchId: m.id, status: 'done', model: rep.model, provider: rep.provider });
      if (side && !reportForSide(rep, side)) {
        applyAiToMatch(m, side, { baseReport: buildBaseLocal(m, side)?.report });
      }
    } else if (aiEligible && m.status === 'finished' && side) {
      // نبرد AI بدون سناریوی کامل هر دو طرف (مثلاً انصراف)؛ داوری AI موضوعیت ندارد
      setAiState({ matchId: m.id, status: 'skipped' });
    } else {
      setAiState(null);
    }
  };
  useEffect(() => { openAnalysisRef.current = openAnalysis; });

  // با بسته‌شدن/عوض‌شدن مودال برنامه، میز طراحی جمع می‌شود (state داخلی ScenarioStudio تا بسته‌شدن مودال حفظ می‌شود)
  useEffect(() => { setStudioOpen(false); }, [plan?.id, plan?.side]);

  // قفل اسکرول پس‌زمینه هنگام باز بودن مودال‌ها
  const anyModalOpen = Boolean(analysis || verdictWait || plan || (spy && spyData) || sim || help);
  useEffect(() => {
    if (!anyModalOpen) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [anyModalOpen]);

  // بستن مودال با کلید Escape
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (verdictWait) return; // تا اعلام نتیجه توسط AI مودال انتظار بسته نمی‌شود
      if (sim) setSim(false);
      else if (help) setHelp(false);
      else if (plan) setPlan(null);
      else if (spy) { setSpy(null); setSpyData(null); }
      else if (analysis) setAnalysis(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [analysis, verdictWait, plan, spy, sim, help]);

  /* 📜 ثبت برنامه نبرد — مودال فوراً بسته می‌شود تا اعلان‌ها دیده شوند */
  const submitPlan = async () => {
    if (!plan || submittingPlanRef.current) return;
    const att = attText.trim();
    const def = defText.trim();
    if (att.length < 30 || def.length < 30) return flash('❌ هر دو سناریو حداقل ۳۰ کاراکتر باشند');
    const planId = plan.id;
    const planSide = plan.side;
    const planCommit = commit;
    submittingPlanRef.current = true;
    setBusy('plan');
    try {
      const { data: chk, error: chkErr } = await supabase.from('war_matches').select('*').eq('id', planId).single();
      if (chkErr || !chk) return flash('❌ خطا در بررسی نبرد: ' + (chkErr?.message || 'نبرد پیدا نشد'));
      if (chk.status === 'finished' || (chk.scheduled_at && new Date(chk.scheduled_at).getTime() < Date.now())) {
        setPlan(null);
        if (chk.status === 'finished') { openAnalysis(chk); flash('🏁 این نبرد تمام شده — نتیجه را ببین'); }
        else flash('⏱ زمان این نبرد تمام شده — سناریو قابل ثبت نیست');
        load();
        return;
      }
      // 🗺️ ثبت و اعتبارسنجی قطعی طرح عملیاتی (نشانه‌ها/محدوده‌ها/تخصیص موجودی) پیش از ثبت نهایی؛
      // پیش‌نویس هیچ منبعی مصرف نمی‌کند و تکرار ثبت نهایی idempotent است.
      let savedPlanPayload = null;
      try { savedPlanPayload = studioRef.current?.getPayload?.('submitted') || null; } catch { savedPlanPayload = null; }
      if (!savedPlanPayload) {
        savedPlanPayload = {
          status: 'submitted', side: planSide, attText: att, defText: def, commitPct: planCommit,
          markers: [], zones: [], allocations: [],
        };
      }
      try {
        const { data: planRes, error: planErr } = await supabase.rpc('war_plan_save', { p_match: planId, p_side: planSide, p_payload: savedPlanPayload });
        if (planErr) {
          if (!isMissingRpcError(planErr)) return flash('❌ خطای ثبت طرح عملیاتی: ' + (planErr.message || 'نامشخص'));
        } else if (planRes && planRes.ok === false) {
          const detail = planRes.validation?.errors?.[0]?.message || planRes.error || 'اعتبارسنجی موجودی ناموفق بود';
          return flash('❌ ' + detail);
        }
      } catch { /* در نبود مهاجرت ۱۳، جریان ثبت سناریو مثل قبل ادامه می‌یابد */ }
      const combined = 'حمله: ' + att + ' || دفاع: ' + def;
      const { data, error } = await supabase.rpc('war_submit_plan', { p_match: planId, p_side: planSide, p_commit: planCommit, p_scenario: combined });
      if (error) return flash('❌ ' + error.message);
      if (data && data.ok === false) return flash('❌ ' + data.error);
      pushLog('📜 برنامه نبرد با تعهد ' + planCommit + '٪ ثبت شد');
      flash('✅ برنامه ثبت شد');
      try { localStorage.removeItem(`nexus-plan-draft:${planId}:${planSide}:${country?.id || 'x'}`); } catch { /* ignore */ }
      setPlan(null); setAttText(''); setDefText(''); setCommit(50);
      const { data: m2 } = await supabase.from('war_matches').select('*').eq('id', planId).single();
      if (m2?.att_sub && m2?.def_sub) {
        judgePendingRef.current.add(planId);
        const attNameM = nameOf(m2.attacker_country);
        const defNameM = m2.defender_country ? nameOf(m2.defender_country) : '—';
        let battle = analyzeBattle({
          attName: attNameM, defName: defNameM,
          attScenario: m2.att_scenario, defScenario: m2.def_scenario,
          attCommit: m2.att_commit, defCommit: m2.def_commit,
          playerSide: planSide,
        });
        let judgeResult = null;
        let judgeError = null;
        const canJudge = isAiBattleMode(m2.mode) && (planSide === 'att' || planSide === 'def');
        if (canJudge) {
          // داوری نبرد با هوش مصنوعی (فقط duel/blitz)؛ در صورت خطا/قطعی، موتور محلی جایگزین می‌شود
          setAiState({ matchId: m2.id, status: 'judging' });
          setVerdictWait({
            matchId: m2.id, attName: attNameM, defName: defNameM,
            mode: m2.mode, side: planSide, phase: 'judging',
          });
          flash(m2.mode === 'blitz'
            ? '⚖️ هوش مصنوعی در حال داوری نبرد سریع است — چند لحظه صبر کن…'
            : '⚖️ هوش مصنوعی در حال داوری نبرد است — چند لحظه صبر کن…');
          const judged = await requestBattleJudge(m2, {
            playerSide: planSide,
            attName: attNameM,
            defName: defNameM,
            baseReport: battle.report,
            plan: savedPlanPayload,
          });
          if (judged?.ok) {
            judgeResult = judged;
            battle = {
              ...battle,
              sa: judged.sa,
              sd: judged.sd,
              att: judged.att || battle.att,
              def: judged.def || battle.def,
              pub: judged.pub || battle.pub,
            };
            flash(m2.mode === 'blitz' ? '⚡ هوش مصنوعی نبرد سریع را داوری کرد — در حال ثبت نتیجه…' : '🗳️ هوش مصنوعی نبرد را داوری کرد — در حال ثبت نتیجه…');
          } else if (judged?.error === 'match_already_finished') {
            judgePendingRef.current.delete(planId);
            setVerdictWait((w) => (w && w.matchId === planId ? null : w));
            setAiState(null);
            flash('🏁 این نبرد قبلاً حل شده — نتیجه را ببین');
            const { data: mDone } = await supabase.from('war_matches').select('*').eq('id', planId).maybeSingle();
            if (mDone) openAnalysis(mDone);
            load();
            return;
          } else {
            judgeError = judged?.error || 'judge_failed';
            setAiState(null);
            flash(judged?.error === 'timeout'
              ? '⏱ هوش مصنوعی دیر پاسخ داد — داوری قطعی ستاد کل انجام می‌شود…'
              : '⚙️ هوش مصنوعی در دسترس نبود — داوری قطعی ستاد کل انجام می‌شود…');
          }
        } else {
          flash(m2.mode === 'blitz' ? '⚡ نبرد سریع: ستاد کل در حال داوری...' : '🎖 ستاد کل در حال تحلیل سناریوهاست...');
        }
        const res = await supabase.rpc('war_resolve_match', { p_id: planId, p_ai_sa: battle.sa, p_ai_sd: battle.sd, p_ai_att: battle.att, p_ai_def: battle.def, p_ai_pub: battle.pub });
        if (res.error || (res.data && res.data.ok === false)) {
          setAiState(null);
          // ممکن است حریف هم‌زمان نبرد را حل کرده باشد؛ به‌جای نمایش خطا، وضعیت واقعی نبرد را بررسی کن
          const { data: mAfter } = await supabase.from('war_matches').select('*').eq('id', planId).maybeSingle();
          if (mAfter?.status === 'finished') {
            judgePendingRef.current.delete(planId);
            setVerdictWait((w) => (w && w.matchId === planId ? null : w));
            pushLog('🏁 نبرد هم‌زمان توسط طرف مقابل حل شد');
            await applyPlanEffects(planId);
            flash('🏁 نبرد حل شد — نتیجه را ببین');
            openAnalysis(mAfter);
            load();
            return;
          }
          setVerdictWait((w) => (w && w.matchId === planId ? null : w));
          flash('❌ خطای حل نبرد: ' + (res.error?.message || res.data?.error || 'نامشخص'));
        } else {
          await applyPlanEffects(planId);
          const judgeReport = judgeResult?.report || null;
          const reportToSave = judgeReport || battle.report;
          if (reportToSave) {
            const rep = await supabase.rpc('war_set_battle_report', { p_id: planId, p_report: reportToSave });
            // سازگاری با پروژه‌های قدیمی که هنوز تابع قبلی را دارند
            if (rep.error) await supabase.rpc('war_set_ai_report', { p_id: planId, p_report: reportToSave });
          }
          pushLog(judgeResult ? '🗳️ هوش مصنوعی نبرد را داوری کرد — برنده اعلام شد' : '🎯 نبرد حل شد — داوری ستاد کل');
          const { data: m3 } = await supabase.from('war_matches').select('*').eq('id', planId).single();
          if (m3) {
            if (judgeResult && judgeReport) {
              const m3Final = { ...m3, ai_report: judgeReport };
              patchMatchInLists(m3Final.id, { ai_report: judgeReport });
              revealAiAnalysis(m3Final, planSide, judgeReport);
              flash(m3Final.mode === 'blitz' ? '⚡ نبرد سریع با داوری هوش مصنوعی حل شد — برنده مشخص شد!' : '🏆 نبرد با داوری هوش مصنوعی حل شد — برنده مشخص شد!');
            } else {
              setVerdictWait((w) => (w && w.matchId === planId ? null : w));
              if (isAiBattleMode(m3.mode) && canJudge) {
                // داوری AI با خطا مواجه شد → اکنون موتور داخلی ستاد کل نتیجه را اعلام می‌کند
                showLocalFallback(m3, judgeError || 'judge_failed');
                flash(m3.mode === 'blitz' ? '⚡ نتیجهٔ نبرد سریع توسط موتور داخلی ستاد کل اعلام شد' : '🎖 نتیجهٔ نبرد توسط موتور داخلی ستاد کل اعلام شد');
                // گزارش تکمیلی AI (با برندهٔ ثبت‌شده در دیتابیس) به‌صورت غیرمسدودکننده در پس‌زمینه گرفته می‌شود
                applyAiToMatch(m3, planSide, {
                  attName: attNameM,
                  defName: defNameM,
                  baseReport: battle.report,
                });
              } else {
                setAnalysis(m3);
                setAiState(null);
                flash(m3.mode === 'blitz' ? '⚡ نبرد سریع حل شد!' : '🎖 گزارش نبرد از ستاد کل صادر شد!');
              }
            }
          } else {
            setVerdictWait((w) => (w && w.matchId === planId ? null : w));
          }
        }
      } else {
        setAiState(null);
        flash('✅ برنامه ثبت شد — منتظر سناریوی حریف');
      }
      load();
    } finally {
      judgePendingRef.current.delete(planId);
      submittingPlanRef.current = false;
      setBusy(null);
    }
  };

  const runSim = () => {
    const sa = scoreScenarioJS(simA);
    const sd = scoreScenarioJS(simD);
    const pa = (powerMap[country?.id] || 100) * (simCA / 100);
    const pd = (powerMap[target?.id] || 100) * (simCD / 100);
    const aa = Math.min(100, pa / 20);
    const ad = Math.min(100, pd / 20);
    const la = Math.random() * 100;
    const ld = Math.random() * 100;
    const fa = sa * 0.5 + aa * 0.4 + la * 0.1;
    const fd = sd * 0.5 + ad * 0.4 + ld * 0.1;
    setSimRes({ sa, sd, aa: Math.floor(aa), ad: Math.floor(ad), la: Math.floor(la), ld: Math.floor(ld), fa: Math.floor(fa), fd: Math.floor(fd), win: fa >= fd });
    pushLog('🧪 شبیه‌سازی نبرد انجام شد');
  };

  const countdown = (ts) => {
    if (!ts) return '—';
    const d = new Date(ts).getTime() - now;
    if (!Number.isFinite(d)) return '—';
    if (d <= 0) return 'زمان نبرد!';
    const h = Math.floor(d / 3600000), m = Math.floor((d % 3600000) / 60000), s = Math.floor((d % 60000) / 1000);
    return `${pad(h)}:${pad(m)}:${pad(s)}`;
  };

  const activeMatches = matches.filter((m) => m.status !== 'finished');
  const myActive = myAll.filter((m) => m.status !== 'finished' && mySide(m));
  const nextTourAt = settings?.next_tournament_at ? new Date(settings.next_tournament_at).getTime() - now : null;
  const sanActive = country?.sanctions && country.sanctions.until && new Date(country.sanctions.until) > new Date() ? country.sanctions : null;
  const feed = matches.filter((m) => m.status === 'finished' && m.public_result).slice(0, 8);
  const tickerItems = [
    ...feed.map((m) => m.public_result),
    ...sanctions.slice(0, 4).map((s) => '🥶 تحریم ' + (SANCTIONS.find((x) => x.key === s.type)?.title || s.type)),
  ];

  /* ─────────── 🎖 داده‌های ستاد فرماندهی (HQ) و بازار نظامی ─────────── */
  const myMilInv = milMap[country?.id] || [];
  const myMilPower = myMilInv.reduce((s, x) => s + (Number(x.power) || 0) * (Number(x.qty) || 0), 0);
  const myPower = Number(powerMap[country?.id]) || myMilPower;
  const milQtyByKey = {};
  myMilInv.forEach((x) => {
    const key = x.item_key || x.name;
    if (key) milQtyByKey[key] = (milQtyByKey[key] || 0) + (Number(x.qty) || 0);
  });
  const milCats = ['همه', ...Array.from(new Set(milCatalog.map((c) => c.category).filter(Boolean)))];
  const activeMilCat = milCats.includes(milCat) ? milCat : 'همه';
  const milItems = activeMilCat === 'همه' ? milCatalog : milCatalog.filter((c) => c.category === activeMilCat);
  const myMilUnits = myMilInv.reduce((s, x) => s + (Number(x.qty) || 0), 0);
  const powerRows = targets
    .map((t) => ({ ...t, power: Number(powerMap[t.id] || 0) }))
    .sort((a, b) => b.power - a.power);
  const topRivalPower = powerRows.length ? powerRows[0].power : 0;
  const maxPowerRef = Math.max(1, myPower, topRivalPower);
  const powerBoard = [
    { id: country?.id || 'me', name: country?.name_fa || 'کشور من', flag: country?.flag || '🏳️', power: myPower, me: true },
    ...powerRows.slice(0, 5).map((t) => ({ id: t.id, name: t.name_fa || t.name_en || '—', flag: t.flag || '🏳️', power: t.power, me: false })),
  ];
  const resourcesObj = country?.resources || {};
  const supplyScore = Math.round(['oil', 'gas', 'iron', 'copper'].reduce((s, k) => s + Math.min(100, ((Number(resourcesObj[k]) || 0) / 300) * 100), 0) / 4);
  const winRate = finishedMine.length ? Math.round((wins / finishedMine.length) * 100) : 0;
  const moraleScore = Math.max(5, Math.min(100, Math.round((finishedMine.length ? winRate : 55) + Math.min(12, wins * 2) - (sanActive ? 18 : 0))));
  const arsenalTypes = new Set(myMilInv.map((x) => x.item_key || x.name).filter(Boolean)).size;
  const arsenalScore = Math.min(100, Math.round((arsenalTypes / 8) * 100));
  const powerScore = Math.min(100, Math.round((myPower / maxPowerRef) * 100));
  const readinessParts = [
    { key: 'power', label: 'قدرت آتش و بازدارندگی', value: powerScore, weight: 0.35, tone: 'from-red-500 to-amber-400', hint: `قدرت نظامی ${fmtNum(myPower)} در برابر قوی‌ترین رقیب ${fmtNum(topRivalPower)}` },
    { key: 'supply', label: 'پشتیبانی و لجستیک', value: supplyScore, weight: 0.25, tone: 'from-amber-400 to-orange-500', hint: 'بر پایهٔ ذخایر نفت، گاز، آهن و مس' },
    { key: 'morale', label: 'روحیه و کارنامه', value: moraleScore, weight: 0.25, tone: 'from-emerald-400 to-cyan-500', hint: finishedMine.length ? `نرخ پیروزی ${toFa(winRate)}٪ در ${toFa(finishedMine.length)} نبرد` : 'هنوز نبردی ثبت نشده؛ آمادگی پایه' },
    { key: 'arsenal', label: 'تنوع زرادخانه', value: arsenalScore, weight: 0.15, tone: 'from-cyan-400 to-blue-500', hint: `${toFa(arsenalTypes)} نوع تجهیز • ${toFa(myMilUnits)} یگان` },
  ];
  const readiness = Math.round(readinessParts.reduce((s, p) => s + p.value * p.weight, 0));
  const readinessLabel = readiness >= 75 ? 'آمادهٔ نبرد تمام‌عیار' : readiness >= 50 ? 'آماده با احتیاط' : 'نیازمند بازسازی و تقویت';
  const readinessColor = readiness >= 75 ? 'text-emerald-300' : readiness >= 50 ? 'text-amber-300' : 'text-red-300';
  const activeOppIds = new Set(myActive.map((m) => (m.attacker_country === country?.id ? m.defender_country : m.attacker_country)).filter(Boolean));
  const recentSpyIds = new Set((spiesOnMe || []).filter((s) => s?.spy_country && (Date.now() - new Date(s.created_at).getTime()) < DAY_MS).map((s) => s.spy_country));
  const recentSanctionedByMe = new Set((sanctions || []).filter((s) => s?.attacker_country === country?.id && s?.defender_country && (Date.now() - new Date(s.created_at).getTime()) < DAY_MS).map((s) => s.defender_country));
  const topThreats = powerRows.slice(0, 12).map((t) => {
    const activeWar = activeOppIds.has(t.id);
    const spying = recentSpyIds.has(t.id);
    const sanctioned = recentSanctionedByMe.has(t.id);
    const ratio = myPower > 0 ? t.power / myPower : (t.power > 0 ? 2 : 0);
    let score = 12 + Math.min(45, Math.round(ratio * 24));
    if (activeWar) score += 28;
    if (spying) score += 10;
    if (sanctioned) score -= 8;
    return { ...t, activeWar, spying, sanctioned, ratio, score: Math.max(5, Math.min(100, score)) };
  }).sort((a, b) => b.score - a.score).slice(0, 6);
  const recentForm = finishedMine.slice(0, 6).map((m) => {
    const won = m.winner_country && m.winner_country === country?.id;
    const draw = !m.winner_country || (m.winner_country !== m.attacker_country && m.winner_country !== m.defender_country);
    return { id: m.id, res: draw ? 'D' : won ? 'W' : 'L' };
  });
  const logisticsRows = Object.entries(RESOURCES).map(([k, r]) => {
    const value = Number(resourcesObj[k]) || 0;
    return { key: k, icon: r.icon, label: r.label, value, pct: Math.min(100, Math.round((value / 500) * 100)) };
  });
  const debriefMine = finishedMine
    .map((m) => {
      const side = mySide(m);
      if (!side || !isAiBattleMode(m.mode)) return null;
      const stored = normalizeReport(m.ai_report);
      if (stored?.source !== 'ai') return null;
      const view = reportForSide(stored, side);
      if (!view) return null;
      const attNm = nameOf(m.attacker_country);
      const defNm = m.defender_country ? nameOf(m.defender_country) : '—';
      const debrief = resolveDebriefFor(view, side, attNm, defNm);
      if (!debrief) return null;
      const draw = !m.winner_country || (m.winner_country !== m.attacker_country && m.winner_country !== m.defender_country);
      return {
        match: m,
        side,
        debrief,
        opponent: side === 'att' ? defNm : attNm,
        won: Boolean(m.winner_country && m.winner_country === country?.id),
        draw,
        verdict: view.verdict || stored.verdict || '',
        model: stored.model || '',
        provider: stored.provider || 'هوش مصنوعی',
      };
    })
    .filter(Boolean)
    .sort((a, b) => new Date(b.match.finished_at || b.match.created_at || 0).getTime() - new Date(a.match.finished_at || a.match.created_at || 0).getTime());

  /* 🟢 وضعیت آنلاین هدف‌های نبرد تن‌به‌تن (با تیک هر ثانیه‌ای now به‌روز می‌شود) */
  const isTargetOnline = (t, ts = now) => isProfileOnlineNow(onlineMap[t?.user_id], ts);
  const onlineTargetsCount = targets.filter((t) => isTargetOnline(t)).length;
  const selectedTarget = target ? (targets.find((x) => x.id === target.id) || target) : null;
  const selectedTargetOnline = selectedTarget ? isTargetOnline(selectedTarget) : false;

  const TABS = [
    { id: 'live', label: '🌐 نقشه زنده', icon: Globe },
    { id: 'hq', label: '🎖 ستاد فرماندهی', icon: LayoutDashboard },
    { id: 'duel', label: 'نبرد تن‌به‌تن', icon: Swords },
    { id: 'blitz', label: '⚡ جنگ سریع', icon: Zap },
    { id: 'tournament', label: 'جام بزرگ جنگ', icon: Trophy },
    { id: 'cold', label: 'جنگ سرد', icon: Snowflake },
    { id: 'history', label: 'بایگانی + فید جهانی', icon: ScrollText },
    { id: 'alliance', label: 'جنگ اتحادها', icon: Shield },
    { id: 'coord', label: 'جنگ مختصاتی', icon: Crosshair },
    { id: 'market', label: '🎖 بازار نظامی', icon: ShoppingCart },
  ];

  const modeLabel = (m) => {
    if (!m) return 'نبرد';
    if (m.mode === 'blitz') return '⚡ جنگ سریع (BLITZ)';
    if (m.mode === 'duel') return 'نبرد تن‌به‌تن';
    if (m.mode === 'tournament') return `جام — دور ${toFa(m.round ?? 1)}`;
    return 'نبرد';
  };

  return (
    <div className="relative min-h-screen overflow-hidden px-4 pb-16 pt-24">
      <style>{`@keyframes gridFloor { to { background-position: 0 44px; } } @keyframes blinkDot { 0%,100% { opacity: 1; } 50% { opacity: .2; } } @keyframes nxSpin { to { transform: rotate(360deg); } } @keyframes scanY { 0% { top: -10%; } 100% { top: 110%; } } @keyframes crt { 0% { opacity: .12; } 50% { opacity: .2; } 100% { opacity: .12; } } @keyframes aurora { from { transform: translate3d(-40px,0,0) scale(1); } to { transform: translate3d(60px,30px,0) scale(1.15); } } @keyframes typeW { from { width: 0; } to { width: 100%; } } @keyframes glitch { 0%,91%,100% { text-shadow: 0 0 26px rgba(239,68,68,.5); transform: none; } 92% { text-shadow: -3px 0 #fbbf24, 3px 0 #ef4444; transform: translateX(2px); } 94% { text-shadow: 3px 0 #fbbf24, -3px 0 #ef4444; transform: translateX(-2px); } 96% { text-shadow: 0 0 26px rgba(239,68,68,.5); transform: none; } }`}</style>

      {/* صحنه پس‌زمینه */}
      <div className="pointer-events-none fixed inset-0">
        <div className="absolute inset-x-0 bottom-0 h-[42vh]" style={{ maskImage: 'linear-gradient(to top, black 15%, transparent 92%)', WebkitMaskImage: 'linear-gradient(to top, black 15%, transparent 92%)' }}>
          <div className="absolute inset-0 opacity-[0.14]" style={{ backgroundImage: 'linear-gradient(rgba(239,68,68,.5) 1px, transparent 1px), linear-gradient(90deg, rgba(251,191,36,.4) 1px, transparent 1px)', backgroundSize: '44px 44px', transform: 'perspective(700px) rotateX(56deg) scale(1.25)', transformOrigin: 'bottom', animation: 'gridFloor 2.2s linear infinite' }} />
        </div>
        <div className="absolute -top-40 left-1/2 h-[420px] w-[820px] -translate-x-1/2 rounded-full bg-red-600/10 blur-[140px]" />
        <div className="absolute -top-32 left-1/4 h-[380px] w-[520px] rounded-full bg-fuchsia-600/10 blur-[130px]" style={{ animation: 'aurora 9s ease-in-out infinite alternate' }} />
        <div className="absolute top-10 right-1/4 h-[320px] w-[460px] rounded-full bg-cyan-500/10 blur-[120px]" style={{ animation: 'aurora 11s ease-in-out infinite alternate-reverse' }} />
        <div className="absolute inset-0 opacity-[0.05]" style={{ backgroundImage: 'url("data:image/svg+xml,%3Csvg width=\'56\' height=\'64\' viewBox=\'0 0 56 64\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cpath d=\'M28 0L56 16v32L28 64 0 48V16z\' fill=\'none\' stroke=\'%2322d3ee\' stroke-width=\'1\'/%3E%3C/svg%3E")', backgroundSize: '56px 64px' }} />
        <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,.55) 100%)' }} />
        <div className="absolute left-0 right-0 h-px bg-gradient-to-r from-transparent via-cyan-400/30 to-transparent" style={{ animation: 'scanY 7s linear infinite' }} />
        <div className="absolute bottom-20 left-10 h-72 w-72 rounded-full bg-amber-500/10 blur-[110px]" />
        <div className="absolute inset-0" style={{ background: 'repeating-linear-gradient(0deg, rgba(255,255,255,.02) 0 1px, transparent 1px 3px)', animation: 'crt 4s infinite' }} />
      </div>

      {/* 📢 اعلان — بالای همه‌چیز */}
      <AnimatePresence>
        {notice && (
          <div className="pointer-events-none fixed left-0 right-0 top-24 z-[20000] flex justify-center px-4">
            <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }} className={cn('border border-red-400/40 bg-slate-950/95 px-5 py-2.5 text-sm text-white shadow-[0_0_25px_rgba(239,68,68,0.35)]', CLIP_SM)}>{notice}</motion.div>
          </div>
        )}
      </AnimatePresence>

      <div className="relative mx-auto max-w-7xl">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-y border-red-400/30 py-2" style={HAZARD}>
          <p className="flex items-center gap-2 px-3 font-display text-[9px] font-black uppercase tracking-[0.35em] text-red-400"><Radar size={11} /> اتاق جنگ // شبکه نبرد زنده</p>
          <div className="flex gap-2 px-3">
            <button onClick={() => setSim(true)} className={cn('flex items-center gap-1.5 border border-emerald-400/40 bg-emerald-400/10 px-3 py-1.5 text-[9px] font-black text-emerald-300 transition hover:bg-emerald-400/20', CLIP_SM)}>
              <FlaskConical size={11} /> 🧪 شبیه‌ساز نبرد
            </button>
            <button onClick={() => navigate('/worldmap')} className={cn('flex items-center gap-1.5 border border-fuchsia-400/40 bg-fuchsia-400/10 px-3 py-1.5 text-[9px] font-black text-fuchsia-300 transition hover:bg-fuchsia-400/20', CLIP_SM)}>
              <Globe size={11} /> 🗺 نقشه جهان
            </button>
            <button onClick={() => setHelp(true)} className={cn('flex items-center gap-1.5 border border-cyan-400/40 bg-cyan-400/10 px-3 py-1.5 text-[9px] font-black text-cyan-300 transition hover:bg-cyan-400/20', CLIP_SM)}>
              <BookOpen size={11} /> 📖 راهنما
            </button>
          </div>
        </div>

        <Ticker items={tickerItems} />
    {/* ⚔️ اطلاعیه داوری ستاد کل */}
    <div dir="rtl" className={cn('mb-6 flex items-center gap-4 border border-cyan-400/40 bg-gradient-to-r from-cyan-500/10 via-slate-500/5 to-fuchsia-500/10 px-6 py-5 text-right shadow-[0_0_40px_rgba(34,211,238,0.18)]', CLIP)}>
      <span className="text-4xl">🎖️</span>
      <div className="flex-1">
        <p className="mb-1.5 font-display text-lg font-black tracking-widest text-cyan-200 md:text-xl">
          داوری نبرد با ستاد کل
        </p>
        <p className="text-sm leading-7 text-slate-300 md:text-base">
          امتیازدهی و نتیجهٔ نبرد به‌صورت آنی و قطعی توسط <b className="text-white">ستاد کل نکسوس</b> انجام می‌شود.
          {' '}برای <b className="text-amber-300">«نبرد تن‌به‌تن»</b> و <b className="text-amber-300">«جنگ سریع»</b>، پس از ثبت سناریوی هر دو طرف، داوری و
          {' '}<b className="text-amber-300">اعلام برنده و بازنده</b> و گزارش تحلیلی با هوش مصنوعی از طریق سرویس ایرانی
          {' '}<b className="text-white">گپ‌جی‌پی‌تی</b> (بدون فیلترشکن و خارج از تحریم) انجام می‌شود و در صورت عدم دسترسی، موتور قطعی ستاد کل جایگزین آن است.
          {' '}سناریوی دقیق‌تر، تعهد بالاتر و ترکیب هوشمندانه‌تر تاکتیک‌ها شانس پیروزی را بالا می‌برد.
        </p>
      </div>
    </div>

        {/* هدر + کارنامه + رتبه */}
        <div className="mb-6 flex flex-wrap items-center gap-6">
          <div className="relative h-24 w-24 shrink-0">
            <div className="absolute inset-0 rounded-full border border-red-400/30" />
            <div className="absolute inset-3 rounded-full border border-red-400/20" />
            <div className="absolute inset-0 rounded-full" style={{ background: 'conic-gradient(from 0deg, rgba(239,68,68,.4), transparent 70deg)', animation: 'nxSpin 3.5s linear infinite' }} />
            <div className={cn('absolute inset-0 m-auto grid h-14 w-14 place-items-center bg-gradient-to-br from-red-500/20 to-amber-500/20 text-3xl', CLIP_SM)}>{country?.flag || '⚔️'}</div>
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-4xl font-black tracking-[0.1em] text-white md:text-6xl" style={{ animation: 'glitch 4s infinite' }}>
              اتاق <span className="text-gradient">جنگ</span>
            </h1>
            <p className="mt-1 overflow-hidden whitespace-nowrap font-mono text-[10px] tracking-[0.3em] text-red-400/70" style={{ animation: 'typeW 3s steps(40) 1 both' }}>
              فرماندهی کل نیروهای مسلح دیجیتال // پروتکل نبرد فعال
            </p>
            <div className="mt-2 flex flex-wrap gap-2 text-[10px]">
              <span className={cn('flex items-center gap-1.5 border border-emerald-400/40 bg-emerald-400/10 px-2.5 py-1 font-bold text-emerald-300', CLIP_SM)}><Banknote size={11} /> {fmtNum(wd)} WD</span>
              <span className={cn('border border-emerald-400/40 bg-emerald-400/10 px-2.5 py-1 font-bold text-emerald-300', CLIP_SM)}>برد: {toFa(wins)}</span>
              <span className={cn('border border-red-400/40 bg-red-400/10 px-2.5 py-1 font-bold text-red-300', CLIP_SM)}>💀 باخت: {toFa(losses)}</span>
              {draws > 0 && <span className={cn('border border-slate-400/40 bg-slate-400/10 px-2.5 py-1 font-bold text-slate-300', CLIP_SM)}>🤝 مساوی: {toFa(draws)}</span>}
              <span className={cn('flex items-center gap-1.5 border border-cyan-400/40 bg-cyan-400/10 px-2.5 py-1 font-bold text-cyan-300', CLIP_SM)}><Activity size={11} /> نرخ پیروزی: {toFa(finishedMine.length ? Math.round((wins / finishedMine.length) * 100) : 0)}٪</span>
              {nextTourAt !== null && (
                <span className={cn('flex items-center gap-1.5 border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 font-bold text-amber-300', CLIP_SM)}>
                  <Trophy size={11} /> جام بعدی: {nextTourAt > 0 ? `${toFa(Math.floor(nextTourAt / 86400000))} روز دیگر` : 'در حال برگزاری!'}
                </span>
              )}
            </div>
          </div>
          {/* 🎖 کارت درجه فرماندهی */}
          <div className={cn('w-full border border-amber-400/30 bg-[#0a0c08]/85 p-5 md:w-80', CLIP)}>
            <div className="mb-3 flex items-center justify-between">
              <p className="font-display text-[10px] font-black uppercase tracking-[0.25em] text-amber-300">درجه فرماندهی</p>
              <div className="flex gap-1">
                <button onClick={() => switchModel('ir')} className={cn('border px-2 py-1 text-[9px] font-black transition', CLIP_SM, rankModel === 'ir' ? 'border-emerald-400/60 bg-emerald-400/15 text-emerald-300' : 'border-white/10 bg-white/5 text-slate-500 hover:text-white')}>🇮 ایرانی</button>
                <button onClick={() => switchModel('int')} className={cn('border px-2 py-1 text-[9px] font-black transition', CLIP_SM, rankModel === 'int' ? 'border-cyan-400/60 bg-cyan-400/15 text-cyan-300' : 'border-white/10 bg-white/5 text-slate-500 hover:text-white')}>🌐 بین‌المللی</button>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div className={cn('grid h-28 w-28 shrink-0 place-items-center border border-amber-400/20 bg-gradient-to-br from-amber-400/10 to-red-500/10', CLIP)}>
                <RankInsignia s={rank.s} size={104} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-display text-xl font-black text-white">{rank.t}</p>
                <p className="mt-1 text-[10px] text-slate-500">{toFa(wins)} پیروزی ثبت‌شده</p>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full bg-gradient-to-r from-amber-400 to-red-500 transition-all" style={{ width: (nxt ? Math.min(100, (wins / nxt.w) * 100) : 100) + '%' }} />
                </div>
                <p className="mt-1 text-[9px] text-slate-500">{nxt ? `${toFa(nxt.w - wins)} پیروزی تا درجه «${nxt.t}»` : 'بالاترین درجه ممکن!'}</p>
              </div>
            </div>
          </div>
        </div>

        {/* تحریم‌های روی خودت */}
        {sanActive && (
          <div className={cn('mb-6 border border-red-400/40 bg-red-400/5 p-4', CLIP)}>
            <p className="mb-2 flex items-center gap-2 text-xs font-black text-red-300">🥶 تحریم‌های فعال روی کشور تو — تا {countdown(sanActive.until)}</p>
            <div className="flex flex-wrap gap-2">
              {Object.keys(SAN_LABEL).map((k) => sanActive[k] && (
                <span key={k} className={cn('border px-2.5 py-1 text-[9px] font-bold', CLIP_SM, Number(sanActive[k]) < 1 ? 'border-red-400/40 bg-red-400/10 text-red-300' : 'border-amber-400/40 bg-amber-400/10 text-amber-300')}>
                  {SAN_LABEL[k]}: {Number(sanActive[k]) < 1 ? `−${toFa(Math.round((1 - sanActive[k]) * 100))}٪` : `+${toFa(Math.round((sanActive[k] - 1) * 100))}٪`}
                </span>
              ))}
            </div>
          </div>
        )}

    {/* تب‌ها */}
    <div className="mb-8 flex flex-wrap gap-2">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)} className={cn('flex items-center gap-2 border px-5 py-2.5 font-display text-[10px] font-black uppercase tracking-widest transition-all', CLIP_SM, tab === t.id ? 'border-red-400/60 bg-red-400/15 text-red-300 shadow-[0_0_20px_rgba(239,68,68,0.3)]' : 'border-white/10 bg-white/5 text-slate-400 hover:text-white')}>
              <t.icon size={13} /> {t.label}
            </button>
          ))}
        </div>

        {/* ─────────── تب نقشه زنده ─────────── */}
        {tab === 'live' && (
          <WarLiveMap
            country={country}
            targets={targets}
            matches={matches}
            sanctions={sanctions}
            powerMap={powerMap}
          />
        )}

        {/* ─────────── تب دوئل ─────────── */}
        {tab === 'duel' && (
          <div className="grid gap-6 lg:grid-cols-4">
            <div className={cn('border border-white/10 bg-[#0a0c08]/85 p-5 backdrop-blur-xl lg:col-span-1', CLIP)}>
              <p className="mb-3 font-display text-[10px] uppercase tracking-[0.3em] text-red-400">🎯 انتخاب هدف</p>
              {targets.length > 0 && (
                <p className="mb-2 flex items-center justify-between gap-2 text-[9px] text-slate-400">
                  <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" /> {toFa(onlineTargetsCount)} بازیکن آنلاین</span>
                  <span>از {toFa(targets.length)} کشور</span>
                </p>
              )}
              <div className="chat-scroll max-h-72 space-y-1.5 overflow-y-auto">
                {targets.length === 0 && <p className="py-6 text-center text-xs text-slate-600">کشور دیگری نیست!</p>}
                {targets.map((t) => {
                  const online = isTargetOnline(t);
                  return (
                    <button
                      key={t.id}
                      onClick={() => { if (online) setTarget(t); }}
                      disabled={!online}
                      title={online ? 'آنلاین — قابل انتخاب برای نبرد تن‌به‌تن' : 'آفلاین — نبرد تن‌به‌تن فقط با بازیکنان آنلاین ممکن است'}
                      className={cn('flex w-full items-center gap-2 border p-2.5 text-right transition', CLIP_SM, !online ? 'cursor-not-allowed border-white/5 bg-white/[0.02] opacity-50' : target?.id === t.id ? 'border-red-400/60 bg-red-400/15' : 'border-white/5 bg-white/5 hover:bg-white/10')}
                    >
                      <span className="text-xl">{t.flag}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-bold text-white">{t.name_fa || t.name_en}</span>
                        <span className={cn('mt-0.5 inline-flex items-center gap-1 text-[8px] font-black', online ? 'text-emerald-300' : 'text-slate-500')}>
                          <span className={cn('inline-block h-1.5 w-1.5 rounded-full', online ? 'animate-pulse bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]' : 'bg-slate-600')} />
                          {online ? 'آنلاین' : 'آفلاین'}
                        </span>
                      </span>
                      <span className="text-[9px] text-amber-300">⚡ {fmtNum(powerMap[t.id] || 0)}</span>
                      {target?.id === t.id && online && <Crosshair size={13} className="text-red-400" />}
                    </button>
                  );
                })}
              </div>
              <button onClick={declareDuel} disabled={busy === 'duel' || !selectedTarget || !selectedTargetOnline} className={cn('mt-4 flex w-full items-center justify-center gap-2 bg-gradient-to-r from-red-500 to-amber-500 py-3 font-display text-xs font-black uppercase tracking-[0.25em] text-slate-950 shadow-[0_0_26px_rgba(239,68,68,0.4)] disabled:opacity-40', CLIP_SM)}>
                <Swords size={15} /> اعلام جنگ
              </button>
              {selectedTarget && !selectedTargetOnline && (
                <p className="mt-2 border border-red-400/30 bg-red-400/10 px-2 py-1.5 text-[9px] leading-4 text-red-300">⛔ این بازیکن آفلاین شد — نبرد تن‌به‌تن فقط با بازیکنان آنلاین ممکن است.</p>
              )}
              {!selectedTarget && (
                <p className="mt-2 text-[9px] leading-4 text-slate-500">🟢 فقط کشورهای بازیکنان آنلاین برای اعلام جنگ قابل انتخاب هستند.</p>
              )}
              {selectedTarget && selectedTargetOnline && (
                <button onClick={() => doSpy(selectedTarget)} disabled={busy === 'spy' + selectedTarget.id} className={cn('mt-2 flex w-full items-center justify-center gap-2 border border-purple-400/40 bg-purple-400/10 py-2.5 text-[10px] font-black text-purple-300 transition hover:bg-purple-400/20 disabled:opacity-40', CLIP_SM)}>
                  <Search size={13} /> 🕵️ عملیات جاسوسی (۵۰ WD)
                </button>
              )}
              <p className="mt-2 text-[9px] leading-4 text-slate-500">⚡ قدرت نظامی • 🟢 فقط بازیکن آنلاین قابل جنگ • 🕵️ جاسوسی = ذخایر + کابینه + تجهیزات حریف</p>
            </div>
            <div className="space-y-4 lg:col-span-2">
              {myActive.filter((m) => m.mode === 'duel').length === 0 ? (
                <div className={cn('border border-white/10 bg-[#0a0c08]/85 p-12 text-center text-slate-500', CLIP)}>نبرد تن‌به‌تن فعالی نداری — هدفی انتخاب کن، منتظر جام بمان یا ⚡ جنگ سریع بزن!</div>
              ) : (
                myActive.filter((m) => m.mode === 'duel').map((m) => {
                  const side = mySide(m);
                  const submitted = side === 'att' ? m.att_sub : m.def_sub;
                  const expired = m.scheduled_at && new Date(m.scheduled_at).getTime() <= now;
                  return (
                    <motion.div key={m.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className={cn('relative border p-5', CLIP, m.mode === 'blitz' ? 'border-amber-400/50 bg-amber-400/5' : 'border-red-400/40 bg-red-400/5')}>
                      <span className="pointer-events-none absolute left-2 top-2 h-3 w-3 border-l-2 border-t-2 border-red-400/60" />
                      <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-white">
                        ⚔️ {modeLabel(m)}
                        <span className={cn('border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 font-display text-[10px] tabular-nums text-amber-300', CLIP_SM)}>⏱ {countdown(m.scheduled_at)}</span>
                      </p>
                      <p className="mt-1 text-[10px] text-slate-500">۱) درصد تعهد ۲) سناریوی حمله و دفاع ۳) داوری ستاد کل. (اول با شبیه‌ساز تست کن!)</p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {!submitted && !expired && (
                          <button onClick={() => setPlan({ id: m.id, side, mode: m.mode, deadline: m.scheduled_at })} className={cn('bg-gradient-to-r from-amber-400 to-red-500 px-5 py-2.5 font-display text-[10px] font-black uppercase tracking-[0.2em] text-slate-950', CLIP_SM)}>
                            📜 ثبت برنامه نبرد
                          </button>
                        )}
                        {!submitted && expired && (
                          <span className={cn('border border-red-400/40 bg-red-400/10 px-3 py-1.5 text-[10px] font-black text-red-300', CLIP_SM)}>⏱ زمان ثبت سناریو گذشته است</span>
                        )}
                        {submitted && <span className={cn('border border-emerald-400/40 bg-emerald-400/10 px-3 py-1.5 text-[10px] font-bold text-emerald-300', CLIP_SM)}>✅ برنامه ثبت شد</span>}
                        <button onClick={() => forfeit(m.id)} disabled={busy === 'ff' + m.id} className={cn('border border-red-400/40 bg-red-400/10 px-4 py-2 text-[10px] font-bold text-red-300 transition hover:bg-red-400/20', CLIP_SM)}>
                          🏳️ انصراف
                        </button>
                      </div>
                    </motion.div>
                  );
                })
              )}
              <BattleConsole lines={log} />
            </div>
            <div className="space-y-4 lg:col-span-1">
              <RadarPanel active={activeMatches} nameOf={nameOf} spyAlert={spyAlert} />
              <div className={cn('border border-amber-400/30 bg-[#0a0c08]/85 p-4', CLIP)}>
                <p className="mb-2 flex items-center gap-2 font-display text-[9px] uppercase tracking-[0.3em] text-amber-300"><Medal size={11} /> تالار افتخار</p>
                {hall.length === 0 ? <p className="text-[10px] text-slate-600">هنوز قهرمانی ثبت نشده</p> : hall.map(([id, w], i) => (
                  <p key={id} className="mb-1.5 flex items-center gap-2 text-[10px] font-bold text-white">
                    <span>{['🥇', '🥈', '🥉'][i]}</span>
                    <span className="flex-1">{nameOf(id)}</span>
                    <span className="text-amber-300">{toFa(w)} برد</span>
                  </p>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ─────────── تب جنگ سریع (BLITZ) ─────────── */}
        {tab === 'blitz' && (
          <div className="grid gap-6 lg:grid-cols-3">
            <div className={cn('relative border border-amber-400/40 bg-[#0a0c08]/85 p-6 lg:col-span-2', CLIP)} style={HAZARD}>
              <p className="font-display text-2xl font-black text-amber-300 md:text-4xl" style={{ animation: 'glitch 3s infinite' }}>⚡ حالت جنگ سریع (BLITZ)</p>
              <p className="mt-2 text-[11px] leading-6 text-slate-300">وصل شدن آنی به فرمانده آنلاین • مهلت ثبت سناریو فقط <b className="text-red-300">۹۰ ثانیه</b> • ضریب سختی ×۲</p>
              <div className="mt-4 grid gap-3 text-[10px] md:grid-cols-3">
                <div className={cn('border border-emerald-400/30 bg-emerald-400/5 p-3', CLIP_SM)}>
                  <p className="font-black text-emerald-300">🏆 پیروزی</p>
                  <p className="mt-1 text-slate-300">+۴۰۰ WD • +۶۰ XP • غنیمت ۱۵٪ از دو منبع تصادفی دشمن</p>
                </div>
                <div className={cn('border border-red-400/30 bg-red-400/5 p-3', CLIP_SM)}>
                  <p className="font-black text-red-300">💀 شکست</p>
                  <p className="mt-1 text-slate-300">−۲۵۰ WD غرامت • −۲۵ XP • از دست دادن ۱۵٪ دو منبع</p>
                </div>
                <div className={cn('border border-amber-400/30 bg-amber-400/5 p-3', CLIP_SM)}>
                  <p className="font-black text-amber-300">⏱ قوانین</p>
                  <p className="mt-1 text-slate-300">۹۰ ثانیه مهلت • ثبت نکردن = شکست خودکار • موسیقی جنگ فعال</p>
                </div>
              </div>
              <div className="mt-5 flex flex-wrap gap-2">
                {!blitzPoll ? (
                  <button onClick={joinBlitz} disabled={busy === 'blitz'} className={cn('bg-gradient-to-r from-amber-400 to-red-500 px-8 py-3 font-display text-xs font-black uppercase tracking-[0.25em] text-slate-950 shadow-[0_0_30px_rgba(251,191,36,0.5)] disabled:opacity-40', CLIP_SM)}>
                    ⚡ ورود به صف جنگ سریع
                  </button>
                ) : (
                  <>
                    <span className={cn('flex items-center gap-2 border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-[10px] font-black text-amber-300', CLIP_SM)}>
                      <span className="h-2 w-2 animate-ping rounded-full bg-amber-400" /> در حال جست‌وجوی حریف آنلاین...
                    </span>
                    <button onClick={leaveBlitz} className={cn('border border-red-400/40 bg-red-400/10 px-4 py-3 text-[10px] font-black text-red-300', CLIP_SM)}>🚪 خروج از صف</button>
                  </>
                )}
              </div>
            </div>
            <div className={cn('border border-white/10 bg-[#0a0c08]/85 p-5', CLIP)}>
              <p className="mb-3 font-display text-[10px] uppercase tracking-[0.3em] text-amber-300">⚡ نبردهای سریع فعال</p>
              {matches.filter((m) => m.mode === 'blitz' && m.status !== 'finished').length === 0 ? (
                <p className="text-[10px] text-slate-600">نبرد سریعی در جریان نیست</p>
              ) : (
                matches.filter((m) => m.mode === 'blitz' && m.status !== 'finished').map((m) => {
                  const side = mySide(m);
                  const submitted = side === 'att' ? m.att_sub : side === 'def' ? m.def_sub : false;
                  return (
                    <div key={m.id} className={cn('mb-2 border border-amber-400/30 bg-amber-400/5 px-3 py-2 text-[10px] font-bold text-amber-200', CLIP_SM)}>
                      <p>{nameOf(m.attacker_country)} ⚡ {nameOf(m.defender_country)} — ⏱ {countdown(m.scheduled_at)}</p>
                      {side && !submitted && new Date(m.scheduled_at).getTime() > now && (
                        <button onClick={() => setPlan({ id: m.id, side, mode: 'blitz', deadline: m.scheduled_at })} className={cn('mt-1.5 w-full bg-gradient-to-r from-amber-400 to-red-500 py-1.5 font-display text-[9px] font-black uppercase tracking-[0.2em] text-slate-950', CLIP_SM)}>
                          📜 ثبت سناریو (⏱ {countdown(m.scheduled_at)})
                        </button>
                      )}
                      {side && !submitted && new Date(m.scheduled_at).getTime() <= now && (
                        <p className="mt-1 text-[9px] font-black text-red-400">⏰ زمان این نبرد تمام شده — در حال اعلام نتیجه...</p>
                      )}
                      {side && submitted && <p className="mt-1 text-[9px] text-emerald-300">✅ سناریو ثبت شد — منتظر حریف</p>}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* ─────────── تب تورنومنت ─────────── */}
        {tab === 'tournament' && (
          <div className="space-y-8">
            {tours.length === 0 ? (
              <div className={cn('border border-white/10 bg-[#0a0c08]/85 p-14 text-center text-slate-500', CLIP)}>🏆 هنوز جامی برگزار نشده — ادمین از پنل مدیریت شروع می‌کند!</div>
            ) : (
              tours.map((t) => {
                const tms = matches.filter((m) => m.tournament_id === t.id);
                const rounds = Array.from(new Set(tms.map((m) => m.round))).sort((a, b) => a - b);
                return (
                  <div key={t.id}>
                    <div className="mb-4 flex flex-wrap items-center gap-3">
                      <h3 className="font-display text-lg font-black text-white">🏆 {t.title}</h3>
                      <span className={cn('border px-2 py-0.5 text-[9px] font-black uppercase', CLIP_SM, t.status === 'open' ? 'border-amber-400/40 bg-amber-400/10 text-amber-300' : 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300')}>{t.status === 'open' ? 'در حال برگزاری' : 'پایان‌یافته'}</span>
                      <span className="text-[10px] text-slate-500">جوایز WD برای سه نفر برتر</span>
                    </div>
                    <div className="space-y-5">
                      {rounds.map((r) => (
                        <div key={r}>
                          <p className="mb-2 font-display text-[10px] font-black uppercase tracking-[0.3em] text-amber-300">دور {toFa(r)}</p>
                          <div className="grid gap-3 md:grid-cols-2">
                            {tms.filter((m) => m.round === r).map((m) => {
                              const side = mySide(m);
                              const submitted = side === 'att' ? m.att_sub : side === 'def' ? m.def_sub : false;
                              const expired = m.scheduled_at && new Date(m.scheduled_at).getTime() <= now;
                              return (
                                <div key={m.id} className={cn('border p-4', CLIP_SM, m.status === 'finished' ? 'border-white/10 bg-white/5' : 'border-red-400/40 bg-red-400/5')}>
                                  <p className="flex items-center justify-between text-xs font-bold text-white">
                                    <span>{nameOf(m.attacker_country)} ⚔ {m.defender_country ? nameOf(m.defender_country) : 'استراحت'}</span>
                                    {m.status === 'finished' ? (
                                      <button onClick={() => openAnalysis(m)} className="flex items-center gap-1 text-[9px] text-cyan-300"><Eye size={10} /> نتیجه</button>
                                    ) : (
                                      <span className="font-display text-[10px] tabular-nums text-amber-300">⏱ {countdown(m.scheduled_at)}</span>
                                    )}
                                  </p>
                                  {m.status !== 'finished' && side && !submitted && !expired && (
                                    <button onClick={() => setPlan({ id: m.id, side, mode: m.mode, deadline: m.scheduled_at })} className={cn('mt-2 bg-gradient-to-r from-amber-400 to-red-500 px-4 py-1.5 text-[9px] font-black uppercase text-slate-950', CLIP_SM)}>📜 ثبت برنامه</button>
                                  )}
                                  {m.status !== 'finished' && side && !submitted && expired && (
                                    <p className="mt-2 text-[9px] font-black text-red-300">⏱ مهلت ثبت سناریو گذشته است</p>
                                  )}
                                  {m.status !== 'finished' && side && submitted && <p className="mt-2 text-[9px] text-emerald-300">✅ برنامه تو ثبت شد</p>}
                                  {m.status === 'finished' && m.winner_country && <p className="mt-1 text-[9px] text-emerald-300">برنده: {nameOf(m.winner_country)}</p>}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* ─────────── تب جنگ سرد ─────────── */}
        {tab === 'cold' && (
          <div className="grid gap-6 lg:grid-cols-3">
            <div className={cn('border border-white/10 bg-[#0a0c08]/85 p-5', CLIP)}>
              <p className="mb-3 font-display text-[10px] uppercase tracking-[0.3em] text-cyan-300">🎯 هدف تحریم</p>
              <div className="chat-scroll max-h-72 space-y-1.5 overflow-y-auto">
                {targets.map((t) => (
                  <button key={t.id} onClick={() => setSanTarget(t)} className={cn('flex w-full items-center gap-2 border p-2.5 text-right', CLIP_SM, sanTarget?.id === t.id ? 'border-cyan-400/60 bg-cyan-400/15' : 'border-white/5 bg-white/5 hover:bg-white/10')}>
                    <span className="text-xl">{t.flag}</span>
                    <span className="flex-1 text-xs font-bold text-white">{t.name_fa || t.name_en}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:col-span-2">
              {SANCTIONS.map((s) => (
                <motion.div key={s.key} whileHover={{ y: -4 }} className={cn('relative border border-cyan-400/20 bg-[#0a0c08]/85 p-4', CLIP)}>
                  <span className="pointer-events-none absolute left-2 top-2 h-3 w-3 border-l-2 border-t-2 border-cyan-400/40" />
                  <p className="flex items-center gap-2 text-sm font-bold text-white"><span className="text-2xl">{s.icon}</span> {s.title}</p>
                  <p className="mt-2 text-[10px] text-red-300">روی هدف: {s.def}</p>
                  <p className="mt-1 text-[10px] text-amber-300">روی تو: {s.att}</p>
                  <button onClick={() => applySanction(s.key)} disabled={busy === 'san' + s.key || wd < s.cost} className={cn('mt-3 w-full border border-cyan-400/40 bg-cyan-400/10 py-2 text-[10px] font-black uppercase tracking-widest text-cyan-300 transition hover:bg-cyan-400/20 disabled:opacity-40', CLIP_SM)}>
                    اعمال تحریم • {toFa(s.cost)} WD
                  </button>
                </motion.div>
              ))}
              <div className={cn('border border-white/10 bg-[#0a0c08]/85 p-4 sm:col-span-2', CLIP)}>
                <p className="mb-2 font-display text-[10px] uppercase tracking-[0.3em] text-slate-400">📜 تحریم‌های اخیر جهان</p>
                {sanctions.length === 0 ? <p className="text-xs text-slate-600">هنوز تحریمی ثبت نشده</p> : sanctions.slice(0, 6).map((s) => (
                  <p key={s.id} className="mb-1 text-[10px] text-slate-400">🥶 {SANCTIONS.find((x) => x.key === s.type)?.title || s.type} — {new Date(s.created_at).toLocaleString('fa-IR')}</p>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ─────────── تب جنگ اتحادها ─────────── */}
        {tab === 'alliance' && <AllianceWarTab flash={flash} pushLog={pushLog} />}

        {/* ─────────── تب جنگ مختصاتی ─────────── */}
        {tab === 'coord' && <CoordWarTab flash={flash} pushLog={pushLog} />}

        {/* ─────────── تب بایگانی + فید ─────────── */}
        {tab === 'history' && (
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <p className="mb-3 font-display text-[10px] uppercase tracking-[0.3em] text-slate-400">🗂 نبردهای من</p>
              <div className="space-y-2.5">
                {finishedMine.length === 0 ? (
                  <div className={cn('border border-white/10 bg-[#0a0c08]/85 p-10 text-center text-slate-500', CLIP)}>📜 بایگانی خالی است</div>
                ) : (
                  finishedMine.map((m) => {
                    const isWin = m.winner_country === country?.id;
                    const isDraw = !m.winner_country || (m.winner_country !== m.attacker_country && m.winner_country !== m.defender_country);
                    return (
                      <button key={m.id} onClick={() => openAnalysis(m)} className={cn('flex w-full flex-wrap items-center gap-3 border p-4 text-right transition hover:border-cyan-400/40', CLIP_SM, 'border-white/10 bg-white/5')}>
                        <span className={cn('border px-2 py-0.5 text-[9px] font-black', CLIP_SM, isDraw ? 'border-slate-400/40 bg-slate-400/10 text-slate-300' : isWin ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : 'border-red-400/40 bg-red-400/10 text-red-400')}>
                          {isDraw ? 'مساوی' : isWin ? 'پیروزی' : 'شکست'}
                        </span>
                        <span className="flex-1 text-xs text-slate-300">{m.public_result || modeLabel(m)}</span>
                        <span className="text-[9px] text-slate-500">{modeLabel(m)}</span>
                        <Eye size={13} className="text-cyan-300" />
                      </button>
                    );
                  })
                )}
              </div>
            </div>
            <div>
              <p className="mb-3 flex items-center gap-2 font-display text-[10px] uppercase tracking-[0.3em] text-slate-400"><Globe size={12} /> فید زنده نبردهای جهانی</p>
              <div className="space-y-2">
                {feed.length === 0 ? <p className="text-xs text-slate-600">هنوز نبردی در جهان نیست</p> : feed.map((m) => (
                  <div key={m.id} className={cn('border border-white/5 bg-white/5 p-3 text-[10px] text-slate-400', CLIP_SM)}>
                    {m.public_result}
                    <span className="mr-2 text-slate-600">{m.finished_at ? new Date(m.finished_at).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }) : ''}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ─────────── تب بازار نظامی ─────────── */}
        {tab === 'market' && (
          <div className="space-y-6">
            <div className="grid gap-4 md:grid-cols-3">
              <div className={cn('relative border border-amber-400/40 bg-gradient-to-br from-amber-400/15 to-transparent p-5', CLIP)}>
                <span className="pointer-events-none absolute left-2 top-2 h-3 w-3 border-l-2 border-t-2 border-amber-400/60" />
                <p className="flex items-center gap-2 font-display text-[10px] uppercase tracking-[0.3em] text-amber-300"><Shield size={12} /> قدرت زرادخانه</p>
                <p className="mt-2 font-display text-3xl font-black tabular-nums text-white">{fmtNum(myPower)}</p>
                <p className="mt-1 text-[10px] text-slate-400">{toFa(myMilUnits)} یگان • {toFa(arsenalTypes)} نوع تجهیز در اختیار</p>
              </div>
              <div className={cn('relative border border-cyan-400/40 bg-gradient-to-br from-cyan-400/15 to-transparent p-5', CLIP)}>
                <span className="pointer-events-none absolute left-2 top-2 h-3 w-3 border-l-2 border-t-2 border-cyan-400/60" />
                <p className="flex items-center gap-2 font-display text-[10px] uppercase tracking-[0.3em] text-cyan-300"><Coins size={12} /> دلار جنگ (WD)</p>
                <p className="mt-2 font-display text-3xl font-black tabular-nums text-white">{fmtNum(wd)}</p>
                <p className="mt-1 text-[10px] text-slate-400">برای خرید تجهیزات از بازار نظامی و تقویت زرادخانه</p>
              </div>
              <div className={cn('relative border border-emerald-400/40 bg-gradient-to-br from-emerald-400/15 to-transparent p-5', CLIP)}>
                <span className="pointer-events-none absolute left-2 top-2 h-3 w-3 border-l-2 border-t-2 border-emerald-400/60" />
                <p className="flex items-center gap-2 font-display text-[10px] uppercase tracking-[0.3em] text-emerald-300"><Boxes size={12} /> اقلام بازار</p>
                <p className="mt-2 font-display text-3xl font-black tabular-nums text-white">{toFa(milCatalog.length)}</p>
                <p className="mt-1 text-[10px] text-slate-400">در {toFa(Math.max(0, milCats.length - 1))} دستهٔ نظامی • قیمت با WD و منابع</p>
              </div>
            </div>

            <div className={cn('border border-white/10 bg-[#0a0c08]/85 p-5 backdrop-blur-xl', CLIP)}>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="flex items-center gap-2 font-display text-sm font-black text-amber-200"><ShoppingCart size={15} /> بازار نظامی نکسوس</p>
                  <p className="mt-1 text-[10px] text-slate-500">با WD و منابع استراتژیک، تجهیزات خریداری و به زرادخانهٔ کشورت اضافه کن — هر قلم قدرت نظامی و آمادگی رزمی را بالا می‌برد.</p>
                </div>
                <button onClick={() => load()} className={cn('flex items-center gap-1.5 border border-white/15 bg-white/5 px-3 py-1.5 text-[10px] font-bold text-slate-300 transition hover:text-white', CLIP_SM)}>
                  <RefreshCw size={11} /> بازآوری بازار
                </button>
              </div>

              <div className="mb-4 flex flex-wrap gap-2">
                {milCats.map((c) => (
                  <button key={c} onClick={() => setMilCat(c)} className={cn('border px-3.5 py-1.5 text-[10px] font-black transition', CLIP_SM, activeMilCat === c ? 'border-amber-400/60 bg-amber-400/15 text-amber-200 shadow-[0_0_18px_rgba(251,191,36,0.18)]' : 'border-white/10 bg-white/5 text-slate-400 hover:text-white')}>
                    {c}
                  </button>
                ))}
              </div>

              {milItems.length === 0 ? (
                <div className={cn('border border-white/10 bg-white/5 p-10 text-center text-xs text-slate-500', CLIP_SM)}>🎖 در این دسته تجهیزاتی برای فروش نیست</div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {milItems.map((it) => {
                    const costWd = Number(it.cost_wd) || 0;
                    const costRows = Object.entries(it.costs || {}).map(([k, v]) => ({
                      k,
                      need: Number(v) || 0,
                      have: Number(resourcesObj[k]) || 0,
                      meta: RESOURCES[k],
                    }));
                    const lacks = costRows.some((c) => c.have < c.need);
                    const canBuy = wd >= costWd && !lacks;
                    const owned = milQtyByKey[it.key] || milQtyByKey[it.name] || 0;
                    const buying = busy === 'mil-' + it.key;
                    return (
                      <motion.div
                        key={it.key}
                        whileHover={{ y: -3 }}
                        className={cn('relative flex flex-col border p-4', CLIP_SM, canBuy ? 'border-amber-400/30 bg-gradient-to-br from-amber-400/10 via-white/[0.03] to-transparent' : 'border-white/10 bg-white/[0.03]')}
                      >
                        <span className="pointer-events-none absolute left-2 top-2 h-3 w-3 border-l-2 border-t-2 border-amber-400/40" />
                        <div className="flex items-start gap-3">
                          <span className="grid h-11 w-11 shrink-0 place-items-center border border-white/10 bg-white/5 text-2xl" style={{ clipPath: 'polygon(0 0, calc(100% - 8px) 0, 100% 8px, 100% 100%, 8px 100%, 0 calc(100% - 8px))' }}>{it.icon}</span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-black text-white" title={it.name}>{it.name}</p>
                            <p className="mt-0.5 text-[9px] text-slate-500">{it.category}</p>
                          </div>
                          <span className={cn('shrink-0 border border-red-400/40 bg-red-400/10 px-2 py-0.5 text-[9px] font-black text-red-200', CLIP_SM)}>⚡ {toFa(it.power)} قدرت</span>
                        </div>
                        {it.descr && <p className="mt-2.5 text-[10px] leading-5 text-slate-400">{it.descr}</p>}
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          <span className={cn('border px-2 py-0.5 text-[9px] font-black tabular-nums', CLIP_SM, wd >= costWd ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : 'border-red-400/40 bg-red-400/10 text-red-300')}>
                            {fmtNum(costWd)} WD
                          </span>
                          {costRows.map((c) => (
                            <span key={c.k} className={cn('border px-2 py-0.5 text-[9px] font-bold tabular-nums', CLIP_SM, c.have >= c.need ? 'border-white/10 bg-white/5 text-slate-300' : 'border-red-400/40 bg-red-400/10 text-red-300')}>
                              {c.meta?.icon || '📦'} {c.meta?.label || c.k} {toFa(c.need)}
                            </span>
                          ))}
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-2">
                          <span className="text-[9px] text-slate-500">موجودی زرادخانه: <b className="text-slate-200">{toFa(owned)}</b></span>
                          {owned > 0 && <span className="border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[9px] font-black text-emerald-300">در اختیار</span>}
                        </div>
                        <button
                          onClick={() => buyMilitary(it)}
                          disabled={buying || !canBuy || busy}
                          className={cn(
                            'mt-3 flex w-full items-center justify-center gap-2 border py-2.5 font-display text-[10px] font-black uppercase tracking-widest transition disabled:cursor-not-allowed disabled:opacity-45',
                            CLIP_SM,
                            canBuy ? 'border-amber-400/50 bg-gradient-to-r from-amber-400/25 to-orange-400/20 text-amber-100 hover:from-amber-400/35 hover:to-orange-400/30' : 'border-white/10 bg-white/5 text-slate-500',
                          )}
                        >
                          {buying ? <RefreshCw size={12} className="animate-spin" /> : <ShoppingCart size={12} />}
                          {buying ? 'در حال خرید…' : !canBuy ? (wd < costWd ? 'WD کافی نیست' : 'منبع کافی نیست') : owned > 0 ? 'خرید یک واحد دیگر' : 'خرید و افزودن به زرادخانه'}
                        </button>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ─────────── تب ستاد فرماندهی ─────────── */}
        {tab === 'hq' && (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-3">
              {/* آمادگی رزمی */}
              <div className={cn('relative border border-amber-300/40 bg-[#0a0c08]/85 p-5 backdrop-blur-xl', CLIP)}>
                <span className="pointer-events-none absolute left-2 top-2 h-3 w-3 border-l-2 border-t-2 border-amber-300/60" />
                <p className="flex items-center gap-2 font-display text-[10px] uppercase tracking-[0.3em] text-amber-300"><Gauge size={13} /> آمادگی رزمی کشور</p>
                <div className="mt-4 flex items-end gap-3">
                  <span className={cn('font-display text-5xl font-black tabular-nums', readinessColor)}>{toFa(readiness)}</span>
                  <span className="pb-2 text-[10px] text-slate-500">از ۱۰۰</span>
                </div>
                <p className={cn('mt-1 text-xs font-black', readinessColor)}>{readinessLabel}</p>
                <div className="mt-4 space-y-3">
                  {readinessParts.map((p) => (
                    <div key={p.key}>
                      <div className="mb-1 flex items-center justify-between text-[10px]">
                        <span className="text-slate-300">{p.label}</span>
                        <span className="font-black tabular-nums text-white">{toFa(p.value)}٪</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-white/10">
                        <div className={cn('h-full rounded-full bg-gradient-to-r', p.tone)} style={{ width: `${Math.max(0, Math.min(100, p.value))}%` }} />
                      </div>
                      <p className="mt-1 text-[9px] text-slate-500">{p.hint}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* مقایسه قدرت نظامی */}
              <div className={cn('relative border border-white/10 bg-[#0a0c08]/85 p-5 backdrop-blur-xl lg:col-span-2', CLIP)}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 font-display text-[10px] uppercase tracking-[0.3em] text-cyan-300"><BarChart2 size={13} /> مقایسهٔ قدرت نظامی جهان</p>
                  <span className="text-[9px] text-slate-500">قدرت = مجموع (قدرت هر یگان × تعداد) از زرادخانه</span>
                </div>
                <div className="space-y-3">
                  {powerBoard.map((b) => {
                    const pct = Math.max(0, Math.min(100, Math.round((b.power / maxPowerRef) * 100)));
                    return (
                      <div key={b.id} className={cn('border p-2.5', CLIP_SM, b.me ? 'border-cyan-400/40 bg-cyan-400/[0.07]' : 'border-white/5 bg-white/[0.03]')}>
                        <div className="mb-1.5 flex items-center gap-2 text-[10px]">
                          <span className="text-base">{b.flag}</span>
                          <span className={cn('flex-1 truncate font-bold', b.me ? 'text-cyan-200' : 'text-slate-300')}>{b.name}{b.me ? ' (کشور تو)' : ''}</span>
                          {b.me && <span className="border border-cyan-400/40 bg-cyan-400/10 px-1.5 py-0.5 text-[8px] font-black text-cyan-200">تو</span>}
                          <span className={cn('font-display text-[11px] font-black tabular-nums', b.me ? 'text-cyan-200' : 'text-amber-200')}>{fmtNum(b.power)}</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-white/10">
                          <div className={cn('h-full rounded-full bg-gradient-to-r', b.me ? 'from-cyan-400 to-emerald-400' : 'from-red-500 to-amber-400')} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                  {powerBoard.length <= 1 && <p className="py-3 text-center text-[10px] text-slate-600">رقیب دیگری برای مقایسه ثبت نشده است</p>}
                </div>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              {/* ماتریس تهدید */}
              <div className={cn('relative border border-red-400/30 bg-[#0a0c08]/85 p-5 backdrop-blur-xl', CLIP)}>
                <span className="pointer-events-none absolute left-2 top-2 h-3 w-3 border-l-2 border-t-2 border-red-400/50" />
                <p className="flex items-center gap-2 font-display text-[10px] uppercase tracking-[0.3em] text-red-300"><ShieldAlert size={13} /> ماتریس تهدید</p>
                <p className="mb-3 mt-1 text-[10px] leading-5 text-slate-500">امتیاز تهدید از ترکیب قدرت نظامی رقیب، نبرد فعال، جاسوسی اخیر و تحریم‌های تو محاسبه می‌شود.</p>
                {topThreats.length === 0 ? (
                  <p className="py-6 text-center text-[10px] text-slate-600">داده‌ای برای ارزیابی تهدید ثبت نشده است</p>
                ) : (
                  <div className="space-y-2.5">
                    {topThreats.map((t) => (
                      <div key={t.id} className={cn('flex items-center gap-3 border border-white/5 bg-white/[0.03] px-3 py-2.5', CLIP_SM)}>
                        <span className="text-lg">{t.flag || '🏳️'}</span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-[11px] font-bold text-white">{t.name_fa || t.name_en}</span>
                            {t.activeWar && <span className="border border-red-400/50 bg-red-400/15 px-1.5 py-0.5 text-[8px] font-black text-red-200">⚔️ نبرد فعال</span>}
                            {t.spying && <span className="border border-purple-400/50 bg-purple-400/15 px-1.5 py-0.5 text-[8px] font-black text-purple-200">🕵️ جاسوسی اخیر</span>}
                            {t.sanctioned && <span className="border border-amber-400/50 bg-amber-400/15 px-1.5 py-0.5 text-[8px] font-black text-amber-200">🥶 تحریم‌شده توسط تو</span>}
                          </div>
                          <div className="mt-1.5 flex items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                              <div className={cn('h-full rounded-full bg-gradient-to-r', t.score >= 70 ? 'from-red-500 to-red-400' : t.score >= 45 ? 'from-amber-500 to-amber-300' : 'from-emerald-500 to-emerald-300')} style={{ width: `${t.score}%` }} />
                            </div>
                            <span className="text-[9px] tabular-nums text-slate-400">قدرت {fmtNum(t.power)}</span>
                          </div>
                        </div>
                        <div className="shrink-0 text-center">
                          <p className={cn('font-display text-lg font-black tabular-nums', t.score >= 70 ? 'text-red-300' : t.score >= 45 ? 'text-amber-300' : 'text-emerald-300')}>{toFa(t.score)}</p>
                          <p className="text-[8px] text-slate-500">تهدید</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* لجستیک */}
              <div className={cn('relative border border-white/10 bg-[#0a0c08]/85 p-5 backdrop-blur-xl', CLIP)}>
                <span className="pointer-events-none absolute left-2 top-2 h-3 w-3 border-l-2 border-t-2 border-cyan-400/50" />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 font-display text-[10px] uppercase tracking-[0.3em] text-amber-300"><Truck size={13} /> خط لجستیک و ذخایر</p>
                  <span className="text-[9px] text-slate-500">پشتیبانی لجستیک: {toFa(supplyScore)}٪</span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {logisticsRows.map((r) => (
                    <div key={r.key} className={cn('border border-white/5 bg-white/[0.03] p-2.5 text-center', CLIP_SM)}>
                      <p className="text-lg">{r.icon}</p>
                      <p className="mt-0.5 text-[9px] text-slate-500">{r.label}</p>
                      <p className="font-display text-[11px] font-black tabular-nums text-white">{fmtNum(r.value)}</p>
                      <div className="mx-auto mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div className={cn('h-full rounded-full bg-gradient-to-r', r.pct >= 50 ? 'from-emerald-400 to-cyan-400' : r.pct >= 20 ? 'from-amber-400 to-orange-400' : 'from-red-500 to-red-400')} style={{ width: `${r.pct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-[9px] leading-5 text-slate-500">ذخایر پایین نفت، گاز، آهن و مس آمادگی پشتیبانی را کاهش می‌دهد؛ از بازار نظامی و منابع روزانه آن‌ها را تقویت کن.</p>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              {/* روحیه و کارنامه */}
              <div className={cn('relative border border-emerald-400/30 bg-[#0a0c08]/85 p-5 backdrop-blur-xl', CLIP)}>
                <span className="pointer-events-none absolute left-2 top-2 h-3 w-3 border-l-2 border-t-2 border-emerald-400/50" />
                <p className="flex items-center gap-2 font-display text-[10px] uppercase tracking-[0.3em] text-emerald-300"><Activity size={13} /> روحیه و کارنامهٔ فرماندهی</p>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className={cn('border border-white/5 bg-white/[0.03] p-3 text-center', CLIP_SM)}>
                    <p className="font-display text-2xl font-black tabular-nums text-emerald-300">{toFa(wins)}</p>
                    <p className="mt-0.5 text-[9px] text-slate-500">پیروزی</p>
                  </div>
                  <div className={cn('border border-white/5 bg-white/[0.03] p-3 text-center', CLIP_SM)}>
                    <p className="font-display text-2xl font-black tabular-nums text-slate-300">{toFa(draws)}</p>
                    <p className="mt-0.5 text-[9px] text-slate-500">مساوی</p>
                  </div>
                  <div className={cn('border border-white/5 bg-white/[0.03] p-3 text-center', CLIP_SM)}>
                    <p className="font-display text-2xl font-black tabular-nums text-red-300">{toFa(losses)}</p>
                    <p className="mt-0.5 text-[9px] text-slate-500">شکست</p>
                  </div>
                  <div className={cn('border border-white/5 bg-white/[0.03] p-3 text-center', CLIP_SM)}>
                    <p className={cn('font-display text-2xl font-black tabular-nums', moraleScore >= 65 ? 'text-emerald-300' : moraleScore >= 45 ? 'text-amber-300' : 'text-red-300')}>{toFa(moraleScore)}</p>
                    <p className="mt-0.5 text-[9px] text-slate-500">روحیه (۱۰۰)</p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span className="text-[10px] text-slate-400">نرخ پیروزی: <b className="text-white">{toFa(winRate)}٪</b> در {toFa(finishedMine.length)} نبرد</span>
                  <span className="border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 text-[9px] font-black text-amber-200">🎖 درجه: {rank?.t || '—'}</span>
                  {nxt && <span className="text-[9px] text-slate-500">{toFa(nxt.w - wins)} پیروزی تا «{nxt.t}»</span>}
                </div>
                <div className="mt-4">
                  <p className="mb-1.5 text-[9px] uppercase tracking-widest text-slate-500">۶ نبرد اخیر</p>
                  {recentForm.length === 0 ? <p className="text-[10px] text-slate-600">هنوز نبردی در کارنامه نیست</p> : (
                    <div className="flex gap-1.5">
                      {recentForm.map((f) => (
                        <span key={f.id} className={cn('grid h-8 w-8 place-items-center border font-display text-[11px] font-black', CLIP_SM, f.res === 'W' ? 'border-emerald-400/50 bg-emerald-400/15 text-emerald-300' : f.res === 'L' ? 'border-red-400/50 bg-red-400/15 text-red-300' : 'border-slate-400/40 bg-slate-400/10 text-slate-300')}>
                          {f.res === 'W' ? 'ب' : f.res === 'L' ? 'ش' : 'م'}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* جبهه‌های فعال */}
              <div className={cn('relative border border-red-400/30 bg-[#0a0c08]/85 p-5 backdrop-blur-xl', CLIP)}>
                <span className="pointer-events-none absolute left-2 top-2 h-3 w-3 border-l-2 border-t-2 border-red-400/50" />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 font-display text-[10px] uppercase tracking-[0.3em] text-red-300"><Swords size={13} /> جبهه‌های فعال</p>
                  <span className="border border-red-400/40 bg-red-400/10 px-2 py-0.5 text-[9px] font-black text-red-200">{toFa(myActive.length)} جبهه</span>
                </div>
                {myActive.length === 0 ? (
                  <div className={cn('mt-4 border border-white/5 bg-white/[0.03] p-6 text-center text-[10px] leading-6 text-slate-500', CLIP_SM)}>
                    ⚔️ هیچ جبههٔ فعالی نداری — از تب‌های «نبرد تن‌به‌تن»، «جنگ سریع» یا «جام بزرگ» نبرد تازه‌ای آغاز کن.
                  </div>
                ) : (
                  <div className="mt-4 space-y-2.5">
                    {myActive.map((m) => {
                      const side = mySide(m);
                      const oppId = m.attacker_country === country?.id ? m.defender_country : m.attacker_country;
                      const submitted = side === 'att' ? m.att_sub : m.def_sub;
                      const started = new Date(m.scheduled_at).getTime() <= now;
                      return (
                        <div key={m.id} className={cn('border border-red-400/25 bg-red-400/[0.05] p-3', CLIP_SM)}>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-black text-white">⚔️ {nameOf(oppId)}</span>
                            <span className="border border-white/10 bg-white/5 px-1.5 py-0.5 text-[8px] font-bold text-slate-300">{modeLabel(m)}</span>
                            <span className="border border-amber-400/30 bg-amber-400/10 px-1.5 py-0.5 text-[8px] font-bold text-amber-200">{side === 'att' ? 'نقش: مهاجم' : 'نقش: مدافع'}</span>
                            <span className="mr-auto font-display text-[10px] tabular-nums text-cyan-300">⏱ {countdown(m.scheduled_at)}</span>
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <span className={cn('border px-2 py-0.5 text-[9px] font-bold', CLIP_SM, submitted ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : 'border-amber-400/40 bg-amber-400/10 text-amber-200')}>
                              {submitted ? '✅ برنامهٔ تو ثبت شد' : '📜 برنامه ثبت نشده'}
                            </span>
                            {side && !submitted && !started && (
                              <button onClick={() => setPlan({ id: m.id, side, mode: m.mode, deadline: m.scheduled_at })} className={cn('border border-amber-400/50 bg-amber-400/15 px-3 py-1 text-[9px] font-black text-amber-100 transition hover:bg-amber-400/25', CLIP_SM)}>
                                ثبت برنامهٔ نبرد
                              </button>
                            )}
                            {side && !submitted && started && (
                              <span className="text-[9px] font-black text-red-300">⏱ مهلت ثبت سناریو گذشته است</span>
                            )}
                            {side && !m.att_sub && !m.def_sub && m.attacker_country === country?.id && (
                              <button onClick={() => forfeit(m.id)} disabled={busy === 'ff' + m.id} className={cn('border border-red-400/40 bg-red-400/10 px-3 py-1 text-[9px] font-bold text-red-300 disabled:opacity-40', CLIP_SM)}>
                                🏳️ انصراف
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

            {/* دیبریف‌های رئیس‌جمهور */}
            <div className={cn('relative border border-amber-300/40 bg-gradient-to-br from-amber-300/10 via-[#0a0c08]/85 to-[#0a0c08]/85 p-5 backdrop-blur-xl', CLIP)}>
              <span className="pointer-events-none absolute left-2 top-2 h-3 w-3 border-l-2 border-t-2 border-amber-300/60" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="flex items-center gap-2 font-display text-sm font-black text-amber-200"><Crown size={15} className="text-amber-300" /> دیبریف‌های شخصی رئیس‌جمهور</p>
                  <p className="mt-1 text-[10px] text-slate-500">پیام محرمانهٔ هوش مصنوعی به رئیس‌جمهور پس از اعلام نتیجهٔ نبردهای AI (تن‌به‌تن و جنگ سریع)</p>
                </div>
                <span className="border border-amber-300/40 bg-amber-300/10 px-2.5 py-1 text-[9px] font-black text-amber-200">{toFa(debriefMine.length)} دیبریف</span>
              </div>
              {debriefMine.length === 0 ? (
                <div className={cn('mt-4 border border-white/5 bg-white/[0.03] p-6 text-center text-[10px] leading-6 text-slate-500', CLIP_SM)}>
                  👑 هنوز نبرد AI تمام‌شده‌ای نداری که دیبریف رئیس‌جمهور برایش صادر شده باشد. پس از پایان نبرد تن‌به‌تن یا جنگ سریع، دیبریف شخصی اینجا نمایش داده می‌شود.
                </div>
              ) : (
                <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {debriefMine.slice(0, 9).map((d) => (
                    <motion.div key={d.match.id} whileHover={{ y: -3 }} className={cn('flex flex-col border border-amber-300/25 bg-amber-300/[0.04] p-4', CLIP_SM)}>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={cn('border px-2 py-0.5 text-[9px] font-black', CLIP_SM, d.draw ? 'border-slate-400/40 bg-slate-400/10 text-slate-300' : d.won ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : 'border-red-400/40 bg-red-400/10 text-red-300')}>
                          {d.draw ? 'مساوی' : d.won ? 'پیروزی' : 'شکست'}
                        </span>
                        <span className="text-[10px] font-bold text-slate-300">{d.side === 'att' ? 'مهاجم' : 'مدافع'} در برابر {d.opponent}</span>
                        <span className="mr-auto text-[9px] text-slate-500">{modeLabel(d.match)}</span>
                      </div>
                      <p className="mt-2.5 text-xs font-black leading-6 text-amber-100">{d.debrief.headline}</p>
                      {d.debrief.message && (
                        <p className="mt-1.5 max-h-12 overflow-hidden text-[10px] leading-6 text-slate-300">{d.debrief.message}</p>
                      )}
                      {d.match.finished_at && (
                        <p className="mt-2 text-[9px] text-slate-500">{new Date(d.match.finished_at).toLocaleDateString('fa-IR')}</p>
                      )}
                      <button onClick={() => openAnalysis(d.match)} className={cn('mt-3 flex w-full items-center justify-center gap-1.5 border border-amber-300/40 bg-amber-300/10 py-2 text-[10px] font-black text-amber-200 transition hover:bg-amber-300/20', CLIP_SM)}>
                        <FileText size={12} /> مشاهدهٔ دیبریف کامل
                      </button>
                    </motion.div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* ─────────── مودال جاسوسی ─────────── */}
      <AnimatePresence>
        {spy && spyData && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[16000] grid place-items-center bg-black/80 px-4 backdrop-blur-[4px]" onClick={() => { setSpy(null); setSpyData(null); }}>
            <motion.div initial={{ scale: 0.92, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.92, y: 20 }} onClick={(e) => e.stopPropagation()} className={cn('max-h-[88vh] w-full max-w-lg overflow-y-auto border border-purple-400/40 bg-[#0a0c08]/95 p-6', CLIP)}>
              <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3">
                <p className="flex items-center gap-2 font-display text-sm font-black text-white"><Search size={15} className="text-purple-300" /> پرونده جاسوسی: {spy.flag} {spy.name_fa}</p>
                <button onClick={() => { setSpy(null); setSpyData(null); }} className="grid h-7 w-7 place-items-center text-slate-500 hover:text-white"><X size={14} /></button>
              </div>
              <p className="mb-3 text-[10px] text-slate-500">جمعیت: {fmtNum(spyData.population || 0)} • کابینه: {(spyData.cabinet || []).length} وزیر</p>
              <p className="mb-2 text-[10px] font-black uppercase tracking-widest text-amber-300">💰 ذخایر استراتژیک</p>
              <div className="grid grid-cols-4 gap-1.5">
                {Object.entries(RESOURCES).map(([k, r]) => (
                  <div key={k} className={cn('border border-white/10 bg-white/5 p-2 text-center', CLIP_SM)}>
                    <p className="text-sm">{r.icon}</p>
                    <p className="text-[8px] text-slate-500">{r.label}</p>
                    <p className="font-display text-[10px] font-black text-white">{fmtNum(spyData.resources?.[k] ?? 0)}</p>
                  </div>
                ))}
              </div>
              <p className="mb-2 mt-4 text-[10px] font-black uppercase tracking-widest text-red-300">🎖 تجهیزات نظامی (قدرت کل: {fmtNum(powerMap[spy.id] || 0)})</p>
              {(milMap[spy.id] || []).length === 0 ? <p className="text-[10px] text-slate-600">بدون تجهیز — هدف آسان! 🎯</p> : (milMap[spy.id] || []).map((m, i) => (
                <p key={i} className={cn('mb-1.5 flex justify-between border border-white/10 bg-white/5 px-3 py-1.5 text-[10px]', CLIP_SM)}>
                  <span className="text-slate-300">🎖 {m.name} ×{toFa(m.qty)}</span>
                  <span className="font-black text-red-300">+{fmtNum(Number(m.power) * m.qty)}</span>
                </p>
              ))}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─────────── مودال شبیه‌ساز ─────────── */}
      <AnimatePresence>
        {sim && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[16000] grid place-items-center bg-black/80 px-4 backdrop-blur-[4px]" onClick={() => setSim(false)}>
            <motion.div initial={{ scale: 0.92, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.92, y: 20 }} onClick={(e) => e.stopPropagation()} className={cn('max-h-[88vh] w-full max-w-lg overflow-y-auto border border-emerald-400/40 bg-[#0a0c08]/95 p-6', CLIP)}>
              <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3">
                <p className="flex items-center gap-2 font-display text-sm font-black text-white"><FlaskConical size={15} className="text-emerald-300" /> 🧪 شبیه‌ساز نبرد (تست سناریو قبل از جنگ)</p>
                <button onClick={() => setSim(false)} className="grid h-7 w-7 place-items-center text-slate-500 hover:text-white"><X size={14} /></button>
              </div>
              <label className="mb-1 block text-[10px] font-bold text-red-300">سناریوی تو (حمله + دفاع)</label>
              <textarea value={simA} onChange={(e) => setSimA(e.target.value)} rows={4} placeholder="سناریوی خودت را بنویس..." className="w-full resize-none rounded-md border border-white/10 bg-black/40 px-3 py-2.5 text-sm leading-6 text-white outline-none focus:border-red-400/50" />
              <label className="mb-1 mt-2 block text-[10px] font-bold text-amber-300">تعهد تو: {toFa(simCA)}٪</label>
              <input type="range" min="10" max="100" step="5" value={simCA} onChange={(e) => setSimCA(Number(e.target.value))} className="w-full accent-red-500" />
              <label className="mb-1 mt-3 block text-[10px] font-bold text-cyan-300">سناریوی فرضی حریف</label>
              <textarea value={simD} onChange={(e) => setSimD(e.target.value)} rows={4} placeholder="حدس سناریوی حریف..." className="w-full resize-none rounded-md border border-white/10 bg-black/40 px-3 py-2.5 text-sm leading-6 text-white outline-none focus:border-cyan-400/50" />
              <label className="mb-1 mt-2 block text-[10px] font-bold text-amber-300">تعهد حریف: {toFa(simCD)}٪</label>
              <input type="range" min="10" max="100" step="5" value={simCD} onChange={(e) => setSimCD(Number(e.target.value))} className="w-full accent-cyan-400" />
              <button onClick={runSim} className={cn('mt-4 w-full bg-gradient-to-r from-emerald-400 to-cyan-500 py-3 font-display text-xs font-black uppercase tracking-[0.25em] text-slate-950', CLIP_SM)}>اجرای شبیه‌سازی</button>
              {simRes && (
                <div className="mt-4 space-y-3">
                  <p className={cn('border p-3 text-center text-sm font-black', CLIP_SM, simRes.win ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : 'border-red-400/40 bg-red-400/10 text-red-300')}>
                    {simRes.win ? '🏆 پیش‌بینی: پیروزی تو!' : '💀 پیش‌بینی: شکست تو!'}
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-center text-[9px]">
                    <div className={cn('border border-red-400/20 bg-white/5 p-2', CLIP_SM)}>تو<br />سناریو {toFa(simRes.sa)} • منابع {toFa(simRes.aa)} • شانس {toFa(simRes.la)}<br /><b className="text-red-300">نهایی {toFa(simRes.fa)}</b></div>
                    <div className={cn('border border-cyan-400/20 bg-white/5 p-2', CLIP_SM)}>حریف<br />سناریو {toFa(simRes.sd)} • منابع {toFa(simRes.ad)} • شانس {toFa(simRes.ld)}<br /><b className="text-cyan-300">نهایی {toFa(simRes.fd)}</b></div>
                  </div>
                  <p className="text-[9px] text-slate-500">💡 سناریویت ضعیف شد؟ کلمات تاکتیکی، اعداد و برنامه احتمالی («اگر...») اضافه کن.</p>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─────────── مودال راهنما ─────────── */}
      <AnimatePresence>
        {help && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[16000] grid place-items-center bg-black/80 px-4 backdrop-blur-[4px]" onClick={() => setHelp(false)}>
            <motion.div initial={{ scale: 0.92, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.92, y: 20 }} onClick={(e) => e.stopPropagation()} className={cn('max-h-[88vh] w-full max-w-lg overflow-y-auto border border-cyan-400/40 bg-[#0a0c08]/95 p-6', CLIP)}>
              <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3">
                <p className="flex items-center gap-2 font-display text-sm font-black text-white"><BookOpen size={15} className="text-cyan-300" /> راهنمای کامل جنگ</p>
                <button onClick={() => setHelp(false)} className="grid h-7 w-7 place-items-center text-slate-500 hover:text-white"><X size={14} /></button>
              </div>
              <div className="space-y-4 text-[11px] leading-6 text-slate-300">
                <div><p className="font-black text-red-300">⚔️ نبرد تن‌به‌تن:</p><p>هدف انتخاب کن، اعلام جنگ بزن (آژیر سراسری)، هر دو فرمانده تعهد + سناریو می‌فرستند و هوش مصنوعی ستاد کل نبرد را داوری می‌کند و برنده/بازنده را اعلام می‌کند (در صورت عدم دسترسی، موتور قطعی محلی). برنده ۱۵۰ WD + غنیمت.</p></div>
                <div><p className="font-black text-amber-300">🗺️ طراحی روی نقشه (حمله و دفاع):</p><p>در مودال «برنامه نبرد» دکمهٔ «طراحی روی نقشه» را بزن تا میز طراحی باز شود: «نشانه‌گذاری» ← کلیک روی نقشه ← نوشتن عنوان/توضیح ← «افزودن به متن حمله/دفاع»؛ «محدوده» ← حداقل ۳ کلیک ← «ثبت محدوده»؛ سپس از ستون «موجودی تجهیزات و منابع» تخصیص بده، «پیش‌نمایش» را ببین و «ثبت نهایی و ارسال طرح به فرماندهی» را بزن. اگر بار اول است، بخش «آموزش حمله و دفاع روی نقشه» در بالای همین میز ۷ قدم را قدم‌به‌قدم نشان می‌دهد (برای حمله و دفاع جدا). نوشتن متن ساده هم همچنان ممکن است.</p></div>
                <div><p className="font-black text-amber-300">⚡ جنگ سریع (BLITZ):</p><p>صف آنی با فرمانده آنلاین • فقط ۹۰ ثانیه مهلت سناریو • پیروزی: +۴۰۰ WD و +۶۰ XP و غنیمت منابع • شکست: −۲۵۰ WD و −۲۵ XP و از دست دادن منابع. ثبت نکردن = شکست خودکار!</p></div>
                <div><p className="font-black text-purple-300">🕵️ جاسوسی:</p><p>با ۵۰ WD ذخایر، کابینه و تجهیزات حریف را ببین و هوشمندانه‌تر حمله کن (۱۲ ساعت رایگان می‌ماند).</p></div>
                <div><p className="font-black text-emerald-300">🧪 شبیه‌ساز:</p><p>قبل از ارسال واقعی، سناریویت را تست کن و نمره‌اش را ببین — رایگان و نامحدود!</p></div>
                <div><p className="font-black text-amber-300">🏆 جام بزرگ:</p><p>براکت رندوم دوربه‌دور تا فینال. 🥇 قهرمان، 🥈 نایب‌قهرمان و 🥉 نفر سوم جایزهٔ WD می‌گیرند.</p></div>
                <div><p className="font-black text-cyan-300">🥶 جنگ سرد:</p><p>تحریم = آسیب اقتصادی به حریف + هزینه کوچک برای تو. ۲۴ ساعت فعال.</p></div>
                <div><p className="font-black text-fuchsia-300">🧮 فرمول:</p><p>سناریو ۵۰٪ {'>'} منابع ۴۰٪ {'>'} شانس ۱۰٪. با برد، رتبه فرماندهی‌ات بالا می‌رود تا مارشال میدان! 👑</p></div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─────────── مودال برنامه نبرد (متن ساده + میز طراحی روی نقشه) ─────────── */}
      <AnimatePresence>
        {plan && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[16000] grid place-items-center bg-black/80 px-4 backdrop-blur-[4px]" onClick={() => setPlan(null)}>
            <motion.div initial={{ scale: 0.92, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.92, y: 20 }} onClick={(e) => e.stopPropagation()} className={cn('max-h-[88vh] w-full overflow-y-auto border border-red-400/40 bg-[#0a0c08]/95 p-6 transition-all', CLIP, studioOpen ? 'max-w-5xl' : 'max-w-lg')}>
              <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3">
                <p className="flex items-center gap-2 font-display text-sm font-black text-white"><ScrollText size={15} className="text-red-400" /> برنامه نبرد — تعهد + سناریوها</p>
                <button onClick={() => setPlan(null)} className="grid h-7 w-7 place-items-center text-slate-500 hover:text-white"><X size={14} /></button>
              </div>
              {plan.mode === 'blitz' ? (
                <div className="mb-4 border-2 border-red-500/60 bg-red-500/10 p-3 text-center" style={HAZARD}>
                  <p className="font-display text-sm font-black text-red-400" style={{ animation: 'blinkDot 0.7s infinite' }}>⚡ حالت BLITZ — فقط {countdown(plan.deadline)} فرصت داری!</p>
                  <p className="mt-1 text-[9px] text-red-200">🎵 موسیقی جنگ در حال پخش — سریع بنویس، فرمانده!</p>
                </div>
              ) : (
                plan.deadline && (
                  <p className="mb-3 rounded-md border border-amber-400/30 bg-amber-400/10 p-2 text-center text-[10px] font-black text-amber-300">⏱ مهلت ثبت سناریو: {countdown(plan.deadline)}</p>
                )
              )}
              {plan.deadline && new Date(plan.deadline).getTime() <= now && (
                <div className="mb-3 border-2 border-red-500/70 bg-red-500/15 p-3 text-center">
                  <p className="font-display text-xs font-black text-red-200">⏱ زمان این نبرد تمام شده — سناریو قابل ثبت نیست</p>
                  <p className="mt-1 text-[9px] leading-5 text-red-200/80">مهلت ثبت طرح (۳۰ دقیقه پس از شروع نبرد) به پایان رسیده است. نتیجهٔ نبرد به‌صورت خودکار توسط سامانه مشخص می‌شود.</p>
                </div>
              )}

              {/* 🗺️ ورود به میز طراحی سناریو روی نقشهٔ کشور (نشانه/محدوده/تخصیص موجودی/AI) */}
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/25 bg-amber-400/[0.05] px-3 py-2">
                <p className="min-w-0 flex-1 text-[9px] leading-4 text-amber-100/80">
                  🗺️ می‌توانی سناریو را فقط با متن بنویسی، یا با «طراحی روی نقشه» نشانه‌ها، محدوده‌ها و تخصیص موجودی واقعی را به سناریو گره بزنی. داخل میز، بخش «آموزش حمله و دفاع روی نقشه» گام‌به‌گام نشان می‌دهد چطور حمله یا دفاع کنی.
                </p>
                <button
                  type="button"
                  onClick={() => setStudioOpen((v) => !v)}
                  className={cn(
                    'flex shrink-0 items-center gap-1.5 border px-3 py-1.5 text-[10px] font-black transition',
                    CLIP_SM,
                    studioOpen
                      ? 'border-cyan-400/60 bg-cyan-400/15 text-cyan-100 hover:bg-cyan-400/25'
                      : 'border-amber-400/50 bg-amber-400/15 text-amber-100 hover:bg-amber-400/25',
                  )}
                >
                  {studioOpen ? <><ScrollText size={12} /> بازگشت به متن ساده</> : <><MapIcon size={12} /> طراحی روی نقشه</>}
                </button>
              </div>

              {/* میز طراحی همیشه در صورت باز بودن مودال mount است تا state نشانه‌ها/تخصیص‌ها با جمع‌شدن میز از دست نرود */}
              <ScenarioStudio
                key={`${plan.id}:${plan.side}`}
                ref={studioRef}
                visible={studioOpen}
                plan={plan}
                country={country}
                attText={attText}
                setAttText={setAttText}
                defText={defText}
                setDefText={setDefText}
                commit={commit}
                setCommit={setCommit}
                flash={flash}
                onFinal={submitPlan}
                busy={busy === 'plan'}
                deadline={plan.deadline}
                now={now}
              />

              <label className="mb-1 block text-[10px] font-bold text-amber-300">درصد تجهیزات متعهدشده: {toFa(commit)}٪</label>
              <input type="range" min="10" max="100" step="5" value={commit} onChange={(e) => setCommit(Number(e.target.value))} className="w-full accent-red-500" />
              <p className="mt-1 text-[9px] text-slate-500">تعهد بیشتر = قدرت بیشتر + سوختن نفت/آهن/اورانیوم بیشتر</p>
              {!studioOpen && (
                <>
                  <label className="mb-1 mt-4 block text-[10px] font-bold text-red-300">سناریوی حمله *</label>
                  <textarea value={attText} onChange={(e) => setAttText(e.target.value)} rows={5} placeholder={'۱) بمباران موشکی پدافند\n۲) یورش زرهی با پشتیبانی پهپاد\n۳) جنگ الکترونیک...'} className="w-full resize-none rounded-md border border-white/10 bg-black/40 px-3 py-2.5 text-sm leading-6 text-white outline-none focus:border-red-400/50" />
                  <label className="mb-1 mt-3 block text-[10px] font-bold text-cyan-300">سناریوی دفاع *</label>
                  <textarea value={defText} onChange={(e) => setDefText(e.target.value)} rows={5} placeholder={'۱) پدافند لایه‌ای\n۲) کمین زرهی در دره\n۳) ضدحمله شبانه...'} className="w-full resize-none rounded-md border border-white/10 bg-black/40 px-3 py-2.5 text-sm leading-6 text-white outline-none focus:border-cyan-400/50" />
                  <p className="mt-2 rounded-md border border-amber-400/20 bg-amber-400/5 p-2 text-[9px] leading-4 text-amber-200/80">اولویت: سناریو (۵۰٪) {'>'} منابع (۴۰٪) {'>'} شانس (۱۰٪)</p>
                  <button
                    onClick={submitPlan}
                    disabled={busy === 'plan' || (plan.deadline && new Date(plan.deadline).getTime() <= now)}
                    className={cn('mt-4 w-full bg-gradient-to-r from-red-500 to-amber-500 py-3 font-display text-xs font-black uppercase tracking-[0.25em] text-slate-950 disabled:opacity-50', CLIP_SM)}
                  >
                    {busy === 'plan' ? '⏳ ...' : (plan.deadline && new Date(plan.deadline).getTime() <= now) ? '⏱ مهلت ثبت به پایان رسیده' : '🚀 ارسال برنامه به فرماندهی'}
                  </button>
                </>
              )}
              {studioOpen && (
                <p className="mt-3 rounded-md border border-cyan-400/20 bg-cyan-400/5 p-2 text-[9px] leading-4 text-cyan-100/80">
                  ✍️ متن سناریوی حمله و دفاع در بخش «متن سناریوی حمله و دفاع» پایین میز طراحی قابل نوشتن و ویرایش است؛ اگر بار اول است بخش «آموزش حمله و دفاع روی نقشه» در بالای میز را ببین. برای ثبت نهایی دکمهٔ «ثبت نهایی و ارسال طرح به فرماندهی» را در پایین میز بزن.
                </p>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─────────── مودال انتظار داوری هوش مصنوعی — تا اعلام نتیجه هیچ برنده/بازنده‌ای نمایش داده نمی‌شود ─────────── */}
      <AnimatePresence>
        {verdictWait && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[16000] grid place-items-center bg-black/95 px-4 backdrop-blur-xl"
          >
            <motion.div
              initial={{ scale: 0.85, y: 30 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.85, y: 30 }}
              transition={{ type: 'spring', stiffness: 220, damping: 24 }}
              dir="rtl"
              className={cn(
                'relative w-full max-w-xl overflow-hidden border-2 border-amber-400/60 bg-gradient-to-br from-[#0a0c08] via-[#1a0f06] to-[#0a0c08] p-6 text-center shadow-[0_0_90px_rgba(251,191,36,0.35)] md:p-8',
                CLIP
              )}
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-2 opacity-70" style={HAZARD} />
              <div className="mb-5 mt-2 flex items-center justify-center">
                <span className="inline-block h-16 w-16 animate-spin rounded-full border-4 border-amber-300 border-t-transparent shadow-[0_0_35px_rgba(251,191,36,0.55)]" />
              </div>
              <p className="mb-2 font-display text-[11px] uppercase tracking-[0.45em] text-amber-300">داوری نبرد با هوش مصنوعی</p>
              <h3 className="text-xl font-black leading-8 text-white md:text-2xl">
                {verdictWait.phase === 'analyzing'
                  ? '🤖 هوش مصنوعی در حال اعلام نتیجه و تحلیل نبرد است…'
                  : '⚖️ هوش مصنوعی در حال داوری نبرد است…'}
              </h3>
              <p className="mt-4 flex flex-wrap items-center justify-center gap-2 text-sm font-bold text-slate-200">
                <span className="text-red-300">{verdictWait.attName}</span>
                <span className="text-slate-500">در برابر</span>
                <span className="text-cyan-300">{verdictWait.defName}</span>
              </p>
              <p className="mt-5 border-t border-white/10 pt-4 text-xs leading-6 text-slate-300">
                {verdictWait.phase === 'analyzing'
                  ? 'نتیجهٔ نبرد و گزارش تحلیلی تنها پس از اعلام هوش مصنوعی نمایش داده می‌شود.'
                  : 'برنده، بازنده و گزارش نبرد تنها پس از اعلام داوری هوش مصنوعی نمایش داده می‌شود.'}
              </p>
              <p className="mt-2 text-[10px] leading-5 text-slate-500">
                اگر هوش مصنوعی در دسترس نباشد یا خطا بدهد، موتور داخلی ستاد کل نتیجه را اعلام می‌کند.
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─────────── مودال تحلیل — سوپر سینمایی ─────────── */}
      <AnimatePresence>
        {analysis && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[16000] grid place-items-center bg-black/95 px-4 backdrop-blur-xl"
            onClick={() => setAnalysis(null)}
          >
            <motion.div
              initial={{ scale: 0.7, y: 60, rotateX: 20 }}
              animate={{ scale: 1, y: 0, rotateX: 0 }}
              exit={{ scale: 0.7, y: 60, rotateX: -20 }}
              transition={{ type: "spring", stiffness: 200, damping: 25 }}
              onClick={(e) => e.stopPropagation()}
              className={cn(
                'relative max-h-[94vh] w-full max-w-4xl overflow-y-auto border-2 border-cyan-400/60 bg-gradient-to-br from-[#0a0c08] via-[#1a0a0a] to-[#0a0c08] p-5 md:p-8 shadow-[0_0_100px_rgba(239,68,68,0.4)]',
                CLIP
              )}
              style={{ perspective: '1200px' }}
            >
              {/* افکت‌های بصری پس‌زمینه */}
              <div className="pointer-events-none absolute inset-0 overflow-hidden">
                <div className="absolute -top-32 -left-32 h-80 w-80 rounded-full bg-red-500/15 blur-[120px]" style={{ animation: 'aurora 8s ease-in-out infinite alternate' }} />
                <div className="absolute -bottom-32 -right-32 h-80 w-80 rounded-full bg-cyan-500/15 blur-[120px]" style={{ animation: 'aurora 10s ease-in-out infinite alternate-reverse' }} />
                <div className="absolute top-1/2 left-1/2 h-96 w-96 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-500/10 blur-[150px]" style={{ animation: 'aurora 12s ease-in-out infinite' }} />
                <div className="absolute inset-0 opacity-[0.04]" style={{ backgroundImage: 'url("data:image/svg+xml,%3Csvg width=\'60\' height=\'60\' viewBox=\'0 0 60 60\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cg fill=\'none\' fill-rule=\'evenodd\'%3E%3Cg fill=\'%23ffffff\' fill-opacity=\'0.4\'%3E%3Cpath d=\'M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z\'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")' }} />
                <div className="absolute inset-0" style={{ background: 'repeating-linear-gradient(0deg, rgba(255,255,255,.015) 0 1px, transparent 1px 3px)' }} />
              </div>

              {(() => {
                const parseObj = (v) => {
                  if (!v) return null;
                  if (typeof v === 'string') { try { return JSON.parse(v); } catch { return null; } }
                  return typeof v === 'object' ? v : null;
                };
                const aiEligible = isAiBattleMode(analysis.mode);
                const storedRep = normalizeReport(analysis.ai_report);
                const mine = mySide(analysis);
                const aA = parseObj(analysis.att_analysis);
                const aD = parseObj(analysis.def_analysis);
                const attName = nameOf(analysis.attacker_country);
                const defName = analysis.defender_country ? nameOf(analysis.defender_country) : '—';
                // تحلیل AI فقط برای «نبرد تن‌به‌تن» و «جنگ سریع» پذیرفته می‌شود؛ بقیه حالت‌ها همیشه گزارش محلی دارند
                const aiStored = aiEligible && storedRep?.source === 'ai';
                // اگر گزارش ذخیره‌شده مال طرف مقابل باشد، بخش‌های اختصاصیِ طرف (قوت/ضعف/درس‌ها) تا رسیدن گزارش تازه پنهان می‌ماند
                const ownView = aiStored && (mine === 'att' || mine === 'def') ? reportForSide(storedRep, mine) : null;
                // نتیجهٔ اعلام‌شده توسط AI هرگز با گزارش محلی جایگزین نمی‌شود؛ فقط دید شخصی این طرف تکمیل می‌شود
                const aiPerspectivePending = Boolean(aiStored && (mine === 'att' || mine === 'def') && !ownView);
                const buildLocalReport = () => {
                  try {
                    return analyzeBattle({
                      attName, defName,
                      attScenario: analysis.att_scenario || '',
                      defScenario: analysis.def_scenario || '',
                      attCommit: analysis.att_commit ?? 50,
                      defCommit: analysis.def_commit ?? 50,
                      playerSide: mine || 'att',
                    }).report;
                  } catch { return null; }
                };
                const aiMine = aiEligible && aiState?.matchId === analysis.id;
                const aiBusy = aiMine && aiState.status === 'loading' && !ownView;
                const aiFailed = aiMine && aiState.status === 'error' && !ownView;
                const aiSkipped = aiMine && aiState.status === 'skipped' && !ownView;
                const aiErrorText = (() => {
                  switch (aiState?.error) {
                    case 'ai_not_configured': return 'کلید سرویس هوش مصنوعی روی سرور تنظیم نشده است؛ گزارش محلی ستاد کل نمایش داده می‌شود.';
                    case 'timeout': return 'پاسخ هوش مصنوعی بیش از حد طول کشید؛ گزارش محلی ستاد کل نمایش داده می‌شود و نتیجهٔ نبرد بدون تغییر است.';
                    case 'rate_limited': return 'درخواست‌های تحلیل زیاد بوده؛ کمی بعد دوباره تلاش کن. فعلاً گزارش محلی نمایش داده می‌شود.';
                    case 'auth_required':
                    case 'auth_invalid': return 'برای دریافت تحلیل هوش مصنوعی باید دوباره وارد حساب شوی؛ فعلاً گزارش محلی نمایش داده می‌شود.';
                    case 'not_participant': return 'فقط دو طرف نبرد به تحلیل هوش مصنوعی دسترسی دارند.';
                    default: return 'هوش مصنوعی در این لحظه در دسترس نبود؛ گزارش محلی ستاد کل نمایش داده می‌شود و نتیجهٔ نبرد بدون تغییر است.';
                  }
                })();
                let rep = storedRep;
                if (storedRep?.source === 'ai' && !aiEligible) {
                  // گزارش AI قدیمی در حالت‌های غیرمجاز نمایش داده نمی‌شود؛ گزارش محلی موتور قطعی جایگزین می‌شود
                  rep = buildLocalReport();
                } else if (aiStored && (!mine || !ownView)) {
                  // غیرشرکت‌کننده‌ها فقط روایت مشترک را می‌بینند و برای شرکت‌کننده تا رسیدن دیدِ اختصاصی،
                  // گزارش و نتیجهٔ مشترک AI نمایش داده می‌شود (نه گزارش موتور محلی)
                  rep = { ...storedRep, myStrengths: null, myWeaknesses: null, lessons: null };
                } else if (ownView) rep = ownView;
                const hasWinner = Boolean(analysis.winner_country && (analysis.winner_country === analysis.attacker_country || analysis.winner_country === analysis.defender_country));
                const iWon = Boolean(mine && hasWinner && analysis.winner_country === country?.id);
                const isAiRep = Boolean(aiStored && rep?.source === 'ai');
                // دیبریف شخصی رئیس‌جمهور فقط برای گزارش AI همان طرف؛ در نبود آن (گزارش قدیمی) از روی همان گزارش ساخته می‌شود
                const ownDebriefSource = ownView || (aiStored && storedRep?.perspectiveSide === mine ? storedRep : null);
                const debrief = isAiRep && mine && rep?.verdict && ownDebriefSource
                  ? (cleanDebriefView(ownDebriefSource.presidentDebrief)
                    || cleanDebriefView(ownDebriefSource.perspectives?.[mine]?.presidentDebrief)
                    || buildDebriefFallback(ownDebriefSource, mine, attName, defName))
                  : null;
                const debriefPending = Boolean(isAiRep && mine && rep?.verdict && !debrief);
                const debriefInProgress = Boolean(debriefPending && (aiBusy || aiPerspectivePending));
                const debriefSections = debrief ? [
                  { key: 'keyDecisions', title: 'تصمیم‌های کلیدی', icon: Star, cls: 'border-amber-300/30 bg-amber-300/5', titleCls: 'text-amber-200', dot: 'bg-amber-300', items: debrief.keyDecisions },
                  { key: 'risks', title: 'ریسک‌ها و تهدیدها', icon: AlertTriangle, cls: 'border-red-400/30 bg-red-400/5', titleCls: 'text-red-200', dot: 'bg-red-400', items: debrief.risks },
                  { key: 'recommendations', title: 'توصیه‌های راهبردی', icon: Lightbulb, cls: 'border-emerald-400/30 bg-emerald-400/5', titleCls: 'text-emerald-200', dot: 'bg-emerald-400', items: debrief.recommendations },
                  { key: 'nextSteps', title: 'اقدامات بعدی', icon: ListChecks, cls: 'border-cyan-400/30 bg-cyan-400/5', titleCls: 'text-cyan-200', dot: 'bg-cyan-400', items: debrief.nextSteps },
                ].filter((s) => Array.isArray(s.items) && s.items.length > 0) : [];
                const bars = [
                  { l: 'سناریو', a: aA?.scenario, d: aD?.scenario, icon: '📋', color: 'from-red-600 to-red-400' },
                  { l: 'منابع', a: aA?.asset, d: aD?.asset, icon: '⚙️', color: 'from-amber-600 to-amber-400' },
                  { l: 'شانس', a: aA?.luck, d: aD?.luck, icon: '🎲', color: 'from-purple-600 to-purple-400' },
                  { l: 'نهایی', a: aA?.final, d: aD?.final, icon: '🏆', color: 'from-emerald-600 to-emerald-400' },
                ];

                return (
                  <>
                    {/* هدر سینمایی */}
                    <div className="relative mb-8 border-b-2 border-cyan-400/40 pb-6 text-center">
                      <motion.div
                        initial={{ scale: 0, rotate: -180 }}
                        animate={{ scale: 1, rotate: 0 }}
                        transition={{ delay: 0.2, type: "spring", stiffness: 300 }}
                        className="mb-4 text-7xl"
                        style={{ filter: 'drop-shadow(0 0 30px rgba(251,191,36,0.6))' }}
                      >
                        {iWon ? '🏆' : hasWinner ? (mine ? '💀' : '🏳️') : '🤝'}
                      </motion.div>
                      <motion.p
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.3 }}
                        className="mb-3 font-display text-[11px] uppercase tracking-[0.6em] text-cyan-400/80"
                      >
                        گزارش تحلیل نبرد {isAiRep ? '— هوش مصنوعی (ستاد کل نکسوس)' : '— ستاد کل (موتور محلی)'}
                      </motion.p>
                      <motion.h3
                        initial={{ opacity: 0, y: 30 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.4 }}
                        className="text-2xl font-black leading-8 text-amber-300 md:text-3xl"
                        style={{ textShadow: '0 0 40px rgba(251,191,36,0.6)' }}
                      >
                        {rep?.title || analysis.public_result || 'گزارش نبرد'}
                      </motion.h3>
                      {mine && (
                        <motion.div
                          initial={{ scale: 0, rotateY: 90 }}
                          animate={{ scale: 1, rotateY: 0 }}
                          transition={{ delay: 0.5, type: "spring" }}
                          className={cn(
                            'mx-auto mt-6 inline-block border-2 px-8 py-3 font-display text-base font-black',
                            CLIP_SM,
                            iWon
                              ? 'border-emerald-400/80 bg-gradient-to-r from-emerald-400/30 to-cyan-400/30 text-emerald-300 shadow-[0_0_50px_rgba(52,211,153,0.6)]'
                              : hasWinner
                              ? 'border-red-400/80 bg-gradient-to-r from-red-400/30 to-amber-400/30 text-red-300 shadow-[0_0_50px_rgba(239,68,68,0.6)]'
                              : 'border-slate-400/50 bg-white/10 text-slate-300'
                          )}
                        >
                          {iWon ? '🏆 پیروزی از آن تو!' : hasWinner ? '💀 شکست خوردی' : '🤝 بدون برنده'}
                        </motion.div>
                      )}
                    </div>

                    {/* وضعیت تحلیل هوش مصنوعی — فقط تن‌به‌تن و جنگ سریع */}
                    {aiBusy && (
                      <div dir="rtl" className={cn('mb-8 flex items-center gap-3 border border-cyan-400/50 bg-cyan-500/10 px-4 py-3 text-xs leading-6 text-cyan-200', CLIP_SM)}>
                        <span className="inline-block h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-cyan-300 border-t-transparent" />
                        <span>
                          {aiStored || aiPerspectivePending
                            ? '🤖 نتیجهٔ نبرد توسط هوش مصنوعی اعلام شد؛ تحلیل شخصی این طرف در حال تکمیل است…'
                            : '🤖 هوش مصنوعی در حال تحلیل نبرد است… گزارش محلی ستاد کل پس از خطای احتمالی هوش مصنوعی نمایش داده می‌شود.'}
                        </span>
                      </div>
                    )}
                    {aiStored && aiPerspectivePending && !aiBusy && (
                      <div dir="rtl" className={cn('mb-8 border border-white/15 bg-white/5 px-4 py-2.5 text-[10px] leading-5 text-slate-300', CLIP_SM)}>
                        ℹ️ گزارش داوری هوش مصنوعی نمایش داده می‌شود؛ تحلیل شخصی این طرف در دسترس نیست.
                      </div>
                    )}
                    {isAiRep && (
                      <div dir="rtl" className={cn('mb-8 flex flex-wrap items-center justify-between gap-2 border border-fuchsia-400/40 bg-fuchsia-500/10 px-4 py-2.5 text-[10px] leading-5 text-fuchsia-200', CLIP_SM)}>
                        <span>🤖 داوری و تحلیل توسط هوش مصنوعی — سرویس ایرانی {rep.provider || 'GapGPT'} (بدون فیلترشکن، خارج از تحریم)</span>
                        {rep.model && <span dir="ltr" className="font-mono text-[9px] text-fuchsia-300/80">{rep.model}</span>}
                      </div>
                    )}
                    {isAiRep && rep?.verdict && (
                      <motion.div
                        dir="rtl"
                        initial={{ opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.55 }}
                        className={cn('mb-8 border-2 border-amber-400/60 bg-gradient-to-r from-amber-400/15 via-orange-400/10 to-fuchsia-500/10 p-5', CLIP_SM)}
                      >
                        <p className="mb-2 flex items-center gap-2 font-display text-[11px] font-black uppercase tracking-widest text-amber-300">🗳️ اعلام نتیجه توسط هوش مصنوعی</p>
                        <p className="text-base font-black leading-8 text-white">{rep.verdict}</p>
                        {rep.scores && (
                          <div className="mt-3 flex flex-wrap items-center gap-2 text-[10px] font-bold">
                            <span className="border border-red-400/40 bg-red-400/10 px-2.5 py-1 text-red-200">🔴 امتیاز هوش مصنوعی — {attName}: {toFa(rep.scores.att ?? 0)}</span>
                            <span className="border border-cyan-400/40 bg-cyan-400/10 px-2.5 py-1 text-cyan-200">🔵 امتیاز هوش مصنوعی — {defName}: {toFa(rep.scores.def ?? 0)}</span>
                            <span className="text-[9px] text-slate-400">(برندهٔ نبرد بر اساس امتیاز بالاتر تعیین شده است)</span>
                          </div>
                        )}
                      </motion.div>
                    )}
                    {/* 👑 دیبریف شخصی رئیس‌جمهور — فقط برای طرف مربوط پس از اعلام نتیجه توسط AI */}
                    {isAiRep && rep?.verdict && mine && debrief && (
                      <motion.div
                        dir="rtl"
                        initial={{ opacity: 0, y: 18 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.6 }}
                        className={cn('mb-8 border-2 border-amber-300/60 bg-gradient-to-br from-amber-300/15 via-orange-400/10 to-fuchsia-500/10 p-6 shadow-[0_0_45px_rgba(251,191,36,0.14)]', CLIP_SM)}
                      >
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-amber-300/25 pb-4">
                          <p className="flex items-center gap-2 font-display text-sm font-black tracking-wide text-amber-200">
                            <Crown size={18} className="text-amber-300" /> دیبریف شخصی رئیس‌جمهور
                          </p>
                          <span className={cn('border border-amber-300/40 bg-amber-300/10 px-2.5 py-1 text-[9px] font-black text-amber-200', CLIP_SM)}>
                            🔒 محرمانه • خطاب به رئیس‌جمهور {nameOf(country?.id)}
                          </span>
                        </div>
                        <p className="mb-3 text-lg font-black leading-8 text-white">{debrief.headline}</p>
                        {debrief.message && (
                          <p className="whitespace-pre-line border-r-2 border-amber-300/50 bg-black/20 px-4 py-3 text-sm leading-8 text-amber-50/95">
                            {debrief.message}
                          </p>
                        )}
                        {debriefSections.length > 0 && (
                          <div className="mt-5 grid gap-3 md:grid-cols-2">
                            {debriefSections.map((sec) => (
                              <div key={sec.key} className={cn('border p-4', CLIP_SM, sec.cls)}>
                                <p className={cn('mb-2.5 flex items-center gap-2 font-display text-[11px] font-black uppercase tracking-widest', sec.titleCls)}>
                                  <sec.icon size={13} /> {sec.title}
                                </p>
                                <div className="space-y-1.5">
                                  {sec.items.map((it, i) => (
                                    <p key={i} className="flex items-start gap-2 text-[12px] leading-6 text-slate-200">
                                      <span className={cn('mt-2 h-1.5 w-1.5 shrink-0 rounded-full', sec.dot)} />
                                      <span>{it}</span>
                                    </p>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                        <p className="mt-4 text-[9px] leading-5 text-amber-200/60">
                          این دیبریف بر پایهٔ نتیجهٔ نبرد، فازها، نقاط قوت و ضعف و درس‌های ستاد تهیه شده و فقط برای رئیس‌جمهور کشور شماست.
                        </p>
                      </motion.div>
                    )}
                    {isAiRep && rep?.verdict && mine && debriefPending && (
                      <motion.div
                        dir="rtl"
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.6 }}
                        className={cn('mb-8 flex items-center gap-3 border border-amber-300/40 bg-amber-300/10 px-4 py-3 text-[11px] leading-6 text-amber-100', CLIP_SM)}
                      >
                        {debriefInProgress ? (
                          <>
                            <span className="inline-block h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-amber-300 border-t-transparent" />
                            <span>👑 دیبریف محرمانهٔ رئیس‌جمهور در حال تکمیل است…</span>
                          </>
                        ) : (
                          <span>👑 دیبریف محرمانهٔ رئیس‌جمهور پس از تکمیل تحلیل اختصاصی این طرف در دسترس قرار می‌گیرد.</span>
                        )}
                      </motion.div>
                    )}
                    {aiFailed && (
                      <div dir="rtl" className={cn('mb-8 flex flex-wrap items-center justify-between gap-2 border border-amber-400/40 bg-amber-400/10 px-4 py-2.5 text-[11px] leading-6 text-amber-200', CLIP_SM)}>
                        <span>⚠️ {aiErrorText}</span>
                        {mine && aiState?.error !== 'rate_limited' && (
                          <button
                            onClick={() => applyAiToMatch(analysis, mine, { attName, defName })}
                            className={cn('shrink-0 border border-amber-400/50 bg-amber-400/15 px-3 py-1 text-[10px] font-bold text-amber-200 transition hover:bg-amber-400/25', CLIP_SM)}
                          >
                            🔄 تلاش دوباره
                          </button>
                        )}
                      </div>
                    )}
                    {aiSkipped && (
                      <div dir="rtl" className={cn('mb-8 border border-amber-400/40 bg-amber-400/10 px-4 py-2.5 text-[11px] leading-6 text-amber-200', CLIP_SM)}>
                        ℹ️ برای این نبرد سناریویی ثبت نشده و تحلیل هوش مصنوعی تولید نشد؛ گزارش محلی ستاد کل نمایش داده می‌شود.
                      </div>
                    )}

                    {/* نمودار مقایسه‌ای پیشرفته */}
                    {aA && aD && (
                      <motion.div
                        initial={{ opacity: 0, x: -50 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: 0.6 }}
                        className={cn('mb-8 border border-white/15 bg-gradient-to-br from-white/[0.08] to-transparent p-6', CLIP)}
                      >
                        <div className="mb-6 flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="h-4 w-4 rounded-full bg-red-500 shadow-[0_0_15px_rgba(239,68,68,1)]" />
                            <span className="font-display text-lg font-black text-red-300">{attName}</span>
                          </div>
                          <span className="font-display text-xl text-slate-500">VS</span>
                          <div className="flex items-center gap-3">
                            <span className="font-display text-lg font-black text-cyan-300">{defName}</span>
                            <div className="h-4 w-4 rounded-full bg-cyan-400 shadow-[0_0_15px_rgba(34,211,238,1)]" />
                          </div>
                        </div>

                        <div className="space-y-5">
                          {bars.map((b, idx) => (
                            <motion.div
                              key={b.l}
                              initial={{ opacity: 0, y: 20 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: 0.7 + idx * 0.15 }}
                            >
                              <div className="mb-2 flex items-center justify-between">
                                <span className="flex items-center gap-2 text-sm font-bold text-slate-300">
                                  <span className="text-xl">{b.icon}</span> {b.l}
                                </span>
                                <div className="flex gap-4 text-sm font-black">
                                  <span className="text-red-300">{toFa(b.a ?? 0)}</span>
                                  <span className="text-slate-600">/</span>
                                  <span className="text-cyan-300">{toFa(b.d ?? 0)}</span>
                                </div>
                              </div>
                              <div className="relative flex h-4 gap-1 overflow-hidden rounded-full bg-white/[0.08]">
                                <motion.div
                                  initial={{ width: 0 }}
                                  animate={{ width: `${(Number(b.a) || 0) / 2}%` }}
                                  transition={{ delay: 0.8 + idx * 0.15, duration: 1, ease: "easeOut" }}
                                  className={`absolute left-0 h-full bg-gradient-to-r ${b.color} shadow-[0_0_15px_rgba(239,68,68,0.8)]`}
                                />
                                <motion.div
                                  initial={{ width: 0 }}
                                  animate={{ width: `${(Number(b.d) || 0) / 2}%` }}
                                  transition={{ delay: 0.8 + idx * 0.15, duration: 1, ease: "easeOut" }}
                                  className="absolute right-0 h-full bg-gradient-to-l from-cyan-600 to-cyan-400 shadow-[0_0_15px_rgba(34,211,238,0.8)]"
                                />
                              </div>
                            </motion.div>
                          ))}
                        </div>

                        <div className="mt-6 flex items-center justify-center gap-3 border-t border-white/15 pt-4">
                          <span className="text-xs text-slate-500">فرمول:</span>
                          <span className="rounded bg-white/10 px-3 py-1 font-mono text-xs text-cyan-300">
                            ۵۰٪ سناریو + ۴۰٪ منابع + ۱۰٪ شانس
                          </span>
                        </div>
                      </motion.div>
                    )}

                    {/* فازهای نبرد — تایم‌لاین */}
                    {rep?.phases?.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ delay: 0.9 }}
                        className="mb-8"
                      >
                        <div className="mb-6 flex items-center gap-3">
                          <span className="text-3xl">⏱</span>
                          <p className="font-display text-lg uppercase tracking-[0.4em] text-cyan-300">فازهای نبرد</p>
                        </div>

                        <div className="relative space-y-4">
                          {/* خط تایم‌لاین */}
                          <div className="absolute left-8 top-0 bottom-0 w-1 bg-gradient-to-b from-red-400/60 via-amber-400/60 to-cyan-400/60" />

                          {rep.phases.map((ph, i) => (
                            <motion.div
                              key={i}
                              initial={{ opacity: 0, x: -30 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ delay: 1 + i * 0.2 }}
                              className="relative flex gap-6"
                            >
                              {/* نقطه تایم‌لاین */}
                              <div className={cn(
                                'relative z-10 flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-2 font-display text-lg font-black',
                                CLIP_SM,
                                ph.winner === 'att'
                                  ? 'border-red-400/80 bg-red-400/30 text-red-300 shadow-[0_0_30px_rgba(239,68,68,0.7)]'
                                  : ph.winner === 'def'
                                  ? 'border-cyan-400/80 bg-cyan-400/30 text-cyan-300 shadow-[0_0_30px_rgba(34,211,238,0.7)]'
                                  : 'border-slate-400/50 bg-white/15 text-slate-400'
                              )}>
                                {toFa(i + 1)}
                              </div>

                              {/* کارت فاز */}
                              <div className={cn('flex-1 border border-white/15 bg-gradient-to-br from-white/[0.08] to-transparent p-5', CLIP_SM)}>
                                <div className="mb-3 flex items-center justify-between">
                                  <p className="font-display text-sm font-black text-white">{ph.name}</p>
                                  <span className={cn(
                                    'border px-3 py-1 text-xs font-black',
                                    CLIP_SM,
                                    ph.winner === 'att'
                                      ? 'border-red-400/60 bg-red-400/15 text-red-300'
                                      : ph.winner === 'def'
                                      ? 'border-cyan-400/60 bg-cyan-400/15 text-cyan-300'
                                      : 'border-slate-400/50 bg-white/[0.08] text-slate-400'
                                  )}>
                                    {ph.winner === 'att' ? '🔴 برتری مهاجم' : ph.winner === 'def' ? '🔵 برتری مدافع' : '⚖️ مساوی'}
                                  </span>
                                </div>
                                {ph.att && (
                                  <p className="mb-2 text-sm leading-6 text-red-200/90">
                                    <span className="mr-2 font-bold">🔴</span> {ph.att}
                                  </p>
                                )}
                                {ph.def && (
                                  <p className="text-sm leading-6 text-cyan-200/90">
                                    <span className="mr-2 font-bold">🔵</span> {ph.def}
                                  </p>
                                )}
                              </div>
                            </motion.div>
                          ))}
                        </div>
                      </motion.div>
                    )}

                    {/* نقطه عطف و MVP */}
                    {(rep?.turning || rep?.mvp) && (
                      <motion.div
                        initial={{ opacity: 0, y: 30 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 1.3 }}
                        className="mb-8 grid gap-4 md:grid-cols-2"
                      >
                        {rep.turning && (
                          <div className={cn('relative border-2 border-amber-400/50 bg-gradient-to-br from-amber-400/15 to-orange-400/10 p-6', CLIP_SM)}>
                            <div className="absolute -top-3 -left-3 text-4xl" style={{ filter: 'drop-shadow(0 0 20px rgba(251,191,36,0.8))' }}>🌀</div>
                            <p className="mb-3 font-display text-xs font-black uppercase tracking-widest text-amber-300">نقطه عطف نبرد</p>
                            <p className="text-sm leading-7 text-slate-200">{rep.turning}</p>
                          </div>
                        )}
                        {rep.mvp && (
                          <div className={cn('relative border-2 border-fuchsia-400/50 bg-gradient-to-br from-fuchsia-400/15 to-purple-400/10 p-6', CLIP_SM)}>
                            <div className="absolute -top-3 -left-3 text-4xl" style={{ filter: 'drop-shadow(0 0 20px rgba(217,70,239,0.8))' }}>🌟</div>
                            <p className="mb-3 font-display text-xs font-black uppercase tracking-widest text-fuchsia-300">ستارهٔ میدان</p>
                            <p className="text-sm leading-7 text-slate-200">{rep.mvp}</p>
                          </div>
                        )}
                      </motion.div>
                    )}

                    {/* تلفات */}
                    {rep?.casualties && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ delay: 1.4 }}
                        className="mb-8 grid grid-cols-2 gap-4"
                      >
                        <div className={cn('relative border border-red-400/40 bg-gradient-to-br from-red-400/15 to-transparent p-6 text-center', CLIP_SM)}>
                          <div className="mb-2 text-4xl">💀</div>
                          <p className="text-xs font-bold text-slate-500">تلفات مهاجم</p>
                          <p className="mt-2 font-display text-xl font-black text-red-300">{rep.casualties.att}</p>
                        </div>
                        <div className={cn('relative border border-cyan-400/40 bg-gradient-to-br from-cyan-400/15 to-transparent p-6 text-center', CLIP_SM)}>
                          <div className="mb-2 text-4xl">🩸</div>
                          <p className="text-xs font-bold text-slate-500">تلفات مدافع</p>
                          <p className="mt-2 font-display text-xl font-black text-cyan-300">{rep.casualties.def}</p>
                        </div>
                      </motion.div>
                    )}

                    {/* نقاط قوت و ضعف — تا رسیدن دیدِ اختصاصی این طرف از AI خالی/محلی نمایش داده نمی‌شود */}
                    {mine && rep && !aiPerspectivePending && (
                      <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ delay: 1.5 }}
                        className="mb-8 grid gap-4 md:grid-cols-2"
                      >
                        <div className={cn('border border-emerald-400/40 bg-gradient-to-br from-emerald-400/15 to-transparent p-6', CLIP_SM)}>
                          <p className="mb-4 flex items-center gap-2 font-display text-xs font-black uppercase tracking-widest text-emerald-300">
                            <span className="text-2xl">💪</span> نقاط قوت تو
                          </p>
                          <div className="space-y-2">
                            {(rep.myStrengths || []).map((s, i) => (
                              <motion.div
                                key={i}
                                initial={{ opacity: 0, x: -20 }}
                                animate={{ opacity: 1, x: 0 }}
                                transition={{ delay: 1.6 + i * 0.1 }}
                                className="flex items-start gap-3 text-sm leading-6 text-slate-300"
                              >
                                <span className="mt-1 text-emerald-400">✓</span>
                                <span>{s}</span>
                              </motion.div>
                            ))}
                          </div>
                        </div>
                        <div className={cn('border border-red-400/40 bg-gradient-to-br from-red-400/15 to-transparent p-6', CLIP_SM)}>
                          <p className="mb-4 flex items-center gap-2 font-display text-xs font-black uppercase tracking-widest text-red-300">
                            <span className="text-2xl">🩸</span> نقاط ضعف تو
                          </p>
                          <div className="space-y-2">
                            {(rep.myWeaknesses || []).map((s, i) => (
                              <motion.div
                                key={i}
                                initial={{ opacity: 0, x: -20 }}
                                animate={{ opacity: 1, x: 0 }}
                                transition={{ delay: 1.6 + i * 0.1 }}
                                className="flex items-start gap-3 text-sm leading-6 text-slate-300"
                              >
                                <span className="mt-1 text-red-400">✗</span>
                                <span>{s}</span>
                              </motion.div>
                            ))}
                          </div>
                        </div>
                      </motion.div>
                    )}

                    {/* روایت کامل */}
                    {mine && aA && aD && (
                      <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ delay: 1.7 }}
                        className="mb-8 space-y-4"
                      >
                        <div className={cn('border border-white/15 bg-gradient-to-br from-white/[0.08] to-transparent p-6', CLIP_SM)}>
                          <p className="mb-3 flex items-center gap-2 font-display text-xs font-black uppercase tracking-widest text-slate-400">
                            <span className="text-2xl">📜</span> روایت کامل عملکرد تو
                          </p>
                          <p className="text-sm leading-7 text-slate-200">
                            {mine === 'att' ? (rep?.attSummary || aA.summary) : (rep?.defSummary || aD.summary)}
                          </p>
                        </div>
                        <div className={cn('border border-white/15 bg-gradient-to-br from-white/[0.08] to-transparent p-6', CLIP_SM)}>
                          <p className="mb-3 flex items-center gap-2 font-display text-xs font-black uppercase tracking-widest text-slate-400">
                            <span className="text-2xl">👁</span> روایت کامل عملکرد حریف
                          </p>
                          <p className="text-sm leading-7 text-slate-200">
                            {mine === 'att' ? (rep?.defSummary || aD.summary) : (rep?.attSummary || aA.summary)}
                          </p>
                        </div>
                      </motion.div>
                    )}

                    {/* درس‌های ستاد */}
                    {rep?.lessons?.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, y: 30 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 1.8 }}
                        className={cn('mb-8 border-2 border-cyan-400/40 bg-gradient-to-br from-cyan-400/15 to-blue-400/10 p-6', CLIP_SM)}
                      >
                        <p className="mb-4 flex items-center gap-3 font-display text-sm font-black uppercase tracking-widest text-cyan-300">
                          <span className="text-3xl">🎓</span> درس‌های ستاد برای نبرد بعدی
                        </p>
                        <div className="space-y-3">
                          {rep.lessons.map((l, i) => (
                            <motion.div
                              key={i}
                              initial={{ opacity: 0, x: -20 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ delay: 1.9 + i * 0.1 }}
                              className="flex items-start gap-4 border-b border-white/10 pb-3 last:border-0"
                            >
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-cyan-400/25 font-display text-sm font-black text-cyan-300">
                                {toFa(i + 1)}
                              </span>
                              <p className="text-sm leading-6 text-slate-300">{l}</p>
                            </motion.div>
                          ))}
                        </div>
                      </motion.div>
                    )}

                    {/* قفل برای غیر شرکت‌کنندگان */}
                    {!mine && (
                      <div className={cn('mb-8 border border-white/15 bg-white/10 p-6 text-center', CLIP_SM)}>
                        <span className="text-4xl">🔒</span>
                        <p className="mt-3 text-sm text-slate-500">تحلیل کامل فقط در اختیار دو کشور نبرد است.</p>
                      </div>
                    )}

                    {/* دکمه بستن */}
                    <motion.button
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: 2 }}
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.95 }}
                      onClick={() => setAnalysis(null)}
                      className={cn(
                        'w-full border-2 border-white/25 bg-gradient-to-r from-white/10 to-white/5 py-4 font-display text-sm font-black uppercase tracking-[0.4em] text-slate-300 transition-all hover:border-cyan-400/60 hover:from-cyan-400/15 hover:to-cyan-400/5 hover:text-cyan-300',
                        CLIP_SM
                      )}
                    >
                      بستن گزارش
                    </motion.button>
                  </>
                );
              })()}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}