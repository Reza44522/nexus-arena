/* ─────────── ابزار تاریخ شمسی / تهران (مشترک بین پنل‌ها) ─────────── */

export const JALALI_MONTHS = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
];

export const toFa = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);

export const pad2 = (n) => String(n).padStart(2, '0');

/* تبدیل تاریخ شمسی به میلادی (الگوریتم فشرده و دقیق) */
export function jalaaliToGregorian(jy, jm, jd) {
  jy += 1595;
  let days =
    -355668 +
    365 * jy +
    ~~(jy / 33) * 8 +
    ~~(((jy % 33) + 3) / 4) +
    jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * ~~(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * ~~(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * ~~(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += ~~((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const sal_a = [0, 31, (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm;
  for (gm = 0; gm < 13 && gd > sal_a[gm]; gm++) gd -= sal_a[gm];
  return { gy, gm, gd };
}

/* تاریخ/ساعت یک Date را به اجزای شمسی در منطقهٔ تهران تبدیل می‌کند */
export function dateToTehranParts(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US-u-ca-persian', {
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    timeZone: 'Asia/Tehran',
  }).formatToParts(d);
  const get = (t) => Number(parts.find((p) => p.type === t)?.value || 0);
  return {
    jy: get('year'),
    jm: get('month'),
    jd: get('day'),
    hh: get('hour') % 24,
    mm: get('minute'),
  };
}

/* اجزای شمسی تهران → ISO میلادی (UTC) — ساعت ایران = UTC+3:30 ثابت */
export function tehranPartsToIso({ jy, jm, jd, hh = 0, mm = 0 }) {
  const g = jalaaliToGregorian(Number(jy), Number(jm), Number(jd));
  const utcMs = Date.UTC(g.gy, g.gm - 1, g.gd, Number(hh) || 0, Number(mm) || 0) - 3.5 * 3600000;
  return { g, iso: new Date(utcMs).toISOString(), ms: utcMs };
}

export function nowTehranParts(date = new Date()) {
  return dateToTehranParts(date) || { jy: 1400, jm: 1, jd: 1, hh: 0, mm: 0 };
}

export function formatJalali(value, opts = {}) {
  if (!value) return '—';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    const options = {
      day: 'numeric', month: 'long', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
      timeZone: 'Asia/Tehran',
      ...opts,
    };
    Object.keys(options).forEach((k) => { if (options[k] === undefined) delete options[k]; });
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', options).format(d);
  } catch {
    return '—';
  }
}

export function formatJalaliDate(value) {
  return formatJalali(value, { hour: undefined, minute: undefined, weekday: undefined });
}
