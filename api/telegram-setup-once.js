/* TEMPORARY one-time setup endpoint for the Telegram bot (deleted right after use).
   POST only; requires header x-telegram-setup-secret === TELEGRAM_WEBHOOK_SECRET.
   Calls getMe / setMyCommands / setWebhook / getWebhookInfo server-side (Vercel network).
   Never returns the bot token or webhook secret. */
import { timingSafeEqual } from 'node:crypto';

const DEFAULT_BASE = 'https://api.telegram.org';
const DEFAULT_APP_URL = 'https://nexus-arena131.vercel.app';
const COMMANDS = [
  { command: 'start', description: 'شروع ربات و دریافت لینک ورود به سایت بازی' },
  { command: 'admin', description: 'ورود ادمین و مدیریت سیزن' },
];

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (!ba.length || ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function makeRedactor(secrets) {
  const list = secrets.filter((s) => typeof s === 'string' && s.length >= 6).sort((a, b) => b.length - a.length);
  return (text) => {
    let out = String(text ?? '');
    for (const s of list) out = out.split(s).join('***');
    return out.replace(/\/bot[0-9A-Za-z:_-]{6,}\//g, '/bot***/').slice(0, 300);
  };
}

async function callTg(base, token, method, body, redact) {
  try {
    const r = await fetch(`${base}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(15000),
    });
    const raw = await r.text().catch(() => '');
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
    if (!r.ok || !data || data.ok !== true) {
      return { ok: false, error: redact(`${method}: HTTP ${r.status} ${data?.description || ''}`) };
    }
    return { ok: true, result: data.result };
  } catch (e) {
    return { ok: false, error: redact(`${method}: ${e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'timeout' : 'network'}`) };
  }
}

export default async function handler(req, res) {
  const json = (status, data) => {
    res.statusCode = status;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.end(JSON.stringify(data));
  };

  if (req.method !== 'POST') {
    res.setHeader('allow', 'POST');
    return json(405, { ok: false, error: 'method_not_allowed' });
  }

  const token = String(process.env.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_BOT_API_TOKEN || '').trim();
  const secret = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  const base = String(process.env.TELEGRAM_API_BASE || DEFAULT_BASE).trim().replace(/\/+$/, '') || DEFAULT_BASE;
  const appUrl = String(process.env.APP_URL || process.env.SITE_URL || DEFAULT_APP_URL).trim().replace(/\/+$/, '') || DEFAULT_APP_URL;
  const redact = makeRedactor([token, secret]);

  if (!token || secret.length < 16) return json(503, { ok: false, error: 'not_configured' });
  if (!safeEqual(req.headers['x-telegram-setup-secret'], secret)) return json(401, { ok: false, error: 'unauthorized' });
  if (!/^https?:\/\//i.test(appUrl)) return json(500, { ok: false, error: 'bad_app_url' });

  const out = { ok: false, appUrl };
  const me = await callTg(base, token, 'getMe', {}, redact);
  if (!me.ok) return json(502, { ok: false, step: 'getMe', error: me.error });
  out.me = { id: me.result?.id, username: me.result?.username, first_name: me.result?.first_name, is_bot: me.result?.is_bot };

  const cmds = await callTg(base, token, 'setMyCommands', { commands: COMMANDS }, redact);
  out.commands = cmds.ok ? { ok: true, count: COMMANDS.length } : { ok: false, error: cmds.error };

  const webhookUrl = `${appUrl}/api/telegram-bot`;
  const set = await callTg(base, token, 'setWebhook', {
    url: webhookUrl,
    secret_token: secret,
    allowed_updates: ['message', 'callback_query'],
    drop_pending_updates: false,
  }, redact);
  out.webhookSet = set.ok ? { ok: true, url: webhookUrl } : { ok: false, error: set.error };

  const info = await callTg(base, token, 'getWebhookInfo', {}, redact);
  out.webhookInfo = info.ok
    ? {
      ok: true,
      url: info.result?.url,
      pending_update_count: info.result?.pending_update_count,
      allowed_updates: info.result?.allowed_updates,
      last_error_date: info.result?.last_error_date || null,
      last_error_message: info.result?.last_error_message ? redact(info.result.last_error_message) : null,
    }
    : { ok: false, error: info.error };

  out.ok = Boolean(out.commands?.ok && out.webhookSet?.ok && out.webhookInfo?.ok && out.webhookInfo?.url === webhookUrl);
  return json(out.ok ? 200 : 502, out);
}
