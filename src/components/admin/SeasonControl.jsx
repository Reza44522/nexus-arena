import { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock, Clock, Play, Square, LockKeyhole, Unlock, Loader2, RefreshCw,
  Timer, Save, ShieldCheck, Users, KeyRound, CheckCircle2, AlertCircle, Hourglass, Pencil,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { notifyEvent } from '../../lib/notify';
import { useSeason, computeSeasonStatus, SEASON_STATUS_LABEL } from '../../context/SeasonContext';
import {
  JALALI_MONTHS, toFa, pad2, dateToTehranParts, nowTehranParts, tehranPartsToIso, formatJalali,
} from '../../utils/jalali';
import { cn } from '../../utils/cn';

const STATUS_META = {
  active: {
    label: 'فعال', icon: Play, tone: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300', dot: 'bg-emerald-400',
  },
  waiting: {
    label: 'در انتظار شروع', icon: Hourglass, tone: 'border-amber-400/30 bg-amber-400/10 text-amber-300', dot: 'bg-amber-400',
  },
  ended: {
    label: 'پایان یافته', icon: Square, tone: 'border-rose-400/30 bg-rose-400/10 text-rose-300', dot: 'bg-rose-400',
  },
  closed: {
    label: 'بسته', icon: LockKeyhole, tone: 'border-red-500/40 bg-red-500/10 text-red-300', dot: 'bg-red-400',
  },
};

const CLAMP_MIN = 60;
const CLAMP_MAX = 315360000;

function clampDuration(sec) {
  const n = Math.round(Number(sec) || 0);
  return Math.max(CLAMP_MIN, Math.min(CLAMP_MAX, n));
}

function splitDuration(sec) {
  const s = clampDuration(sec);
  return {
    durD: Math.floor(s / 86400),
    durH: Math.floor((s % 86400) / 3600),
    durM: Math.floor((s % 3600) / 60),
  };
}

function partsFromValue(value, fallbackDate) {
  const p = value ? dateToTehranParts(value) : null;
  return p || dateToTehranParts(fallbackDate) || nowTehranParts();
}

function buildForm(season) {
  const now = new Date();
  const dur = clampDuration(season?.duration_seconds ?? 2592000);
  const start = partsFromValue(season?.starts_at, now);
  const end = partsFromValue(season?.ends_at, new Date(now.getTime() + dur * 1000));
  const { durD, durH, durM } = splitDuration(dur);
  return {
    seasonName: season?.season_name || 'سیزن ۱',
    closedMessage: season?.closed_message || 'سیزن در حال حاضر غیرفعال است.',
    start: { jy: start.jy, jm: start.jm, jd: start.jd, hh: start.hh, mm: start.mm },
    end: { jy: end.jy, jm: end.jm, jd: end.jd, hh: end.hh, mm: end.mm },
    durD, durH, durM,
  };
}

function durationText(sec) {
  const s = clampDuration(sec);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const parts = [];
  if (d) parts.push(`${toFa(d)} روز`);
  if (h) parts.push(`${toFa(h)} ساعت`);
  if (m) parts.push(`${toFa(m)} دقیقه`);
  return parts.join(' و ') || '۱ دقیقه';
}

/* ─────────── انتخابگر تاریخ و ساعت شمسی ─────────── */
function DatePartsPicker({ label, icon: Icon, value, onChange, years, tone = 'cyan' }) {
  const set = (k) => (e) => {
    const raw = e.target.value;
    onChange({ ...value, [k]: raw === '' ? 0 : Number(raw) });
  };
  const focus = tone === 'fuchsia' ? 'focus:border-fuchsia-400/60' : 'focus:border-cyan-400/60';
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
      <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold text-slate-300">
        {Icon && <Icon size={13} className={tone === 'fuchsia' ? 'text-fuchsia-300' : 'text-cyan-300'} />}
        {label}
      </p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        <select value={value.jy} onChange={set('jy')} className={cn('rounded-xl border border-white/10 bg-[#0b0714] px-2 py-2 text-xs text-white focus:outline-none', focus)} title="سال">
          {years.map((y) => <option key={y} value={y}>{toFa(y)}</option>)}
        </select>
        <select value={value.jm} onChange={set('jm')} className={cn('rounded-xl border border-white/10 bg-[#0b0714] px-2 py-2 text-xs text-white focus:outline-none', focus)} title="ماه">
          {JALALI_MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
        <select value={value.jd} onChange={set('jd')} className={cn('rounded-xl border border-white/10 bg-[#0b0714] px-2 py-2 text-xs text-white focus:outline-none', focus)} title="روز">
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{toFa(d)}</option>)}
        </select>
        <input
          type="number" min="0" max="23" value={value.hh} onChange={set('hh')}
          className={cn('rounded-xl border border-white/10 bg-[#0b0714] px-2 py-2 text-center text-xs text-white focus:outline-none', focus)}
          title="ساعت (0 تا 23)"
        />
        <input
          type="number" min="0" max="59" value={value.mm} onChange={set('mm')}
          className={cn('rounded-xl border border-white/10 bg-[#0b0714] px-2 py-2 text-center text-xs text-white focus:outline-none', focus)}
          title="دقیقه (0 تا 59)"
        />
      </div>
      <p className="mt-2 text-[10px] text-slate-500">سال / ماه / روز شمسی — ساعت و دقیقه به وقت تهران</p>
    </div>
  );
}

/* ─────────── پنل مدیریت سیزن ─────────── */
export default function SeasonControl() {
  const { season, now, reload } = useSeason();
  const [snapshot, setSnapshot] = useState(null);
  const [form, setForm] = useState(() => buildForm(null));
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);

  const cur = snapshot || season;
  const status = cur ? computeSeasonStatus(cur, now) : 'active';
  const meta = STATUS_META[status] || STATUS_META.active;
  const StatusIcon = meta.icon;

  useEffect(() => {
    if (season) setSnapshot(season);
  }, [season]);

  useEffect(() => {
    if (!cur) return;
    setForm(buildForm(cur));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur?.updated_at, cur?.starts_at, cur?.ends_at, cur?.duration_seconds, cur?.season_name, cur?.closed_message]);

  const nowParts = nowTehranParts(new Date(now));
  const years = useMemo(() => {
    const list = new Set();
    for (let y = nowParts.jy - 1; y <= nowParts.jy + 6; y++) list.add(y);
    if (form.start.jy) list.add(Number(form.start.jy));
    if (form.end.jy) list.add(Number(form.end.jy));
    return [...list].sort((a, b) => a - b);
  }, [nowParts.jy, form.start.jy, form.end.jy]);

  const startPreview = useMemo(() => tehranPartsToIso(form.start), [form.start]);
  const endPreview = useMemo(() => tehranPartsToIso(form.end), [form.end]);
  const durationSeconds = useMemo(() => {
    const total = (Number(form.durD) || 0) * 86400 + (Number(form.durH) || 0) * 3600 + (Number(form.durM) || 0) * 60;
    return Math.round(total);
  }, [form.durD, form.durH, form.durM]);
  const computedEndMs = startPreview.ms + clampDuration(durationSeconds) * 1000;

  const setField = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const transitionEvent = (next) => {
    if (!next?.status || next.status === status) return null;
    if (next.status === 'active' || next.status === 'waiting') return 'season_opened';
    if (next.status === 'ended') return 'season_ended';
    if (next.status === 'closed') return 'season_closed';
    return null;
  };

  const run = async (key, patch, okText, notifyFor) => {
    if (busy) return;
    setBusy(key);
    setMsg(null);
    try {
      const { data, error } = await supabase.rpc('admin_update_season', { p_patch: patch });
      if (error) throw new Error(error.message || 'خطا در ارتباط با سرور');
      if (!data || data.ok !== true) throw new Error(data?.error || 'عملیات ناموفق بود');
      if (data.season) setSnapshot(data.season);
      setMsg({ type: 'ok', text: okText || '✅ اعمال شد' });
      if (data.season && notifyFor) {
        const evt = typeof notifyFor === 'function' ? notifyFor(data.season) : notifyFor;
        if (evt) notifyEvent(evt, data.season.updated_at || '');
      }
      await reload();
    } catch (e) {
      setMsg({ type: 'err', text: e?.message || 'خطایی رخ داد' });
    } finally {
      setBusy(null);
    }
  };

  const validateDates = () => {
    if (endPreview.ms <= startPreview.ms) {
      setMsg({ type: 'err', text: 'زمان پایان باید بعد از زمان شروع باشد.' });
      return false;
    }
    if (endPreview.ms - startPreview.ms < 60 * 1000) {
      setMsg({ type: 'err', text: 'مدت سیزن باید حداقل ۱ دقیقه باشد.' });
      return false;
    }
    return true;
  };

  const saveNameMessage = () => run('name', {
    action: 'save',
    season_name: form.seasonName,
    closed_message: form.closedMessage,
  }, '✅ نام سیزن و پیام بسته‌بودن ذخیره شد.');

  const saveSchedule = () => {
    if (!validateDates()) return;
    run('schedule', {
      action: 'save',
      season_name: form.seasonName,
      closed_message: form.closedMessage,
      starts_at: startPreview.iso,
      ends_at: endPreview.iso,
    }, '✅ تاریخ شروع و پایان سیزن ذخیره شد.', transitionEvent);
  };

  const applyDuration = () => {
    if (durationSeconds < 60) {
      setMsg({ type: 'err', text: 'مدت سیزن باید حداقل ۱ دقیقه باشد.' });
      return;
    }
    run('duration', {
      action: 'save',
      season_name: form.seasonName,
      closed_message: form.closedMessage,
      starts_at: startPreview.iso,
      duration_seconds: durationSeconds,
    }, '✅ مدت سیزن اعمال شد و زمان پایان محاسبه شد.', transitionEvent);
  };

  const startNowWithDuration = () => {
    if (durationSeconds < 60) {
      setMsg({ type: 'err', text: 'مدت سیزن باید حداقل ۱ دقیقه باشد.' });
      return;
    }
    run('start_custom', {
      action: 'start_now',
      duration_seconds: durationSeconds,
    }, '✅ سیزن همین حالا با مدت تعیین‌شده شروع شد.', (s) => (
      status !== 'active' && (s.status === 'active' || s.status === 'waiting') ? 'season_opened' : null
    ));
  };

  if (!cur) {
    return (
      <div className="glass-strong rounded-3xl border border-cyan-500/20 p-6">
        <div className="flex items-center gap-3 text-slate-400">
          <Loader2 size={18} className="animate-spin text-cyan-300" />
          در حال بارگذاری وضعیت سیزن…
        </div>
      </div>
    );
  }

  const manualClosed = cur.manual_state === 'closed';
  const regOpen = cur.registration_open !== false;
  const loginOpen = cur.login_open !== false;
  const regAllowedNow = status === 'active' && regOpen;
  const loginAllowedNow = status === 'active' && loginOpen;
  const playersAllowed = status === 'active' && loginOpen;

  return (
    <div className="space-y-5">
      {/* هدر */}
      <div className="glass-strong rounded-3xl border border-cyan-500/20 p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-cyan-500/25 to-fuchsia-500/20">
              <CalendarClock className="h-5 w-5 text-cyan-300" />
            </div>
            <div>
              <h3 className="font-display text-base font-black text-white">مدیریت سیزن</h3>
              <p className="text-[11px] text-slate-400">شروع/پایان دستی، زمان‌بندی خودکار، ثبت‌نام و ورود بازیکنان</p>
            </div>
          </div>
          <button
            onClick={() => reload()}
            disabled={!!busy}
            className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[11px] font-bold text-slate-300 transition hover:bg-white/10 hover:text-white disabled:opacity-50"
          >
            <RefreshCw size={13} /> بروزرسانی
          </button>
        </div>

        {/* وضعیت فعلی */}
        <div className={cn('mb-4 rounded-2xl border p-4', meta.tone)}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className={cn('grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-black/20', meta.tone)}>
                <StatusIcon size={17} />
              </span>
              <div>
                <p className="flex items-center gap-2 text-sm font-black">
                  <span className={cn('h-2 w-2 animate-pulse rounded-full', meta.dot)} />
                  وضعیت: {SEASON_STATUS_LABEL[status] || meta.label}
                </p>
                <p className="mt-0.5 text-[11px] opacity-80">
                  سیزن «{cur.season_name}» • حالت دستی: {manualClosed ? 'بسته‌شده توسط ادمین' : 'خودکار طبق زمان‌بندی'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 text-[10px] font-black">
              <span className={cn('rounded-full border px-2.5 py-1', regAllowedNow ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300' : 'border-rose-400/30 bg-rose-400/10 text-rose-300')}>
                ثبت‌نام: {regAllowedNow ? 'باز' : 'بسته'}
              </span>
              <span className={cn('rounded-full border px-2.5 py-1', loginAllowedNow ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300' : 'border-rose-400/30 bg-rose-400/10 text-rose-300')}>
                ورود: {loginAllowedNow ? 'باز' : 'بسته'}
              </span>
              <span className={cn('rounded-full border px-2.5 py-1', playersAllowed ? 'border-cyan-400/30 bg-cyan-400/10 text-cyan-300' : 'border-slate-500/30 bg-slate-500/10 text-slate-400')}>
                دسترسی بازیکنان: {playersAllowed ? 'آزاد' : 'مسدود'}
              </span>
            </div>
          </div>
        </div>

        {/* جزئیات */}
        <div className="mb-4 grid gap-2 text-[11px] sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <p className="mb-1 flex items-center gap-1.5 text-slate-500"><Clock size={12} className="text-cyan-300" /> شروع سیزن</p>
            <p className="font-bold text-slate-200">{cur.starts_at ? formatJalali(cur.starts_at) : 'تعیین نشده'}</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <p className="mb-1 flex items-center gap-1.5 text-slate-500"><Square size={12} className="text-fuchsia-300" /> پایان سیزن</p>
            <p className="font-bold text-slate-200">{cur.ends_at ? formatJalali(cur.ends_at) : 'بدون پایان (باز)'}</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <p className="mb-1 flex items-center gap-1.5 text-slate-500"><Timer size={12} className="text-amber-300" /> مدت سیزن</p>
            <p className="font-bold text-slate-200">{durationText(cur.duration_seconds || 2592000)}</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <p className="mb-1 flex items-center gap-1.5 text-slate-500"><ShieldCheck size={12} className="text-emerald-300" /> پیام بسته‌بودن</p>
            <p className="line-clamp-2 font-bold text-slate-200">{cur.closed_message || 'سیزن در حال حاضر غیرفعال است.'}</p>
          </div>
        </div>

        {/* عملیات سریع */}
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <button
            onClick={() => run('start', { action: 'start_now' }, '✅ سیزن همین حالا شروع شد.', (s) => (
              status !== 'active' && (s.status === 'active' || s.status === 'waiting') ? 'season_opened' : null
            ))}
            disabled={!!busy}
            className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 py-3 text-xs font-black text-slate-950 transition hover:brightness-110 disabled:opacity-50"
          >
            {busy === 'start' ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}
            شروع همین حالا
          </button>
          <button
            onClick={() => run('end', { action: 'end_now' }, '✅ سیزن همین حالا پایان یافت.', (s) => (
              status !== 'ended' && s.status === 'ended' ? 'season_ended' : null
            ))}
            disabled={!!busy}
            className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-rose-500 to-red-600 py-3 text-xs font-black text-slate-50 transition hover:brightness-110 disabled:opacity-50"
          >
            {busy === 'end' ? <Loader2 size={15} className="animate-spin" /> : <Square size={15} />}
            پایان همین حالا
          </button>
          <button
            onClick={() => run('close', { action: 'close' }, '🔒 سیزن بسته شد و ورود/ثبت‌نام بازیکنان مسدود است.', (s) => (
              status !== 'closed' && s.status === 'closed' ? 'season_closed' : null
            ))}
            disabled={!!busy}
            className="flex items-center justify-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 py-3 text-xs font-black text-red-300 transition hover:bg-red-500/20 disabled:opacity-50"
          >
            {busy === 'close' ? <Loader2 size={15} className="animate-spin" /> : <LockKeyhole size={15} />}
            بستن سیزن
          </button>
          <button
            onClick={() => run('reopen', { action: 'reopen' }, '🔓 حالت بستهٔ دستی برداشته شد (طبق زمان‌بندی).', (s) => (
              status === 'closed' && (s.status === 'active' || s.status === 'waiting')
                ? 'season_opened'
                : (status === 'closed' && s.status === 'ended' ? 'season_ended' : null)
            ))}
            disabled={!!busy}
            className="flex items-center justify-center gap-2 rounded-xl border border-amber-400/40 bg-amber-400/10 py-3 text-xs font-black text-amber-300 transition hover:bg-amber-400/20 disabled:opacity-50"
          >
            {busy === 'reopen' ? <Loader2 size={15} className="animate-spin" /> : <Unlock size={15} />}
            بازگشایی (طبق زمان‌بندی)
          </button>
          <button
            onClick={() => run('reg', { action: 'toggle_registration' }, `✅ ثبت‌نام بازیکنان ${regOpen ? 'بسته' : 'باز'} شد.`)}
            disabled={!!busy}
            className={cn(
              'flex items-center justify-center gap-2 rounded-xl border py-3 text-xs font-black transition disabled:opacity-50',
              regOpen
                ? 'border-rose-400/40 bg-rose-400/10 text-rose-300 hover:bg-rose-400/20'
                : 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300 hover:bg-emerald-400/20'
            )}
          >
            {busy === 'reg' ? <Loader2 size={15} className="animate-spin" /> : <Users size={15} />}
            {regOpen ? 'بستن ثبت‌نام بازیکنان' : 'باز کردن ثبت‌نام بازیکنان'}
          </button>
          <button
            onClick={() => run('login', { action: 'toggle_login' }, `✅ ورود بازیکنان ${loginOpen ? 'بسته' : 'باز'} شد.`)}
            disabled={!!busy}
            className={cn(
              'flex items-center justify-center gap-2 rounded-xl border py-3 text-xs font-black transition disabled:opacity-50',
              loginOpen
                ? 'border-rose-400/40 bg-rose-400/10 text-rose-300 hover:bg-rose-400/20'
                : 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300 hover:bg-emerald-400/20'
            )}
          >
            {busy === 'login' ? <Loader2 size={15} className="animate-spin" /> : <KeyRound size={15} />}
            {loginOpen ? 'بستن ورود بازیکنان' : 'باز کردن ورود بازیکنان'}
          </button>
        </div>

        <p className="mt-3 text-[10px] leading-5 text-slate-500">
          ⚠️ با بستن ورود، سشن بازیکنان فعلی باطل می‌شود. ورود ادمین در همهٔ وضعیت‌ها آزاد است.
          <br />
          ⏳ در وضعیت «در انتظار شروع»، بازیکنان به‌جای فرم ورود/ثبت‌نام شمارش معکوس آغاز سیزن را می‌بینند؛
          تنظیمات ثبت‌نام و ورود از لحظهٔ فعال‌شدن سیزن اعمال می‌شود.
        </p>
      </div>

      {/* پیام نتیجه */}
      {msg && (
        <div className={cn(
          'flex items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-bold',
          msg.type === 'ok' ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300' : 'border-rose-400/30 bg-rose-400/10 text-rose-300'
        )}>
          {msg.type === 'ok' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
          {msg.text}
        </div>
      )}

      {/* ویرایش نام و پیام */}
      <div className="glass-strong rounded-3xl border border-white/10 p-6">
        <div className="mb-4 flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/5 text-fuchsia-300"><Pencil size={16} /></span>
          <div>
            <h4 className="font-display text-sm font-black text-white">نام سیزن و پیام بسته‌بودن</h4>
            <p className="text-[11px] text-slate-400">این پیام هنگام بسته‌بودن سیزن به بازیکنان نمایش داده می‌شود.</p>
          </div>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-[11px] font-bold text-slate-300">نام سیزن</label>
            <input
              value={form.seasonName}
              onChange={setField('seasonName')}
              maxLength={80}
              className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/50 focus:outline-none"
              placeholder="مثلاً سیزن ۲"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[11px] font-bold text-slate-300">پیام بسته‌بودن</label>
            <textarea
              value={form.closedMessage}
              onChange={setField('closedMessage')}
              rows={2}
              maxLength={500}
              className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-fuchsia-400/50 focus:outline-none"
              placeholder="سیزن در حال حاضر غیرفعال است."
            />
          </div>
        </div>
        <button
          onClick={saveNameMessage}
          disabled={!!busy}
          className="mt-3 flex items-center justify-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-400/10 px-4 py-2.5 text-xs font-black text-cyan-300 transition hover:bg-cyan-400/20 disabled:opacity-50"
        >
          {busy === 'name' ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          ذخیره نام و پیام
        </button>
      </div>

      {/* زمان‌بندی */}
      <div className="glass-strong rounded-3xl border border-white/10 p-6">
        <div className="mb-4 flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/5 text-cyan-300"><CalendarClock size={16} /></span>
          <div>
            <h4 className="font-display text-sm font-black text-white">زمان‌بندی و مدت سیزن</h4>
            <p className="text-[11px] text-slate-400">شروع و پایان را دقیق تنظیم کن؛ سیزن در زمان شروع خودکار فعال و در زمان پایان خودکار بسته می‌شود.</p>
          </div>
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          <DatePartsPicker
            label="📅 تاریخ و ساعت شروع"
            icon={Play}
            value={form.start}
            onChange={(v) => setForm((f) => ({ ...f, start: v }))}
            years={years}
            tone="cyan"
          />
          <DatePartsPicker
            label="📅 تاریخ و ساعت پایان"
            icon={Square}
            value={form.end}
            onChange={(v) => setForm((f) => ({ ...f, end: v }))}
            years={years}
            tone="fuchsia"
          />
        </div>

        <div className="mt-3 grid gap-2 text-[11px] text-slate-400 sm:grid-cols-2">
          <p className="rounded-xl border border-white/5 bg-white/5 px-3 py-2">
            شروع انتخابی: <b className="text-slate-200">{formatJalali(startPreview.iso)}</b>
          </p>
          <p className="rounded-xl border border-white/5 bg-white/5 px-3 py-2">
            پایان انتخابی: <b className="text-slate-200">{formatJalali(endPreview.iso)}</b>
            {' '}({durationText(Math.max(0, (endPreview.ms - startPreview.ms) / 1000))})
          </p>
        </div>

        <div className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-4">
          <p className="mb-3 flex items-center gap-2 text-xs font-bold text-slate-300">
            <Timer size={14} className="text-amber-300" /> مدت سیزن (روز / ساعت / دقیقه)
          </p>
          <div className="grid grid-cols-3 gap-2">
            <label className="text-[10px] font-bold text-slate-500">
              روز
              <input
                type="number" min="0" max="3650" value={form.durD}
                onChange={(e) => setForm((f) => ({ ...f, durD: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#0b0714] px-2 py-2 text-center text-sm text-white focus:border-amber-400/50 focus:outline-none"
              />
            </label>
            <label className="text-[10px] font-bold text-slate-500">
              ساعت
              <input
                type="number" min="0" max="23" value={form.durH}
                onChange={(e) => setForm((f) => ({ ...f, durH: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#0b0714] px-2 py-2 text-center text-sm text-white focus:border-amber-400/50 focus:outline-none"
              />
            </label>
            <label className="text-[10px] font-bold text-slate-500">
              دقیقه
              <input
                type="number" min="0" max="59" value={form.durM}
                onChange={(e) => setForm((f) => ({ ...f, durM: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#0b0714] px-2 py-2 text-center text-sm text-white focus:border-amber-400/50 focus:outline-none"
              />
            </label>
          </div>
          <p className="mt-3 text-[11px] text-slate-400">
            مدت انتخاب‌شده: <b className="text-amber-300">{durationText(durationSeconds)}</b>
            {' • '}
            پایان محاسبه‌شده از شروع: <b className="text-cyan-300">{formatJalali(new Date(computedEndMs).toISOString())}</b>
          </p>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <button
            onClick={saveSchedule}
            disabled={!!busy}
            className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 py-3 text-xs font-black text-slate-950 transition hover:brightness-110 disabled:opacity-50"
          >
            {busy === 'schedule' ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            ذخیره تاریخ شروع و پایان
          </button>
          <button
            onClick={applyDuration}
            disabled={!!busy}
            className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 py-3 text-xs font-black text-slate-950 transition hover:brightness-110 disabled:opacity-50"
          >
            {busy === 'duration' ? <Loader2 size={15} className="animate-spin" /> : <Timer size={15} />}
            اعمال مدت (پایان = شروع + مدت)
          </button>
          <button
            onClick={startNowWithDuration}
            disabled={!!busy}
            className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 py-3 text-xs font-black text-slate-950 transition hover:brightness-110 disabled:opacity-50"
          >
            {busy === 'start_custom' ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}
            شروع از اکنون با این مدت
          </button>
          <button
            onClick={() => run('end', { action: 'end_now' }, '✅ سیزن همین حالا پایان یافت.', (s) => (
              status !== 'ended' && s.status === 'ended' ? 'season_ended' : null
            ))}
            disabled={!!busy}
            className="flex items-center justify-center gap-2 rounded-xl border border-rose-400/40 bg-rose-400/10 py-3 text-xs font-black text-rose-300 transition hover:bg-rose-400/20 disabled:opacity-50"
          >
            {busy === 'end' ? <Loader2 size={15} className="animate-spin" /> : <Square size={15} />}
            پایان از اکنون
          </button>
        </div>
      </div>
    </div>
  );
}
