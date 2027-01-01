/* ═══════════════════════════════════════════════════════════════════════
   NEXUS ARENA — تب «نقشهٔ ماهواره‌ای اختصاصی کشور» در داشبورد کشور
   • نمای ماهواره‌ای/سیاسی/توپوگرافی + زوم/جابه‌جایی/تمام‌صفحه
   • مرز GeoJSON واقعی کشور، استان‌ها و جزایر با هالهٔ نورانی
   • لایه‌های منابع، تأسیسات، مسیرهای تجاری، رضایت، بحران‌ها، پروژه‌ها
     و یادداشت‌های شخصی (همگی قابل خاموش/روشن)
   • کلیک روی نقشه → نمایش lat/lng + ثبت یادداشت + اتصال به سناریو/نبرد
   ═══════════════════════════════════════════════════════════════════════ */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Map as MapIcon, Layers, Maximize2, Minimize2, Crosshair, MapPin, Save, Trash2,
  Navigation, StickyNote, Info, RefreshCw, X, ShieldAlert, Swords, ChevronLeft, LocateFixed,
} from 'lucide-react';
import CountryMap from './CountryMap';
import { loadCountryGeo, outlineCenter, COUNTRY_VIEWS } from '../../lib/countryMap';
import { baseLayersFor, MAP_LAYERS, POINT_TYPES, layerOfType } from '../../data/mapLayers';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { toFa, fmtNum } from '../../data/countries';
import { BUILDINGS } from '../../lib/sim';
import { cn } from '../../utils/cn';
import PlanEffectsCard from '../war/PlanEffectsCard';

const CLIP = '[clip-path:polygon(0_0,calc(100%-18px)_0,100%_18px,100%_100%,18px_100%,0_calc(100%-18px))]';
const CLIP_SM = '[clip-path:polygon(0_0,calc(100%-10px)_0,100%_10px,100%_100%,10px_100%,0_calc(100%-10px))]';

const LAYER_TOGGLES = [
  ...MAP_LAYERS,
  { id: 'custom', label: 'یادداشت‌های من', short: 'یادداشت‌ها', icon: '📝', color: '#e879f9', desc: 'نقاط و یادداشت‌های شخصی شما روی نقشه' },
];
const DEFAULT_VISIBILITY = {
  resources: true, facilities: true, trade: true, satisfaction: true, crises: true, projects: true, custom: true,
};

const normLatLng = (p) => (Array.isArray(p) && p.length >= 2 ? [Number(p[0]), Number(p[1])] : null);

function geometryToZone(geom) {
  if (!geom) return null;
  const rings = geom.type === 'Polygon' ? [geom.coordinates?.[0]] : geom.type === 'MultiPolygon' ? geom.coordinates?.map((p) => p?.[0]) : [];
  const ring = rings?.find((r) => Array.isArray(r) && r.length >= 3);
  if (!ring) return null;
  const pts = ring.map(([lng, lat]) => [Number(lat), Number(lng)]).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  // حذف نقطهٔ تکراری پایانی
  if (pts.length > 3) {
    const a = pts[0]; const b = pts[pts.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) pts.pop();
  }
  return pts.length >= 3 ? pts : null;
}

function geometryToRoute(geom) {
  if (!geom) return null;
  const line = geom.type === 'LineString' ? geom.coordinates : geom.type === 'MultiLineString' ? geom.coordinates?.[0] : null;
  if (!Array.isArray(line) || line.length < 2) return null;
  const pts = line.map(([lng, lat]) => [Number(lat), Number(lng)]).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (pts.length < 2) return null;
  return { from: pts[0], to: pts[pts.length - 1], via: pts.slice(1, -1) };
}

function noteMatches(note, matchList, nameById) {
  if (!note.match_id) return '';
  const m = (matchList || []).find((x) => x.id === note.match_id);
  if (!m) return `نبرد ${String(note.match_id).slice(0, 8)}`;
  const oppId = m.attacker_country === note.country_id ? m.defender_country : m.attacker_country;
  return `نبرد ${m.mode === 'blitz' ? 'سریع' : 'تن‌به‌تن'} با ${nameById[oppId] || 'حریف'}`;
}

export default function CountryMapTab({ country }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [geo, setGeo] = useState(null);
  const [iso, setIso] = useState('');
  const [geoError, setGeoError] = useState('');
  const [loading, setLoading] = useState(true);
  const [baseView, setBaseView] = useState('satellite');
  const [visibility, setVisibility] = useState(DEFAULT_VISIBILITY);
  const [fullscreen, setFullscreen] = useState(false);
  const [annotations, setAnnotations] = useState([]);
  const [notes, setNotes] = useState([]);
  const [snapshot, setSnapshot] = useState(null);
  const [matches, setMatches] = useState([]);
  const [sanctions, setSanctions] = useState([]);
  const [nameById, setNameById] = useState({});
  const [selected, setSelected] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [focus, setFocus] = useState(null);
  const [notice, setNotice] = useState('');
  const [busyNote, setBusyNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState({ title: '', body: '', matchId: '', lat: null, lng: null, markerRef: '' });
  const [notesFromDb, setNotesFromDb] = useState(true);
  const noteFormRef = useRef(null);
  const localNoteKey = `nexus-map-notes-${user?.id || 'guest'}-${country?.id || 'x'}`;

  const flash = (msg) => { setNotice(msg); window.setTimeout(() => setNotice(''), 3500); };

  /* ── بارگذاری GeoJSON واقعی کشور ── */
  useEffect(() => {
    let cancelled = false;
    if (!country) return undefined;
    setLoading(true); setGeoError(''); setGeo(null);
    loadCountryGeo(country)
      .then(({ iso: code, geo: fc }) => {
        if (cancelled) return;
        setIso(code || '');
        setGeo(fc);
        setLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        setGeoError(e?.message || 'خطا در بارگذاری مرزهای کشور');
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [country?.id, country?.name_en, country?.country_key]);

  /* ── داده‌های لایه‌ها: حاشیه‌نگاری ادمین، یادداشت‌ها، شبیه‌ساز، نبردها ── */
  const loadLocalNotes = useCallback(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(localNoteKey) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch { return []; }
  }, [localNoteKey]);

  const loadData = useCallback(async () => {
    if (!country?.id || !user?.id) return;
    const [annRes, noteRes, snapRes, matchRes, sancRes, pcRes] = await Promise.all([
      supabase.from('country_map_annotations').select('*').eq('country_id', country.id).order('created_at', { ascending: true }),
      supabase.from('country_map_notes').select('*').eq('country_id', country.id).eq('user_id', user.id).order('created_at', { ascending: false }),
      supabase.rpc('country_map_snapshot', { p_country: country.id }),
      supabase.from('war_matches').select('id,mode,status,attacker_country,defender_country,winner_country,scheduled_at,created_at').or(`attacker_country.eq.${country.id},defender_country.eq.${country.id}`).order('created_at', { ascending: false }).limit(12),
      supabase.from('sanctions').select('*').eq('defender_country', country.id).order('created_at', { ascending: false }).limit(4),
      supabase.from('player_countries').select('id,name_fa,flag').limit(120),
    ]);
    setAnnotations(annRes.error ? [] : (annRes.data || []));
    if (noteRes.error) {
      setNotesFromDb(false);
      setNotes(loadLocalNotes());
    } else {
      setNotesFromDb(true);
      setNotes(noteRes.data || []);
    }
    setSnapshot(snapRes.error || !snapRes.data?.ok ? null : snapRes.data);
    setMatches(matchRes.error ? [] : (matchRes.data || []));
    setSanctions(sancRes.error ? [] : (sancRes.data || []));
    const map = {};
    (pcRes.data || []).forEach((c) => { map[c.id] = `${c.flag || ''} ${c.name_fa || ''}`.trim(); });
    setNameById(map);
  }, [country?.id, user?.id, loadLocalNotes]);

  useEffect(() => { loadData(); }, [loadData]);

  /* ── ساخت نشانه‌ها/محدوده‌ها/مسیرها از همهٔ لایه‌ها ── */
  const { markers, zones, routes, satisfaction } = useMemo(() => {
    const center = outlineCenter(geo);
    const ms = [];
    const zs = [];
    const rs = [];
    const base = baseLayersFor(iso);

    // ۱) منابع
    base.resources.forEach((x) => {
      const t = POINT_TYPES[x.t] || POINT_TYPES.custom;
      ms.push({ id: x.id, layer: 'resources', type: x.t, title: x.n, desc: x.d, meta: x.m, lat: x.lat, lng: x.lng, symbol: t.icon, color: t.color });
    });
    // ۲) تأسیسات
    base.facilities.forEach((x) => {
      const t = POINT_TYPES[x.t] || POINT_TYPES.custom;
      ms.push({ id: x.id, layer: 'facilities', type: x.t, title: x.n, desc: x.d, meta: x.m, lat: x.lat, lng: x.lng, symbol: t.icon, color: t.color });
    });
    // ۳) مسیرهای تجاری
    base.trade.forEach((x) => {
      const t = POINT_TYPES[x.t] || POINT_TYPES.trade;
      rs.push({ id: x.id, layer: 'trade', type: x.t, title: x.n, desc: x.d, from: x.from, to: x.to, via: x.via || [], color: t.color, symbol: t.icon });
    });

    // ۴) حاشیه‌نگاری‌های ادمین
    (annotations || []).forEach((a) => {
      const layer = a.layer || layerOfType(a.type);
      const t = POINT_TYPES[a.type] || POINT_TYPES.custom;
      const item = {
        id: `ann-${a.id}`, annId: a.id, layer, type: a.type || 'custom',
        title: a.title || t.label, desc: a.description || '', symbol: a.symbol || t.icon,
        color: a.color || t.color, annotation: true, data: a.data || {},
      };
      const kind = a.kind || 'point';
      if (kind === 'zone') {
        const pts = geometryToZone(a.geometry);
        if (pts) zs.push({ ...item, points: pts, value: a.data?.value != null && Number.isFinite(Number(a.data.value)) ? Number(a.data.value) : null, label: `${a.symbol ? `${a.symbol} ` : ''}${a.title || ''}`.trim() });
      } else if (kind === 'route') {
        const g = geometryToRoute(a.geometry);
        const from = g?.from || normLatLng(a.data?.from);
        const to = g?.to || normLatLng(a.data?.to);
        if (from && to) rs.push({ ...item, from, to, via: g?.via || a.data?.via || [], color: a.color || '#34d399' });
      } else if (Number.isFinite(Number(a.lat)) && Number.isFinite(Number(a.lng))) {
        ms.push({ ...item, lat: Number(a.lat), lng: Number(a.lng), meta: a.data?.meta || '' });
      }
    });

    // ۵) بحران‌های واقعی: نبردهای در جریان + تحریم‌ها
    const jitter = (i) => [((i % 3) - 1) * 0.9, (Math.floor(i / 3) % 3 - 1) * 0.9];
    (matches || []).filter((m) => m.status !== 'finished').slice(0, 6).forEach((m, i) => {
      const oppId = m.attacker_country === country?.id ? m.defender_country : m.attacker_country;
      const [dlat, dlng] = jitter(i + 1);
      const mySideAtt = m.attacker_country === country?.id;
      ms.push({
        id: `crisis-war-${m.id}`, layer: 'crises', type: 'war',
        title: mySideAtt ? '⚔️ نبرد فعال — تهاجم شما' : '🛡️ نبرد فعال — دفاع',
        desc: `نبرد ${m.mode === 'blitz' ? 'سریع' : 'تن‌به‌تن'} با ${nameById[oppId] || 'حریف'} در جریان است.`,
        meta: 'منبع: war_matches • موقعیت نمایشی نزدیک مرکز کشور',
        lat: center.lat + dlat, lng: center.lng + dlng, color: '#ef4444', symbol: '⚔️',
        matchId: m.id,
      });
    });
    (sanctions || []).slice(0, 3).forEach((s, i) => {
      const [dlat, dlng] = jitter(i + 4);
      ms.push({
        id: `crisis-san-${s.id || i}`, layer: 'crises', type: 'sanction',
        title: `🚫 تحریم ${s.type || ''}`.trim(),
        desc: s.reason || s.description || 'تحریم ثبت‌شده علیه کشور در جدول sanctions',
        meta: 'منبع: sanctions • موقعیت نمایشی نزدیک مرکز کشور',
        lat: center.lat + dlat, lng: center.lng + dlng, color: '#fb7185', symbol: '🚫',
      });
    });

    // ۶) پروژه‌های ساخت (شبیه‌ساز کشور) — موقعیت نمایشی نزدیک مرکز کشور
    (snapshot?.buildings || []).forEach((b, i) => {
      const meta = BUILDINGS.find((x) => x.kind === b.kind) || { icon: '🏗️', label: b.kind };
      const [dlat, dlng] = jitter(i + 2);
      ms.push({
        id: `project-${b.kind}`, layer: 'projects', type: 'project',
        title: `${meta.icon} ${meta.label} — سطح ${toFa(b.level || 1)}`,
        desc: `تأسیسات ساخته‌شده در شبیه‌ساز کشور${b.condition != null ? ` • وضعیت ${toFa(Math.round(Number(b.condition)))}٪` : ''}`,
        meta: 'منبع: sim_buildings • موقعیت نمایشی نزدیک مرکز کشور',
        lat: center.lat + dlat, lng: center.lng + dlng, color: '#fbbf24', symbol: '🏗️',
      });
    });

    // ۷) یادداشت‌ها/نقاط شخصی
    (notes || []).forEach((n) => {
      const linked = noteMatches(n, matches, nameById);
      ms.push({
        id: `note-${n.id}`, layer: 'custom', type: 'custom', noteId: n.id,
        title: n.title || 'یادداشت نقطه', desc: [n.body, linked].filter(Boolean).join(' • '),
        meta: `یادداشت شخصی • ${Number(n.lat).toFixed(4)}, ${Number(n.lng).toFixed(4)}`,
        lat: Number(n.lat), lng: Number(n.lng), color: '#e879f9', symbol: '📝', note: n, matchId: n.match_id || null,
      });
    });

    // ۸) شاخص رضایت: مقدار ملی از sim_country_state + مناطق ثبت‌شدهٔ ادمین
    const regions = {};
    (annotations || []).forEach((a) => {
      if ((a.layer === 'satisfaction' || a.type === 'satisfaction_zone') && a.data?.region && a.data?.value != null && Number.isFinite(Number(a.data.value))) {
        regions[a.data.region] = Number(a.data.value);
      }
    });
    const satValue = snapshot?.state?.public_satisfaction != null ? Number(snapshot.state.public_satisfaction) : null;

    return { markers: ms, zones: zs, routes: rs, satisfaction: { value: satValue, regions } };
  }, [geo, iso, annotations, notes, snapshot, matches, sanctions, nameById, country?.id]);

  /* ── کلیک روی نقشه: نمایش lat/lng + آماده‌سازی یادداشت ── */
  const onMapClick = ({ lat, lng }) => {
    setCursor({ lat, lng });
    setSelected(null);
    setNoteDraft((d) => ({ ...d, lat: Number(lat.toFixed(5)), lng: Number(lng.toFixed(5)) }));
  };

  const onSelect = (item) => {
    if (!item) return;
    setSelected(item);
    if (Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lng))) {
      setNoteDraft((d) => ({ ...d, lat: Number(Number(item.lat).toFixed(5)), lng: Number(Number(item.lng).toFixed(5)), markerRef: item.id || '' }));
    }
  };

  const saveNote = async () => {
    if (!user?.id || !country?.id || busyNote) return;
    const lat = Number(noteDraft.lat); const lng = Number(noteDraft.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return flash('ابتدا روی نقشه یک نقطه انتخاب کن');
    if (!noteDraft.title.trim() && !noteDraft.body.trim()) return flash('عنوان یا متن یادداشت را بنویس');
    setBusyNote(true);
    const payload = {
      country_id: country.id, user_id: user.id, lat, lng,
      title: noteDraft.title.trim().slice(0, 120),
      body: noteDraft.body.trim().slice(0, 1200),
      match_id: noteDraft.matchId || null,
      marker_ref: noteDraft.markerRef || null,
    };
    let saved = null;
    if (notesFromDb) {
      const { data, error } = await supabase.from('country_map_notes').insert(payload).select('*').single();
      if (!error && data) saved = data;
      else if (error && !/does not exist|schema cache|relation/i.test(error.message || '')) {
        setBusyNote(false);
        return flash('❌ ' + error.message);
      } else {
        setNotesFromDb(false);
      }
    }
    if (!saved) {
      // fallback محلی در نبود جدول مهاجرت ۱۳
      saved = { ...payload, id: `local-${Date.now()}`, created_at: new Date().toISOString(), local: true };
      const next = [saved, ...loadLocalNotes()];
      try { localStorage.setItem(localNoteKey, JSON.stringify(next.slice(0, 100))); } catch { /* ignore */ }
      setNotes(next);
    } else {
      setNotes((prev) => [saved, ...prev]);
    }
    setNoteDraft({ title: '', body: '', matchId: '', lat, lng, markerRef: saved.marker_ref || '' });
    setBusyNote(false);
    flash('✅ یادداشت روی نقشه ثبت شد');
  };

  const openNoteForm = (lat, lng, markerRef = '') => {
    setNoteDraft((d) => ({ ...d, lat: Number(Number(lat).toFixed(5)), lng: Number(Number(lng).toFixed(5)), markerRef }));
    window.setTimeout(() => {
      try { noteFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); noteFormRef.current?.querySelector('input')?.focus(); } catch { /* ignore */ }
    }, 60);
  };

  const deleteNote = async (note) => {
    if (!note?.id) return;
    if (note.local || !notesFromDb) {
      const next = loadLocalNotes().filter((n) => String(n.id) !== String(note.id));
      try { localStorage.setItem(localNoteKey, JSON.stringify(next)); } catch { /* ignore */ }
      setNotes(next);
    } else {
      const { error } = await supabase.from('country_map_notes').delete().eq('id', note.id).eq('user_id', user.id);
      if (error) return flash('❌ ' + error.message);
      setNotes((prev) => prev.filter((n) => String(n.id) !== String(note.id)));
    }
    if (selected?.noteId && String(selected.noteId) === String(note.id)) setSelected(null);
    flash('🗑 یادداشت حذف شد');
  };

  const center = useMemo(() => outlineCenter(geo), [geo]);
  const admin1Count = useMemo(() => (geo?.features || []).filter((f) => f?.properties?.level === 'admin1').length, [geo]);
  const activeCrises = useMemo(() => matches.filter((m) => m.status !== 'finished').length + sanctions.length, [matches, sanctions]);
  const activeLayers = LAYER_TOGGLES.filter((l) => visibility[l.id] !== false).length;
  const shellClass = fullscreen
    ? 'nx-cmt-map fixed inset-0 z-[15500] flex flex-col gap-3 overflow-y-auto bg-[#05070d]/98 p-3 backdrop-blur-xl md:p-5'
    : 'nx-cmt-map space-y-4';

  return (
    <div className={shellClass}>
      <style>{`
        .nx-cmt-map .leaflet-container { border-radius: 12px; }
        @keyframes nxMapPulse { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
      `}</style>

      {notice && (
        <div className="pointer-events-none fixed left-1/2 top-24 z-[16050] -translate-x-1/2">
          <div className={cn('border border-amber-400/50 bg-[#0a0c08]/95 px-4 py-2 text-xs font-bold text-amber-100 shadow-[0_0_30px_rgba(251,191,36,.3)]', CLIP_SM)}>{notice}</div>
        </div>
      )}

      {/* هدر نقشه */}
      <div className={cn('relative border border-amber-400/30 bg-[#0a0c08]/90 p-4 md:p-5', CLIP)}>
        <span className="pointer-events-none absolute left-2 top-2 h-4 w-4 border-l-2 border-t-2 border-amber-400/60" />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2 font-display text-[9px] uppercase tracking-[0.35em] text-amber-400/80">
              <MapIcon size={12} /> نقشهٔ ماهواره‌ای اختصاصی // {iso || '—'}
            </p>
            <h2 className="mt-1 flex flex-wrap items-center gap-2 font-display text-xl font-black text-white md:text-2xl">
              <span className="text-2xl">{country?.flag || '🌐'}</span> {country?.name_fa || country?.name_en || 'کشور'}
              <span className="rounded-md border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[9px] font-bold text-amber-300">
                {toFa(admin1Count)} استان / منطقه • {toFa((geo?.features || []).length)} عارضهٔ جغرافیایی
              </span>
            </h2>
            <div className="mt-2 flex flex-wrap gap-2 text-[10px] text-slate-300">
              <span className={cn('flex items-center gap-1.5 border border-white/10 bg-white/5 px-2.5 py-1', CLIP_SM)}><MapPin size={11} className="text-amber-300" /> پایتخت: {country?.capital_fa || '—'}</span>
              <span className={cn('flex items-center gap-1.5 border border-white/10 bg-white/5 px-2.5 py-1', CLIP_SM)}>مساحت: {(country?.area_km2 ?? snapshot?.area_km2) ? `${fmtNum(country?.area_km2 ?? snapshot?.area_km2)} km²` : '—'}</span>
              <span className={cn('flex items-center gap-1.5 border border-white/10 bg-white/5 px-2.5 py-1', CLIP_SM)}>جمعیت: {(country?.population ?? snapshot?.population) ? fmtNum(country?.population ?? snapshot?.population) : '—'}</span>
              <span className={cn('flex items-center gap-1.5 border border-cyan-400/25 bg-cyan-400/5 px-2.5 py-1 font-mono text-cyan-200', CLIP_SM)}>
                مرکز: {geo && !geoError ? `${center.lat.toFixed(3)}° , ${center.lng.toFixed(3)}°` : '—'}
              </span>
              <span className={cn('flex items-center gap-1.5 border border-fuchsia-400/25 bg-fuchsia-400/5 px-2.5 py-1', CLIP_SM)}>مرزها: Natural Earth (واقعی)</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => { loadData(); flash('🔄 لایه‌های نقشه به‌روز شد'); }} className={cn('flex items-center gap-1.5 border border-cyan-400/40 bg-cyan-400/10 px-3 py-2 text-[10px] font-black text-cyan-200 transition hover:bg-cyan-400/20', CLIP_SM)}>
              <RefreshCw size={12} /> به‌روزرسانی لایه‌ها
            </button>
            <button onClick={() => setFullscreen((v) => !v)} className={cn('flex items-center gap-1.5 border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-[10px] font-black text-amber-200 transition hover:bg-amber-400/20', CLIP_SM)}>
              {fullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />} {fullscreen ? 'خروج از تمام‌صفحه' : 'تمام‌صفحه'}
            </button>
          </div>
        </div>
      </div>

      {/* بدنه: نقشه + پنل کناری */}
      <div className={cn('grid gap-4', fullscreen ? 'flex-1 lg:grid-cols-[minmax(0,1fr)_370px]' : 'lg:grid-cols-[minmax(0,1fr)_370px]')}>
        {/* ستون نقشه */}
        <div className="relative min-w-0 space-y-3">
          <div className={cn('relative overflow-hidden border border-amber-400/25 bg-[#05070d]', CLIP)}>
            {loading && (
              <div className="grid h-[420px] place-items-center bg-[#05070d]">
                <div className="text-center">
                  <div className="mx-auto mb-3 h-10 w-10 animate-spin rounded-full border-4 border-amber-400 border-t-transparent" />
                  <p className="text-xs text-slate-400">در حال بارگذاری مرزهای واقعی کشور و جزایر…</p>
                </div>
              </div>
            )}
            {!loading && geoError && (
              <div className="grid h-[320px] place-items-center px-6 text-center">
                <div>
                  <p className="text-sm font-black text-red-300">⚠️ {geoError}</p>
                  <p className="mt-2 text-[10px] leading-5 text-slate-500">فایل‌های GeoJSON در <span dir="ltr" className="font-mono">public/geo/country/</span> قرار دارند. اجرای migration 13 هم برای لایه‌های ادمین لازم است.</p>
                </div>
              </div>
            )}
            {!loading && !geoError && geo && (
              <CountryMap
                geo={geo}
                markers={markers}
                zones={zones}
                routes={routes}
                layerVisibility={visibility}
                selectedId={selected?.id || null}
                onSelect={onSelect}
                baseView={baseView}
                onMapClick={onMapClick}
                focus={focus}
                satisfaction={satisfaction}
                heightClass={fullscreen ? 'h-[60vh] lg:h-[calc(100vh-230px)] lg:min-h-[420px]' : 'h-[54vh] min-h-[360px] lg:h-[600px]'}
              />
            )}

            {/* کنترل نماها */}
            <div className="absolute right-3 top-3 z-[500] flex flex-wrap gap-1.5">
              {COUNTRY_VIEWS.map((v) => (
                <button
                  key={v.id}
                  onClick={() => setBaseView(v.id)}
                  className={cn(
                    'flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[10px] font-black backdrop-blur-md transition',
                    baseView === v.id
                      ? 'border-amber-300/70 bg-amber-400/25 text-amber-100 shadow-[0_0_16px_rgba(251,191,36,.35)]'
                      : 'border-white/10 bg-black/55 text-slate-300 hover:border-amber-400/40 hover:text-white',
                  )}
                >
                  <span>{v.icon}</span> {v.label}
                </button>
              ))}
            </div>

            {/* مختصات لحظه‌ای */}
            <div className="pointer-events-none absolute bottom-3 right-3 z-[500] flex flex-wrap gap-1.5">
              <span className="rounded-lg border border-cyan-400/30 bg-black/70 px-2.5 py-1 font-mono text-[10px] text-cyan-200 backdrop-blur-md">
                <Crosshair size={10} className="ml-1 inline" /> {cursor ? `${cursor.lat.toFixed(4)}° , ${cursor.lng.toFixed(4)}°` : 'برای دیدن lat/lng روی نقشه کلیک کن'}
              </span>
            </div>

            {/* نشانگر انتخاب روی نقشه */}
            {selected && (
              <div className="absolute bottom-3 left-3 z-[500] max-w-[260px] rounded-xl border border-amber-400/40 bg-[#05070d]/95 p-3 text-right shadow-xl backdrop-blur-md">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[11px] font-black text-amber-200">{selected.symbol || '📍'} {selected.title || 'نقطه'}</p>
                  <button onClick={() => setSelected(null)} className="text-slate-500 hover:text-white"><X size={12} /></button>
                </div>
                {selected.desc && <p className="mt-1 text-[10px] leading-5 text-slate-300">{selected.desc}</p>}
                {Number.isFinite(Number(selected.lat)) && Number.isFinite(Number(selected.lng)) && (
                  <p className="mt-1 font-mono text-[9px] text-cyan-300">{Number(selected.lat).toFixed(4)}° , {Number(selected.lng).toFixed(4)}°</p>
                )}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {Number.isFinite(Number(selected.lat)) && Number.isFinite(Number(selected.lng)) && (
                    <>
                      <button onClick={() => setFocus({ lat: Number(selected.lat), lng: Number(selected.lng), zoom: 7, ts: Date.now() })} className="rounded-md border border-cyan-400/40 bg-cyan-400/10 px-2 py-1 text-[9px] font-bold text-cyan-200">
                        <LocateFixed size={10} className="ml-1 inline" /> تمرکز
                      </button>
                      <button onClick={() => openNoteForm(selected.lat, selected.lng, selected.id)} className="rounded-md border border-fuchsia-400/40 bg-fuchsia-400/10 px-2 py-1 text-[9px] font-bold text-fuchsia-200">
                        <StickyNote size={10} className="ml-1 inline" /> یادداشت برای این نقطه
                      </button>
                    </>
                  )}
                  {selected.matchId && (
                    <button onClick={() => navigate('/war')} className="rounded-md border border-amber-400/40 bg-amber-400/10 px-2 py-1 text-[9px] font-bold text-amber-200">
                      <Swords size={10} className="ml-1 inline" /> رفتن به اتاق جنگ
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* نوار لایه‌ها */}
          <div className={cn('border border-white/10 bg-[#0a0c08]/85 p-3', CLIP_SM)}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[10px] font-black text-amber-300"><Layers size={12} /> لایه‌های نقشه ({toFa(activeLayers)}/{toFa(LAYER_TOGGLES.length)} فعال)</p>
              <div className="flex gap-1.5">
                <button onClick={() => setVisibility(DEFAULT_VISIBILITY)} className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[9px] text-slate-300 hover:text-white">همه روشن</button>
                <button onClick={() => setVisibility(Object.fromEntries(LAYER_TOGGLES.map((l) => [l.id, false])))} className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[9px] text-slate-300 hover:text-white">همه خاموش</button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {LAYER_TOGGLES.map((l) => {
                const on = visibility[l.id] !== false;
                return (
                  <button
                    key={l.id}
                    onClick={() => setVisibility((v) => ({ ...v, [l.id]: !on }))}
                    title={l.desc}
                    className={cn(
                      'flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[10px] font-bold transition',
                      on ? 'border-amber-400/45 bg-amber-400/10 text-amber-100' : 'border-white/10 bg-white/[0.02] text-slate-500 line-through',
                    )}
                  >
                    <span className={cn('h-2 w-2 rounded-full', on ? 'shadow-[0_0_8px_currentColor]' : 'opacity-30')} style={{ backgroundColor: l.color, color: l.color }} />
                    <span>{l.icon}</span> {l.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[9px] leading-4 text-slate-500">
              روی نقطه‌ها کلیک کن تا اطلاعات بازی را ببینی؛ روی فضای خالی کلیک کن تا مختصات ثبت و یادداشت بسازی. سرویس‌های تصویر: Esri World Imagery، CARTO و OpenTopoMap با ذکر منبع.
            </p>
          </div>
        </div>

        {/* پنل کناری */}
        <div className="min-w-0 space-y-3">
          {/* راهنمای سریع */}
          <div className={cn('border border-cyan-400/25 bg-[#0a0c08]/85 p-4', CLIP_SM)}>
            <p className="flex items-center gap-1.5 text-[10px] font-black text-cyan-300"><Info size={12} /> وضعیت زندهٔ لایه‌ها</p>
            <div className="mt-2 grid grid-cols-2 gap-2 text-[10px]">
              <div className="border border-white/10 bg-white/[0.03] p-2">
                <p className="text-slate-500">رضایت عمومی (شبیه‌ساز)</p>
                <p className="mt-0.5 font-display text-base font-black text-amber-200">
                  {satisfaction.value != null ? `${toFa(Math.round(satisfaction.value))}٪` : '—'}
                </p>
                <p className="text-[8px] text-slate-500">{satisfaction.value == null ? 'شبیه‌ساز فعال نیست' : 'رنگ استان‌ها از همین شاخص'}</p>
              </div>
              <div className="border border-white/10 bg-white/[0.03] p-2">
                <p className="text-slate-500">بحران‌های فعال</p>
                <p className={cn('mt-0.5 font-display text-base font-black', activeCrises ? 'text-red-300' : 'text-emerald-300')}>{toFa(activeCrises)}</p>
                <p className="text-[8px] text-slate-500">نبرد در جریان + تحریم ثبت‌شده</p>
              </div>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5 text-center text-[9px]">
              <span className="rounded-md border border-amber-400/20 bg-amber-400/5 px-1.5 py-1 text-amber-200">🛢️ نفت/گاز</span>
              <span className="rounded-md border border-sky-400/20 bg-sky-400/5 px-1.5 py-1 text-sky-200">🏭 تأسیسات</span>
              <span className="rounded-md border border-emerald-400/20 bg-emerald-400/5 px-1.5 py-1 text-emerald-200">🚢 تجارت</span>
              <span className="rounded-md border border-violet-400/20 bg-violet-400/5 px-1.5 py-1 text-violet-200">😊 رضایت</span>
              <span className="rounded-md border border-red-400/20 bg-red-400/5 px-1.5 py-1 text-red-200">⚠️ بحران</span>
              <span className="rounded-md border border-yellow-400/20 bg-yellow-400/5 px-1.5 py-1 text-yellow-200">🏗️ پروژه</span>
            </div>
          </div>

          {/* انتخاب/جزئیات */}
          <div className={cn('border border-white/10 bg-[#0a0c08]/85 p-4', CLIP_SM)}>
            <div className="mb-2 flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-[10px] font-black text-amber-300"><Navigation size={12} /> نقطهٔ انتخاب‌شده</p>
              {selected && <button onClick={() => setSelected(null)} className="text-slate-500 hover:text-white"><X size={12} /></button>}
            </div>
            {!selected ? (
              <p className="text-[10px] leading-5 text-slate-500">
                هنوز نقطه‌ای انتخاب نشده. روی نشانه‌های نقشه کلیک کن یا برای دیدن مختصات و ثبت یادداشت روی فضای خالی کلیک کن.
                {cursor && (
                  <span className="mt-2 block font-mono text-cyan-300">{cursor.lat.toFixed(5)}° , {cursor.lng.toFixed(5)}°</span>
                )}
              </p>
            ) : (
              <div>
                <p className="text-sm font-black text-white">{selected.symbol || '📍'} {selected.title || 'نقطه'}</p>
                <p className="mt-1 text-[10px] leading-5 text-slate-300">{selected.desc || 'بدون توضیح'}</p>
                {selected.meta && <p className="mt-1 text-[9px] text-amber-200/80">{selected.meta}</p>}
                <div className="mt-2 flex flex-wrap gap-1.5 text-[9px]">
                  <span className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-slate-300">
                    لایه: {LAYER_TOGGLES.find((l) => l.id === selected.layer)?.short || selected.layer || '—'}
                  </span>
                  {Number.isFinite(Number(selected.lat)) && Number.isFinite(Number(selected.lng)) && (
                    <span dir="ltr" className="rounded-md border border-cyan-400/25 bg-cyan-400/5 px-2 py-1 font-mono text-cyan-200">
                      {Number(selected.lat).toFixed(4)}, {Number(selected.lng).toFixed(4)}
                    </span>
                  )}
                  {selected.annotation && <span className="rounded-md border border-amber-400/30 bg-amber-400/10 px-2 py-1 text-amber-200">ثبت ادمین</span>}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {Number.isFinite(Number(selected.lat)) && Number.isFinite(Number(selected.lng)) && (
                    <button onClick={() => setFocus({ lat: Number(selected.lat), lng: Number(selected.lng), zoom: 7, ts: Date.now() })} className="rounded-md border border-cyan-400/40 bg-cyan-400/10 px-2 py-1.5 text-[9px] font-bold text-cyan-200">
                      <LocateFixed size={10} className="ml-1 inline" /> تمرکز روی نقطه
                    </button>
                  )}
                  {Number.isFinite(Number(selected.lat)) && Number.isFinite(Number(selected.lng)) && (
                    <button onClick={() => openNoteForm(selected.lat, selected.lng, selected.id)} className="rounded-md border border-fuchsia-400/40 bg-fuchsia-400/10 px-2 py-1.5 text-[9px] font-bold text-fuchsia-200">
                      <StickyNote size={10} className="ml-1 inline" /> یادداشت برای این نقطه
                    </button>
                  )}
                  {selected.matchId && (
                    <button onClick={() => navigate('/war')} className="rounded-md border border-amber-400/40 bg-amber-400/10 px-2 py-1.5 text-[9px] font-bold text-amber-200">
                      <Swords size={10} className="ml-1 inline" /> اتاق جنگ
                    </button>
                  )}
                  {selected.note && (
                    <button onClick={() => deleteNote(selected.note)} className="rounded-md border border-red-400/40 bg-red-400/10 px-2 py-1.5 text-[9px] font-bold text-red-200">
                      <Trash2 size={10} className="ml-1 inline" /> حذف یادداشت
                    </button>
                  )}
                </div>
              </div>
            )}
            {cursor && (
              <button onClick={() => openNoteForm(cursor.lat, cursor.lng)} className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 py-2 text-[10px] font-black text-amber-200 transition hover:bg-amber-400/20">
                <StickyNote size={11} /> ثبت یادداشت روی این مختصات
              </button>
            )}
          </div>

          {/* فرم یادداشت + اتصال به سناریو */}
          <div ref={noteFormRef} className={cn('border border-fuchsia-400/25 bg-[#0a0c08]/85 p-4', CLIP_SM)}>
            <p className="mb-2 flex items-center gap-1.5 text-[10px] font-black text-fuchsia-300"><StickyNote size={12} /> یادداشت نقطه / اتصال به سناریو</p>
            <div className="grid grid-cols-2 gap-2">
              <input
                dir="ltr"
                value={noteDraft.lat ?? ''}
                onChange={(e) => setNoteDraft((d) => ({ ...d, lat: e.target.value === '' ? null : Number(e.target.value) }))}
                placeholder="Lat"
                className="rounded-md border border-white/10 bg-black/40 px-2.5 py-2 font-mono text-[11px] text-cyan-200 outline-none focus:border-cyan-400/50"
              />
              <input
                dir="ltr"
                value={noteDraft.lng ?? ''}
                onChange={(e) => setNoteDraft((d) => ({ ...d, lng: e.target.value === '' ? null : Number(e.target.value) }))}
                placeholder="Lng"
                className="rounded-md border border-white/10 bg-black/40 px-2.5 py-2 font-mono text-[11px] text-cyan-200 outline-none focus:border-cyan-400/50"
              />
            </div>
            <input
              value={noteDraft.title}
              onChange={(e) => setNoteDraft((d) => ({ ...d, title: e.target.value }))}
              placeholder="عنوان یادداشت (مثلاً محور پدافندی جنوب)"
              className="mt-2 w-full rounded-md border border-white/10 bg-black/40 px-3 py-2 text-[11px] text-white outline-none placeholder:text-slate-600 focus:border-fuchsia-400/50"
            />
            <textarea
              value={noteDraft.body}
              onChange={(e) => setNoteDraft((d) => ({ ...d, body: e.target.value }))}
              rows={3}
              placeholder="توضیح نقطه، هدف عملیاتی یا یادآوری برای سناریو…"
              className="mt-2 w-full resize-none rounded-md border border-white/10 bg-black/40 px-3 py-2 text-[11px] leading-5 text-white outline-none placeholder:text-slate-600 focus:border-fuchsia-400/50"
            />
            <label className="mt-2 block text-[9px] font-bold text-amber-300">اتصال نقطه به سناریو / نبرد</label>
            <select
              value={noteDraft.matchId}
              onChange={(e) => setNoteDraft((d) => ({ ...d, matchId: e.target.value }))}
              className="mt-1 w-full rounded-md border border-white/10 bg-black/40 px-3 py-2 text-[10px] text-white outline-none focus:border-amber-400/50"
            >
              <option value="">بدون اتصال به نبرد</option>
              {(matches || []).map((m) => {
                const oppId = m.attacker_country === country?.id ? m.defender_country : m.attacker_country;
                const st = m.status === 'finished' ? 'پایان‌یافته' : 'در جریان';
                return (
                  <option key={m.id} value={m.id}>
                    {m.mode === 'blitz' ? '⚡ سریع' : '⚔ تن‌به‌تن'} • حریف: {nameById[oppId] || '—'} • {st} • {String(m.id).slice(0, 8)}
                  </option>
                );
              })}
            </select>
            <div className="mt-2 flex items-center justify-between gap-2">
              <button onClick={saveNote} disabled={busyNote} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-fuchsia-400/45 bg-gradient-to-r from-fuchsia-500/25 to-amber-500/20 py-2.5 text-[10px] font-black text-fuchsia-100 transition hover:from-fuchsia-500/35 disabled:opacity-50">
                <Save size={12} /> {busyNote ? 'در حال ذخیره…' : 'ذخیرهٔ یادداشت'}
              </button>
            </div>
            <p className="mt-1.5 text-[8px] leading-4 text-slate-500">
              {notesFromDb ? 'ذخیره در جدول امن country_map_notes (فقط خودت می‌بینی).' : 'جدول مهاجرت ۱۳ در دسترس نیست؛ یادداشت‌ها موقتاً در همین مرورگر ذخیره می‌شوند.'}
            </p>
            {notes.length > 0 && (
              <div className="mt-3 space-y-1.5">
                <p className="text-[9px] font-bold text-slate-400">یادداشت‌های ثبت‌شده ({toFa(notes.length)})</p>
                {notes.slice(0, 6).map((n) => (
                  <div key={n.id} className="flex items-start justify-between gap-2 rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-2">
                    <button
                      onClick={() => { setSelected(markers.find((m) => m.noteId === n.id) || null); setFocus({ lat: Number(n.lat), lng: Number(n.lng), zoom: 7, ts: Date.now() }); }}
                      className="min-w-0 flex-1 text-right"
                    >
                      <p className="truncate text-[10px] font-bold text-white">📝 {n.title || 'یادداشت نقطه'}</p>
                      <p className="truncate text-[9px] text-slate-500">{noteMatches(n, matches, nameById) || `${Number(n.lat).toFixed(3)}, ${Number(n.lng).toFixed(3)}`}</p>
                    </button>
                    <button onClick={() => deleteNote(n)} className="shrink-0 text-slate-600 hover:text-red-300"><Trash2 size={11} /></button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* لینک به سناریوی نبرد */}
          <div className={cn('border border-red-400/25 bg-[#0a0c08]/85 p-4', CLIP_SM)}>
            <p className="flex items-center gap-1.5 text-[10px] font-black text-red-300"><Swords size={12} /> میز طراحی سناریو</p>
            <p className="mt-1 text-[9px] leading-5 text-slate-400">
              نقاط، محدوده‌ها و مختصات این نقشه را می‌توانی در میز طراحی سناریوی حمله/دفاع (دکمهٔ «طراحی روی نقشه» در مودال برنامه نبرد) به‌کار بگیری؛ طرح هر طرف تا اعلام نتیجه از حریف مخفی می‌ماند.
            </p>
            <button onClick={() => navigate('/war')} className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-400/40 bg-red-400/10 py-2 text-[10px] font-black text-red-200 transition hover:bg-red-400/20">
              <ChevronLeft size={12} /> رفتن به اتاق جنگ
            </button>
          </div>

          <div className={cn('border border-white/10 bg-[#0a0c08]/70 p-3 text-[8px] leading-4 text-slate-500', CLIP_SM)}>
            <span className="font-bold text-slate-400">مجوز و هزینهٔ تصاویر:</span> Esri World Imagery (رایگان با ذکر منبع؛ برای استفادهٔ تجاری پرحجم نیازمند قرارداد Esri)، CARTO Dark (طرح رایگان محدود با ذکر منبع) و OpenTopoMap (CC-BY-SA؛ سیاست استفادهٔ منصفانه). هیچ کلید API در سمت مرورگر لازم نیست و در صورت قطع سرویس، بقیهٔ لایه‌ها و مرزها کار می‌کنند.
          </div>
        </div>
      </div>

      {/* اثرهای طرح‌های نبرد تمام‌شده روی منابع/رضایت/بودجه (در نبود طرح یا جدول مخفی) */}
      <PlanEffectsCard country={country} compact />
    </div>
  );
}
