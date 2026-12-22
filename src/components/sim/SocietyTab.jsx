import { useCallback, useEffect, useMemo, useState } from 'react';
import { Users, Landmark, Megaphone, Vote, RefreshCw, ShieldAlert, Activity, Clock, CheckCircle2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { notifyEvent } from '../../lib/notify';
import {
  simRpc, simErrorText, notifySimEvents, faNum, fmt, pct, dateFa, remainFa,
  EVENT_META, SEVERITY_LABEL, SEVERITY_COLOR, GOV_STATUS,
} from '../../lib/sim';
import {
  SimCard, Btn, Chip, MeterRow, SimError, SimInfo, SimEmpty, SimLoading, inputCls, ACCENTS, CLIP_SM,
} from './SimUi';
import { cn } from '../../utils/cn';

export default function SocietyTab({ country, refreshKey = 0, onCountryReload }) {
  const [state, setState] = useState(null);
  const [events, setEvents] = useState([]);
  const [elections, setElections] = useState([]);
  const [myVotes, setMyVotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [topic, setTopic] = useState('');
  const [selCand, setSelCand] = useState('');
  const [now, setNow] = useState(Date.now());

  const flash = (m, isErr = false) => {
    if (isErr) { setErrMsg(m); setNotice(''); } else { setNotice(m); setErrMsg(''); }
    setTimeout(() => { setNotice(''); setErrMsg(''); }, 5000);
  };

  const load = useCallback(async (silent = false) => {
    if (!country?.id) return;
    if (!silent) setLoading((prev) => (state ? prev : true));
    const tick = await simRpc('sim_tick', { p_country: country.id });
    if (!tick.ok) {
      setError(tick.error);
      setLoading(false);
      return;
    }
    const d = tick.data || {};
    setState(d.state || null);
    setError('');
    const fresh = Array.isArray(d.events) ? d.events : [];
    if (fresh.length) {
      notifySimEvents(fresh);
      if (!silent) flash(`📡 ${faNum(fresh.length)} رویداد تازه در کشور رخ داد — جزئیات را پایین ببین.`);
    }
    const [evR, elR, bR, vR] = await Promise.all([
      supabase.from('sim_events').select('*').eq('country_id', country.id).order('created_at', { ascending: false }).limit(30),
      supabase.from('sim_elections').select('*').eq('country_id', country.id).order('created_at', { ascending: false }).limit(6),
      supabase.from('sim_buildings').select('*').eq('country_id', country.id),
      supabase.from('sim_election_votes').select('election_id, candidate_id').eq('country_id', country.id),
    ]);
    if (evR.error) setError(simErrorText(evR.error));
    setEvents(evR.data || []);
    setElections(elR.data || []);
    setMyVotes(vR.data || []);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country?.id]);

  useEffect(() => { load(false); }, [load]);
  useEffect(() => { if (refreshKey > 0) load(true); /* eslint-disable-next-line */ }, [refreshKey]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  const activeElection = useMemo(() => elections.find((e) => e.status === 'voting') || null, [elections]);
  const recentFinished = useMemo(() => elections.filter((e) => e.status === 'finished').slice(0, 3), [elections]);

  useEffect(() => {
    if (!activeElection) { setSelCand(''); return; }
    const mine = myVotes.find((v) => v.election_id === activeElection.id)?.candidate_id || '';
    setSelCand((prev) => mine || prev || '');
  }, [activeElection, myVotes]);

  const syncNow = async () => {
    setBusy('tick');
    await load(true);
    setBusy('');
    flash('✅ وضعیت کشور با موتور شبیه‌ساز همگام شد.');
    onCountryReload?.();
  };

  const holdSpeech = async () => {
    setBusy('speech');
    const res = await simRpc('sim_hold_speech', { p_topic: topic.trim() || null });
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    if (res.data?.state) setState(res.data.state);
    setTopic('');
    flash('🎤 سخنرانی برگزار شد: +۳ رضایت، +۴ محبوبیت و +۲ ثبات.');
    onCountryReload?.();
  };

  const startElection = async () => {
    setBusy('el-start');
    const res = await simRpc('sim_election_start');
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    flash('🗳 انتخابات آغاز شد — نامزد مورد نظرت را انتخاب و رأی بده.');
    setSelCand('');
    await load(true);
  };

  const voteElection = async (candidateId) => {
    if (!activeElection) return;
    setBusy('vote');
    const res = await simRpc('sim_election_vote', { p_election: activeElection.id, p_candidate: candidateId });
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    setSelCand(candidateId);
    setMyVotes((prev) => {
      const rest = prev.filter((v) => v.election_id !== activeElection.id);
      return [...rest, { election_id: activeElection.id, candidate_id: candidateId }];
    });
    setElections((prev) => prev.map((e) => (e.id === activeElection.id ? { ...e, total_votes: res.data?.total_votes ?? e.total_votes } : e)));
    flash('✅ رأی تو ثبت شد. (در صورت نیاز می‌توانی تا پایان مهلت رأیت را تغییر دهی)');
  };

  const closeElection = async () => {
    if (!activeElection) return;
    setBusy('el-close');
    const res = await simRpc('sim_election_close', { p_election: activeElection.id });
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    const d = res.data || {};
    if (d.changed && d.event_id) {
      try { notifyEvent('government_change', d.event_id); } catch { /* ignore */ }
    }
    flash(d.changed
      ? `🗳 ${d.winner} از حزب ${d.party || 'مستقل'} با ${faNum(d.votes)} رأی برنده شد و دولت تغییر کرد!`
      : `🗳 ${d.winner} با ${faNum(d.votes)} رأی پیروز شد و رهبری دولت را حفظ کرد.`);
    setSelCand('');
    await load(true);
    onCountryReload?.();
  };

  if (loading && !state) return <SimLoading />;

  if (!state) {
    return (
      <SimCard title="شبیه‌ساز کشور" icon={ShieldAlert} accent="red">
        <SimError>{error || 'وضعیت کشور دریافت نشد.'}</SimError>
        <Btn className="mt-3" variant="ghost" onClick={() => load(false)}>تلاش دوباره</Btn>
      </SimCard>
    );
  }

  const gov = GOV_STATUS[state.gov_status] || GOV_STATUS.stable;
  const speechUntil = state.last_speech_at ? new Date(state.last_speech_at).getTime() + 12 * 3600 * 1000 : 0;
  const speechRemain = Math.max(0, speechUntil - now);
  const st = state;
  const netMig = Number(st.net_migration) || 0;

  return (
    <div className="space-y-5">
      {(notice || errMsg) && (
        <div className={cn('border px-4 py-2.5 text-xs leading-6', CLIP_SM, notice ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200' : 'border-red-400/40 bg-red-400/10 text-red-200')}>
          {notice || errMsg}
        </div>
      )}
      {error && <SimError>{error}</SimError>}

      {/* ─────────── دولت و شاخص‌های اجتماعی ─────────── */}
      <SimCard
        accent="amber"
        title="دولت و وضعیت اجتماعی"
        icon={Landmark}
        right={<Btn variant="ghost" busy={busy === 'tick'} onClick={syncNow}><RefreshCw size={12} /> همگام‌سازی / تیک روزانه</Btn>}
      >
        <div className="flex flex-wrap items-center gap-4">
          <div className={cn('grid h-16 w-16 shrink-0 place-items-center border border-amber-400/30 bg-gradient-to-br from-amber-400/15 to-red-500/15 text-3xl', CLIP_SM)}>
            {country.flag || '🌐'}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-black text-white">{st.leader_name}</h2>
              <Chip tone="amber">{st.leader_title}</Chip>
              <span className={cn('inline-flex items-center gap-1 border px-2 py-0.5 text-[9px] font-black', CLIP_SM, gov.cls)}>{gov.label}</span>
              {st.collapsed && <Chip className="border-red-400/60 bg-red-500/20 text-red-200">⚠️ دولت ساقط شده</Chip>}
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              حزب {st.party} • ایدئولوژی {st.ideology} • نوع حکومت {st.government_type} • جمعیت {fmt(st.population)} نفر
            </p>
            <p className="mt-1 text-[10px] text-slate-500">
              آخرین تیک: {dateFa(st.last_tick_at)} {st.next_election_at ? `• انتخابات بعدی: ${dateFa(st.next_election_at, false)}` : ''}
              {st.collapse_reason ? ` • علت سقوط: ${st.collapse_reason}` : ''}
            </p>
          </div>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <MeterRow label="🙂 رضایت عمومی" value={st.public_satisfaction} danger={Number(st.public_satisfaction) < 28}
            hint={Number(st.public_satisfaction) < 28 ? 'زیر ۲۸٪: خطر اعتراض و شورش!' : 'زیر ۲۸٪ اعتراض، زیر ۱۴٪ شورش'} />
          <MeterRow label="👍 محبوبیت رهبر" value={st.approval} danger={Number(st.approval) < 25} hint="زیر ۲۰٪ همراه با رضایت زیر ۵٪ خطر سقوط دولت" />
          <MeterRow label="🏛️ ثبات سیاسی" value={st.stability} danger={Number(st.stability) < 40} hint="شورش و بحران‌ها آن را کم می‌کنند" />
          <MeterRow label="👥 اشتغال (نرخ بیکاری)" value={st.unemployment} danger={Number(st.unemployment) > 15}
            colorClass={Number(st.unemployment) > 15 ? 'from-red-500 to-rose-400' : Number(st.unemployment) > 10 ? 'from-amber-400 to-orange-500' : 'from-emerald-400 to-cyan-500'}
            hint="کارخانه و زیرساخت بیکاری را کاهش می‌دهند" />
          <MeterRow label="🍞 امنیت غذایی" value={st.food_security} danger={Number(st.food_security) < 45} hint="مزرعه و پیمان تجارت آن را تقویت می‌کنند" />
          <MeterRow label="⚡ امنیت انرژی" value={st.energy_security} danger={Number(st.energy_security) < 45} hint="نیروگاه امنیت انرژی را بالا می‌برد" />
          <MeterRow label="🏥 شاخص سلامت" value={st.healthcare_index} danger={Number(st.healthcare_index) < 35} hint="بیمارستان و هزینهٔ سلامت" />
          <MeterRow label="🏫 شاخص آموزش" value={st.education_index} danger={Number(st.education_index) < 35} hint="مدرسه و هزینهٔ آموزش" />
          <MeterRow label="🛣️ شاخص زیرساخت" value={st.infrastructure_index} danger={Number(st.infrastructure_index) < 35} hint="زیرساخت، مسکن و هزینهٔ زیرساخت" />
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Chip tone="red">🕵️ فساد: {pct(st.corruption)}</Chip>
          <Chip tone="cyan">📊 نرخ ارز: {faNum(Number(st.exchange_rate).toFixed(2))}</Chip>
          <Chip tone="fuchsia">📈 شاخص بورس: {fmt(st.stock_index)}</Chip>
          <Chip tone={netMig > 0 ? 'emerald' : netMig < 0 ? 'red' : 'slate'}>
            🚶 مهاجرت خالص روزانه: {netMig > 0 ? '+' : netMig < 0 ? '−' : ''}{faNum(Math.abs(netMig))} نفر
          </Chip>
        </div>
        <p className="mt-2 text-[9px] leading-5 text-slate-500">
          مهاجرت خالص از رضایت عمومی، بیکاری، امنیت غذایی و انرژی، ثبات سیاسی و بحران‌ها محاسبه می‌شود و مستقیماً روی جمعیت، تولید ناخالص و تقاضای مسکن اثر می‌گذارد.
        </p>
      </SimCard>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* ─────────── سخنرانی ─────────── */}
        <SimCard accent="fuchsia" title="سخنرانی رسمی رهبر" icon={Megaphone}>
          <p className="mb-3 text-[11px] leading-6 text-slate-400">
            هر ۱۲ ساعت یک‌بار می‌توانی برای مردم سخنرانی کنی: <b className="text-fuchsia-300">+۳ رضایت</b>، <b className="text-fuchsia-300">+۴ محبوبیت</b> و <b className="text-fuchsia-300">+۲ ثبات</b>.
          </p>
          <input value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={120} placeholder="موضوع سخنرانی (اختیاری)؛ مثلاً: برنامهٔ ملی اشتغال..." className={inputCls} />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[10px] text-slate-500">
              {speechRemain > 0 ? `⏳ سخنرانی بعدی: ${remainFa(speechUntil, now)}` : '✅ آمادهٔ سخنرانی'}
              {st.last_speech_at ? ` • آخرین بار: ${dateFa(st.last_speech_at)}` : ''}
            </span>
            <Btn variant="fuchsia" busy={busy === 'speech'} onClick={holdSpeech} disabled={speechRemain > 0}>
              🎤 برگزاری سخنرانی
            </Btn>
          </div>
        </SimCard>

        {/* ─────────── انتخابات ─────────── */}
        <SimCard accent="blue" title="انتخابات و تغییر دولت" icon={Vote}>
          {!activeElection ? (
            <>
              <p className="mb-3 text-[11px] leading-6 text-slate-400">
                انتخابات بعدی را آغاز کن. رأی تو <b className="text-blue-300">۱۲۰ امتیاز</b> وزن دارد و رأی عمومی شبیه‌سازی‌شدهٔ رئیس‌جمهور فعلی برابر <b className="text-blue-300">۳۶۰ × رضایت ÷ ۱۰۰</b> است؛ پس با رضایت پایین احتمال تغییر دولت زیاد است.
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] text-slate-500">هر ۷ روز یک‌بار (مگر پس از سقوط دولت) • مدت رأی‌گیری: ۲۴ ساعت</span>
                <Btn variant="blue" busy={busy === 'el-start'} onClick={startElection}>🗳 آغاز انتخابات</Btn>
              </div>
              {recentFinished.length > 0 && (
                <div className="mt-4 space-y-1.5 border-t border-white/10 pt-3">
                  <p className="text-[9px] font-bold uppercase tracking-widest text-slate-500">نتایج اخیر</p>
                  {recentFinished.map((e) => (
                    <p key={e.id} className="flex items-center gap-2 text-[10px] text-slate-400">
                      <CheckCircle2 size={11} className="text-emerald-300" /> {e.winner_name} — {faNum(e.total_votes)} رأی بازیکن • {dateFa(e.finished_at)}
                    </p>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <Chip tone="blue">🗳 رأی‌گیری فعال</Chip>
                <span className="flex items-center gap-1 text-[10px] text-slate-400"><Clock size={11} /> {remainFa(activeElection.ends_at, now)} تا پایان مهلت</span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {(activeElection.candidates || []).map((c) => {
                  const selected = selCand === c.id;
                  const mine = myVotes.find((v) => v.election_id === activeElection.id)?.candidate_id === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelCand(c.id)}
                      className={cn(
                        'border p-3 text-right transition',
                        CLIP_SM,
                        selected ? 'border-blue-400/70 bg-blue-400/15 shadow-[0_0_18px_rgba(59,130,246,0.2)]' : 'border-white/10 bg-white/5 hover:border-blue-400/40',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-white">{c.name}</span>
                        {c.incumbent ? <Chip tone="amber">رئیس‌جمهور فعلی</Chip> : null}
                      </div>
                      <p className="mt-1 text-[9px] text-slate-400">{c.party} • {c.ideology}</p>
                      {c.platform ? <p className="mt-1.5 text-[9px] leading-4 text-slate-500">{c.platform}</p> : null}
                      <div className="mt-2 flex items-center justify-between">
                        <span className="text-[9px] text-slate-500">{faNum(activeElection.total_votes || 0)} رأی ثبت‌شده</span>
                        {mine ? <span className="text-[9px] font-bold text-emerald-300">✅ رأی فعلی تو</span> : selected ? <span className="text-[9px] font-bold text-blue-300">انتخاب‌شده</span> : null}
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <Btn variant="blue" busy={busy === 'vote'} disabled={!selCand} onClick={() => voteElection(selCand)}>🗳 ثبت رأی من</Btn>
                <Btn variant="ghost" busy={busy === 'el-close'} onClick={closeElection}>📢 پایان رأی‌گیری و اعلام نتیجه</Btn>
              </div>
              <p className="mt-2 text-[9px] leading-4 text-slate-500">بستن نتایج پس از ۱۰ دقیقه از شروع (با داشتن حداقل یک رأی) یا پس از پایان مهلت ۲۴ساعته ممکن است. اگر دولت تغییر کند، خبر آن در کانال‌ها منتشر می‌شود.</p>
            </>
          )}
        </SimCard>
      </div>

      {/* ─────────── رویدادها ─────────── */}
      <SimCard accent="red" title="رویدادها و بحران‌های کشور" icon={Activity}
        right={<Chip tone="red">{faNum(events.filter((e) => e.status === 'active').length)} فعال</Chip>}>
        {events.length === 0 ? (
          <SimEmpty icon="🕊️">هنوز رویدادی ثبت نشده است. با تیک روزانه، رویدادهای متناسب با وضعیت کشور (بلایای طبیعی، بحران اقتصادی، شورش...) خودکار ایجاد می‌شوند.</SimEmpty>
        ) : (
          <div className="max-h-[440px] space-y-2 overflow-y-auto pl-1">
            {events.map((ev) => {
              const meta = EVENT_META[ev.event_type] || { icon: '📌', label: ev.event_type };
              const sevCls = SEVERITY_COLOR[ev.severity] || SEVERITY_COLOR.moderate;
              return (
                <div key={ev.id} className={cn(
                  'border p-3',
                  CLIP_SM,
                  ev.status === 'active' ? 'border-white/15 bg-white/[0.04]' : 'border-white/5 bg-white/[0.015] opacity-70',
                )}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-lg">{meta.icon}</span>
                    <span className="min-w-0 flex-1 text-xs font-black text-white">{ev.title}</span>
                    <span className={cn('border px-2 py-0.5 text-[8px] font-black', CLIP_SM, sevCls)}>{SEVERITY_LABEL[ev.severity] || ev.severity}</span>
                    <span className={cn('border px-2 py-0.5 text-[8px] font-bold', CLIP_SM, ev.status === 'active' ? 'border-red-400/40 bg-red-400/10 text-red-300' : 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300')}>
                      {ev.status === 'active' ? 'فعال' : 'حل‌شده'}
                    </span>
                  </div>
                  {ev.description && <p className="mt-1.5 text-[10px] leading-5 text-slate-400">{ev.description}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[9px] text-slate-500">
                    <Chip>{meta.label}</Chip>
                    {Number(ev.casualties) > 0 && <Chip tone="red">تلفات: {fmt(ev.casualties)} نفر</Chip>}
                    {Number(ev.economic_loss) > 0 && <Chip tone="amber">خسارت: {fmt(ev.economic_loss)} دلار جنگ</Chip>}
                    <span className="mr-auto">{dateFa(ev.created_at)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SimCard>

      <SimInfo>
        همهٔ تغییرات این صفحه در جدول‌های واقعی دیتابیس ثبت می‌شوند؛ تاریخچهٔ اقدامات و تصمیم‌ها در بخش اقتصادی (گزارش حسابرسی) قابل مشاهده است.
      </SimInfo>
    </div>
  );
}
