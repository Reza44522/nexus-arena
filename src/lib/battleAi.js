/* ═══════════════════════════════════════════════════════════════
   NEXUS ARENA — کلاینت تحلیل هوش مصنوعی نبرد (سمت مرورگر)
   فقط برای «نبرد تن‌به‌تن» (duel) و «جنگ سریع» (blitz)

   • هیچ کلید API در اینجا نیست؛ درخواست به پروکسی امن /api/battle-ai می‌رود.
   • برای duel/blitz هوش مصنوعی سناریوها را داوری می‌کند و برنده/بازنده و امتیاز را
     تعیین می‌کند؛ اگر AI در دسترس نباشد، موتور محلی battleEngine داوری قطعی را انجام می‌دهد.
   • گزارش روایی هم توسط AI تولید و در ai_report ذخیره می‌شود.
   ═══════════════════════════════════════════════════════════════ */
import { analyzeBattle } from './battleEngine';
import { supabase } from './supabase';

const AI_MODES = new Set(['duel', 'blitz']);
const REQUEST_TIMEOUT_MS = 29000;
const JUDGE_TIMEOUT_MS = 22000;

/** آیا این حالت نبرد مشمول تحلیل هوش مصنوعی است؟ (فقط تن‌به‌تن و جنگ سریع) */
export function isAiBattleMode(mode) {
  return AI_MODES.has(String(mode || ''));
}

/** ai_report ممکن است jsonb (شیء) یا text (رشتهٔ JSON) باشد */
export function normalizeReport(raw) {
  if (!raw) return null;
  let v = raw;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return null; }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  return v;
}

/** دیبریف شخصی رئیس‌جمهور را اگر ساختار معتبر دارد برمی‌گرداند */
function cleanDebriefClient(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const list = (v, max) => (Array.isArray(v) ? v.map((x) => str(x, 240)).filter(Boolean).slice(0, max) : []);
  const headline = str(raw.headline, 140);
  const message = str(raw.message, 720);
  if (!headline && !message) return null;
  return {
    headline: headline || 'دیبریف محرمانهٔ ستاد کل',
    message,
    keyDecisions: list(raw.keyDecisions, 4),
    risks: list(raw.risks, 4),
    recommendations: list(raw.recommendations, 4),
    nextSteps: list(raw.nextSteps, 4),
  };
}

/** دیدِ یک طرف (att/def) را از گزارش AI برمی‌دارد؛ اگر گزارش مال طرف مقابل باشد null است */
function perspectiveOf(ai, side) {
  if (!ai || typeof ai !== 'object') return null;
  const wanted = side === 'def' ? 'def' : 'att';
  const p = ai.perspectives && typeof ai.perspectives === 'object' ? ai.perspectives[wanted] : null;
  const sameSideRoot = !ai.perspectiveSide || ai.perspectiveSide === wanted;
  if (p && typeof p === 'object') {
    const debrief = cleanDebriefClient(p.presidentDebrief)
      || (ai.perspectiveSide === wanted ? cleanDebriefClient(ai.presidentDebrief) : null);
    return {
      myStrengths: Array.isArray(p.myStrengths) ? p.myStrengths : [],
      myWeaknesses: Array.isArray(p.myWeaknesses) ? p.myWeaknesses : [],
      lessons: Array.isArray(p.lessons) ? p.lessons : [],
      ...(debrief ? { presidentDebrief: debrief } : {}),
    };
  }
  if (sameSideRoot) {
    const debrief = cleanDebriefClient(ai.presidentDebrief);
    return {
      myStrengths: Array.isArray(ai.myStrengths) ? ai.myStrengths : [],
      myWeaknesses: Array.isArray(ai.myWeaknesses) ? ai.myWeaknesses : [],
      lessons: Array.isArray(ai.lessons) ? ai.lessons : [],
      ...(debrief ? { presidentDebrief: debrief } : {}),
    };
  }
  return null;
}

/** گزارش ذخیره‌شدهٔ AI را برای دیدِ طرف داده‌شده برمی‌گرداند (یا null اگر مناسب نباشد) */
export function reportForSide(raw, side) {
  const rep = normalizeReport(raw);
  if (!rep || rep.source !== 'ai') return null;
  const wanted = side === 'def' ? 'def' : 'att';
  const p = perspectiveOf(rep, wanted);
  if (!p) return null;
  return { ...rep, perspectiveSide: wanted, ...p };
}

/** ادغام گزارش هوش مصنوعی با گزارش محلی (پوشش کامل فیلدها) */
export function mergeAiReport(baseReport, aiReport, side) {
  const base = baseReport && typeof baseReport === 'object' ? baseReport : {};
  const ai = aiReport && typeof aiReport === 'object' ? aiReport : {};
  const wanted = side === 'def' ? 'def' : side === 'att' ? 'att' : (ai.perspectiveSide === 'def' ? 'def' : 'att');
  const p = perspectiveOf(ai, wanted) || {};
  const arr = (v, fb) => (Array.isArray(v) && v.length ? v : fb);
  const basePersp = base.perspectives && typeof base.perspectives === 'object' ? base.perspectives : {};
  const perspectives = {
    ...basePersp,
    ...(ai.perspectives && typeof ai.perspectives === 'object' ? ai.perspectives : {}),
  };
  const myStrengths = arr(p.myStrengths, base.myStrengths || []);
  const myWeaknesses = arr(p.myWeaknesses, base.myWeaknesses || []);
  const lessons = arr(p.lessons, base.lessons || []);
  // دیبریف شخصی رئیس‌جمهور مخصوص همین طرف است؛ نسخهٔ قبلی (در صورت وجود) از دست نمی‌رود
  const debrief = cleanDebriefClient(p.presidentDebrief)
    || cleanDebriefClient(basePersp[wanted]?.presidentDebrief)
    || cleanDebriefClient(base.presidentDebrief);
  const ownPerspective = {
    ...(perspectives[wanted] && typeof perspectives[wanted] === 'object' ? perspectives[wanted] : { myStrengths, myWeaknesses, lessons }),
    myStrengths,
    myWeaknesses,
    lessons,
    ...(debrief ? { presidentDebrief: debrief } : {}),
  };
  perspectives[wanted] = ownPerspective;
  const merged = {
    source: 'ai',
    provider: ai.provider || 'AI',
    model: ai.model || '',
    perspectiveSide: wanted,
    perspectives,
    ...(debrief ? { presidentDebrief: debrief } : {}),
    phases: Array.isArray(ai.phases) && ai.phases.length ? ai.phases : base.phases,
    turning: ai.turning || base.turning,
    mvp: ai.mvp || base.mvp,
    casualties: ai.casualties && (ai.casualties.att || ai.casualties.def) ? ai.casualties : base.casualties,
    myStrengths,
    myWeaknesses,
    lessons,
    attSummary: ai.attSummary || '',
    defSummary: ai.defSummary || '',
    generatedAt: ai.generatedAt || new Date().toISOString(),
  };
  if (ai.winnerSide) merged.winnerSide = ai.winnerSide;
  if (ai.verdict) merged.verdict = ai.verdict;
  if (ai.scores && typeof ai.scores === 'object') merged.scores = ai.scores;
  if (ai.title) merged.title = ai.title;
  else if (base.title) merged.title = base.title;
  return merged;
}

function resolveWinnerSide(match, base) {
  const w = match?.winner_country;
  if (w && match?.attacker_country && w === match.attacker_country) return 'att';
  if (w && match?.defender_country && w === match.defender_country) return 'def';
  if (!w) return 'draw';
  return base.sa > base.sd ? 'att' : base.sd > base.sa ? 'def' : 'draw';
}

/* کش و جلوگیری از درخواست‌های تکراری در طول عمر صفحه */
const reportCache = new Map();
const inflight = new Map();

/**
 * درخواست تحلیل هوش مصنوعی برای یک نبرد تمام‌شدهٔ duel/blitz.
 * هرگز throw نمی‌کند؛ در صورت خطا { report: null, error } برمی‌گرداند.
 *
 * @param {object} match ردیف war_matches
 * @param {{ attName?: string, defName?: string, playerSide?: 'att'|'def', baseReport?: object }} opts
 * @returns {Promise<{ report: object|null, error?: string }>}
 */
export async function requestBattleAi(match, opts = {}) {
  if (!match || !isAiBattleMode(match.mode)) return { report: null, error: 'mode_not_allowed' };

  const attName = String(opts.attName || 'مهاجم').slice(0, 60);
  const defName = String(opts.defName || 'مدافع').slice(0, 60);
  const playerSide = opts.playerSide === 'def' ? 'def' : 'att';
  const attScenario = String(match.att_scenario || '');
  const defScenario = String(match.def_scenario || '');

  // بدون سناریو (مثلاً انصراف پیش از ثبت برنامه) تحلیلی تولید نمی‌کنیم
  if (attScenario.trim().length < 10 && defScenario.trim().length < 10) {
    return { report: null, error: 'no_scenario' };
  }

  const base = analyzeBattle({
    attName,
    defName,
    attScenario,
    defScenario,
    attCommit: match.att_commit ?? 50,
    defCommit: match.def_commit ?? 50,
    playerSide,
  });
  const baseReport = opts.baseReport || base.report;

  const cacheKey = match.id
    ? `${match.id}|${playerSide}`
    : `${match.mode}|${attName}|${defName}|${attScenario.length}|${defScenario.length}|${base.sa}|${base.sd}|${playerSide}`;
  if (reportCache.has(cacheKey)) {
    return { report: reportCache.get(cacheKey) };
  }
  if (inflight.has(cacheKey)) return inflight.get(cacheKey);

  const payload = {
    matchId: match.id || null,
    mode: match.mode,
    attName,
    defName,
    attScenario: attScenario.slice(0, 4000),
    defScenario: defScenario.slice(0, 4000),
    attCommit: Number(match.att_commit ?? 50),
    defCommit: Number(match.def_commit ?? 50),
    sa: base.sa,
    sd: base.sd,
    winnerSide: resolveWinnerSide(match, base),
    playerSide,
  };

  const task = (async () => {
    try {
      let token = '';
      try {
        const { data } = await supabase.auth.getSession();
        token = data?.session?.access_token || '';
      } catch { /* بدون توکن ادامه می‌دهیم؛ سرور تصمیم می‌گیرد */ }

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
      let resp;
      try {
        resp = await fetch('/api/battle-ai', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(token ? { authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(payload),
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      // اگر rewrite سایت به index.html برگردد، پاسخ JSON نیست → fallback محلی
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return { report: null, error: 'not_json' };
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok || !data.report) {
        return { report: null, error: data?.error || `http_${resp.status}` };
      }

      const merged = mergeAiReport(baseReport, data.report, playerSide);
      reportCache.set(cacheKey, merged);
      return { report: merged };
    } catch (e) {
      return { report: null, error: e?.name === 'AbortError' ? 'timeout' : 'network' };
    } finally {
      inflight.delete(cacheKey);
    }
  })();

  inflight.set(cacheKey, task);
  return task;
}

/**
 * داوری نبرد در جریان (duel/blitz) توسط هوش مصنوعی: تعیین امتیاز و برنده/بازنده.
 * سرور سناریوها و طرف کاربر را از دیتابیس می‌خواند و مقدار برگشتی را به war_resolve_match می‌دهیم.
 * هرگز throw نمی‌کند؛ در صورت خطا { ok: false, error } برمی‌گرداند تا موتور محلی جایگزین شود.
 *
 * @param {object} match ردیف war_matches (در جریان، هر دو سناریو ثبت‌شده)
 * @param {{ playerSide?: 'att'|'def', attName?: string, defName?: string, baseReport?: object }} opts
 * @returns {Promise<{ ok: boolean, error?: string, sa?: number, sd?: number, winnerSide?: string, att?: string, def?: string, pub?: string, report?: object|null }>}
 */
export async function requestBattleJudge(match, opts = {}) {
  if (!match || !match.id || !isAiBattleMode(match.mode)) return { ok: false, error: 'mode_not_allowed' };

  const attName = String(opts.attName || 'مهاجم').slice(0, 60);
  const defName = String(opts.defName || 'مدافع').slice(0, 60);
  const playerSide = opts.playerSide === 'def' ? 'def' : 'att';
  const attScenario = String(match.att_scenario || '');
  const defScenario = String(match.def_scenario || '');

  const payload = {
    judge: true,
    matchId: match.id,
    mode: match.mode,
    attName,
    defName,
    attScenario: attScenario.slice(0, 4000),
    defScenario: defScenario.slice(0, 4000),
    attCommit: Number(match.att_commit ?? 50),
    defCommit: Number(match.def_commit ?? 50),
    playerSide,
  };

  try {
    let token = '';
    try {
      const { data } = await supabase.auth.getSession();
      token = data?.session?.access_token || '';
    } catch { /* بدون توکن ادامه می‌دهیم؛ سرور تصمیم می‌گیرد */ }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), JUDGE_TIMEOUT_MS);
    let resp;
    try {
      resp = await fetch('/api/battle-ai', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return { ok: false, error: 'not_json' };
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) return { ok: false, error: data?.error || `http_${resp.status}` };

    const sa = Number(data.sa);
    const sd = Number(data.sd);
    if (!Number.isFinite(sa) || !Number.isFinite(sd)) return { ok: false, error: 'invalid_judge' };
    const clampScore = (n) => Math.max(0, Math.min(100, Math.round(n)));
    const winnerSide = ['att', 'def', 'draw'].includes(data.winnerSide)
      ? data.winnerSide
      : (sa > sd ? 'att' : sd > sa ? 'def' : 'draw');
    const report = data.report ? mergeAiReport(opts.baseReport, data.report, playerSide) : null;
    if (report && match.id) {
      try { reportCache.set(`${match.id}|${playerSide}`, report); } catch { /* ignore */ }
    }
    return {
      ok: true,
      sa: clampScore(sa),
      sd: clampScore(sd),
      winnerSide,
      att: String(data.att || '').slice(0, 400),
      def: String(data.def || '').slice(0, 400),
      pub: String(data.pub || report?.verdict || '').slice(0, 400),
      report,
      provider: report?.provider || data.provider,
      model: report?.model || data.model,
    };
  } catch (e) {
    return { ok: false, error: e?.name === 'AbortError' ? 'timeout' : 'network' };
  }
}

/** ذخیرهٔ گزارش در war_matches.ai_report (فقط شرکت‌کننده‌ها/ادمین موفق می‌شوند) */
export async function persistBattleReport(matchId, report) {
  if (!matchId || !report) return false;
  try {
    const res = await supabase.rpc('war_set_battle_report', { p_id: matchId, p_report: report });
    if (!res?.error) return res?.data?.ok !== false;
    const legacy = await supabase.rpc('war_set_ai_report', { p_id: matchId, p_report: report });
    return !legacy?.error && legacy?.data?.ok !== false;
  } catch {
    return false;
  }
}
