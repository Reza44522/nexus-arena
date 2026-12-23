import { useLocation } from 'react-router-dom';

/* ─────────── RouteWatermark — static typographic signature per page ───────────
   A single giant faded word in the background (desktop only). No animation
   and no layout cost; hidden on small screens. */

const MAP = [
  [/^\/war/, 'نبرد'],
  [/^\/market/, 'بازار سیاه'],
  [/^\/military/, 'زرادخانه'],
  [/^\/(country|dashboard)/, 'امپراتوری'],
  [/^\/(rankings|leaderboard)/, 'اسطوره‌ها'],
  [/^\/alliances/, 'اتحاد'],
  [/^\/alliance-chat/, 'اتاق جنگ'],
  [/^\/spy/, 'اطلاعات'],
  [/^\/diplomacy/, 'دیپلماسی'],
  [/^\/council/, 'شورا'],
  [/^\/tech/, 'فناوری'],
  [/^\/missions/, 'مأموریت‌ها'],
  [/^\/friends/, 'شبکه اجتماعی'],
  [/^\/games/, 'گنجینه'],
  [/^\/store/, 'فروشگاه'],
  [/^\/tournaments/, 'تورنمنت'],
  [/^\/(news|times)/, 'نکسوس تایمز'],
  [/^\/admin/, 'مرکز کنترل'],
  [/^\/support/, 'پشتیبانی'],
  [/^\/login/, 'ورود'],
  [/^\/register/, 'عضویت'],
  [/^\/profile/, 'فرمانده'],
  [/^\/stream/, 'پخش زنده'],
];

export default function RouteWatermark() {
  const { pathname } = useLocation();
  if (pathname === '/') return null;
  const found = MAP.find(([re]) => re.test(pathname));
  if (!found) return null;

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-24 -z-[5] hidden select-none justify-center overflow-hidden md:flex">
      <p className="whitespace-nowrap font-display text-[10vw] font-black leading-none tracking-tighter text-white/[0.028]">
        {found[1]}
      </p>
    </div>
  );
}
