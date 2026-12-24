import { useLiteDevice } from '../../utils/lite';

/* ═══════════════════════════════════════════════════════════════
   BackgroundFX v4 — صحنه سینمایی «NEXUS AURORA / OBSIDIAN»
   لایه‌ها: شفق قطبی • پرده نوری • افق نئونی • شبکه پرسپکتیو کف
            • حلقه مداری • ستاره‌های عمقی • شهاب‌ها • اسکنر نور • وینیت
   • دسکتاپ: همه لایه‌ها و انیمیشن‌ها فعال (نسخه کامل و پرجزئیات)
   • اندروید/موبایل: فقط یک پس‌زمینه ثابت و بسیار سبک (nx-bg-lite)
   ═══════════════════════════════════════════════════════════════ */

export default function BackgroundFX() {
  const lite = useLiteDevice();

  /* نسخه سبک اندروید/موبایل: بدون لایه‌های سنگین، بدون blur، بدون انیمیشن */
  if (lite) {
    return <div className="nx-bg-lite pointer-events-none fixed inset-0 -z-10" aria-hidden="true" />;
  }

  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
      <style>{`
        @keyframes nxAuroraA {
          0%,100% { transform: translate3d(0,0,0) rotate(0deg) scale(1); opacity:.30; }
          50%     { transform: translate3d(5%,-4%,0) rotate(10deg) scale(1.12); opacity:.48; }
        }
        @keyframes nxAuroraB {
          0%,100% { transform: translate3d(0,0,0) rotate(0deg) scale(1.05); opacity:.22; }
          50%     { transform: translate3d(-6%,5%,0) rotate(-9deg) scale(.94); opacity:.40; }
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
          50%  { transform: translate3d(2%, 0, 0) scale(1.04); opacity:.34; }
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
          from { background-position: 0 0, 70px 110px; }
          to   { background-position: 190px 190px, -40px 240px; }
        }
        @keyframes nxHorizonArc {
          0%,100% { opacity: .38; transform: translateX(-50%) scale(1); }
          50%     { opacity: .72; transform: translateX(-50%) scale(1.035); }
        }
      `}</style>

      {/* بوم پایه */}
      <div className="absolute inset-0 bg-[#04050d]" />
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(1200px 620px at 50% -18%, rgba(34,211,238,.22), transparent 60%),' +
            'radial-gradient(900px 500px at 100% 10%, rgba(232,121,249,.17), transparent 60%),' +
            'radial-gradient(1000px 640px at 0% 85%, rgba(99,102,241,.18), transparent 62%)',
        }}
      />

      {/* 🌌 شفق قطبی — دو لکه نور تنفسی */}
      <div
        className="absolute -left-52 -top-52 h-[46rem] w-[46rem] rounded-full blur-[130px]"
        style={{
          background: 'radial-gradient(circle, #22d3ee 0%, rgba(34,211,238,.25) 38%, transparent 66%)',
          animation: 'nxAuroraA 20s ease-in-out infinite',
          opacity: 0.46,
        }}
      />
      <div
        className="absolute -bottom-64 -right-52 h-[50rem] w-[50rem] rounded-full blur-[140px]"
        style={{
          background: 'radial-gradient(circle, #d946ef 0%, rgba(217,70,239,.22) 38%, transparent 66%)',
          animation: 'nxAuroraB 26s ease-in-out infinite',
          opacity: 0.38,
        }}
      />
      <div
        className="absolute left-1/2 top-1/4 h-[34rem] w-[58rem] -translate-x-1/2 rounded-[50%] blur-[120px]"
        style={{
          background: 'radial-gradient(ellipse, rgba(99,102,241,.40) 0%, rgba(251,191,36,.13) 45%, transparent 70%)',
          animation: 'nxRiseFog 22s ease-in-out infinite',
        }}
      />

      {/* ✨ ستاره‌های عمقی — نقطه‌های ریز الکان با حرکت آرام */}
      <div
        className="absolute inset-0 opacity-[0.34]"
        style={{
          backgroundImage:
            'radial-gradient(rgba(165,243,252,.65) 1px, transparent 1.3px),' +
            'radial-gradient(rgba(232,121,249,.5) 1px, transparent 1.3px),' +
            'radial-gradient(rgba(255,255,255,.45) 1px, transparent 1.2px)',
          backgroundSize: '210px 210px, 290px 290px, 150px 150px',
          backgroundPosition: '0 0, 70px 110px, 45px 30px',
          maskImage: 'radial-gradient(ellipse at 50% 32%, black 0%, rgba(0,0,0,.55) 48%, transparent 82%)',
          WebkitMaskImage: 'radial-gradient(ellipse at 50% 32%, black 0%, rgba(0,0,0,.55) 48%, transparent 82%)',
          animation: 'nxStarDrift 46s linear infinite',
        }}
      />

      {/* 🎐 پرده نوری اورورا — نوارهای مورب عمودی */}
      <div
        className="absolute -top-[16%] right-[5%] h-[92vh] w-[50vw] opacity-60 mix-blend-screen"
        style={{
          background:
            'repeating-linear-gradient(102deg, transparent 0 34px, rgba(34,211,238,.10) 34px 36px, transparent 36px 86px, rgba(232,121,249,.085) 86px 88px, transparent 88px 150px)',
          maskImage: 'linear-gradient(to bottom, transparent, black 20%, black 60%, transparent 94%)',
          WebkitMaskImage: 'linear-gradient(to bottom, transparent, black 20%, black 60%, transparent 94%)',
          filter: 'blur(8px)',
          animation: 'nxCurtain 24s ease-in-out infinite alternate',
          transformOrigin: 'top right',
        }}
      />
      <div
        className="absolute -top-[10%] left-[10%] h-[74vh] w-[26vw] opacity-35 mix-blend-screen"
        style={{
          background:
            'repeating-linear-gradient(82deg, transparent 0 22px, rgba(129,140,248,.14) 22px 24px, transparent 24px 68px)',
          maskImage: 'linear-gradient(to bottom, transparent, black 25%, black 55%, transparent 92%)',
          WebkitMaskImage: 'linear-gradient(to bottom, transparent, black 25%, black 55%, transparent 92%)',
          filter: 'blur(12px)',
          animation: 'nxCurtain 31s ease-in-out -8s infinite alternate-reverse',
          transformOrigin: 'top left',
        }}
      />

      {/* 🌊 نور چرخان سراسری — کل صفحه را زنده نگه می‌دارد */}
      <div
        className="absolute left-1/2 top-1/2 h-[180vmax] w-[180vmax] -translate-x-1/2 -translate-y-1/2 opacity-[0.35] mix-blend-screen"
        style={{
          background:
            'conic-gradient(from 0deg, transparent 0deg, rgba(34,211,238,.16) 42deg, transparent 96deg,' +
            'transparent 176deg, rgba(232,121,249,.14) 218deg, transparent 272deg,' +
            'transparent 342deg, rgba(251,191,36,.10) 358deg, transparent 360deg)',
          animation: 'nxOrbit 110s linear infinite',
          maskImage: 'radial-gradient(circle, transparent 30%, black 55%, transparent 82%)',
          WebkitMaskImage: 'radial-gradient(circle, transparent 30%, black 55%, transparent 82%)',
        }}
      />

      {/* 🛰 حلقه مداری هولوگرافیک بالای صفحه */}
      <div
        className="absolute left-1/2 top-[-26rem] h-[52rem] w-[52rem] -translate-x-1/2 rounded-full opacity-[0.35]"
        style={{
          background:
            'conic-gradient(from 0deg, transparent 0deg, rgba(34,211,238,.55) 26deg, transparent 64deg,' +
            'transparent 168deg, rgba(232,121,249,.45) 196deg, transparent 236deg,' +
            'transparent 340deg, rgba(251,191,36,.35) 352deg, transparent 360deg)',
          maskImage: 'radial-gradient(circle, transparent 58%, black 60%, black 74%, transparent 76%)',
          WebkitMaskImage: 'radial-gradient(circle, transparent 58%, black 60%, black 74%, transparent 76%)',
          animation: 'nxOrbit 60s linear infinite',
        }}
      />

      {/* 🌅 قوس افق درخشان — هاله بزرگ نیم‌دایره در مرکز صفحه */}
      <div
        className="absolute left-1/2 top-[62vh] h-[70vw] w-[130vw] rounded-[50%]"
        style={{
          background:
            'radial-gradient(ellipse at 50% 0%, rgba(34,211,238,.10) 0%, rgba(99,102,241,.06) 32%, transparent 62%)',
          borderTop: '1px solid rgba(103,232,249,.18)',
          boxShadow: '0 -20px 80px -30px rgba(34,211,238,.35)',
          animation: 'nxHorizonArc 12s ease-in-out infinite',
          pointerEvents: 'none',
        }}
      />

      {/* 🕹 شبکه پرسپکتیو کف صفحه */}
      <div
        className="absolute inset-x-0 bottom-0 h-[48vh]"
        style={{
          maskImage: 'linear-gradient(to top, black 10%, rgba(0,0,0,.55) 42%, transparent 92%)',
          WebkitMaskImage: 'linear-gradient(to top, black 10%, rgba(0,0,0,.55) 42%, transparent 92%)',
        }}
      >
        <div
          className="absolute inset-0 opacity-[0.20]"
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
          className="absolute inset-0 opacity-[0.10]"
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
          className="absolute inset-x-0 bottom-0 h-28"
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

      {/* ☄️ شهاب‌های نوری */}
      <span
        className="absolute left-0 top-[14%] h-px w-52 bg-gradient-to-r from-transparent via-cyan-200 to-transparent"
        style={{ animation: 'nxShoot 11s ease-in infinite', animationDelay: '1.2s' }}
      />
      <span
        className="absolute left-0 top-[46%] h-px w-40 bg-gradient-to-r from-transparent via-fuchsia-200 to-transparent"
        style={{ animation: 'nxShoot 15s ease-in infinite', animationDelay: '6.4s' }}
      />
      <span
        className="absolute left-0 top-[72%] h-px w-32 bg-gradient-to-r from-transparent via-amber-200 to-transparent"
        style={{ animation: 'nxShoot 19s ease-in infinite', animationDelay: '11s' }}
      />

      {/* 🎞 نویز فیلم */}
      <div
        className="absolute inset-0 opacity-[0.045] mix-blend-overlay"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2'/></filter><rect width='100%25' height='100%25' filter='url(%23n)' opacity='0.7'/></svg>\")",
        }}
      />

      {/* اسکنر نور افقی سراسری */}
      <div
        className="absolute inset-x-0 h-px"
        style={{
          background: 'linear-gradient(90deg, transparent, rgba(34,211,238,.2), transparent)',
          animation: 'nxScanSweep 14s linear infinite',
        }}
      />

      {/* وینیت بالا + پایین */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(4,5,13,.72)_0%,transparent_52%)]" />
      <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#04050d] to-transparent" />
    </div>
  );
}
