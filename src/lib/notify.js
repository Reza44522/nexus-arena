/* ═══════════════════════════════════════════════════════════════
   NEXUS ARENA — کلاینت اطلاع‌رسانی خودکار رویدادها (سمت مرورگر)
   رویدادها: پایان/شروع نبرد، اتحاد جدید، بیانیهٔ جدید، انتخاب کشور،
   جنگ اتحادها، جنگ مختصاتی، اعلامیهٔ ادمین، رویدادهای سیزن و رویدادهای
   شبیه‌ساز کشور (پیمان صلح، قطعنامه، بحران اقتصادی، بلایای طبیعی، شورش و
   تغییر دولت) و اخبار سازمان ملل

   • هیچ توکن کانالی در اینجا نیست؛ درخواست به پروکسی امن /api/notify می‌رود.
   • فقط «نوع رویداد + شناسه» فرستاده می‌شود؛ متن پیام در سرور از دیتابیس
     ساخته می‌شود تا کاربر نتواند پیام جعلی به کانال بفرستد.
   • این تابع هرگز throw نمی‌کند و UI را بلاک نمی‌کند (fire-and-forget).
   • سرور هم ضدتکرار دارد؛ اینجا فقط برای کاهش درخواست‌های تکراری است.
   ═══════════════════════════════════════════════════════════════ */
import { supabase } from './supabase';

const ROW_EVENTS = new Set([
  'war_finished', 'alliance_created', 'statement_created', 'country_claimed',
  'war_started', 'alliance_war_started', 'coord_war_started', 'admin_announcement',
  'peace_deal', 'resolution_passed', 'economic_crisis', 'natural_disaster',
  'riot', 'government_change', 'un_news',
  'urgent_announcement', 'public_transfer',
]);
const SEASON_EVENTS = new Set(['season_opened', 'season_closed', 'season_ended']);
const EVENTS = new Set([...ROW_EVENTS, ...SEASON_EVENTS]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEASON_ID_RE = /^[0-9A-Za-z:._+-]{1,80}$/;
const REQUEST_TIMEOUT_MS = 12000;
const STORAGE_PREFIX = 'nx_notify_sent:';

// ضدتکرار در طول عمر همین صفحه
const sentThisPage = new Set();

function alreadySent(key) {
  if (sentThisPage.has(key)) return true;
  try {
    if (sessionStorage.getItem(STORAGE_PREFIX + key)) {
      sentThisPage.add(key);
      return true;
    }
  } catch { /* دسترسی به sessionStorage ممکن نیست */ }
  return false;
}

function markSent(key) {
  sentThisPage.add(key);
  try { sessionStorage.setItem(STORAGE_PREFIX + key, '1'); } catch { /* ignore */ }
}

/**
 * یک رویداد را برای اعلام در کانال‌ها به سرور می‌فرستد.
 * برای رویدادهای سیزن، id همان updated_at دریافتی از سرور است.
 * @param {'war_finished'|'alliance_created'|'statement_created'|'country_claimed'|'war_started'|'alliance_war_started'|'coord_war_started'|'admin_announcement'|'season_opened'|'season_closed'|'season_ended'|'peace_deal'|'resolution_passed'|'economic_crisis'|'natural_disaster'|'riot'|'government_change'|'un_news'|'urgent_announcement'|'public_transfer'} event
 * @param {string} id شناسهٔ ردیف در دیتابیس (یا updated_at برای رویدادهای سیزن)
 * @returns {Promise<{ok: boolean, skipped?: boolean, duplicate?: boolean, error?: string}>}
 */
export async function notifyEvent(event, id) {
  try {
    const eventName = String(event || '');
    if (!EVENTS.has(eventName)) return { ok: false, error: 'invalid_event' };
    const rowId = String(id || '').trim();
    if (SEASON_EVENTS.has(eventName)) {
      if (!SEASON_ID_RE.test(rowId)) return { ok: false, error: 'invalid_id' };
    } else if (!UUID_RE.test(rowId)) {
      return { ok: false, error: 'invalid_id' };
    }

    const key = `${event}:${rowId}`;
    if (alreadySent(key)) return { ok: true, duplicate: true, skipped: true };

    let token = '';
    try {
      const { data } = await supabase.auth.getSession();
      token = data?.session?.access_token || '';
    } catch { /* بدون توکن ادامه می‌دهیم؛ سرور تصمیم می‌گیرد */ }
    if (!token) return { ok: false, error: 'no_session' };

    // قبل از درخواست علامت می‌زنیم تا کلیک/رندر دوباره باعث ارسال تکراری نشود.
    // اگر درخواست شکست بخورد علامت را برمی‌داریم تا تلاش بعدی ممکن باشد.
    markSent(key);

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    let resp;
    try {
      resp = await fetch('/api/notify', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ event, id: rowId }),
        signal: ctrl.signal,
        keepalive: true,
      });
    } finally {
      clearTimeout(timer);
    }

    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      // در برخی استقرارها rewrite به index.html برمی‌گردد؛ خطا را بی‌صدا نادیده می‌گیریم.
      sentThisPage.delete(key);
      try { sessionStorage.removeItem(STORAGE_PREFIX + key); } catch { /* ignore */ }
      return { ok: false, error: 'not_json' };
    }

    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) {
      sentThisPage.delete(key);
      try { sessionStorage.removeItem(STORAGE_PREFIX + key); } catch { /* ignore */ }
      return { ok: false, error: data?.error || `http_${resp.status}` };
    }
    return { ok: true, skipped: Boolean(data.skipped), duplicate: Boolean(data.duplicate) };
  } catch (e) {
    return { ok: false, error: e?.name === 'AbortError' ? 'timeout' : 'network' };
  }
}

/**
 * تلاش مجدد ادمین برای ارسال یک اعلان ناموفق/ناقص (فقط ادمین).
 * سرور ردیف را از دیتابیس می‌خواند، متن را از روی شناسهٔ منبع دوباره
 * می‌سازد و فقط کانال‌های تحویل‌نشده را دوباره می‌فرستد.
 * @param {string} key کلید رویداد در channel_notifications (مثل `war_started:<uuid>`)
 * @returns {Promise<{ok: boolean, skipped?: boolean, duplicate?: boolean, partial?: boolean, channels?: object, error?: string}>}
 */
export async function retryChannelNotification(key) {
  try {
    const eventKey = String(key || '').trim();
    if (!/^[0-9A-Za-z:._+-]{5,200}$/.test(eventKey)) return { ok: false, error: 'invalid_key' };

    let token = '';
    try {
      const { data } = await supabase.auth.getSession();
      token = data?.session?.access_token || '';
    } catch { /* بدون توکن ادامه می‌دهیم؛ سرور تصمیم می‌گیرد */ }
    if (!token) return { ok: false, error: 'no_session' };

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    let resp;
    try {
      resp = await fetch('/api/notify', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'retry', key: eventKey }),
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return { ok: false, error: 'not_json' };
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) return { ok: false, error: data?.error || `http_${resp.status}` };
    return {
      ok: true,
      skipped: Boolean(data.skipped),
      duplicate: Boolean(data.duplicate),
      partial: Boolean(data.partial),
      channels: data.channels || null,
    };
  } catch (e) {
    return { ok: false, error: e?.name === 'AbortError' ? 'timeout' : 'network' };
  }
}

export default notifyEvent;
