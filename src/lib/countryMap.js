/* ═══════════════════════════════════════════════════════════════
   NEXUS ARENA — کمک‌تابع نقشهٔ ماهواره‌ای اختصاصی هر کشور
   • GeoJSON واقعی Natural Earth (کشور + استان‌ها + جزایر) در
     /geo/country/{iso}.geojson — بارگذاری تنبل برای هر کشور.
   • سرویس‌های تصویر: Esri World Imagery (ماهواره‌ای)، CARTO Dark
     (سیاسی)، OpenTopoMap (توپوگرافی) — همراه attribution.
   ═══════════════════════════════════════════════════════════════ */

export const FALLBACK_ISO = {
  turkey: 'TR', 'ترکیه': 'TR',
  iran: 'IR', 'ایران': 'IR',
  'united states of america': 'US', 'united states': 'US', usa: 'US', 'ایالات متحده آمریکا': 'US', 'آمریکا': 'US',
  mexico: 'MX', 'مکزیک': 'MX',
  iraq: 'IQ', 'عراق': 'IQ',
  china: 'CN', 'چین': 'CN',
  syria: 'SY', 'سوریه': 'SY',
  kazakhstan: 'KZ', 'قزاقستان': 'KZ',
  pakistan: 'PK', 'پاکستان': 'PK',
  israel: 'IL', 'اسرائیل': 'IL',
  canada: 'CA', 'کانادا': 'CA',
  russia: 'RU', 'روسیه': 'RU',
  france: 'FR', 'فرانسه': 'FR',
  egypt: 'EG', 'مصر': 'EG',
  brazil: 'BR', 'برزیل': 'BR',
  'saudi arabia': 'SA', 'عربستان': 'SA', 'عربستان سعودی': 'SA',
  'united kingdom': 'GB', 'انگلستان': 'GB', 'بریتانیا': 'GB',
  germany: 'DE', 'آلمان': 'DE',
  india: 'IN', 'هند': 'IN',
  japan: 'JP', 'ژاپن': 'JP',
  'south korea': 'KR', 'کره جنوبی': 'KR',
  'north korea': 'KP', 'کره شمالی': 'KP',
  indonesia: 'ID', 'اندونزی': 'ID',
  australia: 'AU', 'استرالیا': 'AU',
  argentina: 'AR', 'آرژانتین': 'AR',
  chile: 'CL', 'شیلی': 'CL',
  'south africa': 'ZA', 'آفریقای جنوبی': 'ZA',
  nigeria: 'NG', 'نیجریه': 'NG',
  ethiopia: 'ET', 'اتیوپی': 'ET',
  kenya: 'KE', 'کنیا': 'KE',
  morocco: 'MA', 'مراکش': 'MA',
  algeria: 'DZ', 'الجزایر': 'DZ',
  tunisia: 'TN', 'تونس': 'TN',
  libya: 'LY', 'لیبی': 'LY',
  sudan: 'SD', 'سودان': 'SD',
  ukraine: 'UA', 'اوکراین': 'UA',
  poland: 'PL', 'لهستان': 'PL',
  italy: 'IT', 'ایتالیا': 'IT',
  spain: 'ES', 'اسپانیا': 'ES',
  portugal: 'PT', 'پرتغال': 'PT',
  netherlands: 'NL', 'هلند': 'NL',
  belgium: 'BE', 'بلژیک': 'BE',
  switzerland: 'CH', 'سوئیس': 'CH',
  austria: 'AT', 'اتریش': 'AT',
  sweden: 'SE', 'سوئد': 'SE',
  norway: 'NO', 'نروژ': 'NO',
  finland: 'FI', 'فنلاند': 'FI',
  denmark: 'DK', 'دانمارک': 'DK',
  greece: 'GR', 'یونان': 'GR',
  romania: 'RO', 'رومانی': 'RO',
  bulgaria: 'BG', 'بلغارستان': 'BG',
  hungary: 'HU', 'مجارستان': 'HU',
  czechia: 'CZ', 'جمهوری چک': 'CZ',
  croatia: 'HR', 'کرواسی': 'HR',
  serbia: 'RS', 'صربستان': 'RS',
  uzbekistan: 'UZ', 'ازبکستان': 'UZ',
  turkmenistan: 'TM', 'ترکمنستان': 'TM',
  azerbaijan: 'AZ', 'آذربایجان': 'AZ',
  armenia: 'AM', 'ارمنستان': 'AM',
  georgia: 'GE', 'گرجستان': 'GE',
  afghanistan: 'AF', 'افغانستان': 'AF',
  bangladesh: 'BD', 'بنگلادش': 'BD',
  malaysia: 'MY', 'مالزی': 'MY',
  thailand: 'TH', 'تایلند': 'TH',
  vietnam: 'VN', 'ویتنام': 'VN',
  philippines: 'PH', 'فیلیپین': 'PH',
  'united arab emirates': 'AE', 'امارات': 'AE', 'امارات متحده عربی': 'AE',
  qatar: 'QA', 'قطر': 'QA',
  kuwait: 'KW', 'کویت': 'KW',
  oman: 'OM', 'عمان': 'OM',
  yemen: 'YE', 'یمن': 'YE',
  jordan: 'JO', 'اردن': 'JO',
  lebanon: 'LB', 'لبنان': 'LB',
};

export const COUNTRY_VIEWS = [
  { id: 'satellite', label: 'ماهواره‌ای', icon: '🛰️' },
  { id: 'political', label: 'سیاسی', icon: '🗺️' },
  { id: 'topo', label: 'توپوگرافی', icon: '⛰️' },
];

export const TILE_VIEWS = {
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics, GIS User Community',
    maxZoom: 18,
    labelsUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    labelsAttribution: 'Labels © Esri',
  },
  political: {
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: '© OpenStreetMap contributors © CARTO',
    maxZoom: 19,
  },
  topo: {
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: 'Map data © OpenStreetMap, SRTM | Style © OpenTopoMap (CC-BY-SA)',
    maxZoom: 17,
  },
};

let indexPromise = null;
export function loadGeoIndex() {
  if (!indexPromise) {
    indexPromise = fetch('/geo/country/index.json', { cache: 'force-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return indexPromise;
}

const isoCache = new Map();
export async function resolveCountryIso(country) {
  if (!country) return null;
  const cacheKey = `${country.country_key || ''}|${country.name_en || ''}|${country.name_fa || ''}|${country.iso || ''}`;
  if (isoCache.has(cacheKey)) return isoCache.get(cacheKey);
  let iso = null;
  const rawKey = String(country.iso || country.iso2 || '').trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(rawKey)) iso = rawKey;
  if (!iso && country.country_key != null) {
    const idx = await loadGeoIndex();
    const k = idx?.keys?.[String(country.country_key)];
    // country_key در دیتابیس عددی است؛ اگر روزی کد ISO2 ذخیره شد هم پشتیبانی می‌شود
    if (/^[A-Z]{2}$/.test(String(country.country_key || '').toUpperCase())) iso = String(country.country_key).toUpperCase();
    else if (k) iso = String(k).toUpperCase();
  }
  if (!iso) {
    const idx = await loadGeoIndex();
    const candidates = [country.name_en, country.name_fa, country.name, country.country_key].map((x) => String(x || '').trim());
    for (const c of candidates) {
      if (!c) continue;
      if (idx?.keys?.[c]) { iso = String(idx.keys[c]).toUpperCase(); break; }
      const fb = FALLBACK_ISO[c.toLowerCase()];
      if (fb) { iso = fb; break; }
    }
  }
  isoCache.set(cacheKey, iso);
  return iso;
}

export async function loadCountryGeo(country) {
  const iso = await resolveCountryIso(country);
  if (!iso) throw new Error('کشور روی نقشه پیدا نشد');
  const res = await fetch(`/geo/country/${iso.toLowerCase()}.geojson`, { cache: 'force-cache' });
  if (!res.ok) throw new Error('مرزهای جغرافیایی این کشور در دسترس نیست');
  const geo = await res.json();
  return { iso, geo };
}

export function countryOutline(fc) {
  const feat = (fc?.features || []).find((f) => f?.properties?.level === 'country') || fc?.features?.[0];
  return feat ? { type: 'FeatureCollection', features: [feat] } : fc;
}

export function admin1Features(fc) {
  return (fc?.features || []).filter((f) => f?.properties?.level === 'admin1');
}

/** مرکز تقریبی از روی مختصات مرز کشور (برای نقشه‌های کوچک) */
export function outlineCenter(fc) {
  const feat = (fc?.features || []).find((f) => f?.properties?.level === 'country');
  const p = feat?.properties || {};
  if (Number.isFinite(Number(p.label_x)) && Number.isFinite(Number(p.label_y))) {
    return { lat: Number(p.label_y), lng: Number(p.label_x) };
  }
  const g = feat?.geometry;
  if (!g) return { lat: 25, lng: 50 };
  let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
  const walk = (c) => {
    if (typeof c?.[0] === 'number') {
      minLng = Math.min(minLng, c[0]); maxLng = Math.max(maxLng, c[0]);
      minLat = Math.min(minLat, c[1]); maxLat = Math.max(maxLat, c[1]);
      return;
    }
    (c || []).forEach(walk);
  };
  walk(g.coordinates);
  return { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 };
}

export function satColor(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return '#a78bfa';
  if (v >= 70) return '#34d399';
  if (v >= 50) return '#fbbf24';
  if (v >= 35) return '#fb923c';
  return '#f87171';
}

export function pointLabel(p) {
  return `${Number(p.lat).toFixed(4)}°, ${Number(p.lng).toFixed(4)}°`;
}

/** تبدیل کدهای HTML برای Tooltipهای Leaflet */
export function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
