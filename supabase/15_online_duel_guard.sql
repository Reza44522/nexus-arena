-- ═══════════════════════════════════════════════════════════════════════════
--  NEXUS ARENA — 15) محدودیت نبرد تن‌به‌تن به بازیکنان آنلاین
--  اجرا در: Supabase Dashboard → SQL Editor (پس از 14_urgent_transfers_war_health.sql)
--  • افزایشی و idempotent: فقط یک تابع و یک تریگر محافظ ساخته/جایگزین می‌شود؛
--    هیچ جدول/داده‌ای حذف یا تغییر داده نمی‌شود.
--  • پیش از اجرا از دیتابیس Backup بگیر (Database → Backups).
--  • قانون: هرگاه یک نبرد با mode = 'duel' (نبرد تن‌به‌تن) ساخته شود،
--    مالکِ کشور مدافع باید «آنلاین» باشد؛ یعنی:
--      profiles.status = 'active' و deleted_at is null
--      و last_seen در ۹۰ ثانیهٔ اخیر (هم‌راستا با PresenceHeartbeat و پنل ادمین).
--    در غیر این صورت درج نبرد با خطای فارسی رد می‌شود و حمله به کشور
--    بازیکن آفلاین اصلاً ثبت نمی‌شود (در کنار قفل سمت کلاینت در صفحهٔ جنگ).
--  • این محافظ روی مستقیم‌ترین مسیر (جدول war_matches) اعمال می‌شود تا
--    مستقل از پیاده‌سازی RPC war_declare_duel کار کند و نیاز به بازنویسی
--    تابع قدیمی (که در repo موجود نیست) نداشته باشد.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── ۱) تابع محافظ: درج/تغییر نبرد تن‌به‌تن فقط با کشورِ بازیکن آنلاین ─────────
create or replace function public.nx_war_matches_online_duel_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_status text;
  v_deleted_at timestamptz;
  v_last_seen timestamptz;
begin
  -- فقط نبرد تن‌به‌تن (duel) مشمول این قانون است؛ بلیتز/جام/جنگ اتحاد و سایر حالت‌ها دست‌نخورده می‌مانند.
  if new.mode is distinct from 'duel' then
    return new;
  end if;

  -- اگر جداول پایه در دسترس نباشند (محیط‌های ناقص/تست) مانع ایجاد نکنیم.
  if to_regclass('public.player_countries') is null or to_regclass('public.profiles') is null then
    return new;
  end if;

  execute 'select pc.user_id from public.player_countries pc where pc.id = $1 limit 1'
    into v_owner using new.defender_country;

  if v_owner is null then
    raise exception 'کشور هدف بازیکن فعالی ندارد — نبرد تن‌به‌تن فقط با بازیکنان آنلاین ممکن است'
      using errcode = 'P0001';
  end if;

  execute 'select p.status::text, p.deleted_at, p.last_seen from public.profiles p where p.id = $1 limit 1'
    into v_status, v_deleted_at, v_last_seen using v_owner;

  if v_status is distinct from 'active'
     or v_deleted_at is not null
     or v_last_seen is null
     or v_last_seen < (now() - interval '90 seconds') then
    raise exception 'حریف آفلاین است — نبرد تن‌به‌تن فقط با بازیکنان آنلاین ممکن است'
      using errcode = 'P0001';
  end if;

  return new;
end $$;

-- ── ۲) اتصال تریگر به war_matches (در صورت وجود جدول) ──────────────────────
do $$
begin
  if to_regclass('public.war_matches') is null then
    raise notice 'جدول public.war_matches وجود ندارد؛ تریگر محدودیت نبرد آنلاین ساخته نشد.';
    return;
  end if;

  drop trigger if exists trg_nx_war_matches_online_duel on public.war_matches;
  create trigger trg_nx_war_matches_online_duel
    before insert or update of mode, defender_country
    on public.war_matches
    for each row
    execute function public.nx_war_matches_online_duel_guard();

  raise notice 'تریگر trg_nx_war_matches_online_duel فعال شد: نبرد تن‌به‌تن فقط با بازیکنان آنلاین ثبت می‌شود.';
end $$;

-- ── ۳) بارگذاری مجدد کش اسکیما ────────────────────────────────────────────
notify pgrst, 'reload schema';
