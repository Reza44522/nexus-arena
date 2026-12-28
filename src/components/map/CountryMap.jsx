/* ═══════════════════════════════════════════════════════════════
   NEXUS ARENA — CountryMap: نقشهٔ Leaflet مشترک برای نقشهٔ کشور،
   میز طراحی سناریو و ابزار ادمین.
   • مرز GeoJSON واقعی کشور/استان‌ها/جزایر با هالهٔ نورانی
   • نماهای ماهواره‌ای / سیاسی / توپوگرافی
   • نشانه‌ها، محدوده‌ها، مسیرها با کلیک و انتخاب
   • انتخاب نقطه/رأس روی نقشه با onMapClick
   ═══════════════════════════════════════════════════════════════ */
import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  TILE_VIEWS, countryOutline, admin1Features, outlineCenter, satColor, escHtml,
} from '../../lib/countryMap';
import { POINT_TYPES } from '../../data/mapLayers';
import { cn } from '../../utils/cn';

const PIN_CSS = `
.nx-map-wrap .leaflet-container { background:#05070d; font-family: inherit; }
.nx-map-wrap .leaflet-control-attribution { background:rgba(4,8,14,.72) !important; color:#94a3b8 !important; font-size:9px; direction:ltr; padding:2px 6px; border-radius:6px 0 0 0; }
.nx-map-wrap .leaflet-control-attribution a { color:#7dd3fc !important; }
.nx-map-wrap .leaflet-bar { border:1px solid rgba(251,191,36,.28) !important; box-shadow:0 6px 18px rgba(0,0,0,.45) !important; border-radius:8px; overflow:hidden; }
.nx-map-wrap .leaflet-bar a { background:rgba(8,12,10,.9) !important; color:#fde68a !important; border-bottom-color:rgba(255,255,255,.08) !important; }
.nx-map-wrap .leaflet-bar a:hover { background:rgba(251,191,36,.16) !important; }
.nx-map-tip { background:rgba(5,9,16,.96) !important; color:#f8fafc !important; border:1px solid rgba(251,191,36,.45) !important; border-radius:10px !important; box-shadow:0 10px 30px rgba(0,0,0,.55) !important; padding:7px 10px !important; direction:rtl; text-align:right; font-size:11px; line-height:1.6; max-width:230px; }
.nx-map-tip::before { display:none !important; }
.nx-map-tip b { color:#fde68a; font-weight:800; }
.nx-map-tip small { display:block; color:#94a3b8; font-size:9px; margin-top:2px; }
.nx-map-pin-wrap { background:transparent !important; border:none !important; }
.nx-map-pin { --pin:#fbbf24; width:30px; height:30px; border-radius:50%; display:grid; place-items:center; background:radial-gradient(circle at 35% 28%, rgba(255,255,255,.28), transparent 45%), color-mix(in srgb, var(--pin) 28%, #05070d); border:2px solid var(--pin); box-shadow:0 0 0 2px rgba(0,0,0,.45), 0 0 14px color-mix(in srgb, var(--pin) 60%, transparent); font-size:14px; cursor:pointer; transition:transform .15s ease, box-shadow .15s ease; }
.nx-map-pin:hover { transform:scale(1.14); }
.nx-map-pin.is-sel { box-shadow:0 0 0 2px #fff, 0 0 22px var(--pin), 0 0 0 7px color-mix(in srgb, var(--pin) 25%, transparent); transform:scale(1.18); }
.nx-map-pin.is-draft { border-style:dashed; }
.nx-map-wrap.is-picking .leaflet-container { cursor:crosshair !important; }
@keyframes nxPinPulse { 0%,100% { box-shadow:0 0 0 2px #fff, 0 0 14px var(--pin); } 50% { box-shadow:0 0 0 2px #fff, 0 0 26px var(--pin), 0 0 0 9px color-mix(in srgb, var(--pin) 22%, transparent); } }
.nx-map-pin.is-sel { animation:nxPinPulse 1.6s ease-in-out infinite; }
`;

function pinIcon(marker, selected = false, draft = false) {
  const meta = POINT_TYPES[marker.type] || POINT_TYPES.custom;
  const color = marker.color || meta.color || '#fbbf24';
  const symbol = marker.symbol || meta.icon || '📍';
  return L.divIcon({
    className: 'nx-map-pin-wrap',
    html: `<div class="nx-map-pin${selected ? ' is-sel' : ''}${draft ? ' is-draft' : ''}" style="--pin:${escHtml(color)}"><span>${escHtml(symbol)}</span></div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    tooltipAnchor: [0, -16],
  });
}

function tooltipHtml(title, desc, meta) {
  const t = escHtml(title || 'نقطهٔ نقشه');
  const d = desc ? `<small>${escHtml(desc)}</small>` : '';
  const m = meta ? `<small>${escHtml(meta)}</small>` : '';
  return `<b>${t}</b>${d}${m}`;
}

export default function CountryMap({
  geo,
  markers = [],
  zones = [],
  routes = [],
  layerVisibility = {},
  selectedId = null,
  onSelect = null,
  baseView = 'satellite',
  onMapClick = null,
  draftZone = null,
  draftRoute = null,
  focus = null,
  showAdmin1 = true,
  satisfaction = null,
  className = '',
  heightClass = 'h-[420px]',
}) {
  const mapElRef = useRef(null);
  const wrapRef = useRef(null);
  const mapRef = useRef(null);
  const baseTileRef = useRef(null);
  const labelTileRef = useRef(null);
  const countryLayersRef = useRef(null);
  const adminLayerRef = useRef(null);
  const markersGroupRef = useRef(null);
  const zonesGroupRef = useRef(null);
  const routesGroupRef = useRef(null);
  const draftGroupRef = useRef(null);
  const clickRef = useRef(onMapClick);
  const selectRef = useRef(onSelect);
  const boundsRef = useRef(null);
  const lastGeoRef = useRef(null);

  clickRef.current = onMapClick;
  selectRef.current = onSelect;

  const outlineFc = useMemo(() => countryOutline(geo), [geo]);
  const center = useMemo(() => outlineCenter(geo), [geo]);

  /* ── ساخت نقشه هنگام بارگذاری GeoJSON کشور ── */
  useEffect(() => {
    if (!mapElRef.current || !geo || !outlineFc) return undefined;
    if (mapRef.current) return undefined;
    const map = L.map(mapElRef.current, {
      zoomControl: false,
      attributionControl: true,
      minZoom: 2,
      maxZoom: 16,
      preferCanvas: false,
      doubleClickZoom: true,
    });
    map.attributionControl.setPrefix(false);
    map.setView([center.lat, center.lng], 4);
    L.control.zoom({ position: 'bottomleft' }).addTo(map);
    mapRef.current = map;

    markersGroupRef.current = L.layerGroup().addTo(map);
    zonesGroupRef.current = L.layerGroup().addTo(map);
    routesGroupRef.current = L.layerGroup().addTo(map);
    draftGroupRef.current = L.layerGroup().addTo(map);
    adminLayerRef.current = L.layerGroup().addTo(map);

    // هالهٔ نورانی + مرز کشور
    const glow = L.geoJSON(outlineFc, { interactive: false, style: { color: '#f59e0b', weight: 10, opacity: 0.2, fill: false } }).addTo(map);
    const border = L.geoJSON(outlineFc, {
      interactive: false,
      style: { color: '#fbbf24', weight: 2, opacity: 0.95, fillColor: '#fbbf24', fillOpacity: 0.04 },
    }).addTo(map);
    const inner = L.geoJSON(outlineFc, {
      interactive: false,
      style: { color: '#fef3c7', weight: 0.7, opacity: 0.55, fill: false, dashArray: '1 6' },
    }).addTo(map);
    countryLayersRef.current = { glow, border, inner };
    const b = border.getBounds();
    if (b.isValid()) {
      boundsRef.current = b;
      map.fitBounds(b, { padding: [26, 26], maxZoom: 6.5, animate: false });
    }

    map.on('click', (e) => {
      if (typeof clickRef.current === 'function') clickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng });
    });

    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => { try { map.invalidateSize(); } catch { /* ignore */ } });
      ro.observe(mapElRef.current);
    }
    // اگر GeoJSON کشور عوض شد، نقشهٔ قبلی پاک شود
    lastGeoRef.current = geo;

    return () => {
      if (ro) ro.disconnect();
      try { map.remove(); } catch { /* ignore */ }
      mapRef.current = null;
      markersGroupRef.current = null;
      zonesGroupRef.current = null;
      routesGroupRef.current = null;
      draftGroupRef.current = null;
      adminLayerRef.current = null;
      countryLayersRef.current = null;
      baseTileRef.current = null;
      labelTileRef.current = null;
      boundsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo]);

  /* ── تغییر کشور: پاک‌سازی نقشهٔ قبلی (map effect با geo جدید از نو می‌سازد) ── */
  useEffect(() => () => {
    // cleanup در effect اصلی انجام می‌شود؛ این effect فقط برای هم‌گام‌سازی چرخهٔ عمر است
  }, [geo]);

  /* ── لایه‌های پایه (ماهواره‌ای / سیاسی / توپوگرافی) ── */
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const removeTile = (t) => { if (t) { try { map.removeLayer(t); } catch { /* ignore */ } } };
    removeTile(baseTileRef.current);
    removeTile(labelTileRef.current);
    baseTileRef.current = null;
    labelTileRef.current = null;
    const view = TILE_VIEWS[baseView] || TILE_VIEWS.satellite;
    const base = L.tileLayer(view.url, {
      attribution: view.attribution,
      maxZoom: view.maxZoom || 18,
      subdomains: baseView === 'political' ? 'abcd' : 'abc',
      crossOrigin: true,
    }).addTo(map);
    baseTileRef.current = base;
    if (view.labelsUrl) {
      const labels = L.tileLayer(view.labelsUrl, {
        attribution: view.labelsAttribution || '',
        maxZoom: 18,
        pane: 'overlayPane',
      }).addTo(map);
      labelTileRef.current = labels;
    }
    // لایه‌های مرز باید بالای تصاویر بمانند
    const layers = countryLayersRef.current;
    if (layers) Object.values(layers).forEach((l) => { try { l.bringToFront?.(); } catch { /* ignore */ } });
  }, [baseView, geo]);

  /* ── استان‌ها/مناطق: مرز + رضایت ── */
  useEffect(() => {
    const map = mapRef.current;
    const group = adminLayerRef.current;
    if (!map || !group) return;
    group.clearLayers();
    if (!showAdmin1) return;
    const feats = admin1Features(geo);
    if (!feats.length) return;
    const satOn = layerVisibility.satisfaction !== false && satisfaction != null;
    const national = Number(satisfaction?.value);
    const regionMap = satisfaction?.regions && typeof satisfaction.regions === 'object' ? satisfaction.regions : {};
    feats.forEach((f) => {
      const p = f.properties || {};
      const regionVal = Number(regionMap[p.name_fa] ?? regionMap[p.name] ?? regionMap[p.name_en]);
      const val = Number.isFinite(regionVal) ? regionVal : (Number.isFinite(national) ? national : null);
      const color = satOn && val != null ? satColor(val) : 'rgba(251,191,36,.6)';
      const layer = L.geoJSON(f, {
        interactive: true,
        style: {
          color: satOn ? 'rgba(255,255,255,.42)' : 'rgba(251,191,36,.6)',
          weight: 0.8,
          opacity: satOn ? 0.85 : 0.65,
          fillColor: satOn && val != null ? color : '#fbbf24',
          fillOpacity: satOn && val != null ? 0.26 : 0.035,
          dashArray: satOn ? null : '3 4',
        },
      });
      const nm = p.name_fa || p.name || 'منطقه';
      const sub = satOn
        ? `رضایت ${val != null ? `${Math.round(val)}٪` : '—'}${regionVal == null && national != null ? ' (شاخص ملی)' : ''}`
        : (p.type || 'استان / منطقه');
      layer.bindTooltip(tooltipHtml(`📍 ${nm}`, sub), { sticky: true, direction: 'top', className: 'nx-map-tip', opacity: 1 });
      layer.addTo(group);
    });
  }, [geo, satisfaction, layerVisibility.satisfaction, showAdmin1]);

  /* ── نشانه‌ها ── */
  useEffect(() => {
    const group = markersGroupRef.current;
    if (!group) return;
    group.clearLayers();
    const list = Array.isArray(markers) ? markers : [];
    list.forEach((m) => {
      if (!m || !Number.isFinite(Number(m.lat)) || !Number.isFinite(Number(m.lng))) return;
      const layerName = m.layer || (POINT_TYPES[m.type]?.layer || 'custom');
      if (layerVisibility[layerName] === false) return;
      const sel = selectedId != null && String(selectedId) === String(m.id);
      const icon = pinIcon(m, sel);
      const mk = L.marker([Number(m.lat), Number(m.lng)], {
        icon,
        zIndexOffset: sel ? 800 : 0,
        keyboard: true,
        title: m.title || '',
      });
      mk.bindTooltip(tooltipHtml(m.title, m.desc, m.meta), {
        direction: 'top', offset: [0, -12], className: 'nx-map-tip', opacity: 1,
      });
      mk.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        selectRef.current?.(m);
      });
      mk.addTo(group);
    });
  }, [markers, layerVisibility, selectedId]);

  /* ── محدوده‌ها (پلیگون) ── */
  useEffect(() => {
    const group = zonesGroupRef.current;
    if (!group) return;
    group.clearLayers();
    const list = Array.isArray(zones) ? zones : [];
    list.forEach((z) => {
      const pts = Array.isArray(z.points) ? z.points.filter((p) => Array.isArray(p) && p.length >= 2) : [];
      if (pts.length < 3) return;
      const layerName = z.layer || 'custom';
      if (layerVisibility[layerName] === false) return;
      const sel = selectedId != null && String(selectedId) === String(z.id);
      const meta = POINT_TYPES[z.type] || POINT_TYPES.satisfaction_zone;
      const baseColor = z.color || (z.value != null ? satColor(z.value) : meta.color);
      const poly = L.polygon(pts, {
        color: sel ? '#ffffff' : baseColor,
        weight: sel ? 3 : 2,
        opacity: 0.95,
        fillColor: baseColor,
        fillOpacity: sel ? 0.3 : 0.16,
        dashArray: z.draft ? '6 5' : null,
      });
      const sub = [z.desc, z.value != null ? `رضایت ${Math.round(Number(z.value))}٪` : ''].filter(Boolean).join(' • ');
      poly.bindTooltip(tooltipHtml(z.title || 'محدوده', sub), { sticky: true, direction: 'top', className: 'nx-map-tip', opacity: 1 });
      poly.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        selectRef.current?.(z);
      });
      poly.addTo(group);
      if (z.label || z.title) {
        // برچسب کوچک در مرکز محدوده
        const lat = pts.reduce((s, p) => s + p[0], 0) / pts.length;
        const lng = pts.reduce((s, p) => s + p[1], 0) / pts.length;
        L.marker([lat, lng], {
          interactive: false,
          icon: L.divIcon({
            className: 'nx-map-pin-wrap',
            html: `<span style="display:inline-block;transform:translate(-50%,-50%);background:rgba(5,9,16,.82);border:1px solid ${escHtml(baseColor)};color:#fff;font-size:9px;font-weight:800;padding:2px 6px;border-radius:999px;white-space:nowrap;direction:rtl">${escHtml(z.label || z.title)}</span>`,
            iconSize: [0, 0],
            iconAnchor: [0, 0],
          }),
        }).addTo(group);
      }
    });
  }, [zones, layerVisibility, selectedId]);

  /* ── مسیرها ── */
  useEffect(() => {
    const group = routesGroupRef.current;
    if (!group) return;
    group.clearLayers();
    const list = Array.isArray(routes) ? routes : [];
    list.forEach((r) => {
      const layerName = r.layer || 'trade';
      if (layerVisibility[layerName] === false) return;
      const from = Array.isArray(r.from) ? r.from : null;
      const to = Array.isArray(r.to) ? r.to : null;
      if (!from || !to) return;
      const pts = [from, ...(Array.isArray(r.via) ? r.via : []), to]
        .filter((p) => Array.isArray(p) && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])))
        .map((p) => [Number(p[0]), Number(p[1])]);
      if (pts.length < 2) return;
      const sel = selectedId != null && String(selectedId) === String(r.id);
      const meta = POINT_TYPES[r.type] || POINT_TYPES.trade;
      const color = r.color || meta.color || '#34d399';
      const line = L.polyline(pts, {
        color: sel ? '#ffffff' : color,
        weight: sel ? 4.5 : 3,
        opacity: 0.9,
        dashArray: '10 7',
        lineCap: 'round',
      });
      line.bindTooltip(tooltipHtml(r.title || 'مسیر', r.desc), { sticky: true, direction: 'top', className: 'nx-map-tip', opacity: 1 });
      line.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        selectRef.current?.(r);
      });
      line.addTo(group);
      [pts[0], pts[pts.length - 1]].forEach((p) => {
        L.circleMarker(p, {
          radius: 4, color, weight: 2, fillColor: '#05070d', fillOpacity: 1, interactive: false,
        }).addTo(group);
      });
    });
  }, [routes, layerVisibility, selectedId]);

  /* ── پیش‌نمایش در حال ترسیم (محدوده/مسیر) ── */
  useEffect(() => {
    const group = draftGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (Array.isArray(draftZone) && draftZone.length) {
      const pts = draftZone.map((p) => [Number(p[0]), Number(p[1])]);
      if (pts.length >= 2) {
        L.polyline(pts, { color: '#fbbf24', weight: 2, dashArray: '4 6', opacity: 0.9 }).addTo(group);
      }
      if (pts.length >= 3) {
        L.polygon(pts, { color: '#fbbf24', weight: 1, fillColor: '#fbbf24', fillOpacity: 0.1, interactive: false }).addTo(group);
      }
      pts.forEach((p, i) => {
        L.circleMarker(p, { radius: i === 0 ? 6 : 4, color: '#fbbf24', weight: 2, fillColor: i === 0 ? '#fbbf24' : '#05070d', fillOpacity: 1, interactive: false }).addTo(group);
      });
    }
    if (draftRoute && Array.isArray(draftRoute.from) && Array.isArray(draftRoute.to)) {
      const a = [Number(draftRoute.from[0]), Number(draftRoute.from[1])];
      const b = [Number(draftRoute.to[0]), Number(draftRoute.to[1])];
      L.polyline([a, b], { color: '#38bdf8', weight: 2.5, dashArray: '5 5', opacity: 0.95 }).addTo(group);
      [a, b].forEach((p, i) => L.circleMarker(p, {
        radius: 5, color: '#38bdf8', weight: 2, fillColor: i === 0 ? '#38bdf8' : '#05070d', fillOpacity: 1, interactive: false,
      }).addTo(group));
    }
  }, [draftZone, draftRoute]);

  /* ── پرش به نقطه ── */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    const lat = Number(focus.lat); const lng = Number(focus.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      try { map.flyTo([lat, lng], Number(focus.zoom) || Math.max(map.getZoom(), 7), { duration: 0.7 }); } catch { /* ignore */ }
    }
  }, [focus]);

  /* ── قطع double-click هنگام ترسیم ── */
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (draftZone) map.doubleClickZoom.disable();
    else map.doubleClickZoom.enable();
  }, [draftZone]);

  const picking = Boolean(draftZone || draftRoute);

  return (
    <div ref={wrapRef} className={cn('nx-map-wrap relative isolate overflow-hidden rounded-xl border border-amber-400/25 bg-[#05070d]', picking && 'is-picking', className)}>
      <style>{PIN_CSS}</style>
      <div ref={mapElRef} className={cn('w-full', heightClass)} />
    </div>
  );
}
