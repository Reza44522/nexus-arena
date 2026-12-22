import { useCallback, useEffect, useState } from 'react';
import { Flame, RefreshCw, Play, CheckCircle2, Sparkles, Globe2, Newspaper, Megaphone, Clock } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { notifyEvent } from '../../lib/notify';
import {
  simRpc, simAi, simErrorText, simEventNotifyType, faNum, fmt, dateFa,
  ADMIN_EVENT_TYPES, SEVERITIES, SEVERITY_LABEL, SEVERITY_COLOR, EVENT_META, AI_NEWS_CATS, NEWS_CAT,
} from '../../lib/sim';
import { SimCard, Btn, Chip, SimError, SimInfo, SimEmpty, inputCls, selectCls, CLIP_SM } from '../sim/SimUi';
import { cn } from '../../utils/cn';

export default function SimulatorAdmin({ flash: outerFlash }) {
  const [countries, setCountries] = useState([]);
  const [events, setEvents] = useState([]);
  const [news, setNews] = useState([]);
  const [type, setType] = useState('earthquake');
  const [sev, setSev] = useState('moderate');
  const [country, setCountry] = useState('');
  const [maxDays, setMaxDays] = useState('7');
  const [newsCat, setNewsCat] = useState('world');
  const [newsTopic, setNewsTopic] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [last, setLast] = useState(null);

  const flash = (m, isErr = false) => {
    if (isErr) { setErrMsg(m); setNotice(''); } else { setNotice(m); setErrMsg(''); }
    outerFlash?.(m);
    setTimeout(() => { setNotice(''); setErrMsg(''); }, 6000);
  };

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading((prev) => (countries.length === 0 ? true : prev));
    const [wR, eR, nR] = await Promise.all([
      supabase.rpc('sim_world_overview'),
      supabase.from('sim_events').select('*').order('created_at', { ascending: false }).limit(40),
      supabase.from('sim_news').select('*').order('created_at', { ascending: false }).limit(10),
    ]);
    if (wR.error) setError(simErrorText(wR.error));
    else if (eR.error) setError(simErrorText(eR.error));
    else setError('');
    if (Array.isArray(wR.data)) setCountries(wR.data);
    setEvents(eR.data || []);
    setNews(nR.data || []);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { load(false); }, [load]);

  const trigger = async () => {
    setBusy('trigger');
    const res = await simRpc('sim_admin_trigger_event', {
      p_type: type, p_severity: sev, p_country: country || null,
    });
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    const d = res.data || {};
    setLast(d);
    const nType = simEventNotifyType(d.event_type);
    if (nType && d.event_id) {
      try { notifyEvent(nType, d.event_id); } catch { /* ignore */ }
    }
    flash(`✅ رویداد «${d.title || d.event_type}» برای ${d.country_flag || ''} ${d.country_name || ''} ایجاد شد${nType ? ' و به کانال‌ها اعلان شد' : ''}.`);
    await load(true);
  };

  const resolve = async (ev) => {
    setBusy('res-' + ev.id);
    const res = await simRpc('sim_admin_resolve_event', { p_event: ev.id });
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    flash('✅ رویداد حل‌شده علامت خورد.');
    await load(true);
  };

  const tickAll = async () => {
    const days = Math.max(1, Math.min(30, Math.round(Number(maxDays) || 7)));
    setBusy('tick');
    const res = await simRpc('sim_admin_tick_all', { p_max_days: days });
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    const d = res.data || {};
    flash(`⏩ تیک جهانی اجرا شد: ${faNum(d.countries ?? 0)} کشور، ${faNum(d.days ?? 0)} روز-کشور پردازش شد (سقف ${faNum(days)} روز برای هر کشور).`);
    await load(true);
  };

  const genNews = async () => {
    setBusy('news');
    const res = await simAi('news', { category: newsCat, topic: newsTopic.trim() || undefined });
    setBusy('');
    if (!res.ok) return flash('❌ ' + (res.error || 'تولید خبر ناموفق بود.'), true);
    setNewsTopic('');
    flash(`📰 خبر ${NEWS_CAT[res.category]?.label || ''} منتشر شد (${res.ai ? `هوش مصنوعی: ${res.model || 'سرور'}` : 'قاعده‌محور سرور'}).`);
    await load(true);
  };

  const genSg = async () => {
    setBusy('sg');
    const res = await simAi('un_sg');
    setBusy('');
    if (!res.ok) return flash('❌ ' + (res.error || 'بیانیهٔ دبیرکل ناموفق بود.'), true);
    if (!res.reused && res.news_id) {
      try { notifyEvent('un_news', res.news_id); } catch { /* ignore */ }
      flash('🎙 بیانیهٔ تازهٔ دبیرکل سازمان ملل منتشر و به کانال‌ها اعلام شد.');
    } else {
      flash('ℹ️ آخرین بیانیهٔ دبیرکل کمتر از ۳۰ دقیقه پیش منتشر شده و همان برگردانده شد (بدون اعلان تکراری).');
    }
    await load(true);
  };

  const activeEvents = events.filter((e) => e.status === 'active');
  const cmap = Object.fromEntries(countries.map((c) => [c.country_id, c]));

  return (
    <div className="space-y-5">
      {(notice || errMsg) && (
        <div className={cn('border px-4 py-2.5 text-xs leading-6', CLIP_SM, notice ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200' : 'border-red-400/40 bg-red-400/10 text-red-200')}>
          {notice || errMsg}
        </div>
      )}
      {error && <SimError>{error}</SimError>}

      <div className="grid gap-5 xl:grid-cols-2">
        {/* ─────────── رویداد دستی ─────────── */}
        <SimCard accent="red" title="ایجاد رویداد دستی (با اثر واقعی)" icon={Flame}>
          <div className="grid gap-2 sm:grid-cols-3">
            <select value={type} onChange={(e) => setType(e.target.value)} className={selectCls} style={{ colorScheme: 'dark' }}>
              {ADMIN_EVENT_TYPES.map((t) => <option key={t} value={t}>{EVENT_META[t]?.icon} {EVENT_META[t]?.label || t}</option>)}
            </select>
            <select value={sev} onChange={(e) => setSev(e.target.value)} className={selectCls} style={{ colorScheme: 'dark' }}>
              {SEVERITIES.map((s) => <option key={s} value={s}>{SEVERITY_LABEL[s] || s}</option>)}
            </select>
            <select value={country} onChange={(e) => setCountry(e.target.value)} className={selectCls} style={{ colorScheme: 'dark' }}>
              <option value="">🎲 کشور تصادفی</option>
              {countries.map((c) => <option key={c.country_id} value={c.country_id}>{c.flag} {c.name_fa}</option>)}
            </select>
          </div>
          <p className="mt-2 text-[10px] leading-5 text-slate-500">
            رویداد با موتور <span dir="ltr" className="font-mono">sim_create_event</span> ساخته می‌شود (اثر روی شاخص‌ها، تلفات و خسارت) و خبر خودکار آن در خبرگزاری ثبت می‌شود. بلایای طبیعی، بحران اقتصادی، شورش و کودتا/سقوط دولت به کانال‌ها هم اعلان می‌شوند.
          </p>
          <Btn variant="red" className="mt-3 w-full" busy={busy === 'trigger'} onClick={trigger}>
            <Flame size={12} /> ایجاد رویداد {EVENT_META[type]?.label || type}
          </Btn>
          {last && (
            <div className="mt-3 border border-red-400/25 bg-red-400/[0.06] p-3 text-[10px] leading-5" dir="rtl">
              <p className="font-black text-white">{last.country_flag} {last.country_name} — {last.title}</p>
              {last.description && <p className="mt-1 text-slate-400">{last.description}</p>}
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Chip tone="red">{SEVERITY_LABEL[last.severity] || last.severity}</Chip>
                {Number(last.casualties) > 0 && <Chip tone="red">تلفات: {fmt(last.casualties)}</Chip>}
                {Number(last.economic_loss) > 0 && <Chip tone="amber">خسارت: {fmt(last.economic_loss)} WD</Chip>}
                <Chip>{EVENT_META[last.event_type]?.label || last.event_type}</Chip>
              </div>
            </div>
          )}
        </SimCard>

        {/* ─────────── تیک جهانی و ابزار AI ─────────── */}
        <div className="space-y-5">
          <SimCard accent="amber" title="تیک روزانهٔ جهانی" icon={Play}>
            <p className="text-[11px] leading-6 text-slate-400">
              شبیه‌ساز برای هر کشور بر اساس زمان واقعی تیک می‌خورد؛ اگر می‌خواهی اقتصاد جهان سریع‌تر جلو برود، همهٔ کشورها را برای حداکثر N روز تیک بزن.
            </p>
            <div className="mt-3 flex items-end gap-2">
              <div className="flex-1">
                <label className="mb-1 block text-[9px] text-slate-500">حداکثر روز جلوتر (۱ تا ۳۰)</label>
                <input type="number" min={1} max={30} value={maxDays} onChange={(e) => setMaxDays(e.target.value)} className={inputCls} />
              </div>
              <Btn variant="amber" busy={busy === 'tick'} onClick={tickAll}><RefreshCw size={12} /> اجرای تیک جهانی</Btn>
            </div>
            <p className="mt-2 text-[9px] text-slate-600">آخرین وضعیت: {faNum(countries.length)} کشور در نمای کلی جهان • {faNum(activeEvents.length)} رویداد فعال</p>
          </SimCard>

          <SimCard accent="fuchsia" title="ابزارهای هوش مصنوعی" icon={Sparkles}>
            <div className="grid gap-2 sm:grid-cols-[130px_1fr_auto]">
              <select value={newsCat} onChange={(e) => setNewsCat(e.target.value)} className={selectCls} style={{ colorScheme: 'dark' }} disabled={busy === 'news'}>
                {AI_NEWS_CATS.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.label}</option>)}
              </select>
              <input value={newsTopic} onChange={(e) => setNewsTopic(e.target.value)} maxLength={140} placeholder="موضوع خبر (اختیاری)" className={inputCls} disabled={busy === 'news'} />
              <Btn variant="fuchsia" busy={busy === 'news'} onClick={genNews}><Newspaper size={12} /> خبر AI</Btn>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
              <span className="text-[10px] leading-5 text-slate-500">بیانیهٔ دبیرکل سازمان ملل با بررسی وضعیت واقعی جهان (تا ۳۰ دقیقهٔ بعد تکراری منتشر نمی‌شود).</span>
              <Btn variant="blue" busy={busy === 'sg'} onClick={genSg}><Megaphone size={12} /> بیانیهٔ دبیرکل</Btn>
            </div>
          </SimCard>
        </div>
      </div>

      {/* ─────────── رویدادهای فعال ─────────── */}
      <SimCard accent="amber" title="رویدادهای اخیر کشورها" icon={Clock}
        right={<Btn variant="ghost" onClick={() => load(true)} disabled={loading}><RefreshCw size={12} /> بروزرسانی</Btn>}>
        {events.length === 0 ? (
          <SimEmpty icon="🕊️">هنوز رویدادی ثبت نشده است.</SimEmpty>
        ) : (
          <div className="max-h-[420px] space-y-2 overflow-y-auto pl-1">
            {events.map((ev) => {
              const meta = EVENT_META[ev.event_type] || { icon: '📌', label: ev.event_type };
              const c = cmap[ev.country_id];
              return (
                <div key={ev.id} className={cn('flex flex-wrap items-center gap-2 border p-3 text-[10px]', CLIP_SM, ev.status === 'active' ? 'border-white/15 bg-white/[0.04]' : 'border-white/5 bg-white/[0.015] opacity-70')}>
                  <span className="text-base">{meta.icon}</span>
                  <span className="min-w-0 flex-1 text-[11px] font-black text-white">{ev.title}</span>
                  <span className="text-slate-400">{c ? `${c.flag} ${c.name_fa}` : ''}</span>
                  <span className={cn('border px-1.5 py-0.5 text-[8px] font-black', CLIP_SM, SEVERITY_COLOR[ev.severity] || SEVERITY_COLOR.moderate)}>{SEVERITY_LABEL[ev.severity] || ev.severity}</span>
                  <span className="text-slate-500">{dateFa(ev.created_at)}</span>
                  {ev.status === 'active' ? (
                    <Btn variant="ghost" busy={busy === 'res-' + ev.id} onClick={() => resolve(ev)}><CheckCircle2 size={11} /> حل‌شده</Btn>
                  ) : (
                    <Chip tone="emerald">حل‌شده</Chip>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SimCard>

      {/* ─────────── آخرین خبرها ─────────── */}
      <SimCard accent="cyan" title="آخرین خروجی خبرگزاری جهانی" icon={Globe2}>
        {news.length === 0 ? <SimEmpty icon="📰">هنوز خبری منتشر نشده است.</SimEmpty> : (
          <div className="space-y-1.5">
            {news.map((n) => (
              <div key={n.id} className="flex flex-wrap items-center gap-2 border-b border-white/5 pb-1.5 text-[10px] text-slate-400">
                <span>{NEWS_CAT[n.category]?.icon || '📰'}</span>
                <span className="font-bold text-slate-200">{n.title}</span>
                <Chip>{NEWS_CAT[n.category]?.label || n.category}</Chip>
                <Chip tone={n.source === 'un' ? 'blue' : n.source === 'ai' ? 'amber' : 'slate'}>{n.source}</Chip>
                {n.is_breaking && <Chip tone="red">فوری</Chip>}
                <span className="mr-auto text-[9px] text-slate-600">{dateFa(n.created_at)}</span>
              </div>
            ))}
          </div>
        )}
      </SimCard>

      <SimInfo>
        همهٔ اقدام‌های ادمین در این بخش با توابع <span dir="ltr" className="font-mono text-[10px]">sim_admin_*</span> محافظت‌شده با بررسی نقش ادمین اجرا و در <span dir="ltr" className="font-mono text-[10px]">nx_audit</span> ثبت می‌شوند.
      </SimInfo>
    </div>
  );
}
