-- ═══════════════════════════════════════════════════════════════════
--  NEXUS ARENA — 01) حذف کامل بخش هوش مصنوعی
--  اجرا در: Supabase Dashboard → SQL Editor
--  این فایل قابل اجرای مکرر است (idempotent).
-- ═══════════════════════════════════════════════════════════════════

-- ── ۰) تابع کمکی تشخیص ادمین (لازم برای امنیت توابع این فایل) ──────
create or replace function public.nx_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and p.deleted_at is null
  );
$$;

revoke all on function public.nx_is_admin() from public;
grant execute on function public.nx_is_admin() to authenticated;

-- ── ۱) حذف جدول تنظیمات AI (کلیدهای API و مدل‌ها) ──────────────────
drop table if exists public.ai_settings cascade;

-- ── ۲) حذف تابع ادمین مربوط به AI (هر امضایی که داشته باشد) ────────
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('admin_set_ai_settings', 'admin_get_ai_settings')
  loop
    execute 'drop function if exists ' || r.sig || ' cascade';
    raise notice 'dropped function: %', r.sig;
  end loop;
end $$;

-- ── ۳) تابع تمیز و امن برای ذخیره گزارش نبرد ───────────────────────
-- (جایگزین war_set_ai_report؛ همان ستون ai_report را پر می‌کند تا
--  هیچ تغییری در ساختار جدول لازم نباشد)
create or replace function public.war_set_battle_report(p_id uuid, p_report jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  -- فقط یکی از دو طرف نبرد یا ادمین اجازه ثبت گزارش دارد
  if not public.nx_is_admin() and not exists (
    select 1
    from public.war_matches m
    join public.player_countries pc
      on pc.id in (m.attacker_country, m.defender_country)
    where m.id = p_id
      and pc.user_id = auth.uid()
  ) then
    return jsonb_build_object('ok', false, 'error', 'دسترسی به این نبرد ندارید');
  end if;

  update public.war_matches
     set ai_report = p_report
   where id = p_id;

  return jsonb_build_object('ok', true);
exception
  when undefined_column then
    -- اگر ستون گزارش در نسخه‌های قدیمی نام دیگری داشت
    return jsonb_build_object('ok', false, 'error', 'ستون ai_report در war_matches وجود ندارد');
end $$;

revoke all on function public.war_set_battle_report(uuid, jsonb) from public;
grant execute on function public.war_set_battle_report(uuid, jsonb) to authenticated;

-- ── ۴) پاک‌سازی گزارش‌های قدیمی (اختیاری) ──────────────────────────
-- اگر می‌خواهی گزارش‌های تولیدشده توسط AI قبلی هم پاک شوند،
-- خط زیر را از حالت کامنت خارج کن:
-- update public.war_matches set ai_report = null where ai_report is not null;

do $$ begin
  raise notice '✅ بخش هوش مصنوعی با موفقیت حذف شد.';
end $$;
