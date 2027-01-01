/* ═══════════════════════════════════════════════════════════════════════
   NEXUS ARENA — پنل‌های ادمین: «اعلان بسیار فوری» و «تنظیمات انتقال»
   • اعلان بسیار فوری: ساخت اعلان سراسری (جدول urgent_announcements) +
     ارسال هم‌زمان به تلگرام و روبیکا از طریق /api/notify (رویداد urgent_announcement).
   • تنظیمات انتقال: کارمزد درصدی و کول‌داون بین انتقال‌ها (جدول transfer_settings).
   ═══════════════════════════════════════════════════════════════════════ */
import { useCallback, useEffect, useState } from 'react';
import { Megaphone, RefreshCw, Send, Siren, Timer, Percent, Power, Clock } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { simRpc, faNum } from '../../lib/sim';
import { notifyEvent } from '../../lib/notify';
import { SimCard, Btn, Chip, SimError, SimEmpty, CLIP_SM, inputCls, selectCls } from '../sim/SimUi';
import { cn } from '../../utils/cn';

const LEVEL_OPTIONS = [
  { key: 'critical', label: '🚨 بحرانی (قرمز)', cls: 'border-red-400/70 bg-red-500/15 text-red-100' },
  { key: 'warning', label: '⚠️ هشدار مهم (کهربایی)', cls: 'border-amber-400/70 bg-amber-400/15 text-amber-100' },
  { key: 'info', label: '📣 اطلاعیهٔ فوری (آبی)', cls: 'border-cyan-400/70 bg-cyan-400/15 text-cyan-100' },
];
const LEVEL_BADGE = {
  critical: 'border-red-400/60 bg-red-500/15 text-red-200',
  warning: 'border-amber-400/60 bg-amber-400/15 text-amber-200',
  info: 'border-cyan-400/60 bg-cyan-400/15 text-cyan-200',
};

function dateFaShort(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));
  } catch { return String(iso); }
}

export function UrgentAnnounceAdmin({ flash = () => {} }) {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [level, setLevel] = useState('critical');
  const [minutes, setMinutes] = useState('0');
  const [busy, setBusy] = useState('');
  const [list, setList] = useState([]);
  const [listErr, setListErr] = useState('');
  const [lastResult, setLastResult] = useState(null);

  const loadList = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('urgent_announcements')
        .select('id,title,message,level,active,sender_name,created_at,expires_at,channels')
        .eq('active', true)
        .order('created_at', { ascending: false })
        .limit(12);
      if (error) { setListErr('فهرست اعلان‌های فوری خوانده نشد (فایل ۱۴ اجرا شده است؟)'); setList([]); return; }
      setListErr('');
      setList(Array.isArray(data) ? data : []);
    } catch {
      setListErr('خواندن فهرست اعلان‌های فوری ناموفق بود');
    }
  }, []);

  useEffect(() => { loadList(); }, [loadList]);

  const send = async () => {
    const t = title.trim();
    const m = message.trim();
    if (t.length < 2) { flash('❌ عنوان اعلان را کامل بنویس'); return; }
    if (m.length < 3) { flash('❌ متن اعلان را کامل بنویس'); return; }
    setBusy('send');
    const dur = Math.max(0, Math.min(43200, Math.round(Number(minutes) || 0)));
    const res = await simRpc('admin_urgent_announce', {
      p_title: t,
      p_message: m,
      p_level: level,
      p_duration_minutes: dur,
      p_channels: { in_site: true, telegram: true, rubika: true },
    });
    if (!res.ok) {
      setBusy('');
      flash('❌ ' + res.error);
      return;
    }
    const ann = res.data?.announcement || null;
    let channelNote = '';
    if (ann?.id) {
      const nRes = await notifyEvent('urgent_announcement', ann.id);
      if (nRes?.ok && nRes.sent && !nRes.duplicate) channelNote = ' + ارسال به تلگرام/روبیکا انجام شد';
      else if (nRes?.ok && (nRes.duplicate || nRes.skipped)) channelNote = ' + کانال‌ها از قبل ارسال شده‌اند/غیرفعال‌اند';
      else if (nRes && nRes.ok === false) channelNote = ` (ارسال کانال ناموفق: ${nRes.error || 'خطای نامشخص'} — از بخش «وضعیت ارسال‌ها» دوباره تلاش کن)`;
    }
    setLastResult({ id: ann?.id || '', title: t, channelNote });
    setBusy('');
    setTitle('');
    setMessage('');
    flash('✅ اعلان بسیار فوری فعال شد' + channelNote);
    loadList();
  };

  const close = async (row) => {
    if (!window.confirm(`پایان اعلان فوری «${row.title}»؟`)) return;
    setBusy('close-' + row.id);
    const res = await simRpc('admin_urgent_close', { p_id: row.id });
    setBusy('');
    flash(res.ok ? '✅ اعلان فوری پایان یافت' : '❌ ' + res.error);
    loadList();
  };

  return (
    <SimCard
      accent="red"
      title="اعلان بسیار فوری (سراسری در سایت + تلگرام + روبیکا)"
      icon={Siren}
      right={<Btn variant="ghost" onClick={loadList}><RefreshCw size={12} /> بروزرسانی</Btn>}
    >
      <p className="mb-3 text-[11px] leading-6 text-slate-400">
        اعلان بلافاصله در <b className="text-white">تمام صفحات سایت</b> به‌صورت گرافیکی و انیمیشنی برای همهٔ بازیکنان نمایش داده می‌شود و
        <b className="text-red-200"> تا زمانی که آن را پایان ندهی یا مدت اعتبارش تمام شود، باقی می‌ماند و بسته نمی‌شود</b>.
        هم‌زمان متن آن به کانال تلگرام و روبیکا ارسال می‌شود. اگر مدت اعتبار ۰ باشد، اعلان تا پایان دستی باقی می‌ماند.
      </p>

      <div className="grid gap-2.5">
        <div className="grid gap-2 sm:grid-cols-3">
          {LEVEL_OPTIONS.map((lv) => (
            <button
              key={lv.key}
              type="button"
              onClick={() => setLevel(lv.key)}
              className={cn(
                'border px-3 py-2 text-[11px] font-black transition', CLIP_SM,
                level === lv.key ? lv.cls : 'border-white/10 bg-white/[0.03] text-slate-400 hover:bg-white/[0.06]',
              )}
            >
              {lv.label}
            </button>
          ))}
        </div>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={160}
          placeholder="عنوان اعلان (مثلاً: توقف اضطراری سرور)"
          className={inputCls}
        />
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={4}
          maxLength={2000}
          placeholder="متن کامل اعلان بسیار فوری..."
          className={cn(inputCls, 'resize-y leading-6')}
        />
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400">
            <Timer size={12} /> مدت اعتبار (دقیقه، ۰ = تا پایان دستی)
          </label>
          <input
            type="number"
            min="0"
            max="43200"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            className={cn(inputCls, 'w-28')}
          />
          <Btn variant="red" busy={busy === 'send'} disabled={busy !== ''} onClick={send} className="mr-auto">
            <Send size={12} /> ارسال اعلان بسیار فوری
          </Btn>
        </div>
      </div>

      {lastResult && (
        <div className="mt-3 border border-emerald-400/30 bg-emerald-400/[0.06] px-3 py-2 text-[10px] leading-5 text-emerald-200">
          ✅ آخرین اعلان ارسالی: «{lastResult.title}»{lastResult.channelNote}
        </div>
      )}

      <div className="mt-4 border-t border-white/10 pt-3">
        <p className="mb-2 flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.25em] text-slate-500">
          <Megaphone size={11} /> اعلان‌های بسیار فوری فعال ({faNum(list.length)})
        </p>
        {listErr && <SimError>{listErr}</SimError>}
        {!listErr && list.length === 0 && (
          <SimEmpty icon="📭">هیچ اعلان بسیار فوری فعالی وجود ندارد.</SimEmpty>
        )}
        <div className="space-y-2">
          {list.map((a) => {
            const expired = a.expires_at && new Date(a.expires_at).getTime() <= Date.now();
            return (
              <div key={a.id} className={cn('border p-3', CLIP_SM, expired ? 'border-white/10 bg-white/[0.02] opacity-70' : 'border-red-400/30 bg-red-400/[0.04]')}>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={cn('border px-2 py-0.5 text-[8px] font-black', CLIP_SM, LEVEL_BADGE[a.level] || LEVEL_BADGE.critical)}>
                    {a.level === 'warning' ? '⚠️ هشدار' : a.level === 'info' ? '📣 اطلاعیه' : '🚨 بحرانی'}
                  </span>
                  <span className="text-[11px] font-black text-white">{a.title}</span>
                  {expired && <Chip tone="slate">منقضی‌شده</Chip>}
                  <span className="mr-auto text-[9px] text-slate-500">{dateFaShort(a.created_at)}</span>
                </div>
                <p className="mt-1 line-clamp-2 whitespace-pre-line text-[10px] leading-5 text-slate-300">{a.message}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[9px] text-slate-500">
                  {a.sender_name && <span>✍️ {a.sender_name}</span>}
                  <span>{a.expires_at ? `⏳ اعتبار تا: ${dateFaShort(a.expires_at)}` : '⏳ بدون محدودیت زمانی (تا پایان دستی)'}</span>
                  <Btn variant="ghost" busy={busy === 'close-' + a.id} disabled={busy !== ''} onClick={() => close(a)} className="mr-auto">
                    <Power size={11} /> پایان اعلان
                  </Btn>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </SimCard>
  );
}

export function TransferSettingsAdmin({ flash = () => {} }) {
  const [fee, setFee] = useState('5');
  const [cooldown, setCooldown] = useState('60');
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data, error } = await supabase.from('transfer_settings').select('*').eq('id', 1).maybeSingle();
      if (error) { setErr('جدول تنظیمات انتقال خوانده نشد (فایل ۱۴ اجرا شده است؟)'); return; }
      setErr('');
      if (data) {
        setFee(String(data.fee_pct ?? 5));
        setCooldown(String(data.cooldown_seconds ?? 60));
        setSaved({ fee_pct: data.fee_pct, cooldown_seconds: data.cooldown_seconds, updated_at: data.updated_at });
      }
      setLoaded(true);
    } catch {
      setErr('خواندن تنظیمات انتقال ناموفق بود');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    const f = Number(fee);
    const c = Math.round(Number(cooldown));
    if (!Number.isFinite(f) || f < 0 || f > 50) { flash('❌ درصد کارمزد باید بین ۰ تا ۵۰ باشد'); return; }
    if (!Number.isFinite(c) || c < 0 || c > 86400) { flash('❌ کول‌داون باید بین ۰ تا ۸۶۴۰۰ ثانیه باشد'); return; }
    setBusy(true);
    const res = await simRpc('admin_set_transfer_settings', { p_fee_pct: f, p_cooldown_seconds: c });
    setBusy(false);
    if (!res.ok) { flash('❌ ' + res.error); return; }
    const s = res.data?.settings;
    if (s) {
      setFee(String(s.fee_pct ?? f));
      setCooldown(String(s.cooldown_seconds ?? c));
      setSaved({ fee_pct: s.fee_pct, cooldown_seconds: s.cooldown_seconds, updated_at: s.updated_at });
    }
    flash('✅ تنظیمات انتقال ذخیره شد');
  };

  return (
    <SimCard accent="cyan" title="تنظیمات انتقال منابع و تجهیزات (کارمزد و کول‌داون)" icon={Percent}>
      <p className="mb-3 text-[11px] leading-6 text-slate-400">
        کارمزد از مبلغ ارسالی فرستنده کسر می‌شود و گیرنده مبلغ پس از کسر کارمزد را دریافت می‌کند.
        کول‌داون، حداقل فاصلهٔ زمانی بین دو انتقال موفق برای هر فرستنده است. تغییرات فوراً روی انتقال‌های بعدی اعمال می‌شود.
      </p>
      {err && <SimError>{err}</SimError>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-[10px] font-bold text-slate-400">کارمزد انتقال (٪ از مبلغ ارسالی)</label>
          <div className="flex items-center gap-2">
            <input type="number" min="0" max="50" step="0.5" value={fee} onChange={(e) => setFee(e.target.value)} className={cn(inputCls, 'w-28')} />
            <span className="text-[10px] text-slate-500">درصد (۰ تا ۵۰)</span>
          </div>
        </div>
        <div>
          <label className="mb-1 block text-[10px] font-bold text-slate-400">کول‌داون بین انتقال‌ها (ثانیه)</label>
          <div className="flex items-center gap-2">
            <input type="number" min="0" max="86400" value={cooldown} onChange={(e) => setCooldown(e.target.value)} className={cn(inputCls, 'w-28')} />
            <span className="flex items-center gap-1 text-[10px] text-slate-500"><Clock size={11} /> {faNum(Math.round((Number(cooldown) || 0) / 60))} دقیقه</span>
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Btn variant="cyan" busy={busy} disabled={!loaded} onClick={save}><Percent size={12} /> ذخیرهٔ تنظیمات انتقال</Btn>
        {saved && (
          <span className="text-[9px] text-slate-500">
            فعلی: کارمزد {faNum(saved.fee_pct)}٪ • کول‌داون {faNum(saved.cooldown_seconds)} ثانیه
            {saved.updated_at ? ` • آخرین تغییر: ${dateFaShort(saved.updated_at)}` : ''}
          </span>
        )}
      </div>
    </SimCard>
  );
}
