/* ═══════════════════════════════════════════════════════════════
   NEXUS AUDIO HUB — صداهای کوتاه سیستم
   • playNotificationSound: ضد تکرار (cooldown) برای اعلان/پیام دوست
   • playRadarPing: پینگ راداری سینتِز شده (بدون فایل مشترک با آژیر ادمین)
   ═══════════════════════════════════════════════════════════════ */

let lastNotificationAt = 0;

/** صدای اعلان کوتاه — اگر دو رویداد هم‌زمان برسند فقط یک‌بار پخش می‌شود. */
export function playNotificationSound({ volume = 0.9, cooldownMs = 1500 } = {}) {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (now - lastNotificationAt < cooldownMs) return;
  lastNotificationAt = now;

  try {
    const a = new Audio('/audio/notification.mp3');
    a.volume = volume;
    a.muted = true; // شروع بی‌صدا = مجاز از نظر Autoplay
    a.play()
      .then(() => {
        setTimeout(() => {
          try { a.muted = false; } catch {}
        }, 120);
      })
      .catch(() => {
        a.muted = false;
        const unlock = () => {
          window.removeEventListener('pointerdown', unlock);
          window.removeEventListener('keydown', unlock);
          a.play().catch(() => {});
        };
        window.addEventListener('pointerdown', unlock, { once: true });
        window.addEventListener('keydown', unlock, { once: true });
      });
  } catch {}
}

/* ─────────── پینگ راداری (WebAudio) ───────────
   صدای جاسوسی باید از آژیر اخطار ادمین کاملاً متمایز باشد؛
   بنابراین از فایل warning-siren استفاده نمی‌کنیم. */
let radarCtx = null;

export function playRadarPing() {
  if (typeof window === 'undefined') return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;

  try {
    if (!radarCtx || radarCtx.state === 'closed') radarCtx = new AC();
    const ctx = radarCtx;

    const schedule = () => {
      const t0 = ctx.currentTime + 0.02;
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, t0);
      master.gain.exponentialRampToValueAtTime(0.3, t0 + 0.02);
      master.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.15);
      master.connect(ctx.destination);

      // سه بوق کوتاه با فرکانس بالا (حس رادار)
      const pings = [
        { at: 0, from: 1180, to: 1560, dur: 0.16, gain: 0.55 },
        { at: 0.22, from: 1480, to: 1880, dur: 0.14, gain: 0.4 },
        { at: 0.48, from: 980, to: 1240, dur: 0.22, gain: 0.5 },
      ];
      pings.forEach((p) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const at = t0 + p.at;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(p.from, at);
        osc.frequency.exponentialRampToValueAtTime(p.to, at + p.dur);
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(p.gain, at + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, at + p.dur + 0.06);
        osc.connect(g);
        g.connect(master);
        osc.start(at);
        osc.stop(at + p.dur + 0.1);
      });

      // زیر‌باس ملایم برای حس سینمایی
      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(140, t0);
      sub.frequency.exponentialRampToValueAtTime(70, t0 + 0.6);
      subGain.gain.setValueAtTime(0.0001, t0);
      subGain.gain.exponentialRampToValueAtTime(0.18, t0 + 0.03);
      subGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.7);
      sub.connect(subGain);
      subGain.connect(master);
      sub.start(t0);
      sub.stop(t0 + 0.75);
    };

    if (ctx.state === 'suspended') {
      ctx.resume().then(schedule).catch(() => {});
    } else {
      schedule();
    }
  } catch {}
}
