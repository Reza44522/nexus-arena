/* ═══════════════════════════════════════════════════════════════════════
   NEXUS ARENA — پنل ادمین «نقشهٔ کشورها»
   • انتخاب کشور از player_countries و نمایش نقشهٔ Leaflet با مرز واقعی GeoJSON
   • نمایش لایه‌های پایه (منابع/تأسیسات/تجارت) + حاشیه‌نگاری‌های ثبت‌شده
   • ابزار ثبت با کلیک روی نقشه: نشانه (point)، محدوده (zone با چند رأس)،
     مسیر (route با حداقل ۲ نقطه) و رویداد (event)
   • ویرایش و حذف حاشیه‌نگاری‌ها روی جدول country_map_annotations (RLS: فقط ادمین)
   • در نبود جدول مهاجرت ۱۳، خطای واضح نمایش داده می‌شود و نقشهٔ پایه کار می‌کند
   ═══════════════════════════════════════════════════════════════════════ */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as MapIcon, MapPin, Pentagon, Navigation, AlertTriangle, Save, Trash2, Pencil,
  RefreshCw, Undo2, X, Check, Layers, LocateFixed, Info, Plus,
} from 'lucide-react';
import CountryMap from '../map/CountryMap';
import { loadCountryGeo, outlineCenter } from '../../lib/countryMap';
import { MAP_LAYERS, POINT_TYPES, layerOfType, baseLayersFor } from '../../data/mapLayers';
import { supabase } from '../../lib/supabase';
import { toFa } from '../../data/countries';
import { cn } from '../../utils/cn';

const CLIP = '[clip-path:polygon(0_0,calc(100%-18px)_0,100%_18px,100%_100%,18px_100%,0_calc(100%-18px))]';
const CLIP_SM = '[clip-path:polygon(0_0,calc(100%-10px)_0,100%_10px,100%_100%,10px_100%,0_calc(100%-10px))]';

const ALL_LAYERS = [
  ...MAP_LAYERS,
  { id: 'custom', label: 'نقاط دلخواه / رویدادهای آزاد', short: 'دلخواه', icon: '📌', color: '#e879f9', desc: 'سایر نشانه‌ها و رویدادهای ثبت‌شدهٔ ادمین' },
];
const DEFAULT_VIS = { resources: true, facilities: true, trade: true, satisfaction: true, crises: true, projects: true, custom: true };
const KIND_LABELS = {
  point: { label: 'نشانه (نقطه)', icon: <MapPin size={11} />, hint: 'یک بار روی نقشه کلیک کن تا مختصات نشانه پر شود.' },
  zone: { label: 'محدوده (چندضلعی)', icon: <Pentagon size={11} />, hint: 'روی نقشه کلیک کن تا رأس‌ها اضافه شوند (حداقل ۳ رأس).' },
  route: { label: 'مسیر (خط)', icon: <Navigation size={11} />, hint: 'روی نقشه کلیک کن؛ نقطهٔ اول مبدأ، نقطهٔ دوم مقصد و کلیک‌های بعدی نقاط میانی‌اند (حداقل ۲ نقطه).' },
  event: { label: 'رویداد', icon: <AlertTriangle size={11} />, hint: 'یک بار روی نقشه کلیک کن تا محل رویداد پر شود.' },
};

const EMPTY_FORM = {
  kind: 'point', layer: 'custom', type: 'custom', title: '', description: '',
  symbol: '', color: '', lat: '', lng: '', region: '', value: '',
};

const round5 = (n) => Math.round(Number(n) * 100000) / 100000;
const validLatLng = (p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1]));

function geometryToZone(geom) {
  if (!geom) return null;
  const rings = geom.type === 'Polygon' ? [geom.coordinates?.[0]] : geom.type === 'MultiPolygon' ? geom.coordinates?.map((p) => p?.[0]) : [];
  const ring = rings?.find((r) => Array.isArray(r) && r.length >= 3);
  if (!ring) return null;
  // GeoJSON [lng,lat] → [lat,lng] و حذف تکرار نقطهٔ بستن حلقه
  const pts = ring.map((c) => [Number(c?.[1]), Number(c?.[0])]).filter(validLatLng);
  if (pts.length >= 4 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  return pts.length >= 3 ? pts : null;
}

function geometryToRoute(geom) {
  if (!geom || geom.type !== 'LineString' || !Array.isArray(geom.coordinates)) return null;
  const pts = geom.coordinates.map((c) => [Number(c?.[1]), Number(c?.[0])]).filter(validLatLng);
  if (pts.length < 2) return null;
  return { from: pts[0], to: pts[pts.length - 1], via: pts.slice(1, -1), pts };
}

function centerOfPoints(pts) {
  if (!pts?.length) return { lat: null, lng: null };
  const lat = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const lng = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return { lat: round5(lat), lng: round5(lng) };
}

function isMissingTableError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '');
  return code === '42P01' || code === 'PGRST205' || /does not exist|schema cache|relation .*country_map_annotations/i.test(msg);
}

export default function MapAdminTab({ flash: outerFlash } = {}) {
  const [countries, setCountries] = useState([]);
  const [countryId, setCountryId] = useState('');
  const [loadingCountries, setLoadingCountries] = useState(true);
  const [geo, setGeo] = useState(null);
  const [geoErr, setGeoErr] = useState('');
  const [iso, setIso] = useState('');
  const [loadingGeo, setLoadingGeo] = useState(false);
  const [annotations, setAnnotations] = useState([]);
  const [loadingAnn, setLoadingAnn] = useState(false);
  const [dbReady, setDbReady] = useState(true);
  const [loadErr, setLoadErr] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const [tool, setTool] = useState('point'); // point | zone | route | event
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [zonePoints, setZonePoints] = useState([]);
  const [routePts, setRoutePts] = useState([]);
  const [visibility, setVisibility] = useState(DEFAULT_VIS);
  const [focus, setFocus] = useState(null);
  const [selectedId, setSelectedId] = useState(null);

  const formRef = useRef(null);
  const aliveRef = useRef(true);
  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false; }; }, []);

  const flash = useCallback((msg) => {
    setNotice(msg);
    try { outerFlash?.(msg); } catch { /* ignore */ }
    window.setTimeout(() => setNotice(''), 4000);
  }, [outerFlash]);

  const selectedCountry = useMemo(() => countries.find((c) => c.id === countryId) || null, [countries, countryId]);

  /* ── بارگذاری لیست کشورها ── */
  const loadCountries = useCallback(async () => {
    setLoadingCountries(true);
    try {
      const { data, error } = await supabase.from('player_countries').select('*').order('name_fa', { ascending: true }).limit(300);
      if (!aliveRef.current) return;
      if (error) {
        setLoadErr(error.message || 'خطا در خواندن کشورها');
        setCountries([]);
        return;
      }
      const list = Array.isArray(data) ? data : [];
      setCountries(list);
      setCountryId((prev) => (prev && list.some((c) => c.id === prev) ? prev : (list[0]?.id || '')));
    } catch (e) {
      if (aliveRef.current) setLoadErr(e?.message || 'خطا در خواندن کشورها');
    } finally {
      if (aliveRef.current) setLoadingCountries(false);
    }
  }, []);

  useEffect(() => { loadCountries(); }, [loadCountries]);

  /* ── بارگذاری GeoJSON کشور انتخاب‌شده ── */
  useEffect(() => {
    let cancelled = false;
    if (!selectedCountry) { setGeo(null); setIso(''); setGeoErr(''); return undefined; }
    setLoadingGeo(true); setGeoErr(''); setGeo(null);
    loadCountryGeo(selectedCountry)
      .then(({ iso: code, geo: fc }) => {
        if (cancelled) return;
        setIso(code || '');
        setGeo(fc);
        setLoadingGeo(false);
      })
      .catch((e) => {
        if (cancelled) return;
        setGeoErr(e?.message || 'فایل GeoJSON این کشور پیدا نشد');
        setLoadingGeo(false);
      });
    return () => { cancelled = true; };
  }, [selectedCountry?.id, selectedCountry?.name_en, selectedCountry?.country_key]);

  /* ── بارگذاری حاشیه‌نگاری‌های کشور ── */
  const loadAnnotations = useCallback(async (cid) => {
    if (!cid) { setAnnotations([]); return; }
    setLoadingAnn(true);
    setLoadErr('');
    try {
      const { data, error } = await supabase.from('country_map_annotations')
        .select('*').eq('country_id', cid).order('created_at', { ascending: true });
      if (!aliveRef.current) return;
      if (error) {
        if (isMissingTableError(error)) {
          setDbReady(false);
          setAnnotations([]);
        } else {
          setDbReady(true);
          setLoadErr(error.message || 'خطا در خواندن حاشیه‌نگاری‌ها');
        }
        return;
      }
      setDbReady(true);
      setAnnotations(Array.isArray(data) ? data : []);
    } catch (e) {
      if (aliveRef.current) setLoadErr(e?.message || 'خطا در خواندن حاشیه‌نگاری‌ها');
    } finally {
      if (aliveRef.current) setLoadingAnn(false);
    }
  }, []);

  const resetDraft = useCallback(() => {
    setEditingId(null);
    setSelectedId(null);
    setForm(EMPTY_FORM);
    setZonePoints([]);
    setRoutePts([]);
  }, []);

  useEffect(() => {
    resetDraft();
    loadAnnotations(countryId);
  }, [countryId, loadAnnotations, resetDraft]);

  /* ── تبدیل حاشیه‌نگاری‌های ادمین به نشانه/محدوده/مسیر برای CountryMap ── */
  const { annMarkers, annZones, annRoutes, baseMarkers, baseRoutes } = useMemo(() => {
    const ms = []; const zs = []; const rs = [];
    for (const a of annotations || []) {
      const layer = a.layer || layerOfType(a.type);
      const meta = POINT_TYPES[a.type] || POINT_TYPES.custom;
      const item = {
        id: `ann-${a.id}`, annId: a.id, layer, type: a.type || 'custom',
        title: a.title || meta.label, desc: a.description || '',
        symbol: a.symbol || meta.icon, color: a.color || meta.color,
        kind: a.kind || 'point', meta: a.kind === 'zone' ? 'محدوده' : a.kind === 'route' ? 'مسیر' : a.kind === 'event' ? 'رویداد' : 'نشانه',
      };
      if (a.kind === 'zone') {
        const pts = geometryToZone(a.geometry);
        if (pts) zs.push({ ...item, points: pts, value: a.data?.value != null && Number.isFinite(Number(a.data.value)) ? Number(a.data.value) : null, label: a.title || a.type });
      } else if (a.kind === 'route') {
        const g = geometryToRoute(a.geometry);
        const from = g?.from || (validLatLng(a.data?.from) ? a.data.from.map(Number) : null);
        const to = g?.to || (validLatLng(a.data?.to) ? a.data.to.map(Number) : null);
        const via = g?.via || (Array.isArray(a.data?.via) ? a.data.via.filter(validLatLng).map((p) => [Number(p[0]), Number(p[1])]) : []);
        if (from && to) rs.push({ ...item, from, to, via });
      } else if (Number.isFinite(Number(a.lat)) && Number.isFinite(Number(a.lng))) {
        ms.push({ ...item, lat: Number(a.lat), lng: Number(a.lng) });
      }
    }
    // لایه‌های پایهٔ از پیش تعریف‌شده (فقط برای زمینه؛ قابل ویرایش نیستند)
    const base = baseLayersFor(iso);
    const bm = []; const br = [];
    base.resources.forEach((x) => {
      const t = POINT_TYPES[x.t] || POINT_TYPES.custom;
      bm.push({ id: x.id, layer: 'resources', type: x.t, title: x.n, desc: x.d, meta: 'لایهٔ پایه', lat: x.lat, lng: x.lng, symbol: t.icon, color: t.color });
    });
    base.facilities.forEach((x) => {
      const t = POINT_TYPES[x.t] || POINT_TYPES.custom;
      bm.push({ id: x.id, layer: 'facilities', type: x.t, title: x.n, desc: x.d, meta: 'لایهٔ پایه', lat: x.lat, lng: x.lng, symbol: t.icon, color: t.color });
    });
    base.trade.forEach((x) => {
      const t = POINT_TYPES[x.t] || POINT_TYPES.trade;
      br.push({ id: x.id, layer: 'trade', type: x.t, title: x.n, desc: x.d, from: x.from, to: x.to, via: x.via || [], color: t.color, symbol: t.icon });
    });
    return { annMarkers: ms, annZones: zs, annRoutes: rs, baseMarkers: bm, baseRoutes: br };
  }, [annotations, iso]);

  const markers = useMemo(() => [...baseMarkers, ...annMarkers], [baseMarkers, annMarkers]);
  const zones = annZones;
  const routes = useMemo(() => {
    const draft = tool === 'route' && routePts.length >= 2
      ? [{
          id: '__draft-route', layer: form.layer || 'trade', type: form.type || 'route_trade',
          title: 'مسیر در حال ترسیم', desc: `${toFa(routePts.length)} نقطه`,
          from: routePts[0], to: routePts[routePts.length - 1], via: routePts.slice(1, -1),
          color: form.color || '#38bdf8', symbol: '✏️',
        }]
      : [];
    return [...baseRoutes, ...annRoutes, ...draft];
  }, [baseRoutes, annRoutes, tool, routePts, form.layer, form.type, form.color]);

  const center = useMemo(() => outlineCenter(geo), [geo]);

  /* ── انتخاب ابزار ── */
  const chooseTool = (t) => {
    setTool(t);
    // اگر در حال ویرایش آیتمی با همان نوع هستیم، رأس‌هایش حفظ می‌شوند؛ در غیر این صورت پیش‌فرض‌های ابزار
    const kindOfTool = t === 'point' ? 'point' : t === 'event' ? 'event' : t;
    if (!editingId) {
      const defaults = t === 'zone'
        ? { kind: 'zone', layer: 'satisfaction', type: 'satisfaction_zone' }
        : t === 'route'
          ? { kind: 'route', layer: 'trade', type: 'route_trade' }
          : t === 'event'
            ? { kind: 'event', layer: 'crises', type: 'crisis' }
            : { kind: 'point', layer: 'custom', type: 'custom' };
      setForm((f) => ({ ...f, ...defaults }));
      setZonePoints([]);
      setRoutePts([]);
    } else if (form.kind !== kindOfTool) {
      // در حال ویرایش آیتمی دیگر؛ فقط ابزار عوض شد
    }
  };

  /* ── کلیک روی نقشه ── */
  const onMapClick = ({ lat, lng }) => {
    const p = [round5(lat), round5(lng)];
    const editingKind = editingId ? (annotations.find((a) => a.id === editingId)?.kind || form.kind) : null;
    if (tool === 'point' || tool === 'event') {
      const newKind = editingKind === tool ? tool : tool;
      const next = {
        ...form,
        kind: newKind,
        lat: String(p[0]),
        lng: String(p[1]),
      };
      if (!editingId) {
        if (tool === 'point' && (form.layer === 'custom' || !form.layer)) { next.layer = 'custom'; next.type = form.type || 'custom'; }
        if (tool === 'event' && (form.layer === 'crises' || !form.layer)) { next.layer = 'crises'; next.type = form.type && layerOfType(form.type) === 'crises' ? form.type : 'crisis'; }
        setEditingId(null);
      }
      setForm(next);
      flash(tool === 'event' ? '📍 محل رویداد انتخاب شد؛ عنوان و توضیح را وارد و ذخیره کن' : '📍 مختصات نشانه انتخاب شد؛ عنوان و توضیح را وارد و ذخیره کن');
      window.setTimeout(() => { try { formRef.current?.querySelector('input[data-field="title"]')?.focus(); } catch { /* ignore */ } }, 60);
      return;
    }
    if (tool === 'zone') {
      if (!editingId || form.kind !== 'zone') {
        if (form.kind !== 'zone') {
          setEditingId(null);
          setForm((f) => ({ ...f, kind: 'zone', layer: f.layer && f.layer !== 'custom' ? f.layer : 'satisfaction', type: f.kind === 'zone' ? f.type : 'satisfaction_zone' }));
        }
      }
      setZonePoints((pts) => (pts.length >= 40 ? pts : [...pts, p]));
      return;
    }
    if (tool === 'route') {
      if (!editingId || form.kind !== 'route') {
        if (form.kind !== 'route') {
          setEditingId(null);
          setForm((f) => ({ ...f, kind: 'route', layer: f.layer === 'custom' || f.kind !== 'route' ? 'trade' : f.layer, type: f.kind === 'route' ? f.type : 'route_trade' }));
        }
        setRoutePts((pts) => (pts.length >= 40 ? pts : [...pts, p]));
      } else {
        setRoutePts((pts) => (pts.length >= 40 ? pts : [...pts, p]));
      }
      return;
    }
  };

  /* ── انتخاب حاشیه‌نگاری از روی نقشه ── */
  const onSelect = (item) => {
    if (!item) return;
    if (!item.annId) {
      // لایهٔ پایه — فقط اطلاعات
      if (item.title) flash(`ℹ️ ${item.title}${item.desc ? ` — ${item.desc}` : ''} (لایهٔ پایه؛ قابل ویرایش نیست)`);
      return;
    }
    const a = annotations.find((x) => x.id === item.annId);
    if (!a) return;
    setEditingId(a.id);
    setSelectedId(item.id);
    setForm({
      kind: a.kind || 'point',
      layer: a.layer || layerOfType(a.type),
      type: a.type || 'custom',
      title: a.title || '',
      description: a.description || '',
      symbol: a.symbol || '',
      color: a.color || '',
      lat: a.lat != null ? String(a.lat) : '',
      lng: a.lng != null ? String(a.lng) : '',
      region: a.data?.region || '',
      value: a.data?.value != null ? String(a.data.value) : '',
    });
    let zPts = []; let rPts = [];
    if (a.kind === 'zone') {
      zPts = geometryToZone(a.geometry) || [];
      if (!zPts.length) {
        const c = Number.isFinite(Number(a.lat)) && Number.isFinite(Number(a.lng)) ? { lat: Number(a.lat), lng: Number(a.lng) } : centerOfPoints([]);
        if (c.lat != null) zPts = [];
      }
      setZonePoints(zPts);
      setRoutePts([]);
      setTool('zone');
      if (Number.isFinite(Number(a.lat)) && Number.isFinite(Number(a.lng))) setFocus({ lat: Number(a.lat), lng: Number(a.lng), zoom: 7, ts: Date.now() });
    } else if (a.kind === 'route') {
      const g = geometryToRoute(a.geometry);
      const from = g?.from || (validLatLng(a.data?.from) ? a.data.from.map(Number) : null);
      const to = g?.to || (validLatLng(a.data?.to) ? a.data.to.map(Number) : null);
      const via = g?.via || (Array.isArray(a.data?.via) ? a.data.via.filter(validLatLng).map((p) => [Number(p[0]), Number(p[1])]) : []);
      rPts = from && to ? [from, ...via, to] : [];
      setRoutePts(rPts);
      setZonePoints([]);
      setTool('route');
      if (from) setFocus({ lat: centerOfPoints(rPts).lat, lng: centerOfPoints(rPts).lng, zoom: 6, ts: Date.now() });
    } else {
      setZonePoints([]);
      setRoutePts([]);
      setTool(a.kind === 'event' ? 'event' : 'point');
      if (Number.isFinite(Number(a.lat)) && Number.isFinite(Number(a.lng))) setFocus({ lat: Number(a.lat), lng: Number(a.lng), zoom: 7, ts: Date.now() });
    }
    window.setTimeout(() => { try { formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch { /* ignore */ } }, 60);
    flash('✏️ برای ویرایش، فیلدها را تغییر بده و «ذخیره» را بزن');
  };

  const setField = (key, val) => {
    setForm((f) => {
      const next = { ...f, [key]: val };
      if (key === 'type') {
        const meta = POINT_TYPES[val];
        if (meta?.layer) next.layer = meta.layer;
        if (meta && !f.color) next.color = meta.color;
      }
      return next;
    });
  };

  /* ── ذخیره (ایجاد/ویرایش) ── */
  const saveAnnotation = async () => {
    if (busy) return;
    if (!countryId) return flash('ابتدا کشور را انتخاب کن');
    if (!dbReady) return flash('⚠️ جدول country_map_annotations در دسترس نیست؛ ابتدا مهاجرت ۱۳ را اجرا کن');
    const kind = form.kind || 'point';
    const type = form.type || 'custom';
    const layer = form.layer || layerOfType(type);
    const title = form.title.trim();
    if (!title) return flash('عنوان را وارد کن');
    if (!POINT_TYPES[type]) return flash('نوع نامعتبر است');

    let lat = form.lat === '' ? null : Number(form.lat);
    let lng = form.lng === '' ? null : Number(form.lng);
    let geometry = null;
    const data = {};
    if (form.region.trim()) data.region = form.region.trim().slice(0, 80);
    if (form.value !== '' && Number.isFinite(Number(form.value))) data.value = Math.max(0, Math.min(100, Number(form.value)));

    if (kind === 'point' || kind === 'event') {
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        return flash('مختصات معتبر نیست؛ با کلیک روی نقشه نقطه را انتخاب کن');
      }
    } else if (kind === 'zone') {
      if (zonePoints.length < 3) return flash('محدوده باید حداقل ۳ رأس داشته باشد؛ روی نقشه کلیک کن');
      const ring = [...zonePoints.map(([a, b]) => [round5(b), round5(a)]), [round5(zonePoints[0][1]), round5(zonePoints[0][0])]];
      geometry = { type: 'Polygon', coordinates: [ring] };
      const c = centerOfPoints(zonePoints);
      lat = c.lat; lng = c.lng;
    } else if (kind === 'route') {
      if (routePts.length < 2) return flash('مسیر باید حداقل ۲ نقطه داشته باشد؛ روی نقشه کلیک کن');
      geometry = { type: 'LineString', coordinates: routePts.map(([a, b]) => [round5(b), round5(a)]) };
      data.from = routePts[0];
      data.to = routePts[routePts.length - 1];
      data.via = routePts.slice(1, -1);
      lat = routePts[0][0]; lng = routePts[0][1];
    }

    const payload = {
      country_id: countryId,
      layer, kind, type,
      title: title.slice(0, 120),
      description: form.description.trim().slice(0, 600),
      symbol: form.symbol.trim().slice(0, 8) || null,
      color: /^#[0-9a-fA-F]{3,8}$/.test(form.color.trim()) ? form.color.trim() : null,
      lat: lat == null || Number.isNaN(lat) ? null : round5(lat),
      lng: lng == null || Number.isNaN(lng) ? null : round5(lng),
      geometry,
      data,
    };

    setBusy(true);
    try {
      let saved = null;
      if (editingId) {
        const { data: row, error } = await supabase.from('country_map_annotations').update(payload).eq('id', editingId).select('*').maybeSingle();
        if (error) {
          setBusy(false);
          return flash(`❌ ${isMissingTableError(error) ? 'جدول country_map_annotations در دسترس نیست؛ مهاجرت ۱۳ را اجرا کن' : error.message}`);
        }
        saved = row;
        flash('✅ حاشیه‌نگاری ویرایش شد');
      } else {
        const { data: row, error } = await supabase.from('country_map_annotations').insert(payload).select('*').maybeSingle();
        if (error) {
          setBusy(false);
          if (isMissingTableError(error)) setDbReady(false);
          return flash(`❌ ${isMissingTableError(error) ? 'جدول country_map_annotations در دسترس نیست؛ مهاجرت ۱۳ را اجرا کن' : (error.code === '42501' || /row-level security|permission/i.test(error.message || '') ? 'دسترسی ادمین برای ثبت روی نقشه لازم است (RLS)' : error.message)}`);
        }
        saved = row;
        flash('✅ حاشیه‌نگاری جدید روی نقشه ثبت شد');
      }
      if (!aliveRef.current) return;
      if (saved) setAnnotations((prev) => (editingId ? prev.map((a) => (a.id === saved.id ? saved : a)) : [...prev, saved]));
      else await loadAnnotations(countryId);
      resetDraft();
      setTool('point');
      setForm({ ...EMPTY_FORM });
    } catch (e) {
      flash(`❌ ${e?.message || 'خطای غیرمنتظره در ذخیره'}`);
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  const deleteAnnotation = async (id) => {
    if (!id || busy) return;
    if (typeof window !== 'undefined' && !window.confirm('این حاشیه‌نگاری از روی نقشه حذف شود؟')) return;
    setBusy(true);
    try {
      const { error } = await supabase.from('country_map_annotations').delete().eq('id', id);
      if (error) {
        setBusy(false);
        return flash(`❌ ${isMissingTableError(error) ? 'جدول در دسترس نیست' : (error.code === '42501' ? 'فقط ادمین اجازهٔ حذف دارد' : error.message)}`);
      }
      if (!aliveRef.current) return;
      setAnnotations((prev) => prev.filter((a) => a.id !== id));
      if (editingId === id) resetDraft();
      flash('🗑 حاشیه‌نگاری حذف شد');
    } catch (e) {
      flash(`❌ ${e?.message || 'خطا در حذف'}`);
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  const errBanner = !dbReady
    ? 'جدول country_map_annotations در دسترس نیست؛ فایل supabase/13_country_map_scenario_studio.sql را اجرا کن. نقشهٔ پایه و لایه‌های از پیش تعریف‌شده هنوز نمایش داده می‌شوند.'
    : (loadErr ? `خطا: ${loadErr}` : '');

  return (
    <div className="space-y-4" dir="rtl">
      <style>{`
        .nx-admin-map .leaflet-container { border-radius: 12px; }
      `}</style>

      {notice && (
        <div className="pointer-events-none fixed left-1/2 top-24 z-[16050] -translate-x-1/2">
          <div className={cn('border border-amber-400/50 bg-[#0a0c08]/95 px-4 py-2 text-xs font-bold text-amber-100 shadow-[0_0_30px_rgba(251,191,36,.3)]', CLIP_SM)}>{notice}</div>
        </div>
      )}

      {/* هدر */}
      <div className={cn('relative border border-amber-400/30 bg-[#0a0c08]/90 p-4 md:p-5', CLIP)}>
        <span className="pointer-events-none absolute left-2 top-2 h-4 w-4 border-l-2 border-t-2 border-amber-400/60" />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2 font-display text-[9px] uppercase tracking-[0.35em] text-amber-400/80">
              <MapIcon size={12} /> پنل ادمین // نقشهٔ ماهواره‌ای کشورها
            </p>
            <h2 className="mt-1 font-display text-lg font-black text-white md:text-xl">
              ثبت و ویرایش نقاط، محدوده‌ها، مسیرها و رویدادهای نقشه
            </h2>
            <p className="mt-1 text-[10px] leading-5 text-slate-400">
              با کلیک روی نقشه، نشانه/محدوده/مسیر/رویداد ثبت کن؛ خواندن برای همهٔ کاربران واردشده و نوشتن فقط برای ادمین است (RLS).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={countryId}
              onChange={(e) => setCountryId(e.target.value)}
              disabled={loadingCountries || !countries.length}
              className="min-w-[180px] rounded-lg border border-cyan-400/30 bg-black/50 px-3 py-2 text-[11px] font-bold text-cyan-100 outline-none focus:border-cyan-400/60"
            >
              {loadingCountries && <option value="">در حال خواندن کشورها…</option>}
              {!loadingCountries && !countries.length && <option value="">کشوری در player_countries نیست</option>}
              {countries.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.flag || '🏳️'} {c.name_fa || c.name_en || 'کشور'}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => { loadCountries(); loadAnnotations(countryId); flash('🔄 داده‌های نقشه تازه شد'); }}
              className={cn('flex items-center gap-1.5 border border-cyan-400/40 bg-cyan-400/10 px-3 py-2 text-[10px] font-black text-cyan-200 transition hover:bg-cyan-400/20', CLIP_SM)}
            >
              <RefreshCw size={12} /> تازه‌سازی
            </button>
            {center && (
              <button
                type="button"
                onClick={() => setFocus({ lat: center.lat, lng: center.lng, zoom: 5, ts: Date.now() })}
                className={cn('flex items-center gap-1.5 border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-[10px] font-black text-amber-200 transition hover:bg-amber-400/20', CLIP_SM)}
              >
                <LocateFixed size={12} /> مرکز کشور
              </button>
            )}
          </div>
        </div>
      </div>

      {errBanner && (
        <div className={cn('flex items-start gap-2 border px-3 py-2 text-[10px] font-bold leading-5', CLIP_SM, dbReady ? 'border-red-400/40 bg-red-400/10 text-red-200' : 'border-amber-400/40 bg-amber-400/10 text-amber-200')}>
          <Info size={13} className="mt-0.5 shrink-0" /> <span>{errBanner}</span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* ستون نقشه */}
        <div className="min-w-0 space-y-3">
          {/* نوار ابزار */}
          <div className={cn('flex flex-wrap items-center gap-1.5 border border-white/10 bg-[#0a0c08]/85 p-2.5', CLIP_SM)}>
            {(Object.keys(KIND_LABELS)).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => chooseTool(k)}
                className={cn(
                  'flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[10px] font-black transition',
                  tool === k
                    ? 'border-amber-300/70 bg-amber-400/20 text-amber-100 shadow-[0_0_14px_rgba(251,191,36,.3)]'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-amber-400/40 hover:text-white',
                )}
              >
                {KIND_LABELS[k].icon} {KIND_LABELS[k].label}
              </button>
            ))}
            <span className="mr-auto text-[9px] text-slate-500">{KIND_LABELS[tool]?.hint}</span>
          </div>

          {/* نقشه */}
          <div className={cn('nx-admin-map relative overflow-hidden border border-amber-400/25 bg-[#05070d]', CLIP)}>
            {loadingGeo && (
              <div className="grid h-[460px] place-items-center">
                <div className="text-center">
                  <div className="mx-auto mb-3 h-10 w-10 animate-spin rounded-full border-4 border-amber-400 border-t-transparent" />
                  <p className="text-xs text-slate-400">در حال بارگذاری مرزهای واقعی کشور…</p>
                </div>
              </div>
            )}
            {!loadingGeo && geoErr && (
              <div className="grid h-[320px] place-items-center px-6 text-center">
                <div>
                  <p className="text-sm font-black text-red-300">⚠️ {geoErr}</p>
                  <p className="mt-2 text-[10px] leading-5 text-slate-500">فایل‌های GeoJSON در <span dir="ltr" className="font-mono">public/geo/country/</span> قرار دارند.</p>
                </div>
              </div>
            )}
            {!loadingGeo && !geoErr && geo && (
              <CountryMap
                geo={geo}
                markers={markers}
                zones={zones}
                routes={routes}
                layerVisibility={visibility}
                selectedId={selectedId}
                onSelect={onSelect}
                baseView="satellite"
                onMapClick={onMapClick}
                draftZone={tool === 'zone' ? zonePoints : null}
                draftRoute={tool === 'route' && routePts.length === 1 ? { from: routePts[0], to: routePts[0] } : null}
                focus={focus}
                showAdmin1
                heightClass="h-[56vh] min-h-[420px] lg:h-[620px]"
              />
            )}

            {/* وضعیت ابزار روی نقشه */}
            <div className="pointer-events-none absolute bottom-3 right-3 z-[500] flex flex-wrap gap-1.5">
              <span className="rounded-lg border border-cyan-400/30 bg-black/75 px-2.5 py-1 font-mono text-[10px] text-cyan-200 backdrop-blur-md">
                {tool === 'zone'
                  ? `${toFa(zonePoints.length)} رأس محدوده${zonePoints.length < 3 ? ' (حداقل ۳)' : ''}`
                  : tool === 'route'
                    ? `${toFa(routePts.length)} نقطهٔ مسیر${routePts.length < 2 ? ' (حداقل ۲)' : ''}`
                    : form.lat !== '' && form.lng !== ''
                      ? `${Number(form.lat).toFixed(4)}° , ${Number(form.lng).toFixed(4)}°`
                      : 'برای انتخاب نقطه روی نقشه کلیک کن'}
              </span>
            </div>
          </div>

          {/* کنترل لایه‌ها */}
          <div className={cn('flex flex-wrap items-center gap-1.5 border border-white/10 bg-[#0a0c08]/85 p-2.5', CLIP_SM)}>
            <span className="flex items-center gap-1 text-[9px] font-black text-slate-400"><Layers size={11} /> لایه‌ها:</span>
            {ALL_LAYERS.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => setVisibility((v) => ({ ...v, [l.id]: !v[l.id] }))}
                className={cn(
                  'rounded-md border px-2 py-1 text-[9px] font-bold transition',
                  visibility[l.id]
                    ? 'border-cyan-400/40 bg-cyan-400/10 text-cyan-100'
                    : 'border-white/10 bg-white/[0.02] text-slate-500 hover:text-slate-300',
                )}
              >
                {l.icon} {l.short}
              </button>
            ))}
          </div>
        </div>

        {/* پنل فرم و لیست */}
        <div className="min-w-0 space-y-3">
          <div ref={formRef} className={cn('border border-cyan-400/25 bg-[#0a0c08]/90 p-4', CLIP_SM)}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[11px] font-black text-cyan-200">
                {editingId ? <Pencil size={12} /> : <Plus size={12} />}
                {editingId ? 'ویرایش حاشیه‌نگاری انتخاب‌شده' : `ثبت ${KIND_LABELS[tool]?.label || 'نشانهٔ جدید'}`}
              </p>
              {editingId && (
                <button type="button" onClick={resetDraft} className="rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[9px] font-bold text-slate-300 hover:text-white">
                  <X size={10} className="ml-1 inline" /> انصراف از ویرایش
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[9px] font-bold text-slate-400">نوع (kind)</span>
                <select
                  value={form.kind}
                  onChange={(e) => { setField('kind', e.target.value); if (!editingId) setTool(e.target.value); }}
                  disabled={Boolean(editingId)}
                  className="mt-1 w-full rounded-md border border-white/10 bg-black/45 px-2 py-1.5 text-[10px] text-white outline-none focus:border-cyan-400/50 disabled:opacity-60"
                >
                  {Object.entries(KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-[9px] font-bold text-slate-400">لایه</span>
                <select
                  value={form.layer}
                  onChange={(e) => setField('layer', e.target.value)}
                  className="mt-1 w-full rounded-md border border-white/10 bg-black/45 px-2 py-1.5 text-[10px] text-white outline-none focus:border-cyan-400/50"
                >
                  {ALL_LAYERS.map((l) => <option key={l.id} value={l.id}>{l.icon} {l.label}</option>)}
                </select>
              </label>
            </div>

            <label className="mt-2 block">
              <span className="text-[9px] font-bold text-slate-400">نوع نماد (type)</span>
              <select
                value={form.type}
                onChange={(e) => setField('type', e.target.value)}
                className="mt-1 w-full rounded-md border border-white/10 bg-black/45 px-2 py-1.5 text-[10px] text-white outline-none focus:border-cyan-400/50"
              >
                {!POINT_TYPES[form.type] && <option value={form.type}>{form.type}</option>}
                {Object.entries(POINT_TYPES).map(([k, v]) => (
                  <option key={k} value={k}>{v.icon} {v.label} ({v.layer})</option>
                ))}
              </select>
            </label>

            <label className="mt-2 block">
              <span className="text-[9px] font-bold text-slate-400">عنوان *</span>
              <input
                data-field="title"
                value={form.title}
                onChange={(e) => setField('title', e.target.value)}
                maxLength={120}
                placeholder="مثلاً میدان نفتی / منطقهٔ عملیاتی / رویداد محلی"
                className="mt-1 w-full rounded-md border border-white/10 bg-black/45 px-3 py-2 text-[11px] text-white outline-none placeholder:text-slate-600 focus:border-cyan-400/50"
              />
            </label>

            <label className="mt-2 block">
              <span className="text-[9px] font-bold text-slate-400">توضیح</span>
              <textarea
                value={form.description}
                onChange={(e) => setField('description', e.target.value)}
                rows={2}
                maxLength={600}
                placeholder="توضیح کوتاه برای نمایش در تولتیپ نقشه و بازیکنان…"
                className="mt-1 w-full resize-none rounded-md border border-white/10 bg-black/45 px-3 py-2 text-[11px] leading-5 text-white outline-none placeholder:text-slate-600 focus:border-cyan-400/50"
              />
            </label>

            <div className="mt-2 grid grid-cols-3 gap-2">
              <label className="block">
                <span className="text-[9px] font-bold text-slate-400">نماد (ایموجی)</span>
                <input
                  value={form.symbol}
                  onChange={(e) => setField('symbol', e.target.value)}
                  maxLength={8}
                  placeholder={POINT_TYPES[form.type]?.icon || '📍'}
                  className="mt-1 w-full rounded-md border border-white/10 bg-black/45 px-2 py-1.5 text-center text-[13px] text-white outline-none focus:border-cyan-400/50"
                />
              </label>
              <label className="block">
                <span className="text-[9px] font-bold text-slate-400">رنگ</span>
                <div className="mt-1 flex items-center gap-1.5">
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(form.color) ? form.color : (POINT_TYPES[form.type]?.color || '#e879f9')}
                    onChange={(e) => setField('color', e.target.value)}
                    className="h-7 w-8 cursor-pointer rounded border border-white/10 bg-black/45"
                  />
                  <input
                    dir="ltr"
                    value={form.color}
                    onChange={(e) => setField('color', e.target.value)}
                    placeholder={POINT_TYPES[form.type]?.color || '#e879f9'}
                    className="w-full rounded-md border border-white/10 bg-black/45 px-2 py-1.5 font-mono text-[9px] text-white outline-none focus:border-cyan-400/50"
                  />
                </div>
              </label>
              <label className="block">
                <span className="text-[9px] font-bold text-slate-400">مقدار رضایت (٪)</span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={form.value}
                  onChange={(e) => setField('value', e.target.value)}
                  placeholder="اختیاری"
                  className="mt-1 w-full rounded-md border border-white/10 bg-black/45 px-2 py-1.5 text-[10px] text-white outline-none focus:border-cyan-400/50"
                />
              </label>
            </div>

            <div className="mt-2 grid grid-cols-3 gap-2">
              <label className="block">
                <span className="text-[9px] font-bold text-slate-400">عرض (lat)</span>
                <input
                  dir="ltr"
                  type="number"
                  step="0.00001"
                  value={form.lat}
                  onChange={(e) => setField('lat', e.target.value)}
                  disabled={form.kind === 'zone' || form.kind === 'route'}
                  className="mt-1 w-full rounded-md border border-white/10 bg-black/45 px-2 py-1.5 font-mono text-[10px] text-cyan-200 outline-none focus:border-cyan-400/50 disabled:opacity-50"
                />
              </label>
              <label className="block">
                <span className="text-[9px] font-bold text-slate-400">طول (lng)</span>
                <input
                  dir="ltr"
                  type="number"
                  step="0.00001"
                  value={form.lng}
                  onChange={(e) => setField('lng', e.target.value)}
                  disabled={form.kind === 'zone' || form.kind === 'route'}
                  className="mt-1 w-full rounded-md border border-white/10 bg-black/45 px-2 py-1.5 font-mono text-[10px] text-cyan-200 outline-none focus:border-cyan-400/50 disabled:opacity-50"
                />
              </label>
              <label className="block">
                <span className="text-[9px] font-bold text-slate-400">نام منطقه (اختیاری)</span>
                <input
                  value={form.region}
                  onChange={(e) => setField('region', e.target.value)}
                  maxLength={80}
                  placeholder="برای اتصال به رضایت منطقه"
                  className="mt-1 w-full rounded-md border border-white/10 bg-black/45 px-2 py-1.5 text-[10px] text-white outline-none placeholder:text-slate-600 focus:border-cyan-400/50"
                />
              </label>
            </div>

            {(form.kind === 'zone' || form.kind === 'route') && (
              <div className="mt-2 rounded-md border border-amber-400/20 bg-amber-400/[0.04] p-2">
                <p className="text-[9px] leading-4 text-amber-200/90">
                  {form.kind === 'zone'
                    ? `${toFa(zonePoints.length)} رأس ثبت شده. با ابزار «محدوده» روی نقشه کلیک کن تا رأس اضافه شود.`
                    : `${toFa(routePts.length)} نقطه ثبت شده. نقطهٔ اول مبدأ، آخری مقصد و بقیه نقاط میانی‌اند.`}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => (form.kind === 'zone' ? setZonePoints((p) => p.slice(0, -1)) : setRoutePts((p) => p.slice(0, -1)))}
                    disabled={(form.kind === 'zone' ? zonePoints.length : routePts.length) === 0}
                    className="flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[9px] font-bold text-slate-300 hover:text-white disabled:opacity-40"
                  >
                    <Undo2 size={10} /> حذف آخرین
                  </button>
                  <button
                    type="button"
                    onClick={() => (form.kind === 'zone' ? setZonePoints([]) : setRoutePts([]))}
                    disabled={(form.kind === 'zone' ? zonePoints.length : routePts.length) === 0}
                    className="flex items-center gap-1 rounded-md border border-red-400/30 bg-red-400/10 px-2 py-1 text-[9px] font-bold text-red-200 hover:bg-red-400/20 disabled:opacity-40"
                  >
                    <Trash2 size={10} /> پاک‌کردن همه
                  </button>
                </div>
              </div>
            )}

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={saveAnnotation}
                disabled={busy || !dbReady}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-emerald-400/45 bg-emerald-400/15 py-2 text-[11px] font-black text-emerald-100 transition hover:bg-emerald-400/25 disabled:opacity-50"
              >
                {editingId ? <Check size={13} /> : <Save size={13} />}
                {busy ? 'در حال ذخیره…' : editingId ? 'ذخیرهٔ ویرایش' : 'ثبت روی نقشه'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={() => deleteAnnotation(editingId)}
                  disabled={busy}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-red-400/45 bg-red-400/10 px-3 py-2 text-[11px] font-black text-red-200 transition hover:bg-red-400/20 disabled:opacity-50"
                >
                  <Trash2 size={13} /> حذف
                </button>
              )}
            </div>
            <p className="mt-1.5 text-[8px] leading-4 text-slate-500">
              برای ویرایش، در حالت انتخاب (بدون کلیک روی نقشه) روی نشانه/محدوده/مسیر کلیک کن یا از لیست زیر انتخاب کن.
            </p>
          </div>

          {/* لیست حاشیه‌نگاری‌های ثبت‌شده */}
          <div className={cn('border border-white/10 bg-[#0a0c08]/85 p-3', CLIP_SM)}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-[10px] font-black text-slate-300">
                حاشیه‌نگاری‌های ثبت‌شده ({toFa(annotations.length)})
              </p>
              {loadingAnn && <RefreshCw size={11} className="animate-spin text-cyan-300" />}
            </div>
            {!annotations.length && !loadingAnn && (
              <p className="text-[9px] leading-4 text-slate-500">
                هنوز حاشیه‌نگاری‌ای برای این کشور ثبت نشده است. با ابزارهای بالا اولین نشانه/محدوده را اضافه کن.
              </p>
            )}
            <div className="space-y-1.5">
              {annotations.map((a) => {
                const meta = POINT_TYPES[a.type] || POINT_TYPES.custom;
                const active = editingId === a.id;
                return (
                  <div
                    key={a.id}
                    className={cn(
                      'flex items-start justify-between gap-2 rounded-md border px-2.5 py-2 transition',
                      active ? 'border-amber-400/50 bg-amber-400/10' : 'border-white/10 bg-white/[0.025]',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onSelect({ annId: a.id, ...a })}
                      className="min-w-0 flex-1 text-right"
                    >
                      <p className="truncate text-[10px] font-bold text-white">
                        <span className="ml-1">{a.symbol || meta.icon || '📍'}</span>
                        {a.title || meta.label}
                        {a.kind !== 'point' && (
                          <span className="mr-1.5 rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[8px] font-normal text-slate-400">
                            {KIND_LABELS[a.kind]?.label || a.kind}
                          </span>
                        )}
                      </p>
                      <p className="truncate text-[9px] text-slate-500">
                        {a.description || `${meta.label} • لایهٔ ${a.layer}`}
                      </p>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onSelect({ annId: a.id, ...a })}
                        title="ویرایش"
                        className="rounded-md border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:text-amber-200"
                      >
                        <Pencil size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteAnnotation(a.id)}
                        disabled={busy}
                        title="حذف"
                        className="rounded-md border border-white/10 bg-white/5 p-1.5 text-slate-400 hover:text-red-300 disabled:opacity-40"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
