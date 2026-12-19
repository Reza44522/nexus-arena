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
import { notifySeasonEventFromBot } from './notifyCore.js';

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

/* ─────────── پنل ادمین ربات ─────────── */
const ADMIN_COMMAND_RE = /^\/admin(?:@[A-Za-z0-9_]{1,64})?(?:\s|$)/i;
const CANCEL_RE = /^\/(?:cancel|لغو)(?:\s|$)/i;
const ADMIN_BUTTON_IDS = new Set([
  'adm_start', 'adm_end', 'adm_close', 'adm_reopen',
  'adm_toggle_reg', 'adm_toggle_login', 'adm_duration', 'adm_start_at',
  'adm_refresh', 'adm_logout', 'adm_login', 'adm_cancel', 'adm_cancel_login',
]);
const ADMIN_ACTION_BUTTONS = new Map([
  ['adm_start', 'start_now'],
  ['adm_end', 'end_now'],
  ['adm_close', 'close'],
  ['adm_reopen', 'reopen'],
  ['adm_toggle_reg', 'toggle_registration'],
  ['adm_toggle_login', 'toggle_login'],
]);
const SEASON_STATUS_FA = {
  active: 'فعال',
  waiting: 'در انتظار شروع',
  ended: 'پایان یافته',
  closed: 'بسته',
};

/* نشست ادمین ربات Stateless است: hash از secret سرور + شناسهٔ روبیکای ادمین + بازهٔ زمانی
   مشتق می‌شود و فقط hash در دیتابیس ذخیره می‌شود. بازهٔ ۴ساعته و ۴ کاندید (۱۶ ساعت)
   پوشش می‌دهند و انقضای واقعی نشست در دیتابیس ۱۲ ساعت است. */
const BOT_SESSION_SLOT_MS = 4 * 60 * 60 * 1000;
const BOT_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const BOT_SESSION_CANDIDATES = 4;
const ADMIN_TEXT_RATE = { limit: 30, windowMs: 60 * 1000 };
const ADMIN_CALLBACK_RATE = { limit: 40, windowMs: 60 * 1000 };
const ADMIN_CALLBACK_COOLDOWN_MS = 350;
const ADMIN_LOGIN_ATTEMPTS = { limit: 6, windowMs: 10 * 60 * 1000 };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_DURATION_SECONDS = 315360000;
const MIN_DURATION_SECONDS = 60;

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
  [cfg?.token, cfg?.webhookSecret, cfg?.supabaseAnonKey].forEach((secret) => {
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

  // پنل ادمین ربات با همان Supabase Auth سایت کار می‌کند؛ فقط کلید anon (عمومی) لازم است.
  const rawSupabaseUrl = String(env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  let supabaseUrl = '';
  try {
    const u = new URL(rawSupabaseUrl);
    if ((u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password) {
      supabaseUrl = rawSupabaseUrl;
    }
  } catch { supabaseUrl = ''; }
  const supabaseAnonKey = String(env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim();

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
    supabaseUrl,
    supabaseAnonKey,
    adminConfigured: Boolean(supabaseUrl && supabaseAnonKey && webhookSecret.length >= MIN_SECRET_LENGTH),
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

/* ═══════════════════════════════════════════════════════════════
   پنل ادمین ربات روبیکا
   ───────────────────────────────────────────────────────────────
   • ورود با همان ایمیل/رمز ادمین سایت از طریق Supabase Auth REST.
   • رمز عبور هرگز ذخیره/لاگ نمی‌شود و پیام آن فوراً حذف می‌شود.
   • ایمیل موقت با AES-256-GCM (کلید مشتق از RUBIKA_WEBHOOK_SECRET) رمز می‌شود.
   • نشست ربات Stateless است: HMAC(secret, user_id, slot) و فقط hash در DB.
   • همهٔ عملیات سیزن از RPCهای امن دیتابیس (10/11) عبور می‌کند.
   ═══════════════════════════════════════════════════════════════ */

const ADMIN_MSG = {
  notConfigured: '⚠️ پنل ادمین در حال حاضر پیکربندی نشده است.',
  loginUnavailable: '⚠️ ورود ادمین در حال حاضر ممکن نیست؛ کمی بعد دوباره تلاش کن.',
  badEmail: '⚠️ ایمیل نامعتبر است. لطفاً ایمیل ادمین را درست ارسال کن.',
  expired: '⌛ زمان ورود تمام شد. دوباره /admin را بفرست.',
  badCreds: '❌ ایمیل یا رمز عبور اشتباه است.\nبرای تلاش دوباره روی دکمهٔ زیر بزن یا /admin را بفرست.',
  notAdmin: '⛔ این حساب دسترسی ادمین ندارد.',
  throttled: '⏳ تلاش‌های ناموفق زیاد بود؛ ۱۰ دقیقهٔ دیگر دوباره تلاش کن.',
  sessionInvalid: '🔒 نشست ادمین منقضی یا نامعتبر است.\nبرای ورود مجدد /admin را بفرست.',
  serverUnavailable: '⚠️ ارتباط با سرور برقرار نشد؛ کمی بعد دوباره تلاش کن.',
  loggedOut: '🚪 از پنل ادمین خارج شدی.\nبرای ورود مجدد /admin را بفرست.',
  nothingToCancel: 'ℹ️ عملیاتی برای لغو وجود ندارد.',
  cancelled: '❌ عملیات لغو شد.',
  loginCancelled: '❌ ورود ادمین لغو شد.',
};

function simpleButton(id, buttonText) {
  return { id, type: 'Simple', button_text: buttonText };
}

function toFaNumber(value) {
  return String(value).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
}

function normalizeDigits(value) {
  return String(value ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

function formatJalaliServer(value) {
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
  const s = clampInt(seconds ?? 2592000, MIN_DURATION_SECONDS, MAX_DURATION_SECONDS);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const parts = [];
  if (d) parts.push(`${toFaNumber(d)} روز`);
  if (h) parts.push(`${toFaNumber(h)} ساعت`);
  if (m) parts.push(`${toFaNumber(m)} دقیقه`);
  return parts.join(' و ') || '۱ دقیقه';
}

function effectiveSeasonStatus(season) {
  if (!season || typeof season !== 'object') return 'active';
  if (season.manual_state === 'closed') return 'closed';
  const now = Date.now();
  const starts = season.starts_at ? new Date(season.starts_at).getTime() : null;
  const ends = season.ends_at ? new Date(season.ends_at).getTime() : null;
  if (starts !== null && Number.isFinite(starts) && now < starts) return 'waiting';
  if (ends !== null && Number.isFinite(ends) && now >= ends) return 'ended';
  return 'active';
}

/* تبدیل تاریخ شمسی به میلادی — همان الگوریتم دقیق سمت کلاینت */
function jalaaliToGregorian(jy, jm, jd) {
  jy += 1595;
  let days =
    -355668 +
    365 * jy +
    ~~(jy / 33) * 8 +
    ~~(((jy % 33) + 3) / 4) +
    jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * ~~(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * ~~(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * ~~(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += ~~((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const salA = [0, 31, (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm;
  for (gm = 0; gm < 13 && gd > salA[gm]; gm++) gd -= salA[gm];
  return { gy, gm, gd };
}

function gregorianToJalaliParts(gy, gm, gd) {
  try {
    const parts = new Intl.DateTimeFormat('en-US-u-ca-persian', {
      year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'UTC',
    }).formatToParts(new Date(Date.UTC(gy, gm - 1, gd)));
    const get = (t) => Number((parts.find((p) => p.type === t) || {}).value);
    const jy = get('year');
    const jm = get('month');
    const jd = get('day');
    if (!jy || !jm || !jd) return null;
    return { jy, jm, jd };
  } catch {
    return null;
  }
}

/** ورودی مدت: «30d 12h 30m»، «30 12 30» (روز ساعت دقیقه) یا «30» (روز) */
export function parseDurationInput(raw) {
  let s = normalizeDigits(raw).toLowerCase().trim();
  if (!s || s.length > 80) return { ok: false, error: 'format' };
  s = s
    .replace(/روز/g, 'd')
    .replace(/ساعت/g, 'h')
    .replace(/دقیقه/g, 'm')
    .replace(/[،,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  s = s.replace(/(\d)\s+(d|day|days|h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/g, '$1$2');
  s = s.replace(/([a-z])(?=\d)/g, '$1 ');
  const tokens = s.split(' ').filter(Boolean);
  if (!tokens.length || tokens.length > 6) return { ok: false, error: 'format' };

  const units = {
    d: 'd', day: 'd', days: 'd',
    h: 'h', hr: 'h', hrs: 'h', hour: 'h', hours: 'h',
    m: 'm', min: 'm', mins: 'm', minute: 'm', minutes: 'm',
  };
  const values = { d: 0, h: 0, m: 0 };
  const plain = [];
  let hasUnit = false;
  let hasPlain = false;

  for (const token of tokens) {
    const withUnit = token.match(/^(\d+(?:\.\d+)?)([a-z]+)$/);
    if (withUnit) {
      const unit = units[withUnit[2]];
      if (!unit) return { ok: false, error: 'format' };
      hasUnit = true;
      values[unit] += Number(withUnit[1]);
      continue;
    }
    if (/^\d+(?:\.\d+)?$/.test(token)) {
      hasPlain = true;
      plain.push(Number(token));
      continue;
    }
    return { ok: false, error: 'format' };
  }

  if (hasUnit && hasPlain) return { ok: false, error: 'format' };
  if (!hasUnit) {
    if (plain.length === 1) values.d = plain[0];
    else if (plain.length === 2) { values.d = plain[0]; values.h = plain[1]; }
    else if (plain.length === 3) { values.d = plain[0]; values.h = plain[1]; values.m = plain[2]; }
    else return { ok: false, error: 'format' };
  }

  const total = Math.round(values.d * 86400 + values.h * 3600 + values.m * 60);
  if (!Number.isFinite(total) || total < MIN_DURATION_SECONDS || total > MAX_DURATION_SECONDS) {
    return { ok: false, error: 'range' };
  }
  return { ok: true, seconds: total };
}

/** ورودی زمان شروع: «1404/09/28 20:30» (شمسی) یا «2025-12-19 20:30» (میلادی) — به وقت تهران */
export function parseStartAtInput(raw) {
  const s = normalizeDigits(raw).trim().replace(/[،,]/g, ' ');
  if (!s || s.length > 60) return { ok: false, error: 'format' };
  const m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::\d{2})?)?$/);
  if (!m) return { ok: false, error: 'format' };

  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const hh = m[4] === undefined ? 0 : Number(m[4]);
  const mm = m[5] === undefined ? 0 : Number(m[5]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return { ok: false, error: 'format' };
  }

  let gy;
  let gm;
  let gd;
  if (y >= 1700) {
    gy = y; gm = mo; gd = d;
    const dt = new Date(Date.UTC(gy, gm - 1, gd));
    if (dt.getUTCFullYear() !== gy || dt.getUTCMonth() !== gm - 1 || dt.getUTCDate() !== gd) {
      return { ok: false, error: 'format' };
    }
  } else if (y >= 1200 && y <= 1600) {
    const g = jalaaliToGregorian(y, mo, d);
    const back = gregorianToJalaliParts(g.gy, g.gm, g.gd);
    if (!back || back.jy !== y || back.jm !== mo || back.jd !== d) {
      return { ok: false, error: 'format' };
    }
    gy = g.gy; gm = g.gm; gd = g.gd;
  } else {
    return { ok: false, error: 'format' };
  }

  // ساعت ایران = UTC+3:30 (بدون ساعت تابستانی)
  const ms = Date.UTC(gy, gm - 1, gd, hh, mm) - 3.5 * 3600000;
  const dt = new Date(ms);
  const year = dt.getUTCFullYear();
  if (!Number.isFinite(ms) || year < 2020 || year > 2100) {
    return { ok: false, error: 'range' };
  }
  return { ok: true, iso: dt.toISOString(), ms };
}

function deriveEmailKey(secret) {
  return crypto.createHmac('sha256', String(secret || '')).update('nx-bot-admin-email-key:v1', 'utf8').digest();
}

export function encryptAdminEmail(secret, email) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveEmailKey(secret), iv);
  const ciphertext = Buffer.concat([cipher.update(String(email), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${ciphertext.toString('base64url')}`;
}

export function decryptAdminEmail(secret, blob) {
  try {
    const parts = String(blob || '').split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveEmailKey(secret), iv);
    decipher.setAuthTag(tag);
    const out = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return out || null;
  } catch {
    return null;
  }
}

function sessionSlotAt(nowMs) {
  return Math.floor(nowMs / BOT_SESSION_SLOT_MS);
}

function sessionHash(secret, userId, slot) {
  return crypto
    .createHmac('sha256', String(secret || ''))
    .update(`nx-bot-admin-session:v1:${userId}:${slot}`, 'utf8')
    .digest('hex');
}

export function getAdminSessionProof(secret, userId, nowMs = Date.now()) {
  const slot = sessionSlotAt(nowMs);
  const candidates = [];
  for (let i = 0; i < BOT_SESSION_CANDIDATES; i++) {
    candidates.push(sessionHash(secret, userId, slot - i));
  }
  return {
    slot,
    hash: candidates[0],
    candidates,
    expiresAt: new Date(nowMs + BOT_SESSION_TTL_MS).toISOString(),
  };
}

async function supabaseRpc(cfg, fn, params, { token } = {}) {
  if (!cfg.adminConfigured) return { ok: false, error: 'admin_not_configured', data: null };
  let response;
  try {
    response = await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        apikey: cfg.supabaseAnonKey,
        authorization: `Bearer ${token || cfg.supabaseAnonKey}`,
      },
      body: JSON.stringify(params || {}),
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });
  } catch (e) {
    const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    return { ok: false, error: timeout ? 'timeout' : 'network', data: null };
  }
  const raw = await response.text().catch(() => '');
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  if (!response.ok) {
    return { ok: false, error: `rpc_http_${response.status}`, data: null };
  }
  return { ok: true, error: '', data };
}

async function supabasePasswordSignIn(cfg, email, password) {
  let response;
  try {
    response = await fetch(`${cfg.supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: cfg.supabaseAnonKey,
      },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });
  } catch (e) {
    const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    return { ok: false, error: timeout ? 'timeout' : 'network' };
  }
  const raw = await response.text().catch(() => '');
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  if (!response.ok) {
    const code = String(data?.error_code || data?.code || '').toLowerCase();
    const message = String(data?.msg || data?.error_description || data?.message || data?.error || '');
    const badCreds = (response.status === 400 || response.status === 401)
      && (code === 'invalid_credentials' || /invalid login credentials/i.test(message));
    return { ok: false, error: badCreds ? 'invalid_credentials' : `auth_http_${response.status}` };
  }
  const accessToken = typeof data?.access_token === 'string' ? data.access_token : '';
  if (accessToken.length < 20) return { ok: false, error: 'auth_bad_response' };
  return { ok: true, accessToken, userId: String(data?.user?.id || '') };
}

async function supabaseSignOut(cfg, accessToken) {
  if (!accessToken) return;
  try {
    await fetch(`${cfg.supabaseUrl}/auth/v1/logout`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: cfg.supabaseAnonKey,
        authorization: `Bearer ${accessToken}`,
      },
      body: '{}',
      signal: AbortSignal.timeout(Math.min(cfg.timeoutMs, 2500)),
    });
  } catch {
    /* best-effort */
  }
}

async function fetchSeasonState(cfg) {
  const res = await supabaseRpc(cfg, 'nx_season_state', {});
  return res.ok && res.data && typeof res.data === 'object' ? res.data : null;
}

async function checkAdminSession(cfg, userId, nowMs = Date.now()) {
  const proof = getAdminSessionProof(cfg.webhookSecret, userId, nowMs);
  const res = await supabaseRpc(cfg, 'nx_bot_session_check', {
    p_user: userId,
    p_hashes: proof.candidates,
  });
  if (!res.ok) {
    return { ok: false, error: res.error || 'network', proof, username: '', season: null };
  }
  if (!res.data || res.data.ok !== true) {
    return { ok: false, error: String(res.data?.error || 'session_invalid'), proof, username: '', season: null };
  }
  const season = (res.data.season && typeof res.data.season === 'object')
    ? res.data.season
    : await fetchSeasonState(cfg);
  return {
    ok: true,
    error: '',
    proof,
    username: cleanLine(res.data.username, 40),
    season,
  };
}

export function buildAdminPanelText(season, { username = '', notice = '' } = {}) {
  const s = season && typeof season === 'object' ? season : null;
  const lines = [];
  if (notice) lines.push(notice, '');
  lines.push('🛡️ پنل مدیریت NEXUS ARENA');
  if (username) lines.push(`👤 ادمین: ${cleanLine(username, 40)}`);
  lines.push('');

  if (!s) {
    lines.push('⚠️ وضعیت سیزن در دسترس نیست. دوباره تلاش کن.');
    return lines.join('\n');
  }

  const status = SEASON_STATUS_FA[s.status] || SEASON_STATUS_FA[effectiveSeasonStatus(s)] || '—';
  const registrationOpen = s.registration_open !== false;
  const loginOpen = s.login_open !== false;
  const playersAllowed = (s.status || effectiveSeasonStatus(s)) === 'active' && loginOpen;

  lines.push(
    '📊 وضعیت سیزن',
    `📌 نام: ${cleanLine(s.season_name, 80) || '—'}`,
    `📈 وضعیت: ${status}`,
    `🕒 شروع: ${s.starts_at ? formatJalaliServer(s.starts_at) : 'تعیین نشده'}`,
    `🏁 پایان: ${s.ends_at ? formatJalaliServer(s.ends_at) : 'بدون پایان (باز)'}`,
    `⏱ مدت: ${formatDurationFa(s.duration_seconds ?? 2592000)}`,
    `📝 ثبت‌نام بازیکنان: ${registrationOpen ? 'باز ✅' : 'بسته ⛔'}`,
    `🔑 ورود بازیکنان: ${loginOpen ? 'باز ✅' : 'بسته ⛔'}`,
    `🎮 دسترسی بازیکنان: ${playersAllowed ? 'آزاد ✅' : 'مسدود ⛔'}`,
  );

  if (s.closed_message) {
    lines.push('', `💬 پیام بسته‌بودن: ${cleanLine(s.closed_message, 200)}`);
  }
  lines.push('', 'برای مدیریت از دکمه‌های زیر استفاده کن.');
  return lines.join('\n');
}

/* برچسب دکمه‌ها ثابت است تا با editMessageText (که فقط متن را عوض می‌کند)
   وضعیت پنل همیشه با دکمه‌های موجود هم‌خوان بماند. */
export function buildAdminPanelKeypad() {
  return {
    rows: [
      { buttons: [simpleButton('adm_start', '▶️ شروع همین حالا'), simpleButton('adm_end', '⏹ پایان همین حالا')] },
      { buttons: [simpleButton('adm_close', '🔒 بستن سیزن'), simpleButton('adm_reopen', '🔓 بازگشایی')] },
      { buttons: [simpleButton('adm_toggle_reg', '📝 تغییر ثبت‌نام'), simpleButton('adm_toggle_login', '🔑 تغییر ورود')] },
      { buttons: [simpleButton('adm_duration', '⏱ تنظیم مدت'), simpleButton('adm_start_at', '📅 زمان شروع')] },
      { buttons: [simpleButton('adm_refresh', '🔄 بروزرسانی'), simpleButton('adm_logout', '🚪 خروج')] },
    ],
  };
}

function buildCancelKeypad() {
  return { rows: [{ buttons: [simpleButton('adm_cancel', '❌ لغو')] }] };
}

function buildCancelLoginKeypad() {
  return { rows: [{ buttons: [simpleButton('adm_cancel_login', '❌ لغو ورود')] }] };
}

function buildLoginKeypad() {
  return { rows: [{ buttons: [simpleButton('adm_login', '🔐 ورود ادمین')] }] };
}

export function buildAdminEmailPromptText() {
  return [
    '🔐 ورود به پنل ادمین NEXUS ARENA',
    '',
    'ایمیل ادمین سایت را ارسال کن.',
    '⏳ این مرحله ۱۰ دقیقه اعتبار دارد و پیام ایمیل بعد از دریافت حذف می‌شود.',
  ].join('\n');
}

export function buildAdminPasswordPromptText() {
  return [
    '🔑 ایمیل دریافت شد.',
    '',
    'حالا رمز عبور ادمین را ارسال کن.',
    '🔒 پیام رمز بلافاصله بعد از خواندن حذف می‌شود و رمز عبور هرگز ذخیره نمی‌شود.',
  ].join('\n');
}

function buildDurationPromptText(season) {
  return [
    '⏱ تنظیم مدت سیزن',
    '',
    `مدت فعلی: ${formatDurationFa(season?.duration_seconds ?? 2592000)}`,
    'مدت جدید را به یکی از شکل‌های زیر بفرست:',
    '• 30d 12h 30m  (روز / ساعت / دقیقه)',
    '• 30 12 30  (روز ساعت دقیقه)',
    '• 30  (فقط تعداد روز)',
    '',
    '⚠️ با تغییر مدت، زمان پایان = زمان شروع + مدت محاسبه می‌شود.',
  ].join('\n');
}

function buildStartAtPromptText(season) {
  return [
    '📅 تنظیم زمان شروع سیزن',
    '',
    `شروع فعلی: ${season?.starts_at ? formatJalaliServer(season.starts_at) : 'تعیین نشده'}`,
    `مدت فعلی: ${formatDurationFa(season?.duration_seconds ?? 2592000)}`,
    '',
    'تاریخ و ساعت شروع را به وقت تهران بفرست؛ مثال:',
    '• 1404/09/28 20:30  (شمسی)',
    '• 2025-12-19 20:30  (میلادی)',
    '',
    '⚠️ پایان سیزن = زمان شروع + مدت فعلی.',
  ].join('\n');
}

/* رویداد کانالی متناظر با تغییر دستی وضعیت سیزن (فقط در صورت تغییر واقعی وضعیت) */
function seasonEventForAction(action, nextStatus, prevStatus) {
  const next = String(nextStatus || '');
  const prev = String(prevStatus || '');
  if (!next || next === prev) return null;
  if (action === 'close') return next === 'closed' ? 'season_closed' : null;
  if (action === 'end_now') return next === 'ended' ? 'season_ended' : null;
  if (action === 'start_now') return (next === 'active' || next === 'waiting') ? 'season_opened' : null;
  if (action === 'reopen') {
    if (prev !== 'closed') return null;
    if (next === 'active' || next === 'waiting') return 'season_opened';
    if (next === 'ended') return 'season_ended';
  }
  return null;
}

function buildActionNotice(action, season) {
  switch (action) {
    case 'start_now': return '✅ سیزن همین حالا شروع شد.';
    case 'end_now': return '⏹ سیزن همین حالا پایان یافت.';
    case 'close': return '🔒 سیزن بسته شد و ورود/ثبت‌نام بازیکنان مسدود است.';
    case 'reopen': {
      const status = SEASON_STATUS_FA[season?.status] || SEASON_STATUS_FA[effectiveSeasonStatus(season)] || '—';
      return `🔓 حالت بستهٔ دستی برداشته شد؛ وضعیت فعلی: ${status}.`;
    }
    case 'toggle_registration':
      return `📝 ثبت‌نام بازیکنان ${season?.registration_open ? 'باز' : 'بسته'} شد.`;
    case 'toggle_login':
      return `🔑 ورود بازیکنان ${season?.login_open ? 'باز' : 'بسته'} شد.`;
    default:
      return '✅ اعمال شد.';
  }
}

async function sendAdminMessage(cfg, chatId, { text, keypad, replyToMessageId, logTag = 'admin' } = {}) {
  const payload = { chat_id: chatId, text };
  if (keypad) payload.inline_keypad = keypad;
  if (replyToMessageId) payload.reply_to_message_id = replyToMessageId;
  const res = await callRubika(cfg, 'sendMessage', payload);
  if (!res.ok) logError(`sendMessage(${logTag}) failed: ${safeErrorCode(res.error)}`, cfg);
  return res;
}

async function editAdminMessage(cfg, chatId, messageId, text) {
  return callRubika(cfg, 'editMessageText', { chat_id: chatId, message_id: messageId, text });
}

async function sendAdminPanel(cfg, chatId, { season, username = '', notice = '', replyToMessageId, logTag = 'admin_panel' } = {}) {
  return sendAdminMessage(cfg, chatId, {
    text: buildAdminPanelText(season, { username, notice }),
    keypad: buildAdminPanelKeypad(),
    replyToMessageId,
    logTag,
  });
}

async function updateAdminPanelMessage(cfg, chatId, messageId, { season, username = '', notice = '' }) {
  const text = buildAdminPanelText(season, { username, notice });
  const edited = await editAdminMessage(cfg, chatId, messageId, text);
  if (edited.ok) return { ok: true, edited: true };
  logWarn(`editMessageText(admin_panel) failed: ${safeErrorCode(edited.error)}; sending fresh panel`, cfg);
  const sent = await sendAdminPanel(cfg, chatId, { season, username, notice, logTag: 'admin_panel_fallback' });
  return { ok: sent.ok, edited: false };
}

async function runDeduped(dedupeKey, fn) {
  if (!dedupeKey) return fn();
  if (isProcessed(dedupeKey) || inflightUpdates.has(dedupeKey)) {
    return { handled: false, reason: 'duplicate' };
  }
  inflightUpdates.add(dedupeKey);
  let completed = false;
  try {
    const result = await fn();
    completed = true;
    return result;
  } finally {
    if (completed) markProcessed(dedupeKey);
    inflightUpdates.delete(dedupeKey);
  }
}

async function handleAdminCommand(cfg, { chatId, userId, messageId, replyToMessageId, dedupeKey }) {
  return runDeduped(dedupeKey, async () => {
    if (!allowRate(`admin-cmd:${userId}`, START_RATE.limit, START_RATE.windowMs)) {
      return { handled: false, reason: 'rate_limited' };
    }

    if (!cfg.adminConfigured) {
      logWarn('admin panel requested but Supabase env is not configured', cfg);
      const sent = await sendAdminMessage(cfg, chatId, {
        text: ADMIN_MSG.notConfigured,
        replyToMessageId,
        logTag: 'admin_not_configured',
      });
      return { handled: true, state: 'not_configured', sent: sent.ok, messageId };
    }

    const session = await checkAdminSession(cfg, userId);
    if (session.ok) {
      const sent = await sendAdminPanel(cfg, chatId, {
        season: session.season,
        username: session.username,
        notice: '✅ نشست ادمین فعال است.',
        replyToMessageId,
        logTag: 'admin_panel',
      });
      return { handled: true, state: 'admin_panel', sent: sent.ok, messageId };
    }
    if (session.error && session.error !== 'session_invalid') {
      logWarn(`admin session check failed: ${safeErrorCode(session.error)}`, cfg);
    }

    const begin = await supabaseRpc(cfg, 'nx_bot_login_begin', { p_user: userId, p_chat: chatId });
    if (!begin.ok || !begin.data || begin.data.ok !== true) {
      logWarn(`admin login begin failed: ${safeErrorCode(begin.data?.error || begin.error)}`, cfg);
      const sent = await sendAdminMessage(cfg, chatId, {
        text: ADMIN_MSG.loginUnavailable,
        replyToMessageId,
        logTag: 'admin_login_begin_fail',
      });
      return { handled: true, state: 'error', sent: sent.ok, messageId };
    }

    const sent = await sendAdminMessage(cfg, chatId, {
      text: buildAdminEmailPromptText(),
      keypad: buildCancelLoginKeypad(),
      replyToMessageId,
      logTag: 'admin_email_prompt',
    });
    return { handled: true, state: 'awaiting_email', sent: sent.ok, messageId };
  });
}

async function handleAdminEmail(cfg, { chatId, userId, messageId, text, replyToMessageId }) {
  const email = String(text || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) {
    const sent = await sendAdminMessage(cfg, chatId, {
      text: ADMIN_MSG.badEmail,
      keypad: buildCancelLoginKeypad(),
      replyToMessageId,
      logTag: 'admin_email_invalid',
    });
    return { handled: true, state: 'awaiting_email', sent: sent.ok, messageId };
  }

  const cipher = encryptAdminEmail(cfg.webhookSecret, email);
  const stored = await supabaseRpc(cfg, 'nx_bot_login_set_email', { p_user: userId, p_cipher: cipher });
  if (!stored.ok || !stored.data || stored.data.ok !== true) {
    const expired = stored.data?.error === 'state_not_found';
    if (!expired) logWarn(`admin login set_email failed: ${safeErrorCode(stored.data?.error || stored.error)}`, cfg);
    const sent = await sendAdminMessage(cfg, chatId, {
      text: expired ? ADMIN_MSG.expired : ADMIN_MSG.loginUnavailable,
      replyToMessageId,
      logTag: 'admin_set_email_fail',
    });
    return { handled: true, state: 'error', sent: sent.ok, messageId };
  }

  const sent = await sendAdminMessage(cfg, chatId, {
    text: buildAdminPasswordPromptText(),
    keypad: buildCancelLoginKeypad(),
    logTag: 'admin_password_prompt',
  });

  // حذف پیام ایمیل کاربر (best-effort) — بعد از ارسال پرامپت تا ارجاع پیام حذف‌شده نباشد.
  const deleted = await callRubika(cfg, 'deleteMessage', { chat_id: chatId, message_id: messageId });
  if (!deleted.ok) logWarn(`deleteMessage(admin_email) failed: ${safeErrorCode(deleted.error)}`, cfg);

  return { handled: true, state: 'awaiting_password', sent: sent.ok, messageId };
}

async function handleAdminPassword(cfg, { chatId, userId, messageId, rawText, emailCipher }) {
  // پیام رمز را قبل از هر کاری حذف کن؛ حتی اگر ورود ناموفق باشد.
  const deleted = await callRubika(cfg, 'deleteMessage', { chat_id: chatId, message_id: messageId });
  if (!deleted.ok) logWarn(`deleteMessage(admin_password) failed: ${safeErrorCode(deleted.error)}`, cfg);

  const password = String(rawText ?? '');
  if (!password || password.length > 256) {
    await supabaseRpc(cfg, 'nx_bot_login_clear', { p_user: userId });
    const sent = await sendAdminMessage(cfg, chatId, {
      text: ADMIN_MSG.badCreds,
      keypad: buildLoginKeypad(),
      logTag: 'admin_bad_password',
    });
    return { handled: true, state: 'login_failed', sent: sent.ok, messageId };
  }

  if (!allowRate(`admin-attempt:${userId}`, ADMIN_LOGIN_ATTEMPTS.limit, ADMIN_LOGIN_ATTEMPTS.windowMs)) {
    await supabaseRpc(cfg, 'nx_bot_login_clear', { p_user: userId });
    const sent = await sendAdminMessage(cfg, chatId, {
      text: ADMIN_MSG.throttled,
      logTag: 'admin_login_throttled',
    });
    return { handled: true, state: 'throttled', sent: sent.ok, messageId };
  }

  const email = decryptAdminEmail(cfg.webhookSecret, emailCipher);
  if (!email) {
    await supabaseRpc(cfg, 'nx_bot_login_clear', { p_user: userId });
    const sent = await sendAdminMessage(cfg, chatId, {
      text: ADMIN_MSG.expired,
      keypad: buildLoginKeypad(),
      logTag: 'admin_email_decrypt_fail',
    });
    return { handled: true, state: 'error', sent: sent.ok, messageId };
  }

  const auth = await supabasePasswordSignIn(cfg, email, password);
  if (!auth.ok) {
    await supabaseRpc(cfg, 'nx_bot_login_clear', { p_user: userId });
    if (auth.error !== 'invalid_credentials') {
      logWarn(`admin auth failed: ${safeErrorCode(auth.error)}`, cfg);
      const sent = await sendAdminMessage(cfg, chatId, {
        text: ADMIN_MSG.loginUnavailable,
        keypad: buildLoginKeypad(),
        logTag: 'admin_auth_fail',
      });
      return { handled: true, state: 'error', sent: sent.ok, messageId };
    }
    const sent = await sendAdminMessage(cfg, chatId, {
      text: ADMIN_MSG.badCreds,
      keypad: buildLoginKeypad(),
      logTag: 'admin_bad_creds',
    });
    return { handled: true, state: 'login_failed', sent: sent.ok, messageId };
  }

  const proof = getAdminSessionProof(cfg.webhookSecret, userId);
  const created = await supabaseRpc(cfg, 'nx_bot_session_create', {
    p_user: userId,
    p_token_hash: proof.hash,
    p_slot: proof.slot,
    p_expires_at: proof.expiresAt,
  }, { token: auth.accessToken });

  await supabaseSignOut(cfg, auth.accessToken);
  await supabaseRpc(cfg, 'nx_bot_login_clear', { p_user: userId });

  if (!created.ok || !created.data || created.data.ok !== true) {
    const code = created.data?.error || created.error;
    logWarn(`admin bot session create failed: ${safeErrorCode(code)}`, cfg);
    const notAdmin = created.data?.error === 'admin_required';
    const sent = await sendAdminMessage(cfg, chatId, {
      text: notAdmin ? ADMIN_MSG.notAdmin : ADMIN_MSG.loginUnavailable,
      keypad: buildLoginKeypad(),
      logTag: 'admin_session_create_fail',
    });
    return { handled: true, state: notAdmin ? 'not_admin' : 'error', sent: sent.ok, messageId };
  }

  const session = await checkAdminSession(cfg, userId);
  const season = session.ok ? session.season : await fetchSeasonState(cfg);
  const sent = await sendAdminPanel(cfg, chatId, {
    season,
    username: session.ok ? session.username : '',
    notice: '✅ ورود موفق! به پنل مدیریت خوش آمدی.',
    logTag: 'admin_panel_login',
  });
  return { handled: true, state: 'logged_in', sent: sent.ok, messageId };
}

async function handleFlowInput(cfg, { chatId, userId, messageId, text, replyToMessageId, flow, durationSeconds, proof }) {
  let patch;
  let okNotice;

  if (flow === 'duration') {
    const parsed = parseDurationInput(text);
    if (!parsed.ok) {
      const message = parsed.error === 'range'
        ? '⚠️ مدت سیزن باید بین ۱ دقیقه و ۱۰ سال باشد.\nدوباره بفرست؛ مثال: 30d 12h 30m'
        : '⚠️ فرمت مدت نامعتبر است.\nمثال: 30d 12h 30m یا 30 12 30 (روز ساعت دقیقه) یا 30';
      const sent = await sendAdminMessage(cfg, chatId, {
        text: message,
        keypad: buildCancelKeypad(),
        replyToMessageId,
        logTag: 'admin_duration_invalid',
      });
      return { handled: true, state: 'flow_duration', sent: sent.ok, messageId };
    }
    patch = { action: 'save', duration_seconds: parsed.seconds };
    okNotice = `✅ مدت سیزن روی ${formatDurationFa(parsed.seconds)} تنظیم شد.`;
  } else if (flow === 'start_at') {
    const parsed = parseStartAtInput(text);
    if (!parsed.ok) {
      const message = parsed.error === 'range'
        ? '⚠️ تاریخ خارج از محدودهٔ مجاز است (سال میلادی ۲۰۲۰ تا ۲۱۰۰).\nمثال: 1404/09/28 20:30'
        : '⚠️ فرمت تاریخ/ساعت نامعتبر است.\nمثال: 1404/09/28 20:30 یا 2025-12-19 20:30';
      const sent = await sendAdminMessage(cfg, chatId, {
        text: message,
        keypad: buildCancelKeypad(),
        replyToMessageId,
        logTag: 'admin_start_at_invalid',
      });
      return { handled: true, state: 'flow_start_at', sent: sent.ok, messageId };
    }
    const duration = clampInt(Number(durationSeconds) || 2592000, MIN_DURATION_SECONDS, MAX_DURATION_SECONDS);
    patch = { action: 'save', starts_at: parsed.iso, duration_seconds: duration };
    okNotice = `✅ زمان شروع روی ${formatJalaliServer(parsed.iso)} تنظیم شد؛ پایان: ${formatJalaliServer(new Date(parsed.ms + duration * 1000).toISOString())}.`;
  } else {
    return { handled: false, reason: 'unknown_flow' };
  }

  const res = await supabaseRpc(cfg, 'nx_bot_session_action', {
    p_user: userId,
    p_hashes: proof.candidates,
    p_patch: patch,
  });

  if (!res.ok) {
    logWarn(`admin flow action rpc failed: ${safeErrorCode(res.error)}`, cfg);
    const sent = await sendAdminMessage(cfg, chatId, {
      text: ADMIN_MSG.serverUnavailable,
      replyToMessageId,
      logTag: 'admin_flow_action_fail',
    });
    return { handled: true, state: 'error', sent: sent.ok, messageId };
  }
  if (!res.data || res.data.ok !== true) {
    if (res.data?.error === 'session_invalid') {
      const sent = await sendAdminMessage(cfg, chatId, {
        text: ADMIN_MSG.sessionInvalid,
        keypad: buildLoginKeypad(),
        replyToMessageId,
        logTag: 'admin_flow_session_invalid',
      });
      return { handled: true, state: 'session_invalid', sent: sent.ok, messageId };
    }
    const sent = await sendAdminMessage(cfg, chatId, {
      text: `⚠️ ${res.data?.error || 'عملیات ناموفق بود'}`,
      replyToMessageId,
      logTag: 'admin_flow_rejected',
    });
    return { handled: true, state: 'rejected', sent: sent.ok, messageId };
  }

  const session = await checkAdminSession(cfg, userId);
  const season = (res.data.season && typeof res.data.season === 'object')
    ? res.data.season
    : (session.ok ? session.season : await fetchSeasonState(cfg));
  const sent = await sendAdminPanel(cfg, chatId, {
    season,
    username: session.ok ? session.username : '',
    notice: okNotice,
    replyToMessageId,
    logTag: 'admin_flow_applied',
  });
  // تعیین/تغییر زمان شروع می‌تواند سیزن را فعال، در انتظار یا پایان‌یافته کند.
  if (flow === 'start_at' && season?.updated_at) {
    const st = String(season.status || '');
    const evt = (st === 'active' || st === 'waiting') ? 'season_opened' : (st === 'ended' ? 'season_ended' : null);
    if (evt) {
      await notifySeasonEventFromBot({
        event: evt,
        id: season.updated_at,
        botAuth: { user: userId, hashes: proof.candidates },
      });
    }
  }
  return { handled: true, state: 'flow_applied', status: res.data.status, sent: sent.ok, messageId };
}

async function handleAdminText(cfg, { chatId, userId, messageId, text, rawText, replyToMessageId, dedupeKey }) {
  if (!cfg.adminConfigured) return { handled: false, reason: 'ignored_text' };
  if (!allowRate(`admin-text:${userId}`, ADMIN_TEXT_RATE.limit, ADMIN_TEXT_RATE.windowMs)) {
    return { handled: false, reason: 'rate_limited' };
  }

  return runDeduped(dedupeKey, async () => {
    const login = await supabaseRpc(cfg, 'nx_bot_login_get_state', { p_user: userId });
    if (login.ok && login.data && login.data.ok === true
        && login.data.state && login.data.state !== 'none'
        && login.data.chat_id === chatId) {
      if (CANCEL_RE.test(text)) {
        await supabaseRpc(cfg, 'nx_bot_login_clear', { p_user: userId });
        const sent = await sendAdminMessage(cfg, chatId, {
          text: ADMIN_MSG.loginCancelled,
          replyToMessageId,
          logTag: 'admin_login_cancel',
        });
        return { handled: true, state: 'login_cancelled', sent: sent.ok, messageId };
      }
      if (login.data.state === 'awaiting_email') {
        return handleAdminEmail(cfg, { chatId, userId, messageId, text, replyToMessageId });
      }
      if (login.data.state === 'awaiting_password') {
        return handleAdminPassword(cfg, {
          chatId,
          userId,
          messageId,
          rawText,
          emailCipher: login.data.email_cipher,
        });
      }
    }

    const proof = getAdminSessionProof(cfg.webhookSecret, userId);
    const flow = await supabaseRpc(cfg, 'nx_bot_flow_get', { p_user: userId, p_hashes: proof.candidates });
    if (flow.ok && flow.data && flow.data.ok === true && flow.data.flow && flow.data.chat_id === chatId) {
      if (CANCEL_RE.test(text)) {
        const cleared = await supabaseRpc(cfg, 'nx_bot_flow_clear', { p_user: userId, p_hashes: proof.candidates });
        if (!cleared.ok || !cleared.data || cleared.data.ok !== true) {
          const invalid = cleared.ok && cleared.data?.error === 'session_invalid';
          if (!invalid) logWarn(`admin flow cancel failed: ${safeErrorCode(cleared.data?.error || cleared.error)}`, cfg);
          const sent = await sendAdminMessage(cfg, chatId, {
            text: invalid ? ADMIN_MSG.sessionInvalid : ADMIN_MSG.serverUnavailable,
            keypad: invalid ? buildLoginKeypad() : undefined,
            replyToMessageId,
            logTag: 'admin_flow_cancel',
          });
          return { handled: true, state: invalid ? 'session_invalid' : 'error', sent: sent.ok, messageId };
        }
        const sent = await sendAdminMessage(cfg, chatId, {
          text: cleared.data.cleared === false ? ADMIN_MSG.nothingToCancel : ADMIN_MSG.cancelled,
          replyToMessageId,
          logTag: 'admin_flow_cancel',
        });
        return { handled: true, state: 'flow_cancelled', sent: sent.ok, messageId };
      }
      return handleFlowInput(cfg, {
        chatId,
        userId,
        messageId,
        text,
        replyToMessageId,
        flow: flow.data.flow,
        durationSeconds: flow.data.duration_seconds,
        proof,
      });
    }

    return { handled: false, reason: 'ignored_text' };
  });
}

async function handleAdminInline(cfg, { buttonId, chatId, userId, messageId }) {
  if (!cfg.adminConfigured) {
    logWarn('admin callback received but Supabase env is not configured', cfg);
    return { handled: false, reason: 'admin_not_configured' };
  }

  const flightKey = `adm-inline:${chatId}:${messageId}:${buttonId}`;
  if (inflightInline.has(flightKey)) return { handled: false, reason: 'duplicate_inflight' };
  const cooldownKey = `adm-cb:${userId}`;
  if (isInCooldown(cooldownKey)) return { handled: false, reason: 'cooldown' };
  if (!allowRate(`adm-cb-rate:${userId}`, ADMIN_CALLBACK_RATE.limit, ADMIN_CALLBACK_RATE.windowMs)) {
    return { handled: false, reason: 'rate_limited' };
  }

  inflightInline.add(flightKey);
  setCooldown(cooldownKey, ADMIN_CALLBACK_COOLDOWN_MS);

  try {
    if (buttonId === 'adm_login') {
      const begin = await supabaseRpc(cfg, 'nx_bot_login_begin', { p_user: userId, p_chat: chatId });
      if (!begin.ok || !begin.data || begin.data.ok !== true) {
        const sent = await sendAdminMessage(cfg, chatId, {
          text: ADMIN_MSG.loginUnavailable,
          logTag: 'admin_login_begin_fail',
        });
        return { handled: true, state: 'error', sent: sent.ok, messageId };
      }
      const sent = await sendAdminMessage(cfg, chatId, {
        text: buildAdminEmailPromptText(),
        keypad: buildCancelLoginKeypad(),
        logTag: 'admin_email_prompt',
      });
      return { handled: true, state: 'awaiting_email', sent: sent.ok, messageId };
    }

    if (buttonId === 'adm_cancel_login') {
      await supabaseRpc(cfg, 'nx_bot_login_clear', { p_user: userId });
      const edited = await editAdminMessage(cfg, chatId, messageId, ADMIN_MSG.loginCancelled);
      if (!edited.ok) {
        await sendAdminMessage(cfg, chatId, { text: ADMIN_MSG.loginCancelled, logTag: 'admin_login_cancel' });
      }
      return { handled: true, state: 'login_cancelled', messageId };
    }

    if (buttonId === 'adm_cancel') {
      const proof = getAdminSessionProof(cfg.webhookSecret, userId);
      const cleared = await supabaseRpc(cfg, 'nx_bot_flow_clear', { p_user: userId, p_hashes: proof.candidates });
      if (!cleared.ok || !cleared.data || cleared.data.ok !== true) {
        const invalid = cleared.ok && cleared.data?.error === 'session_invalid';
        const sent = await sendAdminMessage(cfg, chatId, {
          text: invalid ? ADMIN_MSG.sessionInvalid : ADMIN_MSG.serverUnavailable,
          keypad: invalid ? buildLoginKeypad() : undefined,
          logTag: 'admin_flow_cancel_cb',
        });
        return { handled: true, state: invalid ? 'session_invalid' : 'error', sent: sent.ok, messageId };
      }
      const text = cleared.data.cleared === false ? ADMIN_MSG.nothingToCancel : ADMIN_MSG.cancelled;
      const edited = await editAdminMessage(cfg, chatId, messageId, text);
      if (!edited.ok) {
        await sendAdminMessage(cfg, chatId, { text, logTag: 'admin_flow_cancel_cb_msg' });
      }
      return { handled: true, state: 'flow_cancelled', cleared: cleared.data.cleared !== false, messageId };
    }

    const session = await checkAdminSession(cfg, userId);
    if (!session.ok) {
      const invalid = session.error === 'session_invalid';
      if (!invalid) logWarn(`admin session check failed: ${safeErrorCode(session.error)}`, cfg);
      const sent = await sendAdminMessage(cfg, chatId, {
        text: invalid ? ADMIN_MSG.sessionInvalid : ADMIN_MSG.serverUnavailable,
        keypad: invalid ? buildLoginKeypad() : undefined,
        logTag: 'admin_session_invalid',
      });
      return { handled: true, state: invalid ? 'session_invalid' : 'error', sent: sent.ok, messageId };
    }

    const { proof, username, season } = session;

    if (buttonId === 'adm_refresh') {
      const result = await updateAdminPanelMessage(cfg, chatId, messageId, {
        season,
        username,
        notice: '🔄 وضعیت بروزرسانی شد.',
      });
      return { handled: true, state: 'admin_panel', edited: result.edited, sent: result.ok, messageId };
    }

    if (buttonId === 'adm_logout') {
      await supabaseRpc(cfg, 'nx_bot_session_delete', { p_user: userId, p_hashes: proof.candidates });
      const deleted = await callRubika(cfg, 'deleteMessage', { chat_id: chatId, message_id: messageId });
      if (!deleted.ok) logWarn(`deleteMessage(admin_logout) failed: ${safeErrorCode(deleted.error)}`, cfg);
      const sent = await sendAdminMessage(cfg, chatId, {
        text: ADMIN_MSG.loggedOut,
        keypad: buildLoginKeypad(),
        logTag: 'admin_logout',
      });
      return { handled: true, state: 'logged_out', deleted: deleted.ok, sent: sent.ok, messageId };
    }

    if (buttonId === 'adm_duration' || buttonId === 'adm_start_at') {
      const flow = buttonId === 'adm_duration' ? 'duration' : 'start_at';
      const begin = await supabaseRpc(cfg, 'nx_bot_flow_begin', {
        p_user: userId,
        p_hashes: proof.candidates,
        p_chat: chatId,
        p_flow: flow,
      });
      if (!begin.ok || !begin.data || begin.data.ok !== true) {
        const invalid = begin.ok && begin.data?.error === 'session_invalid';
        const sent = await sendAdminMessage(cfg, chatId, {
          text: invalid ? ADMIN_MSG.sessionInvalid : ADMIN_MSG.serverUnavailable,
          keypad: invalid ? buildLoginKeypad() : undefined,
          logTag: 'admin_flow_begin_cb',
        });
        return { handled: true, state: invalid ? 'session_invalid' : 'error', sent: sent.ok, messageId };
      }
      const sent = await sendAdminMessage(cfg, chatId, {
        text: flow === 'duration' ? buildDurationPromptText(season) : buildStartAtPromptText(season),
        keypad: buildCancelKeypad(),
        logTag: `admin_${flow}_prompt`,
      });
      return { handled: true, state: `flow_${flow}`, sent: sent.ok, messageId };
    }

    const action = ADMIN_ACTION_BUTTONS.get(buttonId);
    if (!action) return { handled: false, reason: 'unsupported_button' };

    const res = await supabaseRpc(cfg, 'nx_bot_session_action', {
      p_user: userId,
      p_hashes: proof.candidates,
      p_patch: { action },
    });

    if (!res.ok) {
      logWarn(`admin action rpc failed: ${safeErrorCode(res.error)}`, cfg);
      const sent = await sendAdminMessage(cfg, chatId, {
        text: ADMIN_MSG.serverUnavailable,
        logTag: 'admin_action_fail',
      });
      return { handled: true, state: 'error', sent: sent.ok, messageId };
    }

    const data = res.data || {};
    if (data.ok !== true) {
      if (data.error === 'session_invalid') {
        const sent = await sendAdminMessage(cfg, chatId, {
          text: ADMIN_MSG.sessionInvalid,
          keypad: buildLoginKeypad(),
          logTag: 'admin_action_session_invalid',
        });
        return { handled: true, state: 'session_invalid', sent: sent.ok, messageId };
      }
      const currentSeason = (await fetchSeasonState(cfg)) || season;
      const result = await updateAdminPanelMessage(cfg, chatId, messageId, {
        season: currentSeason,
        username,
        notice: `⚠️ ${data.error || 'عملیات ناموفق بود'}`,
      });
      return { handled: true, state: 'rejected', edited: result.edited, sent: result.ok, messageId };
    }

    const newSeason = (data.season && typeof data.season === 'object')
      ? data.season
      : ((await fetchSeasonState(cfg)) || season);
    const result = await updateAdminPanelMessage(cfg, chatId, messageId, {
      season: newSeason,
      username,
      notice: buildActionNotice(action, newSeason),
    });
    const notifyEvt = seasonEventForAction(action, newSeason?.status, season?.status);
    if (notifyEvt && newSeason?.updated_at) {
      await notifySeasonEventFromBot({
        event: notifyEvt,
        id: newSeason.updated_at,
        botAuth: { user: userId, hashes: proof.candidates },
      });
    }
    return { handled: true, state: 'action_applied', action, status: data.status, edited: result.edited, sent: result.ok, messageId };
  } finally {
    inflightInline.delete(flightKey);
  }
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

  const rawText = String(msg.text ?? '');
  const text = rawText.trim();
  const isStart = START_RE.test(text);
  const isAdminCommand = ADMIN_COMMAND_RE.test(text);
  const isCancelCommand = CANCEL_RE.test(text);

  // پیام‌های متنی ساده فقط ممکن است ورودی جریان ورود ادمین یا تنظیم مدت/زمان باشند.
  // هر دستور ناشناختهٔ دیگری (مثل /help) نادیده گرفته می‌شود.
  if (!isStart && !isAdminCommand && !isCancelCommand) {
    if (!text || text.startsWith('/')) return { handled: false, reason: 'not_start' };
  }

  const userId = String(msg.sender_id || '').trim();
  if (!USER_ID_RE.test(userId)) return { handled: false, reason: 'invalid_sender' };

  const messageId = String(msg.message_id || '').trim();
  if (!SAFE_ID_RE.test(messageId)) return { handled: false, reason: 'invalid_message_id' };

  const dedupeKey = `msg:${chatId}:${messageId}`;

  if (isAdminCommand) {
    return handleAdminCommand(cfg, {
      chatId,
      userId,
      messageId,
      replyToMessageId: messageId,
      dedupeKey,
    });
  }

  if (isStart) {
    return handleStartForUser(cfg, {
      chatId,
      userId,
      messageId,
      replyToMessageId: messageId,
      dedupeKey,
    });
  }

  return handleAdminText(cfg, {
    chatId,
    userId,
    messageId,
    text,
    rawText,
    replyToMessageId: messageId,
    dedupeKey,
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

  if (ADMIN_BUTTON_IDS.has(buttonId)) {
    const adminChatId = String(inline.chat_id || '').trim();
    if (!PRIVATE_CHAT_RE.test(adminChatId)) return { handled: false, reason: 'not_private_chat' };
    const adminUserId = String(inline.sender_id || '').trim();
    if (!USER_ID_RE.test(adminUserId)) return { handled: false, reason: 'invalid_sender' };
    const adminMessageId = String(inline.message_id || '').trim();
    if (!SAFE_ID_RE.test(adminMessageId)) return { handled: false, reason: 'invalid_message_id' };
    return handleAdminInline(cfg, {
      buttonId,
      chatId: adminChatId,
      userId: adminUserId,
      messageId: adminMessageId,
    });
  }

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
