-- =====================================================================
-- 08_market_admin_fix.sql
-- رفع خطای «UPDATE requires a WHERE clause» در کنترل بازار ادمین
-- ---------------------------------------------------------------------
-- چرا این خطا رخ می‌داد؟
--   برخی RPCهای مدیریت بازار (مثل admin_set_market_open) روی جدول‌های
--   تک‌ردیفی/گروهی UPDATE را بدون WHERE نوشته‌اند. افزونهٔ pg-safeupdate
--   سوپابیس این کار را از سمت API بلاک می‌کند و خطای
--   «UPDATE requires a WHERE clause» برمی‌گرداند.
--
-- این فایل چه می‌کند؟
--   ۱) اگر RLS روی market_settings روشن است، به ادمین اجازهٔ UPDATE
--      مستقیم (همیشه با WHERE id=1) می‌دهد تا دکمه‌های باز/بستن بازار
--      بدون وابستگی به RPC قدیمی کار کنند.
--   ۲) اگر RLS روی resources روشن است، به ادمین اجازهٔ UPDATE مستقیم
--      (همیشه با WHERE id=...) می‌دهد تا فرمان‌های پشتیبان (پامپ/دامپ،
--      فریز/آزادسازی، ریست و تنظیم دقیق قیمت) کار کنند.
--
-- ویژگی‌ها:
--   • کاملاً idempotent است (اجرای مکرر بی‌خطر است).
--   • هیچ داده‌ای را تغییر نمی‌دهد، حذف نمی‌کند و به RPCها دست نمی‌زند.
--   • اگر RLS جدولی خاموش باشد، دست نمی‌زند (همان‌طور که هست کار می‌کند).
--   • فقط دسترسی UPDATE را برای نقش authenticated و فقط وقتی
--     کاربر ادمین است باز می‌کند.
--
-- اجرا: Supabase → SQL Editor → این فایل را کامل Paste و Run کن.
-- =====================================================================

do $$
declare
  admin_expr text;
  rls_on boolean;
begin
  -- انتخاب تابع بررسی ادمین که در پروژه موجود است
  if to_regprocedure('public.is_admin()') is not null then
    admin_expr := 'public.is_admin()';
  elsif to_regprocedure('public.nx_is_admin()') is not null then
    admin_expr := 'public.nx_is_admin()';
  else
    -- آخرین راه‌حل: خواندن مستقیم نقش از پروفایل خود کاربر
    admin_expr := 'exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = ''admin'')';
  end if;

  -- ── ۱) market_settings ────────────────────────────────────────────
  if to_regclass('public.market_settings') is not null then
    select c.relrowsecurity
      into rls_on
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = 'market_settings';

    if rls_on then
      execute 'drop policy if exists nx_admin_market_settings_update on public.market_settings';
      execute format(
        'create policy nx_admin_market_settings_update on public.market_settings for update to authenticated using (%s) with check (%s)',
        admin_expr, admin_expr
      );
      raise notice '✅ market_settings: سیاست UPDATE ادمین آماده شد.';
    else
      raise notice 'ℹ️ market_settings: RLS خاموش است؛ UPDATE مستقیم از قبل آزاد است.';
    end if;
  else
    raise notice '⚠️ market_settings پیدا نشد؛ از این بخش رد شد.';
  end if;

  -- ── ۲) resources ─────────────────────────────────────────────────
  if to_regclass('public.resources') is not null then
    select c.relrowsecurity
      into rls_on
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = 'resources';

    if rls_on then
      execute 'drop policy if exists nx_admin_resources_update on public.resources';
      execute format(
        'create policy nx_admin_resources_update on public.resources for update to authenticated using (%s) with check (%s)',
        admin_expr, admin_expr
      );
      raise notice '✅ resources: سیاست UPDATE ادمین آماده شد.';
    else
      raise notice 'ℹ️ resources: RLS خاموش است؛ UPDATE مستقیم از قبل آزاد است.';
    end if;
  else
    raise notice '⚠️ resources پیدا نشد؛ از این بخش رد شد.';
  end if;

  raise notice '🏁 فایل 08_market_admin_fix.sql با موفقیت پایان یافت.';
end $$;

-- بررسی سریع (اختیاری): باید policyهای nx_admin_* را ببینی
-- select tablename, policyname, cmd, roles from pg_policies
--  where schemaname = 'public'
--    and tablename in ('market_settings', 'resources');
