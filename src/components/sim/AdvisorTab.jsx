import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Sparkles, History, RefreshCw, Lightbulb, Cpu } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { simAi, simErrorText, faNum, dateFa } from '../../lib/sim';
import { SimCard, Btn, Chip, SimError, SimInfo, SimEmpty, inputCls, CLIP_SM } from './SimUi';
import { cn } from '../../utils/cn';

const SUGGESTIONS = [
  'وضعیت کلی کشور را تحلیل کن و مهم‌ترین اولویت‌های پیش رو را بگو.',
  'برای کاهش تورم و بدهی ملی چه سیاست مالی پیشنهاد می‌کنی؟',
  'چطور رضایت عمومی و ثبات سیاسی را بالا ببرم تا خطر شورش کم شود؟',
  'اولویت ساخت تأسیسات و هزینه‌کرد بودجه باید چگونه باشد؟',
  'برای امنیت غذایی و انرژی چه اقداماتی لازم است؟',
  'ریسک‌های سیاسی و انتخاباتی کشور چیست و چه کنم؟',
];
const DEFAULT_Q = SUGGESTIONS[0];

export default function AdvisorTab({ country }) {
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState(null);
  const [history, setHistory] = useState([]);
  const [loadingHist, setLoadingHist] = useState(true);
  const [err, setErr] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const cdRef = useRef(null);

  const loadHistory = useCallback(async () => {
    if (!country?.id) return;
    const { data, error } = await supabase
      .from('sim_advisor_log')
      .select('id, question, answer, model, created_at')
      .eq('country_id', country.id)
      .order('created_at', { ascending: false })
      .limit(12);
    if (error) setErr(simErrorText(error));
    setHistory(data || []);
    setLoadingHist(false);
  }, [country?.id]);

  useEffect(() => { loadHistory(); }, [loadHistory]);
  useEffect(() => () => { if (cdRef.current) clearInterval(cdRef.current); }, []);

  const startCooldown = (sec = 5) => {
    setCooldown(sec);
    if (cdRef.current) clearInterval(cdRef.current);
    cdRef.current = setInterval(() => {
      setCooldown((c) => {
        if (c <= 1) { clearInterval(cdRef.current); return 0; }
        return c - 1;
      });
    }, 1000);
  };

  const ask = async (override) => {
    const q = String(override ?? question).trim() || DEFAULT_Q;
    if (q.length > 500) { setErr('متن پرسش حداکثر ۵۰۰ نویسه است.'); return; }
    setBusy(true);
    setErr('');
    const res = await simAi('advisor', { question: q, country: country.id });
    setBusy(false);
    if (!res.ok) {
      setErr(res.error || 'پاسخ مشاور دریافت نشد.');
      startCooldown(res.code === 'cooldown' ? 5 : 2);
      return;
    }
    const item = {
      id: res.logged ? `tmp-${Date.now()}` : null,
      question: res.question || q,
      answer: res.answer || '',
      model: res.model || '',
      ai: !!res.ai,
      logged: !!res.logged,
      created_at: res.created_at || new Date().toISOString(),
    };
    setLast(item);
    setQuestion('');
    startCooldown(5);
    if (res.logged) {
      // تاریخچه واقعی را از دیتابیس تازه کن تا شناسه‌ها معتبر بمانند
      loadHistory();
    } else {
      setHistory((prev) => [item, ...prev].slice(0, 12));
    }
  };

  return (
    <div className="space-y-5">
      {/* ─────────── مشاور هوشمند ─────────── */}
      <SimCard
        accent="fuchsia"
        title={`مشاور هوشمند کشور ${country.flag || ''} ${country.name_fa || ''}`}
        icon={Bot}
        right={<Chip tone="fuchsia"><Cpu size={10} /> بر پایهٔ قوانین واقعی بازی</Chip>}
      >
        <p className="mb-3 text-[11px] leading-6 text-slate-400">
          مشاور تحلیل‌گر، وضعیت واقعی کشورت (اقتصاد، تورم، بدهی، رضایت، تأسیسات، رویدادها، پیمان‌ها و رتبهٔ جهانی) را از دیتابیس می‌خواند
          و بر اساس همان فرمول‌های موتور شبیه‌ساز پیشنهاد می‌دهد. اگر سرویس هوش مصنوعی در دسترس نباشد، تحلیل قاعده‌محور سرور جایگزین می‌شود.
        </p>
        <div className="mb-3 flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              disabled={busy}
              onClick={() => { setQuestion(s); ask(s); }}
              className={cn('border border-fuchsia-400/25 bg-fuchsia-400/[0.06] px-2.5 py-1.5 text-right text-[10px] leading-4 text-fuchsia-100/90 transition hover:border-fuchsia-400/60 hover:bg-fuchsia-400/15 disabled:opacity-40', CLIP_SM)}
            >
              {s}
            </button>
          ))}
        </div>
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          rows={3}
          maxLength={500}
          placeholder="پرسش خود را بنویس... (حداکثر ۵۰۰ نویسه)"
          className={cn(inputCls, 'resize-y leading-6')}
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[10px] text-slate-500">
            {faNum(question.length)}/۵۰۰ نویسه • هر کشور یک درخواست در هر ۵ ثانیه (محدودیت سرور: ۱۲ درخواست در ۵ دقیقه)
          </span>
          <Btn variant="fuchsia" busy={busy} disabled={cooldown > 0} onClick={() => ask()}>
            <Sparkles size={12} /> {cooldown > 0 ? `صبر کن (${faNum(cooldown)}ث)` : 'دریافت تحلیل مشاور'}
          </Btn>
        </div>
        {err && <SimError className="mt-3">{err}</SimError>}
      </SimCard>

      {/* ─────────── آخرین پاسخ ─────────── */}
      {last && (
        <SimCard
          accent="amber"
          title="تحلیل مشاور"
          icon={Lightbulb}
          right={
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip tone={last.ai ? 'emerald' : 'amber'}>{last.ai ? '🤖 هوش مصنوعی' : '🧠 تحلیل قاعده‌محور'}</Chip>
              {last.model && <Chip>{last.model}</Chip>}
              {!last.logged && <Chip tone="amber">ثبت در تاریخچه انجام نشد</Chip>}
            </div>
          }
        >
          <p className="mb-2 text-[10px] text-slate-500">پرسش: {last.question}</p>
          <div className="whitespace-pre-line border border-amber-400/20 bg-black/30 p-4 text-[12px] leading-7 text-slate-100">
            {last.answer}
          </div>
          <p className="mt-2 text-[9px] text-slate-600">تولید: {dateFa(last.created_at)}</p>
        </SimCard>
      )}

      {/* ─────────── تاریخچه ─────────── */}
      <SimCard
        accent="slate"
        title="تاریخچهٔ مشاوره‌ها"
        icon={History}
        right={<Btn variant="ghost" onClick={loadHistory} busy={loadingHist && history.length === 0}><RefreshCw size={12} /> بروزرسانی</Btn>}
      >
        {loadingHist && history.length === 0 ? (
          <p className="py-4 text-center text-[11px] text-slate-500">در حال بارگذاری تاریخچه...</p>
        ) : history.length === 0 ? (
          <SimEmpty icon="🧠">هنوز پرسشی از مشاور نپرسیده‌ای. اولین تحلیل را همین بالا دریافت کن.</SimEmpty>
        ) : (
          <div className="space-y-2">
            {history.map((h, i) => (
              <details key={h.id || i} className="group border border-white/10 bg-white/[0.03] px-3 py-2.5" open={i === 0 && !last}>
                <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 text-[11px]">
                  <span className="font-bold text-slate-100">{h.question}</span>
                  <span className="mr-auto flex items-center gap-1.5 text-[9px] text-slate-500">
                    {h.model === 'rules' ? '🧠 قاعده‌محور' : `🤖 ${h.model || 'هوش مصنوعی'}`} • {dateFa(h.created_at)}
                  </span>
                </summary>
                <div className="mt-2 whitespace-pre-line border-t border-white/10 pt-2 text-[11px] leading-6 text-slate-300">
                  {h.answer}
                </div>
              </details>
            ))}
          </div>
        )}
      </SimCard>

      <SimInfo>
        پاسخ‌ها فقط جنبهٔ مشاوره‌ای دارند و هیچ تغییری در وضعیت کشور ایجاد نمی‌کنند؛ همهٔ تصمیم‌ها را خودت در تب‌های جامعه و اقتصاد اجرا می‌کنی.
        درخواست مشاور با نشست خودت به <span dir="ltr" className="font-mono text-[10px]">/api/sim-ai</span> ارسال می‌شود و کلید هوش مصنوعی فقط روی سرور می‌ماند.
      </SimInfo>
    </div>
  );
}
