/* ═══════════════════════════════════════════════════════════════════════════
   NEXUS ARENA — میز طراحی سناریوی نبرد (ScenarioStudio)
   • سه بخش: نقشهٔ تعاملی (نشانه/محدوده)، موجودی تجهیزات و منابع از دیتابیس
     با نمایش موجود/تخصیص‌یافته/باقی‌مانده و اعتبارسنجی کلاینت + سرور، و متن
     سناریوی حمله/دفاع متصل به نشانه‌ها و محدوده‌ها.
   • ذخیرهٔ پیش‌نویس بدون مصرف منابع؛ پیش‌نمایش؛ ثبت نهایی از طریق
     submitPlan والد (war_plan_validate → war_submit_plan → war_plan_save).
   • در نبود جدول/توابع migration 13، پیش‌نویس در localStorage نگه داشته
     می‌شود و جریان فعلی ثبت سناریو بدون تغییر کار می‌کند.
   • طرح هر طرف تا پایان نبرد فقط نزد خودش می‌ماند (RLS + مخفی‌سازی سرور).
   ═══════════════════════════════════════════════════════════════════════════ */
import {
  forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState,
} from 'react';
import {
  Map as MapIcon, MapPin, Pentagon, Layers, Crosshair, Save, Eye, Trash2, X, Check,
  AlertTriangle, Package, Info, Swords, Shield, RefreshCw, Navigation, Undo2, Wand2,
  Send, ChevronDown, ChevronUp, Target, Plus, BookOpen,
} from 'lucide-react';
import CountryMap from '../map/CountryMap';
import { loadCountryGeo } from '../../lib/countryMap';
import { POINT_TYPES } from '../../data/mapLayers';
import { RESOURCES, toFa, fmtNum } from '../../data/countries';
import { supabase } from '../../lib/supabase';
import { cn } from '../../utils/cn';

const CLIP_SM = '[clip-path:polygon(0_0,calc(100%-12px)_0,100%_12px,100%_100%,12px_100%,0_calc(100%-12px))]';
const PALETTE = ['#fbbf24', '#f87171', '#38bdf8', '#34d399', '#a78bfa', '#f472b6', '#fb923c', '#a3e635', '#e879f9', '#22d3ee'];
const MARKER_TYPES = ['custom', 'oil', 'gas', 'uranium', 'refinery', 'factory', 'port', 'warehouse', 'project', 'exploration', 'crisis', 'war', 'sanction', 'satisfaction_zone'];
const ZONE_TYPES = ['satisfaction_zone', 'crisis', 'war', 'project', 'custom'];
const MAX_MARKERS = 24;
const MAX_ZONES = 10;
const MAX_ZONE_POINTS = 16;
const EMPTY_VIS = {};
const EMPTY_ROUTES = [];

/* 📘 راهنمای گام‌به‌گام استفاده از نقشه برای حمله و دفاع (ساده و بدون اصطلاحات فنی) */
const GUIDE_STEPS = {
  attack: [
    { t: 'صحنه را انتخاب کن', d: 'در حالت مهاجم، نقشهٔ کشور حریف («🏴 حریف») صحنهٔ اصلی است. با زدن «🏳️ خودی» می‌توانی روی نقشهٔ کشور خودت هم نشانه یا محدوده بگذاری.' },
    { t: 'نشانه بگذار', d: 'دکمهٔ «نشانه‌گذاری» را بزن، نوع نماد را انتخاب کن (نقطهٔ دلخواه، میدان نفت، پدافند، بندر، …) و روی نقشه کلیک کن. سپس در کادر «ویرایش نشانه» عنوان، توضیح مأموریت، نماد و رنگ را بنویس.' },
    { t: 'محدوده بگذار (اختیاری)', d: 'دکمهٔ «محدوده» را بزن، حداقل ۳ رأس روی نقشه کلیک کن (مثلاً منطقهٔ نفوذ یا محور تهاجم) و «ثبت محدوده» را بزن.' },
    { t: 'به متن حمله وصل کن', d: 'در کادر ویرایش نشانه یا محدوده، «افزودن به متن حمله» را بزن تا خط ارجاع (مثل «- [نشانه #N1] …») در کادر «سناریوی حمله» بنشیند. نوشتن آزاد در متن هم مثل قبل ممکن است.' },
    { t: 'موجودی و تخصیص', d: 'در ستون «موجودی تجهیزات و منابع»، جنگنده/زرهی و نفت/آهن مورد نیاز را وارد کن یا «تخصیص ۵۰٪ (تعهد)» را بزن. سبز شدن «اعتبارسنجی کلاینت» و «سرور: تأیید» یعنی موجودی کافی است.' },
    { t: 'پیش‌نمایش و ثبت نهایی', d: '«پیش‌نمایش» را بزن تا متن، نشانه‌ها، هزینه و منابع باقی‌مانده را ببینی؛ سپس «ثبت نهایی و ارسال طرح به فرماندهی» را بزن. «ذخیرهٔ پیش‌نویس» هیچ منبعی مصرف نمی‌کند.' },
    { t: 'دیدن نتیجه روی نقشه', d: 'پس از پایان نبرد، نتیجه و اثر طرح (فرسایش تجهیزات، رضایت عمومی و بودجه) را در «کشور من ← 🗺️ نقشهٔ ماهواره‌ای» و کارت «اثر طرح‌های نبرد» ببین.' },
  ],
  defense: [
    { t: 'صحنه را انتخاب کن', d: 'در حالت مدافع، نقشهٔ کشور خودت («🏳️ خودی») صحنهٔ اصلی است. با زدن «🏴 حریف» می‌توانی نقشهٔ کشور مهاجم را هم ببینی.' },
    { t: 'پدافند و نقاط حیاتی را علامت بزن', d: 'دکمهٔ «نشانه‌گذاری» را بزن، نوع نماد را انتخاب کن (پدافند، پالایشگاه، بندر، انبار، …) و روی نقشه کلیک کن. در کادر «ویرایش نشانه» عنوان و مأموریت دفاعی آن را بنویس.' },
    { t: 'محدودهٔ دفاعی بکش (اختیاری)', d: 'دکمهٔ «محدوده» را بزن، حداقل ۳ رأس دور منطقهٔ حیاتی کلیک کن و «ثبت محدوده» را بزن؛ مثلاً محدودهٔ پوشش پدافند هوایی.' },
    { t: 'به متن دفاع وصل کن', d: 'در کادر ویرایش نشانه یا محدوده، «افزودن به متن دفاع» را بزن تا خط ارجاع در کادر «سناریوی دفاع» درج شود. نوشتن آزاد در متن هم مثل قبل ممکن است.' },
    { t: 'موجودی دفاعی را تخصیص بده', d: 'در ستون «موجودی تجهیزات و منابع»، تجهیزات و سوخت دفاعی را وارد کن و منتظر بمان «اعتبارسنجی قطعی سرور: موجودی کافی است» نمایش داده شود.' },
    { t: 'پیش‌نمایش و ثبت نهایی', d: '«پیش‌نمایش» را بزن، سپس «ثبت نهایی و ارسال طرح به فرماندهی» را بزن. طرح تو تا اعلام نتیجه از طرف حریف مخفی می‌ماند.' },
    { t: 'دیدن نتیجه روی نقشه', d: 'پس از پایان نبرد، نتیجه و اثر طرح را در «کشور من ← 🗺️ نقشهٔ ماهواره‌ای» و کارت «اثر طرح‌های نبرد» ببین.' },
  ],
};

const round5 = (n) => Math.round(Number(n) * 100000) / 100000;
const round2 = (n) => Math.round(Number(n) * 100) / 100;
const numOrNull = (v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function isMissingFn(error) {
  const msg = String(error?.message || '');
  const code = String(error?.code || '');
  return code === 'PGRST202' || code === '42883' || /could not find the function|does not exist|schema cache/i.test(msg);
}

function tokenOf(ref) { return `#${ref}`; }
function lineTag(ref) { return `- [نشانه #${ref}]`; }
function zoneTag(ref) { return `- [محدوده #${ref}]`; }

function cleanInline(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

function markerLine(m) {
  const tag = lineTag(m.ref);
  const title = cleanInline(m.title) || 'نشانه';
  const lat = Number(m.lat).toFixed(3);
  const lng = Number(m.lng).toFixed(3);
  const desc = cleanInline(m.desc);
  return `${tag} ${title} (${lat}, ${lng})${desc ? ` — ${desc}` : ''}`;
}

function zoneCenter(z) {
  const pts = Array.isArray(z.points) ? z.points : [];
  if (!pts.length) return { lat: 0, lng: 0 };
  const lat = pts.reduce((s, p) => s + Number(p[0]), 0) / pts.length;
  const lng = pts.reduce((s, p) => s + Number(p[1]), 0) / pts.length;
  return { lat, lng };
}

function zoneLine(z) {
  const tag = zoneTag(z.ref);
  const title = cleanInline(z.title) || 'محدوده';
  const pts = Array.isArray(z.points) ? z.points : [];
  const c = zoneCenter(z);
  const desc = cleanInline(z.desc);
  return `${tag} ${title} (${faNumSafe(pts.length)} رأس؛ ${c.lat.toFixed(3)}, ${c.lng.toFixed(3)})${desc ? ` — ${desc}` : ''}`;
}

function faNumSafe(n) { return toFa(n ?? ''); }

function itemLine(item, kind) {
  return kind === 'zone' ? zoneLine(item) : markerLine(item);
}

function escapeRegExp(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function lineRegexFor(ref) {
  // هر خطی که با «- [نشانه #N1]» یا «- [محدوده #Z1]» شروع شود
  return new RegExp(`^- \\[(?:نشانه|محدوده) #${escapeRegExp(ref)}\\]`);
}

function hasRefLine(text, ref) {
  if (!text) return false;
  return String(text).split('\n').some((line) => lineRegexFor(ref).test(line.trim()));
}

function upsertLine(text, ref, line) {
  const src = String(text || '');
  const lines = src ? src.split('\n') : [];
  const re = lineRegexFor(ref);
  let idx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (re.test(lines[i].trim())) { idx = i; break; }
  }
  if (idx >= 0) { lines[idx] = line; return lines.join('\n'); }
  const base = src.replace(/\s+$/, '');
  return base ? `${base}\n${line}` : line;
}

function replaceLineIfPresent(text, ref, line) {
  const src = String(text || '');
  if (!src) return src;
  const lines = src.split('\n');
  const re = lineRegexFor(ref);
  let changed = false;
  const next = lines.map((l) => (re.test(l.trim()) ? (changed = true, line) : l));
  return changed ? next.join('\n') : src;
}

function stripLinesFor(text, ref) {
  const src = String(text || '');
  if (!src) return src;
  const re = lineRegexFor(ref);
  return src.split('\n').filter((l) => !re.test(l.trim())).join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '');
}

function refsInText(text) {
  const out = [];
  const seen = new Set();
  String(text || '').split('\n').forEach((line) => {
    const m = line.match(/#([NZ]\d+)/);
    if (!m || seen.has(m[1])) return;
    seen.add(m[1]);
    out.push(m[1]);
  });
  return out;
}

function refUnderCaret(text, caret) {
  const src = String(text || '');
  const pos = Math.max(0, Math.min(src.length, Number(caret) || 0));
  const lineStart = src.lastIndexOf('\n', Math.max(0, pos - 1)) + 1;
  let lineEnd = src.indexOf('\n', pos);
  if (lineEnd < 0) lineEnd = src.length;
  const line = src.slice(lineStart, lineEnd);
  const m = line.match(/#([NZ]\d+)/);
  return m ? m[1] : '';
}

function nextRef(list, prefix) {
  let max = 0;
  (list || []).forEach((x) => {
    const m = String(x?.ref || '').match(new RegExp(`^${prefix}(\\d+)$`));
    if (m) max = Math.max(max, Number(m[1]));
  });
  return `${prefix}${max + 1}`;
}

function normalizeRestoredMarkers(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_MARKERS).map((m, i) => {
    const meta = POINT_TYPES[m?.type] || POINT_TYPES.custom;
    if (!m || !Number.isFinite(Number(m.lat)) || !Number.isFinite(Number(m.lng))) return null;
    return {
      id: String(m.id || `m-restored-${i + 1}`),
      ref: /^N\d+$/.test(String(m.ref || '')) ? String(m.ref) : `N${i + 1}`,
      type: POINT_TYPES[m.type] ? m.type : 'custom',
      title: cleanInline(m.title || meta.label).slice(0, 80),
      desc: cleanInline(m.desc).slice(0, 240),
      lat: round5(Number(m.lat)),
      lng: round5(Number(m.lng)),
      symbol: String(m.symbol || meta.icon).slice(0, 8),
      color: String(m.color || meta.color).slice(0, 16),
      layer: 'custom',
      theater: m.theater === 'foe' ? 'foe' : 'own',
    };
  }).filter(Boolean);
}

function normalizeRestoredZones(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_ZONES).map((z, i) => {
    const meta = POINT_TYPES[z?.type] || POINT_TYPES.custom;
    const pts = Array.isArray(z?.points)
      ? z.points.filter((p) => Array.isArray(p) && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])))
        .slice(0, MAX_ZONE_POINTS).map((p) => [round5(Number(p[0])), round5(Number(p[1]))])
      : [];
    if (pts.length < 3) return null;
    return {
      id: String(z.id || `z-restored-${i + 1}`),
      ref: /^Z\d+$/.test(String(z.ref || '')) ? String(z.ref) : `Z${i + 1}`,
      type: POINT_TYPES[z.type] ? z.type : 'custom',
      title: cleanInline(z.title || meta.label).slice(0, 80),
      desc: cleanInline(z.desc).slice(0, 240),
      points: pts,
      symbol: String(z.symbol || meta.icon).slice(0, 8),
      color: String(z.color || meta.color).slice(0, 16),
      layer: 'custom',
      theater: z.theater === 'foe' ? 'foe' : 'own',
    };
  }).filter(Boolean);
}

function allocationsToMap(allocations) {
  const map = {};
  (Array.isArray(allocations) ? allocations : []).forEach((a) => {
    const kind = a?.kind === 'resource' ? 'resource' : a?.kind === 'military' ? 'military' : null;
    const key = String(a?.key || '').trim();
    const qty = Number(a?.qty);
    if (!kind || !key || !Number.isFinite(qty) || qty <= 0) return;
    map[`${kind}:${key}`] = String(qty);
  });
  return map;
}

/* ─────────── کامپوننت ─────────── */
const ScenarioStudio = forwardRef(function ScenarioStudio({
  visible = false,
  plan,
  country,
  attText,
  setAttText,
  defText,
  setDefText,
  commit = 50,
  setCommit,
  flash = () => {},
  onFinal,
  busy = false,
  deadline = null,
  now = null,
}, ref) {
  const side = plan?.side === 'def' ? 'def' : 'att';
  const matchId = plan?.id || '';
  // ⏱ قفل مهلت ثبت طرح (۳۰ دقیقه پس از شروع نبرد) — سرور هم همین را اعمال می‌کند
  const [tickNow, setTickNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline) return undefined;
    const t = setInterval(() => setTickNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [deadline]);
  const deadlineMs = deadline ? new Date(deadline).getTime() : 0;
  const clockNow = Number.isFinite(Number(now)) && Number(now) > 0 ? Math.max(Number(now), tickNow) : tickNow;
  const deadlinePassed = Boolean(deadlineMs && deadlineMs <= clockNow);
  const deadlineLeftMs = deadlineMs ? Math.max(0, deadlineMs - clockNow) : null;
  const localKey = `nexus-plan-draft:${matchId}:${side}:${country?.id || 'x'}`;

  const [theater, setTheater] = useState(side === 'att' ? 'foe' : 'own');
  const [opponent, setOpponent] = useState(null);
  const [geo, setGeo] = useState(null);
  const [iso, setIso] = useState('');
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState('');

  const [markers, setMarkers] = useState([]);
  const [zones, setZones] = useState([]);
  const [tool, setTool] = useState('select');
  const [newType, setNewType] = useState('custom');
  const [zoneType, setZoneType] = useState('satisfaction_zone');
  const [selectedId, setSelectedId] = useState(null);
  const [draftZone, setDraftZone] = useState([]);
  const [focus, setFocus] = useState(null);
  const [cursor, setCursor] = useState(null);

  const [inventory, setInventory] = useState({ military: [], resources: [], fromDb: false });
  const [invLoading, setInvLoading] = useState(false);
  const [invError, setInvError] = useState('');
  const [allocMap, setAllocMap] = useState({});
  const [invQuery, setInvQuery] = useState('');
  const [serverCheck, setServerCheck] = useState({ status: 'idle', ok: null, error: '', missing: false });
  const [showPreview, setShowPreview] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [mobilePanel, setMobilePanel] = useState('text');
  const [hydrated, setHydrated] = useState(false);
  const [note, setNote] = useState('');
  // 📘 آموزش گام‌به‌گام حمله/دفاع روی نقشه — بار اول باز است و بستنش به‌خاطر سپرده می‌شود
  const [showGuide, setShowGuide] = useState(() => {
    try { return localStorage.getItem('nexus-studio-guide-closed') !== '1'; } catch { return true; }
  });
  const [guideTab, setGuideTab] = useState(side === 'att' ? 'attack' : 'defense');
  const toggleGuide = () => {
    setShowGuide((v) => {
      const next = !v;
      try { localStorage.setItem('nexus-studio-guide-closed', next ? '0' : '1'); } catch { /* ignore */ }
      return next;
    });
  };

  const editRef = useRef(null);
  const latestRef = useRef({});
  latestRef.current = { attText, defText, markers, zones, allocMap, inventory, tool, newType, zoneType, selectedId, side, commit, note, matchId };

  /* ── دریافت طرف مقابل و کشور خودی از دیتابیس (برای نقشهٔ صحنهٔ نبرد) ── */
  useEffect(() => {
    let cancelled = false;
    if (!matchId) return undefined;
    (async () => {
      try {
        const { data: m } = await supabase.from('war_matches').select('*').eq('id', matchId).maybeSingle();
        if (cancelled || !m) return;
        const foeId = side === 'att' ? m.defender_country : m.attacker_country;
        if (!foeId) return;
        const { data: foe } = await supabase.from('player_countries').select('*').eq('id', foeId).maybeSingle();
        if (!cancelled && foe) setOpponent(foe);
      } catch { /* بی‌صدا: نقشهٔ کشور خودی می‌ماند */ }
    })();
    return () => { cancelled = true; };
  }, [matchId, side]);

  /* ── بارگذاری GeoJSON کشور انتخاب‌شده ── */
  const theaterCountry = theater === 'foe' ? opponent : country;
  useEffect(() => {
    let cancelled = false;
    if (!visible) return undefined;
    if (!theaterCountry) {
      setGeo(null); setIso(''); setGeoError(''); setGeoLoading(theater === 'foe');
      return undefined;
    }
    setGeoLoading(true); setGeoError('');
    loadCountryGeo(theaterCountry)
      .then(({ iso: code, geo: fc }) => {
        if (cancelled) return;
        setIso(code || ''); setGeo(fc); setGeoLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        setGeoError(e?.message || 'بارگذاری مرز کشور ناموفق بود'); setGeoLoading(false); setGeo(null);
      });
    return () => { cancelled = true; };
  }, [visible, theater, theaterCountry?.id, theaterCountry?.name_en, theaterCountry?.country_key]);

  /* ── بارگذاری موجودی واقعی از دیتابیس ── */
  const loadInventory = useCallback(async () => {
    if (!country?.id) return;
    setInvLoading(true); setInvError('');
    try {
      const [milRes, pcRes] = await Promise.all([
        supabase.from('military_inventory').select('*').eq('country_id', country.id),
        supabase.from('player_countries').select('resources').eq('id', country.id).maybeSingle(),
      ]);
      if (milRes.error) throw milRes.error;
      const milMap = new Map();
      (milRes.data || []).forEach((r) => {
        const key = String(r.item_key || r.key || r.name || '').trim();
        if (!key) return;
        const qty = Number(r.qty) || 0;
        const prev = milMap.get(key);
        if (prev) {
          prev.rawQty += qty;
          prev.qty = Math.floor(prev.rawQty);
          prev.power = Math.max(prev.power, Number(r.power) || 0);
        } else {
          milMap.set(key, {
            key, name: String(r.name || key), power: Number(r.power) || 0,
            rawQty: qty, qty: Math.floor(qty), icon: '🛡️',
          });
        }
      });
      const resObj = (pcRes.data && pcRes.data.resources) || country.resources || {};
      const resourceKeys = Array.from(new Set([...Object.keys(RESOURCES), ...Object.keys(resObj || {})]));
      const resources = resourceKeys.map((key) => ({
        key,
        label: RESOURCES[key]?.label || key,
        icon: RESOURCES[key]?.icon || '📦',
        qty: round2(Number(resObj?.[key]) || 0),
      })).filter((r) => r.qty > 0 || RESOURCES[r.key]);
      setInventory({ military: Array.from(milMap.values()), resources, fromDb: !milRes.error });
    } catch (e) {
      setInvError(e?.message || 'خطا در خواندن موجودی');
      setInventory({ military: [], resources: [], fromDb: false });
    } finally {
      setInvLoading(false);
    }
  }, [country?.id]);

  useEffect(() => { if (visible) loadInventory(); }, [visible, loadInventory]);

  /* ── بازیابی پیش‌نویس از دیتابیس یا حافظهٔ محلی (یک‌بار در هر نبرد) ── */
  const restoreRef = useRef(false);
  useEffect(() => {
    if (restoreRef.current || !matchId) return undefined;
    restoreRef.current = true;
    let cancelled = false;
    (async () => {
      let draft = null;
      let alreadySubmitted = false;
      try {
        const { data, error } = await supabase.from('war_scenario_plans')
          .select('*').eq('match_id', matchId).eq('side', side).maybeSingle();
        if (!error && data) {
          if (data.status === 'submitted') alreadySubmitted = true;
          else draft = {
            markers: data.markers, zones: data.zones, allocations: data.allocations,
            attText: data.att_text, defText: data.def_text, commitPct: data.commit_pct, note: data.note,
          };
        }
      } catch { /* جدول موجود نیست → fallback محلی */ }
      if (cancelled) return;
      if (alreadySubmitted) { setHydrated(true); return; }
      if (!draft) {
        try {
          const raw = localStorage.getItem(localKey);
          draft = raw ? JSON.parse(raw) : null;
        } catch { draft = null; }
      }
      if (cancelled) return;
      if (draft && typeof draft === 'object') {
        const ms = normalizeRestoredMarkers(draft.markers);
        const zs = normalizeRestoredZones(draft.zones);
        if (ms.length) setMarkers(ms);
        if (zs.length) setZones(zs);
        if (Array.isArray(draft.allocations) && draft.allocations.length) setAllocMap(allocationsToMap(draft.allocations));
        else if (draft.allocMap && typeof draft.allocMap === 'object') setAllocMap(draft.allocMap);
        if (typeof draft.attText === 'string') setAttText(draft.attText.slice(0, 4000));
        if (typeof draft.defText === 'string') setDefText(draft.defText.slice(0, 4000));
        if (draft.commitPct != null && Number.isFinite(Number(draft.commitPct)) && setCommit) {
          setCommit(Math.max(0, Math.min(100, Number(draft.commitPct))));
        }
        if (typeof draft.note === 'string') setNote(draft.note);
      }
      setHydrated(true);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId, side, localKey]);

  /* ── پشتیبان محلی خودکار (پس از بازیابی) ── */
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(localKey, JSON.stringify({
        markers, zones, allocMap, attText, defText, commitPct: commit, note, updatedAt: Date.now(),
      }));
    } catch { /* ignore */ }
  }, [hydrated, localKey, markers, zones, allocMap, attText, defText, commit, note]);

  /* ── ساخت لیست تخصیص‌ها و اعتبارسنجی کلاینت ── */
  const allocList = useMemo(() => {
    const out = [];
    inventory.military.forEach((it) => {
      const qty = Math.floor(Number(allocMap[`military:${it.key}`]) || 0);
      if (qty > 0) out.push({ kind: 'military', key: it.key, name: it.name, qty });
    });
    inventory.resources.forEach((it) => {
      const qty = round2(Number(allocMap[`resource:${it.key}`]) || 0);
      if (qty > 0) out.push({ kind: 'resource', key: it.key, name: it.label, qty });
    });
    return out;
  }, [allocMap, inventory]);

  const validation = useMemo(() => {
    const rows = [];
    const errors = [];
    const push = (kind, key, name, available, rawAlloc, integer) => {
      let allocated = Number(rawAlloc) || 0;
      if (allocated < 0) { errors.push({ kind, key, message: `تخصیص ${name} نمی‌تواند منفی باشد` }); allocated = 0; }
      if (integer && allocated > 0 && !Number.isInteger(allocated)) {
        errors.push({ kind, key, message: `تعداد ${name} باید عدد صحیح باشد` });
        allocated = Math.floor(allocated);
      }
      if (allocated > available + 1e-9) {
        errors.push({ kind, key, message: `موجودی ${name} کافی نیست (موجود ${fmtNum(available)} — تخصیص ${fmtNum(allocated)})` });
      }
      const remaining = Math.max(0, round2(available - allocated));
      rows.push({ kind, key, name, available: round2(available), allocated: round2(allocated), remaining, ok: allocated <= available + 1e-9 });
    };
    const seenMil = new Set();
    inventory.military.forEach((it) => {
      seenMil.add(it.key);
      push('military', it.key, it.name, Math.floor(Number(it.qty) || 0), allocMap[`military:${it.key}`], true);
    });
    const seenRes = new Set();
    inventory.resources.forEach((it) => {
      seenRes.add(it.key);
      push('resource', it.key, it.label, round2(Number(it.qty) || 0), allocMap[`resource:${it.key}`], false);
    });
    // تخصیص‌های یتیم (قلمی که دیگر در موجودی نیست) خطا هستند
    Object.entries(allocMap).forEach(([k, v]) => {
      const qty = Number(v) || 0;
      if (qty <= 0) return;
      const [kind, ...rest] = k.split(':');
      const key = rest.join(':');
      if (kind === 'military' && !seenMil.has(key)) errors.push({ kind, key, message: `قلم «${key}» در زرادخانهٔ فعلی موجود نیست` });
      if (kind === 'resource' && !seenRes.has(key)) errors.push({ kind, key, message: `منبع «${key}» در موجودی فعلی موجود نیست` });
    });
    return { ok: errors.length === 0, errors, rows };
  }, [allocMap, inventory]);

  const allocKey = useMemo(() => JSON.stringify(allocList), [allocList]);

  /* ── اعتبارسنجی سرور (debounce) ── */
  useEffect(() => {
    if (!visible || !matchId) return undefined;
    if (!allocList.length) {
      setServerCheck({ status: 'idle', ok: null, error: '', missing: false });
      return undefined;
    }
    let cancelled = false;
    setServerCheck((s) => ({ ...s, status: 'checking' }));
    const t = setTimeout(async () => {
      try {
        const { data, error } = await supabase.rpc('war_plan_validate', {
          p_match: matchId, p_side: side, p_allocations: allocList,
        });
        if (cancelled) return;
        if (error) {
          setServerCheck({ status: 'done', ok: null, missing: isMissingFn(error), error: error.message || 'خطای سرور', items: [] });
          return;
        }
        if (data && data.ok === true && Array.isArray(data.items)) {
          setServerCheck({ status: 'done', ok: true, missing: false, error: '', items: data.items });
        } else if (data && data.ok === true) {
          // تابع در دسترس نیست (محیط قدیمی/آزمایشی) → اعتبارسنجی کلاینت مبنا است
          setServerCheck({ status: 'done', ok: null, missing: true, error: '', items: [] });
        } else {
          setServerCheck({ status: 'done', ok: false, missing: false, error: data?.error || 'اعتبارسنجی موجودی ناموفق است', items: data?.items || [] });
        }
      } catch (e) {
        if (!cancelled) setServerCheck({ status: 'done', ok: null, missing: true, error: e?.message || '', items: [] });
      }
    }, 550);
    return () => { cancelled = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, matchId, side, allocKey]);

  /* ── آیتم انتخاب‌شده ── */
  const selectedMarker = useMemo(() => markers.find((m) => m.id === selectedId) || null, [markers, selectedId]);
  const selectedZone = useMemo(() => zones.find((z) => z.id === selectedId) || null, [zones, selectedId]);
  const selectedKind = selectedMarker ? 'marker' : selectedZone ? 'zone' : null;
  const selected = selectedMarker || selectedZone || null;

  /* ── ویرایش آیتم + همگام‌سازی خط ارجاع در متن ── */
  const applyPatch = useCallback((item, kind, patch) => {
    const nextItem = { ...item, ...patch };
    if (kind === 'marker') setMarkers((prev) => prev.map((m) => (m.id === item.id ? nextItem : m)));
    else setZones((prev) => prev.map((z) => (z.id === item.id ? nextItem : z)));
    const line = itemLine(nextItem, kind);
    setAttText((t) => replaceLineIfPresent(t, item.ref, line));
    setDefText((t) => replaceLineIfPresent(t, item.ref, line));
  }, [setAttText, setDefText]);

  const insertRef = useCallback((setter) => {
    if (!selected) return;
    const line = itemLine(selected, selectedKind);
    setter((t) => upsertLine(t, selected.ref, line));
    flash(`✅ ارجاع #${selected.ref} در متن درج شد`);
  }, [selected, selectedKind, flash]);

  const removeItem = useCallback((item, kind) => {
    if (!item) return;
    if (kind === 'marker') setMarkers((prev) => prev.filter((m) => m.id !== item.id));
    else setZones((prev) => prev.filter((z) => z.id !== item.id));
    setAttText((t) => stripLinesFor(t, item.ref));
    setDefText((t) => stripLinesFor(t, item.ref));
    setSelectedId((cur) => (cur === item.id ? null : cur));
    flash(`🗑 #${item.ref} حذف شد و ارجاع‌های متنی آن پاک شدند`);
  }, [flash, setAttText, setDefText]);

  /* ── انتخاب از روی نقشه یا متن ── */
  const selectByRef = useCallback((ref) => {
    const m = markers.find((x) => x.ref === ref);
    const z = !m ? zones.find((x) => x.ref === ref) : null;
    const found = m || z;
    if (!found) return false;
    setSelectedId(found.id);
    if (found.theater && found.theater !== theater) { setDraftZone([]); setTool('select'); setTheater(found.theater); }
    if (m) setFocus({ lat: m.lat, lng: m.lng, zoom: 7, ts: Date.now() });
    if (z) { const c = zoneCenter(z); setFocus({ lat: c.lat, lng: c.lng, zoom: 6, ts: Date.now() }); }
    return true;
  }, [markers, zones, theater]);

  const syncFromText = useCallback((el) => {
    if (!el) return;
    const ref = refUnderCaret(el.value, el.selectionStart);
    if (!ref) return;
    const target = markers.find((x) => x.ref === ref) || zones.find((x) => x.ref === ref);
    if (!target) return;
    if (selectedId !== target.id) setSelectedId(target.id);
    if (target.theater && target.theater !== theater) { setDraftZone([]); setTool('select'); setTheater(target.theater); }
  }, [markers, zones, selectedId, theater]);

  /* ── تعامل با نقشه ── */
  const handleSelectLayer = useCallback((item) => {
    if (!item?.id) return;
    if (item.id === '__draft') return;
    setSelectedId(item.id);
  }, []);

  const handleMapClick = useCallback(({ lat, lng }) => {
    const la = round5(lat); const ln = round5(lng);
    setCursor({ lat: la, lng: ln });
    const curTool = latestRef.current.tool;
    if (curTool === 'marker') {
      if (markers.length >= MAX_MARKERS) { flash(`⚠️ حداکثر ${toFa(MAX_MARKERS)} نشانه در هر طرح`); return; }
      const type = MARKER_TYPES.includes(latestRef.current.newType) ? latestRef.current.newType : 'custom';
      const meta = POINT_TYPES[type] || POINT_TYPES.custom;
      const refCode = nextRef(markers, 'N');
      const item = {
        id: `m-${Date.now()}-${refCode}`, ref: refCode, type,
        title: `${meta.label} ${faNumSafe(refCode.slice(1))}`, desc: '',
        lat: la, lng: ln, symbol: meta.icon, color: meta.color, layer: 'custom', theater,
      };
      setMarkers((prev) => [...prev, item]);
      setSelectedId(item.id);
      setTool('select');
      setMobilePanel('text');
      flash(`📍 نشانهٔ #${refCode} ثبت شد؛ عنوان و توضیحش را بنویس`);
      return;
    }
    if (curTool === 'zone') {
      if (draftZone.length >= MAX_ZONE_POINTS) { flash(`⚠️ حداکثر ${toFa(MAX_ZONE_POINTS)} رأس برای هر محدوده`); return; }
      setDraftZone((prev) => [...prev, [la, ln]]);
      return;
    }
    setSelectedId(null);
  }, [markers, draftZone.length, theater, flash]);

  const finishZone = useCallback(() => {
    if (draftZone.length < 3) return flash('⚠️ محدوده حداقل به ۳ رأس نیاز دارد');
    if (zones.length >= MAX_ZONES) { setDraftZone([]); setTool('select'); return flash(`⚠️ حداکثر ${toFa(MAX_ZONES)} محدوده در هر طرح`); }
    const type = ZONE_TYPES.includes(latestRef.current.zoneType) ? latestRef.current.zoneType : 'custom';
    const meta = POINT_TYPES[type] || POINT_TYPES.custom;
    const refCode = nextRef(zones, 'Z');
    const item = {
      id: `z-${Date.now()}-${refCode}`, ref: refCode, type,
      title: `${meta.label} ${faNumSafe(refCode.slice(1))}`, desc: '',
      points: draftZone.map((p) => [round5(p[0]), round5(p[1])]),
      symbol: meta.icon, color: meta.color, layer: 'custom', theater,
    };
    setZones((prev) => [...prev, item]);
    setDraftZone([]); setTool('select'); setSelectedId(item.id); setMobilePanel('text');
    flash(`⬠ محدودهٔ #${refCode} ثبت شد`);
  }, [draftZone, zones.length, theater, flash]);

  const switchTheater = useCallback((next) => {
    if (next === theater) return;
    setTheater(next);
    setDraftZone([]); setTool('select');
  }, [theater]);

  /* ── تخصیص خودکار ── */
  const autoAllocate = useCallback((pct) => {
    const next = {};
    inventory.military.forEach((it) => {
      const q = Math.floor((Number(it.qty) || 0) * pct / 100);
      if (q > 0) next[`military:${it.key}`] = String(q);
    });
    inventory.resources.forEach((it) => {
      const q = round2((Number(it.qty) || 0) * pct / 100);
      if (q > 0) next[`resource:${it.key}`] = String(q);
    });
    setAllocMap(next);
    flash(`🎯 ${toFa(pct)}٪ از موجودی برای طرح تخصیص داده شد`);
  }, [inventory, flash]);

  const setAlloc = useCallback((kind, key, value) => {
    const k = `${kind}:${key}`;
    setAllocMap((prev) => {
      const next = { ...prev };
      if (value === '' || value === null) delete next[k];
      else next[k] = String(value);
      return next;
    });
  }, []);

  /* ── ساخت payload طرح ── */
  const buildPayload = useCallback((status = 'draft') => {
    const cur = latestRef.current;
    const rows = validation.rows;
    const errors = validation.errors;
    const serverOk = serverCheck.ok;
    const ok = validation.ok && serverOk !== false;
    return {
      status,
      side,
      attText: String(cur.attText || '').slice(0, 4000),
      defText: String(cur.defText || '').slice(0, 4000),
      commitPct: Math.max(0, Math.min(100, Math.round(Number(cur.commit) || 0))),
      markers: cur.markers.slice(0, MAX_MARKERS).map((m) => ({
        ref: m.ref, type: m.type, title: m.title, desc: m.desc,
        lat: m.lat, lng: m.lng, symbol: m.symbol, color: m.color, theater: m.theater,
      })),
      zones: cur.zones.slice(0, MAX_ZONES).map((z) => ({
        ref: z.ref, type: z.type, title: z.title, desc: z.desc,
        points: z.points, symbol: z.symbol, color: z.color, theater: z.theater,
      })),
      allocations: allocList.map((a) => ({ kind: a.kind, key: a.key, name: a.name, qty: a.qty })),
      preview: {
        items: rows.filter((r) => r.allocated > 0 || r.available > 0).slice(0, 80).map((r) => ({
          kind: r.kind, key: r.key, name: r.name, available: r.available, allocated: r.allocated, remaining: r.remaining,
        })),
        errors: errors.map((e) => e.message).slice(0, 12),
        markerCount: cur.markers.length, zoneCount: cur.zones.length,
        synergy: 'برد: ۱۰٪ فرسایش تخصیص‌ها — باخت: از دست رفتن ۱۰۰٪ تخصیص‌ها — مساوی: ۵۰٪',
        generatedAt: new Date().toISOString(),
      },
      note: String(cur.note || '').slice(0, 600),
      validation: { ok, clientOk: validation.ok, serverOk, errors: errors.map((e) => e.message).slice(0, 8) },
    };
  }, [allocList, validation, serverCheck.ok, side]);

  /* ── API امپریتیو برای والد (همگام‌سازی متن و دریافت payload) ── */
  useImperativeHandle(ref, () => ({
    syncFromText,
    getPayload: (status = 'submitted') => buildPayload(status),
    selectByRef,
    focusMap: () => { try { window.dispatchEvent(new Event('resize')); } catch { /* ignore */ } },
  }), [syncFromText, buildPayload, selectByRef]);

  /* ── ذخیرهٔ پیش‌نویس ── */
  const saveDraft = useCallback(async () => {
    if (savingDraft) return;
    setSavingDraft(true);
    const payload = buildPayload('draft');
    try { localStorage.setItem(localKey, JSON.stringify({ markers, zones, allocMap, attText, defText, commitPct: commit, note, updatedAt: Date.now() })); } catch { /* ignore */ }
    try {
      const { data, error } = await supabase.rpc('war_plan_save', { p_match: matchId, p_side: side, p_payload: payload });
      if (error) {
        if (isMissingFn(error)) flash('💾 پیش‌نویس موقتاً در همین مرورگر ذخیره شد (مهاجرت ۱۳ اجرا نشده)');
        else flash('❌ خطای ذخیرهٔ پیش‌نویس: ' + (error.message || 'نامشخص'));
      } else if (data && data.ok === false) {
        flash('❌ ' + (data.error || 'ذخیرهٔ پیش‌نویس ناموفق بود'));
      } else {
        const when = new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
        flash(`💾 پیش‌نویس در دیتابیس ذخیره شد (${when}) — هیچ منبعی مصرف نشد`);
      }
    } catch (e) {
      flash('💾 پیش‌نویس در همین مرورگر ذخیره شد');
    } finally {
      setSavingDraft(false);
    }
  }, [savingDraft, buildPayload, localKey, markers, zones, allocMap, attText, defText, commit, note, matchId, side, flash]);

  const clientOk = validation.ok;
  const effectiveOk = clientOk && serverCheck.ok !== false;
  const activeTheaterCountry = theater === 'foe' ? opponent : country;
  const ownLabel = `${country?.flag || '🏳️'} ${country?.name_fa || country?.name_en || 'کشور خودی'}`;
  const foeLabel = `${opponent?.flag || '🏴'} ${opponent?.name_fa || opponent?.name_en || 'کشور حریف'}`;

  /* ── نقشه: نشانه‌ها/محدوده‌ها (فقط صحنهٔ فعلی؛ انتخاب ارجاع در صحنهٔ دیگر خودکار نقشه را عوض می‌کند) ── */
  const mapMarkers = useMemo(() => markers.filter((m) => (m.theater || 'own') === theater).map((m) => ({
    id: m.id, layer: 'custom', type: m.type, title: m.title || 'نشانه', desc: m.desc || '',
    meta: `#${m.ref} • ${Number(m.lat).toFixed(3)}, ${Number(m.lng).toFixed(3)}`,
    lat: m.lat, lng: m.lng, symbol: m.symbol, color: m.color,
  })), [markers, theater]);

  const mapZones = useMemo(() => {
    const list = zones.filter((z) => (z.theater || 'own') === theater).map((z) => ({
      id: z.id, layer: 'custom', type: z.type, title: z.title || 'محدوده',
      desc: z.desc || '', points: z.points, color: z.color, label: `#${z.ref} ${z.title || ''}`.trim(),
    }));
    if (tool === 'zone' && draftZone.length) {
      list.push({
        id: '__draft', layer: 'custom', type: 'custom', draft: true,
        title: 'محدودهٔ در حال ترسیم', desc: `${draftZone.length} رأس — برای پایان «ثبت محدوده» را بزن`,
        points: draftZone, color: '#fbbf24', label: draftZone.length >= 3 ? `${draftZone.length} رأس` : '',
      });
    }
    return list;
  }, [zones, theater, tool, draftZone]);

  /* ── فیلتر موجودی ── */
  const filteredMil = useMemo(() => {
    const q = invQuery.trim().toLowerCase();
    return inventory.military.filter((it) => !q || it.name.toLowerCase().includes(q) || it.key.toLowerCase().includes(q));
  }, [inventory.military, invQuery]);

  /* ── متن‌های متصل ── */
  const attRefs = useMemo(() => refsInText(attText), [attText]);
  const defRefs = useMemo(() => refsInText(defText), [defText]);
  const refTitle = useCallback((ref) => {
    const m = markers.find((x) => x.ref === ref); if (m) return m.title || 'نشانه';
    const z = zones.find((x) => x.ref === ref); if (z) return z.title || 'محدوده';
    return 'حذف‌شده';
  }, [markers, zones]);
  const refKind = useCallback((ref) => (ref.startsWith('Z') ? 'محدوده' : 'نشانه'), []);

  if (!visible) return null;

  return (
    <div className="nx-studio mt-4 space-y-3" dir="rtl">
      <style>{`
        .nx-studio input[type="range"] { accent-color:#f59e0b; }
        .nx-studio .nx-inp { background:rgba(0,0,0,.42); border:1px solid rgba(255,255,255,.1); border-radius:6px; color:#f8fafc; font-size:11px; padding:6px 8px; outline:none; width:100%; }
        .nx-studio .nx-inp:focus { border-color:rgba(251,191,36,.55); }
        .nx-studio .nx-btn { border-radius:8px; border:1px solid rgba(255,255,255,.12); padding:6px 10px; font-size:10px; font-weight:800; color:#cbd5e1; background:rgba(255,255,255,.03); transition:all .15s; display:inline-flex; align-items:center; gap:5px; justify-content:center; }
        .nx-studio .nx-btn:hover { border-color:rgba(251,191,36,.45); color:#fef3c7; }
        .nx-studio .nx-btn:disabled { opacity:.45; cursor:not-allowed; }
        .nx-studio .nx-btn.on { border-color:rgba(251,191,36,.65); background:rgba(251,191,36,.16); color:#fde68a; box-shadow:0 0 14px rgba(251,191,36,.18); }
        .nx-studio .nx-card { border:1px solid rgba(255,255,255,.1); background:rgba(8,12,10,.82); border-radius:10px; }
        .nx-studio .nx-seg { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:4px; }
      `}</style>

      {/* ── هدر میز ── */}
      <div className={cn('flex flex-wrap items-center justify-between gap-2 border border-amber-400/30 bg-amber-400/[0.06] px-3 py-2.5', CLIP_SM)}>
        <div className="flex flex-wrap items-center gap-2 text-[10px] font-black text-amber-200">
          <Wand2 size={13} className="text-amber-300" />
          میز طراحی سناریو
          <span className="rounded-md border border-red-400/30 bg-red-400/10 px-2 py-0.5 text-[9px] text-red-200">
            {side === 'att' ? '🔴 طرف مهاجم' : '🔵 طرف مدافع'}
          </span>
          <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[9px] text-slate-300">
            {toFa(markers.length)} نشانه • {toFa(zones.length)} محدوده • {toFa(allocList.length)} تخصیص
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={saveDraft} disabled={savingDraft} className="nx-btn border-cyan-400/40 !text-cyan-200">
            <Save size={11} /> {savingDraft ? 'در حال ذخیره…' : 'ذخیرهٔ پیش‌نویس'}
          </button>
          <button type="button" onClick={() => setShowPreview((v) => !v)} className={cn('nx-btn', showPreview && 'on')}>
            <Eye size={11} /> پیش‌نمایش
          </button>
        </div>
      </div>

      {/* ── 📘 آموزش حمله و دفاع روی نقشه ── */}
      <div className="nx-card overflow-hidden border-amber-400/25">
        <button
          type="button"
          onClick={toggleGuide}
          aria-expanded={showGuide}
          className="flex w-full flex-wrap items-center justify-between gap-2 bg-amber-400/[0.06] px-3 py-2 text-right transition hover:bg-amber-400/[0.1]"
        >
          <span className="flex min-w-0 flex-wrap items-center gap-2 text-[10px] font-black text-amber-200">
            <BookOpen size={13} className="shrink-0 text-amber-300" />
            آموزش حمله و دفاع روی نقشه
            <span className="text-[9px] font-normal text-amber-100/70">— راهنمای گام‌به‌گام برای نبرد تن‌به‌تن و جنگ سریع</span>
          </span>
          <span className="nx-btn !px-2 !py-1 !text-[9px]">
            {showGuide ? <><ChevronUp size={11} /> بستن آموزش</> : <><ChevronDown size={11} /> باز کردن آموزش</>}
          </span>
        </button>
        {showGuide && (
          <div className="space-y-2.5 p-3">
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => setGuideTab('attack')} className={cn('nx-btn', guideTab === 'attack' && 'on')}>
                <Swords size={11} /> آموزش حمله
              </button>
              <button type="button" onClick={() => setGuideTab('defense')} className={cn('nx-btn', guideTab === 'defense' && 'on')}>
                <Shield size={11} /> آموزش دفاع
              </button>
            </div>
            <p className="rounded-md border border-white/10 bg-black/25 px-2.5 py-1.5 text-[9px] leading-4 text-slate-300">
              {guideTab === 'attack'
                ? 'هدف: با نقشه مشخص کن از کدام محورها و روی چه نقاطی حمله می‌کنی، چه تجهیزاتی می‌فرستی و چرا. ۷ قدم ساده:'
                : 'هدف: با نقشه مشخص کن کدام مناطق و تأسیسات را پدافند می‌کنی، چه تجهیزاتی برای دفاع می‌گذاری و چرا. ۷ قدم ساده:'}
            </p>
            <ol className="grid gap-1.5 md:grid-cols-2">
              {(GUIDE_STEPS[guideTab] || GUIDE_STEPS.attack).map((s, i) => (
                <li key={i} className={cn('flex items-start gap-2 rounded-lg border p-2', guideTab === 'attack' ? 'border-red-400/20 bg-red-400/[0.04]' : 'border-cyan-400/20 bg-cyan-400/[0.04]')}>
                  <span className={cn('grid h-5 w-5 shrink-0 place-items-center rounded-full text-[9px] font-black', guideTab === 'attack' ? 'bg-red-400/20 text-red-200' : 'bg-cyan-400/20 text-cyan-200')}>
                    {toFa(i + 1)}
                  </span>
                  <span className="min-w-0 text-[9px] leading-4 text-slate-300">
                    <b className={cn('block text-[10px]', guideTab === 'attack' ? 'text-red-200' : 'text-cyan-200')}>{s.t}</b>
                    {s.d}
                  </span>
                </li>
              ))}
            </ol>
            <p className="text-[8px] leading-4 text-slate-400">
              💡 نکته: در موبایل، دکمه‌های کشویی پایین نقشه («متن سناریو» / «موجودی» / «پیش‌نمایش») بخش‌های میز را باز و بسته می‌کنند. برای بستن این آموزش روی «بستن آموزش» بزن؛ دیگر خودکار باز نمی‌شود.
            </p>
          </div>
        )}
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_330px]">
        {/* ── بخش ۱: نقشهٔ تعاملی ── */}
        <div className="min-w-0 space-y-2.5">
          {/* نوار ابزار نقشه */}
          <div className="nx-card flex flex-wrap items-center gap-1.5 p-2">
            <button type="button" onClick={() => { setTool('select'); setDraftZone([]); }} className={cn('nx-btn', tool === 'select' && 'on')}>
              <Navigation size={11} /> انتخاب
            </button>
            <button type="button" onClick={() => { setTool('marker'); setDraftZone([]); }} className={cn('nx-btn', tool === 'marker' && 'on')}>
              <MapPin size={11} /> نشانه‌گذاری
            </button>
            <button type="button" onClick={() => { setTool('zone'); setDraftZone([]); }} className={cn('nx-btn', tool === 'zone' && 'on')}>
              <Pentagon size={11} /> محدوده
            </button>
            {tool === 'marker' && (
              <select value={newType} onChange={(e) => setNewType(e.target.value)} className="nx-inp !w-auto !py-1">
                {MARKER_TYPES.map((t) => (
                  <option key={t} value={t}>{POINT_TYPES[t]?.icon} {POINT_TYPES[t]?.label || t}</option>
                ))}
              </select>
            )}
            {tool === 'zone' && (
              <select value={zoneType} onChange={(e) => setZoneType(e.target.value)} className="nx-inp !w-auto !py-1">
                {ZONE_TYPES.map((t) => (
                  <option key={t} value={t}>{POINT_TYPES[t]?.icon} {POINT_TYPES[t]?.label || t}</option>
                ))}
              </select>
            )}
            <span className="mx-1 hidden h-5 w-px bg-white/10 sm:block" />
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => switchTheater('own')} className={cn('nx-btn !px-2', theater === 'own' && 'on')} title="نقشهٔ کشور خودی">
                🏳️ خودی
              </button>
              <button type="button" onClick={() => switchTheater('foe')} className={cn('nx-btn !px-2', theater === 'foe' && 'on')} title="نقشهٔ کشور حریف">
                🏴 حریف
              </button>
            </div>
            <span className="ml-auto hidden font-mono text-[9px] text-cyan-300 sm:inline">
              {cursor ? `${cursor.lat.toFixed(4)}, ${cursor.lng.toFixed(4)}` : 'روی نقشه کلیک کن'}
            </span>
          </div>

          {tool === 'marker' && (
            <p className="rounded-lg border border-amber-400/30 bg-amber-400/[0.07] px-3 py-2 text-[10px] leading-5 text-amber-100">
              🖱️ روی نقشه کلیک کن تا نشانهٔ جدید با نماد «{POINT_TYPES[newType]?.icon} {POINT_TYPES[newType]?.label}» ثبت شود؛ سپس عنوان، توضیح، نماد و رنگ را ویرایش کن.
            </p>
          )}
          {tool === 'zone' && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-400/[0.07] px-3 py-2 text-[10px] leading-5 text-cyan-100">
              <span>⬠ با کلیک روی نقشه رأس‌های محدوده را بگذار ({toFa(draftZone.length)} رأس):</span>
              <button type="button" onClick={finishZone} disabled={draftZone.length < 3} className="nx-btn border-emerald-400/40 !py-1 !text-emerald-200">
                <Check size={11} /> ثبت محدوده
              </button>
              <button type="button" onClick={() => setDraftZone((p) => p.slice(0, -1))} disabled={!draftZone.length} className="nx-btn !py-1">
                <Undo2 size={11} /> حذف آخرین رأس
              </button>
              <button type="button" onClick={() => { setDraftZone([]); setTool('select'); }} className="nx-btn !py-1">
                <X size={11} /> انصراف
              </button>
            </div>
          )}
          {tool === 'select' && (
            <p className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[10px] leading-5 text-slate-400">
              🗺️ روی نشانه‌ها یا محدوده‌ها کلیک کن تا انتخاب و ویرایش شوند. برای افزودن، «نشانه‌گذاری» یا «محدوده» را بزن.
            </p>
          )}

          {/* نقشه */}
          <div className="nx-card relative overflow-hidden p-1.5">
            {geoLoading && (
              <div className="grid h-[300px] place-items-center text-[11px] text-slate-400 lg:h-[420px]">
                <div className="text-center">
                  <div className="mx-auto mb-2 h-8 w-8 animate-spin rounded-full border-4 border-amber-400 border-t-transparent" />
                  {theater === 'foe' && !opponent ? 'در حال دریافت اطلاعات کشور حریف…' : `در حال بارگذاری نقشهٔ ${theater === 'foe' ? foeLabel : ownLabel}…`}
                </div>
              </div>
            )}
            {!geoLoading && !geoError && !geo && theater === 'foe' && (
              <div className="grid h-[260px] place-items-center px-4 text-center text-[10px] text-slate-400 lg:h-[420px]">
                <div>
                  <MapIcon size={22} className="mx-auto mb-2 text-amber-300/70" />
                  کشور حریف در این نبرد هنوز مشخص نیست؛ می‌توانی روی نقشهٔ کشور خودی طراحی کنی.
                </div>
              </div>
            )}
            {!geoLoading && geoError && (
              <div className="grid h-[260px] place-items-center px-4 text-center text-[11px] text-red-300 lg:h-[420px]">
                <div>
                  <AlertTriangle size={20} className="mx-auto mb-2" />
                  {geoError}
                  <p className="mt-1 text-[9px] text-slate-500">مرزهای واقعی Natural Earth از <span dir="ltr" className="font-mono">/geo/country/</span> بارگذاری می‌شوند.</p>
                </div>
              </div>
            )}
            {!geoLoading && !geoError && geo && (
              <CountryMap
                geo={geo}
                markers={mapMarkers}
                zones={mapZones}
                routes={EMPTY_ROUTES}
                layerVisibility={EMPTY_VIS}
                selectedId={selectedId}
                onSelect={handleSelectLayer}
                baseView="satellite"
                onMapClick={handleMapClick}
                draftZone={tool === 'zone' && draftZone.length ? draftZone : null}
                focus={focus}
                showAdmin1
                satisfaction={null}
                heightClass="h-[42vh] min-h-[290px] lg:h-[430px]"
              />
            )}
            <div className="pointer-events-none absolute left-2 top-2 z-[500] flex flex-wrap gap-1">
              <span className="rounded-md border border-amber-400/30 bg-black/65 px-2 py-0.5 text-[9px] font-bold text-amber-200 backdrop-blur">
                صحنه: {theater === 'foe' ? foeLabel : ownLabel}
              </span>
              {iso && <span className="rounded-md border border-white/10 bg-black/65 px-2 py-0.5 font-mono text-[9px] text-slate-300 backdrop-blur">{iso}</span>}
            </div>
            {tool !== 'select' && (
              <div className="pointer-events-none absolute bottom-2 left-1/2 z-[500] -translate-x-1/2 rounded-full border border-amber-400/50 bg-black/80 px-3 py-1 text-[9px] font-black text-amber-200 backdrop-blur">
                {tool === 'marker' ? '🖱️ حالت نشانه‌گذاری — روی نقشه کلیک کن' : '🖱️ حالت محدوده — رأس‌ها را روی نقشه بزن'}
              </div>
            )}
          </div>

          {/* ویرایشگر آیتم انتخاب‌شده */}
          {selected && (
            <div ref={editRef} className="nx-card space-y-2.5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-[10px] font-black text-amber-300">
                  {selectedKind === 'marker' ? <MapPin size={12} /> : <Pentagon size={12} />}
                  ویرایش {selectedKind === 'marker' ? 'نشانه' : 'محدوده'}
                  <span className="rounded-md border border-amber-400/35 bg-amber-400/10 px-1.5 py-0.5 font-mono text-[9px] text-amber-100">#{selected.ref}</span>
                  <span className="text-[9px] font-normal text-slate-500">
                    صحنه: {selected.theater === 'foe' ? 'حریف' : 'خودی'}
                  </span>
                </p>
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => removeItem(selected, selectedKind)} className="nx-btn border-red-400/40 !text-red-300">
                    <Trash2 size={11} /> حذف
                  </button>
                  <button type="button" onClick={() => setSelectedId(null)} className="nx-btn !px-2" title="بستن ویرایشگر">
                    <X size={11} />
                  </button>
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[9px] font-bold text-slate-400">نوع / نماد تاکتیکی</span>
                  <select
                    value={selected.type}
                    onChange={(e) => {
                      const t = e.target.value;
                      const meta = POINT_TYPES[t] || POINT_TYPES.custom;
                      applyPatch(selected, selectedKind, { type: t, symbol: meta.icon, color: meta.color });
                    }}
                    className="nx-inp"
                  >
                    {(selectedKind === 'marker' ? MARKER_TYPES : ZONE_TYPES).map((t) => (
                      <option key={t} value={t}>{POINT_TYPES[t]?.icon} {POINT_TYPES[t]?.label || t}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[9px] font-bold text-slate-400">عنوان (در متن ارجاع هم به‌روز می‌شود)</span>
                  <input
                    value={selected.title}
                    onChange={(e) => applyPatch(selected, selectedKind, { title: e.target.value.slice(0, 80) })}
                    className="nx-inp"
                    placeholder="مثلاً محور پدافندی جنوب"
                  />
                </label>
              </div>

              <label className="block">
                <span className="mb-1 block text-[9px] font-bold text-slate-400">توضیح / مأموریت</span>
                <textarea
                  value={selected.desc}
                  onChange={(e) => applyPatch(selected, selectedKind, { desc: e.target.value.slice(0, 240) })}
                  rows={2}
                  className="nx-inp resize-none"
                  placeholder="هدف عملیاتی، نیروها، زمان‌بندی یا توضیح محدوده…"
                />
              </label>

              <div className="flex flex-wrap items-end gap-3">
                <label className="block">
                  <span className="mb-1 block text-[9px] font-bold text-slate-400">نماد (ایموجی)</span>
                  <input
                    value={selected.symbol}
                    onChange={(e) => applyPatch(selected, selectedKind, { symbol: e.target.value.slice(0, 8) })}
                    className="nx-inp !w-20 text-center"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[9px] font-bold text-slate-400">رنگ متمایز</span>
                  <input
                    type="color"
                    value={/^#[0-9a-f]{6}$/i.test(selected.color || '') ? selected.color : '#fbbf24'}
                    onChange={(e) => applyPatch(selected, selectedKind, { color: e.target.value })}
                    className="h-8 w-14 cursor-pointer rounded-md border border-white/10 bg-black/40 p-0.5"
                  />
                </label>
                <div className="flex flex-wrap gap-1">
                  {PALETTE.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => applyPatch(selected, selectedKind, { color: c })}
                      className={cn('h-5 w-5 rounded-full border-2 transition', selected.color === c ? 'scale-110 border-white' : 'border-black/40 opacity-80 hover:opacity-100')}
                      style={{ backgroundColor: c }}
                      title={c}
                    />
                  ))}
                </div>

                {selectedKind === 'marker' && (
                  <>
                    <label className="block w-24">
                      <span className="mb-1 block text-[9px] font-bold text-slate-400">عرض (Lat)</span>
                      <input
                        dir="ltr"
                        type="number"
                        step="0.0001"
                        value={selected.lat}
                        onChange={(e) => {
                          const v = numOrNull(e.target.value);
                          if (v != null) applyPatch(selected, 'marker', { lat: round5(v) });
                        }}
                        className="nx-inp font-mono"
                      />
                    </label>
                    <label className="block w-24">
                      <span className="mb-1 block text-[9px] font-bold text-slate-400">طول (Lng)</span>
                      <input
                        dir="ltr"
                        type="number"
                        step="0.0001"
                        value={selected.lng}
                        onChange={(e) => {
                          const v = numOrNull(e.target.value);
                          if (v != null) applyPatch(selected, 'marker', { lng: round5(v) });
                        }}
                        className="nx-inp font-mono"
                      />
                    </label>
                  </>
                )}
                {selectedKind === 'zone' && (
                  <div className="text-[9px] leading-4 text-slate-400">
                    <p>{toFa(selected.points.length)} رأس ثبت‌شده • مرکز: {zoneCenter(selected).lat.toFixed(3)}, {zoneCenter(selected).lng.toFixed(3)}</p>
                    <div className="mt-1 flex gap-1.5">
                      <button type="button" onClick={() => applyPatch(selected, 'zone', { points: selected.points.slice(0, -1) })} disabled={selected.points.length <= 3} className="nx-btn !py-0.5 !px-2">
                        <Undo2 size={10} /> حذف آخرین رأس
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* اتصال به متن */}
              <div className="rounded-lg border border-fuchsia-400/25 bg-fuchsia-400/[0.05] p-2.5">
                <p className="mb-1.5 text-[9px] font-black text-fuchsia-300">🔗 اتصال این {selectedKind === 'marker' ? 'نشانه' : 'محدوده'} به متن سناریو</p>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => insertRef(setAttText)} className="nx-btn border-red-400/40 !text-red-200">
                    <Swords size={11} /> {hasRefLine(attText, selected.ref) ? 'به‌روزرسانی ارجاع در متن حمله' : 'افزودن به متن حمله'}
                  </button>
                  <button type="button" onClick={() => insertRef(setDefText)} className="nx-btn border-cyan-400/40 !text-cyan-200">
                    <Shield size={11} /> {hasRefLine(defText, selected.ref) ? 'به‌روزرسانی ارجاع در متن دفاع' : 'افزودن به متن دفاع'}
                  </button>
                </div>
                <p className="mt-1.5 text-[8px] leading-4 text-slate-500">
                  با ویرایش عنوان/توضیح/مختصات، همان خط ارجاع در متن حمله یا دفاع هم خودکار به‌روز می‌شود. با کلیک روی <span dir="ltr" className="font-mono text-fuchsia-300">#N1</span> یا <span dir="ltr" className="font-mono text-fuchsia-300">#Z1</span> داخل متن، همین آیتم روی نقشه انتخاب می‌شود.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* ── بخش ۲: موجودی و تخصیص (ستون کنار در دسکتاپ / کشویی در موبایل) ── */}
        <div className={cn('min-w-0', mobilePanel === 'inventory' ? 'block' : 'hidden lg:block')}>
          <div className="nx-card space-y-2.5 p-3 lg:sticky lg:top-2">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[10px] font-black text-cyan-300">
                <Package size={12} /> موجودی تجهیزات و منابع
                {invLoading && <span className="h-3 w-3 animate-spin rounded-full border-2 border-cyan-300 border-t-transparent" />}
              </p>
              <button type="button" onClick={loadInventory} className="nx-btn !px-2 !py-1" title="به‌روزرسانی از دیتابیس">
                <RefreshCw size={10} />
              </button>
            </div>
            {invError && <p className="rounded-md border border-red-400/30 bg-red-400/10 px-2.5 py-1.5 text-[9px] text-red-200">⚠️ {invError}</p>}
            {!inventory.fromDb && !invLoading && (
              <p className="rounded-md border border-amber-400/25 bg-amber-400/[0.06] px-2.5 py-1.5 text-[9px] leading-4 text-amber-200">
                خواندن موجودی از دیتابیس ممکن نشد؛ مقادیر نمایش‌داده‌شده ممکن است ناقص باشند.
              </p>
            )}

            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => autoAllocate(Math.max(0, Math.min(100, Number(commit) || 50)))} className="nx-btn border-amber-400/40 !text-amber-200">
                <Wand2 size={11} /> تخصیص {toFa(Math.max(0, Math.min(100, Number(commit) || 50)))}٪ (تعهد)
              </button>
              <button type="button" onClick={() => autoAllocate(100)} className="nx-btn">تخصیص ۱۰۰٪</button>
              <button type="button" onClick={() => { setAllocMap({}); }} className="nx-btn">پاک‌سازی</button>
            </div>

            {/* خلاصهٔ تخصیص */}
            <div className="grid grid-cols-3 gap-1.5 text-center text-[9px]">
              <div className="rounded-md border border-white/10 bg-white/[0.03] px-1 py-1.5">
                <p className="text-slate-500">اقلام تخصیص‌یافته</p>
                <p className="mt-0.5 font-display text-sm font-black text-amber-200">{toFa(allocList.length)}</p>
              </div>
              <div className="rounded-md border border-white/10 bg-white/[0.03] px-1 py-1.5">
                <p className="text-slate-500">تجهیزات کل</p>
                <p className="mt-0.5 font-display text-sm font-black text-cyan-200">{toFa(inventory.military.reduce((s, it) => s + (Number(it.qty) || 0), 0))}</p>
              </div>
              <div className="rounded-md border border-white/10 bg-white/[0.03] px-1 py-1.5">
                <p className="text-slate-500">وضعیت اعتبار</p>
                <p className={cn('mt-0.5 font-display text-[11px] font-black', effectiveOk ? 'text-emerald-300' : 'text-red-300')}>
                  {!clientOk ? 'نامعتبر' : serverCheck.status === 'checking' ? 'بررسی…' : serverCheck.ok === false ? 'سرور: رد' : serverCheck.ok === true ? 'تأیید سرور' : 'تأیید کلاینت'}
                </p>
              </div>
            </div>

            {/* اعتبارسنجی */}
            {!clientOk && (
              <div className="space-y-1 rounded-lg border border-red-400/35 bg-red-400/[0.08] p-2">
                {validation.errors.slice(0, 4).map((e, i) => (
                  <p key={i} className="flex items-start gap-1.5 text-[9px] leading-4 text-red-200">
                    <AlertTriangle size={11} className="mt-0.5 shrink-0" /> {e.message}
                  </p>
                ))}
              </div>
            )}
            {serverCheck.ok === false && (
              <p className="flex items-start gap-1.5 rounded-lg border border-red-400/35 bg-red-400/[0.08] p-2 text-[9px] leading-4 text-red-200">
                <AlertTriangle size={11} className="mt-0.5 shrink-0" /> سرور: {serverCheck.error || 'اعتبارسنجی موجودی ناموفق است'}
              </p>
            )}
            {serverCheck.status === 'done' && serverCheck.ok === true && (
              <p className="flex items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-400/[0.07] px-2.5 py-1.5 text-[9px] font-bold text-emerald-200">
                <Check size={11} /> اعتبارسنجی قطعی سرور: موجودی کافی است
              </p>
            )}
            {serverCheck.missing && (
              <p className="rounded-lg border border-amber-400/25 bg-amber-400/[0.05] px-2.5 py-1.5 text-[8px] leading-4 text-amber-200/80">
                تابع اعتبارسنجی سرور در دسترس نیست (مهاجرت ۱۳ اجرا نشده)؛ اعتبارسنجی کلاینت اعمال می‌شود و سرور هنگام ثبت نهایی دوباره بررسی می‌کند.
              </p>
            )}

            <input
              value={invQuery}
              onChange={(e) => setInvQuery(e.target.value)}
              placeholder="جستجوی تجهیزات…"
              className="nx-inp"
            />

            {/* لیست تجهیزات */}
            <div className="max-h-[300px] space-y-1.5 overflow-y-auto pl-1">
              {!invLoading && !inventory.military.length && (
                <p className="rounded-md border border-white/10 bg-white/[0.02] px-2.5 py-2 text-[9px] text-slate-500">هیچ تجهیزاتی در زرادخانهٔ این کشور ثبت نشده است.</p>
              )}
              {filteredMil.map((it) => {
                const row = validation.rows.find((r) => r.kind === 'military' && r.key === it.key);
                const alloc = Number(allocMap[`military:${it.key}`]) || 0;
                const remaining = Math.max(0, (Number(it.qty) || 0) - alloc);
                const over = alloc > (Number(it.qty) || 0);
                return (
                  <div key={it.key} className={cn('rounded-lg border p-2', over ? 'border-red-400/45 bg-red-400/[0.06]' : 'border-white/10 bg-white/[0.025]')}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="min-w-0 truncate text-[10px] font-bold text-white">
                        {it.icon} {it.name} {it.power ? <span className="text-[8px] font-normal text-slate-500">• قدرت {toFa(it.power)}</span> : null}
                      </p>
                      <input
                        type="number"
                        min="0"
                        max={it.qty}
                        step="1"
                        value={allocMap[`military:${it.key}`] ?? ''}
                        onChange={(e) => setAlloc('military', it.key, e.target.value)}
                        placeholder="۰"
                        dir="ltr"
                        className="nx-inp !w-16 !py-1 text-center font-mono"
                      />
                    </div>
                    <div className="mt-1.5 grid grid-cols-3 gap-1 text-center text-[8px]">
                      <span className="rounded bg-black/30 px-1 py-0.5 text-slate-400">موجود: <b className="text-slate-200">{toFa(it.qty)}</b></span>
                      <span className="rounded bg-amber-400/10 px-1 py-0.5 text-amber-200">تخصیص: <b>{toFa(alloc || 0)}</b></span>
                      <span className={cn('rounded px-1 py-0.5', over ? 'bg-red-400/15 text-red-200' : 'bg-emerald-400/10 text-emerald-200')}>
                        باقی‌مانده: <b>{toFa(row ? row.remaining : remaining)}</b>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* منابع */}
            <p className="pt-1 text-[9px] font-black text-emerald-300">🌍 منابع کشور</p>
            <div className="max-h-[220px] space-y-1.5 overflow-y-auto pl-1">
              {inventory.resources.map((it) => {
                const row = validation.rows.find((r) => r.kind === 'resource' && r.key === it.key);
                const alloc = Number(allocMap[`resource:${it.key}`]) || 0;
                const over = alloc > (Number(it.qty) || 0) + 1e-9;
                return (
                  <div key={it.key} className={cn('rounded-lg border p-2', over ? 'border-red-400/45 bg-red-400/[0.06]' : 'border-white/10 bg-white/[0.025]')}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[10px] font-bold text-white">{it.icon} {it.label}</p>
                      <input
                        type="number"
                        min="0"
                        max={it.qty}
                        step="1"
                        value={allocMap[`resource:${it.key}`] ?? ''}
                        onChange={(e) => setAlloc('resource', it.key, e.target.value)}
                        placeholder="۰"
                        dir="ltr"
                        className="nx-inp !w-20 !py-1 text-center font-mono"
                      />
                    </div>
                    <div className="mt-1.5 grid grid-cols-3 gap-1 text-center text-[8px]">
                      <span className="rounded bg-black/30 px-1 py-0.5 text-slate-400">موجود: <b className="text-slate-200">{fmtNum(it.qty)}</b></span>
                      <span className="rounded bg-amber-400/10 px-1 py-0.5 text-amber-200">تخصیص: <b>{fmtNum(alloc || 0)}</b></span>
                      <span className={cn('rounded px-1 py-0.5', over ? 'bg-red-400/15 text-red-200' : 'bg-emerald-400/10 text-emerald-200')}>
                        باقی‌مانده: <b>{fmtNum(row ? row.remaining : Math.max(0, it.qty - alloc))}</b>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="text-[8px] leading-4 text-slate-500">
              موجودی از <span dir="ltr" className="font-mono">military_inventory</span> و <span dir="ltr" className="font-mono">player_countries.resources</span> خوانده می‌شود. در «پیش‌نویس» هیچ منبعی مصرف نمی‌شود؛ اثر تخصیص‌ها فقط پس از پایان نبرد و یک‌بار توسط سرور اعمال می‌شود.
            </p>
          </div>
        </div>
      </div>

      {/* نوار کشویی موبایل */}
      <div className="nx-seg lg:hidden">
        <button type="button" onClick={() => setMobilePanel(mobilePanel === 'text' ? '' : 'text')} className={cn('nx-btn', mobilePanel === 'text' && 'on')}>
          <Swords size={11} /> متن سناریو {mobilePanel === 'text' ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
        </button>
        <button type="button" onClick={() => setMobilePanel(mobilePanel === 'inventory' ? '' : 'inventory')} className={cn('nx-btn', mobilePanel === 'inventory' && 'on')}>
          <Package size={11} /> موجودی {mobilePanel === 'inventory' ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
        </button>
        <button type="button" onClick={() => setShowPreview((v) => !v)} className={cn('nx-btn', showPreview && 'on')}>
          <Eye size={11} /> پیش‌نمایش
        </button>
      </div>

      {/* ── بخش ۳: متن سناریوی متصل به نشانه‌ها/محدوده‌ها ── */}
      <div className={cn('nx-card space-y-3 p-3', mobilePanel === 'text' ? 'block' : 'hidden lg:block')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[10px] font-black text-red-300">
            <Swords size={12} /> متن سناریوی حمله و دفاع — متصل به نشانه‌ها و محدوده‌ها
          </p>
          {selected && (
            <span className="rounded-md border border-fuchsia-400/30 bg-fuchsia-400/10 px-2 py-0.5 text-[9px] text-fuchsia-200">
              انتخاب فعلی: #{selected.ref} {selected.title}
            </span>
          )}
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          {/* حمله */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-[10px] font-bold text-red-300">سناریوی حمله *</label>
              {selected && (
                <button type="button" onClick={() => insertRef(setAttText)} className="nx-btn !py-0.5 !px-2 !text-[9px] border-red-400/40 !text-red-200">
                  <Plus size={10} /> درج #{selected.ref} در حمله
                </button>
              )}
            </div>
            <textarea
              value={attText}
              onChange={(e) => setAttText(e.target.value)}
              onKeyUp={(e) => syncFromText(e.target)}
              onClick={(e) => syncFromText(e.target)}
              onFocus={(e) => syncFromText(e.target)}
              rows={6}
              placeholder={'۱) بمباران موشکی پدافند\n۲) یورش زرهی با پشتیبانی پهپاد\n۳) جنگ الکترونیک...'}
              className="w-full resize-y rounded-md border border-white/10 bg-black/40 px-3 py-2.5 text-sm leading-6 text-white outline-none focus:border-red-400/50"
            />
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              <span className="text-[8px] text-slate-500">ارجاع‌های حمله:</span>
              {!attRefs.length && <span className="text-[8px] text-slate-600">— برای اتصال، نشانه/محدوده انتخاب کن و «افزودن به متن حمله» را بزن</span>}
              {attRefs.map((ref) => (
                <button
                  key={ref}
                  type="button"
                  onClick={() => selectByRef(ref)}
                  className={cn(
                    'rounded-md border px-1.5 py-0.5 text-[8px] font-bold transition',
                    selected?.ref === ref ? 'border-white/70 bg-white/15 text-white' : 'border-red-400/30 bg-red-400/[0.07] text-red-200 hover:border-red-300/60',
                  )}
                >
                  #{ref} {refKind(ref)}: {refTitle(ref)}
                </button>
              ))}
            </div>
          </div>
          {/* دفاع */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-[10px] font-bold text-cyan-300">سناریوی دفاع *</label>
              {selected && (
                <button type="button" onClick={() => insertRef(setDefText)} className="nx-btn !py-0.5 !px-2 !text-[9px] border-cyan-400/40 !text-cyan-200">
                  <Plus size={10} /> درج #{selected.ref} در دفاع
                </button>
              )}
            </div>
            <textarea
              value={defText}
              onChange={(e) => setDefText(e.target.value)}
              onKeyUp={(e) => syncFromText(e.target)}
              onClick={(e) => syncFromText(e.target)}
              onFocus={(e) => syncFromText(e.target)}
              rows={6}
              placeholder={'۱) پدافند لایه‌ای\n۲) کمین زرهی در دره\n۳) ضدحمله شبانه...'}
              className="w-full resize-y rounded-md border border-white/10 bg-black/40 px-3 py-2.5 text-sm leading-6 text-white outline-none focus:border-cyan-400/50"
            />
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              <span className="text-[8px] text-slate-500">ارجاع‌های دفاع:</span>
              {!defRefs.length && <span className="text-[8px] text-slate-600">— هنوز ارجاعی در متن دفاع نیست</span>}
              {defRefs.map((ref) => (
                <button
                  key={ref}
                  type="button"
                  onClick={() => selectByRef(ref)}
                  className={cn(
                    'rounded-md border px-1.5 py-0.5 text-[8px] font-bold transition',
                    selected?.ref === ref ? 'border-white/70 bg-white/15 text-white' : 'border-cyan-400/30 bg-cyan-400/[0.07] text-cyan-200 hover:border-cyan-300/60',
                  )}
                >
                  #{ref} {refKind(ref)}: {refTitle(ref)}
                </button>
              ))}
            </div>
          </div>
        </div>
        <p className="text-[8px] leading-4 text-slate-500">
          📝 راهنما: هر دو متن باید حداقل ۳۰ کاراکتر باشند. نوشتن آزاد همچنان ممکن است؛ ارجاع‌های <span dir="ltr" className="font-mono">#N1</span> (نشانه) و <span dir="ltr" className="font-mono">#Z1</span> (محدوده) متن را به نقشه گره می‌زنند و با کلیک روی هرکدام، همان مورد روی نقشه انتخاب و متمرکز می‌شود.
        </p>
      </div>

      {/* ── پیش‌نمایش ── */}
      {showPreview && (
        <div className="nx-card space-y-3 border-amber-400/35 bg-amber-400/[0.04] p-3">
          <p className="flex items-center justify-between gap-2 text-[10px] font-black text-amber-200">
            <span className="flex items-center gap-1.5"><Eye size={12} /> پیش‌نمایش طرح — متن، نقشه، هزینه و منابع باقی‌مانده</span>
            <button type="button" onClick={() => setShowPreview(false)} className="text-slate-500 hover:text-white"><X size={12} /></button>
          </p>
          <div className="grid gap-3 lg:grid-cols-3">
            <div className="rounded-lg border border-white/10 bg-black/25 p-2.5">
              <p className="mb-1 text-[9px] font-black text-red-300">متن حمله ({toFa(attText.trim().length)} کاراکتر)</p>
              <p className="max-h-28 overflow-y-auto whitespace-pre-wrap text-[10px] leading-5 text-slate-200">{attText.trim() || '— هنوز نوشته نشده —'}</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-black/25 p-2.5">
              <p className="mb-1 text-[9px] font-black text-cyan-300">متن دفاع ({toFa(defText.trim().length)} کاراکتر)</p>
              <p className="max-h-28 overflow-y-auto whitespace-pre-wrap text-[10px] leading-5 text-slate-200">{defText.trim() || '— هنوز نوشته نشده —'}</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-black/25 p-2.5">
              <p className="mb-1 text-[9px] font-black text-amber-300">نقشهٔ طرح</p>
              <p className="text-[10px] leading-5 text-slate-300">{toFa(markers.length)} نشانه و {toFa(zones.length)} محدوده</p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {[...markers, ...zones].slice(0, 10).map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => selectByRef(it.ref)}
                    className="rounded-md border border-white/15 bg-white/5 px-1.5 py-0.5 text-[8px] font-bold text-slate-200 hover:border-amber-400/50"
                  >
                    {it.symbol} #{it.ref} {it.title}
                  </button>
                ))}
                {!markers.length && !zones.length && <span className="text-[9px] text-slate-600">هنوز نشانه‌ای روی نقشه ثبت نشده</span>}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-white/10">
            <table className="w-full min-w-[520px] text-right text-[9px]">
              <thead className="bg-white/[0.05] text-slate-300">
                <tr>
                  <th className="px-2 py-1.5 font-black">قلم</th>
                  <th className="px-2 py-1.5 font-black">نوع</th>
                  <th className="px-2 py-1.5 font-black">موجود</th>
                  <th className="px-2 py-1.5 font-black">تخصیص‌یافته</th>
                  <th className="px-2 py-1.5 font-black">باقی‌مانده</th>
                </tr>
              </thead>
              <tbody>
                {validation.rows.filter((r) => r.allocated > 0).map((r) => (
                  <tr key={`${r.kind}:${r.key}`} className={cn('border-t border-white/5', r.ok ? 'text-slate-200' : 'bg-red-400/10 text-red-200')}>
                    <td className="px-2 py-1.5 font-bold">{r.name}</td>
                    <td className="px-2 py-1.5 text-slate-400">{r.kind === 'military' ? 'تجهیزات' : 'منابع'}</td>
                    <td className="px-2 py-1.5 font-mono">{fmtNum(r.available)}</td>
                    <td className="px-2 py-1.5 font-mono font-bold text-amber-200">{fmtNum(r.allocated)}</td>
                    <td className={cn('px-2 py-1.5 font-mono font-bold', r.ok ? 'text-emerald-300' : 'text-red-300')}>{fmtNum(r.remaining)}</td>
                  </tr>
                ))}
                {!allocList.length && (
                  <tr><td colSpan={5} className="px-2 py-3 text-center text-slate-500">هنوز تخصیصی ثبت نشده است — از بخش موجودی تخصیص بده یا «تخصیص خودکار» را بزن.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <div className={cn('rounded-lg border p-2.5 text-[9px] leading-5', effectiveOk ? 'border-emerald-400/30 bg-emerald-400/[0.06] text-emerald-200' : 'border-red-400/35 bg-red-400/[0.08] text-red-200')}>
            {effectiveOk ? (
              <p className="flex items-center gap-1.5 font-bold"><Check size={11} /> طرح معتبر است: متن‌ها و تخصیص‌ها با موجودی واقعی دیتابیس هم‌خوان‌اند.</p>
            ) : (
              <div>
                <p className="flex items-center gap-1.5 font-bold"><AlertTriangle size={11} /> طرح هنوز معتبر نیست:</p>
                <ul className="mt-1 list-inside list-disc space-y-0.5">
                  {(attText.trim().length < 30 || defText.trim().length < 30) && <li>طول هر دو متن حمله و دفاع باید حداقل ۳۰ کاراکتر باشد.</li>}
                  {validation.errors.slice(0, 4).map((e, i) => <li key={i}>{e.message}</li>)}
                  {serverCheck.ok === false && <li>سرور: {serverCheck.error}</li>}
                </ul>
              </div>
            )}
          </div>
          <p className="text-[8px] leading-4 text-slate-400">
            <b className="text-amber-200">اثر تخصیص‌ها پس از پایان نبرد (اعمال قطعی و یک‌بار توسط سرور):</b> طرف برنده ۱۰٪ از تخصیص‌های نظامی/منابعی را از دست می‌دهد (فرسایش)، طرف بازنده ۱۰۰٪ تخصیص‌ها را از دست می‌دهد و در تساوی ۵۰٪ اعمال می‌شود. رضایت عمومی: برنده +۲، بازنده −۳، مساوی −۱؛ بودجهٔ دولت: برنده +۱۰۰، بازنده −۱۵۰، مساوی −۵۰. تکرار ثبت/داوری به‌لطف دفتر یکتای اثرها، کسر دوباره ایجاد نمی‌کند.
          </p>
        </div>
      )}

      {/* ⏱ هشدار مهلت ثبت طرح */}
      {deadlineMs > 0 && deadlinePassed && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border-2 border-red-500/70 bg-red-500/15 px-3 py-2 text-[10px] font-black text-red-100">
          <AlertTriangle size={14} className="shrink-0" />
          <span>⏱ زمان این نبرد تمام شده — مهلت ثبت سناریو به پایان رسیده و امکان ارسال طرح وجود ندارد.</span>
        </div>
      )}
      {deadlineMs > 0 && !deadlinePassed && deadlineLeftMs != null && deadlineLeftMs <= 5 * 60 * 1000 && (
        <div className={`mt-3 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-[10px] font-black ${deadlineLeftMs <= 60 * 1000 ? 'border-red-500/70 bg-red-500/15 text-red-100' : 'border-amber-400/60 bg-amber-400/10 text-amber-100'}`}>
          <AlertTriangle size={13} className="shrink-0" />
          <span>⏱ فقط {toFa(Math.floor(deadlineLeftMs / 60000))}:{toFa(String(Math.floor((deadlineLeftMs % 60000) / 1000)).padStart(2, '0'))} تا پایان مهلت ثبت سناریو باقی مانده!</span>
        </div>
      )}

      {/* ── نوار ثبت نهایی ── */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2 text-[9px]">
          <span className={cn('flex items-center gap-1 rounded-md border px-2 py-1 font-bold', clientOk ? 'border-emerald-400/30 bg-emerald-400/[0.06] text-emerald-200' : 'border-red-400/35 bg-red-400/[0.08] text-red-200')}>
            {clientOk ? <Check size={11} /> : <AlertTriangle size={11} />}
            اعتبارسنجی کلاینت: {clientOk ? 'معتبر' : `${toFa(validation.errors.length)} خطا`}
          </span>
          <span className={cn('flex items-center gap-1 rounded-md border px-2 py-1 font-bold', serverCheck.ok === false ? 'border-red-400/35 bg-red-400/[0.08] text-red-200' : serverCheck.ok === true ? 'border-emerald-400/30 bg-emerald-400/[0.06] text-emerald-200' : 'border-white/10 bg-white/5 text-slate-400')}>
            سرور: {serverCheck.status === 'checking' ? 'در حال بررسی…' : serverCheck.ok === false ? 'ناموفق' : serverCheck.ok === true ? 'تأیید' : 'در انتظار تخصیص/مهاجرت'}
          </span>
          <span className="text-slate-500">طرح تا اعلام نتیجه از طرف مقابل مخفی می‌ماند.</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={saveDraft} disabled={savingDraft} className="nx-btn border-cyan-400/40 !text-cyan-200">
            <Save size={11} /> ذخیرهٔ پیش‌نویس (بدون مصرف منابع)
          </button>
          <button
            type="button"
            onClick={() => {
              if (deadlinePassed) { flash('⏱ زمان این نبرد تمام شده — سناریو قابل ثبت نیست'); return; }
              onFinal?.();
            }}
            disabled={busy || deadlinePassed || !effectiveOk || attText.trim().length < 30 || defText.trim().length < 30}
            title={deadlinePassed ? 'مهلت ثبت طرح این نبرد به پایان رسیده است' : ''}
            className="nx-btn !border-transparent !bg-gradient-to-r !from-red-500 !to-amber-500 !px-5 !py-2.5 !text-[11px] !font-black !text-slate-950 disabled:!opacity-40"
          >
            <Send size={12} /> {busy ? '⏳ در حال ارسال…' : deadlinePassed ? '⏱ مهلت ثبت به پایان رسیده' : '🚀 ثبت نهایی و ارسال طرح به فرماندهی'}
          </button>
        </div>
      </div>
    </div>
  );
});

export default ScenarioStudio;
