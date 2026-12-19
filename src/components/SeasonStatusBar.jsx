import { useAuth } from '../context/AuthContext';
import { useSeason } from '../context/SeasonContext';
import { countdownParts, formatCountdownShort } from './SeasonCountdown';
import { formatJalali } from '../utils/jalali';

/* نوار وضعیت سیزن در بالای سایت (برای بازیکنان و مهمان‌ها) */
export default function SeasonStatusBar() {
  const { profile } = useAuth();
  const { loaded, season, status, statusLabel, registrationAllowed, loginAllowed, closedMessage, now } = useSeason();

  if (!loaded || !season) return null;
  if (profile?.role === 'admin') return null;
  if (status === 'active' && registrationAllowed && loginAllowed) return null;

  const parts = [];
  if (status === 'waiting') {
    parts.push(`⏳ سیزن «${season.season_name}» در انتظار شروع است`);
    const startMs = season.starts_at ? new Date(season.starts_at).getTime() : NaN;
    if (Number.isFinite(startMs)) parts.push(`⏱ ${formatCountdownShort(countdownParts(startMs, now))} مانده`);
    if (season.starts_at) parts.push(`شروع: ${formatJalali(season.starts_at)}`);
    parts.push(`ثبت‌نام: ${registrationAllowed ? 'باز' : 'بسته'}`);
    parts.push(`ورود: ${loginAllowed ? 'باز' : 'بسته'}`);
  } else if (status === 'ended') {
    parts.push(`⏹ سیزن «${season.season_name}» به پایان رسیده است`);
    parts.push(closedMessage);
  } else if (status === 'closed') {
    parts.push(`🔒 ${closedMessage}`);
  } else {
    if (!registrationAllowed) parts.push('📝 ثبت‌نام بازیکنان بسته است');
    if (!loginAllowed) parts.push('🔑 ورود بازیکنان بسته است');
  }

  const tone = status === 'waiting'
    ? 'border-amber-400/25 bg-amber-500/10 text-amber-200'
    : status === 'active'
      ? 'border-cyan-400/25 bg-cyan-500/10 text-cyan-200'
      : 'border-rose-400/25 bg-rose-500/10 text-rose-200';

  return (
    <div className={`relative z-40 border-b px-4 py-2 text-center text-[11px] font-bold leading-5 ${tone}`}>
      <span className="opacity-70">وضعیت سیزن: {statusLabel}</span>
      <span className="mx-2 opacity-30">|</span>
      {parts.join(' • ')}
    </div>
  );
}
