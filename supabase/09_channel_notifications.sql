-- ═══════════════════════════════════════════════════════════════════
--  NEXUS ARENA — 09) ضدتکرار اعلان‌های کانال (روبیکا / تلگرام)
--  اجرا در: Supabase Dashboard → SQL Editor
--  این فایل قابل اجرای مکرر است (idempotent) و هیچ داده‌ای را
--  حذف یا تغییر نمی‌دهد؛ فقط یک جدول + دو تابع اتمیک می‌سازد.
--
--  چه چیزی می‌سازد؟
--   • جدول public.channel_notifications — هر رویداد حداکثر یک‌بار به کانال می‌رود
--   • تابع nx_claim_channel_notification — رزرو اتمیک رویداد پیش از ارسال
--   • تابع nx_finish_channel_notification — ثبت نتیجهٔ ارسال (sent / failed)
--
--  رویدادهای پشتیبانی‌شده:
--   war_finished, alliance_created, statement_created, country_claimed,
--   season_opened, season_closed, season_ended,
--   war_started, alliance_war_started, coord_war_started, admin_announcement,
--   peace_deal, resolution_passed, economic_crisis, natural_disaster,
--   riot, government_change, un_news
--
--  امنیت:
--   • RLS فعال است و هیچ سیاستی برای anon/authenticated ندارد.
--   • فقط توابع SECURITY DEFINER (پس از احراز هویت کاربر در /api/notify)
--     به جدول دسترسی دارند.
--   • هیچ توکن یا کلید کانالی در این جدول ذخیره نمی‌شود.
--
--  اگر این فایل را اجرا نکنی، اطلاع‌رسانی با ضدتکرار در حافظهٔ سرور کار
--  می‌کند؛ ولی بین چند نمونهٔ سرورلس ممکن است پیام تکراری ارسال شود.
-- ═══════════════════════════════════════════════════════════════════

-- ── ۱) جدول رکورد ارسال‌ها ───────────────────────────────────────────
create table if not exists public.channel_notifications (
  event_key   text primary key,
  event_type  text not null,
  status      text not null default 'claimed',
  channels    jsonb not null default '{}'::jsonb,
  claimed_at  timestamptz not null default now(),
  finished_at timestamptz,
  created_at  timestamptz not null default now()
);

-- اگر نسخهٔ ناقصی از قبل ساخته شده، ستون‌های لازم را اضافه کن
alter table public.channel_notifications add column if not exists event_type  text;
alter table public.channel_notifications add column if not exists status      text default 'claimed';
alter table public.channel_notifications add column if not exists channels    jsonb default '{}'::jsonb;
alter table public.channel_notifications add column if not exists claimed_at  timestamptz default now();
alter table public.channel_notifications add column if not exists finished_at timestamptz;
alter table public.channel_notifications add column if not exists created_at  timestamptz default now();

-- محدودیت‌های نوع و وضعیت (نسخهٔ جدید، نوع رویدادها را گسترش می‌دهد)
-- ابتدا محدودیت قدیمی حذف و سپس با فهرست کامل بازسازی می‌شود تا اجرای مکرر
-- این فایل روی دیتابیس‌هایی که نسخهٔ قبلی را اجرا کرده‌اند هم اثر کند.
alter table public.channel_notifications
  drop constraint if exists channel_notifications_event_type_chk;
do $$
begin
  begin
    alter table public.channel_notifications
      add constraint channel_notifications_event_type_chk
      check (event_type in (
        'war_finished', 'alliance_created', 'statement_created', 'country_claimed',
        'season_opened', 'season_closed', 'season_ended',
        'war_started', 'alliance_war_started', 'coord_war_started',
        'admin_announcement',
        'peace_deal', 'resolution_passed', 'economic_crisis', 'natural_disaster',
        'riot', 'government_change', 'un_news'
      ));
  exception when others then
    raise notice 'channel_notifications_event_type_chk اضافه نشد: %', sqlerrm;
  end;
  if not exists (select 1 from pg_constraint where conname = 'channel_notifications_status_chk') then
    begin
      alter table public.channel_notifications
        add constraint channel_notifications_status_chk
        check (status in ('claimed', 'sent', 'failed'));
    exception when others then
      raise notice 'channel_notifications_status_chk اضافه نشد: %', sqlerrm;
    end;
  end if;
end $$;

create index if not exists idx_channel_notifications_status
  on public.channel_notifications (status, claimed_at);

-- ── ۲) امنیت: RLS فعال + بدون دسترسی مستقیم کلاینت ──────────────────
alter table public.channel_notifications enable row level security;

revoke all on table public.channel_notifications from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table public.channel_notifications from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on table public.channel_notifications from authenticated;
  end if;
end $$;

-- ── ۳) رزرو اتمیک رویداد ─────────────────────────────────────────────
-- خروجی true یعنی این درخواست مالک ارسال است؛ false یعنی قبلاً ارسال شده
-- یا درخواست دیگری هم‌زمان در حال ارسال است.
-- اگر ارسال قبلی شکست خورده باشد (status='failed') یا بیش از ۳ دقیقه در
-- وضعیت claimed گیر کرده باشد، دوباره قابل رزرو است.
create or replace function public.nx_claim_channel_notification(
  p_event_key text,
  p_event_type text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key     text := btrim(coalesce(p_event_key, ''));
  v_type    text := btrim(coalesce(p_event_type, ''));
  v_claimed text;
begin
  if length(v_key) < 5 or length(v_key) > 200 then
    return false;
  end if;
  if v_type not in (
    'war_finished', 'alliance_created', 'statement_created', 'country_claimed',
    'season_opened', 'season_closed', 'season_ended',
    'war_started', 'alliance_war_started', 'coord_war_started',
    'admin_announcement',
    'peace_deal', 'resolution_passed', 'economic_crisis', 'natural_disaster',
    'riot', 'government_change', 'un_news'
  ) then
    return false;
  end if;

  insert into public.channel_notifications (event_key, event_type, status, claimed_at)
  values (v_key, v_type, 'claimed', now())
  on conflict (event_key) do update
     set status      = 'claimed',
         event_type  = excluded.event_type,
         claimed_at  = now(),
         finished_at = null
   where public.channel_notifications.status = 'failed'
      or (public.channel_notifications.status = 'claimed'
          and public.channel_notifications.claimed_at < now() - interval '3 minutes')
  returning event_key into v_claimed;

  return v_claimed is not null;
end;
$$;

-- ── ۴) ثبت نتیجهٔ ارسال ───────────────────────────────────────────────
create or replace function public.nx_finish_channel_notification(
  p_event_key text,
  p_delivered boolean,
  p_channels  jsonb default '{}'::jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := btrim(coalesce(p_event_key, ''));
begin
  update public.channel_notifications
     set status      = case when coalesce(p_delivered, false) then 'sent' else 'failed' end,
         channels    = coalesce(p_channels, '{}'::jsonb),
         finished_at = now()
   where event_key = v_key;
  return found;
end;
$$;

-- ── ۵) مجوز اجرای توابع ──────────────────────────────────────────────
revoke all on function public.nx_claim_channel_notification(text, text) from public;
revoke all on function public.nx_finish_channel_notification(text, boolean, jsonb) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.nx_claim_channel_notification(text, text) from anon;
    revoke all on function public.nx_finish_channel_notification(text, boolean, jsonb) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.nx_claim_channel_notification(text, text) to authenticated;
    grant execute on function public.nx_finish_channel_notification(text, boolean, jsonb) to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.nx_claim_channel_notification(text, text) to service_role;
    grant execute on function public.nx_finish_channel_notification(text, boolean, jsonb) to service_role;
  end if;
end $$;

-- تازه‌سازی کش API سوپابیس تا توابع جدید فوراً دیده شوند
notify pgrst, 'reload schema';
