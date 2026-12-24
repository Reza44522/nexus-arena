/* NEXUS v13 — route-aware visual themes for the desktop experience.
   Every page gets its own accent pair, hologram emblem, orbital scene and
   background palette. Mobile/lite ignores all of it (html.nx-lite). */

export const ROUTE_THEMES = [
  {
    key: 'war', test: /^\/war/,
    accent: '#fb7185', accent2: '#fb923c', rgb: '251, 113, 133', rgb2: '251, 146, 60',
    code: '02', en: 'WAR THEATER', fa: 'اتاق جنگ', icon: 'swords',
  },
  {
    key: 'market', test: /^\/(market|military|store|tech)/,
    accent: '#34d399', accent2: '#fbbf24', rgb: '52, 211, 153', rgb2: '251, 191, 36',
    code: '04', en: 'ECONOMY GRID', fa: 'بازار و اقتصاد', icon: 'banknote',
  },
  {
    key: 'country', test: /^\/(country|dashboard|claim)/,
    accent: '#22d3ee', accent2: '#a78bfa', rgb: '34, 211, 238', rgb2: '167, 139, 250',
    code: '01', en: 'IMPERIAL COMMAND', fa: 'فرماندهی کشور', icon: 'landmark',
  },
  {
    key: 'spy', test: /^\/(spy|intel)/,
    accent: '#a78bfa', accent2: '#22d3ee', rgb: '167, 139, 250', rgb2: '34, 211, 238',
    code: '07', en: 'COVERT OPS', fa: 'عملیات مخفی', icon: 'eye',
  },
  {
    key: 'rankings', test: /^\/(leaderboard|rankings|tournaments)/,
    accent: '#fbbf24', accent2: '#e879f9', rgb: '251, 191, 36', rgb2: '232, 121, 249',
    code: '03', en: 'HALL OF LEGENDS', fa: 'تالار افتخارات', icon: 'trophy',
  },
  {
    key: 'diplomacy', test: /^\/(alliances|alliance-chat|diplomacy|council|friends)/,
    accent: '#38bdf8', accent2: '#818cf8', rgb: '56, 189, 248', rgb2: '129, 140, 248',
    code: '05', en: 'DIPLOMATIC CORPS', fa: 'دیپلماسی و اتحاد', icon: 'handshake',
  },
  {
    key: 'games', test: /^\/(games|stream)/,
    accent: '#e879f9', accent2: '#22d3ee', rgb: '232, 121, 249', rgb2: '34, 211, 238',
    code: '06', en: 'ARCADE NEXUS', fa: 'کتابخانه بازی', icon: 'gamepad',
  },
  {
    key: 'news', test: /^\/(news|times|statements)/,
    accent: '#f59e0b', accent2: '#38bdf8', rgb: '245, 158, 11', rgb2: '56, 189, 248',
    code: '08', en: 'NEXUS PRESS', fa: 'خبرگزاری', icon: 'newspaper',
  },
  {
    key: 'admin', test: /^\/admin/,
    accent: '#fb7185', accent2: '#f43f5e', rgb: '251, 113, 133', rgb2: '244, 63, 94',
    code: '00', en: 'CONTROL CORE', fa: 'پنل مدیریت', icon: 'shield',
  },
  {
    key: 'support', test: /^\/(support|profile|missions)/,
    accent: '#22d3ee', accent2: '#f472b6', rgb: '34, 211, 238', rgb2: '244, 114, 182',
    code: '09', en: 'PLAYER OPERATIONS', fa: 'پشتیبانی و پروفایل', icon: 'lifebuoy',
  },
  {
    key: 'auth', test: /^\/(login|register)/,
    accent: '#818cf8', accent2: '#22d3ee', rgb: '129, 140, 248', rgb2: '34, 211, 238',
    code: '10', en: 'ACCESS TERMINAL', fa: 'ورود به آرنا', icon: 'lock',
  },
  {
    key: 'home', test: /^\/$/,
    accent: '#22d3ee', accent2: '#e879f9', rgb: '34, 211, 238', rgb2: '232, 121, 249',
    code: '00', en: 'NEXUS ARENA', fa: 'آرنا', icon: 'sparkles',
  },
];

export const DEFAULT_ROUTE_THEME = {
  key: 'default',
  accent: '#22d3ee', accent2: '#e879f9', rgb: '34, 211, 238', rgb2: '232, 121, 249',
  code: '11', en: 'NEXUS NETWORK', fa: 'شبکه نکسوس', icon: 'map',
};

export function getRouteTheme(pathname = '') {
  const path = pathname || '/';
  return ROUTE_THEMES.find((t) => t.test.test(path)) || DEFAULT_ROUTE_THEME;
}

/* Push the active route palette onto <html> so CSS (pages-v13.css) can theme
   every page surface, input, table and scrollbar without re-rendering React. */
export function applyRouteTheme(pathname = '') {
  if (typeof document === 'undefined') return null;
  const theme = getRouteTheme(pathname);
  const root = document.documentElement;
  root.dataset.nxRoute = theme.key;
  root.style.setProperty('--nx-accent', theme.accent);
  root.style.setProperty('--nx-accent-2', theme.accent2);
  root.style.setProperty('--nx-rgb', theme.rgb);
  root.style.setProperty('--nx-rgb-2', theme.rgb2);
  return theme;
}
