import { useCallback, useEffect, useMemo, useState } from 'react';
import { TrendingUp, RefreshCw, Coins, Landmark, HandCoins, Hammer, History, Wallet, ShieldAlert } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  simRpc, simErrorText, notifySimEvents, faNum, fmt, pct, num1, dateFa,
  BUILDINGS, BUILDING_MAP, upgradeCost, estimateBudget, ACTION_LABEL,
} from '../../lib/sim';
import {
  SimCard, Btn, Chip, SimError, SimInfo, SimEmpty, SimLoading, inputCls, CLIP_SM,
} from './SimUi';
import { cn } from '../../utils/cn';

const stateToForm = (s) => ({
  tax_rate: Number(s?.tax_rate ?? 18),
  spend_health: Number(s?.spend_health ?? 8),
  spend_education: Number(s?.spend_education ?? 8),
  spend_infra: Number(s?.spend_infra ?? 8),
  spend_military: Number(s?.spend_military ?? 8),
});

function MiniStat({ label, value, sub, tone = 'text-white' }) {
  return (
    <div className={cn('border border-white/10 bg-white/[0.03] p-3', CLIP_SM)}>
      <p className="text-[9px] text-slate-500">{label}</p>
      <p className={cn('mt-1 font-display text-base font-black tabular-nums', tone)}>{value}</p>
      {sub ? <p className="mt-0.5 text-[9px] leading-4 text-slate-500">{sub}</p> : null}
    </div>
  );
}

const SLIDERS = [
  { key: 'tax_rate', label: '💰 نرخ مالیات', min: 0, max: 60, hint: 'سهم دولت از تولید ناخالص؛ مالیات بالاتر درآمد بیشتر ولی رضایت کمتر' },
  { key: 'spend_health', label: '🏥 هزینهٔ سلامت', min: 0, max: 30, hint: 'سلامت، رضایت و امید به زندگی' },
  { key: 'spend_education', label: '🏫 هزینهٔ آموزش', min: 0, max: 30, hint: 'آموزش، بیکاری و رشد بلندمدت' },
  { key: 'spend_infra', label: '🛣️ هزینهٔ زیرساخت', min: 0, max: 30, hint: 'زیرساخت، اشتغال، انرژی و غذا' },
  { key: 'spend_military', label: '🎖️ هزینهٔ ارتش', min: 0, max: 30, hint: 'قدرت نظامی و بازدارندگی' },
];

export default function EconomyTab({ country, wd = 0, onCountryReload }) {
  const [state, setState] = useState(null);
  const [buildings, setBuildings] = useState([]);
  const [logs, setLogs] = useState([]);
  const [form, setForm] = useState(null);
  const [fundAmt, setFundAmt] = useState('500');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState('');

  const flash = (m, isErr = false) => {
    if (isErr) { setErrMsg(m); setNotice(''); } else { setNotice(m); setErrMsg(''); }
    setTimeout(() => { setNotice(''); setErrMsg(''); }, 5500);
  };

  const load = useCallback(async (silent = false) => {
    if (!country?.id) return;
    if (!silent) setLoading(true);
    const tick = await simRpc('sim_tick', { p_country: country.id });
    if (!tick.ok) { setError(tick.error); setLoading(false); return; }
    const d = tick.data || {};
    setState(d.state || null);
    setForm(stateToForm(d.state));
    setError('');
    const fresh = Array.isArray(d.events) ? d.events : [];
    if (fresh.length) notifySimEvents(fresh);
    const [bR, lR] = await Promise.all([
      supabase.from('sim_buildings').select('*').eq('country_id', country.id),
      supabase.from('sim_action_log').select('*').eq('country_id', country.id).order('created_at', { ascending: false }).limit(10),
    ]);
    if (bR.error) setError(simErrorText(bR.error));
    setBuildings(bR.data || []);
    setLogs(lR.data || []);
    setLoading(false);
  }, [country?.id]);

  useEffect(() => { load(false); /* eslint-disable-next-line */ }, [country?.id]);

  const spSum = useMemo(() => {
    if (!form) return 0;
    return Number(form.spend_health) + Number(form.spend_education) + Number(form.spend_infra) + Number(form.spend_military);
  }, [form]);
  const overBudget = spSum > 70 + 0.001;
  const preview = useMemo(() => (state && form ? estimateBudget({ ...state, ...form }) : null), [state, form]);
  const actual = useMemo(() => (state ? estimateBudget(state) : null), [state]);

  const setField = (key, value) => {
    const n = Math.max(0, Number(value) || 0);
    setForm((prev) => ({ ...prev, [key]: n }));
  };

  const refreshBuildings = async () => {
    const [bR, lR] = await Promise.all([
      supabase.from('sim_buildings').select('*').eq('country_id', country.id),
      supabase.from('sim_action_log').select('*').eq('country_id', country.id).order('created_at', { ascending: false }).limit(10),
    ]);
    setBuildings(bR.data || []);
    setLogs(lR.data || []);
  };

  const savePolicy = async () => {
    if (!form) return;
    if (overBudget) return flash('❌ مجموع هزینه‌های بخش‌ها نمی‌تواند از ۷۰ درصد بیشتر باشد.', true);
    setBusy('policy');
    const res = await simRpc('sim_set_policy', {
      p_patch: {
        tax_rate: Number(form.tax_rate),
        spend_health: Number(form.spend_health),
        spend_education: Number(form.spend_education),
        spend_infra: Number(form.spend_infra),
        spend_military: Number(form.spend_military),
      },
    });
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    if (res.data?.state) { setState(res.data.state); setForm(stateToForm(res.data.state)); }
    flash('✅ سیاست‌های مالی و اقتصادی ثبت و شاخص‌ها به‌روزرسانی شد.');
    refreshBuildings();
  };

  const collectTaxes = async () => {
    setBusy('tax');
    const res = await simRpc('sim_collect_taxes');
    if (!res.ok) { setBusy(''); return flash('❌ ' + res.error, true); }
    const d = res.data || {};
    if (d.collected) flash(`💵 ${fmt(d.amount)} دلار جنگ درآمد مالیاتی دریافت شد (برآورد روزانه: ${fmt(d.daily_estimate ?? d.amount)}).`);
    else flash(`ℹ️ مالیات امروز قبلاً دریافت شده است؛ درآمد روزانهٔ برآوردی: ${fmt(d.daily_estimate)} دلار جنگ.`);
    await load(true);
    setBusy('');
    onCountryReload?.();
  };

  const fundBudget = async () => {
    const amt = Math.round(Number(fundAmt));
    if (!Number.isFinite(amt) || amt < 10) return flash('❌ حداقل مبلغ ۱۰ دلار جنگ است.', true);
    if (amt > 1000000) return flash('❌ حداکثر مبلغ ۱٬۰۰۰٬۰۰۰ دلار جنگ است.', true);
    if (amt > Number(wd || 0)) return flash('❌ دلار جنگ کافی نداری.', true);
    setBusy('fund');
    const res = await simRpc('sim_fund_budget', { p_amount: amt });
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    if (res.data?.state) setState(res.data.state);
    setFundAmt('500');
    flash(`🏦 ${fmt(res.data?.added ?? amt)} دلار جنگ از کیف پول تو به بودجهٔ دولت اضافه شد.`);
    refreshBuildings();
    onCountryReload?.();
  };

  const buildOrUpgrade = async (kind) => {
    const cur = buildings.find((b) => b.kind === kind);
    const base = BUILDING_MAP[kind]?.cost || 0;
    const cost = cur ? upgradeCost(kind, cur.level) : base;
    if (cur && cur.level >= 10) return;
    setBusy('b-' + kind);
    const res = cur
      ? await simRpc('sim_upgrade_building', { p_kind: kind })
      : await simRpc('sim_build', { p_kind: kind });
    setBusy('');
    if (!res.ok) return flash('❌ ' + res.error, true);
    const d = res.data || {};
    if (d.state) setState(d.state);
    if (cur) {
      const lvl = d.level || cur.level + 1;
      setBuildings((prev) => prev.map((b) => (b.kind === kind ? { ...b, level: lvl, condition: Math.min(100, Number(b.condition) + 8) } : b)));
      flash(`⬆️ ${BUILDING_MAP[kind]?.label} به سطح ${faNum(lvl)} ارتقا یافت (${fmt(d.cost ?? cost)} دلار جنگ${Number(d.borrowed) > 0 ? ` — ${fmt(d.borrowed)} از بدهی` : ''}).`);
    } else {
      setBuildings((prev) => [...prev.filter((b) => b.kind !== kind), { id: kind, kind, level: 1, condition: 100 }]);
      flash(`🏗 ${BUILDING_MAP[kind]?.label} ساخته شد (${fmt(d.cost ?? cost)} دلار جنگ${Number(d.borrowed) > 0 ? ` — ${fmt(d.borrowed)} از بدهی` : ''}).`);
    }
    refreshBuildings();
  };

  const detailText = (d) => {
    if (!d || typeof d !== 'object') return '';
    const parts = [];
    if (d.kind) parts.push(BUILDING_MAP[d.kind]?.label || d.kind);
    if (d.level) parts.push('سطح ' + faNum(d.level));
    if (d.cost) parts.push('هزینه ' + fmt(d.cost));
    if (d.borrowed) parts.push('بدهی ' + fmt(d.borrowed));
    if (d.amount) parts.push(fmt(d.amount) + ' دلار جنگ');
    if (d.daily_estimate) parts.push('برآورد روزانه ' + fmt(d.daily_estimate));
    if (d.tax_rate != null) parts.push('مالیات ' + pct(d.tax_rate));
    if (d.topic) parts.push('موضوع: ' + d.topic);
    if (d.winner) parts.push('برنده: ' + d.winner);
    return parts.join(' • ');
  };

  if (loading && !state) return <SimLoading />;
  if (!state || !form) {
    return (
      <SimCard title="اقتصاد و توسعه" icon={ShieldAlert} accent="red">
        <SimError>{error || 'وضعیت اقتصادی دریافت نشد.'}</SimError>
        <Btn className="mt-3" variant="ghost" onClick={() => load(false)}>تلاش دوباره</Btn>
      </SimCard>
    );
  }

  const debtRatio = Number(state.gdp) > 0 ? (Number(state.debt) / Number(state.gdp)) * 100 : 0;

  return (
    <div className="space-y-5">
      {(notice || errMsg) && (
        <div className={cn('border px-4 py-2.5 text-xs leading-6', CLIP_SM, notice ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200' : 'border-red-400/40 bg-red-400/10 text-red-200')}>
          {notice || errMsg}
        </div>
      )}
      {error && <SimError>{error}</SimError>}

      {/* ─────────── نمای اقتصادی ─────────── */}
      <SimCard accent="emerald" title="اقتصاد کلان کشور" icon={TrendingUp}
        right={<Btn variant="ghost" busy={busy === 'sync'} onClick={async () => { setBusy('sync'); await load(true); setBusy(''); flash('✅ داده‌های اقتصادی همگام شد.'); }}><RefreshCw size={12} /> همگام‌سازی</Btn>}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <MiniStat label="📊 تولید ناخالص داخلی" value={fmt(state.gdp)} sub="دلار جنگ" tone="text-emerald-300" />
          <MiniStat label="🏦 بودجهٔ دولت" value={fmt(state.budget)} sub="دلار جنگ" tone={Number(state.budget) < 0 ? 'text-red-300' : 'text-white'} />
          <MiniStat label="📉 بدهی ملی" value={fmt(state.debt)} sub={`${pct(debtRatio)} تولید ناخالص`} tone={debtRatio > 90 ? 'text-red-300' : debtRatio > 60 ? 'text-amber-300' : 'text-white'} />
          <MiniStat label="🔥 تورم" value={pct(state.inflation)} sub={Number(state.inflation) > 16 ? '⚠️ خطر بحران اقتصادی' : 'هدف: کنترل‌شده'} tone={Number(state.inflation) > 16 ? 'text-red-300' : Number(state.inflation) > 9 ? 'text-amber-300' : 'text-emerald-300'} />
          <MiniStat label="💱 نرخ ارز" value={faNum(Number(state.exchange_rate).toFixed(2))} sub="واحد داخلی به ازای هر واحد" />
          <MiniStat label="🏘️ شاخص مسکن" value={fmt(state.housing_index)} sub={`بورس: ${fmt(state.stock_index)}`} tone="text-cyan-300" />
        </div>

        {actual && (
          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            <div className={cn('border p-3', CLIP_SM, 'border-emerald-400/30 bg-emerald-400/10')}>
              <p className="text-[9px] text-emerald-300/80">💰 درآمد روزانهٔ تخمینی</p>
              <p className="mt-1 font-display text-base font-black text-emerald-300">{fmt(actual.revenue)}</p>
            </div>
            <div className={cn('border p-3', CLIP_SM, 'border-red-400/30 bg-red-400/10')}>
              <p className="text-[9px] text-red-300/80">💸 هزینهٔ روزانهٔ تخمینی</p>
              <p className="mt-1 font-display text-base font-black text-red-300">{fmt(actual.expense)}</p>
            </div>
            <div className={cn('border p-3', CLIP_SM, actual.balance >= 0 ? 'border-cyan-400/30 bg-cyan-400/10' : 'border-amber-400/30 bg-amber-400/10')}>
              <p className="text-[9px] text-slate-400">⚖️ تراز روزانه</p>
              <p className={cn('mt-1 font-display text-base font-black', actual.balance >= 0 ? 'text-cyan-300' : 'text-amber-300')}>
                {actual.balance >= 0 ? '+' : '−'}{fmt(Math.abs(actual.balance))}
              </p>
            </div>
            <div className={cn('border p-3', CLIP_SM, 'border-white/10 bg-white/5')}>
              <p className="text-[9px] text-slate-500">📌 مجموع هزینه‌ها / مالیات</p>
              <p className="mt-1 font-display text-base font-black text-white">{pct(actual.spSum)} / {pct(state.tax_rate)}</p>
            </div>
          </div>
        )}
        <p className="mt-3 text-[10px] leading-5 text-slate-500">
          بدهی هر روز حدود ۰٫۰۸٪ رشد می‌کند؛ اگر بدهی بالای ۲۵٪ تولید ناخالص و بودجه مازاد باشد، خودکار بازپرداخت می‌شود. تورم بالای ۱۶٪ یا بدهی بالای ۹۰٪ تولید ناخالص خطر بحران اقتصادی را بالا می‌برد.
        </p>
      </SimCard>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* ─────────── سیاست‌های مالی ─────────── */}
        <SimCard accent="amber" title="سیاست‌های مالی و بودجه‌ریزی" icon={Landmark} className="lg:col-span-2">
          <div className="space-y-4">
            {SLIDERS.map((s) => (
              <div key={s.key}>
                <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-slate-200">{s.label}</span>
                  <span className="font-display font-black tabular-nums text-amber-300">{s.key === 'tax_rate' ? pct(form[s.key]) : pct(form[s.key])}</span>
                </div>
                <input
                  type="range"
                  min={s.min}
                  max={s.max}
                  step={0.5}
                  value={form[s.key]}
                  onChange={(e) => setField(s.key, e.target.value)}
                  className="w-full accent-amber-400"
                />
                <div className="flex items-center justify-between text-[9px] text-slate-500">
                  <span>{s.hint}</span>
                  <span>{faNum(s.min)} تا {faNum(s.max)}٪</span>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
            <div className="text-[10px] leading-5">
              <span className={cn('font-bold', overBudget ? 'text-red-300' : 'text-emerald-300')}>مجموع هزینه‌ها: {pct(spSum)} از سقف ۷۰٪</span>
              {preview && (
                <span className="block text-slate-500">
                  تراز تخمینی پس از تغییر: {preview.balance >= 0 ? '+' : '−'}{fmt(Math.abs(preview.balance))} (درآمد {fmt(preview.revenue)} / هزینه {fmt(preview.expense)})
                </span>
              )}
            </div>
            <Btn variant="amber" busy={busy === 'policy'} disabled={overBudget} onClick={savePolicy}>💾 ثبت سیاست‌ها</Btn>
          </div>
          {overBudget && <SimError className="mt-2">مجموع چهار هزینه {pct(spSum)} است؛ باید حداکثر ۷۰٪ باشد.</SimError>}
        </SimCard>

        {/* ─────────── خزانه ─────────── */}
        <div className="space-y-5">
          <SimCard accent="emerald" title="جمع‌آوری مالیات" icon={Coins}>
            <p className="text-[11px] leading-6 text-slate-400">
              با زدن این دکمه، تیک روزانه اجرا و درآمد مالیاتی (بر پایهٔ تولید ناخالص، نرخ مالیات و رضایت عمومی) دریافت می‌شود. دریافت موفق هر ۲۴ ساعت یک‌بار انجام می‌شود.
            </p>
            <p className="mt-2 text-[10px] text-slate-500">
              آخرین دریافت: {dateFa(state.last_tax_at)} {actual ? `• برآورد روزانه: ${fmt(actual.revenue)}` : ''}
            </p>
            <Btn variant="emerald" className="mt-3 w-full" busy={busy === 'tax'} onClick={collectTaxes}><HandCoins size={13} /> دریافت مالیات</Btn>
          </SimCard>

          <SimCard accent="cyan" title="تزریق بودجه از کیف پول" icon={Wallet}>
            <p className="text-[11px] leading-6 text-slate-400">
              دلار جنگ (WD) خود را به بودجهٔ دولت منتقل کن. موجودی کیف پول تو: <b className="text-cyan-300">{fmt(wd)} WD</b>
            </p>
            <div className="mt-3 flex gap-2">
              <input type="number" min={10} max={1000000} value={fundAmt} onChange={(e) => setFundAmt(e.target.value)} className={inputCls} placeholder="مبلغ (WD)" />
              <Btn variant="cyan" busy={busy === 'fund'} onClick={fundBudget} className="shrink-0">انتقال</Btn>
            </div>
            <div className="mt-2 flex gap-2">
              {[100, 500, 1000].map((v) => (
                <button key={v} type="button" onClick={() => setFundAmt(String(v))} className={cn('border border-white/10 bg-white/5 px-2 py-1 text-[9px] text-slate-300 hover:border-cyan-400/40', CLIP_SM)}>
                  {fmt(v)} WD
                </button>
              ))}
            </div>
          </SimCard>
        </div>
      </div>

      {/* ─────────── تأسیسات ─────────── */}
      <SimCard accent="cyan" title="تأسیسات و زیرساخت ملی" icon={Hammer}>
        <p className="mb-4 text-[11px] leading-6 text-slate-400">
          هر تأسیسات تا سطح ۱۰ قابل ارتقاست. هزینهٔ ساخت از بودجه کسر می‌شود و اگر بودجه کافی نباشد، کسری به بدهی ملی اضافه می‌شود (هزینهٔ ارتقا = هزینهٔ پایه × سطح فعلی × ۱٫۳۵).
        </p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {BUILDINGS.map((b) => {
            const cur = buildings.find((x) => x.kind === b.kind);
            const lvl = cur?.level || 0;
            const maxed = lvl >= 10;
            const cost = cur ? upgradeCost(b.kind, lvl) : b.cost;
            const borrow = Math.max(0, cost - Number(state.budget || 0));
            return (
              <div key={b.kind} className={cn('flex flex-col border bg-white/[0.03] p-4', CLIP_SM, cur ? 'border-cyan-400/30' : 'border-white/10')}>
                <div className="flex items-start gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center border border-white/10 bg-black/30 text-2xl">{b.icon}</span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center justify-between gap-2 text-xs font-black text-white">
                      {b.label}
                      {cur ? <Chip tone="cyan">سطح {faNum(lvl)}</Chip> : <Chip>ساخته نشده</Chip>}
                    </p>
                    <p className="mt-1 text-[9px] leading-4 text-slate-500">{b.desc}</p>
                  </div>
                </div>
                {cur && (
                  <div className="mt-3 flex gap-1">
                    {Array.from({ length: 10 }).map((_, i) => (
                      <span key={i} className={cn('h-1.5 flex-1 rounded-sm', i < lvl ? 'bg-gradient-to-r from-cyan-400 to-blue-500' : 'bg-white/10')} />
                    ))}
                  </div>
                )}
                <div className="mt-3 flex items-center justify-between text-[10px]">
                  <span className="text-slate-400">
                    {maxed ? 'حداکثر سطح' : cur ? 'هزینهٔ ارتقا:' : 'هزینهٔ ساخت:'} <b className="text-amber-300">{maxed ? '—' : fmt(cost)}</b>
                  </span>
                  {!maxed && borrow > 0 && <span className="text-red-300">⚠️ {fmt(borrow)} از بدهی</span>}
                </div>
                <Btn
                  variant={cur ? 'ghost' : 'cyan'}
                  className="mt-3 w-full"
                  disabled={maxed}
                  busy={busy === 'b-' + b.kind}
                  onClick={() => buildOrUpgrade(b.kind)}
                >
                  {maxed ? '🏆 تکمیل شد' : cur ? `⬆️ ارتقا به سطح ${faNum(lvl + 1)}` : `🏗 ساخت ${b.label}`}
                </Btn>
              </div>
            );
          })}
        </div>
      </SimCard>

      {/* ─────────── حسابرسی ─────────── */}
      <SimCard accent="slate" title="تاریخچه و حسابرسی اقدامات اقتصادی" icon={History}>
        {logs.length === 0 ? (
          <SimEmpty icon="🧾">هنوز اقدامی در شبیه‌ساز ثبت نشده است.</SimEmpty>
        ) : (
          <div className="space-y-1.5">
            {logs.map((l) => (
              <div key={l.id} className="flex flex-wrap items-center gap-2 border-b border-white/5 pb-1.5 text-[10px] text-slate-400">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400/70" />
                <span className="font-bold text-slate-200">{ACTION_LABEL[l.action] || l.action}</span>
                {detailText(l.details) && <span className="text-slate-500">— {detailText(l.details)}</span>}
                <span className="mr-auto text-[9px] text-slate-600">{dateFa(l.created_at)}</span>
              </div>
            ))}
          </div>
        )}
      </SimCard>

      <SimInfo>
        همهٔ محاسبات (درآمد، هزینه، تورم، بدهی، شاخص‌ها و اثر تأسیسات) سمت دیتابیس و در تابع‌های <span dir="ltr" className="font-mono text-[10px]">sim_*</span> انجام می‌شود و در سابقهٔ کشور ثبت می‌ماند.
      </SimInfo>
    </div>
  );
}
