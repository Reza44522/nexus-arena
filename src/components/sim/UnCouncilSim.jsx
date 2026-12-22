import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Landmark, Gavel, CheckCircle2, XCircle, Clock, HandHeart, Radio, Trash2, RefreshCw, Sparkles, Megaphone, History,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { notifyEvent } from '../../lib/notify';
import {
  simRpc, simAi, simErrorText, faNum, fmt, dateFa, remainFa, MOTION_TYPES, MOTION_STATUS,
} from '../../lib/sim';
import {
  SimCard, Btn, Chip, SimError, SimInfo, SimEmpty, SimLoading, inputCls, selectCls, CLIP_SM,
} from './SimUi';
import { cn } from '../../utils/cn';

function effectText(type, effects) {
  const e = effects || {};
  if (type === 'aid') {
    const parts = [];
    if (e.aid_amount != null) parts.push(`کمک پرداختی: ${fmt(e.aid_amount)} WD`);
    if (e.requested_amount != null) parts.push(`درخواستی: ${fmt(e.requested_amount)} WD`);
    if (Number(e.global_fund) > 0) parts.push(`از صندوق جهانی: ${fmt(e.global_fund)} WD`);
    return parts.join(' • ') || 'کمک مالی اضطراری پرداخت شد';
  }
  if (type === 'sanction') return 'تحریم ۲۴ساعته اعمال شد (فروش ×۰٫۷۵، خرید ×۱٫۱۵، کاهش رضایت و تولید)';
  if (type === 'ceasefire') return 'آتش‌بس فوری اجرا شد و نبردهای فعال هدف پایان یافت';
  if (type === 'condemn') return 'محکومیت رسمی: کاهش محبوبیت و رضایت و جریمهٔ ۲٪ تولید ناخالص';
  if (type === 'recognition') return 'به‌رسمیت شناختن دولت: +۶ رضایت، +۵ محبوبیت، +۵ ثبات';
  if (type === 'peacekeeping') return 'نیروهای حافظ صلح: +۱۵ ثبات، +۳ رضایت و کاهش ناآرامی';
  return '';
}

export default function UnCouncilSim({ onChanged }) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [overview, setOverview] = useState([]);
  const [motions, setMotions] = useState([]);
  const [votes, setVotes] = useState([]);
  const [sgNews, setSgNews] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [pType, setPType] = useState('sanction');
  const [pTarget, setPTarget] = useState('');
  const [pTitle, setPTitle] = useState('');
  const [pDescr, setPDescr] = useState('');
  const [aidAmount, setAidAmount] = useState('500');
  const [aidReason, setAidReason] = useState('');
  const [sgBusy, setSgBusy] = useState(false);
  const closingRef = useRef(false);

  const flash = (m, isErr = false) => {
    if (isErr) { setErrMsg(m); setNotice(''); } else { setNotice(m); setErrMsg(''); }
    setTimeout(() => { setNotice(''); setErrMsg(''); }, 5500);
  };

  const closeExpired = useCallback(async (silent = true) => {
    if (closingRef.current) return;
    closingRef.current = true;
    try {
      const res = await simRpc('sim_un_close_expired');
      if (!res.ok || !res.data?.ok) {
        if (!silent) flash('❌ ' + (res.error || 'بستن قطعنامه‌ها ناموفق بود'), true);
        return;
      }
      const closed = Array.isArray(res.data.closed) ? res.data.closed : [];
      for (const c of closed) {
        if (c.status === 'passed' && c.id) {
          try { notifyEvent('resolution_passed', c.id); } catch { /* ignore */ }
        }
      }
      if (closed.length && !silent) {
        const passed = closed.filter((c) => c.status === 'passed').length;
        flash(`🏛 ${faNum(closed.length)} قطعنامه بسته شد — ${faNum(passed)} قطعنامه تصویب و اجرا شد.`);
        onChanged?.();
      }
    } finally {
      closingRef.current = false;
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading((prev) => (prev && overview.length === 0 ? true : prev));
    const [wR, mR, vR, nR] = await Promise.all([
      supabase.rpc('sim_world_overview'),
      supabase.from('sim_un_motions').select('*').order('created_at', { ascending: false }).limit(40),
      supabase.from('sim_un_votes').select('*').order('created_at', { ascending: false }).limit(300),
      supabase.from('sim_news').select('*').eq('category', 'un').eq('source', 'un').order('created_at', { ascending: false }).limit(12),
    ]);
    if (wR.error) setError(simErrorText(wR.error));
    else if (mR.error) setError(simErrorText(mR.error));
    else setError('');
    if (Array.isArray(wR.data)) setOverview(wR.data);
    setMotions(mR.data || []);
    setVotes(vR.data || []);
    const list = nR.data || [];
    const sg = list.find((n) => !n.meta?.motion_id) || null;
    setSgNews(sg);
    setLoading(false);
  }, [overview.length]);

  useEffect(() => {
    load(false).then(() => closeExpired(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    const t2 = setInterval(() => { closeExpired(true).then(() => load(true)); }, 30000);
    return () => { clearInterval(t); clearInterval(t2); };
  }, [closeExpired, load]);

  const me = useMemo(() => overview.find((o) => o.user_id === user?.id) || null, [overview, user?.id]);
  const countryMap = useMemo(() => Object.fromEntries(overview.map((o) => [o.country_id, o])), [overview]);
  const nameOf = (id) => { const c = countryMap[id]; return c ? `${c.flag} ${c.name_fa}` : '—'; };
  const voting = motions.filter((m) => m.status === 'voting');
  const archive = motions.filter((m) => m.status !== 'voting').slice(0, 8);
  const myVote = (motionId) => (me ? votes.find((v) => v.motion_id === motionId && v.country_id === me.country_id)?.vote : null);
  const votersOf = (motionId, v) => votes.filter((x) => x.motion_id === motionId && x.vote === v).map((x) => countryMap[x.country_id]?.flag || '🌐');
  const myVotingCount = me ? voting.filter((m) => m.proposer_country === me.country_id).length : 0;
  const passedCount = motions.filter((m) => m.status === 'passed').length;

  const refreshAll = async () => { await load(true); onChanged?.(); };

  const propose = async () => {
    if (!pTarget) return flash('❌ کشور هدف را انتخاب کن.', true);
    setBusy('propose');
    const res = await simRpc('sim_un_propose', {
      p_type: pType, p_target: pTarget, p_title: pTitle.trim() || null, p_descr: pDescr.trim() || null,
    });
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    flash('🏛 قطعنامهٔ تو روی میز شورای امنیت قرار گرفت و رأی موافق خودکارت ثبت شد.');
    setPTitle(''); setPDescr('');
    await load(true);
  };

  const requestAid = async () => {
    const amt = Math.round(Number(aidAmount));
    if (!Number.isFinite(amt) || amt < 100 || amt > 100000) return flash('❌ مبلغ درخواستی باید بین ۱۰۰ تا ۱۰۰٬۰۰۰ دلار جنگ باشد.', true);
    setBusy('aid');
    const res = await simRpc('sim_request_aid', { p_amount: amt, p_reason: aidReason.trim() || null });
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    flash(`💝 درخواست کمک ${fmt(amt)} دلاری ثبت شد — با تصویب شورا، کشورهای موافق تا ۵٪ بودجه (سقف ۱۵۰) کمک می‌کنند و صندوق جهانی کمبود را جبران می‌کند.`);
    setAidReason('');
    await load(true);
  };

  const vote = async (motionId, v) => {
    setBusy(motionId + v);
    const res = await simRpc('sim_un_vote', { p_motion: motionId, p_vote: v });
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    flash(v === 'for' ? '✅ رأی موافق ثبت شد.' : '❌ رأی مخالف ثبت شد.');
    await load(true);
  };

  const withdraw = async (motionId) => {
    setBusy('wd' + motionId);
    const res = await simRpc('sim_un_withdraw', { p_motion: motionId });
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    flash('🗑 قطعنامه پس گرفته شد.');
    await load(true);
  };

  const closeNow = async () => {
    setBusy('close');
    await closeExpired(false);
    await load(true);
    setBusy('');
  };

  const askSg = async () => {
    setSgBusy(true);
    const res = await simAi('un_sg');
    setSgBusy(false);
    if (!res.ok) return flash('❌ ' + (res.error || 'صدور بیانیه ممکن نشد.'), true);
    if (res.item) setSgNews(res.item);
    if (!res.reused && res.news_id) {
      try { notifyEvent('un_news', res.news_id); } catch { /* ignore */ }
      flash('🎙 بیانیهٔ جدید دبیرکل سازمان ملل منتشر شد.');
      await load(true);
    } else {
      flash('ℹ️ آخرین بیانیهٔ دبیرکل کمتر از ۳۰ دقیقه پیش منتشر شده و همان نمایش داده می‌شود.');
    }
  };

  if (loading && overview.length === 0 && !error) return <SimLoading label="در حال بارگذاری شورای امنیت جهانی..." />;

  return (
    <div className="space-y-5">
      {(notice || errMsg) && (
        <div className={cn('border px-4 py-2.5 text-xs leading-6', CLIP_SM, notice ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200' : 'border-red-400/40 bg-red-400/10 text-red-200')}>
          {notice || errMsg}
        </div>
      )}
      {error && <SimError>{error}</SimError>}

      {/* ─────────── آمار و دبیرکل ─────────── */}
      <div className="grid gap-5 lg:grid-cols-3">
        <SimCard accent="blue" title="شورای امنیت جهانی — عضو فعال" icon={Landmark}>
          <div className="grid grid-cols-2 gap-2">
            <div className={cn('border border-blue-400/30 bg-blue-400/10 p-3', CLIP_SM)}>
              <p className="text-[9px] text-blue-300/80">کشورهای عضو</p>
              <p className="mt-1 font-display text-lg font-black text-blue-200">{faNum(overview.length)}</p>
            </div>
            <div className={cn('border border-amber-400/30 bg-amber-400/10 p-3', CLIP_SM)}>
              <p className="text-[9px] text-amber-300/80">قطعنامه‌های در رأی‌گیری</p>
              <p className="mt-1 font-display text-lg font-black text-amber-200">{faNum(voting.length)}</p>
            </div>
            <div className={cn('border border-emerald-400/30 bg-emerald-400/10 p-3', CLIP_SM)}>
              <p className="text-[9px] text-emerald-300/80">تصویب‌شده</p>
              <p className="mt-1 font-display text-lg font-black text-emerald-200">{faNum(passedCount)}</p>
            </div>
            <div className={cn('border border-fuchsia-400/30 bg-fuchsia-400/10 p-3', CLIP_SM)}>
              <p className="text-[9px] text-fuchsia-300/80">قطعنامه‌های فعال من</p>
              <p className="mt-1 font-display text-lg font-black text-fuchsia-200">{faNum(myVotingCount)} / ۳</p>
            </div>
          </div>
          <p className="mt-3 text-[10px] leading-5 text-slate-500">
            تصویب قطعنامه: حداقل ۲ رأی موافق (اگر تعداد کشورها کمتر باشد، به تعداد کشورها) و موافق بیشتر از مخالف. هر قطعنامه ۲۴ ساعت مهلت رأی‌گیری دارد.
          </p>
          <Btn variant="ghost" className="mt-3 w-full" busy={busy === 'close'} onClick={closeNow}>
            <RefreshCw size={12} /> بستن قطعنامه‌های منقضی و اجرای آرا
          </Btn>
        </SimCard>

        <SimCard
          accent="fuchsia"
          className="lg:col-span-2"
          title="دبیرکل هوشمند سازمان ملل"
          icon={Megaphone}
          right={<Btn variant="fuchsia" busy={sgBusy} onClick={askSg}><Sparkles size={12} /> صدور بیانیهٔ دبیرکل</Btn>}
        >
          <p className="text-[11px] leading-6 text-slate-400">
            دبیرکل با بررسی وضعیت واقعی کشورها، جنگ‌ها، بحران‌ها و قطعنامه‌های اخیر، بیانیه‌ای رسمی منتشر می‌کند.
            هر بیانیه در خبرگزاری جهانی و کانال‌های اطلاع‌رسانی ثبت می‌شود و تا ۳۰ دقیقه بعد، درخواست تازه دوباره همان بیانیه را برمی‌گرداند (ضدتکرار).
          </p>
          {sgNews ? (
            <div className="mt-3 border border-fuchsia-400/25 bg-fuchsia-400/[0.06] p-3" dir="rtl">
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <Chip tone="fuchsia">🏛 دبیرکل سازمان ملل</Chip>
                {sgNews.is_breaking && <Chip tone="red">🚨 فوری</Chip>}
                {sgNews.meta?.ai_generated && <Chip tone="amber">🤖 تولید هوش مصنوعی</Chip>}
                <span className="mr-auto text-[9px] text-slate-500">{dateFa(sgNews.created_at)}</span>
              </div>
              <h4 className="text-sm font-black text-white">{sgNews.title}</h4>
              <p className="mt-2 whitespace-pre-line text-[11px] leading-6 text-slate-300">{sgNews.body}</p>
            </div>
          ) : (
            <SimEmpty icon="🎙">هنوز بیانیه‌ای از دبیرکل منتشر نشده است.</SimEmpty>
          )}
          {!me && <p className="mt-3 text-[10px] text-amber-300">برای رأی‌دادن و ثبت قطعنامه باید کشور داشته باشی؛ ولی می‌توانی بیانیهٔ دبیرکل را منتشر کنی.</p>}
        </SimCard>
      </div>

      {/* ─────────── فرم‌های پیشنهاد ─────────── */}
      {me && (
        <div className="grid gap-5 lg:grid-cols-3">
          <SimCard accent="blue" title="پیشنهاد قطعنامه" icon={Gavel} className="lg:col-span-2">
            <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {Object.entries(MOTION_TYPES).map(([k, t]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => { setPType(k); if (k === 'aid' && pTarget === me.country_id) setPTarget(''); }}
                  className={cn(
                    'border p-2.5 text-right text-[10px] font-bold transition', CLIP_SM,
                    pType === k ? 'border-blue-400/60 bg-blue-400/15 text-blue-200' : 'border-white/10 bg-white/5 text-slate-400 hover:border-blue-400/30 hover:text-white',
                  )}
                >
                  <span className="flex items-center gap-1.5 text-[11px]">{t.icon} {t.label}</span>
                  <span className="mt-1 block text-[8px] font-normal leading-4 opacity-75">{t.desc}</span>
                </button>
              ))}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <select value={pTarget} onChange={(e) => setPTarget(e.target.value)} className={selectCls} style={{ colorScheme: 'dark' }}>
                <option value="">{pType === 'aid' ? 'کشور دریافت‌کنندهٔ کمک...' : 'کشور هدف...'}</option>
                {overview
                  .filter((c) => (pType === 'aid' ? c.country_id !== me.country_id : c.country_id !== me.country_id))
                  .map((c) => <option key={c.country_id} value={c.country_id}>{c.flag} {c.name_fa} — {c.leader_name}</option>)}
              </select>
              <input value={pTitle} onChange={(e) => setPTitle(e.target.value)} maxLength={160} placeholder="عنوان قطعنامه (اختیاری — خودکار ساخته می‌شود)" className={inputCls} />
            </div>
            <textarea value={pDescr} onChange={(e) => setPDescr(e.target.value)} rows={2} maxLength={600} placeholder="توضیح و دلایل قطعنامه (اختیاری)..." className={cn(inputCls, 'mt-2 resize-y')} />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] text-slate-500">رأی موافق تو به‌صورت خودکار ثبت می‌شود • حداکثر ۳ قطعنامهٔ فعال هم‌زمان</span>
              <Btn variant="blue" busy={busy === 'propose'} disabled={!pTarget} onClick={propose}>🏛 ثبت قطعنامه</Btn>
            </div>
          </SimCard>

          <SimCard accent="emerald" title="درخواست کمک مالی فوری" icon={HandHeart}>
            <p className="mb-3 text-[11px] leading-6 text-slate-400">
              کمک اضطراری برای کشور خودت درخواست کن. با تصویب شورا، کشورهای موافق حداکثر ۵٪ بودجه (سقف ۱۵۰ دلار جنگ) کمک می‌کنند و صندوق اضطراری جهانی بقیه را تا سقف درخواست تأمین می‌کند.
            </p>
            <label className="mb-1 block text-[9px] text-slate-500">مبلغ درخواستی (دلار جنگ — بین ۱۰۰ تا ۱۰۰٬۰۰۰)</label>
            <input type="number" min={100} max={100000} value={aidAmount} onChange={(e) => setAidAmount(e.target.value)} className={inputCls} />
            <div className="mt-2 flex gap-1.5">
              {[300, 500, 1500, 5000].map((v) => (
                <button key={v} type="button" onClick={() => setAidAmount(String(v))} className={cn('border border-white/10 bg-white/5 px-2 py-1 text-[9px] text-slate-300 hover:border-emerald-400/40', CLIP_SM)}>
                  {fmt(v)}
                </button>
              ))}
            </div>
            <label className="mb-1 mt-3 block text-[9px] text-slate-500">دلیل درخواست (اختیاری)</label>
            <input value={aidReason} onChange={(e) => setAidReason(e.target.value)} maxLength={400} placeholder="مثلاً: بازسازی پس از زلزله..." className={inputCls} />
            <Btn variant="emerald" className="mt-3 w-full" busy={busy === 'aid'} onClick={requestAid}>💝 ثبت درخواست کمک</Btn>
          </SimCard>
        </div>
      )}

      {/* ─────────── قطعنامه‌های در رأی‌گیری ─────────── */}
      <SimCard accent="amber" title="قطعنامه‌های در حال رأی‌گیری" icon={Radio} right={<Chip tone="amber">{faNum(voting.length)} فعال</Chip>}>
        {voting.length === 0 ? (
          <SimEmpty icon="🕊️">قطعنامهٔ فعالی روی میز نیست — آرامش دیپلماتیک!</SimEmpty>
        ) : (
          <div className="space-y-3">
            {voting.map((m) => {
              const t = MOTION_TYPES[m.type] || { label: m.type, icon: '📌', desc: '' };
              const isProp = me && m.proposer_country === me.country_id;
              const mv = myVote(m.id);
              const total = Number(m.votes_for) + Number(m.votes_against);
              const pctFor = total > 0 ? Math.round((Number(m.votes_for) / total) * 100) : 100;
              const expired = new Date(m.ends_at).getTime() <= now;
              return (
                <div key={m.id} className={cn('border border-white/12 bg-white/[0.03] p-4', CLIP_SM)}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn('border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 text-[10px] font-black text-amber-200', CLIP_SM)}>{t.icon} {t.label}</span>
                    <span className="min-w-0 flex-1 text-xs font-black text-white">{m.title}</span>
                    <span className="flex items-center gap-1 text-[10px] text-slate-400">
                      <Clock size={11} /> {expired ? 'منقضی — در انتظار بستن' : remainFa(m.ends_at, now)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[10px] text-slate-400">
                    {m.type === 'aid' ? 'دریافت‌کننده' : 'هدف'}: {nameOf(m.target_country)} • پیشنهاددهنده: {nameOf(m.proposer_country)}
                  </p>
                  {m.descr && <p className="mt-1 text-[10px] leading-5 text-slate-500">«{m.descr}»</p>}
                  <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full bg-gradient-to-r from-emerald-400 to-cyan-400 transition-all duration-700" style={{ width: `${pctFor}%` }} />
                    <div className="h-full bg-gradient-to-r from-red-500 to-rose-400 transition-all duration-700" style={{ width: `${100 - pctFor}%` }} />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[9px]">
                    <span className="text-emerald-300">موافق {faNum(m.votes_for)}: {votersOf(m.id, 'for').join(' ') || '—'}</span>
                    <span className="text-red-400">مخالف {faNum(m.votes_against)}: {votersOf(m.id, 'against').join(' ') || '—'}</span>
                  </div>
                  {me && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {mv ? (
                        <span className={cn('flex items-center gap-1 text-[10px] font-black', mv === 'for' ? 'text-emerald-300' : 'text-red-300')}>
                          {mv === 'for' ? <CheckCircle2 size={12} /> : <XCircle size={12} />} رأی تو: {mv === 'for' ? 'موافق' : 'مخالف'}
                          {isProp ? ' (پیشنهاددهنده)' : ''}
                        </span>
                      ) : (
                        <>
                          <Btn variant="emerald" busy={busy === m.id + 'for'} disabled={expired} onClick={() => vote(m.id, 'for')} className="flex-1">✅ موافق</Btn>
                          <Btn variant="red" busy={busy === m.id + 'against'} disabled={expired} onClick={() => vote(m.id, 'against')} className="flex-1">❌ مخالف</Btn>
                        </>
                      )}
                      {isProp && (
                        <Btn variant="ghost" busy={busy === 'wd' + m.id} onClick={() => withdraw(m.id)}><Trash2 size={11} /> پس گرفتن</Btn>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SimCard>

      {/* ─────────── بایگانی ─────────── */}
      <SimCard accent="slate" title="بایگانی قطعنامه‌های شورای امنیت" icon={History}>
        {archive.length === 0 ? (
          <SimEmpty icon="📜">هنوز قطعنامه‌ای بسته نشده است.</SimEmpty>
        ) : (
          <div className="space-y-2">
            {archive.map((m) => {
              const t = MOTION_TYPES[m.type] || { label: m.type, icon: '📌' };
              const st = MOTION_STATUS[m.status] || { label: m.status, cls: 'border-white/10 bg-white/5 text-slate-400' };
              return (
                <div key={m.id} className={cn('border border-white/10 bg-white/[0.02] p-3', CLIP_SM)}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm">{t.icon}</span>
                    <span className="min-w-0 flex-1 text-[11px] font-black text-white">{m.title}</span>
                    <span className={cn('border px-2 py-0.5 text-[8px] font-black', CLIP_SM, st.cls)}>{st.label}</span>
                    <span className="text-[9px] text-slate-500">{dateFa(m.passed_at || m.created_at)}</span>
                  </div>
                  <p className="mt-1 text-[10px] text-slate-400">
                    {m.type === 'aid' ? 'دریافت‌کننده' : 'هدف'}: {nameOf(m.target_country)} • آرا: {faNum(m.votes_for)} موافق / {faNum(m.votes_against)} مخالف
                  </p>
                  {m.status === 'passed' && <p className="mt-1 text-[10px] leading-5 text-emerald-300/90">اثر اجراشده: {effectText(m.type, m.effects)}</p>}
                </div>
              );
            })}
          </div>
        )}
      </SimCard>

      <SimInfo>
        قطعنامه‌های این بخش (شورای امنیت نوین) داده‌های واقعی کشورها را تغییر می‌دهند: کمک مالی به بودجهٔ هدف واریز می‌شود، تحریم ۲۴ساعته روی بازار و مالیات اثر می‌گذارد، آتش‌بس نبردهای فعال را پایان می‌دهد و حافظ صلح/به‌رسمیت‌شناسی شاخص‌های سیاسی را تغییر می‌دهد. نتایج در خبرگزاری جهانی و کانال‌های اطلاع‌رسانی هم منتشر می‌شود.
      </SimInfo>
    </div>
  );
}
