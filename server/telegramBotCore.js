/* ═══════════════════════════════════════════════════════════════
   NEXUS ARENA — هستهٔ سمت سرور ربات تلگرام (عضویت اجباری + پنل ادمین)
   ───────────────────────────────────────────────────────────────
   جریان کار:
     1) کاربر /start می‌فرستد.
     2) ربات با getChatMember عضویت او را در کانال رسمی تلگرام بررسی می‌کند.
     3) فقط اگر عضویت «تأیید» شود، پیام خوش‌آمد + لینک سایت + برندینگ ارسال می‌شود.
        اگر کاربر عضو نباشد، دعوت به عضویت + دکمهٔ «عضو شدم | بررسی عضویت».
        اگر بررسی عضویت خطا بدهد، fail-closed: هیچ لینکی ارسال نمی‌شود.
     4) کلیک روی دکمهٔ بررسی عضویت، عضویت را دوباره می‌سنجد: عضو شده → خوش‌آمد
        و حذف پیام قبلی؛ هنوز عضو نیست → ویرایش متن.
     5) پنل ادمین (/admin) دقیقاً مثل ربات روبیکا و روی همان RPCهای امن
        دیتابیس (11_bot_admin.sql) کار می‌کند. شناسه‌های عددی تلگرام به‌صورت
        قطعی (hash) به شناسه‌های سازگار با قالب روبیکا (u0.../b0...) نگاشت
        می‌شوند تا هیچ تغییر SQL جدیدی لازم نباشد.

   امنیت:
     • توکن، secret وب‌هوک و تنظیمات فقط از process.env سرور خوانده می‌شوند.
     • وب‌هوک فقط با هدر X-Telegram-Bot-Api-Secret-Token (یا ?secret=...) و
       مقایسهٔ timing-safe پذیرفته می‌شود.
     • فقط چت‌های خصوصی کاربران پردازش می‌شوند؛ پیام‌های گروه/کانال/ویرایش‌شده
       و ربات‌ها نادیده گرفته می‌شوند.
     • هیچ توکن/secret در پاسخ‌ها یا لاگ‌ها چاپ نمی‌شود.
   ═══════════════════════════════════════════════════════════════ */
import crypto from 'node:crypto';
import { notifySeasonEventFromBot } from './notifyCore.js';
import {
  parseDurationInput, parseStartAtInput, encryptAdminEmail, decryptAdminEmail,
  getAdminSessionProof, buildAdminPanelText, buildAdminPanelKeypad,
  buildAdminEmailPromptText, buildAdminPasswordPromptText,
} from './rubikaBotCore.js';

const DEFAULT_API_BASE = 'https://api.telegram.org';
const DEFAULT_SITE_URL = 'https://nexus-arena131.vercel.app';
const DEFAULT_CHANNEL_USERNAME = 'WorldWar333';
const DEFAULT_BRAND_NAME = 'NEXUS ARENA';
const DEFAULT_BRAND_TAGLINE = 'THE WORLD OF STRATEGY';
const DEFAULT_FOUNDER = 'Reza';
const DEFAULT_TEAM = 'MafiaGANG TEAM';

const MAX_BODY_BYTES = 64 * 1024;
const MIN_SECRET_LENGTH = 16;

const TELEGRAM_ID_RE = /^[1-9][0-9]{0,14}$/;
const MESSAGE_ID_RE = /^[1-9][0-9]{0,15}$/;
const CHANNEL_USERNAME_RE = /^[A-Za-z0-9_]{4,32}$/;
const CHANNEL_REF_RE = /^(?:@[A-Za-z0-9_]{4,32}|-?[0-9]{5,20})$/;
const SAFE_QUERY_ID_RE = /^[A-Za-z0-9_.:-]{1,200}$/;
const START_RE = /^\/start(?:@[A-Za-z0-9_]{1,64})?(?:\s|$)/i;
const ADMIN_COMMAND_RE = /^\/admin(?:@[A-Za-z0-9_]{1,64})?(?:\s|$)/i;
const CANCEL_RE = /^\/(?:cancel|لغو)(?:@[A-Za-z0-9_]{1,64})?(?:\s|$)/i;

const CHECK_BUTTON_ID = 'check_membership';
const OPEN_SITE_BUTTON_ID = 'open_site';
const OFFICIAL_CHANNEL_BUTTON_ID = 'official_channel';
const JOIN_CHANNEL_BUTTON_ID = 'join_channel';

/* ─────────── پنل ادمین ربات (همان دکمه‌ها/قواعد ربات روبیکا) ─────────── */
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

const TG_NON_MEMBER_DESC_RE = /\buser\s+not\s+found\b|\bmember\s+not\s+found\b|\buser_not_participant\b/i;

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
    .replace(/\/bot[0-9A-Za-z:_-]{6,}\//g, '/bot***/')
    .replace(/([?&]secret=)[^&\s]+/gi, '$1***')
    .replace(/\s+/g, ' ')
    .slice(0, 300);
}

function logWarn(message, cfg) {
  console.warn('[telegram-bot]', redactLog(message, cfg));
}

function logError(message, cfg) {
  console.error('[telegram-bot]', redactLog(message, cfg));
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

function normalizeChannelRef(raw) {
  const v = String(raw || '').trim();
  return v && CHANNEL_REF_RE.test(v) ? v : '';
}

function normalizeChannelUrl(raw, username) {
  const value = String(raw || '').trim();
  if (value) {
    try {
      const u = new URL(value);
      if ((u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password) {
        return u.toString().replace(/\/+$/, '');
      }
    } catch { /* fall through */ }
  }
  return `https://t.me/${username}`;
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

function tgChannelId(ref) {
  const s = String(ref || '');
  return /^-?[0-9]+$/.test(s) ? Number(s) : s;
}

/* ─────────── تنظیمات (فقط سرور) ─────────── */
export function getTelegramBotConfig(env = process.env) {
  const token = String(env.TELEGRAM_BOT_TOKEN || env.TELEGRAM_BOT_API_TOKEN || '').trim();
  const webhookSecret = String(env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  const rawChannelRef = String(env.TELEGRAM_CHANNEL_ID || env.TELEGRAM_CHAT_ID || '').trim();
  const explicitUsername = String(env.TELEGRAM_CHANNEL_USERNAME || '').trim();
  const channelUsername = normalizeChannelUsername(
    explicitUsername || (rawChannelRef.startsWith('@') ? rawChannelRef.slice(1) : '') || DEFAULT_CHANNEL_USERNAME,
  );
  const channelChatRef = normalizeChannelRef(rawChannelRef) || `@${channelUsername}`;
  const channelUrl = normalizeChannelUrl(env.TELEGRAM_CHANNEL_URL, channelUsername);
  const apiBase = normalizeApiBase(env.TELEGRAM_API_BASE);
  const siteUrl = normalizeSiteUrl(env.APP_URL || env.SITE_URL || env.TELEGRAM_BOT_PUBLIC_URL || DEFAULT_SITE_URL);
  const timeoutMs = clampInt(Number(env.TELEGRAM_BOT_TIMEOUT_MS) || 5000, 2000, 6000);

  // پنل ادمین ربات با همان Supabase Auth سایت و فقط کلید anon عمومی کار می‌کند.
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
    channelChatRef,
    channelUsername,
    channelUrl,
    apiBase,
    siteUrl,
    brandName: cleanLine(env.BOT_BRAND_NAME, 80) || DEFAULT_BRAND_NAME,
    tagline: cleanLine(env.BOT_BRAND_TAGLINE, 120) || DEFAULT_BRAND_TAGLINE,
    founder: cleanLine(env.BOT_FOUNDER, 60) || DEFAULT_FOUNDER,
    team: cleanLine(env.BOT_TEAM, 80) || DEFAULT_TEAM,
    timeoutMs,
    supabaseUrl,
    supabaseAnonKey,
    adminConfigured: Boolean(supabaseUrl && supabaseAnonKey && webhookSecret.length >= MIN_SECRET_LENGTH),
    configured: Boolean(token && webhookSecret.length >= MIN_SECRET_LENGTH && channelChatRef && apiBase),
  };
}

/* شناسه‌های عددی تلگرام → شناسه‌های قطعی سازگار با RPCهای ربات (u0.../b0...).
   خروجی همیشه با الگوهای ^u0[A-Za-z0-9]{30}$ و ^b0[A-Za-z0-9]{30}$ سازگار است. */
export function telegramSyntheticIds(userId, chatId) {
  const hash = (prefix, value) => crypto
    .createHash('sha256')
    .update(`nx-telegram-bot:v1:${prefix}:${String(value ?? '').trim()}`, 'utf8')
    .digest('hex')
    .slice(0, 30);
  return {
    userId: `u0${hash('user', userId)}`,
    chatId: `b0${hash('chat', chatId)}`,
  };
}

/* ─────────── متن‌ها و دکمه‌ها ─────────── */
function brandFooter(cfg) {
  return [
    `🌐 ${cfg.brandName} | ${cfg.tagline}`,
    `👑 Founder & Developer: ${cfg.founder}`,
    `🔥 Powered by: ${cfg.team}`,
    `📣 Telegram: @${cfg.channelUsername}`,
  ].join('\n');
}

export function buildTelegramWelcomeText(cfg) {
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

export function buildTelegramSiteLinkText(cfg) {
  return [
    `🌐 ورود به سایت بازی ${cfg.brandName}:`,
    cfg.siteUrl,
    '',
    brandFooter(cfg),
  ].join('\n');
}

export function buildTelegramChannelLinkText(cfg) {
  return [
    `📢 کانال رسمی ${cfg.brandName}:`,
    cfg.channelUrl,
    '',
    'بعد از عضویت، روی دکمهٔ «✅ عضو شدم | بررسی عضویت» بزن.',
  ].join('\n');
}

export function buildTelegramJoinPromptText(cfg, { notJoined = false } = {}) {
  const lines = [];
  if (notJoined) lines.push('⛔ هنوز عضویت تو در کانال رسمی تأیید نشد.', '');
  lines.push(
    `📢 برای استفاده از ربات ${cfg.brandName} ابتدا باید عضو کانال رسمی @${cfg.channelUsername} شوی.`,
    '',
    `🔗 لینک کانال رسمی:\n${cfg.channelUrl}`,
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

export function buildTelegramRetryPromptText(cfg) {
  return [
    `⚠️ در حال حاضر امکان بررسی عضویت تو در کانال رسمی @${cfg.channelUsername} وجود ندارد.`,
    '',
    `🔗 لینک کانال رسمی:\n${cfg.channelUrl}`,
    '',
    'لطفاً چند لحظهٔ دیگر دوباره تلاش کن. اگر هنوز عضو کانال نیستی، ابتدا از دکمهٔ زیر عضو شو و سپس روی «✅ عضو شدم | بررسی عضویت» بزن.',
    '',
    '🔒 تا زمان تأیید عضویت، لینک ورود به سایت نمایش داده نمی‌شود.',
    '',
    brandFooter(cfg),
  ].join('\n');
}

const urlButton = (text, url) => ({ text, url });
const cbButton = (text, callback_data) => ({ text, callback_data });
const inlineKeyboard = (rows) => ({ inline_keyboard: rows });

export function buildTelegramMemberKeyboard(cfg) {
  return inlineKeyboard([
    [urlButton('🌐 ورود به سایت بازی', cfg.siteUrl)],
    [urlButton(`📢 کانال رسمی @${cfg.channelUsername}`, cfg.channelUrl)],
  ]);
}

export function buildTelegramJoinKeyboard(cfg) {
  return inlineKeyboard([
    [urlButton('📢 عضویت در کانال رسمی', cfg.channelUrl)],
    [cbButton('✅ عضو شدم | بررسی عضویت', CHECK_BUTTON_ID)],
  ]);
}

/* تبدیل کیپد سبک روبیکا (rows/buttons/id/button_text) به inline_keyboard تلگرام */
function toTelegramKeyboard(rubikaKeypad) {
  const rows = [];
  for (const row of Array.isArray(rubikaKeypad?.rows) ? rubikaKeypad.rows : []) {
    const buttons = [];
    for (const b of Array.isArray(row?.buttons) ? row.buttons : []) {
      if (!b?.id || !b?.button_text) continue;
      buttons.push(cbButton(b.button_text, b.id));
    }
    if (buttons.length) rows.push(buttons);
  }
  return inlineKeyboard(rows);
}

const panelKeyboard = () => toTelegramKeyboard(buildAdminPanelKeypad());
const cancelKeyboard = () => inlineKeyboard([[cbButton('❌ لغو', 'adm_cancel')]]);
const cancelLoginKeyboard = () => inlineKeyboard([[cbButton('❌ لغو ورود', 'adm_cancel_login')]]);
const loginKeyboard = () => inlineKeyboard([[cbButton('🔐 ورود ادمین', 'adm_login')]]);

/* ─────────── فراخوانی API تلگرام ─────────── */
async function callTelegram(cfg, method, payload) {
  let r;
  try {
    r = await fetch(`${cfg.apiBase}/bot${cfg.token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload || {}),
      signal: AbortSignal.timeout(cfg.timeoutMs),
    });
  } catch (e) {
    const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    return { ok: false, error: timeout ? 'timeout' : 'network', errorCode: 0, description: '', data: null };
  }

  const raw = await r.text().catch(() => '');
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  const errorCode = Number(data?.error_code) || 0;
  const description = String(data?.description || '').slice(0, 300);

  if (!r.ok || !data || data.ok !== true) {
    const code = errorCode || r.status || 'error';
    return { ok: false, error: `api_${code}`, errorCode, description, data };
  }
  return { ok: true, error: '', errorCode: 0, description: '', data: data.result ?? null };
}

/* ─────────── تشخیص عضویت (fail-closed) ─────────── */
export function classifyTelegramMember(result, expectedUserId) {
  const expected = String(expectedUserId ?? '').trim();
  if (!result || result.ok !== true) {
    const code = Number(result?.errorCode) || 0;
    const desc = String(result?.description || '');
    if (code === 400 && TG_NON_MEMBER_DESC_RE.test(desc)) {
      return { state: 'not_member', code: 'api_user_not_found' };
    }
    return { state: 'error', code: safeErrorCode(result?.error || 'membership_error') };
  }

  const member = result.data;
  if (!member || typeof member !== 'object' || Array.isArray(member)) {
    return { state: 'error', code: 'member_payload_missing' };
  }
  const memberUserId = member.user?.id != null ? String(member.user.id) : '';
  if (memberUserId && expected && memberUserId !== expected) {
    return { state: 'error', code: 'member_user_mismatch' };
  }
  const status = String(member.status ?? '').trim().toLowerCase();
  if (status === 'creator' || status === 'administrator' || status === 'member') {
    return { state: 'member', code: `member_${status}` };
  }
  if (status === 'restricted') {
    return member.is_member === true
      ? { state: 'member', code: 'member_restricted' }
      : { state: 'not_member', code: 'member_restricted_left' };
  }
  if (status === 'left' || status === 'kicked') {
    return { state: 'not_member', code: `member_${status}` };
  }
  return { state: 'error', code: 'member_status_unknown' };
}

async function checkMembership(cfg, realUserId) {
  if (!TELEGRAM_ID_RE.test(String(realUserId || ''))) {
    return { state: 'error', code: 'invalid_user' };
  }
  const res = await callTelegram(cfg, 'getChatMember', {
    chat_id: tgChannelId(cfg.channelChatRef),
    user_id: Number(realUserId),
  });
  return classifyTelegramMember(res, String(realUserId));
}

/* ─────────── ارسال / ویرایش / حذف پیام ─────────── */
async function sendTelegramMessage(cfg, realChatId, { text, replyMarkup, replyToMessageId, logTag = 'message' } = {}) {
  const payload = { chat_id: Number(realChatId), text: String(text ?? ''), disable_web_page_preview: true };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  if (replyToMessageId && MESSAGE_ID_RE.test(String(replyToMessageId))) {
    payload.reply_parameters = { message_id: Number(replyToMessageId), allow_sending_without_reply: true };
  }
  const res = await callTelegram(cfg, 'sendMessage', payload);
  if (!res.ok) logError(`sendMessage(${logTag}) failed: ${safeErrorCode(res.error)}`, cfg);
  return res;
}

async function editTelegramMessage(cfg, realChatId, messageId, text, replyMarkup) {
  const payload = {
    chat_id: Number(realChatId),
    message_id: Number(messageId),
    text: String(text ?? ''),
    reply_markup: replyMarkup || { inline_keyboard: [] },
  };
  const res = await callTelegram(cfg, 'editMessageText', payload);
  if (!res.ok && /message is not modified/i.test(res.description || '')) {
    return { ok: true, error: '', errorCode: 0, description: '', data: null, unchanged: true };
  }
  return res;
}

async function deleteTelegramMessage(cfg, realChatId, messageId) {
  return callTelegram(cfg, 'deleteMessage', { chat_id: Number(realChatId), message_id: Number(messageId) });
}

async function answerCallback(cfg, callbackQueryId, text) {
  const payload = { callback_query_id: String(callbackQueryId) };
  if (text) payload.text = String(text).slice(0, 200);
  const res = await callTelegram(cfg, 'answerCallbackQuery', payload);
  if (!res.ok) logWarn(`answerCallbackQuery failed: ${safeErrorCode(res.error)}`, cfg);
  return res;
}

async function sendWelcome(cfg, realChatId, replyToMessageId) {
  return sendTelegramMessage(cfg, realChatId, {
    text: buildTelegramWelcomeText(cfg),
    replyMarkup: buildTelegramMemberKeyboard(cfg),
    replyToMessageId,
    logTag: 'welcome',
  });
}

async function sendJoinPrompt(cfg, realChatId, { replyToMessageId, notJoined = false } = {}) {
  return sendTelegramMessage(cfg, realChatId, {
    text: buildTelegramJoinPromptText(cfg, { notJoined }),
    replyMarkup: buildTelegramJoinKeyboard(cfg),
    replyToMessageId,
    logTag: 'join_prompt',
  });
}

async function sendRetryPrompt(cfg, realChatId, { replyToMessageId } = {}) {
  return sendTelegramMessage(cfg, realChatId, {
    text: buildTelegramRetryPromptText(cfg),
    replyMarkup: buildTelegramJoinKeyboard(cfg),
    replyToMessageId,
    logTag: 'retry_prompt',
  });
}

async function sendSiteLink(cfg, realChatId, { replyToMessageId } = {}) {
  return sendTelegramMessage(cfg, realChatId, {
    text: buildTelegramSiteLinkText(cfg),
    replyToMessageId,
    logTag: 'site_link',
  });
}

async function sendChannelLink(cfg, realChatId, { replyToMessageId } = {}) {
  return sendTelegramMessage(cfg, realChatId, {
    text: buildTelegramChannelLinkText(cfg),
    replyToMessageId,
    logTag: 'channel_link',
  });
}

/* ═══════════════════════════════════════════════════════════════
   پنل ادمین ربات تلگرام (همان منطق و همان RPCهای 11_bot_admin.sql)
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

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

function toFaNumber(value) {
  return String(value).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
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
  if (!response.ok) return { ok: false, error: `rpc_http_${response.status}`, data: null };
  return { ok: true, error: '', data };
}

async function supabasePasswordSignIn(cfg, email, password) {
  let response;
  try {
    response = await fetch(`${cfg.supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', apikey: cfg.supabaseAnonKey },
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

async function checkAdminSession(cfg, synUserId, nowMs = Date.now()) {
  const proof = getAdminSessionProof(cfg.webhookSecret, synUserId, nowMs);
  const res = await supabaseRpc(cfg, 'nx_bot_session_check', {
    p_user: synUserId,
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

async function sendAdminMessage(cfg, realChatId, { text, replyMarkup, replyToMessageId, logTag = 'admin' } = {}) {
  return sendTelegramMessage(cfg, realChatId, { text, replyMarkup, replyToMessageId, logTag });
}

async function sendAdminPanel(cfg, realChatId, { season, username = '', notice = '', replyToMessageId, logTag = 'admin_panel' } = {}) {
  return sendAdminMessage(cfg, realChatId, {
    text: buildAdminPanelText(season, { username, notice }),
    replyMarkup: panelKeyboard(),
    replyToMessageId,
    logTag,
  });
}

async function updateAdminPanelMessage(cfg, realChatId, messageId, { season, username = '', notice = '' }) {
  const text = buildAdminPanelText(season, { username, notice });
  const edited = await editTelegramMessage(cfg, realChatId, messageId, text, panelKeyboard());
  if (edited.ok) return { ok: true, edited: true };
  logWarn(`editMessageText(admin_panel) failed: ${safeErrorCode(edited.error)}; sending fresh panel`, cfg);
  const sent = await sendAdminPanel(cfg, realChatId, { season, username, notice, logTag: 'admin_panel_fallback' });
  return { ok: sent.ok, edited: false };
}

/* ─────────── جریان‌های ورود و پنل ادمین ─────────── */
async function handleAdminCommand(cfg, ctx, dedupeKey) {
  return runDeduped(dedupeKey, async () => {
    if (!allowRate(`tg-admin-cmd:${ctx.realUserId}`, START_RATE.limit, START_RATE.windowMs)) {
      return { handled: false, reason: 'rate_limited' };
    }

    if (!cfg.adminConfigured) {
      logWarn('admin panel requested but Supabase env is not configured', cfg);
      const sent = await sendAdminMessage(cfg, ctx.realChatId, {
        text: ADMIN_MSG.notConfigured,
        replyToMessageId: ctx.messageId,
        logTag: 'admin_not_configured',
      });
      return { handled: true, state: 'not_configured', sent: sent.ok, messageId: ctx.messageId };
    }

    const session = await checkAdminSession(cfg, ctx.synUserId);
    if (session.ok) {
      const sent = await sendAdminPanel(cfg, ctx.realChatId, {
        season: session.season,
        username: session.username,
        notice: '✅ نشست ادمین فعال است.',
        replyToMessageId: ctx.messageId,
        logTag: 'admin_panel',
      });
      return { handled: true, state: 'admin_panel', sent: sent.ok, messageId: ctx.messageId };
    }
    if (session.error && session.error !== 'session_invalid') {
      logWarn(`admin session check failed: ${safeErrorCode(session.error)}`, cfg);
    }

    const begin = await supabaseRpc(cfg, 'nx_bot_login_begin', {
      p_user: ctx.synUserId,
      p_chat: ctx.synChatId,
    });
    if (!begin.ok || !begin.data || begin.data.ok !== true) {
      logWarn(`admin login begin failed: ${safeErrorCode(begin.data?.error || begin.error)}`, cfg);
      const sent = await sendAdminMessage(cfg, ctx.realChatId, {
        text: ADMIN_MSG.loginUnavailable,
        replyToMessageId: ctx.messageId,
        logTag: 'admin_login_begin_fail',
      });
      return { handled: true, state: 'error', sent: sent.ok, messageId: ctx.messageId };
    }

    const sent = await sendAdminMessage(cfg, ctx.realChatId, {
      text: buildAdminEmailPromptText(),
      replyMarkup: cancelLoginKeyboard(),
      replyToMessageId: ctx.messageId,
      logTag: 'admin_email_prompt',
    });
    return { handled: true, state: 'awaiting_email', sent: sent.ok, messageId: ctx.messageId };
  });
}

async function handleAdminEmail(cfg, ctx) {
  const email = String(ctx.text || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) {
    const sent = await sendAdminMessage(cfg, ctx.realChatId, {
      text: ADMIN_MSG.badEmail,
      replyMarkup: cancelLoginKeyboard(),
      replyToMessageId: ctx.messageId,
      logTag: 'admin_email_invalid',
    });
    return { handled: true, state: 'awaiting_email', sent: sent.ok, messageId: ctx.messageId };
  }

  const cipher = encryptAdminEmail(cfg.webhookSecret, email);
  const stored = await supabaseRpc(cfg, 'nx_bot_login_set_email', {
    p_user: ctx.synUserId,
    p_cipher: cipher,
  });
  if (!stored.ok || !stored.data || stored.data.ok !== true) {
    const expired = stored.data?.error === 'state_not_found';
    if (!expired) logWarn(`admin login set_email failed: ${safeErrorCode(stored.data?.error || stored.error)}`, cfg);
    const sent = await sendAdminMessage(cfg, ctx.realChatId, {
      text: expired ? ADMIN_MSG.expired : ADMIN_MSG.loginUnavailable,
      replyToMessageId: ctx.messageId,
      logTag: 'admin_set_email_fail',
    });
    return { handled: true, state: 'error', sent: sent.ok, messageId: ctx.messageId };
  }

  const sent = await sendAdminMessage(cfg, ctx.realChatId, {
    text: buildAdminPasswordPromptText(),
    replyMarkup: cancelLoginKeyboard(),
    logTag: 'admin_password_prompt',
  });

  // حذف پیام ایمیل کاربر (best-effort) — بعد از ارسال پرامپت.
  const deleted = await deleteTelegramMessage(cfg, ctx.realChatId, ctx.messageId);
  if (!deleted.ok) logWarn(`deleteMessage(admin_email) failed: ${safeErrorCode(deleted.error)}`, cfg);

  return { handled: true, state: 'awaiting_password', sent: sent.ok, messageId: ctx.messageId };
}

async function handleAdminPassword(cfg, ctx, emailCipher) {
  // پیام رمز را قبل از هر کاری حذف کن؛ حتی اگر ورود ناموفق باشد.
  const deleted = await deleteTelegramMessage(cfg, ctx.realChatId, ctx.messageId);
  if (!deleted.ok) logWarn(`deleteMessage(admin_password) failed: ${safeErrorCode(deleted.error)}`, cfg);

  const password = String(ctx.rawText ?? '');
  if (!password || password.length > 256) {
    await supabaseRpc(cfg, 'nx_bot_login_clear', { p_user: ctx.synUserId });
    const sent = await sendAdminMessage(cfg, ctx.realChatId, {
      text: ADMIN_MSG.badCreds,
      replyMarkup: loginKeyboard(),
      logTag: 'admin_bad_password',
    });
    return { handled: true, state: 'login_failed', sent: sent.ok, messageId: ctx.messageId };
  }

  if (!allowRate(`tg-admin-attempt:${ctx.realUserId}`, ADMIN_LOGIN_ATTEMPTS.limit, ADMIN_LOGIN_ATTEMPTS.windowMs)) {
    await supabaseRpc(cfg, 'nx_bot_login_clear', { p_user: ctx.synUserId });
    const sent = await sendAdminMessage(cfg, ctx.realChatId, {
      text: ADMIN_MSG.throttled,
      logTag: 'admin_login_throttled',
    });
    return { handled: true, state: 'throttled', sent: sent.ok, messageId: ctx.messageId };
  }

  const email = decryptAdminEmail(cfg.webhookSecret, emailCipher);
  if (!email) {
    await supabaseRpc(cfg, 'nx_bot_login_clear', { p_user: ctx.synUserId });
    const sent = await sendAdminMessage(cfg, ctx.realChatId, {
      text: ADMIN_MSG.expired,
      replyMarkup: loginKeyboard(),
      logTag: 'admin_email_decrypt_fail',
    });
    return { handled: true, state: 'error', sent: sent.ok, messageId: ctx.messageId };
  }

  const auth = await supabasePasswordSignIn(cfg, email, password);
  if (!auth.ok) {
    await supabaseRpc(cfg, 'nx_bot_login_clear', { p_user: ctx.synUserId });
    if (auth.error !== 'invalid_credentials') {
      logWarn(`admin auth failed: ${safeErrorCode(auth.error)}`, cfg);
      const sent = await sendAdminMessage(cfg, ctx.realChatId, {
        text: ADMIN_MSG.loginUnavailable,
        replyMarkup: loginKeyboard(),
        logTag: 'admin_auth_fail',
      });
      return { handled: true, state: 'error', sent: sent.ok, messageId: ctx.messageId };
    }
    const sent = await sendAdminMessage(cfg, ctx.realChatId, {
      text: ADMIN_MSG.badCreds,
      replyMarkup: loginKeyboard(),
      logTag: 'admin_bad_creds',
    });
    return { handled: true, state: 'login_failed', sent: sent.ok, messageId: ctx.messageId };
  }

  const proof = getAdminSessionProof(cfg.webhookSecret, ctx.synUserId);
  const created = await supabaseRpc(cfg, 'nx_bot_session_create', {
    p_user: ctx.synUserId,
    p_token_hash: proof.hash,
    p_slot: proof.slot,
    p_expires_at: proof.expiresAt,
  }, { token: auth.accessToken });

  await supabaseSignOut(cfg, auth.accessToken);
  await supabaseRpc(cfg, 'nx_bot_login_clear', { p_user: ctx.synUserId });

  if (!created.ok || !created.data || created.data.ok !== true) {
    const code = created.data?.error || created.error;
    logWarn(`admin bot session create failed: ${safeErrorCode(code)}`, cfg);
    const notAdmin = created.data?.error === 'admin_required';
    const sent = await sendAdminMessage(cfg, ctx.realChatId, {
      text: notAdmin ? ADMIN_MSG.notAdmin : ADMIN_MSG.loginUnavailable,
      replyMarkup: loginKeyboard(),
      logTag: 'admin_session_create_fail',
    });
    return { handled: true, state: notAdmin ? 'not_admin' : 'error', sent: sent.ok, messageId: ctx.messageId };
  }

  const session = await checkAdminSession(cfg, ctx.synUserId);
  const season = session.ok ? session.season : await fetchSeasonState(cfg);
  const sent = await sendAdminPanel(cfg, ctx.realChatId, {
    season,
    username: session.ok ? session.username : '',
    notice: '✅ ورود موفق! به پنل مدیریت خوش آمدی.',
    logTag: 'admin_panel_login',
  });
  return { handled: true, state: 'logged_in', sent: sent.ok, messageId: ctx.messageId };
}

async function handleFlowInput(cfg, ctx, { flow, durationSeconds, proof }) {
  let patch;
  let okNotice;

  if (flow === 'duration') {
    const parsed = parseDurationInput(ctx.text);
    if (!parsed.ok) {
      const message = parsed.error === 'range'
        ? '⚠️ مدت سیزن باید بین ۱ دقیقه و ۱۰ سال باشد.\nدوباره بفرست؛ مثال: 30d 12h 30m'
        : '⚠️ فرمت مدت نامعتبر است.\nمثال: 30d 12h 30m یا 30 12 30 (روز ساعت دقیقه) یا 30';
      const sent = await sendAdminMessage(cfg, ctx.realChatId, {
        text: message,
        replyMarkup: cancelKeyboard(),
        replyToMessageId: ctx.messageId,
        logTag: 'admin_duration_invalid',
      });
      return { handled: true, state: 'flow_duration', sent: sent.ok, messageId: ctx.messageId };
    }
    patch = { action: 'save', duration_seconds: parsed.seconds };
    okNotice = `✅ مدت سیزن روی ${formatDurationFa(parsed.seconds)} تنظیم شد.`;
  } else if (flow === 'start_at') {
    const parsed = parseStartAtInput(ctx.text);
    if (!parsed.ok) {
      const message = parsed.error === 'range'
        ? '⚠️ تاریخ خارج از محدودهٔ مجاز است (سال میلادی ۲۰۲۰ تا ۲۱۰۰).\nمثال: 1404/09/28 20:30'
        : '⚠️ فرمت تاریخ/ساعت نامعتبر است.\nمثال: 1404/09/28 20:30 یا 2025-12-19 20:30';
      const sent = await sendAdminMessage(cfg, ctx.realChatId, {
        text: message,
        replyMarkup: cancelKeyboard(),
        replyToMessageId: ctx.messageId,
        logTag: 'admin_start_at_invalid',
      });
      return { handled: true, state: 'flow_start_at', sent: sent.ok, messageId: ctx.messageId };
    }
    const duration = clampInt(Number(durationSeconds) || 2592000, MIN_DURATION_SECONDS, MAX_DURATION_SECONDS);
    patch = { action: 'save', starts_at: parsed.iso, duration_seconds: duration };
    okNotice = `✅ زمان شروع روی ${formatJalaliServer(parsed.iso)} تنظیم شد؛ پایان: ${formatJalaliServer(new Date(parsed.ms + duration * 1000).toISOString())}.`;
  } else {
    return { handled: false, reason: 'unknown_flow' };
  }

  const res = await supabaseRpc(cfg, 'nx_bot_session_action', {
    p_user: ctx.synUserId,
    p_hashes: proof.candidates,
    p_patch: patch,
  });

  if (!res.ok) {
    logWarn(`admin flow action rpc failed: ${safeErrorCode(res.error)}`, cfg);
    const sent = await sendAdminMessage(cfg, ctx.realChatId, {
      text: ADMIN_MSG.serverUnavailable,
      replyToMessageId: ctx.messageId,
      logTag: 'admin_flow_action_fail',
    });
    return { handled: true, state: 'error', sent: sent.ok, messageId: ctx.messageId };
  }
  if (!res.data || res.data.ok !== true) {
    if (res.data?.error === 'session_invalid') {
      const sent = await sendAdminMessage(cfg, ctx.realChatId, {
        text: ADMIN_MSG.sessionInvalid,
        replyMarkup: loginKeyboard(),
        replyToMessageId: ctx.messageId,
        logTag: 'admin_flow_session_invalid',
      });
      return { handled: true, state: 'session_invalid', sent: sent.ok, messageId: ctx.messageId };
    }
    const sent = await sendAdminMessage(cfg, ctx.realChatId, {
      text: `⚠️ ${res.data?.error || 'عملیات ناموفق بود'}`,
      replyToMessageId: ctx.messageId,
      logTag: 'admin_flow_rejected',
    });
    return { handled: true, state: 'rejected', sent: sent.ok, messageId: ctx.messageId };
  }

  const session = await checkAdminSession(cfg, ctx.synUserId);
  const season = (res.data.season && typeof res.data.season === 'object')
    ? res.data.season
    : (session.ok ? session.season : await fetchSeasonState(cfg));
  const sent = await sendAdminPanel(cfg, ctx.realChatId, {
    season,
    username: session.ok ? session.username : '',
    notice: okNotice,
    replyToMessageId: ctx.messageId,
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
        botAuth: { user: ctx.synUserId, hashes: proof.candidates },
      });
    }
  }
  return { handled: true, state: 'flow_applied', status: res.data.status, sent: sent.ok, messageId: ctx.messageId };
}

async function handleAdminText(cfg, ctx, dedupeKey) {
  if (!cfg.adminConfigured) return { handled: false, reason: 'ignored_text' };
  if (!allowRate(`tg-admin-text:${ctx.realUserId}`, ADMIN_TEXT_RATE.limit, ADMIN_TEXT_RATE.windowMs)) {
    return { handled: false, reason: 'rate_limited' };
  }

  return runDeduped(dedupeKey, async () => {
    const login = await supabaseRpc(cfg, 'nx_bot_login_get_state', { p_user: ctx.synUserId });
    if (login.ok && login.data && login.data.ok === true
        && login.data.state && login.data.state !== 'none'
        && login.data.chat_id === ctx.synChatId) {
      if (CANCEL_RE.test(ctx.text)) {
        await supabaseRpc(cfg, 'nx_bot_login_clear', { p_user: ctx.synUserId });
        const sent = await sendAdminMessage(cfg, ctx.realChatId, {
          text: ADMIN_MSG.loginCancelled,
          replyToMessageId: ctx.messageId,
          logTag: 'admin_login_cancel',
        });
        return { handled: true, state: 'login_cancelled', sent: sent.ok, messageId: ctx.messageId };
      }
      if (login.data.state === 'awaiting_email') {
        return handleAdminEmail(cfg, ctx);
      }
      if (login.data.state === 'awaiting_password') {
        return handleAdminPassword(cfg, ctx, login.data.email_cipher);
      }
    }

    const proof = getAdminSessionProof(cfg.webhookSecret, ctx.synUserId);
    const flow = await supabaseRpc(cfg, 'nx_bot_flow_get', { p_user: ctx.synUserId, p_hashes: proof.candidates });
    if (flow.ok && flow.data && flow.data.ok === true && flow.data.flow && flow.data.chat_id === ctx.synChatId) {
      if (CANCEL_RE.test(ctx.text)) {
        const cleared = await supabaseRpc(cfg, 'nx_bot_flow_clear', { p_user: ctx.synUserId, p_hashes: proof.candidates });
        if (!cleared.ok || !cleared.data || cleared.data.ok !== true) {
          const invalid = cleared.ok && cleared.data?.error === 'session_invalid';
          if (!invalid) logWarn(`admin flow cancel failed: ${safeErrorCode(cleared.data?.error || cleared.error)}`, cfg);
          const sent = await sendAdminMessage(cfg, ctx.realChatId, {
            text: invalid ? ADMIN_MSG.sessionInvalid : ADMIN_MSG.serverUnavailable,
            replyMarkup: invalid ? loginKeyboard() : undefined,
            replyToMessageId: ctx.messageId,
            logTag: 'admin_flow_cancel',
          });
          return { handled: true, state: invalid ? 'session_invalid' : 'error', sent: sent.ok, messageId: ctx.messageId };
        }
        const sent = await sendAdminMessage(cfg, ctx.realChatId, {
          text: cleared.data.cleared === false ? ADMIN_MSG.nothingToCancel : ADMIN_MSG.cancelled,
          replyToMessageId: ctx.messageId,
          logTag: 'admin_flow_cancel',
        });
        return { handled: true, state: 'flow_cancelled', sent: sent.ok, messageId: ctx.messageId };
      }
      return handleFlowInput(cfg, ctx, {
        flow: flow.data.flow,
        durationSeconds: flow.data.duration_seconds,
        proof,
      });
    }

    return { handled: false, reason: 'ignored_text' };
  });
}

async function handleAdminInline(cfg, ctx) {
  // پاسخ فوری به callback تا اسپینر تلگرام بسته شود (خودکار در همهٔ مسیرها).
  await answerCallback(cfg, ctx.callbackId);

  if (!cfg.adminConfigured) {
    logWarn('admin callback received but Supabase env is not configured', cfg);
    return { handled: false, reason: 'admin_not_configured' };
  }

  const flightKey = `adm-inline:${ctx.realChatId}:${ctx.messageId}:${ctx.buttonId}`;
  if (inflightInline.has(flightKey)) return { handled: false, reason: 'duplicate_inflight' };
  const cooldownKey = `adm-cb:${ctx.realUserId}`;
  if (isInCooldown(cooldownKey)) return { handled: false, reason: 'cooldown' };
  if (!allowRate(`tg-adm-cb-rate:${ctx.realUserId}`, ADMIN_CALLBACK_RATE.limit, ADMIN_CALLBACK_RATE.windowMs)) {
    return { handled: false, reason: 'rate_limited' };
  }

  inflightInline.add(flightKey);
  setCooldown(cooldownKey, ADMIN_CALLBACK_COOLDOWN_MS);

  try {
    if (ctx.buttonId === 'adm_login') {
      const begin = await supabaseRpc(cfg, 'nx_bot_login_begin', {
        p_user: ctx.synUserId,
        p_chat: ctx.synChatId,
      });
      if (!begin.ok || !begin.data || begin.data.ok !== true) {
        const sent = await sendAdminMessage(cfg, ctx.realChatId, {
          text: ADMIN_MSG.loginUnavailable,
          logTag: 'admin_login_begin_fail',
        });
        return { handled: true, state: 'error', sent: sent.ok, messageId: ctx.messageId };
      }
      const sent = await sendAdminMessage(cfg, ctx.realChatId, {
        text: buildAdminEmailPromptText(),
        replyMarkup: cancelLoginKeyboard(),
        logTag: 'admin_email_prompt',
      });
      return { handled: true, state: 'awaiting_email', sent: sent.ok, messageId: ctx.messageId };
    }

    if (ctx.buttonId === 'adm_cancel_login') {
      await supabaseRpc(cfg, 'nx_bot_login_clear', { p_user: ctx.synUserId });
      const edited = await editTelegramMessage(cfg, ctx.realChatId, ctx.messageId, ADMIN_MSG.loginCancelled);
      if (!edited.ok) {
        await sendAdminMessage(cfg, ctx.realChatId, { text: ADMIN_MSG.loginCancelled, logTag: 'admin_login_cancel' });
      }
      return { handled: true, state: 'login_cancelled', messageId: ctx.messageId };
    }

    if (ctx.buttonId === 'adm_cancel') {
      const proof = getAdminSessionProof(cfg.webhookSecret, ctx.synUserId);
      const cleared = await supabaseRpc(cfg, 'nx_bot_flow_clear', {
        p_user: ctx.synUserId,
        p_hashes: proof.candidates,
      });
      if (!cleared.ok || !cleared.data || cleared.data.ok !== true) {
        const invalid = cleared.ok && cleared.data?.error === 'session_invalid';
        const sent = await sendAdminMessage(cfg, ctx.realChatId, {
          text: invalid ? ADMIN_MSG.sessionInvalid : ADMIN_MSG.serverUnavailable,
          replyMarkup: invalid ? loginKeyboard() : undefined,
          logTag: 'admin_flow_cancel_cb',
        });
        return { handled: true, state: invalid ? 'session_invalid' : 'error', sent: sent.ok, messageId: ctx.messageId };
      }
      const text = cleared.data.cleared === false ? ADMIN_MSG.nothingToCancel : ADMIN_MSG.cancelled;
      const edited = await editTelegramMessage(cfg, ctx.realChatId, ctx.messageId, text);
      if (!edited.ok) {
        await sendAdminMessage(cfg, ctx.realChatId, { text, logTag: 'admin_flow_cancel_cb_msg' });
      }
      return { handled: true, state: 'flow_cancelled', cleared: cleared.data.cleared !== false, messageId: ctx.messageId };
    }

    const session = await checkAdminSession(cfg, ctx.synUserId);
    if (!session.ok) {
      const invalid = session.error === 'session_invalid';
      if (!invalid) logWarn(`admin session check failed: ${safeErrorCode(session.error)}`, cfg);
      const sent = await sendAdminMessage(cfg, ctx.realChatId, {
        text: invalid ? ADMIN_MSG.sessionInvalid : ADMIN_MSG.serverUnavailable,
        replyMarkup: invalid ? loginKeyboard() : undefined,
        logTag: 'admin_session_invalid',
      });
      return { handled: true, state: invalid ? 'session_invalid' : 'error', sent: sent.ok, messageId: ctx.messageId };
    }

    const { proof, username, season } = session;

    if (ctx.buttonId === 'adm_refresh') {
      const result = await updateAdminPanelMessage(cfg, ctx.realChatId, ctx.messageId, {
        season,
        username,
        notice: '🔄 وضعیت بروزرسانی شد.',
      });
      return { handled: true, state: 'admin_panel', edited: result.edited, sent: result.ok, messageId: ctx.messageId };
    }

    if (ctx.buttonId === 'adm_logout') {
      await supabaseRpc(cfg, 'nx_bot_session_delete', { p_user: ctx.synUserId, p_hashes: proof.candidates });
      const deleted = await deleteTelegramMessage(cfg, ctx.realChatId, ctx.messageId);
      if (!deleted.ok) logWarn(`deleteMessage(admin_logout) failed: ${safeErrorCode(deleted.error)}`, cfg);
      const sent = await sendAdminMessage(cfg, ctx.realChatId, {
        text: ADMIN_MSG.loggedOut,
        replyMarkup: loginKeyboard(),
        logTag: 'admin_logout',
      });
      return { handled: true, state: 'logged_out', deleted: deleted.ok, sent: sent.ok, messageId: ctx.messageId };
    }

    if (ctx.buttonId === 'adm_duration' || ctx.buttonId === 'adm_start_at') {
      const flow = ctx.buttonId === 'adm_duration' ? 'duration' : 'start_at';
      const begin = await supabaseRpc(cfg, 'nx_bot_flow_begin', {
        p_user: ctx.synUserId,
        p_hashes: proof.candidates,
        p_chat: ctx.synChatId,
        p_flow: flow,
      });
      if (!begin.ok || !begin.data || begin.data.ok !== true) {
        const invalid = begin.ok && begin.data?.error === 'session_invalid';
        const sent = await sendAdminMessage(cfg, ctx.realChatId, {
          text: invalid ? ADMIN_MSG.sessionInvalid : ADMIN_MSG.serverUnavailable,
          replyMarkup: invalid ? loginKeyboard() : undefined,
          logTag: 'admin_flow_begin_cb',
        });
        return { handled: true, state: invalid ? 'session_invalid' : 'error', sent: sent.ok, messageId: ctx.messageId };
      }
      const sent = await sendAdminMessage(cfg, ctx.realChatId, {
        text: flow === 'duration' ? buildDurationPromptText(season) : buildStartAtPromptText(season),
        replyMarkup: cancelKeyboard(),
        logTag: `admin_${flow}_prompt`,
      });
      return { handled: true, state: `flow_${flow}`, sent: sent.ok, messageId: ctx.messageId };
    }

    const action = ADMIN_ACTION_BUTTONS.get(ctx.buttonId);
    if (!action) return { handled: false, reason: 'unsupported_button' };

    const res = await supabaseRpc(cfg, 'nx_bot_session_action', {
      p_user: ctx.synUserId,
      p_hashes: proof.candidates,
      p_patch: { action },
    });

    if (!res.ok) {
      logWarn(`admin action rpc failed: ${safeErrorCode(res.error)}`, cfg);
      const sent = await sendAdminMessage(cfg, ctx.realChatId, {
        text: ADMIN_MSG.serverUnavailable,
        logTag: 'admin_action_fail',
      });
      return { handled: true, state: 'error', sent: sent.ok, messageId: ctx.messageId };
    }

    const data = res.data || {};
    if (data.ok !== true) {
      if (data.error === 'session_invalid') {
        const sent = await sendAdminMessage(cfg, ctx.realChatId, {
          text: ADMIN_MSG.sessionInvalid,
          replyMarkup: loginKeyboard(),
          logTag: 'admin_action_session_invalid',
        });
        return { handled: true, state: 'session_invalid', sent: sent.ok, messageId: ctx.messageId };
      }
      const currentSeason = (await fetchSeasonState(cfg)) || season;
      const result = await updateAdminPanelMessage(cfg, ctx.realChatId, ctx.messageId, {
        season: currentSeason,
        username,
        notice: `⚠️ ${data.error || 'عملیات ناموفق بود'}`,
      });
      return { handled: true, state: 'rejected', edited: result.edited, sent: result.ok, messageId: ctx.messageId };
    }

    const newSeason = (data.season && typeof data.season === 'object')
      ? data.season
      : ((await fetchSeasonState(cfg)) || season);
    const result = await updateAdminPanelMessage(cfg, ctx.realChatId, ctx.messageId, {
      season: newSeason,
      username,
      notice: buildActionNotice(action, newSeason),
    });
    const notifyEvt = seasonEventForAction(action, newSeason?.status, season?.status);
    if (notifyEvt && newSeason?.updated_at) {
      await notifySeasonEventFromBot({
        event: notifyEvt,
        id: newSeason.updated_at,
        botAuth: { user: ctx.synUserId, hashes: proof.candidates },
      });
    }
    return { handled: true, state: 'action_applied', action, status: data.status, edited: result.edited, sent: result.ok, messageId: ctx.messageId };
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
export function resetTelegramBotState() {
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

/* ─────────── پردازش /start و /admin و متن‌ها ─────────── */
function makeCtx(realUserId, realChatId, messageId) {
  const syn = telegramSyntheticIds(realUserId, realChatId);
  return {
    realUserId: String(realUserId),
    realChatId: String(realChatId),
    synUserId: syn.userId,
    synChatId: syn.chatId,
    messageId: String(messageId),
  };
}

async function handleStartForUser(cfg, ctx, dedupeKey) {
  return runDeduped(dedupeKey, async () => {
    if (!allowRate(`tg-start:${ctx.realUserId}`, START_RATE.limit, START_RATE.windowMs)) {
      return { handled: false, reason: 'rate_limited' };
    }

    const member = await checkMembership(cfg, ctx.realUserId);
    if (member.state === 'member') {
      const sent = await sendWelcome(cfg, ctx.realChatId, ctx.messageId);
      return { handled: true, state: 'member', sent: sent.ok, messageId: ctx.messageId };
    }
    if (member.state === 'not_member') {
      const sent = await sendJoinPrompt(cfg, ctx.realChatId, { replyToMessageId: ctx.messageId });
      return { handled: true, state: 'not_member', sent: sent.ok, code: member.code, messageId: ctx.messageId };
    }
    logWarn(`membership check failed (${safeErrorCode(member.code)}); fail-closed retry prompt`, cfg);
    const sent = await sendRetryPrompt(cfg, ctx.realChatId, { replyToMessageId: ctx.messageId });
    return { handled: true, state: 'error', sent: sent.ok, code: member.code, messageId: ctx.messageId };
  });
}

async function handleMessage(cfg, msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return { handled: false, reason: 'missing_message' };
  }
  if (msg.from?.is_bot === true) return { handled: false, reason: 'not_user' };
  if (!msg.chat || msg.chat.type !== 'private') return { handled: false, reason: 'not_private_chat' };
  if (!msg.from || typeof msg.from !== 'object') return { handled: false, reason: 'not_user' };
  if (typeof msg.text !== 'string' || !msg.text.trim()) return { handled: false, reason: 'not_text' };

  const realChatId = String(msg.chat.id ?? '').trim();
  const realUserId = String(msg.from.id ?? '').trim();
  const messageId = String(msg.message_id ?? '').trim();
  if (!TELEGRAM_ID_RE.test(realChatId)) return { handled: false, reason: 'invalid_chat' };
  if (!TELEGRAM_ID_RE.test(realUserId)) return { handled: false, reason: 'invalid_sender' };
  if (!MESSAGE_ID_RE.test(messageId)) return { handled: false, reason: 'invalid_message_id' };

  const rawText = msg.text;
  const text = rawText.trim();
  const isStart = START_RE.test(text);
  const isAdminCommand = ADMIN_COMMAND_RE.test(text);
  const isCancelCommand = CANCEL_RE.test(text);

  // پیام‌های متنی ساده فقط ممکن است ورودی جریان ورود ادمین یا تنظیم مدت/زمان باشند.
  // هر دستور ناشناختهٔ دیگری (مثل /help) نادیده گرفته می‌شود.
  if (!isStart && !isAdminCommand && !isCancelCommand) {
    if (!text || text.startsWith('/')) return { handled: false, reason: 'not_start' };
  }

  const dedupeKey = `msg:${realChatId}:${messageId}`;
  const ctx = { ...makeCtx(realUserId, realChatId, messageId), text, rawText };

  if (isAdminCommand) return handleAdminCommand(cfg, ctx, dedupeKey);
  if (isStart) return handleStartForUser(cfg, ctx, dedupeKey);
  return handleAdminText(cfg, ctx, dedupeKey);
}

/* ─────────── پردازش کلیک روی دکمه‌های شیشه‌ای ─────────── */
async function handleInlineMessage(cfg, ctx) {
  const { buttonId } = ctx;
  const isCheck = buttonId === CHECK_BUTTON_ID;
  const isOpenSite = buttonId === OPEN_SITE_BUTTON_ID;
  const isJoin = buttonId === JOIN_CHANNEL_BUTTON_ID;
  const isOfficial = buttonId === OFFICIAL_CHANNEL_BUTTON_ID;
  if (!isCheck && !isOpenSite && !isJoin && !isOfficial) {
    await answerCallback(cfg, ctx.callbackId);
    return { handled: false, reason: 'unsupported_button' };
  }

  const flightKey = `inline:${ctx.realChatId}:${ctx.messageId}`;
  if (inflightInline.has(flightKey)) {
    await answerCallback(cfg, ctx.callbackId);
    return { handled: false, reason: 'duplicate_inflight' };
  }

  const isLinkAction = isJoin || isOfficial;
  const cooldownKey = isLinkAction ? `link:${ctx.realUserId}` : `check:${ctx.realUserId}`;
  if (isInCooldown(cooldownKey)) {
    await answerCallback(cfg, ctx.callbackId, isLinkAction ? '' : 'کمی صبر کن و دوباره تلاش کن.');
    return { handled: false, reason: 'cooldown' };
  }
  if (!allowRate(`tg-${isLinkAction ? 'links' : 'checks'}:${ctx.realUserId}`, CHECK_RATE.limit, CHECK_RATE.windowMs)) {
    await answerCallback(cfg, ctx.callbackId, 'تعداد تلاش‌ها زیاد بود؛ کمی بعد دوباره امتحان کن.');
    return { handled: false, reason: 'rate_limited' };
  }

  inflightInline.add(flightKey);
  setCooldown(cooldownKey, CHECK_COOLDOWN_MS);
  let answered = false;
  const answer = async (text = '') => {
    if (answered) return;
    answered = true;
    await answerCallback(cfg, ctx.callbackId, text);
  };

  try {
    if (isJoin || isOfficial) {
      await answer();
      const sent = await sendChannelLink(cfg, ctx.realChatId);
      return { handled: true, state: 'channel_link', sent: sent.ok, messageId: ctx.messageId };
    }

    const member = await checkMembership(cfg, ctx.realUserId);

    if (member.state === 'member') {
      if (isOpenSite) {
        await answer();
        const sent = await sendSiteLink(cfg, ctx.realChatId);
        return { handled: true, state: 'member', sent: sent.ok, messageId: ctx.messageId };
      }
      const sent = await sendWelcome(cfg, ctx.realChatId);
      if (!sent.ok) {
        logError(`welcome after check_membership failed: ${safeErrorCode(sent.error)}; keeping prompt`, cfg);
        await answer('ارسال پیام خوش‌آمد ناموفق بود؛ کمی بعد دوباره تلاش کن.');
        return { handled: true, state: 'member', sent: false, messageId: ctx.messageId };
      }
      const del = await deleteTelegramMessage(cfg, ctx.realChatId, ctx.messageId);
      if (!del.ok) logWarn(`deleteMessage after welcome failed: ${safeErrorCode(del.error)}`, cfg);
      await answer('✅ عضویت تأیید شد.');
      return { handled: true, state: 'member', sent: true, deleted: del.ok, messageId: ctx.messageId };
    }

    if (member.state === 'not_member') {
      if (isOpenSite) {
        await answer('برای دریافت لینک سایت ابتدا عضو کانال رسمی شو.');
        const fallback = await sendJoinPrompt(cfg, ctx.realChatId);
        return { handled: true, state: 'not_member', edited: false, sent: fallback.ok, messageId: ctx.messageId };
      }
      const text = buildTelegramJoinPromptText(cfg, { notJoined: true });
      const edited = await editTelegramMessage(cfg, ctx.realChatId, ctx.messageId, text, buildTelegramJoinKeyboard(cfg));
      await answer('هنوز عضویت تو در کانال رسمی تأیید نشد.');
      if (edited.ok) return { handled: true, state: 'not_member', edited: true, messageId: ctx.messageId };
      logWarn(`editMessageText(not_joined) failed: ${safeErrorCode(edited.error)}; sending fallback prompt`, cfg);
      const fallback = await sendJoinPrompt(cfg, ctx.realChatId, { notJoined: true });
      return { handled: true, state: 'not_member', edited: false, sent: fallback.ok, messageId: ctx.messageId };
    }

    logWarn(`membership re-check failed (${safeErrorCode(member.code)}); fail-closed retry prompt`, cfg);
    if (isOpenSite) {
      await answer('بررسی عضویت ناموفق بود؛ لینک سایت ارسال نشد.');
      const fallback = await sendRetryPrompt(cfg, ctx.realChatId);
      return { handled: true, state: 'error', code: member.code, edited: false, sent: fallback.ok, messageId: ctx.messageId };
    }
    const text = buildTelegramRetryPromptText(cfg);
    const edited = await editTelegramMessage(cfg, ctx.realChatId, ctx.messageId, text, buildTelegramJoinKeyboard(cfg));
    await answer('بررسی عضویت ناموفق بود؛ کمی بعد دوباره تلاش کن.');
    if (edited.ok) return { handled: true, state: 'error', code: member.code, edited: true, messageId: ctx.messageId };
    logWarn(`editMessageText(retry) failed: ${safeErrorCode(edited.error)}; sending fallback prompt`, cfg);
    const fallback = await sendRetryPrompt(cfg, ctx.realChatId);
    return { handled: true, state: 'error', code: member.code, edited: false, sent: fallback.ok, messageId: ctx.messageId };
  } finally {
    inflightInline.delete(flightKey);
  }
}

async function handleCallbackQuery(cfg, cb) {
  if (!cb || typeof cb !== 'object' || Array.isArray(cb)) {
    return { handled: false, reason: 'invalid_callback' };
  }
  const callbackId = typeof cb.id === 'string' ? cb.id.trim() : '';
  if (!SAFE_QUERY_ID_RE.test(callbackId)) return { handled: false, reason: 'invalid_callback_id' };

  if (cb.from?.is_bot === true) {
    await answerCallback(cfg, callbackId);
    return { handled: false, reason: 'not_user' };
  }
  const msg = cb.message && typeof cb.message === 'object' && !Array.isArray(cb.message) ? cb.message : null;
  if (!msg || !msg.chat || msg.chat.type !== 'private' || !cb.from) {
    await answerCallback(cfg, callbackId);
    return { handled: false, reason: 'not_private_chat' };
  }

  const realChatId = String(msg.chat.id ?? '').trim();
  const realUserId = String(cb.from.id ?? '').trim();
  const messageId = String(msg.message_id ?? '').trim();
  if (!TELEGRAM_ID_RE.test(realChatId) || !TELEGRAM_ID_RE.test(realUserId) || !MESSAGE_ID_RE.test(messageId)) {
    await answerCallback(cfg, callbackId);
    return { handled: false, reason: 'invalid_ids' };
  }

  const buttonId = String(cb.data ?? '').trim();
  const known = ADMIN_BUTTON_IDS.has(buttonId)
    || buttonId === CHECK_BUTTON_ID || buttonId === OPEN_SITE_BUTTON_ID
    || buttonId === JOIN_CHANNEL_BUTTON_ID || buttonId === OFFICIAL_CHANNEL_BUTTON_ID;
  if (!SAFE_QUERY_ID_RE.test(buttonId) || !known) {
    await answerCallback(cfg, callbackId);
    return { handled: false, reason: 'unsupported_button' };
  }

  return runDeduped(`cb:${callbackId}`, async () => {
    const ctx = {
      ...makeCtx(realUserId, realChatId, messageId),
      callbackId,
      buttonId,
    };
    if (ADMIN_BUTTON_IDS.has(buttonId)) return handleAdminInline(cfg, ctx);
    return handleInlineMessage(cfg, ctx);
  });
}

/* ─────────── مسیریابی بدنهٔ وب‌هوک ─────────── */
async function processTelegramUpdate(cfg, update) {
  if (!update || typeof update !== 'object' || Array.isArray(update)) {
    return { handled: false, reason: 'invalid_update' };
  }
  if (update.message) return handleMessage(cfg, update.message);
  if (update.callback_query) return handleCallbackQuery(cfg, update.callback_query);
  return { handled: false, reason: 'unsupported_update' };
}

/* ─────────── خواندن بدنه و احراز هویت وب‌هوک ─────────── */
async function readJsonBody(req) {
  try {
    // روی Vercel بدنهٔ JSON ممکن است پیش از رسیدن به تابع پردازش شده باشد.
    const pre = req.body;
    if (pre !== undefined && pre !== null) {
      if (typeof pre === 'object' && !Buffer.isBuffer(pre)) {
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

function extractTelegramSecret(req) {
  const headers = req.headers && typeof req.headers === 'object' ? req.headers : {};
  let headerSecret = headers['x-telegram-bot-api-secret-token'] ?? headers['X-Telegram-Bot-Api-Secret-Token'];
  if (Array.isArray(headerSecret)) headerSecret = headerSecret[0];
  if (typeof headerSecret === 'string' && headerSecret.trim()) return headerSecret.trim();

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
  return String(secret || '').trim();
}

function secureEqual(provided, expected) {
  const a = crypto.createHash('sha256').update(String(provided ?? ''), 'utf8').digest();
  const b = crypto.createHash('sha256').update(String(expected ?? ''), 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

/* ─────────── هندلر اصلی ─────────── */
export async function handleTelegramBot(req, res) {
  const cfg = getTelegramBotConfig(process.env);
  try {
    if (String(req.method || '').toUpperCase() !== 'POST') {
      res.setHeader('allow', 'POST');
      return sendJson(res, 405, { ok: false, error: 'method_not_allowed' });
    }
    if (!cfg.configured) {
      return sendJson(res, 503, { ok: false, error: 'bot_not_configured' });
    }
    if (!secureEqual(extractTelegramSecret(req), cfg.webhookSecret)) {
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
      await processTelegramUpdate(cfg, body);
    } catch (e) {
      logError(`unexpected processing error: ${safeErrorCode(e?.code || e?.name || 'error')}`, cfg);
      return sendJson(res, 500, { ok: false, error: 'internal_error' });
    }
    return sendJson(res, 200, { ok: true });
  } catch (e) {
    logError(`handler error: ${safeErrorCode(e?.code || e?.name || 'error')}`, cfg);
    if (!res.headersSent) return sendJson(res, 500, { ok: false, error: 'internal_error' });
    return undefined;
  }
}

export default handleTelegramBot;
