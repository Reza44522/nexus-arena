/* ═══════════════════════════════════════════════════════════════
   NEXUS ARENA — هستهٔ سمت سرور اطلاع‌رسانی خودکار به کانال‌ها
   کانال اصلی: روبیکا (WorldWar339) — تلگرام اختیاری (WorldWar333)

   این فایل فقط در سرور اجرا می‌شود:
     • Vercel Serverless Function → api/notify.js
     • میان‌افزار توسعهٔ Vite → vite.config.js

   امنیت:
     • توکن‌ها فقط از process.env خوانده می‌شوند و هرگز به کلاینت نمی‌روند.
     • کلاینت فقط «نوع رویداد + شناسه» می‌فرستد؛ متن پیام و برنده/بازنده
       از دیتابیس Supabase (با توکن کاربر) خوانده می‌شود.
     • هر رویداد با کلید یکتا یک‌بار به هر کانال ارسال می‌شود.
   ═══════════════════════════════════════════════════════════════ */

const MAX_BODY_BYTES = 8 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEASON_ID_RE = /^[0-9A-Za-z:._+-]{1,80}$/;
const ROW_EVENTS = new Set([
  'war_finished', 'alliance_created', 'statement_created', 'country_claimed',
  'war_started', 'alliance_war_started', 'coord_war_started', 'admin_announcement',
  'peace_deal', 'resolution_passed', 'economic_crisis', 'natural_disaster',
  'riot', 'government_change', 'un_news',
  'urgent_announcement', 'public_transfer',
]);
const SEASON_EVENTS = new Set(['season_opened', 'season_closed', 'season_ended']);
const EVENTS = new Set([...ROW_EVENTS, ...SEASON_EVENTS]);
const DEFAULT_TELEGRAM_CHAT = '@WorldWar333';
const DEFAULT_TELEGRAM_BASE = 'https://api.telegram.org';
const DEFAULT_RUBIKA_BASE = 'https://botapi.rubika.ir/v3';
const EVENT_MAX_AGE_MS = 60 * 60 * 1000; // فقط رویدادهای تازه (۱ ساعت) اعلام می‌شوند
const DB_TIMEOUT_MS = 6000;
const MEMORY_TTL_MS = 24 * 60 * 60 * 1000;
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

const faNum = (n) => String(n).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
const clampInt = (n, a, b) => Math.max(a, Math.min(b, Math.round(Number(n) || 0)));

function formatJalali(value) {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Tehran',
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

function formatDurationFa(seconds) {
  const s = clampInt(seconds ?? 2592000, 60, 315360000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const parts = [];
  if (d) parts.push(`${faNum(d)} روز`);
  if (h) parts.push(`${faNum(h)} ساعت`);
  if (m) parts.push(`${faNum(m)} دقیقه`);
  return parts.join(' و ') || '۱ دقیقه';
}

/* updated_at می‌تواند ISO یا epoch (ثانیه/میلی‌ثانیه) باشد. */
function parseMoment(value) {
  const s = String(value ?? '').trim();
  if (!s) return NaN;
  if (/^\d{10,16}$/.test(s)) {
    const n = Number(s);
    return s.length <= 11 ? n * 1000 : n;
  }
  const t = new Date(s).getTime();
  return Number.isFinite(t) ? t : NaN;
}

function httpError(status, code) {
  const err = new Error(code);
  err.status = status;
  err.code = code;
  return err;
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  try {
    // روی Vercel بدنهٔ JSON ممکن است پیش از رسیدن به تابع پردازش شده باشد.
    const pre = req.body;
    if (pre !== undefined && pre !== null) {
      if (typeof pre === 'object' && !Buffer.isBuffer(pre)) return pre;
      const s = Buffer.isBuffer(pre) ? pre.toString('utf8') : String(pre);
      if (s.length > MAX_BODY_BYTES) throw httpError(413, 'payload_too_large');
      try { return JSON.parse(s); } catch { throw httpError(400, 'invalid_json'); }
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > MAX_BODY_BYTES) throw httpError(413, 'payload_too_large');
      chunks.push(buf);
    }
    const text = Buffer.concat(chunks).toString('utf8').trim();
    if (!text) throw httpError(400, 'empty_body');
    try { return JSON.parse(text); } catch { throw httpError(400, 'invalid_json'); }
  } catch (e) {
    if (e?.status === 400 || e?.status === 413) throw e;
    // هر خطای خواندن/پردازش بدنه (مثلاً بدنهٔ JSON نامعتبر روی Vercel که
    // پیش از رسیدن به تابع مصرف شده) یک درخواست نامعتبر است، نه خطای سرور.
    throw httpError(400, 'invalid_json');
  }
}

function cleanText(v, max) {
  return String(v ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function cleanMultiline(v, max) {
  return String(v ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

/* ─────────── تنظیمات کانال‌ها (فقط سرور) ─────────── */
export function getNotifyConfig(env = process.env) {
  const telegramToken = String(env.TELEGRAM_BOT_TOKEN || env.TELEGRAM_BOT_API_TOKEN || '').trim();
  const telegramChat = String(env.TELEGRAM_CHANNEL_ID || env.TELEGRAM_CHAT_ID || DEFAULT_TELEGRAM_CHAT).trim() || DEFAULT_TELEGRAM_CHAT;
  const rubikaToken = String(env.RUBIKA_BOT_TOKEN || env.RUBIKA_API_TOKEN || '').trim();
  const rubikaChat = String(env.RUBIKA_CHAT_ID || env.RUBIKA_CHANNEL_ID || '').trim();
  const telegramBase = String(env.TELEGRAM_API_BASE || DEFAULT_TELEGRAM_BASE).trim().replace(/\/+$/, '');
  const rubikaBase = String(env.RUBIKA_API_BASE || DEFAULT_RUBIKA_BASE).trim().replace(/\/+$/, '');
  const timeoutMs = clampInt(Number(env.NOTIFY_TIMEOUT_MS) || 8000, 2000, 20000);
  return {
    telegramToken, telegramChat, rubikaToken, rubikaChat, telegramBase, rubikaBase, timeoutMs,
    telegramEnabled: Boolean(telegramToken && telegramChat),
    rubikaEnabled: Boolean(rubikaToken && rubikaChat),
  };
}

function getSupabaseConfig(env = process.env) {
  return {
    url: String(env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, ''),
    anonKey: String(env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim(),
    serviceKey: String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY || '').trim(),
  };
}

function restHeaders(sb, token) {
  if (sb.serviceKey) {
    return { apikey: sb.serviceKey, authorization: `Bearer ${sb.serviceKey}`, accept: 'application/json' };
  }
  return { apikey: sb.anonKey, authorization: `Bearer ${token}`, accept: 'application/json' };
}

async function restGet(sb, token, path) {
  try {
    const r = await fetch(`${sb.url}/rest/v1/${path}`, {
      headers: restHeaders(sb, token),
      signal: AbortSignal.timeout(DB_TIMEOUT_MS),
    });
    if (!r.ok) return { ok: false, status: 503, error: 'db_unavailable', rows: [] };
    const rows = await r.json().catch(() => null);
    return { ok: true, rows: Array.isArray(rows) ? rows : rows ? [rows] : [] };
  } catch {
    return { ok: false, status: 503, error: 'db_unavailable', rows: [] };
  }
}

async function supabaseRpc(sb, token, fn, body) {
  try {
    const r = await fetch(`${sb.url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { ...restHeaders(sb, token), 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(DB_TIMEOUT_MS),
    });
    const text = await r.text().catch(() => '');
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    return { ok: r.ok, status: r.status, data, code: data?.code || null };
  } catch {
    return { ok: false, status: 0, data: null, code: 'network' };
  }
}

async function verifyUser(req, sb) {
  const header = String(req.headers?.authorization || req.headers?.Authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return { ok: false, status: 401, error: 'auth_required' };
  try {
    const r = await fetch(`${sb.url}/auth/v1/user`, {
      headers: { apikey: sb.anonKey || sb.serviceKey, authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(DB_TIMEOUT_MS),
    });
    if (r.status >= 500) return { ok: false, status: 503, error: 'auth_unavailable' };
    if (!r.ok) return { ok: false, status: 401, error: 'auth_invalid' };
    const user = await r.json().catch(() => null);
    if (!user?.id) return { ok: false, status: 401, error: 'auth_invalid' };
    return { ok: true, user, token };
  } catch {
    return { ok: false, status: 503, error: 'auth_unavailable' };
  }
}

/* ─────────── متن پیام‌ها (فارسی، از دادهٔ تأییدشدهٔ دیتابیس) ─────────── */
function isRecent(ts, maxAge = EVENT_MAX_AGE_MS) {
  if (!ts) return true;
  const t = new Date(ts).getTime();
  if (!Number.isFinite(t)) return true;
  return Date.now() - t <= maxAge;
}

const MODE_LABEL = {
  duel: 'نبرد تن‌به‌تن',
  blitz: 'جنگ سریع (بلیتز)',
  tournament: 'جام بزرگ جنگ',
  alliance: 'جنگ اتحادها',
  cold: 'جنگ سرد',
};

function modeLabel(match) {
  const base = MODE_LABEL[String(match?.mode || '')] || 'نبرد جهانی';
  if (match?.mode === 'tournament' && Number(match?.round) > 0) return `${base} — دور ${faNum(match.round)}`;
  return base;
}

const FOOTER = '🌐 NEXUS ARENA | میدان نبرد جهانی';

function countryLabel(c) {
  if (!c) return 'کشور ناشناس';
  return `${c.flag || '🏳️'} ${cleanText(c.name_fa || c.name_en || 'کشور ناشناس', 60)}`;
}

function formatWarMessage(match, countryMap) {
  const att = countryMap.get(match.attacker_country);
  const def = countryMap.get(match.defender_country);
  const winnerDecided = Boolean(match.winner_country)
    && (match.winner_country === match.attacker_country || match.winner_country === match.defender_country);
  const winner = winnerDecided ? countryMap.get(match.winner_country) : null;
  const lines = [
    '⚔️ نبرد به پایان رسید!',
    '',
    `🎖 نوع نبرد: ${modeLabel(match)}`,
    `🔴 مهاجم: ${countryLabel(att)}`,
    `🔵 مدافع: ${countryLabel(def)}`,
    '',
    winnerDecided && winner
      ? `🏆 برندهٔ نبرد: ${countryLabel(winner)}`
      : '🤝 نتیجهٔ نبرد: مساوی — بدون برندهٔ قطعی',
  ];
  const resultText = cleanText(match.public_result, 320);
  if (resultText) lines.push(`📜 اعلام نتیجه: ${resultText}`);
  lines.push('', FOOTER);
  return lines.join('\n');
}

function formatAllianceMessage(alliance, leaderUsername, countryByUser, memberIds) {
  const emblem = cleanText(alliance.emblem, 8) || '🛡️';
  const name = cleanText(alliance.name, 80) || 'اتحاد بی‌نام';
  const leaderCountry = countryByUser.get(alliance.leader_id);
  const leaderName = cleanText(leaderUsername, 40) || 'فرمانده';
  const ordered = [...new Set([alliance.leader_id, ...memberIds].filter(Boolean))];
  const labels = [];
  for (const uid of ordered) {
    const c = countryByUser.get(uid);
    if (!c) continue;
    const label = countryLabel(c);
    if (!labels.includes(label)) labels.push(label);
  }
  const lines = [
    '🤝 اتحاد جدیدی در نکسوس آرنا شکل گرفت!',
    '',
    `🛡️ نام اتحاد: ${emblem} ${name}`,
    `👑 بنیان‌گذار: ${leaderName}${leaderCountry ? ` (${countryLabel(leaderCountry)})` : ''}`,
    `🌍 کشورهای عضو (${faNum(labels.length)}): ${labels.join('، ') || '—'}`,
  ];
  const desc = cleanText(alliance.description, 240);
  if (desc) lines.push(`📝 مرام‌نامه: ${desc}`);
  lines.push('', FOOTER);
  return lines.join('\n');
}

function formatStatementMessage(statement, country, username) {
  const lines = [
    '📜 بیانیهٔ رسمی جدید در نکسوس آرنا',
    '',
    `🏛 کشور: ${countryLabel(country)}`,
    `✍️ صادرکننده: ${cleanText(username, 40) || 'فرمانده'}`,
    `📌 موضوع: ${cleanText(statement.title, 160) || '—'}`,
  ];
  const body = cleanMultiline(statement.body, 620);
  if (body) lines.push('', `«${body}»`);
  lines.push('', FOOTER);
  return lines.join('\n');
}

function formatCountryMessage(country, username) {
  const nameFa = cleanText(country.name_fa, 60) || 'کشور ناشناس';
  const nameEn = cleanText(country.name_en, 60);
  return [
    '🌍 یک کشور در نکسوس آرنا انتخاب شد!',
    '',
    `🏳️ کشور: ${country.flag || '🏳️'} ${nameFa}${nameEn ? ` (${nameEn})` : ''}`,
    `👤 فرمانده: ${cleanText(username, 40) || 'فرمانده'}`,
    '',
    FOOTER,
  ].join('\n');
}

function seasonWindowLines(season) {
  const lines = [];
  if (season?.starts_at) lines.push(`📅 شروع: ${formatJalali(season.starts_at)}`);
  if (season?.ends_at) lines.push(`🏁 پایان: ${formatJalali(season.ends_at)}`);
  lines.push(`⌛ مدت سیزن: ${formatDurationFa(season?.duration_seconds)}`);
  return lines;
}

function formatSeasonOpenedMessage(season) {
  const name = cleanText(season?.season_name, 80) || 'سیزن';
  const waiting = String(season?.status || '') === 'waiting';
  const lines = waiting
    ? ['🗓️ سیزن جدید برنامه‌ریزی شد!', '', `🏷 سیزن: ${name}`]
    : ['🚀 سیزن جدید آغاز شد!', '', `🏷 سیزن: ${name}`];
  lines.push(...seasonWindowLines(season));
  lines.push(
    '',
    waiting
      ? '⏰ سیزن در زمان تعیین‌شده به‌صورت خودکار فعال می‌شود.'
      : '🎮 ورود بازیکنان به نکسوس آرنا آزاد است.',
    '',
    FOOTER,
  );
  return lines.join('\n');
}

function formatSeasonClosedMessage(season) {
  const name = cleanText(season?.season_name, 80) || 'سیزن';
  const msg = cleanMultiline(season?.closed_message, 400) || 'سیزن در حال حاضر غیرفعال است.';
  return [
    '🔒 سیزن موقتاً بسته شد!',
    '',
    `🏷 سیزن: ${name}`,
    `📢 ${msg}`,
    '',
    '⏳ ورود و ثبت‌نام بازیکنان تا بازگشایی مجدد مسدود است.',
    '',
    FOOTER,
  ].join('\n');
}

function formatSeasonEndedMessage(season) {
  const name = cleanText(season?.season_name, 80) || 'سیزن';
  return [
    '🏁 سیزن به پایان رسید!',
    '',
    `🏷 سیزن: ${name}`,
    ...seasonWindowLines(season),
    '',
    FOOTER,
  ].join('\n');
}

function formatWarStartedMessage(match, countryMap) {
  const att = countryMap.get(match.attacker_country);
  const def = countryMap.get(match.defender_country);
  const lines = [
    '⚔️ نبرد جدیدی در نکسوس آرنا آغاز شد!',
    '',
    `🎖 نوع نبرد: ${modeLabel(match)}`,
    `🔴 مهاجم: ${countryLabel(att)}`,
    `🔵 مدافع: ${countryLabel(def)}`,
  ];
  const when = formatJalali(match.scheduled_at || match.created_at);
  if (when !== '—') lines.push(`⏰ زمان: ${when}`);
  lines.push('', FOOTER);
  return lines.join('\n');
}

const ALLIANCE_FORMAT_LABEL = {
  team_duels: 'نبرد تیمی — ۲۴ ساعت',
  blitz: 'جنگ برق‌آسا — ۶ ساعت',
  coord: 'جنگ مختصاتی — ۲۴ ساعت',
};

function allianceLabel(alliance) {
  if (!alliance) return 'اتحاد ناشناس';
  return `${cleanText(alliance.emblem, 8) || '🛡️'} ${cleanText(alliance.name, 80) || 'اتحاد بی‌نام'}`;
}

function formatAllianceWarStartedMessage(war, attacker, defender) {
  const format = ALLIANCE_FORMAT_LABEL[String(war?.format || '')] || 'جنگ اتحادی';
  return [
    '🛡️ جنگ اتحادها آغاز شد!',
    '',
    `⚔️ مهاجم: ${allianceLabel(attacker)}`,
    `🛡️ مدافع: ${allianceLabel(defender)}`,
    `🎯 قالب: ${format}`,
    '',
    FOOTER,
  ].join('\n');
}

function formatCoordWarStartedMessage(battle, countryMap) {
  const att = countryMap.get(battle.attacker_country);
  const def = countryMap.get(battle.defender_country);
  return [
    '🗺️ نبرد مختصاتی جدید آغاز شد!',
    '',
    `🔴 مهاجم: ${countryLabel(att)}`,
    `🔵 مدافع: ${countryLabel(def)}`,
    '',
    '🎯 پایگاه‌های دشمن را شناسایی و نابود کن!',
    '',
    FOOTER,
  ].join('\n');
}

function formatAnnouncementMessage(notification) {
  const title = cleanText(notification?.title, 160) || 'اعلامیهٔ جدید';
  const body = cleanMultiline(notification?.message, 1200);
  const sender = cleanText(notification?.sender_name, 40);
  const lines = ['📢 اعلامیهٔ رسمی NEXUS ARENA', '', `📌 ${title}`];
  if (body) lines.push('', body);
  if (sender) lines.push('', `✍️ ${sender}`);
  lines.push('', FOOTER);
  return lines.join('\n');
}

/* ─────────── اعلان بسیار فوری (سراسری در سایت + هم‌زمان تلگرام/روبیکا) ─────────── */
const URGENT_LEVEL = {
  critical: { icon: '🚨', label: 'بحرانی' },
  warning: { icon: '⚠️', label: 'هشدار مهم' },
  info: { icon: '📣', label: 'اطلاعیهٔ فوری' },
};

function formatUrgentAnnouncementMessage(a) {
  const lv = URGENT_LEVEL[String(a?.level || 'critical')] || URGENT_LEVEL.critical;
  const title = cleanText(a?.title, 160) || 'اعلان فوری';
  const body = cleanMultiline(a?.message, 1800);
  const sender = cleanText(a?.sender_name, 40);
  const lines = [
    `${lv.icon} اعلان بسیار فوری — ${lv.label}`,
    '',
    `📌 ${title}`,
  ];
  if (body) lines.push('', body);
  if (sender) lines.push('', `✍️ ${sender}`);
  if (a?.expires_at) {
    const exp = formatJalali(a.expires_at);
    if (exp !== '—') lines.push(`⏳ اعتبار اعلان تا: ${exp}`);
  }
  lines.push('', '🌐 برای مشاهدهٔ کامل به سایت NEXUS ARENA سر بزن.', '', FOOTER);
  return lines.join('\n');
}

/* ─────────── انتقال عمومی منابع/تجهیزات (رسید همگانی) ─────────── */
const RESOURCE_LABEL_FA = {
  wood: 'چوب', gold: 'طلا', iron: 'آهن', copper: 'مس',
  silver: 'نقره', oil: 'نفت', gas: 'گاز', uranium: 'اورانیوم',
};
const RESOURCE_ICON_FA = {
  wood: '🌲', gold: '🪙', iron: '⚙️', copper: '🟠',
  silver: '🥈', oil: '🛢️', gas: '🔥', uranium: '☢️',
};

function fmtQtyFa(value) {
  const n = Math.round((Number(value) || 0) * 100) / 100;
  try {
    return faNum(n.toLocaleString('en-US', { maximumFractionDigits: 2 }));
  } catch {
    return faNum(n);
  }
}

function formatPublicTransferMessage(t) {
  const isMilitary = String(t?.kind || '') === 'military';
  const kindLabel = isMilitary ? 'تجهیزات نظامی' : 'منابع';
  const itemLabel = cleanText(t?.item_name, 80)
    || (isMilitary ? cleanText(t?.item_key, 60) : (RESOURCE_LABEL_FA[String(t?.item_key || '')] || cleanText(t?.item_key, 60)))
    || 'قلم نامشخص';
  const icon = isMilitary ? '🎖️' : (RESOURCE_ICON_FA[String(t?.item_key || '')] || '📦');
  const fromUser = cleanText(t?.from_username, 40) || 'فرمانده';
  const toUser = cleanText(t?.to_username, 40) || 'فرمانده';
  const isAlliance = String(t?.scope || '') === 'alliance';
  const fromSrc = isAlliance
    ? '🏛 خزانهٔ اتحاد'
    : (t?.from_country ? countryLabel(t.from_country) : '—');
  const toDest = t?.to_country ? countryLabel(t.to_country) : '—';
  const lines = [
    '📦 انتقال عمومی ثبت شد!',
    '',
    `🎖 نوع: ${kindLabel} ${icon}`,
    `🏷 قلم: ${itemLabel}`,
    `📤 فرستنده: ${fromUser} — ${fromSrc}`,
    `📥 گیرنده: ${toUser} — ${toDest}`,
    `📊 مقدار ارسالی: ${fmtQtyFa(t?.qty)}`,
    `💸 کارمزد (${fmtQtyFa(t?.fee_pct)}٪): ${fmtQtyFa(t?.fee_amount)}`,
    `✅ دریافتی گیرنده: ${fmtQtyFa(t?.received)}`,
  ];
  if (isAlliance) lines.push('🏛 منبع انتقال: خزانهٔ اتحاد');
  const note = cleanText(t?.note, 240);
  if (note) lines.push(`📝 یادداشت: ${note}`);
  const when = formatJalali(t?.created_at);
  if (when !== '—') lines.push(`⏰ زمان: ${when}`);
  lines.push('', FOOTER);
  return lines.join('\n');
}

/* ─────────── متن پیام‌های شبیه‌ساز کشور ─────────── */
const TREATY_LABEL = {
  peace: 'صلح',
  trade: 'تجارت',
  alliance: 'اتحاد',
  non_aggression: 'عدم‌تجاوز',
};

const SEVERITY_LABEL = {
  minor: 'خفیف',
  moderate: 'متوسط',
  severe: 'شدید',
  catastrophic: 'فاجعه‌بار',
};

const DISASTER_ICON = {
  earthquake: '🏚️',
  flood: '🌊',
  drought: '🏜️',
  fire: '🔥',
  famine: '🍞',
  epidemic: '🦠',
};

const DISASTER_TYPES = new Set(['earthquake', 'flood', 'drought', 'fire', 'famine', 'epidemic']);
const GOV_CHANGE_TYPES = new Set(['government_change', 'election_result', 'coup', 'government_collapse']);

const MOTION_TYPE_LABEL = {
  aid: 'کمک مالی اضطراری',
  sanction: 'تحریم اقتصادی',
  ceasefire: 'آتش‌بس',
  condemn: 'محکومیت رسمی',
  recognition: 'به‌رسمیت شناختن دولت',
  peacekeeping: 'نیروهای حافظ صلح',
};

function formatPeaceDealMessage(treaty, proposer, target) {
  const kind = String(treaty?.kind || 'peace');
  const label = TREATY_LABEL[kind] || 'دوستی';
  const lines = [
    `🤝 پیمان ${label} امضا شد!`,
    '',
    `🕊 طرفین: ${countryLabel(proposer)} و ${countryLabel(target)}`,
    `📜 نوع پیمان: ${label}`,
  ];
  const note = cleanText(treaty?.terms?.note || treaty?.terms?.description, 240);
  if (note) lines.push(`📝 توضیح: ${note}`);
  const when = formatJalali(treaty?.accepted_at || treaty?.created_at);
  if (when !== '—') lines.push(`📅 تاریخ امضا: ${when}`);
  lines.push('', FOOTER);
  return lines.join('\n');
}

function formatResolutionMessage(motion, target) {
  const typeLabel = MOTION_TYPE_LABEL[String(motion?.type || '')] || 'قطعنامه';
  const effects = motion?.effects && typeof motion.effects === 'object' ? motion.effects : {};
  const lines = [
    '🏛 شورای امنیت جهانی — قطعنامه تصویب شد',
    '',
    `📌 عنوان: ${cleanText(motion?.title, 180) || typeLabel}`,
    `🌍 کشور هدف: ${countryLabel(target)}`,
    `📎 نوع: ${typeLabel}`,
    `🗳 نتیجهٔ رأی‌گیری: ${faNum(Number(motion?.votes_for) || 0)} موافق در برابر ${faNum(Number(motion?.votes_against) || 0)} مخالف`,
  ];
  if (motion?.type === 'aid' && Number(effects.aid_amount) > 0) {
    lines.push(`💰 مبلغ کمک: ${faNum(Math.round(Number(effects.aid_amount)))} دلار جنگ`);
  }
  if (motion?.type === 'sanction') lines.push('⏳ مدت تحریم: ۲۴ ساعت');
  if (motion?.type === 'ceasefire' && effects.ceasefire) lines.push('🕊 آتش‌بس فوری در جبهه‌های فعال برقرار شد');
  const when = formatJalali(motion?.passed_at || motion?.created_at);
  if (when !== '—') lines.push(`📅 زمان تصویب: ${when}`);
  lines.push('', FOOTER);
  return lines.join('\n');
}

function formatSimEventMessage(eventRow, country, event) {
  const evType = String(eventRow?.event_type || '');
  const icon = event === 'natural_disaster' ? (DISASTER_ICON[evType] || '🌪️')
    : event === 'economic_crisis' ? '📉'
      : event === 'riot' ? '🔥'
        : '🏛';
  const headline = event === 'economic_crisis'
    ? 'بحران اقتصادی'
    : event === 'riot'
      ? 'شورش خیابانی'
      : event === 'government_change'
        ? 'تغییر دولت'
        : 'بلای طبیعی';
  const lines = [
    `${icon} ${headline} — ${countryLabel(country)}`,
    '',
    `📌 ${cleanText(eventRow?.title, 180) || 'رویداد جدید'}`,
  ];
  const desc = cleanMultiline(eventRow?.description, 480);
  if (desc) lines.push('', desc);
  const effects = eventRow?.effects && typeof eventRow.effects === 'object' ? eventRow.effects : {};
  const sev = SEVERITY_LABEL[String(eventRow?.severity || '')];
  if (sev) lines.push('', `⚠️ شدت: ${sev}`);
  if (event === 'government_change') {
    const winner = cleanText(effects.winner || effects.new_leader, 80);
    const loser = cleanText(effects.old_leader, 80);
    if (winner) lines.push(`👤 رهبر جدید: ${winner}`);
    if (loser && loser !== winner) lines.push(`🔁 رهبر پیشین: ${loser}`);
  }
  const casualties = Number(eventRow?.casualties) || 0;
  if (casualties > 0) lines.push(`💔 تلفات انسانی: ${faNum(casualties)} نفر`);
  const loss = Number(eventRow?.economic_loss) || 0;
  if (loss > 0) lines.push(`💸 خسارت اقتصادی: ${faNum(loss)} دلار جنگ`);
  const when = formatJalali(eventRow?.created_at);
  if (when !== '—') lines.push(`⏰ زمان: ${when}`);
  lines.push('', FOOTER);
  return lines.join('\n');
}

function formatUnNewsMessage(news) {
  const lines = ['📰 خبر سازمان ملل', '', `📌 ${cleanText(news?.title, 180) || 'بیانیهٔ دبیرکل'}`];
  const body = cleanMultiline(news?.body, 900);
  if (body) lines.push('', body);
  const when = formatJalali(news?.created_at);
  if (when !== '—') lines.push('', `⏰ ${when}`);
  lines.push('', FOOTER);
  return lines.join('\n');
}

/* ─────────── خواندن و تأیید رویداد از دیتابیس ─────────── */
function dbFail() { return { ok: false, status: 503, error: 'db_unavailable' }; }

function postgrestIn(values) {
  const list = [...new Set((values || []).filter((v) => typeof v === 'string' && /^[0-9a-zA-Z_-]{1,64}$/.test(v)))];
  return list.length ? `in.(${list.join(',')})` : null;
}

async function userIsAdmin(sb, token, userId) {
  if (!userId) return false;
  const res = await restGet(sb, token, `profiles?id=eq.${encodeURIComponent(userId)}&select=role,deleted_at&limit=1`);
  if (!res.ok) return false;
  const profile = res.rows[0];
  return Boolean(profile && profile.role === 'admin' && !profile.deleted_at);
}

/* رویدادهای سیزن شناسهٔ UUID ندارند؛ شناسهٔ ارسالی همان updated_at است و
   سرور آن را با وضعیت واقعی دیتابیس مقایسه می‌کند. */
async function loadSeasonEvent({ sb, token, event, id, allowStale = false }) {
  const res = await supabaseRpc(sb, token, 'nx_season_state', {});
  if (!res.ok || !res.data || typeof res.data !== 'object') return dbFail();

  const season = res.data;
  const status = String(season.status || '');
  const allowed = event === 'season_opened'
    ? ['active', 'waiting']
    : event === 'season_closed'
      ? ['closed']
      : ['ended'];
  if (!allowStale && !allowed.includes(status)) return { ok: false, status: 409, error: 'season_status_mismatch' };

  const marker = parseMoment(id);
  const actual = parseMoment(season.updated_at);
  if (!Number.isFinite(marker) || !Number.isFinite(actual) || marker !== actual) {
    return { ok: false, status: 409, error: 'season_changed' };
  }
  if (!allowStale && !isRecent(season.updated_at)) return { ok: false, status: 409, error: 'event_too_old' };

  const suffix = event === 'season_opened' ? 'opened' : event === 'season_closed' ? 'closed' : 'ended';
  const message = event === 'season_opened'
    ? formatSeasonOpenedMessage(season)
    : event === 'season_closed'
      ? formatSeasonClosedMessage(season)
      : formatSeasonEndedMessage(season);

  return {
    ok: true,
    key: `season:${suffix}:${new Date(actual).toISOString()}`,
    type: event,
    message,
  };
}

async function loadEvent({ sb, token, user, event, id, allowStale = false }) {
  if (SEASON_EVENTS.has(event)) return loadSeasonEvent({ sb, token, event, id, allowStale });

  if (event === 'war_finished') {
    const res = await restGet(sb, token, `war_matches?id=eq.${id}&select=*&limit=1`);
    if (!res.ok) return dbFail();
    const match = res.rows[0];
    if (!match) return { ok: false, status: 404, error: 'event_not_found' };
    if (match.status !== 'finished') return { ok: false, status: 409, error: 'match_not_finished' };
    if (!allowStale && !isRecent(match.finished_at || match.created_at)) return { ok: false, status: 409, error: 'event_too_old' };
    const ids = [match.attacker_country, match.defender_country, match.winner_country].filter(Boolean);
    const countryMap = new Map();
    const inFilter = postgrestIn(ids);
    if (inFilter) {
      const cRes = await restGet(sb, token, `player_countries?id=${inFilter}&select=id,name_fa,name_en,flag`);
      if (!cRes.ok) return dbFail();
      cRes.rows.forEach((c) => countryMap.set(c.id, c));
    }
    return {
      ok: true,
      key: `war:${id}:finished`,
      type: 'war_finished',
      message: formatWarMessage(match, countryMap),
    };
  }

  if (event === 'alliance_created') {
    const res = await restGet(sb, token, `alliances?id=eq.${id}&select=*&limit=1`);
    if (!res.ok) return dbFail();
    const alliance = res.rows[0];
    if (!alliance) return { ok: false, status: 404, error: 'event_not_found' };
    if (!allowStale && !isRecent(alliance.created_at)) return { ok: false, status: 409, error: 'event_too_old' };
    const memRes = await restGet(sb, token, `alliance_members?alliance_id=eq.${id}&select=user_id,role`);
    if (!memRes.ok) return dbFail();
    const members = memRes.rows;
    const allowed = alliance.leader_id === user?.id || members.some((m) => m.user_id === user?.id);
    if (!allowStale && !allowed) return { ok: false, status: 403, error: 'not_allowed' };
    const memberIds = members.map((m) => m.user_id);
    const userIds = [...new Set([alliance.leader_id, ...memberIds].filter(Boolean))];
    const userFilter = postgrestIn(userIds);
    const countryByUser = new Map();
    let leaderUsername = '';
    if (userFilter) {
      const [pRes, cRes] = await Promise.all([
        restGet(sb, token, `profiles?id=eq.${encodeURIComponent(alliance.leader_id)}&select=username&limit=1`),
        restGet(sb, token, `player_countries?user_id=${userFilter}&select=user_id,name_fa,name_en,flag`),
      ]);
      if (pRes.ok) leaderUsername = pRes.rows[0]?.username || '';
      if (cRes.ok) cRes.rows.forEach((c) => { if (c.user_id) countryByUser.set(c.user_id, c); });
    }
    return {
      ok: true,
      key: `alliance:${id}:created`,
      type: 'alliance_created',
      message: formatAllianceMessage(alliance, leaderUsername, countryByUser, memberIds),
    };
  }

  if (event === 'statement_created') {
    const res = await restGet(sb, token, `statements?id=eq.${id}&select=*&limit=1`);
    if (!res.ok) return dbFail();
    const statement = res.rows[0];
    if (!statement) return { ok: false, status: 404, error: 'event_not_found' };
    if (!allowStale && statement.user_id !== user?.id) return { ok: false, status: 403, error: 'not_allowed' };
    if (!allowStale && !isRecent(statement.created_at)) return { ok: false, status: 409, error: 'event_too_old' };
    const [cRes, pRes] = await Promise.all([
      restGet(sb, token, `player_countries?user_id=eq.${encodeURIComponent(statement.user_id)}&select=name_fa,name_en,flag&limit=1`),
      restGet(sb, token, `profiles?id=eq.${encodeURIComponent(statement.user_id)}&select=username&limit=1`),
    ]);
    const country = cRes.ok ? cRes.rows[0] || null : null;
    const username = pRes.ok ? pRes.rows[0]?.username || '' : '';
    return {
      ok: true,
      key: `statement:${id}:created`,
      type: 'statement_created',
      message: formatStatementMessage(statement, country, username),
    };
  }

  if (event === 'war_started') {
    const res = await restGet(sb, token, `war_matches?id=eq.${id}&select=*&limit=1`);
    if (!res.ok) return dbFail();
    const match = res.rows[0];
    if (!match) return { ok: false, status: 404, error: 'event_not_found' };
    const status = String(match.status || '').toLowerCase();
    if (!allowStale) {
      if (!status || ['finished', 'cancelled', 'canceled', 'invalid', 'rejected', 'void', 'expired'].includes(status)) {
        return { ok: false, status: 409, error: 'match_not_active' };
      }
      if (!isRecent(match.created_at || match.scheduled_at)) return { ok: false, status: 409, error: 'event_too_old' };
    }

    const ids = [match.attacker_country, match.defender_country].filter(Boolean);
    const inFilter = postgrestIn(ids);
    if (!inFilter) return { ok: false, status: 409, error: 'event_invalid' };
    const cRes = await restGet(sb, token, `player_countries?id=${inFilter}&select=id,name_fa,name_en,flag,user_id`);
    if (!cRes.ok) return dbFail();
    const countryMap = new Map();
    cRes.rows.forEach((c) => countryMap.set(c.id, c));

    if (!allowStale) {
      const admin = await userIsAdmin(sb, token, user?.id);
      if (!admin) {
        const allowed = cRes.rows.some((c) => c.user_id && c.user_id === user?.id);
        if (!allowed) return { ok: false, status: 403, error: 'not_allowed' };
      }
    }

    return {
      ok: true,
      key: `war:${id}:started`,
      type: 'war_started',
      message: formatWarStartedMessage(match, countryMap),
    };
  }

  if (event === 'alliance_war_started') {
    const res = await restGet(sb, token, `alliance_wars?id=eq.${id}&select=*&limit=1`);
    if (!res.ok) return dbFail();
    const war = res.rows[0];
    if (!war) return { ok: false, status: 404, error: 'event_not_found' };
    if (!allowStale) {
      if (String(war.status || '') !== 'active') return { ok: false, status: 409, error: 'war_not_active' };
      if (!isRecent(war.created_at)) return { ok: false, status: 409, error: 'event_too_old' };

      const admin = await userIsAdmin(sb, token, user?.id);
      if (!admin) {
        if (!user?.id) return { ok: false, status: 403, error: 'not_allowed' };
        const memRes = await restGet(
          sb,
          token,
          `alliance_members?alliance_id=eq.${encodeURIComponent(war.attacker_alliance)}&user_id=eq.${encodeURIComponent(user.id)}&select=user_id&limit=1`,
        );
        if (!memRes.ok) return dbFail();
        if (!memRes.rows.length) return { ok: false, status: 403, error: 'not_allowed' };
      }
    }

    const byId = new Map();
    const inFilter = postgrestIn([war.attacker_alliance, war.defender_alliance]);
    if (inFilter) {
      const aRes = await restGet(sb, token, `alliances?id=${inFilter}&select=id,name,emblem`);
      if (!aRes.ok) return dbFail();
      aRes.rows.forEach((a) => byId.set(a.id, a));
    }

    return {
      ok: true,
      key: `alliance-war:${id}:started`,
      type: 'alliance_war_started',
      message: formatAllianceWarStartedMessage(
        war,
        byId.get(war.attacker_alliance),
        byId.get(war.defender_alliance),
      ),
    };
  }

  if (event === 'coord_war_started') {
    const res = await restGet(sb, token, `coord_battles?id=eq.${id}&select=*&limit=1`);
    if (!res.ok) return dbFail();
    const battle = res.rows[0];
    if (!battle) return { ok: false, status: 404, error: 'event_not_found' };
    if (!allowStale) {
      const status = String(battle.status || '').toLowerCase();
      if (!status || ['finished', 'cancelled', 'canceled', 'invalid', 'rejected', 'void', 'expired'].includes(status)) {
        return { ok: false, status: 409, error: 'battle_not_active' };
      }
      if (!isRecent(battle.created_at)) return { ok: false, status: 409, error: 'event_too_old' };
    }

    const ids = [battle.attacker_country, battle.defender_country].filter(Boolean);
    const inFilter = postgrestIn(ids);
    if (!inFilter) return { ok: false, status: 409, error: 'event_invalid' };
    const cRes = await restGet(sb, token, `player_countries?id=${inFilter}&select=id,name_fa,name_en,flag,user_id`);
    if (!cRes.ok) return dbFail();
    const countryMap = new Map();
    cRes.rows.forEach((c) => countryMap.set(c.id, c));

    if (!allowStale) {
      const admin = await userIsAdmin(sb, token, user?.id);
      const attacker = countryMap.get(battle.attacker_country);
      if (!admin && !(attacker && attacker.user_id && attacker.user_id === user?.id)) {
        return { ok: false, status: 403, error: 'not_allowed' };
      }
    }

    return {
      ok: true,
      key: `coord-war:${id}:started`,
      type: 'coord_war_started',
      message: formatCoordWarStartedMessage(battle, countryMap),
    };
  }

  if (event === 'admin_announcement') {
    const res = await restGet(sb, token, `notifications?id=eq.${id}&select=*&limit=1`);
    if (!res.ok) return dbFail();
    const notification = res.rows[0];
    if (!notification) return { ok: false, status: 404, error: 'event_not_found' };
    if (notification.user_id || String(notification.type || '') === 'private') {
      return { ok: false, status: 409, error: 'not_public' };
    }
    if (!allowStale) {
      if (!isRecent(notification.created_at)) return { ok: false, status: 409, error: 'event_too_old' };
      if (!(await userIsAdmin(sb, token, user?.id))) return { ok: false, status: 403, error: 'not_allowed' };
    }

    return {
      ok: true,
      key: `announcement:${id}`,
      type: 'admin_announcement',
      message: formatAnnouncementMessage(notification),
    };
  }

  if (event === 'peace_deal') {
    const res = await restGet(sb, token, `sim_treaties?id=eq.${id}&select=*&limit=1`);
    if (!res.ok) return dbFail();
    const treaty = res.rows[0];
    if (!treaty) return { ok: false, status: 404, error: 'event_not_found' };
    if (!allowStale) {
      if (treaty.status !== 'active' || !treaty.accepted_at) return { ok: false, status: 409, error: 'treaty_not_active' };
      if (!isRecent(treaty.accepted_at)) return { ok: false, status: 409, error: 'event_too_old' };
    }
    const inFilter = postgrestIn([treaty.proposer_country, treaty.target_country]);
    if (!inFilter) return { ok: false, status: 409, error: 'event_invalid' };
    const cRes = await restGet(sb, token, `player_countries?id=${inFilter}&select=id,name_fa,name_en,flag,user_id`);
    if (!cRes.ok) return dbFail();
    const map = new Map();
    cRes.rows.forEach((c) => map.set(c.id, c));
    if (!allowStale) {
      const admin = await userIsAdmin(sb, token, user?.id);
      const party = [map.get(treaty.proposer_country), map.get(treaty.target_country)];
      const allowed = admin || party.some((c) => c?.user_id && c.user_id === user?.id);
      if (!allowed) return { ok: false, status: 403, error: 'not_allowed' };
    }
    return {
      ok: true,
      key: `treaty:${id}:${treaty.kind}:active`,
      type: 'peace_deal',
      message: formatPeaceDealMessage(treaty, map.get(treaty.proposer_country), map.get(treaty.target_country)),
    };
  }

  if (event === 'resolution_passed') {
    const res = await restGet(sb, token, `sim_un_motions?id=eq.${id}&select=*&limit=1`);
    if (!res.ok) return dbFail();
    const motion = res.rows[0];
    if (!motion) return { ok: false, status: 404, error: 'event_not_found' };
    if (!allowStale) {
      if (motion.status !== 'passed') return { ok: false, status: 409, error: 'resolution_not_passed' };
      if (!isRecent(motion.passed_at)) return { ok: false, status: 409, error: 'event_too_old' };
    }
    let target = null;
    if (UUID_RE.test(String(motion.target_country || ''))) {
      const cRes = await restGet(sb, token, `player_countries?id=eq.${encodeURIComponent(motion.target_country)}&select=id,name_fa,name_en,flag&limit=1`);
      if (cRes.ok) target = cRes.rows[0] || null;
    }
    return {
      ok: true,
      key: `un-motion:${id}:passed`,
      type: 'resolution_passed',
      message: formatResolutionMessage(motion, target),
    };
  }

  if (event === 'economic_crisis' || event === 'natural_disaster' || event === 'riot' || event === 'government_change') {
    const res = await restGet(sb, token, `sim_events?id=eq.${id}&select=*&limit=1`);
    if (!res.ok) return dbFail();
    const evRow = res.rows[0];
    if (!evRow) return { ok: false, status: 404, error: 'event_not_found' };
    const evType = String(evRow.event_type || '');
    const typeOk = event === 'economic_crisis' ? evType === 'economic_crisis'
      : event === 'natural_disaster' ? DISASTER_TYPES.has(evType)
        : event === 'riot' ? evType === 'riot'
          : GOV_CHANGE_TYPES.has(evType);
    if (!typeOk) return { ok: false, status: 409, error: 'event_type_mismatch' };
    if (!allowStale && !isRecent(evRow.created_at)) return { ok: false, status: 409, error: 'event_too_old' };
    let country = null;
    if (UUID_RE.test(String(evRow.country_id || ''))) {
      const cRes = await restGet(sb, token, `player_countries?id=eq.${encodeURIComponent(evRow.country_id)}&select=id,name_fa,name_en,flag,user_id&limit=1`);
      if (!cRes.ok) return dbFail();
      country = cRes.rows[0] || null;
    }
    if (!allowStale) {
      const admin = await userIsAdmin(sb, token, user?.id);
      const allowed = admin || (country?.user_id && country.user_id === user?.id);
      if (!allowed) return { ok: false, status: 403, error: 'not_allowed' };
    }
    return {
      ok: true,
      key: `sim-event:${id}:${event}`,
      type: event,
      message: formatSimEventMessage(evRow, country, event),
    };
  }

  if (event === 'un_news') {
    const res = await restGet(sb, token, `sim_news?id=eq.${id}&select=*&limit=1`);
    if (!res.ok) return dbFail();
    const news = res.rows[0];
    if (!news) return { ok: false, status: 404, error: 'event_not_found' };
    // خبر قطعنامه‌های شورای امنیت (meta.motion_id) از نوع resolution_passed اعلام می‌شود، نه un_news
    const isMotionNews = Boolean(news.meta && typeof news.meta === 'object' && news.meta.motion_id);
    if (!allowStale) {
      if (news.category !== 'un' || news.source !== 'un' || isMotionNews) {
        return { ok: false, status: 409, error: 'not_un_news' };
      }
      if (!isRecent(news.created_at)) return { ok: false, status: 409, error: 'event_too_old' };
    } else if (news.category !== 'un' || news.source !== 'un' || isMotionNews) {
      return { ok: false, status: 409, error: 'not_un_news' };
    }
    return {
      ok: true,
      key: `sim-news:${id}:un`,
      type: 'un_news',
      message: formatUnNewsMessage(news),
    };
  }

  if (event === 'urgent_announcement') {
    const res = await restGet(sb, token, `urgent_announcements?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
    if (!res.ok) return dbFail();
    const ann = res.rows[0];
    if (!ann) return { ok: false, status: 404, error: 'event_not_found' };
    if (!allowStale) {
      if (ann.active === false) return { ok: false, status: 409, error: 'announcement_closed' };
      if (!isRecent(ann.created_at)) return { ok: false, status: 409, error: 'event_too_old' };
      if (ann.expires_at) {
        const exp = new Date(ann.expires_at).getTime();
        if (Number.isFinite(exp) && exp <= Date.now()) return { ok: false, status: 409, error: 'announcement_expired' };
      }
      if (!(await userIsAdmin(sb, token, user?.id))) return { ok: false, status: 403, error: 'not_allowed' };
    }
    return {
      ok: true,
      key: `urgent:${id}`,
      type: 'urgent_announcement',
      message: formatUrgentAnnouncementMessage(ann),
    };
  }

  if (event === 'public_transfer') {
    const res = await restGet(sb, token, `resource_transfers?id=eq.${encodeURIComponent(id)}&select=*&limit=1`);
    if (!res.ok) return dbFail();
    const transfer = res.rows[0];
    if (!transfer) return { ok: false, status: 404, error: 'event_not_found' };
    if (transfer.is_public !== true) return { ok: false, status: 409, error: 'transfer_not_public' };
    if (String(transfer.status || '') !== 'completed') return { ok: false, status: 409, error: 'transfer_not_completed' };
    if (!allowStale) {
      if (!isRecent(transfer.created_at)) return { ok: false, status: 409, error: 'event_too_old' };
      const involved = transfer.from_user === user?.id || transfer.to_user === user?.id;
      if (!involved && !(await userIsAdmin(sb, token, user?.id))) {
        return { ok: false, status: 403, error: 'not_allowed' };
      }
    }
    const userIds = [transfer.from_user, transfer.to_user].filter((v) => UUID_RE.test(String(v || '')));
    const countryIds = [transfer.from_country, transfer.to_country].filter((v) => UUID_RE.test(String(v || '')));
    const userMap = new Map();
    const countryMap = new Map();
    const tasks = [];
    const uFilter = postgrestIn(userIds);
    if (uFilter) {
      tasks.push(restGet(sb, token, `profiles?id=${uFilter}&select=id,username`).then((r) => {
        if (r.ok) r.rows.forEach((p) => userMap.set(p.id, p));
      }));
    }
    const cFilter = postgrestIn(countryIds);
    if (cFilter) {
      tasks.push(restGet(sb, token, `player_countries?id=${cFilter}&select=id,name_fa,name_en,flag`).then((r) => {
        if (r.ok) r.rows.forEach((c) => countryMap.set(c.id, c));
      }));
    }
    await Promise.all(tasks);
    return {
      ok: true,
      key: `transfer:${id}:public`,
      type: 'public_transfer',
      message: formatPublicTransferMessage({
        ...transfer,
        from_username: userMap.get(transfer.from_user)?.username || '',
        to_username: userMap.get(transfer.to_user)?.username || '',
        from_country: countryMap.get(transfer.from_country) || null,
        to_country: countryMap.get(transfer.to_country) || null,
      }),
    };
  }

  // country_claimed
  const res = await restGet(sb, token, `player_countries?id=eq.${id}&select=*&limit=1`);
  if (!res.ok) return dbFail();
  const country = res.rows[0];
  if (!country) return { ok: false, status: 404, error: 'event_not_found' };
  if (!allowStale && country.user_id !== user?.id) return { ok: false, status: 403, error: 'not_allowed' };
  if (!allowStale && !isRecent(country.created_at)) return { ok: false, status: 409, error: 'event_too_old' };
  const pRes = await restGet(sb, token, `profiles?id=eq.${encodeURIComponent(country.user_id)}&select=username&limit=1`);
  const username = pRes.ok ? pRes.rows[0]?.username || '' : '';
  return {
    ok: true,
    key: `country:${id}:claimed`,
    type: 'country_claimed',
    message: formatCountryMessage(country, username),
  };
}

/* ─────────── ضدتکرار (دیتابیس + حافظه) ─────────── */
const memoryDedupe = new Map();
const inflight = new Map();
const rateBuckets = new Map();

function memoryHas(key) {
  const exp = memoryDedupe.get(key);
  if (!exp) return false;
  if (exp <= Date.now()) { memoryDedupe.delete(key); return false; }
  return true;
}

function memorySet(key) {
  if (memoryDedupe.size >= 3000) {
    const now = Date.now();
    for (const [k, v] of memoryDedupe) { if (v <= now) memoryDedupe.delete(k); }
    while (memoryDedupe.size >= 3000) memoryDedupe.delete(memoryDedupe.keys().next().value);
  }
  memoryDedupe.set(key, Date.now() + MEMORY_TTL_MS);
}

function memoryDel(key) { memoryDedupe.delete(key); }

function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  if (rateBuckets.size > 5000) {
    for (const [k, v] of rateBuckets) { if (v.resetAt <= now) rateBuckets.delete(k); }
  }
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true };
  }
  if (bucket.count >= limit) return { ok: false, retryAfter: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
  bucket.count += 1;
  return { ok: true };
}

function clientIp(req) {
  const h = req.headers || {};
  const xff = String(h['x-forwarded-for'] || h['X-Forwarded-For'] || '').split(',')[0].trim();
  return xff || String(h['x-real-ip'] || h['X-Real-Ip'] || req.socket?.remoteAddress || 'unknown');
}

async function claimEvent(sb, token, key, type) {
  const res = await supabaseRpc(sb, token, 'nx_claim_channel_notification', { p_event_key: key, p_event_type: type });
  if (!res.ok) {
    const missing = res.status === 404 || res.code === 'PGRST202' || res.code === '42883';
    return { db: false, missing, claimed: false };
  }
  const claimed = res.data === true || res.data === 'true' || res.data?.claimed === true;
  return { db: true, missing: false, claimed };
}

async function finishEvent(sb, token, key, delivered, channels) {
  const res = await supabaseRpc(sb, token, 'nx_finish_channel_notification', {
    p_event_key: key,
    p_delivered: Boolean(delivered),
    p_channels: channels || {},
  });
  return res.ok;
}

/* ثبت شناسهٔ منبع روی ردیف رزروشده تا ادمین بتواند بعداً همان اعلان را دوباره بفرستد */
async function attachEvent(sb, token, key, sourceId) {
  await supabaseRpc(sb, token, 'sim_notify_attach', {
    p_event_key: key,
    p_source_id: String(sourceId || ''),
  });
}

/* ثبت متن خطای کانال‌های ناموفق برای نمایش در پنل ادمین */
async function recordNotifyError(sb, token, key, errText) {
  await supabaseRpc(sb, token, 'sim_notify_record_error', {
    p_key: key,
    p_error: String(errText || 'unknown').slice(0, 280),
  });
}

/* آیا ارسال این نوع رویداد در تنظیمات پنل ادمین فعال است؟ (اگر جدول/تابع نصب نباشد: فعال) */
async function eventEnabled(sb, token, type) {
  const res = await supabaseRpc(sb, token, 'sim_notify_event_enabled', { p_event_type: type });
  if (!res.ok) return { enabled: true, missing: true };
  return { enabled: !(res.data === false || res.data === 'false' || res.data?.enabled === false), missing: false };
}

/* رزرو، ارسال و ثبت نتیجه — مشترک بین /api/notify، تلاش مجدد ادمین و اعلان‌های ربات */
async function dispatchEvent({
  cfg, key, type, message, startedAt, claim, finish, attach, recordError,
  force = false, skipChannels = null, previousChannels = null,
}) {
  if (!force) {
    if (memoryHas(key)) return { status: 200, body: { ok: true, duplicate: true } };
    if (inflight.has(key)) return { status: 200, body: { ok: true, duplicate: true, pending: true } };
  }

  const task = (async () => {
    let claimedInDb = false;
    const claimRes = await claim();
    if (claimRes.db) {
      if (!claimRes.claimed) {
        memorySet(key);
        return { status: 200, body: { ok: true, duplicate: true } };
      }
      claimedInDb = true;
    } else if (!force) {
      if (memoryHas(key)) return { status: 200, body: { ok: true, duplicate: true } };
      memorySet(key);
    }

    if (claimedInDb && typeof attach === 'function') {
      try { await attach(); } catch { /* ثبت شناسهٔ منبع اختیاری است */ }
    }

    const skip = skipChannels instanceof Set ? skipChannels : new Set(skipChannels || []);
    const prev = previousChannels && typeof previousChannels === 'object' ? previousChannels : {};
    const fresh = await deliver(cfg, message, skip);
    const channels = {};
    for (const name of Object.keys(prev)) {
      if (skip.has(name) && prev[name]?.ok) channels[name] = prev[name];
    }
    for (const [name, res] of Object.entries(fresh)) channels[name] = res;

    const enabled = Object.keys(channels);
    const okCount = enabled.filter((name) => channels[name]?.ok).length;
    const summary = summarizeChannels(channels);

    if (claimedInDb) {
      await finish(okCount > 0, summary);
      if (okCount < enabled.length && typeof recordError === 'function') {
        const errText = enabled
          .filter((name) => !channels[name]?.ok)
          .map((name) => `${name}=${channels[name]?.error || 'failed'}`)
          .join(', ') || 'all_channels_failed';
        try { await recordError(errText); } catch { /* ثبت خطا اختیاری است */ }
      }
    }

    if (okCount > 0) {
      memorySet(key);
      return {
        status: 200,
        body: {
          ok: true,
          sent: true,
          partial: okCount < enabled.length,
          channels: summary,
          ms: Date.now() - startedAt,
        },
      };
    }

    memoryDel(key);
    console.error('[notify] delivery failed:', type, enabled.map((n) => `${n}=${channels[n]?.error || 'failed'}`).join(', '));
    return { status: 502, body: { ok: false, error: 'delivery_failed', channels: summary } };
  })();

  if (!force) inflight.set(key, task);
  try {
    return await task;
  } finally {
    if (inflight.get(key) === task) inflight.delete(key);
  }
}

/* ─────────── ارسال به کانال‌ها ─────────── */
/* تلگرام برای هر پیام سقف ۴۰۹۶ کاراکتر دارد؛ متن‌های بلند به بخش‌های
   کمتر از ۳۹۰۰ کاراکتر (ترجیحاً روی مرز خط جدید/فاصله) شکسته می‌شوند. */
export function splitTelegramText(text, max = 3900) {
  const s = String(text ?? '');
  const limit = Math.max(200, Math.min(4000, Number(max) || 3900));
  if (s.length <= limit) return [s];
  const parts = [];
  let rest = s;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf('\n', limit);
    if (cut < Math.floor(limit * 0.5)) cut = rest.lastIndexOf(' ', limit);
    if (cut < Math.floor(limit * 0.5)) cut = limit;
    // هرگز وسط یک surrogate pair (ایموجی‌های خارج از BMP) نبُر.
    if (cut < rest.length) {
      const prev = rest.charCodeAt(cut - 1);
      const next = rest.charCodeAt(cut);
      if (prev >= 0xD800 && prev <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF) cut -= 1;
    }
    if (cut <= 0) cut = limit;
    const head = rest.slice(0, cut).trimEnd();
    if (head) parts.push(head);
    rest = rest.slice(cut).replace(/^\s+/, '');
  }
  if (rest) parts.push(rest);
  return parts.length ? parts : [s];
}

async function sendTelegram(cfg, text) {
  const parts = splitTelegramText(text);
  let firstMessageId = null;
  for (let index = 0; index < parts.length; index += 1) {
    try {
      const r = await fetch(`${cfg.telegramBase}/bot${cfg.telegramToken}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: cfg.telegramChat, text: parts[index], disable_web_page_preview: true }),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
      const raw = await r.text().catch(() => '');
      let data = null;
      try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
      if (!r.ok || data?.ok !== true) {
        return { ok: false, error: `telegram_http_${r.status}${data?.error_code ? '_' + data.error_code : ''}` };
      }
      if (firstMessageId === null) firstMessageId = data?.result?.message_id ?? null;
    } catch (e) {
      return { ok: false, error: e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'telegram_timeout' : 'telegram_network' };
    }
  }
  return { ok: true, messageId: firstMessageId };
}

async function sendRubika(cfg, text) {
  try {
    const r = await fetch(`${cfg.rubikaBase}/${cfg.rubikaToken}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: cfg.rubikaChat, text }),
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });
    const raw = await r.text().catch(() => '');
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
    if (!r.ok || data?.status !== 'OK') {
      const code = String(data?.status || `http_${r.status}`).slice(0, 40);
      return { ok: false, error: `rubika_${code}` };
    }
    return { ok: true, messageId: data?.data?.message_id ?? null };
  } catch (e) {
    return { ok: false, error: e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'rubika_timeout' : 'rubika_network' };
  }
}

async function deliver(cfg, text, skip = new Set()) {
  const tasks = [];
  if (cfg.telegramEnabled && !skip.has('telegram')) tasks.push(sendTelegram(cfg, text).then((r) => ['telegram', r]));
  if (cfg.rubikaEnabled && !skip.has('rubika')) tasks.push(sendRubika(cfg, text).then((r) => ['rubika', r]));
  const entries = await Promise.all(tasks);
  return Object.fromEntries(entries);
}

function summarizeChannels(channels) {
  const out = {};
  for (const [name, res] of Object.entries(channels || {})) {
    out[name] = res?.ok
      ? { ok: true, messageId: res.messageId ?? null }
      : { ok: false, error: String(res?.error || 'failed').slice(0, 80) };
  }
  return out;
}

function redact(text, cfg) {
  let s = String(text || '');
  [cfg?.telegramToken, cfg?.rubikaToken].forEach((secret) => {
    if (secret && secret.length >= 6) s = s.split(secret).join('***');
  });
  return s.replace(/\s+/g, ' ').slice(0, 200);
}

/* ─────────── هندلر اصلی ─────────── */
const RETRY_KEY_RE = /^[0-9A-Za-z:._+-]{5,200}$/;

/* برای اعلان‌های سیزن، شناسهٔ منبع (updated_at) در خود کلید نهفته است */
function seasonSourceFromKey(key) {
  const m = /^season:(?:opened|closed|ended):(.{1,80})$/.exec(String(key || ''));
  return m ? m[1] : '';
}

export async function handleNotify(req, res) {
  const startedAt = Date.now();
  const cfg = getNotifyConfig(process.env);
  try {
    if (String(req.method || '').toUpperCase() !== 'POST') {
      return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
    }

    const body = await readJsonBody(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendJson(res, 400, { ok: false, error: 'invalid_body' });
    }
    const action = String(body.action || '').trim();

    // اگر هیچ کانالی تنظیم نشده باشد، بدون خطا و بدون تماس با دیتابیس رد می‌شویم.
    if (!cfg.telegramEnabled && !cfg.rubikaEnabled) {
      return sendJson(res, 200, { ok: true, skipped: true, reason: 'not_configured' });
    }

    const sb = getSupabaseConfig(process.env);
    if (!sb.url || (!sb.anonKey && !sb.serviceKey)) {
      return sendJson(res, 503, { ok: false, error: 'notify_unavailable' });
    }
    if (action && action !== 'send' && action !== 'retry') {
      return sendJson(res, 400, { ok: false, error: 'invalid_action' });
    }

    const auth = await verifyUser(req, sb);
    if (!auth.ok) return sendJson(res, auth.status || 401, { ok: false, error: auth.error || 'auth_required' });

    const ip = clientIp(req);
    const rlUser = rateLimit(`u:${auth.user.id}`, 40, 10 * 60 * 1000);
    if (!rlUser.ok) return sendJson(res, 429, { ok: false, error: 'rate_limited', retryAfter: rlUser.retryAfter });
    const rlIp = rateLimit(`ip:${ip}`, 120, 10 * 60 * 1000);
    if (!rlIp.ok) return sendJson(res, 429, { ok: false, error: 'rate_limited', retryAfter: rlIp.retryAfter });

    /* تلاش مجدد ادمین برای یک اعلان ناموفق/ناقص:
       ردیف از دیتابیس خوانده می‌شود، متن از روی شناسهٔ منبع دوباره از
       دیتابیس ساخته می‌شود (نه از ورودی کاربر) و فقط کانال‌های ناموفق
       دوباره ارسال می‌شوند. */
    if (action === 'retry') {
      const retryKey = String(body.key || '').trim();
      if (!RETRY_KEY_RE.test(retryKey)) return sendJson(res, 400, { ok: false, error: 'invalid_key' });
      if (!(await userIsAdmin(sb, auth.token, auth.user.id))) {
        return sendJson(res, 403, { ok: false, error: 'admin_required' });
      }

      const rowRes = await supabaseRpc(sb, auth.token, 'sim_admin_notify_get', { p_event_key: retryKey });
      if (!rowRes.ok) {
        const missing = rowRes.status === 404 || rowRes.code === 'PGRST202' || rowRes.code === '42883';
        return sendJson(res, missing ? 503 : 404, { ok: false, error: missing ? 'sim_unavailable' : 'event_not_found' });
      }
      const row = rowRes.data;
      if (!row || row.ok !== true) return sendJson(res, 404, { ok: false, error: 'event_not_found' });
      const rowType = String(row.event_type || '').trim();
      if (!EVENTS.has(rowType)) return sendJson(res, 409, { ok: false, error: 'invalid_event_type' });
      const sourceId = String(row.source_id || '').trim()
        || (SEASON_EVENTS.has(rowType) ? seasonSourceFromKey(retryKey) : '');
      if (!sourceId) return sendJson(res, 409, { ok: false, error: 'source_missing' });

      const prevChannels = row.channels && typeof row.channels === 'object' && !Array.isArray(row.channels)
        ? row.channels
        : {};
      const skip = new Set(Object.keys(prevChannels).filter((name) => prevChannels[name]?.ok === true));
      const activeNames = [];
      if (cfg.telegramEnabled) activeNames.push('telegram');
      if (cfg.rubikaEnabled) activeNames.push('rubika');
      if (activeNames.every((name) => skip.has(name))) {
        return sendJson(res, 200, {
          ok: true, skipped: true, reason: 'already_delivered', channels: summarizeChannels(prevChannels),
        });
      }

      const loaded = await loadEvent({
        sb, token: auth.token, user: auth.user, event: rowType, id: sourceId, allowStale: true,
      });
      if (!loaded.ok) return sendJson(res, loaded.status || 409, { ok: false, error: loaded.error || 'event_unavailable' });

      const reset = await supabaseRpc(sb, auth.token, 'sim_notify_reset', { p_event_key: retryKey });
      if (!reset.ok || reset.data?.ok !== true) {
        return sendJson(res, 409, { ok: false, error: reset.data?.error || 'reset_failed' });
      }

      const out = await dispatchEvent({
        cfg,
        key: retryKey,
        type: rowType,
        message: loaded.message,
        startedAt,
        claim: () => claimEvent(sb, auth.token, retryKey, rowType),
        finish: (delivered, channels) => finishEvent(sb, auth.token, retryKey, delivered, channels),
        recordError: (err) => recordNotifyError(sb, auth.token, retryKey, err),
        force: true,
        skipChannels: skip,
        previousChannels: prevChannels,
      });
      return sendJson(res, out.status, { ...out.body, retry: true, event_key: retryKey });
    }

    const event = String(body.event || '').trim();
    if (!EVENTS.has(event)) return sendJson(res, 400, { ok: false, error: 'invalid_event' });
    const id = String(body.id || '').trim();
    if (SEASON_EVENTS.has(event)) {
      if (!SEASON_ID_RE.test(id)) return sendJson(res, 400, { ok: false, error: 'invalid_id' });
    } else if (!UUID_RE.test(id)) {
      return sendJson(res, 400, { ok: false, error: 'invalid_id' });
    }

    // کلید تنظیمات پنل ادمین: اگر این نوع رویداد خاموش باشد، ارسالی انجام نمی‌شود
    const gate = await eventEnabled(sb, auth.token, event);
    if (!gate.enabled) return sendJson(res, 200, { ok: true, skipped: true, reason: 'disabled' });

    const loaded = await loadEvent({ sb, token: auth.token, user: auth.user, event, id });
    if (!loaded.ok) return sendJson(res, loaded.status || 400, { ok: false, error: loaded.error });

    const key = loaded.key;
    const out = await dispatchEvent({
      cfg,
      key,
      type: loaded.type,
      message: loaded.message,
      startedAt,
      claim: () => claimEvent(sb, auth.token, key, loaded.type),
      finish: (delivered, channels) => finishEvent(sb, auth.token, key, delivered, channels),
      attach: () => attachEvent(sb, auth.token, key, id),
      recordError: (err) => recordNotifyError(sb, auth.token, key, err),
    });
    return sendJson(res, out.status, out.body);
  } catch (e) {
    const status = Number(e?.status) || 502;
    const code = e?.code || (status === 400 || status === 413 ? 'bad_request' : 'notify_error');
    if (status >= 500) console.error('[notify] error:', redact(code + ' ' + (e?.message || ''), cfg));
    if (!res.headersSent) {
      return sendJson(res, status === 400 || status === 413 ? status : 502, { ok: false, error: code });
    }
    return undefined;
  }
}

/* ─────────── اعلان رویداد سیزن از داخل ربات (بدون JWT کاربر) ───────────
   ربات فقط کلید anon دارد؛ نشست ادمین ربات با p_user/p_hashes اعتبارسنجی
   می‌شود و ضدتکرار از طریق nx_bot_channel_claim / nx_bot_channel_finish
   (پوشش‌های امن روی همان جدول channel_notifications) انجام می‌گیرد. */
export async function notifySeasonEventFromBot({ env = process.env, event, id, botAuth } = {}) {
  const startedAt = Date.now();
  try {
    if (!SEASON_EVENTS.has(event)) return { ok: false, error: 'invalid_event' };
    const cfg = getNotifyConfig(env);
    if (!cfg.telegramEnabled && !cfg.rubikaEnabled) {
      return { ok: true, skipped: true, reason: 'not_configured' };
    }
    const sb = getSupabaseConfig(env);
    if (!sb.url || (!sb.anonKey && !sb.serviceKey)) return { ok: false, error: 'notify_unavailable' };

    const botUser = String(botAuth?.user || '').trim();
    const botHashes = Array.isArray(botAuth?.hashes) ? botAuth.hashes : [];
    if (!botUser || !botHashes.length) return { ok: false, error: 'auth_required' };

    const gate = await eventEnabled(sb, sb.anonKey, event);
    if (!gate.enabled) return { ok: true, skipped: true, reason: 'disabled' };

    const loaded = await loadEvent({ sb, token: sb.anonKey, user: null, event, id });
    if (!loaded.ok) return { ok: false, status: loaded.status, error: loaded.error };

    const key = loaded.key;
    const claim = async () => {
      const res = await supabaseRpc(sb, sb.anonKey, 'nx_bot_channel_claim', {
        p_user: botUser,
        p_hashes: botHashes,
        p_event_key: key,
        p_event_type: loaded.type,
      });
      if (!res.ok) {
        const missing = res.status === 404 || res.code === 'PGRST202' || res.code === '42883';
        return { db: false, missing, claimed: false };
      }
      const claimed = res.data === true || res.data === 'true' || res.data?.claimed === true;
      return { db: true, missing: false, claimed };
    };
    const finish = async (delivered, channels) => {
      const res = await supabaseRpc(sb, sb.anonKey, 'nx_bot_channel_finish', {
        p_user: botUser,
        p_hashes: botHashes,
        p_event_key: key,
        p_delivered: Boolean(delivered),
        p_channels: channels || {},
      });
      return res.ok;
    };

    const out = await dispatchEvent({
      cfg,
      key,
      type: loaded.type,
      message: loaded.message,
      startedAt,
      claim,
      finish,
    });
    return out.body;
  } catch {
    return { ok: false, error: 'notify_error' };
  }
}

export default handleNotify;
