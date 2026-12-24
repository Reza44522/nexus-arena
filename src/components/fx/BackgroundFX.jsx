import { useLocation } from 'react-router-dom';
import { useLiteDevice } from '../../utils/lite';
import { getRouteTheme } from '../../utils/routeFx';
import NexusLattice from './NexusLattice';

/* NEXUS v13 — "AURORA ENGINE" desktop animated backdrop.
   Desktop stack: route-tinted aurora blobs, interactive canvas lattice,
   star fields, holographic curtains, sweeping light beams, orbital rings,
   dual perspective grids, horizon arc, falling data columns, shooting stars,
   noise grain and scan sweep.
   Android/mobile (html.nx-lite / small screens): one static gradient div. */

export default function BackgroundFX() {
  const lite = useLiteDevice();
  const { pathname } = useLocation();
  const theme = getRouteTheme(pathname);

  /* lite branch: no canvas, no blur, no animated layers */
  if (lite) {
    return <div className="nx-bg-lite pointer-events-none fixed inset-0 -z-10" aria-hidden="true" />;
  }

  const { accent, accent2, rgb, rgb2 } = theme;

  return (
    <div
      data-nx-route={theme.key}
      className="nx-bg-desktop pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      aria-hidden="true"
    >
      <style>{`
        @keyframes nxAuroraA {
          0%,100% { transform: translate3d(0,0,0) rotate(0deg) scale(1); opacity:.30; }
          50%     { transform: translate3d(5%,-4%,0) rotate(10deg) scale(1.12); opacity:.50; }
        }
        @keyframes nxAuroraB {
          0%,100% { transform: translate3d(0,0,0) rotate(0deg) scale(1.05); opacity:.22; }
          50%     { transform: translate3d(-6%,5%,0) rotate(-9deg) scale(.94); opacity:.42; }
        }
        @keyframes nxAuroraC {
          0%,100% { transform: translate3d(0,0,0) scale(1); opacity:.26; }
          50%     { transform: translate3d(3%,-2%,0) scale(1.16); opacity:.44; }
        }
        @keyframes nxGridMove { to { background-position: 0 52px; } }
        @keyframes nxGridMoveX { to { background-position: 0 0, 52px 0; } }
        @keyframes nxShoot {
          0%   { transform: translate3d(-20vw, 16vh, 0) rotate(-30deg) scaleX(.6); opacity: 0; }
          3%   { opacity: 1; }
          16%  { transform: translate3d(82vw, -26vh, 0) rotate(-30deg) scaleX(1); opacity: 0; }
          100% { transform: translate3d(82vw, -26vh, 0) rotate(-30deg) scaleX(1); opacity: 0; }
        }
        @keyframes nxPulseGlow { 0%,100% { opacity:.45; } 50% { opacity:.9; } }
        @keyframes nxOrbit { to { transform: rotate(360deg); } }
        @keyframes nxRiseFog {
          0%   { transform: translate3d(0, 8%, 0) scale(1); opacity:.20; }
          50%  { transform: translate3d(2%, 0, 0) scale(1.04); opacity:.36; }
          100% { transform: translate3d(0, 8%, 0) scale(1); opacity:.20; }
        }
        @keyframes nxScanSweep {
          0%   { top: -5%; opacity: 0; }
          10%  { opacity: .9; }
          90%  { opacity: .9; }
          100% { top: 105%; opacity: 0; }
        }
        @keyframes nxCurtain {
          0%   { transform: translate3d(0, -2%, 0) skewX(-7deg) scaleY(1); opacity: .36; }
          50%  { transform: translate3d(-3%, 1%, 0) skewX(-11deg) scaleY(1.05); opacity: .62; }
          100% { transform: translate3d(2%, -1%, 0) skewX(-5deg) scaleY(0.98); opacity: .42; }
        }
        @keyframes nxStarDrift {
          from { background-position: 0 0, 70px 110px, 45px 30px; }
          to   { background-position: 190px 190px, -40px 240px, 195px -120px; }
        }
        @keyframes nxHorizonArc {
          0%,100% { opacity: .38; transform: translateX(-50%) scale(1); }
          50%     { opacity: .72; transform: translateX(-50%) scale(1.035); }
        }
        @keyframes nxBeamSweep {
          0%   { background-position: -60% 0; opacity: .25; }
          50%  { background-position: 80% 0; opacity: .7; }
          100% { background-position: 220% 0; opacity: .25; }
        }
        @keyframes nxCodeFall {
          from { background-position: 0 0, 0 0; }
          to   { background-position: 0 320px, 0 420px; }
        }
        @keyframes nxOrbitRev { to { transform: rotate(-360deg); } }
        @media (prefers-reduced-motion: reduce) {
          .nx-bg-anim { animation: none !important; }
        }
      `}</style>

      {/* base wash */}
      <div className="absolute inset-0 bg-[#04050d]" />
      <div
        className="absolute inset-0"
        style={{
          background:
            `radial-gradient(1200px 620px at 50% -18%, rgba(${rgb},.22), transparent 60%),` +
            `radial-gradient(900px 500px at 100% 10%, rgba(${rgb2},.17), transparent 60%),` +
            'radial-gradient(1000px 640px at 0% 85%, rgba(99,102,241,.18), transparent 62%)',
        }}
      />

      {/* living aurora blobs */}
      <div
        className="nx-bg-anim absolute -left-52 -top-52 h-[46rem] w-[46rem] rounded-full blur-[130px]"
        style={{
          background: `radial-gradient(circle, ${accent} 0%, rgba(${rgb},.25) 38%, transparent 66%)`,
          animation: 'nxAuroraA 20s ease-in-out infinite',
          opacity: 0.46,
        }}
      />
      <div
        className="nx-bg-anim absolute -bottom-64 -right-52 h-[50rem] w-[50rem] rounded-full blur-[140px]"
        style={{
          background: `radial-gradient(circle, ${accent2} 0%, rgba(${rgb2},.22) 38%, transparent 66%)`,
          animation: 'nxAuroraB 26s ease-in-out infinite',
          opacity: 0.4,
        }}
      />
      <div
        className="nx-bg-anim absolute -right-32 top-1/2 h-[34rem] w-[34rem] rounded-full blur-[120px]"
        style={{
          background: `radial-gradient(circle, rgba(${rgb},.5) 0%, rgba(${rgb2},.16) 44%, transparent 68%)`,
          animation: 'nxAuroraC 23s ease-in-out infinite',
        }}
      />
      <div
        className="nx-bg-anim absolute left-1/2 top-1/4 h-[34rem] w-[58rem] -translate-x-1/2 rounded-[50%] blur-[120px]"
        style={{
          background: `radial-gradient(ellipse, rgba(${rgb},.34) 0%, rgba(${rgb2},.15) 45%, transparent 70%)`,
          animation: 'nxRiseFog 22s ease-in-out infinite',
        }}
      />

      {/* interactive data lattice canvas */}
      <NexusLattice accent={accent} accent2={accent2} />

      {/* star dust */}
      <div
        className="nx-bg-anim absolute inset-0 opacity-[0.34]"
        style={{
          backgroundImage:
            `radial-gradient(rgba(${rgb},.75) 1px, transparent 1.3px),` +
            `radial-gradient(rgba(${rgb2},.62) 1px, transparent 1.3px),` +
            'radial-gradient(rgba(255,255,255,.5) 1px, transparent 1.2px)',
          backgroundSize: '210px 210px, 290px 290px, 150px 150px',
          backgroundPosition: '0 0, 70px 110px, 45px 30px',
          maskImage: 'radial-gradient(ellipse at 50% 32%, black 0%, rgba(0,0,0,.55) 48%, transparent 82%)',
          WebkitMaskImage: 'radial-gradient(ellipse at 50% 32%, black 0%, rgba(0,0,0,.55) 48%, transparent 82%)',
          animation: 'nxStarDrift 46s linear infinite',
        }}
      />

      {/* holographic curtains */}
      <div
        className="nx-bg-anim absolute -top-[16%] right-[5%] h-[92vh] w-[50vw] opacity-60 mix-blend-screen"
        style={{
          background:
            `repeating-linear-gradient(102deg, transparent 0 34px, rgba(${rgb},.11) 34px 36px, transparent 36px 86px, rgba(${rgb2},.09) 86px 88px, transparent 88px 150px)`,
          maskImage: 'linear-gradient(to bottom, transparent, black 20%, black 60%, transparent 94%)',
          WebkitMaskImage: 'linear-gradient(to bottom, transparent, black 20%, black 60%, transparent 94%)',
          filter: 'blur(8px)',
          animation: 'nxCurtain 24s ease-in-out infinite alternate',
          transformOrigin: 'top right',
        }}
      />
      <div
        className="nx-bg-anim absolute -top-[10%] left-[10%] h-[74vh] w-[26vw] opacity-35 mix-blend-screen"
        style={{
          background:
            `repeating-linear-gradient(82deg, transparent 0 22px, rgba(${rgb2},.14) 22px 24px, transparent 24px 68px)`,
          maskImage: 'linear-gradient(to bottom, transparent, black 25%, black 55%, transparent 92%)',
          WebkitMaskImage: 'linear-gradient(to bottom, transparent, black 25%, black 55%, transparent 92%)',
          filter: 'blur(12px)',
          animation: 'nxCurtain 31s ease-in-out -8s infinite alternate-reverse',
          transformOrigin: 'top left',
        }}
      />

      {/* sweeping light beams */}
      <span className="nx-bg-beam nx-bg-beam--1 nx-bg-anim" />
      <span className="nx-bg-beam nx-bg-beam--2 nx-bg-anim" />
      <span className="nx-bg-beam nx-bg-beam--3 nx-bg-anim" />

      {/* global conic light */}
      <div
        className="nx-bg-anim absolute left-1/2 top-1/2 h-[180vmax] w-[180vmax] -translate-x-1/2 -translate-y-1/2 opacity-[0.35] mix-blend-screen"
        style={{
          background:
            `conic-gradient(from 0deg, transparent 0deg, rgba(${rgb},.18) 42deg, transparent 96deg,` +
            `transparent 176deg, rgba(${rgb2},.16) 218deg, transparent 272deg,` +
            `transparent 342deg, rgba(251,191,36,.10) 358deg, transparent 360deg)`,
          animation: 'nxOrbit 110s linear infinite',
          maskImage: 'radial-gradient(circle, transparent 30%, black 55%, transparent 82%)',
          WebkitMaskImage: 'radial-gradient(circle, transparent 30%, black 55%, transparent 82%)',
        }}
      />

      {/* top holographic orbit */}
      <div
        className="nx-bg-anim absolute left-1/2 top-[-26rem] h-[52rem] w-[52rem] -translate-x-1/2 rounded-full opacity-[0.35]"
        style={{
          background:
            `conic-gradient(from 0deg, transparent 0deg, rgba(${rgb},.55) 26deg, transparent 64deg,` +
            `transparent 168deg, rgba(${rgb2},.45) 196deg, transparent 236deg,` +
            `transparent 340deg, rgba(251,191,36,.35) 352deg, transparent 360deg)`,
          maskImage: 'radial-gradient(circle, transparent 58%, black 60%, black 74%, transparent 76%)',
          WebkitMaskImage: 'radial-gradient(circle, transparent 58%, black 60%, black 74%, transparent 76%)',
          animation: 'nxOrbit 60s linear infinite',
        }}
      />

      {/* dotted telemetry orbit */}
      <div className="nx-bg-orbit nx-bg-anim" />

      {/* horizon arc */}
      <div
        className="nx-bg-anim absolute left-1/2 top-[62vh] h-[70vw] w-[130vw] rounded-[50%]"
        style={{
          background:
            `radial-gradient(ellipse at 50% 0%, rgba(${rgb},.10) 0%, rgba(99,102,241,.06) 32%, transparent 62%)`,
          borderTop: '1px solid rgba(103,232,249,.18)',
          boxShadow: `0 -20px 80px -30px rgba(${rgb},.35)`,
          animation: 'nxHorizonArc 12s ease-in-out infinite',
          pointerEvents: 'none',
        }}
      />

      {/* twin perspective floor grids */}
      <div
        className="absolute inset-x-0 bottom-0 h-[48vh]"
        style={{
          maskImage: 'linear-gradient(to top, black 10%, rgba(0,0,0,.55) 42%, transparent 92%)',
          WebkitMaskImage: 'linear-gradient(to top, black 10%, rgba(0,0,0,.55) 42%, transparent 92%)',
        }}
      >
        <div
          className="nx-bg-anim absolute inset-0 opacity-[0.22]"
          style={{
            backgroundImage:
              'linear-gradient(rgba(34,211,238,.55) 1px, transparent 1px), linear-gradient(90deg, rgba(34,211,238,.35) 1px, transparent 1px)',
            backgroundSize: '52px 52px',
            transform: 'perspective(760px) rotateX(58deg) scale(1.3)',
            transformOrigin: 'bottom',
            animation: 'nxGridMoveX 2.6s linear infinite',
          }}
        />
        <div
          className="nx-bg-anim absolute inset-0 opacity-[0.10]"
          style={{
            backgroundImage:
              'linear-gradient(rgba(232,121,249,.7) 1px, transparent 1px), linear-gradient(90deg, rgba(129,140,248,.6) 1px, transparent 1px)',
            backgroundSize: '26px 26px',
            transform: 'perspective(760px) rotateX(58deg) scale(1.3)',
            transformOrigin: 'bottom',
            animation: 'nxGridMove 1.9s linear infinite',
          }}
        />
        <div
          className="nx-bg-anim absolute inset-x-0 bottom-0 h-28"
          style={{
            background:
              'linear-gradient(to top, rgba(34,211,238,.28), rgba(34,211,238,.08) 45%, transparent)',
            animation: 'nxPulseGlow 6s ease-in-out infinite',
          }}
        />
        <div
          className="absolute inset-x-0 bottom-[26%] h-px"
          style={{
            background: 'linear-gradient(90deg, transparent, rgba(34,211,238,.75), transparent)',
            boxShadow: '0 0 22px rgba(34,211,238,.75)',
          }}
        />
      </div>

      {/* falling telemetry columns */}
      <span className="nx-bg-fall nx-bg-fall--l nx-bg-anim" />
      <span className="nx-bg-fall nx-bg-fall--r nx-bg-anim" />

      {/* shooting stars */}
      <span
        className="nx-bg-anim absolute left-0 top-[14%] h-px w-52 bg-gradient-to-r from-transparent via-cyan-200 to-transparent"
        style={{ animation: 'nxShoot 11s ease-in infinite', animationDelay: '1.2s' }}
      />
      <span
        className="nx-bg-anim absolute left-0 top-[46%] h-px w-40 bg-gradient-to-r from-transparent via-fuchsia-200 to-transparent"
        style={{ animation: 'nxShoot 15s ease-in infinite', animationDelay: '6.4s' }}
      />
      <span
        className="nx-bg-anim absolute left-0 top-[72%] h-px w-32 bg-gradient-to-r from-transparent via-amber-200 to-transparent"
        style={{ animation: 'nxShoot 19s ease-in infinite', animationDelay: '11s' }}
      />

      {/* noise grain */}
      <div
        className="absolute inset-0 opacity-[0.045] mix-blend-overlay"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2'/></filter><rect width='100%25' height='100%25' filter='url(%23n)' opacity='0.7'/></svg>\")",
        }}
      />

      {/* scan sweep */}
      <div
        className="nx-bg-anim absolute inset-x-0 h-px"
        style={{
          background: 'linear-gradient(90deg, transparent, rgba(34,211,238,.24), transparent)',
          animation: 'nxScanSweep 14s linear infinite',
        }}
      />

      {/* readability vignette */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(4,5,13,.70)_0%,transparent_50%)]" />
      <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse at center, transparent 46%, rgba(2,3,9,.44) 100%)' }} />
      <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#04050d] to-transparent" />
    </div>
  );
}
