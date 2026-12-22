import { useCallback, useEffect, useMemo, useState } from 'react';
import { Newspaper, Sparkles, Radio, RefreshCw, Globe2, ChevronDown, ChevronUp } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import {
  simAi, simErrorText, faNum, dateFa, NEWS_CATEGORIES, NEWS_CAT, NEWS_SOURCE, AI_NEWS_CATS,
} from '../../lib/sim';
import { SimCard, Btn, Chip, SimError, SimInfo, SimEmpty, inputCls, selectCls, CLIP_SM } from './SimUi';
import { cn } from '../../utils/cn';

const FILTERS = [{ id: 'all', label: 'همه', icon: '📰' }, ...NEWS_CATEGORIES];
const PAGE_SIZE = 12;

function sourceLabel(n) {
  if (n.source === 'un' && !n.meta?.motion_id) return { text: '🎙 دبیرکل سازمان ملل', cls: 'border-fuchsia-400/40 bg-fuchsia-400/10 text-fuchsia-300' };
  if (n.source === 'un') return { text: '🏛 قطعنامهٔ شورای امنیت', cls: 'border-blue-400/40 bg-blue-400/10 text-blue-300' };
  return NEWS_SOURCE[n.source] || { label: n.source || 'خودکار', cls: 'border-white/10 bg-white/5 text-slate-300' };
}

export default function NewsAgency({ compact = false }) {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [countries, setCountries] = useState([]);
  const [filter, setFilter] = useState('all');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [cat, setCat] = useState('world');
  const [topic, setTopic] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading((prev) => (items.length === 0 ? true : prev));
    const [nR, cR] = await Promise.all([
      supabase.from('sim_news').select('*').order('created_at', { ascending: false }).limit(80),
      supabase.from('player_countries').select('id, name_fa, flag').limit(300),
    ]);
    if (nR.error) setError(simErrorText(nR.error));
    else setError('');
    if (!nR.error) setItems(nR.data || []);
    if (!cR.error) setCountries(cR.data || []);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { load(false); /* eslint-disable-next-line */ }, []);
  useEffect(() => {
    const ch = supabase
      .channel('sim-news-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'sim_news' }, (payload) => {
        const n = payload.new;
        if (!n?.id) return;
        setItems((prev) => (prev.some((x) => x.id === n.id) ? prev : [n, ...prev].slice(0, 80)));
      })
      .subscribe();
    return () => supabase.removeChannel(ch);
  }, []);

  const cmap = useMemo(() => Object.fromEntries(countries.map((c) => [c.id, c])), [countries]);
  const counts = useMemo(() => {
    const m = { all: items.length };
    items.forEach((n) => { m[n.category] = (m[n.category] || 0) + 1; });
    return m;
  }, [items]);
  const filtered = useMemo(() => (filter === 'all' ? items : items.filter((n) => n.category === filter)), [items, filter]);
  const shown = filtered.slice(0, limit);

  const flash = (m, isErr = false) => {
    if (isErr) { setErrMsg(m); setNotice(''); } else { setNotice(m); setErrMsg(''); }
    setTimeout(() => { setNotice(''); setErrMsg(''); }, 6000);
  };

  const generate = async () => {
    if (!user) return flash('برای تولید خبر هوشمند اول وارد حساب شو.', true);
    setBusy(true);
    const res = await simAi('news', { category: cat, topic: topic.trim() || undefined });
    setBusy(false);
    if (!res.ok) return flash('❌ ' + (res.error || 'تولید خبر ممکن نشد.'), true);
    if (res.item?.id) {
      setItems((prev) => (prev.some((x) => x.id === res.item.id) ? prev : [res.item, ...prev].slice(0, 80)));
      setFilter('all');
      setLimit((l) => Math.max(l, PAGE_SIZE));
    }
    setTopic('');
    flash(res.ai
      ? `📰 خبر ${NEWS_CAT[res.category]?.label || ''} توسط هوش مصنوعی (${res.model || 'مدل سرور'}) تولید و منتشر شد.`
      : `📰 خبر ${NEWS_CAT[res.category]?.label || ''} با موتور قاعده‌محور سرور تولید و منتشر شد (سرویس AI در دسترس نبود).`);
  };

  return (
    <div className="space-y-4">
      <SimCard
        accent="amber"
        title="خبرگزاری جهانی نکسوس"
        icon={Newspaper}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone="cyan"><Radio size={10} /> زنده از رویدادهای واقعی بازی</Chip>
            <Btn variant="ghost" onClick={() => load(true)}><RefreshCw size={12} /> بروزرسانی</Btn>
          </div>
        }
      >
        <p className="text-[11px] leading-6 text-slate-400">
          همهٔ رویدادهای واقعی کشورها (بلایای طبیعی، بحران اقتصادی، شورش، تغییر دولت، پیمان‌ها و قطعنامه‌های شورای امنیت) به‌صورت خودکار اینجا خبر می‌شوند.
          می‌توانی با هوش مصنوعی هم خبر تازه بسازی (۱۰ خبر در هر ۱۰ دقیقه و با فاصلهٔ حداقل ۲۰ ثانیه).
        </p>

        {/* ─────────── تولید خبر با AI ─────────── */}
        <div className="mt-4 grid gap-2 border-t border-white/10 pt-4 sm:grid-cols-[150px_1fr_auto]">
          <select value={cat} onChange={(e) => setCat(e.target.value)} className={selectCls} style={{ colorScheme: 'dark' }} disabled={busy}>
            {AI_NEWS_CATS.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.label}</option>)}
          </select>
          <input
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            maxLength={140}
            placeholder="موضوع خبر (اختیاری — مثلاً: نشست اقتصادی کشورها در جزیرهٔ نکسوس)"
            className={inputCls}
            disabled={busy}
          />
          <Btn variant="amber" busy={busy} onClick={generate}>
            <Sparkles size={12} /> تولید خبر با AI
          </Btn>
        </div>
        {!user && <p className="mt-2 text-[10px] text-amber-300">برای تولید خبر با هوش مصنوعی وارد حساب شو؛ خواندن خبرها آزاد است.</p>}
        {(notice || errMsg) && (
          <div className={cn('mt-3 border px-3 py-2 text-[11px] leading-5', CLIP_SM, notice ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200' : 'border-red-400/40 bg-red-400/10 text-red-200')}>
            {notice || errMsg}
          </div>
        )}
      </SimCard>

      {/* ─────────── فیلترها ─────────── */}
      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => {
          const active = filter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => { setFilter(f.id); setLimit(PAGE_SIZE); }}
              className={cn(
                'inline-flex items-center gap-1 border px-3 py-1.5 text-[10px] font-bold transition', CLIP_SM,
                active ? 'border-amber-400/60 bg-amber-400/15 text-amber-200' : 'border-white/10 bg-white/5 text-slate-400 hover:border-amber-400/30 hover:text-white',
              )}
            >
              <span>{f.icon}</span> {f.label}
              <span className="text-[9px] opacity-60">({faNum(counts[f.id] || 0)})</span>
            </button>
          );
        })}
      </div>

      {error && <SimError>{error}</SimError>}

      {loading && items.length === 0 ? (
        <div className="grid gap-3 md:grid-cols-2">
          {[1, 2, 3, 4].map((i) => <div key={i} className="h-28 animate-pulse rounded-md border border-white/10 bg-white/5" />)}
        </div>
      ) : shown.length === 0 ? (
        <SimEmpty icon="📰">هنوز خبری در این دسته منتشر نشده است. با تیک روزانهٔ کشورها یا تولید خبر AI اولین خبر را بساز.</SimEmpty>
      ) : (
        <div className={cn('grid gap-3', compact ? 'md:grid-cols-2 xl:grid-cols-3' : 'md:grid-cols-2')}>
          {shown.map((n) => {
            const catInfo = NEWS_CAT[n.category] || { label: n.category, icon: '📰' };
            const src = sourceLabel(n);
            const c = n.country_id ? cmap[n.country_id] : null;
            const isSg = n.source === 'un' && !n.meta?.motion_id;
            return (
              <article
                key={n.id}
                className={cn(
                  'flex flex-col border bg-[#0a0c08]/85 p-4 backdrop-blur-xl', CLIP_SM,
                  n.is_breaking ? 'border-red-400/40 shadow-[0_0_20px_rgba(248,113,113,0.08)]' : isSg ? 'border-fuchsia-400/30' : 'border-white/10',
                )}
              >
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  {n.is_breaking && <span className={cn('border border-red-400/50 bg-red-500/15 px-1.5 py-0.5 text-[8px] font-black text-red-300', CLIP_SM)}>🚨 فوری</span>}
                  <span className={cn('border border-white/10 bg-white/5 px-1.5 py-0.5 text-[8px] font-bold text-slate-300', CLIP_SM)}>{catInfo.icon} {catInfo.label}</span>
                  <span className={cn('border px-1.5 py-0.5 text-[8px] font-bold', CLIP_SM, src.cls || 'border-white/10 bg-white/5 text-slate-300')}>{src.text || src.label}</span>
                  {(c || n.country_id) && (
                    <span className="text-[9px] text-slate-400">{c ? `${c.flag} ${c.name_fa}` : ''}</span>
                  )}
                  <span className="mr-auto text-[9px] text-slate-600">{dateFa(n.created_at)}</span>
                </div>
                <h4 className="text-[13px] font-black leading-6 text-white">{n.title}</h4>
                <p className="mt-1.5 whitespace-pre-line text-[11px] leading-6 text-slate-400 line-clamp-5">{n.body}</p>
                {n.meta?.ai_generated && <span className="mt-2 text-[9px] text-amber-300/70">🤖 متن تولیدشده توسط هوش مصنوعی</span>}
              </article>
            );
          })}
        </div>
      )}

      {filtered.length > limit && (
        <div className="flex justify-center">
          <Btn variant="ghost" onClick={() => setLimit((l) => l + PAGE_SIZE)}>
            <ChevronDown size={12} /> نمایش خبرهای بیشتر ({faNum(filtered.length - limit)} خبر دیگر)
          </Btn>
        </div>
      )}

      {!compact && (
        <SimInfo>
          <Globe2 size={11} className="ml-1 inline" /> آرشیو کامل خبرگزاری در جدول <span dir="ltr" className="font-mono text-[10px]">sim_news</span> ذخیره می‌شود؛ خروجی‌های AI و دبیرکل با برچسب مخصوص مشخص‌اند و خبرهای فوری (جنگ، فاجعه، قطعنامه) با نشان قرمز نمایش داده می‌شوند.
          {limit > PAGE_SIZE && <button type="button" onClick={() => setLimit(PAGE_SIZE)} className="mr-2 inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200"><ChevronUp size={11} /> جمع‌کردن</button>}
        </SimInfo>
      )}
    </div>
  );
}
