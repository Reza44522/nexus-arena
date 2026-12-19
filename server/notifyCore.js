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
const EVENTS = new Set(['war_finished', 'alliance_created', 'statement_created', 'country_claimed']);
const DEFAULT_TELEGRAM_CHAT = '@WorldWar333';
const DEFAULT_TELEGRAM_BASE = 'https://api.telegram.org';
const DEFAULT_RUBIKA_BASE = 'https://botapi.rubika.ir/v3';
const EVENT_MAX_AGE_MS = 60 * 60 * 1000; // فقط رویدادهای تازه (۱ ساعت) اعلام می‌شوند
const DB_TIMEOUT_MS = 6000;
const MEMORY_TTL_MS = 24 * 60 * 60 * 1000;
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

const faNum = (n) => String(n).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
const clampInt = (n, a, b) => Math.max(a, Math.min(b, Math.round(Number(n) || 0)));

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

/* ─────────── خواندن و تأیید رویداد از دیتابیس ─────────── */
function dbFail() { return { ok: false, status: 503, error: 'db_unavailable' }; }

function postgrestIn(values) {
  const list = [...new Set((values || []).filter((v) => typeof v === 'string' && /^[0-9a-zA-Z_-]{1,64}$/.test(v)))];
  return list.length ? `in.(${list.join(',')})` : null;
}

async function loadEvent({ sb, token, user, event, id }) {
  if (event === 'war_finished') {
    const res = await restGet(sb, token, `war_matches?id=eq.${id}&select=*&limit=1`);
    if (!res.ok) return dbFail();
    const match = res.rows[0];
    if (!match) return { ok: false, status: 404, error: 'event_not_found' };
    if (match.status !== 'finished') return { ok: false, status: 409, error: 'match_not_finished' };
    if (!isRecent(match.finished_at || match.created_at)) return { ok: false, status: 409, error: 'event_too_old' };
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
    if (!isRecent(alliance.created_at)) return { ok: false, status: 409, error: 'event_too_old' };
    const memRes = await restGet(sb, token, `alliance_members?alliance_id=eq.${id}&select=user_id,role`);
    if (!memRes.ok) return dbFail();
    const members = memRes.rows;
    const allowed = alliance.leader_id === user.id || members.some((m) => m.user_id === user.id);
    if (!allowed) return { ok: false, status: 403, error: 'not_allowed' };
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
    if (statement.user_id !== user.id) return { ok: false, status: 403, error: 'not_allowed' };
    if (!isRecent(statement.created_at)) return { ok: false, status: 409, error: 'event_too_old' };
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

  // country_claimed
  const res = await restGet(sb, token, `player_countries?id=eq.${id}&select=*&limit=1`);
  if (!res.ok) return dbFail();
  const country = res.rows[0];
  if (!country) return { ok: false, status: 404, error: 'event_not_found' };
  if (country.user_id !== user.id) return { ok: false, status: 403, error: 'not_allowed' };
  if (!isRecent(country.created_at)) return { ok: false, status: 409, error: 'event_too_old' };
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

/* ─────────── ارسال به کانال‌ها ─────────── */
async function sendTelegram(cfg, text) {
  try {
    const r = await fetch(`${cfg.telegramBase}/bot${cfg.telegramToken}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: cfg.telegramChat, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });
    const raw = await r.text().catch(() => '');
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
    if (!r.ok || data?.ok !== true) {
      return { ok: false, error: `telegram_http_${r.status}${data?.error_code ? '_' + data.error_code : ''}` };
    }
    return { ok: true, messageId: data?.result?.message_id ?? null };
  } catch (e) {
    return { ok: false, error: e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'telegram_timeout' : 'telegram_network' };
  }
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

async function deliver(cfg, text) {
  const tasks = [];
  if (cfg.telegramEnabled) tasks.push(sendTelegram(cfg, text).then((r) => ['telegram', r]));
  if (cfg.rubikaEnabled) tasks.push(sendRubika(cfg, text).then((r) => ['rubika', r]));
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
    const event = String(body.event || '').trim();
    if (!EVENTS.has(event)) return sendJson(res, 400, { ok: false, error: 'invalid_event' });
    const id = String(body.id || '').trim();
    if (!UUID_RE.test(id)) return sendJson(res, 400, { ok: false, error: 'invalid_id' });

    // اگر هیچ کانالی تنظیم نشده باشد، بدون خطا و بدون تماس با دیتابیس رد می‌شویم.
    if (!cfg.telegramEnabled && !cfg.rubikaEnabled) {
      return sendJson(res, 200, { ok: true, skipped: true, reason: 'not_configured' });
    }

    const sb = getSupabaseConfig(process.env);
    if (!sb.url || (!sb.anonKey && !sb.serviceKey)) {
      return sendJson(res, 503, { ok: false, error: 'notify_unavailable' });
    }

    const auth = await verifyUser(req, sb);
    if (!auth.ok) return sendJson(res, auth.status || 401, { ok: false, error: auth.error || 'auth_required' });

    const ip = clientIp(req);
    const rlUser = rateLimit(`u:${auth.user.id}`, 40, 10 * 60 * 1000);
    if (!rlUser.ok) return sendJson(res, 429, { ok: false, error: 'rate_limited', retryAfter: rlUser.retryAfter });
    const rlIp = rateLimit(`ip:${ip}`, 120, 10 * 60 * 1000);
    if (!rlIp.ok) return sendJson(res, 429, { ok: false, error: 'rate_limited', retryAfter: rlIp.retryAfter });

    const loaded = await loadEvent({ sb, token: auth.token, user: auth.user, event, id });
    if (!loaded.ok) return sendJson(res, loaded.status || 400, { ok: false, error: loaded.error });

    const key = loaded.key;
    if (memoryHas(key)) return sendJson(res, 200, { ok: true, duplicate: true });
    if (inflight.has(key)) return sendJson(res, 200, { ok: true, duplicate: true, pending: true });

    const task = (async () => {
      let claimedInDb = false;
      const claim = await claimEvent(sb, auth.token, key, loaded.type);
      if (claim.db) {
        if (!claim.claimed) {
          memorySet(key);
          return { status: 200, body: { ok: true, duplicate: true } };
        }
        claimedInDb = true;
      } else {
        if (memoryHas(key)) return { status: 200, body: { ok: true, duplicate: true } };
        memorySet(key);
      }

      const channels = await deliver(cfg, loaded.message);
      const enabled = Object.keys(channels);
      const okCount = enabled.filter((name) => channels[name]?.ok).length;

      if (claimedInDb) {
        await finishEvent(sb, auth.token, key, okCount > 0, summarizeChannels(channels));
      }

      if (okCount > 0) {
        memorySet(key);
        return {
          status: 200,
          body: {
            ok: true,
            sent: true,
            partial: okCount < enabled.length,
            channels: summarizeChannels(channels),
            ms: Date.now() - startedAt,
          },
        };
      }

      memoryDel(key);
      console.error('[notify] delivery failed:', event, enabled.map((n) => `${n}=${channels[n]?.error || 'failed'}`).join(', '));
      return { status: 502, body: { ok: false, error: 'delivery_failed', channels: summarizeChannels(channels) } };
    })();

    inflight.set(key, task);
    let out;
    try {
      out = await task;
    } finally {
      if (inflight.get(key) === task) inflight.delete(key);
    }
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

export default handleNotify;
