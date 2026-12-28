/* ═══════════════════════════════════════════════════════════════
   داشبورد ملی — پایش شاخص‌های واقعی کشور از sim_country_state
   • داده‌ها از RPC امن sim_tick (همان موتور شبیه‌ساز) خوانده می‌شوند.
   • در نبود جدول/RPC یا غیرفعال‌بودن سیزن، به‌صورت ایمن به داده‌های
     پایهٔ player_countries برمی‌گردد و خطا را نمایش می‌دهد.
   ═══════════════════════════════════════════════════════════════ */
import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity, Landmark, TrendingUp, TrendingDown, Coins, Wallet, RefreshCw, Gauge, ShieldAlert,
  HeartPulse, Factory, Wheat, Zap, Home, Globe2, Vote, Sparkles, ArrowLeftRight, Brain,
} from 'lucide-react';
import { simRpc, faNum, fmt, pct, num1, dateFa, remainFa, estimateBudget, GOV_STATUS, EVENT_META, SEVERITY_LABEL, SEVERITY_COLOR } from '../../lib/sim';
import { RESOURCES } from '../../data/countries';
import { SimCard, Btn, Chip, MeterRow, SimError, SimInfo, SimLoading, ACCENTS, CLIP_SM } from './SimUi';
import { cn } from '../../utils/cn';
import PlanEffectsCard from '../war/PlanEffectsCard';

function StatBox({ icon: Icon, label, value, sub, accent = 'amber', valueClass }) {
  const a = ACCENTS[accent] || ACCENTS.amber;
  return (
    <div className={cn('relative border bg-[#0a0c08]/85 p-4 backdrop-blur-xl', a.border, CLIP_SM)}>
      <p className={cn('flex items-center gap-1.5 font-display text-[9px] font-black uppercase tracking-[0.2em]', a.text)}>
        {Icon ? <Icon size={12} /> : null} {label}
      </p>
      <p className={cn('mt-2 font-display text-xl font-black tabular-nums text-white sm:text-2xl', valueClass)}>{value}</p>
      {sub ? <p className="mt-1 text-[9px] leading-4 text-slate-500">{sub}</p> : null}
    </div>
  );
}

function MiniTile({ label, value, sub, tone = 'text-white' }) {
  return (
    <div className={cn('border border-white/10 bg-white/[0.03] p-3', CLIP_SM)}>
      <p className="text-[9px] text-slate-500">{label}</p>
      <p className={cn('mt-1 font-display text-sm font-black tabular-nums', tone)}>{value}</p>
      {sub ? <p className="mt-0.5 text-[9px] leading-4 text-slate-500">{sub}</p> : null}
    </div>
  );
}

export default function NationalDashboard({ country, refreshKey = 0, onCountryReload, onOpenEconomy, onOpenAdvisor }) {
  const [state, setState] = useState(null);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async (silent = false) => {
    if (!country?.id) return;
    if (silent) setBusy(true);
    else setLoading(true);
    const tick = await simRpc('sim_tick', { p_country: country.id });
    setBusy(false);
    setLoading(false);
    if (!tick.ok) {
      setError(tick.error || 'دادهٔ شبیه‌ساز کشور در دسترس نیست');
      return;
    }
    const d = tick.data || {};
    setState(d.state || null);
    setEvents(Array.isArray(d.events) ? d.events : []);
    setError('');
    if (silent) {
      setNotice(d.days > 0 ? `شبیه‌ساز ${faNum(d.days)} روز جلو رفت و شاخص‌ها به‌روز شد` : 'همهٔ شاخص‌ها به‌روز هستند');
      setNow(Date.now());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [country?.id]);

  useEffect(() => { load(false); }, [load, refreshKey]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  if (loading && !state) return <SimLoading label="در حال خواندن شاخص‌های ملی از شبیه‌ساز کشور..." />;

  /* ── حالت جایگزین: شبیه‌ساز در دسترس نیست (نبود جدول/RPC یا سیزن غیرفعال) ── */
  if (!state) {
    const res = country?.resources || {};
    const resRows = Object.entries(RESOURCES).map(([k, r]) => ({ k, ...r, value: Number(res[k]) || 0 }));
    const totalRes = resRows.reduce((s, r) => s + r.value, 0);
    const cab = Array.isArray(country?.cabinet) ? country.cabinet : [];
    return (
      <div className="space-y-4">
        <SimError>
          ⚠️ {error || 'شبیه‌ساز کشور هنوز در دسترس نیست.'}
        </SimError>
        <SimCard
          accent="amber"
          title="داشبورد ملی — حالت پایه"
          icon={Gauge}
          right={<Btn variant="ghost" onClick={() => { load(false); onCountryReload?.(); }}><RefreshCw size={11} /> تلاش دوباره</Btn>}
        >
          <SimInfo className="mb-3">
            داشبورد کامل شاخص‌ها (تولید ناخالص، تورم، بیکاری، رضایت، ثبات، امنیت غذایی و انرژی، سلامت، آموزش، زیرساخت، ارتش و سیاست‌های مالی) پس از نصب شبیه‌ساز کشور فعال می‌شود. فعلاً خلاصه‌ای از داده‌های پایهٔ کشورت را می‌بینی:
          </SimInfo>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <MiniTile label="جمعیت" value={fmt(country?.population || 0)} sub="بر پایهٔ پروندهٔ کشور" tone="text-cyan-300" />
            <MiniTile label="ذخایر استراتژیک (کل)" value={fmt(totalRes)} sub={`${faNum(resRows.filter((r) => r.value > 0).length)} منبع فعال`} tone="text-amber-300" />
            <MiniTile label="وزیران کابینه" value={`${faNum(cab.length)} وزیر`} sub={cab.length ? cab.map((c) => c.role).slice(0, 2).join('، ') : 'کابینه‌ای منصوب نشده'} tone="text-emerald-300" />
            <MiniTile label="پایتخت / مساحت" value={country?.capital_fa || '—'} sub={country?.area_km2 ? `${fmt(country.area_km2)} km²` : 'مساحت ثبت نشده'} tone="text-fuchsia-300" />
          </div>
          <div className="mt-4 space-y-2">
            {resRows.filter((r) => r.value > 0).map((r) => (
              <div key={r.k} className="flex items-center gap-2 text-[10px]">
                <span className="w-24 shrink-0 text-slate-400">{r.icon} {r.label}</span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500" style={{ width: `${Math.min(100, (r.value / Math.max(1, totalRes)) * 100)}%` }} />
                </div>
                <span className="w-14 shrink-0 text-left font-display font-black tabular-nums text-white">{fmt(r.value)}</span>
              </div>
            ))}
          </div>
        </SimCard>
      </div>
    );
  }

  /* ── محاسبات مشتق از وضعیت واقعی کشور ── */
  const gdp = Number(state.gdp) || 0;
  const population = Number(state.population) || 0;
  const gdpPerCap = population > 0 ? Math.round((gdp * 1e6) / population) : 0;
  const debt = Number(state.debt) || 0;
  const debtRatio = gdp > 0 ? (debt / gdp) * 100 : 0;
  const inflation = Number(state.inflation) || 0;
  const unemployment = Number(state.unemployment) || 0;
  const inflationTone = inflation > 25 ? 'text-red-300' : inflation > 12 ? 'text-amber-300' : 'text-emerald-300';
  const unempTone = unemployment > 20 ? 'text-red-300' : unemployment > 12 ? 'text-amber-300' : 'text-emerald-300';
  const budgetInfo = estimateBudget(state);
  const gs = GOV_STATUS[state.gov_status] || GOV_STATUS.stable;
  const nextEl = state.next_election_at ? remainFa(state.next_election_at, now) : null;
  const hp = Number(state.public_satisfaction) || 0;
  const appr = Number(state.approval) || 0;
  const stab = Number(state.stability) || 0;
  const corrupt = Number(state.corruption) || 0;
  const food = Number(state.food_security) || 0;
  const energy = Number(state.energy_security) || 0;
  const health = Number(state.healthcare_index) || 0;
  const edu = Number(state.education_index) || 0;
  const infra = Number(state.infrastructure_index) || 0;
  const milIdx = Number(state.military_index) || 0;
  const housing = Number(state.housing_index) || 0;
  const stock = Number(state.stock_index) || 0;
  const fx = Number(state.exchange_rate) || 0;
  const mScore = Math.round((hp * 0.25 + appr * 0.2 + stab * 0.3 + Math.max(0, 100 - corrupt) * 0.25));
  const mLabel = mScore >= 70 ? 'وضعیت سیاسی مطلوب' : mScore >= 45 ? 'نیازمند مراقبت' : 'وضعیت نگران‌کننده';
  const mCls = mScore >= 70 ? 'text-emerald-300' : mScore >= 45 ? 'text-amber-300' : 'text-red-300';
  const taxRate = Number(state.tax_rate) || 0;
  const spends = [
    { key: 'spend_health', label: '🏥 هزینهٔ سلامت', value: Number(state.spend_health) || 0 },
    { key: 'spend_education', label: '🏫 هزینهٔ آموزش', value: Number(state.spend_education) || 0 },
    { key: 'spend_infra', label: '🛣️ هزینهٔ زیرساخت', value: Number(state.spend_infra) || 0 },
    { key: 'spend_military', label: '🎖️ هزینهٔ ارتش', value: Number(state.spend_military) || 0 },
  ];

  return (
    <div className="space-y-4">
      {notice && (
        <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className={cn('border border-emerald-400/40 bg-emerald-400/10 px-3 py-2 text-[11px] font-bold text-emerald-200', CLIP_SM)}>
          ✅ {notice}
        </motion.div>
      )}
      {error && (
        <SimError>
          ⚠️ {error} — آخرین داده‌های نمایش‌داده‌شده ممکن است به‌روز نباشند.
        </SimError>
      )}

      {/* هدر: دولت و انتخابات */}
      <SimCard
        accent="amber"
        title="اتاق پایش و برنامه‌ریزی ملی"
        icon={Gauge}
        right={(
          <div className="flex flex-wrap items-center gap-1.5">
            {onOpenEconomy && <Btn variant="ghost" onClick={onOpenEconomy}><Wallet size={11} /> سیاست‌های اقتصادی</Btn>}
            {onOpenAdvisor && <Btn variant="ghost" onClick={onOpenAdvisor}><Brain size={11} /> مشاور AI</Btn>}
            <Btn variant="ghost" onClick={() => load(true)} busy={busy}><RefreshCw size={11} /> به‌روزرسانی</Btn>
          </div>
        )}
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MiniTile label="👑 رهبر دولت" value={state.leader_name || '—'} sub={`${state.leader_title || 'رئیس‌جمهور'} • ${state.party || 'مستقل'}`} tone="text-amber-200" />
          <MiniTile label="🏛️ نوع حکومت" value={state.government_type || '—'} sub={`ایدئولوژی: ${state.ideology || '—'}`} tone="text-cyan-200" />
          <div className={cn('border border-white/10 bg-white/[0.03] p-3', CLIP_SM)}>
            <p className="text-[9px] text-slate-500">وضعیت سیاسی دولت</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className={cn('border px-2 py-0.5 text-[10px] font-black', CLIP_SM, gs.cls)}>{gs.label}</span>
              <span className={cn('text-[10px] font-black', mCls)}>{faNum(mScore)}٪ • {mLabel}</span>
            </div>
            <p className="mt-1.5 text-[9px] leading-4 text-slate-500">شاخص ترکیبی از رضایت، محبوبیت، ثبات و فساد</p>
          </div>
          <MiniTile
            label="🗳️ انتخابات بعدی"
            value={nextEl || 'زمان‌بندی نشده'}
            sub={state.next_election_at ? dateFa(state.next_election_at) : 'از تب جامعه زمان انتخابات را فعال کن'}
            tone={nextEl && nextEl !== 'پایان‌یافته' ? 'text-fuchsia-200' : 'text-slate-400'}
          />
        </div>
        {(state.collapsed || state.gov_status === 'riot' || state.gov_status === 'protest') && (
          <div className={cn('mt-3 flex items-start gap-2 border px-3 py-2 text-[10px] leading-5', CLIP_SM, state.collapsed ? 'border-red-400/50 bg-red-400/10 text-red-200' : 'border-amber-400/40 bg-amber-400/10 text-amber-200')}>
            <ShieldAlert size={13} className="mt-0.5 shrink-0" />
            <span>
              {state.collapsed
                ? `دولت سقوط کرده است${state.collapse_reason ? ` — دلیل: ${state.collapse_reason}` : ''}. از تب جامعه و اقتصاد برای بازسازی ثبات و رضایت استفاده کن.`
                : state.gov_status === 'riot'
                  ? 'وضعیت سیاسی در آستانهٔ شورش است؛ رضایت عمومی و ثبات را فوری بالا ببر.'
                  : 'اعتراضات سراسری در جریان است؛ ثبات، امنیت غذایی و رضایت را تقویت کن.'}
            </span>
          </div>
        )}
      </SimCard>

      {/* کارت‌های اقتصادی کلیدی */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatBox
          icon={TrendingUp}
          label="تولید ناخالص داخلی"
          value={`${fmt(gdp)} WD`}
          sub={`سرانهٔ تقریبی: ${fmt(gdpPerCap)} WD • جمعیت: ${fmt(population)}${Number(state.net_migration) ? ` • مهاجرت خالص: ${Number(state.net_migration) > 0 ? '+' : ''}${fmt(state.net_migration)}` : ''}`}
          accent="emerald"
        />
        <StatBox
          icon={budgetInfo.balance >= 0 ? TrendingUp : TrendingDown}
          label="تراز بودجهٔ روزانه"
          value={<span className={budgetInfo.balance >= 0 ? 'text-emerald-300' : 'text-red-300'}>{budgetInfo.balance >= 0 ? '+' : '−'}{fmt(Math.abs(budgetInfo.balance))} WD</span>}
          sub={`درآمد تقریبی ${fmt(budgetInfo.revenue)} WD • هزینه ${fmt(budgetInfo.expense)} WD • موجودی خزانه ${fmt(state.budget)} WD`}
          accent={budgetInfo.balance >= 0 ? 'cyan' : 'red'}
        />
        <StatBox
          icon={Coins}
          label="بدهی ملی"
          value={`${fmt(debt)} WD`}
          sub={`نسبت بدهی به GDP: ${pct(debtRatio)} • ${debtRatio > 100 ? 'بحرانی' : debtRatio > 60 ? 'نیازمند کنترل' : 'در محدودهٔ ایمن'}`}
          accent={debtRatio > 100 ? 'red' : debtRatio > 60 ? 'amber' : 'emerald'}
        />
        <StatBox
          icon={Activity}
          label="تورم و بیکاری"
          value={`${pct(inflation)} / ${pct(unemployment)}`}
          sub={<span>تورم سالانه • نرخ بیکاری — {inflation > 25 || unemployment > 20 ? 'نیازمند مداخلهٔ فوری' : inflation > 12 || unemployment > 12 ? 'تحت فشار' : 'در وضعیت مناسب'}</span>}
          accent={inflation > 25 || unemployment > 20 ? 'red' : inflation > 12 || unemployment > 12 ? 'amber' : 'emerald'}
        />
      </div>

      {/* شاخص‌ها */}
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <SimCard accent="cyan" title="رضایت و ثبات سیاسی" icon={Vote}>
          <div className="space-y-3">
            <MeterRow label="😊 رضایت عمومی" value={hp} hint="اثر مستقیم بر تنش‌های اجتماعی و شورش" />
            <MeterRow label="👍 محبوبیت دولت" value={appr} hint="پشتوانهٔ سیاسی دولت نزد مردم" />
            <MeterRow label="⚖️ ثبات سیاسی" value={stab} hint="زیر ۳۰ خطر ناآرامی و سقوط دولت را بالا می‌برد" />
            <MeterRow label="🕳️ فساد اداری" value={corrupt} danger hint="هرچه پایین‌تر بهتر؛ فساد بالا اعتماد و سرمایه را می‌کاهد" colorClass={corrupt > 50 ? 'from-red-500 to-rose-400' : corrupt > 30 ? 'from-amber-400 to-orange-500' : 'from-emerald-400 to-cyan-500'} />
          </div>
        </SimCard>

        <SimCard accent="emerald" title="امنیت و سرمایهٔ انسانی" icon={HeartPulse}>
          <div className="space-y-3">
            <MeterRow label="🌾 امنیت غذایی" value={food} hint="زیر ۴۰ خطر قحطی و ناآرامی غذایی" />
            <MeterRow label="⚡ امنیت انرژی" value={energy} hint="تأمین برق و سوخت پایگاه‌ها و شهرها" />
            <MeterRow label="🏥 شاخص سلامت" value={health} hint="با هزینهٔ سلامت و بیمارستان‌ها رشد می‌کند" />
            <MeterRow label="🎓 شاخص آموزش" value={edu} hint="با هزینهٔ آموزش و مدارس رشد می‌کند" />
          </div>
        </SimCard>

        <SimCard accent="amber" title="زیرساخت، بازار و ارتش" icon={Factory} className="lg:col-span-2 xl:col-span-1">
          <div className="space-y-3">
            <MeterRow label="🛣️ شاخص زیرساخت" value={infra} hint="جاده، انرژی و لجستیک؛ محرک رشد اقتصادی" />
            <MeterRow label="🎖️ شاخص قدرت نظامی" value={milIdx} hint="بازدارندگی و توان دفاعی کشور" />
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <MiniTile label="🏠 شاخص مسکن" value={num1(housing)} sub="پایه ۱۰۰" tone={housing >= 100 ? 'text-emerald-300' : 'text-amber-300'} />
            <MiniTile label="📈 شاخص بورس" value={fmt(stock)} sub="پایه ۱۰۰۰" tone={stock >= 1000 ? 'text-emerald-300' : 'text-amber-300'} />
            <MiniTile label="💱 نرخ ارز" value={num1(fx)} sub="واحد داخلی / دلار" tone="text-cyan-300" />
          </div>
        </SimCard>
      </div>

      {/* سیاست‌های مالی + رویدادها */}
      <div className="grid gap-4 lg:grid-cols-2">
        <SimCard
          accent="fuchsia"
          title="سیاست‌های مالی جاری"
          icon={Wallet}
          right={onOpenEconomy && <Btn variant="ghost" onClick={onOpenEconomy}><ArrowLeftRight size={11} /> تغییر در تب اقتصاد</Btn>}
        >
          <div className="space-y-3">
            <MeterRow label="💰 نرخ مالیات" value={taxRate} max={60} hint="سهم دولت از تولید؛ مالیات بالاتر درآمد بیشتر اما رضایت کمتر" />
            {spends.map((s) => (
              <MeterRow key={s.key} label={s.label} value={s.value} max={30} hint={null} />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <Chip tone="emerald">درآمد روزانه ≈ {fmt(budgetInfo.revenue)} WD</Chip>
            <Chip tone="red">هزینهٔ روزانه ≈ {fmt(budgetInfo.expense)} WD</Chip>
            <Chip tone={budgetInfo.balance >= 0 ? 'cyan' : 'amber'}>تراز: {budgetInfo.balance >= 0 ? '+' : '−'}{fmt(Math.abs(budgetInfo.balance))} WD</Chip>
          </div>
        </SimCard>

        <SimCard accent="blue" title="رویدادهای تازهٔ ملی" icon={Sparkles} right={<span className="text-[9px] text-slate-500">آخرین تیک: {dateFa(state.last_tick_at)}</span>}>
          {events.length === 0 ? (
            <div className="rounded-lg border border-dashed border-white/10 bg-white/[0.02] px-4 py-7 text-center text-[11px] leading-6 text-slate-500">
              <span className="mb-1 block text-2xl opacity-70">🕊️</span>
              در تیک‌های اخیر رویداد تازه‌ای برای کشورت ثبت نشده است. رویدادهای طبیعی، اقتصادی و سیاسی هنگام جلو رفتن روزها در همین بخش نمایش داده می‌شوند.
            </div>
          ) : (
            <div className="space-y-2">
              {events.slice(0, 6).map((ev) => {
                const meta = EVENT_META[ev.event_type] || { icon: '📌', label: ev.event_type || 'رویداد' };
                return (
                  <div key={ev.id} className={cn('border bg-white/[0.02] p-3', CLIP_SM, SEVERITY_COLOR[ev.severity] || 'border-white/10')}>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-base">{meta.icon}</span>
                      <span className="text-[11px] font-black text-white">{ev.title || meta.label}</span>
                      {ev.severity && <span className="mr-auto text-[8px] font-bold opacity-80">{SEVERITY_LABEL[ev.severity] || ev.severity}</span>}
                    </div>
                    {ev.description && <p className="mt-1.5 text-[10px] leading-5 text-slate-400">{ev.description}</p>}
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {Number(ev.casualties) > 0 && <Chip tone="red">تلفات: {fmt(ev.casualties)} نفر</Chip>}
                      {Number(ev.economic_loss) > 0 && <Chip tone="amber">خسارت: {fmt(ev.economic_loss)} WD</Chip>}
                      <span className="mr-auto text-[8px] text-slate-600">{dateFa(ev.created_at)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SimCard>
      </div>

      {/* خلاصهٔ منابع و ساختار دولت */}
      <SimCard
        accent="slate"
        title="میز فرماندهی — نگاه سریع"
        icon={Landmark}
        right={onOpenAdvisor && <Btn variant="ghost" onClick={onOpenAdvisor}><Sparkles size={11} /> تحلیل و توصیهٔ AI</Btn>}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className={cn('border border-emerald-400/25 bg-emerald-400/5 p-3', CLIP_SM)}>
            <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-emerald-300"><Wheat size={11} /> امنیت غذایی</p>
            <p className="mt-1.5 font-display text-lg font-black tabular-nums text-white">{pct(food)}</p>
            <p className="mt-0.5 text-[9px] leading-4 text-slate-500">{food >= 70 ? 'ذخیرهٔ غذایی پایدار است' : food >= 40 ? 'کمبود غذایی در راه است؛ مزرعه بساز' : 'خطر قحطی؛ فوراً امنیت غذایی را بالا ببر'}</p>
          </div>
          <div className={cn('border border-amber-400/25 bg-amber-400/5 p-3', CLIP_SM)}>
            <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-amber-300"><Zap size={11} /> امنیت انرژی</p>
            <p className="mt-1.5 font-display text-lg font-black tabular-nums text-white">{pct(energy)}</p>
            <p className="mt-0.5 text-[9px] leading-4 text-slate-500">{energy >= 70 ? 'شبکهٔ انرژی پایدار است' : energy >= 40 ? 'نیروگاه و بهره‌وری انرژی را تقویت کن' : 'بحران انرژی نزدیک است؛ نیروگاه بساز'}</p>
          </div>
          <div className={cn('border border-cyan-400/25 bg-cyan-400/5 p-3', CLIP_SM)}>
            <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-cyan-300"><Home size={11} /> مسکن و بازار</p>
            <p className="mt-1.5 font-display text-lg font-black tabular-nums text-white">{num1(housing)} / {fmt(stock)}</p>
            <p className="mt-0.5 text-[9px] leading-4 text-slate-500">شاخص مسکن (پایه ۱۰۰) و بورس (پایه ۱۰۰۰) — {housing >= 100 && stock >= 1000 ? 'بازار در وضعیت رونق' : 'بازار نیازمند توجه'}</p>
          </div>
          <div className={cn('border border-fuchsia-400/25 bg-fuchsia-400/5 p-3', CLIP_SM)}>
            <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-fuchsia-300"><Globe2 size={11} /> شاخص ترکیبی کشور</p>
            <p className={cn('mt-1.5 font-display text-lg font-black tabular-nums', mCls)}>{faNum(mScore)}٪</p>
            <p className="mt-0.5 text-[9px] leading-4 text-slate-500">{mLabel} • {Number(state.net_migration) > 0 ? `ورود ${fmt(state.net_migration)} مهاجر خالص` : Number(state.net_migration) < 0 ? `خروج ${fmt(Math.abs(state.net_migration))} مهاجر خالص` : 'تراز مهاجرت خنثی'}</p>
          </div>
        </div>
        <SimInfo className="mt-4">
          شاخص‌ها از وضعیت واقعی کشور در شبیه‌ساز (جدول <span dir="ltr" className="font-mono text-[10px]">sim_country_state</span>) خوانده می‌شوند و هر بار با تیک روزانه به‌روز می‌شوند. تغییر مالیات، هزینه‌ها و ساخت تأسیسات را در تب «اقتصاد» و رویدادهای اجتماعی و انتخابات را در تب «جامعه» دنبال کن.
        </SimInfo>
      </SimCard>

      {/* اثر طرح‌های عملیاتی (میز طراحی سناریو) روی منابع، رضایت و بودجه — در نبود طرح/جدول مخفی */}
      <PlanEffectsCard country={country} refreshKey={refreshKey} />
    </div>
  );
}
