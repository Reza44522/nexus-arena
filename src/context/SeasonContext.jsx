import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';

const SeasonContext = createContext(null);

export const SEASON_STATUS_LABEL = {
  active: 'فعال',
  waiting: 'در انتظار شروع',
  ended: 'پایان یافته',
  closed: 'بسته',
};

export const DEFAULT_CLOSED_MESSAGE = 'سیزن در حال حاضر غیرفعال است.';

/* محاسبهٔ وضعیت مؤثر از روی تنظیمات و زمان سرور (هم‌راستا با nx_season_status) */
export function computeSeasonStatus(season, nowMs) {
  if (!season) return 'active';
  if (season.manual_state === 'closed') return 'closed';
  const starts = season.starts_at ? new Date(season.starts_at).getTime() : null;
  const ends = season.ends_at ? new Date(season.ends_at).getTime() : null;
  if (starts !== null && Number.isFinite(starts) && nowMs < starts) return 'waiting';
  if (ends !== null && Number.isFinite(ends) && nowMs >= ends) return 'ended';
  return 'active';
}

export function SeasonProvider({ children }) {
  const [season, setSeason] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const offsetRef = useRef(0);
  const mountedRef = useRef(true);

  const load = useCallback(async () => {
    try {
      const result = await Promise.race([
        supabase.rpc('nx_season_state'),
        new Promise((resolve) => setTimeout(() => resolve({ data: null, error: { message: 'timeout' } }), 4500)),
      ]);
      if (!mountedRef.current) return;
      const data = result?.data;
      if (!result?.error && data && typeof data === 'object') {
        const serverMs = data.server_time ? new Date(data.server_time).getTime() : Date.now();
        offsetRef.current = Number.isFinite(serverMs) ? serverMs - Date.now() : 0;
        setSeason(data);
      }
    } catch {
      /* اگر تابع دیتابیس هنوز نصب نشده باشد، سایت بدون قفل سیزن کار می‌کند (fail-open). */
    } finally {
      if (mountedRef.current) {
        setNow(Date.now() + offsetRef.current);
        setLoaded(true);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    load();
    const tick = setInterval(() => setNow(Date.now() + offsetRef.current), 1000);

    const channel = supabase
      .channel('season-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'season_settings' }, () => {
        load();
      })
      .subscribe();

    return () => {
      mountedRef.current = false;
      clearInterval(tick);
      supabase.removeChannel(channel);
    };
  }, [load]);

  const status = season ? computeSeasonStatus(season, now) : 'active';
  const registrationOpen = season ? season.registration_open !== false : true;
  const loginOpen = season ? season.login_open !== false : true;
  /* ثبت‌نام و ورود بازیکنان فقط وقتی سیزن فعال است مجاز است؛ در وضعیت «در انتظار شروع»
     به‌جای فرم ورود/ثبت‌نام، شمارش معکوس آغاز سیزن نمایش داده می‌شود. */
  const registrationAllowed = status === 'active' && registrationOpen;
  const loginAllowed = status === 'active' && loginOpen;
  const playersAllowed = status === 'active' && loginOpen;

  const value = useMemo(() => ({
    season,
    loaded,
    now,
    status,
    statusLabel: SEASON_STATUS_LABEL[status] || status,
    registrationOpen,
    loginOpen,
    registrationAllowed,
    loginAllowed,
    playersAllowed,
    closedMessage: (season?.closed_message || '').trim() || DEFAULT_CLOSED_MESSAGE,
    reload: load,
  }), [season, loaded, now, status, registrationOpen, loginOpen, registrationAllowed, loginAllowed, playersAllowed, load]);

  return <SeasonContext.Provider value={value}>{children}</SeasonContext.Provider>;
}

export function useSeason() {
  const ctx = useContext(SeasonContext);
  if (!ctx) throw new Error('useSeason must be used inside <SeasonProvider>');
  return ctx;
}
