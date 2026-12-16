-- ═══════════════════════════════════════════════════════════════════
--  NEXUS ARENA — 06) رفع خطاهای ستون‌های spy_ops
--  اجرا در: Supabase Dashboard → SQL Editor
--
--  چرا این خطا می‌آید؟
--  تابع دیتابیسی spy_execute نتیجهٔ عملیات جاسوسی و اطلاعات به‌دست‌آمده را
--  در ستون‌های success و info_leaked ذخیره می‌کند، ولی این ستون‌ها در جدول
--  public.spy_ops ساخته نشده‌اند (نسخهٔ قدیمی جدول). نتیجه: هر عملیات
--  جاسوسی با خطای 42703 شکست می‌خورد.
--
--  این اسکریپت فقط همان ستون‌های گم‌شده را اضافه می‌کند؛
--  هیچ داده‌ای حذف، بازنویسی یا تغییر نمی‌شود.
--  اجرای مکرر آن هم بی‌خطر است (IF NOT EXISTS).
-- ═══════════════════════════════════════════════════════════════════

do $$
begin
  if to_regclass('public.spy_ops') is null then
    raise notice '⚠️ جدول public.spy_ops پیدا نشد؛ چیزی تغییر نکرد.';
  else
    alter table public.spy_ops
      add column if not exists success boolean default false;

    -- اطلاعاتی که مأموریت به سرقت برده (JSON) — تابع spy_execute آن را می‌نویسد
    alter table public.spy_ops
      add column if not exists info_leaked jsonb default '{}'::jsonb;

    -- فیلدهایی که UI تاریخچهٔ جاسوسی می‌خواند؛ اگر در نسخهٔ قدیمی نبودند،
    -- اینجا ساخته می‌شوند تا عملیات بعدی دوباره با خطای ستون متوقف نشود.
    alter table public.spy_ops
      add column if not exists wd_stolen numeric default 0;
    alter table public.spy_ops
      add column if not exists counter_detected boolean default false;

    raise notice '✅ ستون‌های spy_ops (success, info_leaked, wd_stolen, counter_detected) آماده‌اند.';
  end if;
end $$;

-- اگر نسخهٔ قدیمی جدول را با RLS محدود کرده بودی، این ستون با همان
-- سیاست‌های قبلی خوانده می‌شود و نیازی به policy جدید نیست.
-- (نوشتن همچنان فقط از طریق تابع spy_execute / سرویس‌رول انجام می‌شود.)

-- PostgREST کش schema را فوراً تازه کند تا خطای ستون از بین برود.
notify pgrst, 'reload schema';

-- بررسی نهایی (فقط گزارش، بدون تغییر داده)
do $$
declare
  n bigint;
begin
  if to_regclass('public.spy_ops') is not null then
    select count(*) into n from public.spy_ops;
    raise notice '✅ spy_ops آماده است — % ردیف. اکنون یک بار صفحهٔ /spy را رفرش کن.', n;
  end if;
end $$;
