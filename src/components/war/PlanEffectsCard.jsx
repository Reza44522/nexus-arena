/* ═══════════════════════════════════════════════════════════════════════
   NEXUS ARENA — کارت «اثر طرح‌های نبرد» (نتیجهٔ طرح عملیاتی روی نقشه/منابع)
   • نبردهای تمام‌شدهٔ duel/blitz کشور را از war_matches می‌خواند.
   • طرح ثبت‌شدهٔ طرف خودم (war_scenario_plans) و اثرهای اعمال‌شدهٔ سرور
     (war_plan_ledger: کسر تجهیزات/منابع، رضایت عمومی، بودجهٔ دولت) را نشان می‌دهد.
   • توضیح AI از اثر تصمیم‌ها (planEffects) را در صورت وجود در ai_report نمایش می‌دهد.
   • در نبود جدول‌های مهاجرت ۱۳ یا نبود نبردی با طرح، بی‌صدا چیزی رندر نمی‌کند.
   ═══════════════════════════════════════════════════════════════════════ */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Package, RefreshCw, Swords, Trophy, ShieldAlert, Scale, MapPin, Pentagon, Crosshair, Sparkles } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { toFa, fmtNum } from '../../data/countries';
import { cn } from '../../utils/cn';

const CLIP_SM = '[clip-path:polygon(0_0,calc(100%-12px)_0,100%_12px,100%_100%,12px_100%,0_calc(100%-12px))]';

function parseReport(raw) {
  if (!raw) return null;
  let v = raw;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return null; } }
  return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
}

function planEffectsOf(raw, side) {
  const rep = parseReport(raw);
  if (!rep) return [];
  const wanted = side === 'def' ? 'def' : 'att';
  const p = rep.perspectives && typeof rep.perspectives === 'object' ? rep.perspectives[wanted] : null;
  const src = Array.isArray(p?.planEffects)
    ? p.planEffects
    : ((!rep.perspectiveSide || rep.perspectiveSide === wanted) && Array.isArray(rep.planEffects) ? rep.planEffects : []);
  return src.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6);
}

function signed(n) {
  const v = Number(n) || 0;
  return v > 0 ? `+${fmtNum(v)}` : `−${fmtNum(Math.abs(v))}`;
}

function parseDelta(raw) {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try { const v = JSON.parse(raw); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
  }
  return typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

function dateFaShort(iso) {
  if (!iso) return '';
  try { return new Date(iso).toLocaleDateString('fa-IR'); } catch { return ''; }
}

export default function PlanEffectsCard({ country, refreshKey = 0, className, compact = false }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [hidden, setHidden] = useState(false);
  const appliedTriedRef = useRef(new Set());
  const aliveRef = useRef(true);

  const load = useCallback(async () => {
    if (!country?.id) return;
    setLoading(true);
    try {
      const { data: ms, error: mErr } = await supabase
        .from('war_matches')
        .select('id,mode,status,attacker_country,defender_country,winner_country,finished_at,ai_report')
        .or(`attacker_country.eq.${country.id},defender_country.eq.${country.id}`)
        .eq('status', 'finished')
        .order('finished_at', { ascending: false })
        .limit(8);
      if (mErr) { setRows([]); return; }
      const aiMatches = (ms || []).filter((m) => m.mode === 'duel' || m.mode === 'blitz');
      if (!aiMatches.length) { setRows([]); setHidden(false); return; }
      const ids = aiMatches.map((m) => m.id);

      const fetchEffects = async () => {
        const [plansRes, ledgerRes] = await Promise.all([
          supabase.from('war_scenario_plans')
            .select('match_id,side,status,commit_pct,markers,zones,allocations,submitted_at')
            .in('match_id', ids),
          supabase.from('war_plan_ledger')
            .select('match_id,side,country_id,item_kind,item_key,item_name,amount,delta')
            .in('match_id', ids),
        ]);
        return { plansRes, ledgerRes };
      };

      let { plansRes, ledgerRes } = await fetchEffects();
      if (plansRes.error && ledgerRes.error) {
        setHidden(true);
        setRows([]);
        return;
      }

      const plans = plansRes.error ? [] : (plansRes.data || []);
      let ledger = ledgerRes.error ? [] : (ledgerRes.data || []);
      const mySideOf = (m) => (m.attacker_country === country.id ? 'att' : 'def');
      const submittedByMatch = new Set(plans.filter((p) => p.status === 'submitted').map((p) => p.match_id));
      const ledgerByMatch = new Set(ledger.map((l) => l.match_id));
      // اگر اثری از یک طرح ثبت‌شده هنوز اعمال نشده (مثلاً کاربر دیگری نبرد را حل کرده)،
      // همین‌جا یک‌بار اعمال idempotent را صدا می‌زنیم؛ سرور با دفتر یکتا از تکرار جلوگیری می‌کند.
      const needApply = aiMatches.filter((m) => (
        (submittedByMatch.has(m.id) || plans.some((p) => p.match_id === m.id && p.side === mySideOf(m) && p.status === 'submitted'))
        && !ledgerByMatch.has(m.id)
        && !appliedTriedRef.current.has(m.id)
      ));
      if (needApply.length) {
        for (const m of needApply) {
          appliedTriedRef.current.add(m.id);
          try { await supabase.rpc('war_apply_plan_effects', { p_match: m.id }); } catch { /* ignore */ }
        }
        const again = await fetchEffects();
        plansRes = again.plansRes;
        ledgerRes = again.ledgerRes;
        if (!ledgerRes.error) ledger = ledgerRes.data || [];
      }

      const planList = plansRes.error ? [] : (plansRes.data || []);
      const ledgerRows = ledgerRes.error ? [] : ledger;
      const out = [];
      for (const m of aiMatches) {
        const side = mySideOf(m);
        const myPlan = planList.find((p) => p.match_id === m.id && p.side === side && p.status === 'submitted');
        const myLedger = ledgerRows.filter((l) => l.match_id === m.id && (l.country_id === country.id || l.side === side));
        if (!myPlan && !myLedger.length) continue;
        const winnerSide = m.winner_country === m.attacker_country ? 'att' : m.winner_country === m.defender_country ? 'def' : 'draw';
        const outcome = winnerSide === 'draw' ? 'draw' : winnerSide === side ? 'win' : 'loss';
        const oppId = side === 'att' ? m.defender_country : m.attacker_country;
        out.push({
          match: m, side, outcome, oppId,
          plan: myPlan || null,
          ledger: myLedger,
          planEffects: planEffectsOf(m.ai_report, side),
        });
      }
      if (!out.length) {
        if (aliveRef.current) { setHidden(false); setRows([]); }
        return;
      }
      // نام کشورهای حریف (در صورت اجازهٔ RLS؛ خطا بی‌صدا نادیده گرفته می‌شود)
      const oppIds = Array.from(new Set(out.map((r) => r.oppId).filter(Boolean)));
      if (oppIds.length) {
        try {
          const { data: opps } = await supabase.from('player_countries').select('id,name_fa').in('id', oppIds);
          if (Array.isArray(opps)) {
            const map = {};
            for (const o of opps) map[o.id] = o.name_fa;
            for (const r of out) r.oppName = map[r.oppId] || 'حریف';
          }
        } catch { /* ignore */ }
      }
      if (!aliveRef.current) return;
      setHidden(false);
      setRows(out);
    } catch {
      if (aliveRef.current) setRows([]);
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  }, [country?.id]);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  useEffect(() => { load(); }, [load, refreshKey]);

  if (hidden || (!loading && !rows.length)) return null;

  return (
    <div className={cn('border border-amber-400/30 bg-[#0a0c08]/85 p-4', CLIP_SM, className)} dir="rtl">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 font-display text-[11px] font-black text-amber-200">
          <Package size={13} /> اثر طرح‌های نبرد — نتیجه روی نقشه، منابع، رضایت و بودجه
        </p>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="flex items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[9px] font-bold text-slate-300 hover:text-white disabled:opacity-50"
        >
          <RefreshCw size={10} className={loading ? 'animate-spin' : ''} /> به‌روزرسانی
        </button>
      </div>

      {loading && !rows.length && (
        <p className="text-[10px] text-slate-500">در حال خواندن اثر طرح‌های نبردهای تمام‌شده…</p>
      )}

      <div className="space-y-2.5">
        {rows.map((r) => {
          const outcomeLabel = r.outcome === 'win' ? '🏆 پیروزی' : r.outcome === 'draw' ? '⚖️ تساوی' : '💥 شکست';
          const outcomeCls = r.outcome === 'win'
            ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200'
            : r.outcome === 'draw'
              ? 'border-amber-400/40 bg-amber-400/10 text-amber-200'
              : 'border-red-400/40 bg-red-400/10 text-red-200';
          const markers = Array.isArray(r.plan?.markers) ? r.plan.markers.length : 0;
          const zones = Array.isArray(r.plan?.zones) ? r.plan.zones.length : 0;
          const allocs = Array.isArray(r.plan?.allocations) ? r.plan.allocations.length : 0;
          const losses = r.ledger.filter((l) => l.item_kind === 'military' || l.item_kind === 'resource');
          const sat = r.ledger.find((l) => l.item_kind === 'satisfaction');
          const budget = r.ledger.find((l) => l.item_kind === 'economy');
          const oppName = r.oppName || 'حریف';
          return (
            <div key={r.match.id} className="rounded-lg border border-white/10 bg-white/[0.025] p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={cn('rounded-md border px-2 py-0.5 text-[9px] font-black', outcomeCls)}>{outcomeLabel}</span>
                <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[9px] font-bold text-slate-300">
                  {r.match.mode === 'blitz' ? '⚡ جنگ سریع' : '⚔️ تن‌به‌تن'} • حریف: {oppName}
                </span>
                <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[9px] text-slate-400">
                  {r.side === 'att' ? '🔴 طرف مهاجم' : '🔵 طرف مدافع'}
                </span>
                <span className="mr-auto text-[8px] text-slate-500">{dateFaShort(r.match.finished_at)}</span>
              </div>

              {r.plan && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[9px] text-slate-300">
                  {r.plan.commit_pct != null && (
                    <span className="rounded-md border border-amber-400/25 bg-amber-400/[0.07] px-2 py-0.5 font-bold text-amber-200">
                      تعهد طرح: {toFa(r.plan.commit_pct)}٪
                    </span>
                  )}
                  <span className="flex items-center gap-1 rounded-md border border-cyan-400/20 bg-cyan-400/[0.05] px-2 py-0.5 text-cyan-200">
                    <MapPin size={10} /> {toFa(markers)} نشانه
                  </span>
                  <span className="flex items-center gap-1 rounded-md border border-violet-400/20 bg-violet-400/[0.05] px-2 py-0.5 text-violet-200">
                    <Pentagon size={10} /> {toFa(zones)} محدوده
                  </span>
                  <span className="flex items-center gap-1 rounded-md border border-emerald-400/20 bg-emerald-400/[0.05] px-2 py-0.5 text-emerald-200">
                    <Crosshair size={10} /> {toFa(allocs)} قلم تخصیص
                  </span>
                </div>
              )}

              {(losses.length > 0 || sat || budget) ? (
                <div className="mt-2 space-y-1.5">
                  <p className="text-[9px] font-black text-red-200">📉 اثرهای اعمال‌شدهٔ سرور (یک‌بار و idempotent با دفتر یکتا):</p>
                  <div className="flex flex-wrap gap-1.5">
                    {losses.slice(0, compact ? 8 : 14).map((l) => {
                      const d = parseDelta(l.delta);
                      const isMil = l.item_kind === 'military';
                      const before = d.before != null && Number.isFinite(Number(d.before)) ? Number(d.before) : null;
                      const after = d.after != null && Number.isFinite(Number(d.after))
                        ? Number(d.after)
                        : (before != null ? Math.max(0, before - (Number(l.amount) || 0)) : null);
                      const destroyedQty = d.destroyed_qty != null && Number.isFinite(Number(d.destroyed_qty))
                        ? Number(d.destroyed_qty)
                        : (Number(l.amount) || 0);
                      const wiped = d.wiped_out === true || (after != null && after <= 0);
                      const healthPct = d.health_pct != null && Number.isFinite(Number(d.health_pct))
                        ? Math.max(0, Math.min(100, Number(d.health_pct)))
                        : (before != null && before > 0 && after != null ? Math.round(100 * after / before) : null);
                      const lossPct = d.loss_pct != null && Number.isFinite(Number(d.loss_pct)) ? Number(d.loss_pct) : null;
                      return (
                        <div
                          key={`${l.item_kind}:${l.item_key}:${l.side}`}
                          className={cn(
                            'min-w-[190px] flex-1 rounded-md border px-2.5 py-1.5 sm:min-w-[220px]',
                            wiped ? 'border-red-500/60 bg-red-500/[0.14] shadow-[0_0_18px_rgba(239,68,68,0.18)]' : 'border-red-400/25 bg-red-400/[0.07]',
                          )}
                        >
                          <div className="flex flex-wrap items-center gap-1.5 text-[9px] font-bold">
                            <span className={cn(wiped ? 'text-red-50' : 'text-red-200')}>
                              {`${isMil ? '🎖️' : '📦'} ${l.item_name || l.item_key}: `}
                            </span>
                            <span className="font-mono text-[10px] font-black text-red-200">−{fmtNum(destroyedQty)}</span>
                            {lossPct != null && (
                              <span className="rounded border border-white/10 bg-black/30 px-1.5 py-0.5 text-[8px] font-bold text-slate-300">
                                {toFa(lossPct)}٪ خسارت
                              </span>
                            )}
                            {wiped && (
                              <span className="animate-pulse rounded border border-red-400/70 bg-red-500/30 px-1.5 py-0.5 text-[8px] font-black text-red-50">
                                💥 کاملاً نابود شد
                              </span>
                            )}
                          </div>
                          {(before != null || after != null || (isMil && healthPct != null)) && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[8px] text-slate-400">
                              {before != null && (
                                <span>قبل: <b className="font-mono text-slate-200">{fmtNum(before)}</b></span>
                              )}
                              {before != null && after != null && <span className="text-slate-500">←</span>}
                              {after != null && (
                                <span>بعد: <b className={cn('font-mono font-black', after <= 0 ? 'text-red-300' : 'text-emerald-200')}>{fmtNum(after)}</b></span>
                              )}
                              {isMil && healthPct != null && (
                                <span className="flex min-w-[130px] flex-1 items-center gap-1.5">
                                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10" dir="ltr">
                                    <span
                                      className={cn('block h-full rounded-full transition-all', healthPct <= 0 ? 'bg-red-500' : healthPct < 50 ? 'bg-amber-400' : 'bg-emerald-400')}
                                      style={{ width: `${healthPct}%` }}
                                    />
                                  </span>
                                  <span className={cn('font-mono font-black', healthPct <= 0 ? 'text-red-300' : healthPct < 50 ? 'text-amber-300' : 'text-emerald-300')}>
                                    سلامت {toFa(Math.round(healthPct))}٪
                                  </span>
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {losses.length > (compact ? 8 : 14) && (
                      <span className="text-[9px] text-slate-500">و {toFa(losses.length - (compact ? 8 : 14))} قلم دیگر</span>
                    )}
                    {sat && (
                      <span className="rounded-md border border-fuchsia-400/25 bg-fuchsia-400/[0.07] px-2 py-0.5 text-[9px] font-bold text-fuchsia-200">
                        😊 رضایت عمومی: {signed(sat.amount ?? sat.delta?.delta ?? 0)}
                      </span>
                    )}
                    {budget && (
                      <span className="rounded-md border border-cyan-400/25 bg-cyan-400/[0.07] px-2 py-0.5 text-[9px] font-bold text-cyan-200">
                        💰 بودجهٔ دولت: {signed(budget.amount ?? budget.delta?.delta ?? 0)} WD
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-[9px] text-slate-500">
                  {r.plan ? 'طرح ثبت شده است؛ اثرهای آن پس از اعلام نتیجه و اعمال سرور اینجا نمایش داده می‌شود.' : 'برای این نبرد اثری در دفتر ثبت نشده است.'}
                </p>
              )}

              {r.planEffects.length > 0 && (
                <div className="mt-2 rounded-md border border-cyan-400/20 bg-cyan-400/[0.04] p-2">
                  <p className="mb-1 flex items-center gap-1 text-[9px] font-black text-cyan-200">
                    <Sparkles size={10} /> توضیح هوش مصنوعی از اثر تصمیم‌ها و تخصیص منابع:
                  </p>
                  <ul className="list-inside list-disc space-y-0.5 text-[9px] leading-4 text-slate-300">
                    {r.planEffects.slice(0, compact ? 3 : 4).map((x, i) => <li key={i}>{x}</li>)}
                  </ul>
                </div>
              )}

              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[8px] text-slate-500">
                <Swords size={9} /> قواعد اثر: برنده ۱۰٪ فرسایش، بازنده ۱۰۰٪ از دست دادن تخصیص‌ها، تساوی ۵۰٪ • رضایت: +۲ / −۳ / −۱ • بودجه: +۱۰۰ / −۱۵۰ / −۵۰ • سلامت تجهیزات و نابودی کامل هر قلم در همان ردیف نمایش داده می‌شود
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
