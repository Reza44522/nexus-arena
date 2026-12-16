/* ═══════════════════════════════════════════════════════════════
   NEXUS ARENA — Battle Engine v1 (موتور محلی تحلیل نبرد)

   جایگزین کامل بخش هوش مصنوعی (مدل ابری / API خارجی):
   کاملاً آفلاین، قطعی (deterministic) و بدون هیچ کلید یا درخواست شبکه.
   خروجی دقیقاً همان ساختاری است که رابط کاربری جنگ انتظار دارد:
   { sa, sd, att, def, pub, report: { source:'staff', phases, ... } }
   ═══════════════════════════════════════════════════════════════ */

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const faNum = (n) => String(n).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
const clamp = (n, a, b) => Math.max(a, Math.min(b, Math.round(Number(n) || 0)));

/* ─────────── واژگان تاکتیکی ─────────── */
const TACTICS = [
  {
    key: 'air',
    label: 'برتری هوایی',
    terms: ['هوایی', 'پدافند', 'جنگنده', 'بمباران', 'پهپاد', 'ضد هوایی', 'رادار', 'شناسایی هوایی'],
    attack: 'شبکه پدافندی حریف را با موج اول جنگنده‌ها و پهپادهای شناسایی آزمایش کرد',
    defend: 'پدافند لایه‌ای را فعال و مسیرهای پروازی را با رادار پوشش داد',
  },
  {
    key: 'armor',
    label: 'یورش زرهی',
    terms: ['زرهی', 'تانک', 'کمین', 'یورش', 'نفوذ'],
    attack: 'ستون‌های زرهی را در محور اصلی هدایت کرد و خطوط مقدم را تحت فشار گذاشت',
    defend: 'تانک‌ها را در نقاط کور پنهان و کمین‌های ضدزره چید',
  },
  {
    key: 'missile',
    label: 'آتش موشکی',
    terms: ['موشک', 'توپخانه', 'راکت', 'بمبارده', 'آتش'],
    attack: 'با آتش موشکی و توپخانه‌ای، عقبه و انبارهای تدارکاتی را هدف گرفت',
    defend: 'سایت‌های موشکی را پراکنده و با آتش متقابل پاسخ داد',
  },
  {
    key: 'cyber',
    label: 'جنگ الکترونیک',
    terms: ['الکترونیک', 'سایبری', 'اطلاعات', 'جاسوسی', 'رمزنگاری', 'اختلال'],
    attack: 'کانال‌های فرماندهی حریف را مختل و داده‌های شناسایی را پیش از حمله جمع کرد',
    defend: 'شبکه ارتباطی را ایزوله و پیام‌های فریب را در کانال‌های شنودشده تزریق کرد',
  },
  {
    key: 'naval',
    label: 'محاصره دریایی',
    terms: ['دریایی', 'زیردریایی', 'محاصره', 'بندر', 'اسکله'],
    attack: 'مسیرهای دریایی و خطوط تأمین را بست',
    defend: 'بندرها را مین‌گذاری و ناوگان را در آب‌های کم‌عمق پخش کرد',
  },
  {
    key: 'logistics',
    label: 'زمینه‌چینی تدارکاتی',
    terms: ['لجستیک', 'تدارکات', 'پشتیبانی', 'سوخت', 'انبار', 'تأمین'],
    attack: 'زنجیره تأمین را پیش از نبرد تثبیت کرد تا فشار نبرد طولانی قابل تحمل باشد',
    defend: 'ذخایر را به عقب منتقل و مسیرهای جایگزین تأمین را فعال کرد',
  },
  {
    key: 'special',
    label: 'عملیات ویژه',
    terms: ['عملیات ویژه', 'چریک', 'غافلگیری', 'شب', 'نفوذ', 'تکاور'],
    attack: 'تیم‌های عملیات ویژه را برای ضربه به گره‌های فرماندهی حریف فرستاد',
    defend: 'گشت‌های شبانه و تیم‌های واکنش سریع را در نقاط حساس مستقر کرد',
  },
  {
    key: 'ground',
    label: 'نبرد زمینی',
    terms: ['حمله', 'دفاع', 'سنگر', 'خط مقدم', 'ضدحمله', 'عقب‌نشینی', 'روحیه', 'پیاده'],
    attack: 'پیاده‌نظام را در موج‌های پیاپی به خط تماس فرستاد',
    defend: 'سنگرها را حفظ و ضدحمله‌های محدود اجرا کرد',
  },
];

const TERM_LIST = TACTICS.flatMap((t) => t.terms);

/* ─────────── نویز / بی‌معنا بودن متن ─────────── */
function gibberishScore(text) {
  const s = String(text || '').trim();
  if (!s) return 3;
  let bad = 0;
  const words = s.split(/\s+/).filter(Boolean);
  const avgWord = words.length ? s.replace(/\s/g, '').length / words.length : s.length;
  if (avgWord > 18) bad += 1;
  if (words.length <= 2 && s.length > 60) bad += 1;
  const letters = (s.match(/[a-zا-ی]/gi) || []).length;
  const vowels = (s.match(/[aeiouآاایوههویي]/gi) || []).length;
  if (letters > 10 && vowels / letters < 0.18) bad += 1;
  if (!/\s/.test(s) && s.length > 40) bad += 1;
  const hasFa = /[ا-ی]/.test(s);
  const hasEnWord = /\b[a-zA-Z]{3,}\b/.test(s);
  if (!hasFa && !hasEnWord) bad += 1;
  return bad;
}

/* ─────────── امتیاز سناریو (۰ تا ۱۰۰) ─────────── */
export function scoreScenario(text) {
  const t = String(text || '').trim();
  if (!t) return 0;
  if (gibberishScore(t) >= 2) return 3;

  let s = Math.min(20, Math.floor(t.length / 60));
  let terms = 0;
  TERM_LIST.forEach((k) => {
    if (t.includes(k)) terms += 1;
  });
  s += Math.min(40, terms * 4);
  if (/[0-9۰-۹]/.test(t)) s += 8;
  if (t.includes('حمله') && t.includes('دفاع')) s += 12;
  if (t.includes('اگر') || t.includes('در صورت') || t.includes('در غیر')) s += 8;
  if (/(۱|۲|۳|1|2|3)[.)]/.test(t)) s += 6;
  return clamp(s, 0, 100);
}

/* ─────────── تشخیص تاکتیک‌های هر طرف ─────────── */
function detectTactics(text) {
  const t = String(text || '');
  const found = TACTICS.filter((x) => x.terms.some((k) => t.includes(k)));
  return found.length ? found : [TACTICS[TACTICS.length - 1]];
}

const hashOf = (s) => {
  let h = 2166136261;
  for (let i = 0; i < String(s).length; i++) {
    h ^= String(s).charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
};
const pick = (arr, seed) => arr[seed % arr.length];

const PHASE_TITLES = [
  ['فاز ۱ — شناسایی و ضربه اول', 'فاز ۲ — گره‌خوردن نبرد', 'فاز ۳ — تثبیت یا فروپاشی'],
  ['فاز ۱ — آرایش نیروها', 'فاز ۲ — درگیری اصلی', 'فاز ۳ — تصمیم نهایی'],
  ['فاز ۱ — تماس اولیه', 'فاز ۲ — نقطه اوج درگیری', 'فاز ۳ — پاکسازی میدان'],
];

/**
 * تحلیل کامل نبرد — کاملاً محلی و قطعی.
 * @returns {{sa:number,sd:number,att:string,def:string,pub:string,report:object}}
 */
export function analyzeBattle({
  attName = 'مهاجم',
  defName = 'مدافع',
  attScenario = '',
  defScenario = '',
  attCommit = 50,
  defCommit = 50,
  playerSide = 'att',
}) {
  const rawA = scoreScenario(attScenario);
  const rawD = scoreScenario(defScenario);

  // تعهد منابع (۰..۱۰۰) بخشی از کیفیت اجرای عملیات است
  const commitA = clamp(attCommit, 0, 100);
  const commitD = clamp(defCommit, 0, 100);
  const sa = clamp(rawA * 0.82 + commitA * 0.18, 0, 100);
  const sd = clamp(rawD * 0.82 + commitD * 0.18, 0, 100);

  const tacA = detectTactics(attScenario);
  const tacD = detectTactics(defScenario);
  const seed = hashOf(`${attScenario}|${defScenario}|${attCommit}|${defCommit}`);

  const gap = sa - sd;
  const aStrong = gap >= 0;
  const topA = tacA[0];
  const topD = tacD[0];

  /* ─── سه فاز نبرد ─── */
  const titles = pick(PHASE_TITLES, seed);
  const phaseWinners = [
    sa + 6 >= sd ? 'att' : 'def',
    aStrong ? 'att' : 'def',
    Math.abs(gap) < 8 ? 'draw' : gap > 0 ? 'att' : 'def',
  ];

  const phaseTexts = [
    {
      att: `${attName} با تعهد ${faNum(commitA)}٪ توان، ${topA.attack}.`,
      def: `${defName} در پاسخ، ${tacD[0].defend}.`,
    },
    {
      att: `موج دوم حمله با محوریت ${topA.label} اجرا شد؛ فشار روی گره‌های فرماندهی حریف افزایش یافت.`,
      def: `مدافع با تکیه بر ${topD.label} خط تماس را کوتاه کرد و هزینه پیشروی را بالا برد.`,
    },
    {
      att: sa >= sd
        ? 'مهاجم مواضع کلیدی را تثبیت کرد و ابتکار عمل را حفظ نمود.'
        : 'مهاجم با خستگی و کشیدگی خط تأمین، ناچار به تجدید آرایش شد.',
      def: sd > sa
        ? 'مدافع با ضدحمله هدفمند، ابتکار عمل را در دست گرفت.'
        : 'مدافع به سنگرهای عقب‌تر عقب نشست تا از فروپاشی کامل جلوگیری کند.',
    },
  ];

  const phases = titles.map((name, i) => ({
    name,
    att: phaseTexts[i].att,
    def: phaseTexts[i].def,
    winner: phaseWinners[i],
  }));

  /* ─── نقطه عطف / ستاره میدان ─── */
  const turning = Math.abs(gap) < 8
    ? 'نبرد در تعادل کامل ماند؛ هیچ‌کدام از طرفین نتوانست شکاف تعیین‌کننده‌ای باز کند و نتیجه در ثانیه‌های پایانی مشخص شد.'
    : aStrong
      ? `پس از تثبیت ${topA.label} توسط ${attName}، زنجیره فرماندهی ${defName} نتوانست آرایش خود را بازسازی کند و توازن میدان به سمت مهاجم برگشت.`
      : `${defName} با اجرای دقیق ${topD.label}، سرعت پیشروی مهاجم را گرفت و در میانه نبرد ابتکار عمل را به دست آورد.`;

  const mvp = aStrong
    ? `فرماندهی ${attName}: اجرای هم‌زمان ${topA.label} و حفظ انسجام نیروها تا پایان نبرد.`
    : `فرماندهی ${defName}: استفاده هوشمندانه از ${topD.label} برای شکستن ریتم حمله حریف.`;

  /* ─── تلفات (درصد از توان متعهدشده) ─── */
  const attLoss = clamp(18 + (100 - sa) * 0.42 + Math.abs(gap) * 0.06, 12, 68);
  const defLoss = clamp(18 + (100 - sd) * 0.42 + Math.abs(gap) * 0.06, 12, 68);
  const casualties = {
    att: `${faNum(attLoss)}٪ از توان مهاجم`,
    def: `${faNum(defLoss)}٪ از توان مدافع`,
  };

  /* ─── بازخورد مربیگری برای بازیکن ─── */
  const myRaw = playerSide === 'att' ? rawA : rawD;
  const theirRaw = playerSide === 'att' ? rawD : rawA;
  const myTac = playerSide === 'att' ? tacA : tacD;
  const myLabel = playerSide === 'att' ? attName : defName;

  const myStrengths = [
    myRaw >= 70
      ? `سناریوی ${myLabel} ساختارمند بود و ${myTac[0].label} را با جزئیات اجرایی ترکیب کرد.`
      : `سناریوی ${myLabel} حداقل یک محور عملیاتی روشن داشت و قابل اجرا بود.`,
    myRaw >= 50
      ? 'توالی مراحل و ذکر جزئیات، ابهام فرماندهی را کم کرد.'
      : 'نیت کلی عملیات برای نیروها قابل فهم بود.',
    theirRaw < myRaw
      ? 'کیفیت برنامه‌ریزی تو از حریف بالاتر بود و فشار روانی را روی او نگه داشت.'
      : 'در برابر سناریوی قوی‌تر حریف، انسجام خود را از دست ندادی.',
  ];

  const myWeaknesses = [
    myTac.length < 2
      ? 'تنها به یک محور تاکتیکی تکیه کردی؛ افزودن یک محور مکمل (مثلاً جنگ الکترونیک + زرهی) اثر را چند برابر می‌کند.'
      : 'ترکیب تاکتیک‌ها خوب بود، اما اولویت‌بندی بین آن‌ها شفاف نبود.',
    myRaw < 70
      ? 'به جزئیات اجرایی (زمان‌بندی، مسیر، ذخیره احتیاطی) کمتر پرداختی.'
      : 'برای بدترین حالت (شکست موج اول) طرح جایگزین مشخص نکردی.',
    (playerSide === 'att' ? attCommit : defCommit) > 85
      ? 'تعهد منابع بسیار بالا بود؛ در صورت شکست، ضربه اقتصادی سنگینی می‌خوری.'
      : 'می‌توانستی برای فشار بیشتر، سهم منابع را کمی بالاتر ببری.',
  ];

  const lessons = [
    'هر سناریو را با «هدف – مسیر – ذخیره احتیاطی» بنویس تا امتیاز ساختار بالاتر برود.',
    'حداقل سه واژه تخصصی از حوزه‌های مختلف (هوایی، زرهی، الکترونیک، تدارکات) به کار ببر.',
    'یک بند «اگر حریف … کرد، ما … می‌کنیم» اضافه کن؛ این بند بیشترین تأثیر را روی امتیاز دارد.',
  ];

  const pub = aStrong
    ? `${attName} با برتری ${faNum(Math.abs(gap))} امتیازی، میدان را به سمت خود متمایل کرد.`
    : `${defName} با اختلاف ${faNum(Math.abs(gap))} امتیاز، مقاومت را به برتری تبدیل کرد.`;

  return {
    sa,
    sd,
    att: `${attName}: ${pick([
      'اجرای منظم و مرحله‌بندی‌شده عملیات.',
      'برنامه‌ریزی دقیق با محورهای مشخص.',
      'فشار پیوسته و کنترل ریتم نبرد.',
    ], seed)}`,
    def: `${defName}: ${pick([
      'دفاع منعطف و استفاده از زمین.',
      'پاسخ سریع و بازسازی خطوط.',
      'مدیریت هوشمند ذخایر در طول نبرد.',
    ], seed + 1)}`,
    pub,
    report: {
      source: 'staff',
      phases,
      turning,
      mvp,
      casualties,
      myStrengths,
      myWeaknesses,
      lessons,
    },
  };
}

export default analyzeBattle;
