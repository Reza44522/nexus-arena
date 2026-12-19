#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════
   NEXUS ARENA — ابزار پیدا کردن RUBIKA_CHAT_ID کانال روبیکا
   ───────────────────────────────────────────────────────────────────
   پیش‌نیازها (یک‌بار در روبیکا):
     1) در روبیکا به @BotFather پیام بده و یک بات بساز؛ توکن را بگیر.
     2) بات را به کانال خود اضافه و «ادمین» کن (دسترسی ارسال پیام).
     3) در @BotFather گزینهٔ «دریافت همهٔ پیام‌های کانال و گروه»
        (Receive all channel/group messages) را برای بات فعال کن.
     4) یک پیام آزمایشی در کانال منتشر کن تا روبیکا آن را به بات بفرستد.

   اجرا (در پوشهٔ پروژه):
     npm run rubika:chat-id
     npm run rubika:chat-id -- --test
     npm run rubika:chat-id -- --chat <CHAT_ID> --test
     npm run rubika:chat-id -- --token <TOKEN> --test

   توکن را می‌توانی در .env.local با نام RUBIKA_BOT_TOKEN بگذاری یا با
   --token بدهی. این اسکریپت توکن را هرگز چاپ نمی‌کند.
   ═══════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_BASE = 'https://botapi.rubika.ir/v3';
const TEST_TEXT = '✅ تست اتصال NEXUS ARENA — از این پس رویدادهای جنگ، اتحادها، بیانیه‌ها و انتخاب کشورها در این کانال اعلام می‌شوند.';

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
  const out = { test: false, chat: '', token: '', limit: 100, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--test' || a === '-t') out.test = true;
    else if (a === '--chat' || a === '-c') out.chat = String(argv[++i] || '').trim();
    else if (a === '--token') out.token = String(argv[++i] || '').trim();
    else if (a === '--limit') out.limit = Math.max(1, Math.min(100, Number(argv[++i]) || 100));
  }
  return out;
}

function showHelp() {
  console.log(`
ابزار پیدا کردن RUBIKA_CHAT_ID — NEXUS ARENA

دستورها:
  npm run rubika:chat-id
      آخرین چت‌ها/کانال‌های بات را می‌خواند و chat_id کانال را نشان می‌دهد.

  npm run rubika:chat-id -- --test
      علاوه بر پیدا کردن، یک پیام آزمایشی به کانال پیدا‌شده می‌فرستد.

  npm run rubika:chat-id -- --chat <CHAT_ID> --test
      مستقیم یک chat_id مشخص را بررسی و تست می‌کند.

  npm run rubika:chat-id -- --token <TOKEN> [--test]
      توکن را به‌جای .env.local از خط فرمان می‌گیرد.

نکته: بات باید در کانال ادمین باشد و گزینهٔ «دریافت همهٔ پیام‌های کانال و
گروه» در @BotFather برایش فعال شده باشد. بعد از فعال‌کردن، یک پیام جدید در
کانال بگذار و دوباره اسکریپت را اجرا کن.
`);
}

function redact(text, token) {
  let s = String(text || '');
  if (token && token.length >= 6) s = s.split(token).join('***');
  return s;
}

async function callApi(base, token, method, body) {
  let res;
  try {
    res = await fetch(`${base}/${encodeURIComponent(token)}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    throw new Error(`${method}: خطای شبکه (${redact(e?.message || e?.name || 'network', token)})`);
  }
  const raw = await res.text().catch(() => '');
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
  if (!res.ok) {
    throw new Error(`${method}: HTTP ${res.status}${data?.status ? ` — ${data.status}` : ''}`);
  }
  if (!data || data.status !== 'OK') {
    const st = data?.status || 'UNKNOWN';
    const msg = data?.status_message || data?.message || data?.dev_message || '';
    throw new Error(redact(`${method}: ${st}${msg ? ` — ${msg}` : ''}`, token));
  }
  return data.data || {};
}

function chatLabel(chat) {
  const type = chat.chat_type || '?';
  const fa = { Channel: 'کانال', Group: 'گروه', User: 'کاربر', Bot: 'بات' }[type] || type;
  const name = chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || '—';
  const uname = chat.username ? ` (@${chat.username})` : '';
  return `${fa}${uname} — ${name}`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { showHelp(); return; }

  const envFile = loadEnvLocal();
  const token = args.token || process.env.RUBIKA_BOT_TOKEN || envFile.RUBIKA_BOT_TOKEN || '';
  const base = String(process.env.RUBIKA_API_BASE || envFile.RUBIKA_API_BASE || DEFAULT_BASE).trim().replace(/\/+$/, '');

  if (!token) {
    console.error('❌ توکن بات روبیکا پیدا نشد.');
    console.error('   یا در .env.local مقدار RUBIKA_BOT_TOKEN=... را بگذار،');
    console.error('   یا اجرا کن: npm run rubika:chat-id -- --token <TOKEN>');
    process.exitCode = 1;
    return;
  }

  console.log('🔎 بررسی توکن بات...');
  let bot = null;
  try {
    const me = await callApi(base, token, 'getMe');
    bot = me.bot || me;
    console.log(`✅ بات متصل شد: ${bot.bot_title || '—'}${bot.username ? ` (@${bot.username})` : ''}${bot.bot_id ? ` — ID: ${bot.bot_id}` : ''}`);
  } catch (e) {
    console.error(`❌ ${redact(e.message, token)}`);
    console.error('   توکن را دوباره از @BotFather بررسی کن.');
    process.exitCode = 1;
    return;
  }

  const chatIds = [];
  if (args.chat) {
    chatIds.push(args.chat);
  } else {
    console.log('📥 خواندن آخرین پیام‌ها/رویدادهای بات (getUpdates)...');
    let updates = [];
    try {
      const res = await callApi(base, token, 'getUpdates', { limit: args.limit });
      updates = Array.isArray(res.updates) ? res.updates : [];
    } catch (e) {
      console.error(`⚠️ getUpdates ناموفق: ${redact(e.message, token)}`);
    }
    const seen = new Set();
    for (const u of updates) {
      const id = String(u?.chat_id || u?.new_message?.chat_id || '').trim();
      if (id && !seen.has(id)) { seen.add(id); chatIds.push(id); }
    }
    if (!chatIds.length) {
      console.log('ℹ️ هیچ پیامی از بات دریافت نشد.');
      console.log('   بررسی کن:');
      console.log('   ۱) بات در کانال ادمین باشد (با دسترسی ارسال پیام).');
      console.log('   ۲) در @BotFather گزینهٔ «دریافت همهٔ پیام‌های کانال و گروه» فعال باشد.');
      console.log('   ۳) بعد از فعال‌کردن، یک پیام جدید در کانال منتشر کن و دوباره اجرا کن.');
      return;
    }
  }

  console.log(`\n📋 بررسی ${chatIds.length} چت پیدا‌شده (getChat):`);
  const found = [];
  for (const id of chatIds) {
    try {
      const res = await callApi(base, token, 'getChat', { chat_id: id });
      const chat = res.chat || res;
      const row = {
        chat_id: String(chat.chat_id || id),
        chat_type: String(chat.chat_type || '?'),
        title: chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || '',
        username: chat.username || '',
      };
      found.push(row);
      const mark = row.chat_type === 'Channel' ? '  ⬅ کانال' : '';
      console.log(`   • ${row.chat_id} | ${chatLabel(row)}${mark}`);
    } catch (e) {
      console.log(`   • ${id} | ⚠️ ${redact(e.message, token)}`);
    }
  }

  const channels = found.filter((c) => c.chat_type === 'Channel');
  const target = args.chat || channels[0]?.chat_id || found[0]?.chat_id || '';
  if (target) {
    console.log('\n✅ مقدار مناسب برای متغیر محیطی:');
    console.log(`   RUBIKA_CHAT_ID=${channels[0]?.chat_id && !args.chat ? channels[0].chat_id : target}`);
    if (channels.length > 1 && !args.chat) {
      console.log('   (چند کانال پیدا شد؛ اگر کانال دیگری مدنظر است، chat_id آن را از لیست بالا بردار.)');
    }
  } else if (!args.chat) {
    console.log('\n⚠️ کانالی پیدا نشد؛ فقط چت‌های بالا در دسترس بودند.');
  }

  if (args.test) {
    if (!target) {
      console.error('❌ برای تست، ابتدا باید chat_id مشخص باشد (--chat <CHAT_ID>).');
      process.exitCode = 1;
      return;
    }
    console.log(`\n📨 ارسال پیام آزمایشی به ${target}...`);
    try {
      const res = await callApi(base, token, 'sendMessage', { chat_id: target, text: TEST_TEXT });
      console.log(`✅ پیام آزمایشی ارسال شد${res.message_id ? ` (message_id: ${res.message_id})` : ''}. کانال روبیکا را ببین!`);
    } catch (e) {
      console.error(`❌ ارسال آزمایشی ناموفق: ${redact(e.message, token)}`);
      console.error('   مطمئن شو بات ادمین کانال است و دسترسی «ارسال پیام» دارد.');
      process.exitCode = 1;
    }
  }
}

main().catch((e) => {
  console.error('❌ خطای غیرمنتظره:', e?.message || e);
  process.exitCode = 1;
});
