/* ═══════════════════════════════════════════════════════════════
   NEXUS ARENA — کلاینت شبیه‌ساز کشور (سمت مرورگر)
   • همهٔ قوانین در توابع SECURITY DEFINER دیتابیس (supabase/12) اجرا می‌شوند.
   • این فایل فقط میان‌بر فراخوانی RPC، برچسب‌های فارسی و نگاشت اعلان‌هاست.
   • هیچ کلید یا توکنی اینجا نیست؛ /api/sim-ai با نشست خود کاربر صدا زده می‌شود.
   ═══════════════════════════════════════════════════════════════ */
import { supabase } from './supabase';
import { notifyEvent } from './notify';

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
export const faNum = (n) => String(n ?? 0).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
export const fmt = (n) => {
  const x = Number(n);
  if (!Number.isFinite(x)) return '—';
  return faNum(Math.round(x).toLocaleString('en-US')).replace(/,/g, '٬');
};
export const pct = (n) => `${faNum(Math.round(Number(n) || 0))}٪`;
export const num1 = (n) => {
  const x = Number(n);
  if (!Number.isFinite(x)) return '—';
  return faNum(x.toFixed(1));
};
export const dateFa = (value, withTime = true) => {
  if (!value) return '—';
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return '—';
  try {
    return d.toLocaleString('fa-IR', withTime
      ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
      : { year: 'numeric', month: 'long', day: 'numeric' });
  } catch { return '—'; }
};
export const remainFa = (until, now = Date.now()) => {
  const diff = new Date(until).getTime() - now;
  if (!Number.isFinite(diff) || diff <= 0) return 'پایان‌یافته';
  const s = Math.floor(diff / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return h > 0 ? `${faNum(h)}س ${faNum(m)}د` : `${faNum(m)}د ${faNum(ss)}ث`;
};

/* ─────────── برچسب‌ها و ثابت‌های بازی (هم‌خوان با SQL) ─────────── */
export const BUILDINGS = [
  { kind: 'factory', label: 'کارخانه', icon: '🏭', cost: 1200, desc: 'کاهش بیکاری (۱٫۳٪ هر سطح) و رشد تولید ناخالص داخلی' },
  { kind: 'hospital', label: 'بیمارستان', icon: '🏥', cost: 1800, desc: 'افزایش شاخص سلامت (+۹ هر سطح) و رضایت عمومی' },
  { kind: 'power_plant', label: 'نیروگاه', icon: '⚡', cost: 2200, desc: 'افزایش امنیت انرژی (+۱۳ هر سطح) و کاهش تورم' },
  { kind: 'infrastructure', label: 'زیرساخت', icon: '🛣️', cost: 1500, desc: 'کاهش بیکاری، رشد اقتصاد و کاهش ریسک سیل' },
  { kind: 'farm', label: 'مزرعه', icon: '🌾', cost: 900, desc: 'افزایش امنیت غذایی (+۹ هر سطح) و جلوگیری از قحطی' },
  { kind: 'housing', label: 'مسکن', icon: '🏘️', cost: 1000, desc: 'بهبود شاخص مسکن و زیرساخت شهری' },
  { kind: 'school', label: 'مدرسه', icon: '🏫', cost: 1100, desc: 'افزایش شاخص آموزش (+۹ هر سطح) و کاهش بیکاری' },
];
export const BUILDING_MAP = Object.fromEntries(BUILDINGS.map((b) => [b.kind, b]));
export const upgradeCost = (kind, level) => Math.round((BUILDING_MAP[kind]?.cost || 1000) * Math.max(1, Number(level) || 1) * 1.35);

export const SEVERITY_LABEL = { minor: 'خفیف', moderate: 'متوسط', severe: 'شدید', catastrophic: 'فاجعه‌بار' };
export const SEVERITY_COLOR = {
  minor: 'border-slate-400/30 bg-slate-400/10 text-slate-300',
  moderate: 'border-amber-400/40 bg-amber-400/10 text-amber-300',
  severe: 'border-orange-400/40 bg-orange-400/10 text-orange-300',
  catastrophic: 'border-red-400/50 bg-red-400/10 text-red-300',
};
export const EVENT_META = {
  earthquake: { icon: '🌋', label: 'زمین‌لرزه' },
  flood: { icon: '🌊', label: 'سیل' },
  drought: { icon: '🏜️', label: 'خشکسالی' },
  fire: { icon: '🔥', label: 'آتش‌سوزی' },
  famine: { icon: '🍞', label: 'قحطی' },
  epidemic: { icon: '🦠', label: 'همه‌گیری' },
  economic_crisis: { icon: '📉', label: 'بحران اقتصادی' },
  energy_crisis: { icon: '🔌', label: 'بحران انرژی' },
  riot: { icon: '🚨', label: 'شورش' },
  protest: { icon: '📢', label: 'اعتراض' },
  coup: { icon: '🎖️', label: 'کودتا' },
  government_collapse: { icon: '🏚️', label: 'سقوط دولت' },
  election_result: { icon: '🗳️', label: 'نتیجهٔ انتخابات' },
  government_change: { icon: '🏛️', label: 'تغییر دولت' },
  economic_boom: { icon: '🚀', label: 'رونق اقتصادی' },
  tech_breakthrough: { icon: '💡', label: 'پیشرفت فناوری' },
  tourist_boom: { icon: '🧳', label: 'رونق گردشگری' },
  random: { icon: '🎲', label: 'رویداد تصادفی' },
};
export const GOV_STATUS = {
  stable: { label: 'دولت باثبات', cls: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' },
  protest: { label: 'اعتراضات سراسری', cls: 'border-amber-400/50 bg-amber-400/10 text-amber-300' },
  riot: { label: 'شورش و ناآرامی', cls: 'border-red-400/50 bg-red-400/10 text-red-300' },
};

export const TREATY_KINDS = {
  peace: { label: 'پیمان صلح', icon: '🕊️', desc: 'کاهش تنش و بهبود ثبات و رضایت عمومی' },
  trade: { label: 'پیمان تجارت', icon: '📦', desc: 'تقویت اقتصاد، امنیت غذایی و رضایت' },
  alliance: { label: 'پیمان اتحاد', icon: '🤝', desc: 'همکاری راهبردی و کاهش تهدید خارجی' },
  non_aggression: { label: 'عدم‌تجاوز', icon: '✍️', desc: 'تعهد به عدم حمله و کاهش تنش' },
};

export const MOTION_TYPES = {
  aid: { label: 'کمک مالی اضطراری', icon: '💝', desc: 'کمک از بودجهٔ کشورهای موافق (حداکثر ۵٪ و سقف ۱۵۰) + صندوق جهانی' },
  sanction: { label: 'تحریم اقتصادی', icon: '🥶', desc: 'تحریم ۲۴ساعته: فروش ×۰٫۷۵، خرید ×۱٫۱۵ و جریمهٔ رضایت/اقتصاد' },
  ceasefire: { label: 'آتش‌بس فوری', icon: '🕊️', desc: 'پایان همهٔ نبردهای فعال کشور هدف' },
  condemn: { label: 'محکومیت رسمی', icon: '⚖️', desc: 'کاهش محبوبیت و رضایت و جریمهٔ بودجه‌ای هدف' },
  recognition: { label: 'به‌رسمیت شناختن دولت', icon: '🎖️', desc: 'افزایش رضایت، محبوبیت و ثبات هدف' },
  peacekeeping: { label: 'نیروهای حافظ صلح', icon: '🛡️', desc: 'افزایش شدید ثبات و کاهش ناآرامی در هدف' },
};
export const MOTION_STATUS = {
  voting: { label: 'در حال رأی‌گیری', cls: 'border-blue-400/40 bg-blue-400/10 text-blue-300' },
  passed: { label: 'تصویب شد', cls: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' },
  rejected: { label: 'رد شد', cls: 'border-red-400/40 bg-red-400/10 text-red-300' },
  withdrawn: { label: 'پس گرفته شد', cls: 'border-white/15 bg-white/5 text-slate-400' },
};

export const NEWS_CATEGORIES = [
  { id: 'world', label: 'جهان', icon: '🌍' },
  { id: 'politics', label: 'سیاست', icon: '🏛️' },
  { id: 'economy', label: 'اقتصاد', icon: '📈' },
  { id: 'war', label: 'جنگ', icon: '⚔️' },
  { id: 'disaster', label: 'بلایای طبیعی', icon: '🌪️' },
  { id: 'un', label: 'سازمان ملل', icon: '🕊️' },
  { id: 'diplomacy', label: 'دیپلماسی', icon: '🤝' },
  { id: 'society', label: 'جامعه', icon: '👥' },
  { id: 'election', label: 'انتخابات', icon: '🗳️' },
  { id: 'sports', label: 'ورزش', icon: '🏆' },
];
export const NEWS_CAT = Object.fromEntries(NEWS_CATEGORIES.map((c) => [c.id, c]));
export const AI_NEWS_CATS = NEWS_CATEGORIES.filter((c) => c.id !== 'un');
export const NEWS_SOURCE = {
  auto: { label: 'خودکار', cls: 'border-cyan-400/30 bg-cyan-400/10 text-cyan-300' },
  admin: { label: 'ادمین', cls: 'border-fuchsia-400/30 bg-fuchsia-400/10 text-fuchsia-300' },
  ai: { label: 'هوش مصنوعی', cls: 'border-amber-400/30 bg-amber-400/10 text-amber-300' },
  un: { label: 'سازمان ملل', cls: 'border-blue-400/30 bg-blue-400/10 text-blue-300' },
};

export const ACTION_LABEL = {
  policy_update: 'به‌روزرسانی سیاست‌ها',
  collect_taxes: 'جمع‌آوری مالیات',
  fund_budget: 'تزریق بودجه',
  build: 'ساخت تأسیسات',
  upgrade_building: 'ارتقای تأسیسات',
  speech: 'سخنرانی رهبر',
  election_start: 'آغاز انتخابات',
  election_vote: 'رأی در انتخابات',
  election_close: 'پایان انتخابات',
  treaty_propose: 'پیشنهاد پیمان',
  treaty_accept: 'امضای پیمان',
  treaty_reject: 'رد پیمان',
  treaty_cancel: 'لغو پیمان',
  un_propose: 'ثبت قطعنامه',
  un_vote: 'رأی در شورای امنیت',
  un_withdraw: 'پس گرفتن قطعنامه',
};

export const ADMIN_EVENT_TYPES = Object.keys(EVENT_META);
export const SEVERITIES = ['minor', 'moderate', 'severe', 'catastrophic'];

/* گزینه‌های اعلان کانال: ۸ دسته و ۲۰ رویداد (هم‌خوان با sim_notify_settings) */
export const NOTIFY_CATEGORIES = [
  { key: 'war_enabled', label: 'جنگ‌ها', icon: '⚔️' },
  { key: 'diplomacy_enabled', label: 'دیپلماسی', icon: '🤝' },
  { key: 'un_enabled', label: 'سازمان ملل', icon: '🕊️' },
  { key: 'economy_enabled', label: 'اقتصاد', icon: '📉' },
  { key: 'disaster_enabled', label: 'بلایای طبیعی', icon: '🌪️' },
  { key: 'politics_enabled', label: 'سیاست و جامعه', icon: '🏛️' },
  { key: 'season_enabled', label: 'سیزن', icon: '📅' },
  { key: 'admin_enabled', label: 'ادمین و بیانیه', icon: '📢' },
];
export const NOTIFY_EVENTS = [
  { type: 'war_finished', label: 'پایان نبرد', cat: 'war_enabled', icon: '🏁' },
  { type: 'war_started', label: 'اعلام جنگ', cat: 'war_enabled', icon: '⚔️' },
  { type: 'alliance_war_started', label: 'جنگ اتحادها', cat: 'war_enabled', icon: '🛡️' },
  { type: 'coord_war_started', label: 'جنگ مختصاتی', cat: 'war_enabled', icon: '🎯' },
  { type: 'alliance_created', label: 'اتحاد جدید', cat: 'diplomacy_enabled', icon: '🤝' },
  { type: 'peace_deal', label: 'پیمان صلح/تجارت/اتحاد', cat: 'diplomacy_enabled', icon: '🕊️' },
  { type: 'public_transfer', label: 'انتقال عمومی منابع/تجهیزات', cat: 'diplomacy_enabled', icon: '📦' },
  { type: 'resolution_passed', label: 'قطعنامهٔ تصویب‌شده', cat: 'un_enabled', icon: '🏛️' },
  { type: 'un_news', label: 'اخبار سازمان ملل', cat: 'un_enabled', icon: '📰' },
  { type: 'economic_crisis', label: 'بحران اقتصادی', cat: 'economy_enabled', icon: '📉' },
  { type: 'natural_disaster', label: 'بلایای طبیعی', cat: 'disaster_enabled', icon: '🌪️' },
  { type: 'riot', label: 'شورش', cat: 'politics_enabled', icon: '🚨' },
  { type: 'government_change', label: 'تغییر دولت/انتخابات', cat: 'politics_enabled', icon: '🗳️' },
  { type: 'season_opened', label: 'آغاز سیزن', cat: 'season_enabled', icon: '▶️' },
  { type: 'season_closed', label: 'بسته‌شدن ثبت‌نام', cat: 'season_enabled', icon: '⏸️' },
  { type: 'season_ended', label: 'پایان سیزن', cat: 'season_enabled', icon: '🏁' },
  { type: 'admin_announcement', label: 'اعلامیهٔ ادمین', cat: 'admin_enabled', icon: '📢' },
  { type: 'urgent_announcement', label: 'اعلان بسیار فوری (همیشه فعال)', cat: 'admin_enabled', icon: '🚨' },
  { type: 'statement_created', label: 'بیانیهٔ جدید', cat: 'admin_enabled', icon: '📜' },
  { type: 'country_claimed', label: 'انتخاب کشور', cat: 'admin_enabled', icon: '🚩' },
];

/* ─────────── فراخوانی امن RPC ─────────── */
const MISSING_RE = /does not exist|schema cache|Could not find the function|PGRST202|42883|relation .* does not exist/i;
export function simErrorText(error) {
  const msg = String(error?.message || error || '');
  if (MISSING_RE.test(msg)) return 'شبیه‌ساز کشور هنوز در دیتابیس نصب نشده است (فایل supabase/12_country_simulator.sql را اجرا کن).';
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'ارتباط با سرور برقرار نشد؛ اتصال شبکه را بررسی کن.';
  return msg || 'خطای نامشخص';
}

export async function simRpc(fn, args = {}) {
  try {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) return { ok: false, error: simErrorText(error), raw: error };
    if (data && typeof data === 'object' && !Array.isArray(data) && data.ok === false) {
      return { ok: false, error: data.error || 'عملیات ناموفق بود', data };
    }
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: simErrorText(e) };
  }
}

const AI_ERRORS = {
  ai_unavailable: 'سرویس هوش مصنوعی روی سرور تنظیم نشده است.',
  auth_required: 'برای استفاده از مشاور ابتدا وارد حساب شو.',
  auth_invalid: 'نشست تو منقضی شده؛ دوباره وارد شو.',
  season_inactive: 'سیزن فعال نیست؛ این امکان فقط در سیزن فعال در دسترس است.',
  rate_limited: 'تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کن.',
  cooldown: 'کمی صبر کن و دوباره تلاش کن.',
  invalid_category: 'دستهٔ خبر نامعتبر است.',
  world_unavailable: 'دادهٔ جهان در دسترس نیست؛ کمی بعد دوباره تلاش کن.',
  sim_unavailable: 'شبیه‌ساز کشور هنوز در دیتابیس نصب نشده است.',
  publish_failed: 'انتشار خبر ممکن نشد.',
  invalid_action: 'درخواست نامعتبر است.',
};
export function simAiErrorText(data, status) {
  const code = String(data?.error || '');
  if (code === 'publish_failed' && data?.message) return data.message;
  if (code === 'cooldown' || code === 'rate_limited') {
    const sec = Number(data?.retryAfter) || 0;
    const base = AI_ERRORS[code] || 'کمی بعد دوباره تلاش کن.';
    return sec > 0 ? `${base} (${faNum(sec)} ثانیه)` : base;
  }
  return AI_ERRORS[code] || data?.message || `خطای سرور (${status || '؟'})`;
}

/**
 * فراخوانی /api/sim-ai با توکن نشست کاربر (کلید AI فقط روی سرور است).
 * @param {'advisor'|'un_sg'|'news'} action
 * @param {object} payload
 */
export async function simAi(action, payload = {}) {
  try {
    let token = '';
    try {
      const { data } = await supabase.auth.getSession();
      token = data?.session?.access_token || '';
    } catch { /* ignore */ }
    if (!token) return { ok: false, error: AI_ERRORS.auth_required };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 55000);
    let resp;
    try {
      resp = await fetch('/api/sim-ai', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ action, ...payload }),
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    const ct = resp.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return { ok: false, error: 'سرویس هوش مصنوعی در این استقرار فعال نیست.' };
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) return { ok: false, error: simAiErrorText(data, resp.status), code: data?.error };
    return { ok: true, ...data };
  } catch (e) {
    return { ok: false, error: e?.name === 'AbortError' ? 'پاسخ مشاور دیر آمد؛ دوباره تلاش کن.' : 'ارتباط با سرور برقرار نشد.' };
  }
}

/* ─────────── نگاشت رویدادهای شبیه‌ساز به اعلان کانال ─────────── */
const DISASTER_TYPES = new Set(['earthquake', 'flood', 'drought', 'fire', 'famine', 'epidemic']);
export function simEventNotifyType(eventType) {
  const t = String(eventType || '');
  if (DISASTER_TYPES.has(t)) return 'natural_disaster';
  if (t === 'economic_crisis') return 'economic_crisis';
  if (t === 'riot') return 'riot';
  if (['coup', 'government_collapse', 'government_change', 'election_result'].includes(t)) return 'government_change';
  return null;
}

/** ارسال fire-and-forget اعلان برای رویدادهای تازهٔ تیک (ضدتکرار سمت سرور و کلاینت). */
export function notifySimEvents(events) {
  if (!Array.isArray(events) || !events.length) return;
  for (const ev of events) {
    if (!ev?.id) continue;
    const type = simEventNotifyType(ev.event_type);
    if (!type) continue;
    try { notifyEvent(type, ev.id); } catch { /* هرگز UI را بلاک نمی‌کند */ }
  }
}

/** برآورد درآمد/هزینهٔ روزانه با همان فرمول‌های موتور SQL (فقط برای نمایش). */
export function estimateBudget(state) {
  const s = state || {};
  const gdp = Math.max(500, Number(s.gdp) || 1000);
  const tax = Number(s.tax_rate) || 0;
  const sat = Number(s.public_satisfaction) || 0;
  const spSum = (Number(s.spend_health) || 0) + (Number(s.spend_education) || 0)
    + (Number(s.spend_infra) || 0) + (Number(s.spend_military) || 0);
  const revenue = Math.round(gdp * (tax / 100) * 0.32 * (0.75 + sat / 400));
  const expense = Math.round(gdp * (spSum / 100) * 0.22);
  return { revenue, expense, balance: revenue - expense, spSum };
}
