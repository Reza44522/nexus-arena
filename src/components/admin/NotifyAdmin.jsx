import { useCallback, useEffect, useMemo, useState } from 'react';
import { BellRing, RefreshCw, RotateCcw, AlertTriangle, CheckCircle2, XCircle, Clock, Send } from 'lucide-react';
import { simRpc, faNum, dateFa, NOTIFY_CATEGORIES, NOTIFY_EVENTS } from '../../lib/sim';
import { retryChannelNotification } from '../../lib/notify';
import { SimCard, Btn, Chip, SimError, SimInfo, SimEmpty, SimLoading, CLIP_SM } from '../sim/SimUi';
import { UrgentAnnounceAdmin, TransferSettingsAdmin } from './UrgentAndTransferAdmin';
import { cn } from '../../utils/cn';

const EVENT_LABEL = Object.fromEntries(NOTIFY_EVENTS.map((e) => [e.type, e]));
const STATUS_CHIP = {
  failed: 'border-red-400/50 bg-red-400/10 text-red-300',
  sent: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300',
  claimed: 'border-amber-400/40 bg-amber-400/10 text-amber-300',
};

function chanEntries(channels) {
  if (!channels || typeof channels !== 'object' || Array.isArray(channels)) return [];
  return Object.entries(channels).map(([name, val]) => ({
    name,
    ok: val?.ok === true || val === true,
    error: typeof val === 'object' && val ? (val.error || val.message || '') : (val === false ? 'خطا' : ''),
    at: typeof val === 'object' && val ? (val.at || val.message_id || val.sent_at || '') : '',
  }));
}

export default function NotifyAdmin({ flash: outerFlash }) {
  const [settings, setSettings] = useState(null);
  const [rows, setRows] = useState([]);
  const [stats, setStats] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [retrying, setRetrying] = useState('');

  const flash = (m, isErr = false) => {
    if (isErr) { setErrMsg(m); setNotice(''); } else { setNotice(m); setErrMsg(''); }
    outerFlash?.(m);
    setTimeout(() => { setNotice(''); setErrMsg(''); }, 6000);
  };

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading((prev) => (settings ? prev : true));
    const [sR, fR] = await Promise.all([
      simRpc('sim_admin_notify_settings'),
      simRpc('sim_notify_failures', { p_limit: 40 }),
    ]);
    if (!sR.ok) setError(sR.error);
    else if (!fR.ok) setError(fR.error);
    else setError('');
    if (sR.ok && sR.data?.settings) setSettings(sR.data.settings);
    if (fR.ok && fR.data) {
      setRows(Array.isArray(fR.data.rows) ? fR.data.rows : []);
      setStats(fR.data.stats || {});
    }
    setLoading(false);
  }, [settings]);

  useEffect(() => { load(false); /* eslint-disable-next-line */ }, []);

  const overrides = useMemo(() => (settings?.event_overrides && typeof settings.event_overrides === 'object' ? settings.event_overrides : {}), [settings]);

  const patch = async (body, okMsg) => {
    const res = await simRpc('sim_admin_set_notify_settings', { p_patch: body });
    if (!res.ok) { flash('❌ ' + res.error, true); return false; }
    if (res.data?.settings) setSettings(res.data.settings);
    if (okMsg) flash(okMsg);
    return true;
  };

  const toggleCat = async (key) => {
    if (!settings) return;
    setBusy(key);
    const next = !settings[key];
    await patch({ [key]: next }, `${next ? '🔔' : '🔕'} دستهٔ «${NOTIFY_CATEGORIES.find((c) => c.key === key)?.label || key}» ${next ? 'روشن' : 'خاموش'} شد.`);
    setBusy('');
  };

  const setOverride = async (type, value) => {
    setBusy('ev-' + type);
    const label = EVENT_LABEL[type]?.label || type;
    const msg = value === null
      ? `↺ اعلان «${label}» به پیش‌فرض دسته برگشت.`
      : `${value ? '🔔' : '🔕'} اعلان «${label}» به‌صورت دستی ${value ? 'روشن' : 'خاموش'} شد.`;
    await patch({ event_overrides: { [type]: value } }, msg);
    setBusy('');
  };

  const doRetry = async (row) => {
    setRetrying(row.event_key);
    const res = await retryChannelNotification(row.event_key);
    setRetrying('');
    if (!res.ok) {
      flash('❌ تلاش مجدد ناموفق بود: ' + (res.error || 'خطای نامشخص'), true);
    } else if (res.skipped) {
      flash(res.reason === 'already_delivered'
        ? 'ℹ️ این اعلان قبلاً روی همهٔ کانال‌های فعال تحویل شده است.'
        : `ℹ️ ارسال انجام نشد (${res.reason || 'رد شد'}).`);
    } else {
      const parts = chanEntries(res.channels);
      const okCount = parts.filter((p) => p.ok).length;
      flash(res.partial
        ? `⚠️ تلاش مجدد انجام شد ولی ${faNum(parts.length - okCount)} کانال هنوز ناموفق است — جزئیات را در فهرست ببین.`
        : `✅ اعلان با موفقیت روی ${faNum(okCount || parts.length)} کانال ارسال شد.`);
    }
    await load(true);
  };

  if (loading && !settings && !error) return <SimLoading label="در حال بارگذاری تنظیمات اعلان..." />;

  return (
    <div className="mt-6 space-y-5">
      {(notice || errMsg) && (
        <div className={cn('border px-4 py-2.5 text-xs leading-6', CLIP_SM, notice ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200' : 'border-red-400/40 bg-red-400/10 text-red-200')}>
          {notice || errMsg}
        </div>
      )}
      {error && <SimError>{error}</SimError>}

      {/* ─────────── اعلان بسیار فوری سراسری ─────────── */}
      <UrgentAnnounceAdmin flash={flash} />

      {settings && (
        <SimCard
          accent="cyan"
          title="کنترل اعلان‌های کانال (تلگرام / روبیکا)"
          icon={BellRing}
          right={<Btn variant="ghost" onClick={() => load(true)}><RefreshCw size={12} /> بروزرسانی</Btn>}
        >
          <p className="mb-3 text-[11px] leading-6 text-slate-400">
            هر دسته را می‌توانی کلی خاموش کنی؛ یا برای هر رویداد به‌صورت جداگانه (روشن/خاموش دستی) تصمیم بگیری. اولویت با تنظیم دستیِ رویداد است و در صورت نبود آن، وضعیت دسته اعمال می‌شود.
            تغییرات فوراً روی ارسال‌های بعدی کانال اثر می‌گذارد و در سابقهٔ حسابرسی ثبت می‌شود.
          </p>

          {/* دسته‌ها */}
          <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {NOTIFY_CATEGORIES.map((c) => {
              const on = settings[c.key] !== false;
              return (
                <button
                  key={c.key}
                  type="button"
                  disabled={busy === c.key}
                  onClick={() => toggleCat(c.key)}
                  className={cn(
                    'flex items-center justify-between gap-2 border px-3 py-2.5 text-right text-[11px] font-bold transition disabled:opacity-50', CLIP_SM,
                    on ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200' : 'border-white/10 bg-white/5 text-slate-500',
                  )}
                >
                  <span>{c.icon} {c.label}</span>
                  <span className={cn('border px-2 py-0.5 text-[8px] font-black', CLIP_SM, on ? 'border-emerald-400/50 bg-emerald-400/15 text-emerald-200' : 'border-white/15 bg-black/30 text-slate-500')}>
                    {busy === c.key ? '...' : on ? 'روشن' : 'خاموش'}
                  </span>
                </button>
              );
            })}
          </div>

          {/* رویدادها */}
          <p className="mb-2 text-[9px] font-black uppercase tracking-[0.25em] text-slate-500">کنترل تک‌تک رویدادها ({faNum(NOTIFY_EVENTS.length)} رویداد)</p>
          <div className="grid gap-1.5 md:grid-cols-2">
            {NOTIFY_EVENTS.map((ev) => {
              const cat = NOTIFY_CATEGORIES.find((c) => c.key === ev.cat);
              const catOn = settings[ev.cat] !== false;
              const hasOv = Object.prototype.hasOwnProperty.call(overrides, ev.type) && typeof overrides[ev.type] === 'boolean';
              const ov = hasOv ? overrides[ev.type] : null;
              const effective = hasOv ? ov === true : catOn;
              return (
                <div key={ev.type} className={cn('flex flex-wrap items-center gap-1.5 border px-2.5 py-2', CLIP_SM, effective ? 'border-white/10 bg-white/[0.03]' : 'border-white/5 bg-black/20 opacity-70')}>
                  <span className="text-sm">{ev.icon}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[10px] font-bold text-white">{ev.label}</p>
                    <p className="text-[8px] text-slate-500">{cat?.label || ev.cat} {hasOv ? (ov ? '• دستی: روشن' : '• دستی: خاموش') : '• پیش‌فرض دسته'}</p>
                  </div>
                  <button
                    type="button"
                    disabled={busy === 'ev-' + ev.type}
                    onClick={() => setOverride(ev.type, !effective)}
                    className={cn('border px-2 py-1 text-[9px] font-black transition disabled:opacity-50', CLIP_SM, effective ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300 hover:bg-emerald-400/20' : 'border-white/15 bg-white/5 text-slate-500 hover:bg-white/10')}
                  >
                    {effective ? 'روشن' : 'خاموش'}
                  </button>
                  {hasOv && (
                    <button
                      type="button"
                      title="بازگشت به پیش‌فرض دسته"
                      disabled={busy === 'ev-' + ev.type}
                      onClick={() => setOverride(ev.type, null)}
                      className="border border-amber-400/40 bg-amber-400/10 px-1.5 py-1 text-[9px] font-black text-amber-300 hover:bg-amber-400/20 disabled:opacity-50"
                    >
                      ↺
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </SimCard>
      )}

      {/* ─────────── تنظیمات انتقال (کارمزد/کول‌داون) ─────────── */}
      <TransferSettingsAdmin flash={flash} />

      {/* ─────────── تلاش‌های ناموفق و ناقص ─────────── */}
      <SimCard
        accent="red"
        title="وضعیت ارسال‌ها و خطاهای کانال"
        icon={AlertTriangle}
        right={<Btn variant="ghost" busy={retrying !== ''} onClick={() => load(true)}><RefreshCw size={12} /> بروزرسانی</Btn>}
      >
        <div className="mb-3 flex flex-wrap gap-1.5">
          <Chip tone="slate">کل: {faNum(stats.total ?? 0)}</Chip>
          <Chip tone="emerald">✅ موفق: {faNum(stats.sent ?? 0)}</Chip>
          <Chip tone="red">❌ ناموفق: {faNum(stats.failed ?? 0)}</Chip>
          <Chip tone="amber">⚠️ ناقص: {faNum(stats.partial ?? 0)}</Chip>
          <Chip tone="blue">⏳ در صف: {faNum(stats.claimed ?? 0)}</Chip>
        </div>
        {rows.length === 0 ? (
          <SimEmpty icon="✅">هیچ ارسال ناموفق یا ناقصی ثبت نشده است — همهٔ اعلان‌ها سالم تحویل شده‌اند.</SimEmpty>
        ) : (
          <div className="space-y-2">
            {rows.map((r) => {
              const info = EVENT_LABEL[r.event_type];
              const chans = chanEntries(r.channels);
              const failedCount = chans.filter((c) => !c.ok).length;
              return (
                <div key={r.event_key} className={cn('border p-3', CLIP_SM, r.status === 'failed' ? 'border-red-400/30 bg-red-400/[0.04]' : 'border-amber-400/30 bg-amber-400/[0.04]')}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base">{info?.icon || '📨'}</span>
                    <span className="text-[11px] font-black text-white">{info?.label || r.event_type}</span>
                    <span className={cn('border px-2 py-0.5 text-[8px] font-black', CLIP_SM, STATUS_CHIP[r.status] || STATUS_CHIP.claimed)}>
                      {r.status === 'failed' ? 'ناموفق' : r.status === 'sent' ? 'ناقص / تحویل‌شده' : 'در صف'}
                    </span>
                    <Chip>تلاش‌ها: {faNum(r.attempts ?? 0)}</Chip>
                    {Number(r.attempts) > 1 && <Chip tone="amber">🔄 تلاش مجدد خورده</Chip>}
                    <span className="mr-auto text-[9px] text-slate-500">{dateFa(r.last_attempt_at || r.finished_at || r.created_at)}</span>
                  </div>
                  <p className="mt-1.5 truncate font-mono text-[9px] text-slate-500" dir="ltr">{r.event_key}</p>
                  {r.last_error && (
                    <p className="mt-1.5 border-r-2 border-red-400/50 bg-black/30 px-2 py-1 text-[10px] leading-5 text-red-200">
                      خطای آخر: <span dir="ltr" className="font-mono">{String(r.last_error).slice(0, 240)}</span>
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {chans.length === 0 ? <span className="text-[9px] text-slate-500">هنوز نتیجه‌ای از کانال‌ها ثبت نشده.</span> : chans.map((c) => (
                      <span
                        key={c.name}
                        title={c.error || ''}
                        className={cn('inline-flex items-center gap-1 border px-2 py-0.5 text-[9px] font-bold', CLIP_SM, c.ok ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' : 'border-red-400/40 bg-red-400/10 text-red-300')}
                      >
                        {c.ok ? <CheckCircle2 size={10} /> : <XCircle size={10} />}
                        <span dir="ltr">{c.name}</span>
                        {!c.ok && c.error ? <span className="max-w-[160px] truncate opacity-80">— {c.error}</span> : null}
                      </span>
                    ))}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Btn variant="red" busy={retrying === r.event_key} disabled={!!retrying || failedCount === 0} onClick={() => doRetry(r)}>
                      <RotateCcw size={11} /> {failedCount > 0 && chans.length > 0 ? `تلاش مجدد ${faNum(failedCount)} کانال ناموفق` : 'تلاش مجدد ارسال'}
                    </Btn>
                    {r.source_id
                      ? <span className="text-[9px] text-slate-500">شناسهٔ منبع ثبت شده — متن از دیتابیس بازسازی می‌شود.</span>
                      : <span className="flex items-center gap-1 text-[9px] text-amber-300/80"><Clock size={10} /> بدون شناسهٔ منبع (برای اعلان‌های قدیمی یا در صف)</span>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SimCard>

      <SimInfo>
        <Send size={11} className="ml-1 inline" /> اعلان‌های ناموفق را می‌توانی پس از رفع مشکل کانال (توکن/شناسهٔ چت) دوباره ارسال کنی؛ فقط کانال‌های ناموفق دوباره تلاش می‌شوند و کانال‌های موفق دوباره پیام نمی‌گیرند. خطاها سمت سرور هم در <span dir="ltr" className="font-mono text-[10px]">channel_notifications</span> ثبت می‌شوند.
      </SimInfo>
    </div>
  );
}
