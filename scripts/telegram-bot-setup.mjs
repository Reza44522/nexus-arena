#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════
   NEXUS ARENA — راه‌اندازی وب‌هوک ربات تلگرام (عضویت اجباری در /start)
   ───────────────────────────────────────────────────────────────────
   کارهایی که این اسکریپت انجام می‌دهد:
     1) getMe — بررسی اتصال و نمایش هویت بات
     2) setMyCommands — ثبت دستورهای /start و /admin برای منوی بات
     3) setWebhook — ثبت آدرس وب‌هوک روی:
          https://<APP_URL>/api/telegram-bot
        همراه با secret_token و allowed_updates: message, callback_query

   پیش‌نیازها در .env.local (یا Environment Variables):
     TELEGRAM_BOT_TOKEN        توکن بات (از @BotFather)
     TELEGRAM_WEBHOOK_SECRET   رشتهٔ تصادفی طولانی (۱۶ تا ۲۵۶ کاراکتر؛ فقط حروف انگلیسی، اعداد، _ و -)
     APP_URL یا SITE_URL       آدرس عمومی سایت (پیش‌فرض: https://nexus-arena131.vercel.app)
     TELEGRAM_CHANNEL_ID       کانال رسمی (پیش‌فرض: @WorldWar333) — برای بررسی عضویت
   متغیر TELEGRAM_API_BASE اختیاری است (برای تست محلی/سرور شبیه‌ساز).

   اجرا:
     npm run telegram:bot-setup
     npm run telegram:bot-setup -- --commands-only
     npm run telegram:bot-setup -- --webhook-only
     npm run telegram:bot-setup -- --app-url https://example.com
     npm run telegram:bot-setup -- --delete-webhook

   امنیت: توکن و secret هرگز چاپ نمی‌شوند؛ آدرس وب‌هوک فقط به‌صورت
   /api/telegram-bot (بدون secret) نمایش داده می‌شود.
   ═══════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_BASE = 'https://api.telegram.org';
const DEFAULT_APP_URL = 'https://nexus-arena131.vercel.app';
const MIN_SECRET_LENGTH = 16;
const MAX_SECRET_LENGTH = 256;
// تلگرام برای secret_token فقط این نویسه‌ها را می‌پذیرد: A-Z a-z 0-9 _ -
const SECRET_TOKEN_RE = /^[A-Za-z0-9_-]+$/;
const ALLOWED_UPDATES = ['message', 'callback_query'];
const COMMANDS = [
  { command: 'start', description: 'شروع ربات و دریافت لینک ورود به سایت بازی' },
  { command: 'admin', description: 'ورود ادمین و مدیریت سیزن' },
];

function loadEnvLocal() {
  const out = {};
  try {
    const file = path.resolve(process.cwd(), '.env.local');
    if (!fs.existsSync(file)) return out;
    const text = fs.readFileSync(file, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let v = m[2].trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      out[m[1]] = v;
    }
  } catch { /* ignore */ }
  return out;
}

function parseArgs(argv) {
  const out = { help: false, appUrl: '', token: '', commandsOnly: false, webhookOnly: false, deleteWebhook: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--app-url' || a === '--url') out.appUrl = String(argv[++i] || '').trim();
    else if (a === '--token') out.token = String(argv[++i] || '').trim();
    else if (a === '--commands-only') out.commandsOnly = true;
    else if (a === '--webhook-only') out.webhookOnly = true;
    else if (a === '--delete-webhook') out.deleteWebhook = true;
  }
  return out;
}

function showHelp() {
  console.log(`
راه‌اندازی وب‌هوک ربات تلگرام — NEXUS ARENA

دستورها:
  npm run telegram:bot-setup
      هویت بات را بررسی می‌کند، دستورهای /start و /admin را ثبت می‌کند و
      وب‌هوک را روی ${DEFAULT_APP_URL}/api/telegram-bot ثبت می‌کند.

  npm run telegram:bot-setup -- --commands-only
      فقط getMe و setMyCommands (بدون تغییر وب‌هوک).

  npm run telegram:bot-setup -- --webhook-only
      فقط getMe و ثبت وب‌هوک.

  npm run telegram:bot-setup -- --delete-webhook
      وب‌هوک فعلی را حذف می‌کند (برای توقف دریافت آپدیت‌ها).

  npm run telegram:bot-setup -- --app-url https://your-domain.com
      آدرس عمومی دیگر (به‌جای APP_URL/SITE_URL) برای ساخت آدرس وب‌هوک.

  npm run telegram:bot-setup -- --token <TOKEN>
      توکن را به‌جای .env.local از خط فرمان می‌گیرد.

متغیرهای لازم در .env.local:
  TELEGRAM_BOT_TOKEN        توکن بات تلگرام (از @BotFather)
  TELEGRAM_WEBHOOK_SECRET   رشتهٔ تصادفی طولانی (حداقل ۱۶ کاراکتر)
  TELEGRAM_CHANNEL_ID       کانال رسمی (پیش‌فرض: @WorldWar333)
  APP_URL یا SITE_URL       آدرس عمومی سایت (پیش‌فرض: ${DEFAULT_APP_URL})

⚠️ قبل از اجرا، مقادیر TELEGRAM_BOT_TOKEN و TELEGRAM_WEBHOOK_SECRET باید در
   Vercel (محیط Production) هم تنظیم شده باشند و پروژه redeploy شده باشد.

ساخت secret تصادفی (نمونه):
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
`);
}

function normalizeAppUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim() || DEFAULT_APP_URL);
    const localHttp = u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost');
    if (u.protocol !== 'https:' && !localHttp) return '';
    if (u.username || u.password) return '';
    u.hash = '';
    u.search = '';
    const basePath = u.pathname.replace(/\/+$/, '');
    return `${u.origin}${basePath}`.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function makeRedactor(secrets) {
  const list = [];
  for (const s of secrets) {
    const v = String(s || '');
    if (v.length >= 6) {
      list.push(v);
      try {
        const enc = encodeURIComponent(v);
        if (enc !== v) list.push(enc);
      } catch { /* ignore */ }
    }
  }
  list.sort((a, b) => b.length - a.length);
  return (text) => {
    let out = String(text ?? '');
    for (const s of list) out = out.split(s).join('***');
    return out
      .replace(/\/bot[0-9A-Za-z:_-]{6,}\//g, '/bot***/')
      .replace(/([?&]secret=)[^&\s]+/gi, '$1***')
      .replace(/\s+/g, ' ')
      .slice(0, 500);
  };
}

async function callApi(base, token, method, body, redact) {
  let res;
  try {
    res = await fetch(`${base}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    const isTimeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    throw new Error(redact(`${method}: خطای شبکه (${isTimeout ? 'timeout' : 'network'})`));
  }
  const raw = await res.text().catch(() => '');
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  if (!res.ok) {
    const desc = data?.description || '';
    throw new Error(redact(`${method}: HTTP ${res.status}${desc ? ` — ${desc}` : ''}`));
  }
  if (!data || data.ok !== true) {
    const desc = data?.description || 'UNKNOWN';
    throw new Error(redact(`${method}: ${desc}`));
  }
  return data.result;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { showHelp(); return; }
  if (args.commandsOnly && (args.webhookOnly || args.deleteWebhook)) {
    console.error('❌ نمی‌توان هم‌زمان --commands-only و گزینه‌های وب‌هوک را داد.');
    process.exitCode = 1;
    return;
  }
  if (args.webhookOnly && args.deleteWebhook) {
    console.error('❌ نمی‌توان هم‌زمان --webhook-only و --delete-webhook داد.');
    process.exitCode = 1;
    return;
  }

  const envFile = loadEnvLocal();
  const env = (name) => String(process.env[name] ?? '').trim() || String(envFile[name] ?? '').trim();

  const token = args.token || env('TELEGRAM_BOT_TOKEN') || env('TELEGRAM_BOT_API_TOKEN');
  const secret = env('TELEGRAM_WEBHOOK_SECRET');
  const base = (env('TELEGRAM_API_BASE') || DEFAULT_BASE).replace(/\/+$/, '');
  const appUrl = normalizeAppUrl(args.appUrl || env('APP_URL') || env('SITE_URL') || DEFAULT_APP_URL);
  const redact = makeRedactor([token, secret]);

  if (!token) {
    console.error('❌ توکن بات تلگرام پیدا نشد.');
    console.error('   در .env.local مقدار TELEGRAM_BOT_TOKEN=... را بگذار یا از --token <TOKEN> استفاده کن.');
    process.exitCode = 1;
    return;
  }

  const needWebhook = !args.commandsOnly && !args.deleteWebhook;
  if (needWebhook && !secret) {
    console.error('❌ متغیر TELEGRAM_WEBHOOK_SECRET پیدا نشد.');
    console.error('   یک رشتهٔ تصادفی (حداقل ۱۶ کاراکتر) بساز و در .env.local و Vercel بگذار:');
    console.error('   node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
    process.exitCode = 1;
    return;
  }
  if (needWebhook && secret.length < MIN_SECRET_LENGTH) {
    console.error(`❌ TELEGRAM_WEBHOOK_SECRET خیلی کوتاه است (حداقل ${MIN_SECRET_LENGTH} کاراکتر لازم است).`);
    process.exitCode = 1;
    return;
  }
  if (needWebhook && (secret.length > MAX_SECRET_LENGTH || !SECRET_TOKEN_RE.test(secret))) {
    console.error('❌ TELEGRAM_WEBHOOK_SECRET فقط می‌تواند شامل حروف انگلیسی، اعداد، _ و - باشد (حداکثر ۲۵۶ کاراکتر).');
    console.error('   نمونهٔ امن: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
    process.exitCode = 1;
    return;
  }
  if (needWebhook && !appUrl) {
    console.error('❌ آدرس عمومی سایت (APP_URL/SITE_URL) معتبر نیست؛ باید با https شروع شود.');
    process.exitCode = 1;
    return;
  }

  console.log('🔎 بررسی اتصال بات (getMe)...');
  let bot;
  try {
    bot = await callApi(base, token, 'getMe', {}, redact);
    console.log(redact(`✅ بات متصل شد: ${bot?.first_name || '—'}${bot?.username ? ` (@${bot.username})` : ''}${bot?.id ? ` — ID: ${bot.id}` : ''}`));
  } catch (e) {
    console.error(`❌ ${redact(e.message)}`);
    console.error('   توکن را دوباره از @BotFather بررسی کن.');
    process.exitCode = 1;
    return;
  }

  let failed = false;

  if (!args.webhookOnly && !args.deleteWebhook) {
    console.log('\n📋 ثبت دستورهای بات (setMyCommands)...');
    try {
      await callApi(base, token, 'setMyCommands', { commands: COMMANDS }, redact);
      console.log(`✅ دستورها ثبت شد: ${COMMANDS.map((c) => '/' + c.command).join(' ')}`);
    } catch (e) {
      console.error(`❌ ثبت دستورها ناموفق: ${redact(e.message)}`);
      failed = true;
    }
  }

  if (args.deleteWebhook) {
    console.log('\n🧹 حذف وب‌هوک فعلی (deleteWebhook)...');
    try {
      await callApi(base, token, 'deleteWebhook', { drop_pending_updates: false }, redact);
      console.log('✅ وب‌هوک حذف شد.');
    } catch (e) {
      console.error(`❌ حذف وب‌هوک ناموفق: ${redact(e.message)}`);
      failed = true;
    }
  } else if (needWebhook) {
    const webhookUrl = `${appUrl}/api/telegram-bot`;
    console.log('\n🔗 ثبت وب‌هوک ربات (setWebhook)...');
    console.log(`   آدرس: ${webhookUrl}  (secret به‌صورت header ارسال می‌شود)`);
    try {
      await callApi(base, token, 'setWebhook', {
        url: webhookUrl,
        secret_token: secret,
        allowed_updates: ALLOWED_UPDATES,
        drop_pending_updates: false,
      }, redact);
      console.log('   ✅ وب‌هوک ثبت شد.');
      try {
        const info = await callApi(base, token, 'getWebhookInfo', {}, redact);
        const masked = redact(String(info?.url || webhookUrl));
        console.log(`   ℹ️ اطلاعات وب‌هوک: ${masked}`);
        if (info?.last_error_message) console.log(`   ⚠️ آخرین خطای وب‌هوک: ${redact(info.last_error_message)}`);
      } catch { /* optional */ }
    } catch (e) {
      console.error(`   ❌ ثبت وب‌هوک ناموفق: ${redact(e.message)}`);
      console.error('   مطمئن شو که secret_token فقط شامل حروف انگلیسی/اعداد/_/- است و آدرس با https در دسترس است.');
      failed = true;
    }
  }

  if (failed) {
    console.error('\n⚠️ برخی مراحل ناموفق بودند؛ خروجی بالا را بررسی کن.');
    process.exitCode = 1;
    return;
  }
  if (args.commandsOnly) {
    console.log('\n✅ دستورهای بات ثبت شدند (وب‌هوک تغییری نکرد).');
  } else if (args.deleteWebhook) {
    console.log('\n🧹 وب‌هوک حذف شد؛ ربات دیگر آپدیت دریافت نمی‌کند.');
  } else if (args.webhookOnly) {
    console.log('\n🎉 وب‌هوک ربات ثبت شد. حالا در تلگرام به بات /start بده.');
  } else {
    console.log('\n🎉 راه‌اندازی ربات کامل شد. حالا در تلگرام به بات /start بده.');
  }
}

main().catch((e) => {
  console.error('❌ خطای غیرمنتظره:', String(e?.message || e).replace(/([?&]secret=)[^&\s]+/gi, '$1***'));
  process.exitCode = 1;
});
