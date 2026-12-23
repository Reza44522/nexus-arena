import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import * as topojson from 'topojson-client';
import { Crown, MapPin, Globe } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { toFa } from '../data/countries';
import { cn } from '../utils/cn';

/* منابع تصویر ماهواره‌ای — با فال‌بک خودکار (مثل صفحه Claim) */
const TILE_SOURCES = [
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
  'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
];

/* ✅ رفع باگ خط ۱۸۰ درجه (روسیه، فیجی و...) */
function fixAntimeridian(geo) {
  const fixRing = (ring) => {
    let east = false, west = false;
    for (const pt of ring) {
      if (pt[0] > 140) east = true;
      if (pt[0] < -140) west = true;
    }
    if (!(east && west)) return ring;
    return ring.map((pt) => [pt[0] < 0 ? pt[0] + 360 : pt[0], pt[1]]);
  };
  const fixPoly = (poly) => poly.map(fixRing);
  (geo.features || []).forEach((f) => {
    const g = f.geometry;
    if (!g) return;
    if (g.type === 'Polygon') g.coordinates = fixPoly(g.coordinates);
    else if (g.type === 'MultiPolygon') g.coordinates = g.coordinates.map(fixPoly);
  });
  return geo;
}

/* ─────────── HomeWorldMapCanvas — نقشه ماهواره‌ای تصرف جهانی (بارگذاری تنبل) ─────────── */
export default function HomeWorldMapCanvas({ onClaimedCount }) {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const mapElRef = useRef(null);
  const mapRef = useRef(null);
  const geoRef = useRef(null);
  const claimedRef = useRef({});
  const [claimedCount, setClaimedCount] = useState(0);
  const [mapError, setMapError] = useState(false);

  useEffect(() => {
    onClaimedCount?.(claimedCount);
  }, [claimedCount, onClaimedCount]);

  /* استایل + تولتیپ کشورهای تصرف‌شده */
  const paintClaimed = () => {
    if (!geoRef.current) return;
    geoRef.current.eachLayer((layer) => {
      const key = String(layer.feature?.id);
      const info = claimedRef.current[key];
      if (info) {
        layer.setStyle({ color: 'rgba(239,68,68,0.85)', weight: 1.4, fillColor: '#ef4444', fillOpacity: 0.32 });
        try { layer.bringToFront(); } catch (e) {}
        layer.bindTooltip(
          `<div style="text-align:center;font-family:inherit"><b style="font-size:12px">${info.flag} ${info.name}</b><br/><span style="color:#fbbf24;font-size:10px">👑 ${info.owner}</span></div>`,
          { sticky: true, direction: 'top', className: 'hwm-tip', opacity: 1 }
        );
      }
    });
  };

  /* بارگذاری کشورهای تصرف‌شده */
  useEffect(() => {
    let alive = true;
    (async () => {
      const [cR, pR] = await Promise.all([
        supabase.from('player_countries').select('country_key, name_fa, name_en, flag, user_id'),
        supabase.from('profiles').select('id, username').limit(1000),
      ]);
      if (!alive) return;
      const un = {};
      (pR.data || []).forEach((p) => { un[p.id] = p.username; });
      const map = {};
      (cR.data || []).forEach((c) => {
        map[String(c.country_key)] = { name: c.name_fa || c.name_en, flag: c.flag || '🌐', owner: un[c.user_id] || 'فرمانده ناشناس' };
      });
      claimedRef.current = map;
      setClaimedCount(Object.keys(map).length);
      paintClaimed();
    })();
    return () => { alive = false; };
    // eslint-disable-next-line
  }, []);

  /* ساخت نقشه ماهواره‌ای */
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return undefined;
    let disposed = false;
    const map = L.map(mapElRef.current, { attributionControl: false, zoomControl: true, scrollWheelZoom: false, worldCopyJump: true }).setView([30, 40], 2);
    mapRef.current = map;
    let si = 0; let fails = 0;
    let tiles = L.tileLayer(TILE_SOURCES[0], { maxZoom: 10 }).addTo(map);
    tiles.on('tileerror', () => {
      fails++;
      if (!disposed && fails > 2 && si < TILE_SOURCES.length - 1) {
        si++; fails = 0;
        try { map.removeLayer(tiles); } catch (e) {}
        tiles = L.tileLayer(TILE_SOURCES[si], { maxZoom: 10 }).addTo(map);
      }
    });
    (async () => {
      let topo = null;
      const urls = [
        'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json',
        'https://unpkg.com/world-atlas@2.0.2/countries-110m.json',
      ];
      for (const u of urls) {
        try { const r = await fetch(u); if (r.ok) { topo = await r.json(); break; } } catch (e) {}
      }
      if (disposed) return;
      if (!topo) { setMapError(true); return; }
      const geo = topojson.feature(topo, topo.objects.countries);
      fixAntimeridian(geo);
      geoRef.current = L.geoJSON(geo, {
        style: (f) => claimedRef.current[String(f?.id)]
          ? { color: 'rgba(239,68,68,0.85)', weight: 1.4, fillColor: '#ef4444', fillOpacity: 0.32 }
          : { color: 'rgba(34,211,238,0.35)', weight: 0.7, fillColor: '#22d3ee', fillOpacity: 0.04 },
      }).addTo(map);
      paintClaimed();
    })();
    return () => { disposed = true; try { map.remove(); } catch (e) {} mapRef.current = null; geoRef.current = null; };
    // eslint-disable-next-line
  }, []);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#070b14]">
      <div ref={mapElRef} className="h-[56vh] min-h-[320px] w-full" />

      {/* راهنما */}
      <div className="pointer-events-none absolute bottom-4 left-4 z-[500] flex flex-wrap gap-2">
        <span className="rounded-lg border border-cyan-400/25 bg-[#050912]/80 px-2.5 py-1 text-[10px] font-bold text-cyan-300">فیروزه‌ای = آزاد</span>
        <span className="rounded-lg border border-red-400/25 bg-[#050912]/80 px-2.5 py-1 text-[10px] font-bold text-red-300">قرمز = تصرف‌شده</span>
      </div>
      {/* آمار */}
      <div className="pointer-events-none absolute right-4 top-4 z-[500] flex items-center gap-2 rounded-lg border border-amber-400/25 bg-[#050912]/80 px-3 py-1.5 text-[11px] font-black text-amber-200">
        <Crown size={12} /> کشورهای تصرف‌شده: {toFa(claimedCount)}
      </div>
      {mapError && (
        <div className="absolute inset-0 z-[600] grid place-items-center bg-[#05070e]/92 p-6">
          <p className="text-center text-sm leading-7 text-rose-300">🛰 بارگذاری نقشه ممکن نشد — اینترنت/فیلترشکن را بررسی کن و رفرش بزن</p>
        </div>
      )}
    </div>
  );
}
