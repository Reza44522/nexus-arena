import { useLocation } from 'react-router-dom';
import {
  Swords, Banknote, Landmark, Eye, HeartHandshake, Trophy, Gamepad2,
  Newspaper, ShieldAlert, LifeBuoy, LockKeyhole, Map as MapIcon, Sparkles,
} from 'lucide-react';
import { getRouteTheme } from '../../utils/routeFx';
import { useLiteDevice } from '../../utils/lite';

/* NEXUS v13 — cinematic ambient scene for every desktop route.
   Purely decorative, pointer-events none, sits above BackgroundFX and behind
   page content. Android/mobile (nx-lite) never mounts it. */

const ICONS = {
  swords: Swords,
  banknote: Banknote,
  landmark: Landmark,
  eye: Eye,
  handshake: HeartHandshake,
  trophy: Trophy,
  gamepad: Gamepad2,
  newspaper: Newspaper,
  shield: ShieldAlert,
  lifebuoy: LifeBuoy,
  lock: LockKeyhole,
  map: MapIcon,
  sparkles: Sparkles,
};

const TICKS = Array.from({ length: 36 }, (_, i) => i);

function HoloRing({ variant = 'primary' }) {
  return (
    <svg viewBox="0 0 600 600" aria-hidden="true">
      <circle className="nx-ring__outer" cx="300" cy="300" r="282" />
      <circle className="nx-ring__dash" cx="300" cy="300" r="230" />
      <circle className="nx-ring__mid" cx="300" cy="300" r="176" />
      <circle className="nx-ring__core" cx="300" cy="300" r="118" />
      <g className="nx-ring__ticks">
        {TICKS.map((i) => (
          <line
            key={i}
            x1="300"
            y1="20"
            x2="300"
            y2={i % 3 === 0 ? 38 : 30}
            transform={`rotate(${i * 10} 300 300)`}
          />
        ))}
      </g>
      {variant === 'primary' ? (
        <>
          <circle className="nx-ring__sat nx-ring__sat--a" cx="300" cy="18" r="4.5" />
          <circle className="nx-ring__sat nx-ring__sat--b" cx="540" cy="438" r="3.5" />
          <circle className="nx-ring__sat nx-ring__sat--c" cx="92" cy="128" r="3" />
          <path className="nx-ring__arc" d="M 300 62 A 238 238 0 0 1 508 182" />
          <path className="nx-ring__arc nx-ring__arc--b" d="M 74 410 A 238 238 0 0 0 190 522" />
        </>
      ) : (
        <>
          <circle className="nx-ring__sat nx-ring__sat--b" cx="300" cy="18" r="3.5" />
          <path className="nx-ring__arc" d="M 72 300 A 228 228 0 0 1 300 72" />
        </>
      )}
    </svg>
  );
}

export default function RouteAtmosphere() {
  const lite = useLiteDevice();
  const { pathname } = useLocation();
  const theme = getRouteTheme(pathname);
  if (lite || pathname === '/') return null;

  const Icon = ICONS[theme.icon] || Sparkles;

  return (
    <div
      key={`${theme.key}-${pathname}`}
      className="nx-scene pointer-events-none fixed inset-0 -z-[7] overflow-hidden"
      aria-hidden="true"
      style={{
        '--sc-accent': theme.accent,
        '--sc-accent2': theme.accent2,
        '--sc-rgb': theme.rgb,
        '--sc-rgb2': theme.rgb2,
      }}
    >
      <div className="nx-scene__wash nx-scene__wash--a" />
      <div className="nx-scene__wash nx-scene__wash--b" />
      <div className="nx-scene__beams" />
      <div className="nx-scene__grid" />

      <div className="nx-scene__streaks">
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} style={{ '--i': i }} />
        ))}
      </div>

      <div className="nx-scene__ring nx-scene__ring--tr">
        <div className="nx-scene__ring-spin nx-scene__ring-spin--cw">
          <HoloRing variant="primary" />
        </div>
      </div>
      <div className="nx-scene__ring nx-scene__ring--bl">
        <div className="nx-scene__ring-spin nx-scene__ring-spin--ccw">
          <HoloRing variant="secondary" />
        </div>
      </div>

      <div className="nx-scene__emblem">
        <span className="nx-scene__emblem-halo" />
        <span className="nx-scene__emblem-halo nx-scene__emblem-halo--2" />
        <Icon className="nx-scene__emblem-icon" strokeWidth={1.15} />
        <span className="nx-scene__emblem-label">{theme.en}</span>
      </div>

      <div className="nx-scene__code">{theme.code}</div>

      <div className="nx-scene__ticker nx-scene__ticker--r">
        {theme.en} // NEXUS ARENA // SECTOR {theme.code} // LIVE TELEMETRY //
      </div>
      <div className="nx-scene__ticker nx-scene__ticker--l">
        {theme.fa} // {theme.en} // {theme.code} // NEXUS COMMAND //
      </div>
    </div>
  );
}
