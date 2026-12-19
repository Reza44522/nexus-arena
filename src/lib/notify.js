/* ═══════════════════════════════════════════════════════════════
   NEXUS ARENA — کلاینت اطلاع‌رسانی خودکار رویدادها (سمت مرورگر)
   رویدادها: پایان نبرد، اتحاد جدید، بیانیهٔ جدید، انتخاب کشور

   • هیچ توکن کانالی در اینجا نیست؛ درخواست به پروکسی امن /api/notify می‌رود.
   • فقط «نوع رویداد + شناسه» فرستاده می‌شود؛ متن پیام در سرور از دیتابیس
     ساخته می‌شود تا کاربر نتواند پیام جعلی به کانال بفرستد.
   • این تابع هرگز throw نمی‌کند و UI را بلاک نمی‌کند (fire-and-forget).
   • سرور هم ضدتکرار دارد؛ اینجا فقط برای کاهش درخواست‌های تکراری است.
   ═══════════════════════════════════════════════════════════════ */
import { supabase } from './supabase';

const EVENTS = new Set(['war_finished', 'alliance_created', 'statement_created', 'country_claimed']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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
 * @param {'war_finished'|'alliance_created'|'statement_created'|'country_claimed'} event
 * @param {string} id شناسهٔ ردیف در دیتابیس
 * @returns {Promise<{ok: boolean, skipped?: boolean, duplicate?: boolean, error?: string}>}
 */
export async function notifyEvent(event, id) {
  try {
    if (!EVENTS.has(String(event || ''))) return { ok: false, error: 'invalid_event' };
    const rowId = String(id || '').trim();
    if (!UUID_RE.test(rowId)) return { ok: false, error: 'invalid_id' };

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

export default notifyEvent;
