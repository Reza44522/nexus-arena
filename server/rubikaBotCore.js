/* ═══════════════════════════════════════════════════════════════
   NEXUS ARENA — هستهٔ سمت سرور ربات روبیکا (عضویت اجباری در /start)
   ───────────────────────────────────────────────────────────────
   جریان کار:
     1) کاربر /start می‌فرستد.
     2) ربات با getChatMember عضویت او را در کانال رسمی (WorldWar339) بررسی می‌کند.
     3) فقط اگر عضویت «تأیید» شود، پیام خوش‌آمد + لینک سایت + برندینگ ارسال می‌شود.
        اگر کاربر عضو نباشد، دعوت به عضویت + دکمهٔ «عضو شدم | بررسی عضویت».
        اگر بررسی عضویت خطا بدهد، fail-closed: هیچ لینکی ارسال نمی‌شود و
        پیام تلاش دوباره با همان دکمه‌ها فرستاده می‌شود.
     4) کلیک روی دکمهٔ «عضو شدم» (ReceiveInlineMessage) عضویت را دوباره بررسی
        می‌کند: عضو شده → خوش‌آمد + حذف پیام قبلی؛ هنوز عضو نیست → ویرایش متن.

   امنیت:
     • توکن، secret وب‌هوک و تنظیمات فقط از process.env سرور خوانده می‌شوند.
     • endpoint وب‌هوک فقط با ?secret=... (مقایسهٔ timing-safe) پاسخ می‌دهد.
     • فقط پیام‌های خصوصی کاربر (b0...) پردازش می‌شوند؛ گروه/کانال/پیام ویرایش‌شده
       و پیام‌های غیر /start نادیده گرفته می‌شوند.
     • هیچ توکن/secret در پاسخ‌ها یا لاگ‌ها چاپ نمی‌شود.
   ═══════════════════════════════════════════════════════════════ */
import crypto from 'node:crypto';

const DEFAULT_API_BASE = 'https://botapi.rubika.ir/v3';
const DEFAULT_SITE_URL = 'https://nexus-arena131.vercel.app';
const DEFAULT_CHANNEL_USERNAME = 'WorldWar339';
const DEFAULT_BRAND_NAME = 'NEXUS ARENA';
const DEFAULT_BRAND_TAGLINE = 'THE WORLD OF STRATEGY';
const DEFAULT_FOUNDER = 'Reza';
const DEFAULT_TEAM = 'MafiaGANG TEAM';
const DEFAULT_SOCIAL_RUBIKA = '@MafiaGANG7 @MafiaGANG8';

const MAX_BODY_BYTES = 64 * 1024;
const MIN_SECRET_LENGTH = 16;

const PRIVATE_CHAT_RE = /^b0[A-Za-z0-9]{30}$/;
const CHANNEL_CHAT_RE = /^(?:c0|g0)[A-Za-z0-9]{30}$/;
const USER_ID_RE = /^u0[A-Za-z0-9]{30}$/;
const CHANNEL_USERNAME_RE = /^[A-Za-z0-9_]{3,32}$/;
const SAFE_ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const START_RE = /^\/start(?:@[A-Za-z0-9_]{1,64})?(?:\s|$)/i;

const CHECK_BUTTON_ID = 'check_membership';
const OPEN_SITE_BUTTON_ID = 'open_site';
const OFFICIAL_CHANNEL_BUTTON_ID = 'official_channel';
const JOIN_CHANNEL_BUTTON_ID = 'join_channel';

const PROCESSED_TTL_MS = 10 * 60 * 1000;
const START_RATE = { limit: 8, windowMs: 60 * 1000 };
const CHECK_RATE = { limit: 15, windowMs: 60 * 1000 };
const CHECK_COOLDOWN_MS = 3000;

/* وضعیت‌هایی که یعنی کاربر عضو کانال/چت نیست (روبیکا معمولاً INVALID_ACCESS با
   پیام «This user_id is not a member of the chat.» برمی‌گرداند؛ این مجموعه‌ها
   پاسخ‌های رایج دیگر را هم پوشش می‌دهند). هر خطای ناشناخته → fail-closed. */
const NON_MEMBER_API_STATUSES = new Set([
  'NOTCHATMEMBER', 'NOTMEMBER', 'USERNOTMEMBER', 'USERNOTCHATMEMBER',
  'NOTJOINED', 'NOTINCHAT', 'NOTINCHANNEL', 'CHATMEMBERNOTFOUND',
  'MEMBERNOTFOUND', 'USERISNOTMEMBER',
]);
const NON_MEMBER_STATUSES = new Set([
  'left', 'leaved', 'kicked', 'banned', 'removed', 'none', 'notmember',
  'notchatmember', 'nonmember', 'notjoined', 'notinchat', 'exmember',
]);
const NOT_MEMBER_MESSAGE_RE = /\bnot\s+(?:a\s+)?member\b|\bmember\s+not\s+found\b|\bnot\s+joined\b/i;

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/* ─────────── ابزارهای کوچک ─────────── */
function clampInt(n, a, b) {
  return Math.max(a, Math.min(b, Math.round(Number(n) || 0)));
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

function cleanLine(v, max) {
  return String(v ?? '')
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function safeErrorCode(v) {
  return String(v || 'unknown').replace(/[^A-Za-z0-9_]/g, '').slice(0, 64) || 'unknown';
}

function redactLog(text, cfg) {
  let s = String(text ?? '');
  [cfg?.token, cfg?.webhookSecret].forEach((secret) => {
    if (secret && secret.length >= 6) s = s.split(secret).join('***');
  });
  return s
    .replace(/([?&]secret=)[^&\s]+/gi, '$1***')
    .replace(/\s+/g, ' ')
    .slice(0, 300);
}

function logWarn(message, cfg) {
  console.warn('[rubika-bot]', redactLog(message, cfg));
}

function logError(message, cfg) {
  console.error('[rubika-bot]', redactLog(message, cfg));
}

function normalizeSiteUrl(raw) {
  const value = String(raw || '').trim() || DEFAULT_SITE_URL;
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return DEFAULT_SITE_URL;
    if (u.username || u.password) return DEFAULT_SITE_URL;
    u.hash = '';
    u.search = '';
    const out = u.toString().replace(/\/+$/, '');
    return out || DEFAULT_SITE_URL;
  } catch {
    return DEFAULT_SITE_URL;
  }
}

function normalizeChannelUsername(raw) {
  const v = String(raw || '').trim().replace(/^@+/, '');
  return CHANNEL_USERNAME_RE.test(v) ? v : DEFAULT_CHANNEL_USERNAME;
}

function normalizeApiBase(raw) {
  const v = String(raw || '').trim().replace(/\/+$/, '') || DEFAULT_API_BASE;
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return v;
  } catch {
    return '';
  }
}

/* ─────────── تنظیمات (فقط سرور) ─────────── */
export function getBotConfig(env = process.env) {
  const token = String(env.RUBIKA_BOT_TOKEN || env.RUBIKA_API_TOKEN || '').trim();
  const webhookSecret = String(env.RUBIKA_WEBHOOK_SECRET || '').trim();
  const rawChannelChatId = String(env.RUBIKA_CHAT_ID || env.RUBIKA_CHANNEL_ID || '').trim();
  const channelChatId = CHANNEL_CHAT_RE.test(rawChannelChatId) ? rawChannelChatId : '';
  const apiBase = normalizeApiBase(env.RUBIKA_API_BASE);
  const siteUrl = normalizeSiteUrl(env.APP_URL || env.SITE_URL || env.RUBIKA_BOT_PUBLIC_URL || DEFAULT_SITE_URL);

  // سقف ۶۰۰۰ms تا بدترین حالت (۳ فراخوانی پیاپی: بررسی + ارسال + ویرایش/حذف)
  // از maxDuration بیست‌ثانیه‌ای تابع Vercel رد نشود.
  const timeoutMs = clampInt(Number(env.RUBIKA_BOT_TIMEOUT_MS) || 5000, 2000, 6000);

  return {
    token,
    webhookSecret,
    channelChatId,
    channelUsername: normalizeChannelUsername(env.RUBIKA_CHANNEL_USERNAME || DEFAULT_CHANNEL_USERNAME),
    apiBase,
    siteUrl,
    brandName: cleanLine(env.BOT_BRAND_NAME, 80) || DEFAULT_BRAND_NAME,
    tagline: cleanLine(env.BOT_BRAND_TAGLINE, 120) || DEFAULT_BRAND_TAGLINE,
    founder: cleanLine(env.BOT_FOUNDER, 60) || DEFAULT_FOUNDER,
    team: cleanLine(env.BOT_TEAM, 80) || DEFAULT_TEAM,
    socialRubika: cleanLine(env.BOT_SOCIAL_RUBIKA, 120) || DEFAULT_SOCIAL_RUBIKA,
    timeoutMs,
    configured: Boolean(token && webhookSecret.length >= MIN_SECRET_LENGTH && channelChatId && apiBase),
  };
}

/* ─────────── متن‌ها و دکمه‌ها ─────────── */
function brandFooter(cfg) {
  return [
    `🌐 ${cfg.brandName} | ${cfg.tagline}`,
    `👑 Founder & Developer: ${cfg.founder}`,
    `🔥 Powered by: ${cfg.team}`,
    `🆔 Rubika: ${cfg.socialRubika}`,
  ].join('\n');
}

export function buildWelcomeText(cfg) {
  return [
    `👑 به ${cfg.brandName} خوش آمدی، فرمانده!`,
    '',
    `⚔️ ${cfg.tagline}`,
    `✅ عضویت تو در کانال رسمی @${cfg.channelUsername} تأیید شد.`,
    '',
    '🌐 سایت رسمی بازی:',
    cfg.siteUrl,
    '',
    `🚀 در ${cfg.brandName} نبرد کن، اتحاد بساز، بیانیه صادر کن و کشورها را فتح کن.`,
    '',
    brandFooter(cfg),
  ].join('\n');
}

function channelUrl(cfg) {
  return `https://rubika.ir/${cfg.channelUsername}`;
}

export function buildSiteLinkText(cfg) {
  return [
    `🌐 ورود به سایت بازی ${cfg.brandName}:`,
    cfg.siteUrl,
    '',
    brandFooter(cfg),
  ].join('\n');
}

export function buildChannelLinkText(cfg) {
  return [
    `📢 کانال رسمی ${cfg.brandName}:`,
    channelUrl(cfg),
    '',
    'بعد از عضویت، روی دکمهٔ «✅ عضو شدم | بررسی عضویت» بزن.',
  ].join('\n');
}

export function buildJoinPromptText(cfg, { notJoined = false } = {}) {
  const lines = [];
  if (notJoined) {
    lines.push('⛔ هنوز عضویت تو در کانال رسمی تأیید نشد.', '');
  }
  lines.push(
    `📢 برای استفاده از ربات ${cfg.brandName} ابتدا باید عضو کانال رسمی @${cfg.channelUsername} شوی.`,
    '',
    `🔗 لینک کانال رسمی:\n${channelUrl(cfg)}`,
    '',
    '1️⃣ روی دکمهٔ «📢 عضویت در کانال رسمی» بزن و عضو کانال شو.',
    '2️⃣ سپس روی دکمهٔ «✅ عضو شدم | بررسی عضویت» بزن.',
    '',
    '🔓 بعد از تأیید عضویت، لینک ورود به سایت بازی برایت ارسال می‌شود.',
    '',
    brandFooter(cfg),
  );
  return lines.join('\n');
}

export function buildRetryPromptText(cfg) {
  return [
    `⚠️ در حال حاضر امکان بررسی عضویت تو در کانال رسمی @${cfg.channelUsername} وجود ندارد.`,
    '',
    `🔗 لینک کانال رسمی:\n${channelUrl(cfg)}`,
    '',
    'لطفاً چند لحظهٔ دیگر دوباره تلاش کن. اگر هنوز عضو کانال نیستی، ابتدا از دکمهٔ زیر عضو شو و سپس روی «✅ عضو شدم | بررسی عضویت» بزن.',
    '',
    '🔒 تا زمان تأیید عضویت، لینک ورود به سایت نمایش داده نمی‌شود.',
    '',
    brandFooter(cfg),
  ].join('\n');
}

/* دکمه‌های Link/JoinChannel در API روبیکا برای بات‌ها با INVALID_INPUT رد می‌شوند
   (button_link غیر null پذیرفته نمی‌شود)؛ به‌جای آن از دکمه‌های Simple تأییدشده
   استفاده می‌کنیم و لینک‌ها را در متن پیام و در پاسخ به همان دکمه‌ها می‌فرستیم. */
export function buildMemberKeypad(cfg) {
  return {
    rows: [
      {
        buttons: [
          {
            id: OPEN_SITE_BUTTON_ID,
            type: 'Simple',
            button_text: '🌐 ورود به سایت بازی',
          },
        ],
      },
      {
        buttons: [
          {
            id: OFFICIAL_CHANNEL_BUTTON_ID,
            type: 'Simple',
            button_text: `📢 کانال رسمی @${cfg.channelUsername}`,
          },
        ],
      },
    ],
  };
}

export function buildJoinKeypad(cfg) {
  return {
    rows: [
      {
        buttons: [
          {
            id: JOIN_CHANNEL_BUTTON_ID,
            type: 'Simple',
            button_text: '📢 عضویت در کانال رسمی',
          },
        ],
      },
      {
        buttons: [
          {
            id: CHECK_BUTTON_ID,
            type: 'Simple',
            button_text: '✅ عضو شدم | بررسی عضویت',
          },
        ],
      },
    ],
  };
}

/* ─────────── فراخوانی API روبیکا ─────────── */
async function callRubika(cfg, method, payload) {
  let r;
  try {
    r = await fetch(`${cfg.apiBase}/${encodeURIComponent(cfg.token)}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload || {}),
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });
  } catch (e) {
    const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    return { ok: false, error: timeout ? 'timeout' : 'network', apiStatus: '', devMessage: '', data: null };
  }

  const raw = await r.text().catch(() => '');
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }

  if (!r.ok) {
    return { ok: false, error: `http_${r.status}`, apiStatus: '', devMessage: '', data };
  }
  if (!data || typeof data !== 'object' || data.status !== 'OK') {
    const apiStatus = String(data?.status || 'unknown').replace(/[^A-Za-z0-9_]/g, '').slice(0, 48) || 'unknown';
    const devMessage = String(data?.dev_message || data?.status_message || data?.message || '').slice(0, 400);
    return { ok: false, error: `api_${apiStatus}`, apiStatus, devMessage, data };
  }
  const inner = data.data && typeof data.data === 'object' && !Array.isArray(data.data) ? data.data : {};
  return { ok: true, error: '', apiStatus: 'OK', devMessage: '', data: inner };
}

/* ─────────── تشخیص عضویت (fail-closed) ─────────── */
function normalizeApiStatus(v) {
  return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function normalizeMemberStatus(v) {
  return String(v ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '');
}

/**
 * نتیجهٔ خام getChatMember را به یکی از سه حالت member / not_member / error تبدیل می‌کند.
 * فقط پاسخ صریح «عضو نیست» → not_member؛ هر خطای دیگر → error (هیچ لینکی ارسال نمی‌شود).
 */
export function classifyChatMember(result, expectedUserId) {
  if (!result || result.ok !== true) {
    const apiStatus = normalizeApiStatus(result?.apiStatus);
    const dev = String(result?.devMessage || '');
    if (apiStatus && NON_MEMBER_API_STATUSES.has(apiStatus)) {
      return { state: 'not_member', code: `api_${apiStatus}` };
    }
    // فقط پاسخ پاکت API (HTTP 200 با status غیر OK) از نظر پیام «عضو نیست» بررسی می‌شود؛
    // خطای HTTP/شبکه حتی اگر متن عجیبی داشته باشد → error (fail-closed).
    if (apiStatus && dev && NOT_MEMBER_MESSAGE_RE.test(dev)) {
      return { state: 'not_member', code: 'api_not_member_message' };
    }
    return { state: 'error', code: safeErrorCode(result?.error || 'membership_error') };
  }

  const member = result.data?.chat_member;
  if (!member || typeof member !== 'object' || Array.isArray(member)) {
    return { state: 'error', code: 'member_payload_missing' };
  }
  const memberUserId = member.user_id != null ? String(member.user_id) : '';
  if (memberUserId && memberUserId !== expectedUserId) {
    return { state: 'error', code: 'member_user_mismatch' };
  }
  const status = normalizeMemberStatus(member.status);
  if (NON_MEMBER_STATUSES.has(status)) {
    return { state: 'not_member', code: `member_${status}` };
  }
  return { state: 'member', code: `member_${status || 'ok'}` };
}

async function checkMembership(cfg, userId) {
  const res = await callRubika(cfg, 'getChatMember', {
    chat_id: cfg.channelChatId,
    user_id: userId,
  });
  return classifyChatMember(res, userId);
}

/* ─────────── ارسال پیام‌ها ─────────── */
async function sendWelcome(cfg, chatId, replyToMessageId) {
  const payload = {
    chat_id: chatId,
    text: buildWelcomeText(cfg),
    inline_keypad: buildMemberKeypad(cfg),
  };
  if (replyToMessageId) payload.reply_to_message_id = replyToMessageId;
  const res = await callRubika(cfg, 'sendMessage', payload);
  if (!res.ok) logError(`sendMessage(welcome) failed: ${safeErrorCode(res.error)}`, cfg);
  return res;
}

async function sendJoinPrompt(cfg, chatId, { replyToMessageId, notJoined = false } = {}) {
  const payload = {
    chat_id: chatId,
    text: buildJoinPromptText(cfg, { notJoined }),
    inline_keypad: buildJoinKeypad(cfg),
  };
  if (replyToMessageId) payload.reply_to_message_id = replyToMessageId;
  const res = await callRubika(cfg, 'sendMessage', payload);
  if (!res.ok) logError(`sendMessage(join_prompt) failed: ${safeErrorCode(res.error)}`, cfg);
  return res;
}

async function sendRetryPrompt(cfg, chatId, { replyToMessageId } = {}) {
  const payload = {
    chat_id: chatId,
    text: buildRetryPromptText(cfg),
    inline_keypad: buildJoinKeypad(cfg),
  };
  if (replyToMessageId) payload.reply_to_message_id = replyToMessageId;
  const res = await callRubika(cfg, 'sendMessage', payload);
  if (!res.ok) logError(`sendMessage(retry_prompt) failed: ${safeErrorCode(res.error)}`, cfg);
  return res;
}

async function sendSiteLink(cfg, chatId, { replyToMessageId } = {}) {
  const payload = {
    chat_id: chatId,
    text: buildSiteLinkText(cfg),
  };
  if (replyToMessageId) payload.reply_to_message_id = replyToMessageId;
  const res = await callRubika(cfg, 'sendMessage', payload);
  if (!res.ok) logError(`sendMessage(site_link) failed: ${safeErrorCode(res.error)}`, cfg);
  return res;
}

async function sendChannelLink(cfg, chatId, { replyToMessageId } = {}) {
  const payload = {
    chat_id: chatId,
    text: buildChannelLinkText(cfg),
  };
  if (replyToMessageId) payload.reply_to_message_id = replyToMessageId;
  const res = await callRubika(cfg, 'sendMessage', payload);
  if (!res.ok) logError(`sendMessage(channel_link) failed: ${safeErrorCode(res.error)}`, cfg);
  return res;
}

/* ─────────── ضدتکرار، هم‌زمانی و محدودیت نرخ (درون‌نمونه‌ای) ─────────── */
const processed = new Map();
const inflightUpdates = new Set();
const inflightInline = new Set();
const rateBuckets = new Map();
const cooldowns = new Map();

/** فقط برای تست‌ها: پاک‌کردن وضعیت درون‌حافظه‌ای. */
export function resetBotState() {
  processed.clear();
  inflightUpdates.clear();
  inflightInline.clear();
  rateBuckets.clear();
  cooldowns.clear();
}

function pruneExpired(map, now) {
  if (map.size < 2000) return;
  for (const [k, v] of map) {
    if (typeof v === 'number' && v <= now) map.delete(k);
  }
  while (map.size >= 4000) map.delete(map.keys().next().value);
}

function isProcessed(key) {
  const exp = processed.get(key);
  if (!exp) return false;
  if (exp <= Date.now()) { processed.delete(key); return false; }
  return true;
}

function markProcessed(key) {
  const now = Date.now();
  pruneExpired(processed, now);
  processed.set(key, now + PROCESSED_TTL_MS);
}

function allowRate(key, limit, windowMs) {
  const now = Date.now();
  if (rateBuckets.size > 4000) {
    for (const [k, v] of rateBuckets) {
      if (v.resetAt <= now) rateBuckets.delete(k);
    }
  }
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

function isInCooldown(key) {
  const until = cooldowns.get(key);
  if (!until) return false;
  if (until <= Date.now()) { cooldowns.delete(key); return false; }
  return true;
}

function setCooldown(key, ms) {
  if (!(ms > 0)) return;
  const now = Date.now();
  if (cooldowns.size > 4000) {
    for (const [k, v] of cooldowns) {
      if (v <= now) cooldowns.delete(k);
    }
  }
  cooldowns.set(key, now + ms);
}

/* ─────────── پردازش /start و StartedBot ─────────── */
async function handleStartForUser(cfg, { chatId, userId, messageId, replyToMessageId, dedupeKey }) {
  if (dedupeKey) {
    if (isProcessed(dedupeKey) || inflightUpdates.has(dedupeKey)) {
      return { handled: false, reason: 'duplicate' };
    }
    inflightUpdates.add(dedupeKey);
  }

  let completed = false;
  try {
    if (!allowRate(`start:${userId}`, START_RATE.limit, START_RATE.windowMs)) {
      completed = true;
      return { handled: false, reason: 'rate_limited' };
    }

    const member = await checkMembership(cfg, userId);
    let out;
    if (member.state === 'member') {
      const sent = await sendWelcome(cfg, chatId, replyToMessageId);
      out = { handled: true, state: 'member', sent: sent.ok, messageId };
    } else if (member.state === 'not_member') {
      const sent = await sendJoinPrompt(cfg, chatId, { replyToMessageId });
      out = { handled: true, state: 'not_member', sent: sent.ok, code: member.code, messageId };
    } else {
      logWarn(`membership check failed (${safeErrorCode(member.code)}); fail-closed retry prompt`, cfg);
      const sent = await sendRetryPrompt(cfg, chatId, { replyToMessageId });
      out = { handled: true, state: 'error', sent: sent.ok, code: member.code, messageId };
    }
    completed = true;
    return out;
  } finally {
    if (dedupeKey) {
      if (completed) markProcessed(dedupeKey);
      inflightUpdates.delete(dedupeKey);
    }
  }
}

function isEditedFlag(v) {
  return v === true || v === 1 || String(v).toLowerCase() === 'true';
}

async function handleNewMessage(cfg, update) {
  const msg = update.new_message;
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return { handled: false, reason: 'missing_message' };
  }
  if (isEditedFlag(msg.is_edited)) return { handled: false, reason: 'edited' };

  const chatId = String(update.chat_id || msg.chat_id || '').trim();
  if (!PRIVATE_CHAT_RE.test(chatId)) return { handled: false, reason: 'not_private_chat' };
  if (msg.chat_id && String(msg.chat_id).trim() !== chatId) {
    return { handled: false, reason: 'chat_mismatch' };
  }
  if (String(msg.sender_type || '').toLowerCase() !== 'user') {
    return { handled: false, reason: 'not_user' };
  }

  const text = String(msg.text || '').trim();
  if (!START_RE.test(text)) return { handled: false, reason: 'not_start' };

  const userId = String(msg.sender_id || '').trim();
  if (!USER_ID_RE.test(userId)) return { handled: false, reason: 'invalid_sender' };

  const messageId = String(msg.message_id || '').trim();
  if (!SAFE_ID_RE.test(messageId)) return { handled: false, reason: 'invalid_message_id' };

  return handleStartForUser(cfg, {
    chatId,
    userId,
    messageId,
    replyToMessageId: messageId,
    dedupeKey: `msg:${chatId}:${messageId}`,
  });
}

async function handleStartedBot(cfg, update) {
  const msg = update.new_message && typeof update.new_message === 'object' ? update.new_message : null;
  const chatId = String(update.chat_id || msg?.chat_id || '').trim();
  if (!PRIVATE_CHAT_RE.test(chatId)) return { handled: false, reason: 'not_private_chat' };

  let userId = USER_ID_RE.test(String(msg?.sender_id || '').trim())
    ? String(msg.sender_id).trim()
    : (USER_ID_RE.test(String(update.sender_id || '').trim()) ? String(update.sender_id).trim() : '');
  const messageId = SAFE_ID_RE.test(String(msg?.message_id || '').trim())
    ? String(msg.message_id).trim()
    : '';

  if (!userId) {
    const chatRes = await callRubika(cfg, 'getChat', { chat_id: chatId });
    if (chatRes.ok) {
      const resolved = String(chatRes.data?.chat?.user_id || '').trim();
      if (USER_ID_RE.test(resolved)) userId = resolved;
    } else {
      logWarn(`getChat failed during StartedBot: ${safeErrorCode(chatRes.error)}`, cfg);
    }
  }

  if (!userId) {
    // کاربر قابل تشخیص نیست → فقط پیام تلاش دوباره (بدون لینک) با دکمهٔ بررسی عضویت.
    if (!allowRate(`start-chat:${chatId}`, START_RATE.limit, START_RATE.windowMs)) {
      return { handled: false, reason: 'rate_limited' };
    }
    const sent = await sendRetryPrompt(cfg, chatId);
    return { handled: true, state: 'error', sent: sent.ok, code: 'user_unresolved' };
  }

  return handleStartForUser(cfg, {
    chatId,
    userId,
    messageId: messageId || undefined,
    replyToMessageId: undefined,
    dedupeKey: messageId ? `msg:${chatId}:${messageId}` : '',
  });
}

/* ─────────── پردازش کلیک روی دکمه‌های شیشه‌ای ─────────── */
async function handleInlineMessage(cfg, inline) {
  if (!inline || typeof inline !== 'object' || Array.isArray(inline)) {
    return { handled: false, reason: 'invalid_inline' };
  }
  const buttonId = String(inline.aux_data?.button_id ?? '').trim();
  const isCheck = buttonId === CHECK_BUTTON_ID;
  const isOpenSite = buttonId === OPEN_SITE_BUTTON_ID;
  const isJoin = buttonId === JOIN_CHANNEL_BUTTON_ID;
  const isOfficial = buttonId === OFFICIAL_CHANNEL_BUTTON_ID;
  if (!isCheck && !isOpenSite && !isJoin && !isOfficial) {
    return { handled: false, reason: 'unsupported_button' };
  }

  const chatId = String(inline.chat_id || '').trim();
  if (!PRIVATE_CHAT_RE.test(chatId)) return { handled: false, reason: 'not_private_chat' };
  const userId = String(inline.sender_id || '').trim();
  if (!USER_ID_RE.test(userId)) return { handled: false, reason: 'invalid_sender' };
  const messageId = String(inline.message_id || '').trim();
  if (!SAFE_ID_RE.test(messageId)) return { handled: false, reason: 'invalid_message_id' };

  const flightKey = `inline:${chatId}:${messageId}`;
  if (inflightInline.has(flightKey)) return { handled: false, reason: 'duplicate_inflight' };

  const isLinkAction = isJoin || isOfficial;
  const cooldownKey = isLinkAction ? `link:${userId}` : `check:${userId}`;
  if (isInCooldown(cooldownKey)) return { handled: false, reason: 'cooldown' };
  if (!allowRate(`${isLinkAction ? 'links' : 'checks'}:${userId}`, CHECK_RATE.limit, CHECK_RATE.windowMs)) {
    return { handled: false, reason: 'rate_limited' };
  }

  inflightInline.add(flightKey);
  setCooldown(cooldownKey, CHECK_COOLDOWN_MS);
  try {
    if (isJoin || isOfficial) {
      const sent = await sendChannelLink(cfg, chatId);
      return { handled: true, state: 'channel_link', sent: sent.ok, messageId };
    }

    const member = await checkMembership(cfg, userId);

    if (member.state === 'member') {
      if (isOpenSite) {
        const sent = await sendSiteLink(cfg, chatId);
        return { handled: true, state: 'member', sent: sent.ok, messageId };
      }
      const sent = await sendWelcome(cfg, chatId);
      if (!sent.ok) {
        logError(`welcome after check_membership failed: ${safeErrorCode(sent.error)}; keeping prompt`, cfg);
        return { handled: true, state: 'member', sent: false, messageId };
      }
      const del = await callRubika(cfg, 'deleteMessage', { chat_id: chatId, message_id: messageId });
      if (!del.ok) {
        logWarn(`deleteMessage after welcome failed: ${safeErrorCode(del.error)}`, cfg);
      }
      return { handled: true, state: 'member', sent: true, deleted: del.ok, messageId };
    }

    if (member.state === 'not_member') {
      if (isOpenSite) {
        const fallback = await sendJoinPrompt(cfg, chatId);
        return { handled: true, state: 'not_member', edited: false, sent: fallback.ok, messageId };
      }
      const text = buildJoinPromptText(cfg, { notJoined: true });
      const edited = await callRubika(cfg, 'editMessageText', { chat_id: chatId, message_id: messageId, text });
      if (edited.ok) {
        return { handled: true, state: 'not_member', edited: true, messageId };
      }
      logWarn(`editMessageText(not_joined) failed: ${safeErrorCode(edited.error)}; sending fallback prompt`, cfg);
      const fallback = await sendJoinPrompt(cfg, chatId, { notJoined: true });
      return { handled: true, state: 'not_member', edited: false, sent: fallback.ok, messageId };
    }

    if (isOpenSite) {
      logWarn(`membership re-check failed (${safeErrorCode(member.code)}) on open_site; fail-closed retry prompt`, cfg);
      const fallback = await sendRetryPrompt(cfg, chatId);
      return { handled: true, state: 'error', code: member.code, edited: false, sent: fallback.ok, messageId };
    }

    logWarn(`membership re-check failed (${safeErrorCode(member.code)}); fail-closed retry prompt`, cfg);
    const text = buildRetryPromptText(cfg);
    const edited = await callRubika(cfg, 'editMessageText', { chat_id: chatId, message_id: messageId, text });
    if (edited.ok) {
      return { handled: true, state: 'error', code: member.code, edited: true, messageId };
    }
    logWarn(`editMessageText(retry) failed: ${safeErrorCode(edited.error)}; sending fallback prompt`, cfg);
    const fallback = await sendRetryPrompt(cfg, chatId);
    return { handled: true, state: 'error', code: member.code, edited: false, sent: fallback.ok, messageId };
  } finally {
    inflightInline.delete(flightKey);
  }
}

/* ─────────── مسیریابی بدنهٔ وب‌هوک ─────────── */
async function processWebhookBody(body, cfg) {
  const update = body.update && typeof body.update === 'object' && !Array.isArray(body.update)
    ? body.update
    : body;

  const inline = (body.inline_message && typeof body.inline_message === 'object' && !Array.isArray(body.inline_message))
    ? body.inline_message
    : ((body.update?.inline_message && typeof body.update.inline_message === 'object' && !Array.isArray(body.update.inline_message))
      ? body.update.inline_message
      : null);
  if (inline) return handleInlineMessage(cfg, inline);

  if (!update || typeof update !== 'object' || Array.isArray(update)) {
    return { handled: false, reason: 'invalid_update' };
  }
  const type = String(update.type || '').trim();
  if (type === 'NewMessage' || (!type && update.new_message)) {
    return handleNewMessage(cfg, update);
  }
  if (type === 'StartedBot') {
    return handleStartedBot(cfg, update);
  }
  return { handled: false, reason: 'unsupported_update' };
}

/* ─────────── خواندن بدنه و احراز هویت وب‌هوک ─────────── */
async function readJsonBody(req) {
  try {
    // روی Vercel بدنهٔ JSON ممکن است پیش از رسیدن به تابع پردازش شده باشد.
    const pre = req.body;
    if (pre !== undefined && pre !== null) {
      if (typeof pre === 'object' && !Buffer.isBuffer(pre)) {
        // روی Vercel بدنهٔ خالی با Content-Type: application/json به‌صورت {} پیش‌پردازش
        // می‌شود؛ با بررسی Content-Length آن را از JSON معتبر «{}» جدا می‌کنیم.
        const headers = req.headers && typeof req.headers === 'object' ? req.headers : {};
        const rawLength = headers['content-length'] ?? headers['Content-Length'];
        const parsedLength = rawLength === undefined || rawLength === null || rawLength === '' ? null : Number(rawLength);
        const isChunked = Boolean(headers['transfer-encoding'] || headers['Transfer-Encoding']);
        if (Object.keys(pre).length === 0 && (parsedLength === 0 || (parsedLength === null && !isChunked))) {
          throw httpError(400, 'empty_body');
        }
        let size;
        try { size = Buffer.byteLength(JSON.stringify(pre) ?? '', 'utf8'); } catch { throw httpError(400, 'invalid_json'); }
        if (size > MAX_BODY_BYTES) throw httpError(413, 'payload_too_large');
        return pre;
      }
      const buf = Buffer.isBuffer(pre) ? pre : Buffer.from(String(pre), 'utf8');
      if (buf.length > MAX_BODY_BYTES) throw httpError(413, 'payload_too_large');
      const s = buf.toString('utf8');
      if (!s.trim()) throw httpError(400, 'empty_body');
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
    throw httpError(400, 'invalid_json');
  }
}

function extractWebhookSecret(req) {
  let secret = '';
  const rawUrl = String(req.url || req.originalUrl || '');
  if (rawUrl) {
    try { secret = new URL(rawUrl, 'http://localhost').searchParams.get('secret') || ''; } catch { secret = ''; }
  }
  if (!secret && req.query && typeof req.query === 'object') {
    const q = req.query.secret;
    if (typeof q === 'string') secret = q;
    else if (Array.isArray(q) && typeof q[0] === 'string') secret = q[0];
  }
  return secret;
}

function secureEqual(provided, expected) {
  const a = crypto.createHash('sha256').update(String(provided ?? ''), 'utf8').digest();
  const b = crypto.createHash('sha256').update(String(expected ?? ''), 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

/* ─────────── هندلر اصلی ─────────── */
export async function handleRubikaBot(req, res) {
  const cfg = getBotConfig(process.env);
  try {
    if (String(req.method || '').toUpperCase() !== 'POST') {
      return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
    }
    if (!cfg.configured) {
      return sendJson(res, 503, { ok: false, error: 'bot_not_configured' });
    }
    if (!secureEqual(extractWebhookSecret(req), cfg.webhookSecret)) {
      return sendJson(res, 401, { ok: false, error: 'unauthorized' });
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (e) {
      const status = e?.status === 413 ? 413 : 400;
      return sendJson(res, status, { ok: false, error: e?.code || (status === 413 ? 'payload_too_large' : 'invalid_json') });
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendJson(res, 400, { ok: false, error: 'invalid_body' });
    }

    try {
      await processWebhookBody(body, cfg);
    } catch (e) {
      logError(`unexpected processing error: ${safeErrorCode(e?.code || e?.name || 'error')}`, cfg);
      return sendJson(res, 500, { ok: false, error: 'internal_error' });
    }
    return sendJson(res, 200, { status: 'OK' });
  } catch (e) {
    logError(`handler error: ${safeErrorCode(e?.code || e?.name || 'error')}`, cfg);
    if (!res.headersSent) return sendJson(res, 500, { ok: false, error: 'internal_error' });
    return undefined;
  }
}

export default handleRubikaBot;
