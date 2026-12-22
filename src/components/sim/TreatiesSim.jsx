import { useCallback, useEffect, useMemo, useState } from 'react';
import { Handshake, ScrollText, Check, X, Ban, Send, RefreshCw } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { notifyEvent } from '../../lib/notify';
import { simRpc, simErrorText, faNum, dateFa, TREATY_KINDS } from '../../lib/sim';
import { SimCard, Btn, Chip, SimError, SimInfo, SimEmpty, SimLoading, selectCls, CLIP_SM } from './SimUi';
import { cn } from '../../utils/cn';

const STATUS = {
  pending: { label: 'در انتظار پاسخ', cls: 'border-amber-400/40 bg-amber-400/10 text-amber-300' },
  active: { label: 'فعال', cls: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' },
  rejected: { label: 'رد شده', cls: 'border-red-400/40 bg-red-400/10 text-red-300' },
  cancelled: { label: 'لغو شده', cls: 'border-white/15 bg-white/5 text-slate-400' },
  expired: { label: 'منقضی', cls: 'border-white/15 bg-white/5 text-slate-500' },
};

export default function TreatiesSim() {
  const { user } = useAuth();
  const [overview, setOverview] = useState([]);
  const [treaties, setTreaties] = useState([]);
  const [kind, setKind] = useState('peace');
  const [target, setTarget] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState('');

  const flash = (m, isErr = false) => {
    if (isErr) { setErrMsg(m); setNotice(''); } else { setNotice(m); setErrMsg(''); }
    setTimeout(() => { setNotice(''); setErrMsg(''); }, 5000);
  };

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading((prev) => prev && treaties.length === 0 ? true : prev);
    const [wR, tR] = await Promise.all([
      supabase.rpc('sim_world_overview'),
      supabase.from('sim_treaties').select('*').order('created_at', { ascending: false }).limit(80),
    ]);
    if (wR.error) setError(simErrorText(wR.error));
    else if (tR.error) setError(simErrorText(tR.error));
    else setError('');
    if (Array.isArray(wR.data)) setOverview(wR.data);
    setTreaties(tR.data || []);
    setLoading(false);
  }, [treaties.length]);

  useEffect(() => { load(false); /* eslint-disable-next-line */ }, [user?.id]);
  useEffect(() => {
    const ch = supabase
      .channel('sim-treaties-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sim_treaties' }, () => load(true))
      .subscribe();
    return () => supabase.removeChannel(ch);
    // eslint-disable-next-line
  }, []);

  const me = useMemo(() => overview.find((o) => o.user_id === user?.id) || null, [overview, user?.id]);
  const cmap = useMemo(() => Object.fromEntries(overview.map((o) => [o.country_id, o])), [overview]);
  const nameOf = (id) => { const c = cmap[id]; return c ? `${c.flag} ${c.name_fa}` : '—'; };
  const mine = me ? treaties.filter((t) => t.proposer_country === me.country_id || t.target_country === me.country_id) : [];
  const world = treaties.filter((t) => t.status === 'active' && (!me || (t.proposer_country !== me.country_id && t.target_country !== me.country_id))).slice(0, 12);

  const propose = async () => {
    if (!target) return flash('❌ کشور طرف پیمان را انتخاب کن.', true);
    setBusy('propose');
    const res = await simRpc('sim_propose_treaty', { p_kind: kind, p_target: target, p_terms: {} });
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    flash(`${TREATY_KINDS[kind]?.icon || '🤝'} پیشنهاد ${TREATY_KINDS[kind]?.label || 'پیمان'} برای ${nameOf(target)} ارسال شد.`);
    setTarget('');
    await load(true);
  };

  const respond = async (t, accept) => {
    setBusy((accept ? 'ok' : 'no') + t.id);
    const res = await simRpc('sim_respond_treaty', { p_id: t.id, p_accept: accept });
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    if (accept) {
      const tid = res.data?.treaty_id || res.data?.id || t.id;
      try { notifyEvent('peace_deal', tid); } catch { /* ignore */ }
      const k = TREATY_KINDS[res.data?.kind || t.kind];
      flash(`${k?.icon || '🕊️'} ${k?.label || 'پیمان'} با ${nameOf(t.proposer_country)} فعال شد و در کانال‌ها اطلاع‌رسانی می‌شود.`);
    } else {
      flash('پیشنهاد پیمان رد شد.');
    }
    await load(true);
  };

  const cancel = async (t) => {
    setBusy('cancel' + t.id);
    const res = await simRpc('sim_cancel_treaty', { p_id: t.id });
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    flash('پیمان لغو شد.');
    await load(true);
  };

  const renderRow = (t, i) => {
    const k = TREATY_KINDS[t.kind] || { label: t.kind, icon: '📜', desc: '' };
    const st = STATUS[t.status] || STATUS.cancelled;
    const incoming = me && t.target_country === me.country_id;
    const outgoing = me && t.proposer_country === me.country_id;
    const involved = incoming || outgoing;
    return (
      <div key={t.id || i} className={cn('border p-3', CLIP_SM, t.status === 'active' ? 'border-emerald-400/25 bg-emerald-400/[0.05]' : t.status === 'pending' ? 'border-amber-400/25 bg-amber-400/[0.05]' : 'border-white/10 bg-white/[0.02] opacity-80')}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-base">{k.icon}</span>
          <span className="text-[11px] font-black text-white">{k.label}</span>
          <span className="flex items-center gap-1.5 text-[11px] text-slate-200">
            <span>{nameOf(t.proposer_country)}</span>
            <Handshake size={12} className="text-cyan-300" />
            <span>{nameOf(t.target_country)}</span>
          </span>
          <span className={cn('border px-2 py-0.5 text-[8px] font-black', CLIP_SM, st.cls)}>{st.label}</span>
          {incoming && t.status === 'pending' && <Chip tone="amber">📥 پیشنهاد رسیده به تو</Chip>}
          {outgoing && t.status === 'pending' && <Chip>📤 در انتظار پاسخ</Chip>}
          <span className="mr-auto text-[9px] text-slate-500">{dateFa(t.accepted_at || t.created_at)}</span>
        </div>
        {involved && (
          <div className="mt-2 flex flex-wrap gap-2">
            {incoming && t.status === 'pending' && (
              <>
                <Btn variant="emerald" busy={busy === 'ok' + t.id} onClick={() => respond(t, true)}><Check size={12} /> پذیرش و امضا</Btn>
                <Btn variant="ghost" busy={busy === 'no' + t.id} onClick={() => respond(t, false)}><X size={12} /> رد</Btn>
              </>
            )}
            {(outgoing || incoming) && (t.status === 'pending' || t.status === 'active') && (
              <Btn variant="ghost" busy={busy === 'cancel' + t.id} onClick={() => cancel(t)}><Ban size={12} /> لغو پیمان</Btn>
            )}
          </div>
        )}
      </div>
    );
  };

  if (loading && overview.length === 0 && !error) return <SimLoading label="در حال بارگذاری پیمان‌های کشورها..." />;

  return (
    <div className="space-y-4">
      {(notice || errMsg) && (
        <div className={cn('border px-4 py-2.5 text-xs leading-6', CLIP_SM, notice ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200' : 'border-red-400/40 bg-red-400/10 text-red-200')}>
          {notice || errMsg}
        </div>
      )}
      {error && <SimError>{error}</SimError>}

      {me ? (
        <div className={cn('grid gap-5 lg:grid-cols-3')}>
          <SimCard accent="cyan" title="پیشنهاد پیمان بین کشورها" icon={Send}>
            <p className="mb-3 text-[11px] leading-6 text-slate-400">
              پیمان‌های کشورها اثر واقعی روی شاخص‌ها دارند: صلح و عدم‌تجاوز ثبات و رضایت را بالا می‌برند، تجارت امنیت غذایی و اقتصاد را تقویت می‌کند و اتحاد قدرت راهبردی می‌دهد. پیمان پس از پذیرش طرف مقابل فعال می‌شود.
            </p>
            <div className="mb-2 grid grid-cols-2 gap-1.5">
              {Object.entries(TREATY_KINDS).map(([k, v]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={cn('border p-2 text-right text-[10px] font-bold transition', CLIP_SM, kind === k ? 'border-cyan-400/60 bg-cyan-400/15 text-cyan-200' : 'border-white/10 bg-white/5 text-slate-400 hover:text-white')}
                >
                  <span className="block">{v.icon} {v.label}</span>
                  <span className="mt-0.5 block text-[8px] font-normal leading-4 opacity-70">{v.desc}</span>
                </button>
              ))}
            </div>
            <select value={target} onChange={(e) => setTarget(e.target.value)} className={selectCls} style={{ colorScheme: 'dark' }}>
              <option value="">کشور طرف پیمان...</option>
              {overview.filter((c) => c.country_id !== me.country_id).map((c) => (
                <option key={c.country_id} value={c.country_id}>{c.flag} {c.name_fa} — {c.leader_name}</option>
              ))}
            </select>
            <Btn variant="cyan" className="mt-3 w-full" busy={busy === 'propose'} disabled={!target} onClick={propose}>
              {TREATY_KINDS[kind]?.icon} ارسال پیشنهاد {TREATY_KINDS[kind]?.label}
            </Btn>
          </SimCard>

          <SimCard accent="emerald" title="پیمان‌های کشور من" icon={Handshake} className="lg:col-span-2"
            right={<Btn variant="ghost" onClick={() => load(true)}><RefreshCw size={12} /> بروزرسانی</Btn>}>
            {mine.length === 0 ? (
              <SimEmpty icon="🕊️">هنوز پیمانی بین کشور تو و کشورهای دیگر ثبت نشده است.</SimEmpty>
            ) : (
              <div className="space-y-2">{mine.map(renderRow)}</div>
            )}
          </SimCard>
        </div>
      ) : (
        <SimInfo>برای پیشنهاد و امضای پیمان بین کشورها اول باید یک کشور انتخاب کنی. پیمان‌های فعال جهان پایین‌تر نمایش داده می‌شوند.</SimInfo>
      )}

      {world.length > 0 && (
        <SimCard accent="slate" title="پیمان‌های فعال جهان" icon={ScrollText}>
          <div className="space-y-2">{world.map(renderRow)}</div>
        </SimCard>
      )}

      <SimInfo>
        اعلان‌های {faNum(4)} نوع پیمان پس از پذیرش در کانال‌ها ارسال می‌شود؛ سابقهٔ کامل پیمان‌ها (فعال، ردشده، لغوشده) در جدول <span dir="ltr" className="font-mono text-[10px]">sim_treaties</span> نگهداری می‌شود.
      </SimInfo>
    </div>
  );
}
