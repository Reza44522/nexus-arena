#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════
   NEXUS ARENA — راه‌اندازی وب‌هوک ربات روبیکا (عضویت اجباری در /start)
   ───────────────────────────────────────────────────────────────────
   کارهایی که این اسکریپت انجام می‌دهد:
     1) getMe — بررسی اتصال و نمایش هویت بات
     2) setCommands — ثبت دستورهای /start و /admin برای نمایش در منوی بات
     3) updateBotEndpoints — ثبت آدرس وب‌هوک برای:
          • ReceiveUpdate          (پیام‌های ورودی مثل /start و StartedBot)
          • ReceiveInlineMessage   (کلیک روی دکمه‌های شیشه‌ای بررسی عضویت و لینک سایت/کانال)

   پیش‌نیازها در .env.local (یا Environment Variables):
     RUBIKA_BOT_TOKEN          توکن بات (از @BotFather)
     RUBIKA_WEBHOOK_SECRET     یک رشتهٔ تصادفی و طولانی (حداقل ۱۶ کاراکتر)
     RUBIKA_CHAT_ID            chat_id کانال (c0...) — برای بررسی عضویت
     APP_URL یا SITE_URL       آدرس عمومی سایت (پیش‌فرض: https://nexus-arena131.vercel.app)
   متغیر RUBIKA_API_BASE اختیاری است (برای تست محلی/سرور شبیه‌ساز).

   اجرا:
     npm run rubika:bot-setup
     npm run rubika:bot-setup -- --commands-only
     npm run rubika:bot-setup -- --webhook-only
     npm run rubika:bot-setup -- --app-url https://example.com

   امنیت: توکن و secret هرگز چاپ نمی‌شوند؛ آدرس وب‌هوک فقط به‌صورت
   ?secret=*** نمایش داده می‌شود.
   ═══════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_BASE = 'https://botapi.rubika.ir/v3';
const DEFAULT_APP_URL = 'https://nexus-arena131.vercel.app';
const MIN_SECRET_LENGTH = 16;
const ENDPOINT_TYPES = ['ReceiveUpdate', 'ReceiveInlineMessage'];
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
  const out = { help: false, appUrl: '', token: '', commandsOnly: false, webhookOnly: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--app-url' || a === '--url') out.appUrl = String(argv[++i] || '').trim();
    else if (a === '--token') out.token = String(argv[++i] || '').trim();
    else if (a === '--commands-only') out.commandsOnly = true;
    else if (a === '--webhook-only') out.webhookOnly = true;
  }
  return out;
}

function showHelp() {
  console.log(`
راه‌اندازی وب‌هوک ربات روبیکا — NEXUS ARENA

دستورها:
  npm run rubika:bot-setup
      هویت بات را بررسی می‌کند، دستور /start را ثبت می‌کند و وب‌هوک
      ReceiveUpdate و ReceiveInlineMessage را روی ${DEFAULT_APP_URL}/api/rubika-bot ثبت می‌کند.

  npm run rubika:bot-setup -- --commands-only
      فقط getMe و setCommands (بدون تغییر وب‌هوک).

  npm run rubika:bot-setup -- --webhook-only
      فقط getMe و ثبت وب‌هوک‌ها.

  npm run rubika:bot-setup -- --app-url https://your-domain.com
      آدرس عمومی دیگر (به‌جای APP_URL/SITE_URL) برای ساخت آدرس وب‌هوک.

  npm run rubika:bot-setup -- --token <TOKEN>
      توکن را به‌جای .env.local از خط فرمان می‌گیرد.

متغیرهای لازم در .env.local:
  RUBIKA_BOT_TOKEN       توکن بات روبیکا
  RUBIKA_WEBHOOK_SECRET  رشتهٔ تصادفی طولانی (حداقل ۱۶ کاراکتر)
  RUBIKA_CHAT_ID         chat_id کانال (c0...) برای بررسی عضویت
  APP_URL یا SITE_URL    آدرس عمومی سایت (پیش‌فرض: ${DEFAULT_APP_URL})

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
      .replace(/([?&]secret=)[^&\s]+/gi, '$1***')
      .replace(/\s+/g, ' ')
      .slice(0, 500);
  };
}

async function callApi(base, token, method, body, redact) {
  let res;
  try {
    res = await fetch(`${base}/${encodeURIComponent(token)}/${method}`, {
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
    throw new Error(redact(`${method}: HTTP ${res.status}${data?.status ? ` — ${data.status}` : ''}`));
  }
  if (!data || data.status !== 'OK') {
    const st = data?.status || 'UNKNOWN';
    const msg = data?.dev_message || data?.status_message || data?.message || '';
    throw new Error(redact(`${method}: ${st}${msg ? ` — ${msg}` : ''}`));
  }
  const inner = data.data && typeof data.data === 'object' ? data.data : {};
  // پاسخ موفق updateBotEndpoints در API روبیکا {status:"OK", data:{status:"Done"}} است.
  if (method === 'updateBotEndpoints' && inner.status && !['OK', 'DONE'].includes(String(inner.status).toUpperCase())) {
    throw new Error(redact(`${method}: ${inner.status}`));
  }
  return inner;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { showHelp(); return; }
  if (args.commandsOnly && args.webhookOnly) {
    console.error('❌ نمی‌توان هم‌زمان --commands-only و --webhook-only داد.');
    process.exitCode = 1;
    return;
  }

  const envFile = loadEnvLocal();
  const env = (name) => String(process.env[name] ?? '').trim() || String(envFile[name] ?? '').trim();

  const token = args.token || env('RUBIKA_BOT_TOKEN') || env('RUBIKA_API_TOKEN');
  const secret = env('RUBIKA_WEBHOOK_SECRET');
  const base = (env('RUBIKA_API_BASE') || DEFAULT_BASE).replace(/\/+$/, '');
  const appUrl = normalizeAppUrl(args.appUrl || env('APP_URL') || env('SITE_URL') || DEFAULT_APP_URL);
  const redact = makeRedactor([token, secret]);

  if (!token) {
    console.error('❌ توکن بات روبیکا پیدا نشد.');
    console.error('   در .env.local مقدار RUBIKA_BOT_TOKEN=... را بگذار یا از --token <TOKEN> استفاده کن.');
    process.exitCode = 1;
    return;
  }

  const needWebhook = !args.commandsOnly;
  if (needWebhook && !secret) {
    console.error('❌ متغیر RUBIKA_WEBHOOK_SECRET پیدا نشد.');
    console.error('   یک رشتهٔ تصادفی (حداقل ۱۶ کاراکتر) بساز و در .env.local و Vercel بگذار:');
    console.error('   node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
    process.exitCode = 1;
    return;
  }
  if (needWebhook && secret.length < MIN_SECRET_LENGTH) {
    console.error(`❌ RUBIKA_WEBHOOK_SECRET خیلی کوتاه است (حداقل ${MIN_SECRET_LENGTH} کاراکتر لازم است).`);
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
    const me = await callApi(base, token, 'getMe', {}, redact);
    bot = me.bot || me;
    console.log(redact(`✅ بات متصل شد: ${bot.bot_title || '—'}${bot.username ? ` (@${bot.username})` : ''}${bot.bot_id ? ` — ID: ${bot.bot_id}` : ''}`));
  } catch (e) {
    console.error(`❌ ${redact(e.message)}`);
    console.error('   توکن را دوباره از @BotFather بررسی کن.');
    process.exitCode = 1;
    return;
  }

  let failed = false;

  if (!args.webhookOnly) {
    console.log('\n📋 ثبت دستورهای بات (setCommands)...');
    try {
      await callApi(base, token, 'setCommands', { bot_commands: COMMANDS }, redact);
      console.log(`✅ دستورها ثبت شد: ${COMMANDS.map((c) => '/' + c.command).join(' ')}`);
    } catch (e) {
      console.error(`❌ ثبت دستورها ناموفق: ${redact(e.message)}`);
      failed = true;
    }
  }

  if (needWebhook) {
    const webhookUrl = `${appUrl}/api/rubika-bot?secret=${encodeURIComponent(secret)}`;
    const maskedUrl = `${appUrl}/api/rubika-bot?secret=***`;
    console.log('\n🔗 ثبت وب‌هوک ربات (updateBotEndpoints)...');
    console.log(`   آدرس: ${maskedUrl}`);
    for (const type of ENDPOINT_TYPES) {
      try {
        await callApi(base, token, 'updateBotEndpoints', { url: webhookUrl, type }, redact);
        console.log(`   ✅ ${type} ثبت شد.`);
      } catch (e) {
        console.error(`   ❌ ${type} ناموفق: ${redact(e.message)}`);
        failed = true;
      }
    }
  }

  if (failed) {
    console.error('\n⚠️ برخی مراحل ناموفق بودند؛ خروجی بالا را بررسی کن.');
    process.exitCode = 1;
    return;
  }
  if (args.commandsOnly) {
    console.log('\n✅ دستورهای بات ثبت شدند (وب‌هوک تغییری نکرد).');
  } else if (args.webhookOnly) {
    console.log('\n🎉 وب‌هوک ربات ثبت شد. حالا در روبیکا به بات /start بده.');
  } else {
    console.log('\n🎉 راه‌اندازی ربات کامل شد. حالا در روبیکا به بات /start بده.');
  }
}

main().catch((e) => {
  console.error('❌ خطای غیرمنتظره:', String(e?.message || e).replace(/([?&]secret=)[^&\s]+/gi, '$1***'));
  process.exitCode = 1;
});
