import { useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';

/* ─────────── RouteWatermark — امضای تایپوگرافی هر صفحه ───────────
   یک واژه غول‌پیکر و محو در پس‌زمینه که با تغییر مسیر عوض می‌شود.
   همه صفحات یک هویت بصری مشترک می‌گیرند بدون دست‌خوردن چیدمان.
───────────────────────────────────────────────────────────────────── */

const MAP = [
  [/^\/war/, 'WARFARE'],
  [/^\/market/, 'BLACK MARKET'],
  [/^\/military/, 'ARSENAL'],
  [/^\/(country|dashboard)/, 'EMPIRE'],
  [/^\/(rankings|leaderboard)/, 'LEGENDS'],
  [/^\/alliances/, 'ALLIANCE'],
  [/^\/alliance-chat/, 'WAR ROOM'],
  [/^\/spy/, 'INTEL'],
  [/^\/diplomacy/, 'DIPLOMACY'],
  [/^\/council/, 'COUNCIL'],
  [/^\/tech/, 'TECH TREE'],
  [/^\/missions/, 'MISSIONS'],
  [/^\/friends/, 'NETWORK'],
  [/^\/games/, 'VAULT'],
  [/^\/store/, 'STORE'],
  [/^\/tournaments/, 'TOURNAMENT'],
  [/^\/(news|times)/, 'NEXUS TIMES'],
  [/^\/admin/, 'CONTROL'],
  [/^\/support/, 'SUPPORT'],
  [/^\/login/, 'ACCESS'],
  [/^\/register/, 'ENLIST'],
  [/^\/profile/, 'COMMANDER'],
  [/^\/stream/, 'LIVE'],
];

export default function RouteWatermark() {
  const { pathname } = useLocation();
  if (pathname === '/') return null;
  const found = MAP.find(([re]) => re.test(pathname));
  if (!found) return null;

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-24 -z-[5] select-none overflow-hidden text-center">
      <AnimatePresence mode="wait" initial={false}>
        <motion.p
          key={found[1]}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="whitespace-nowrap font-display text-[13vw] font-black leading-none tracking-tighter text-white/[0.035]"
          style={{ textShadow: '0 0 80px rgba(34,211,238,0.08)' }}
        >
          {found[1]}
        </motion.p>
      </AnimatePresence>
    </div>
  );
}
