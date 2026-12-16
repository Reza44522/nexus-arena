-- ═══════════════════════════════════════════════════════════════════
--  NEXUS ARENA — 05) نقشه زنده نبرد (War Live Map)
--  اجرا در: Supabase Dashboard → SQL Editor
--  این فایل قابل اجرای مکرر است (idempotent) و به داده‌های فعلی
--  شما دست نمی‌زند؛ فقط یک جدول رویداد + تریگرهای خودکار می‌سازد.
--
--  چه چیزی می‌سازد؟
--   • جدول public.war_live_events برای فید لحظه‌ای نقشه
--   • تریگر روی war_matches: شروع نبرد → شلیک، پایان نبرد → پیروزی/برخورد
--   • تریگر روی sanctions: تحریم جدید → رویداد تحریم
--   • Realtime publication برای پخش لحظه‌ای INSERT ها
--   • RLS فقط-خواندنی برای همه (نوشتن فقط از سمت دیتابیس/سرویس)
--
--  اگر این فایل را اجرا نکنی، نقشه زنده هم کار می‌کند و از داده‌های
--  war_matches / sanctions موجود استفاده می‌کند؛ فقط فید realtime و
--  تاریخچه رویدادهای ذخیره‌شده را نداری.
--
--  ⚠️ نکته مهم دربارهٔ شلیک خودکار:
--  این اسکریپت هیچ رویداد تصادفی/آموزشی نمی‌سازد؛ فقط رویدادهای واقعیِ
--  جنگ و تحریم را ثبت می‌کند. رزمایش آموزشی کاملاً سمت کلاینت و فقط با
--  دکمهٔ «رزمایش» و بین کشورِ بازیکن و اهداف انتخاب‌شده اجرا می‌شود.
-- ═══════════════════════════════════════════════════════════════════

-- ── ۱) جدول رویدادها ────────────────────────────────────────────────
create table if not exists public.war_live_events (
  id           uuid primary key default gen_random_uuid(),
  event_type   text not null default 'patrol',
  country_from text,
  country_to   text,
  match_id     text,
  title        text,
  meta         jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);

-- اگر قبلاً نسخه‌ای از جدول ساخته شده، ستون‌های جدید را اضافه کن
alter table public.war_live_events add column if not exists event_type   text;
alter table public.war_live_events add column if not exists country_from text;
alter table public.war_live_events add column if not exists country_to   text;
alter table public.war_live_events add column if not exists match_id     text;
alter table public.war_live_events add column if not exists title        text;
alter table public.war_live_events add column if not exists meta         jsonb default '{}'::jsonb;
alter table public.war_live_events add column if not exists created_at   timestamptz default now();

-- پاکسازی مقادیر ناسازگار قدیمی تا افزودن محدودیت هرگز شکست نخورد
update public.war_live_events
   set event_type = 'patrol'
 where event_type is null
    or event_type not in ('launch','intercept','impact','victory','spy','sanction','patrol');

-- نوع رویداد فقط از این مقادیر باشد (هماهنگ با TYPE_META در React)
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'war_live_events_type_chk'
      and conrelid = 'public.war_live_events'::regclass
  ) then
    alter table public.war_live_events
      add constraint war_live_events_type_chk
      check (event_type in ('launch','intercept','impact','victory','spy','sanction','patrol'));
  end if;
exception
  when others then
    raise notice 'ℹ️ محدودیت event_type اضافه نشد (نسخه قدیمی جدول؟): %', sqlerrm;
end $$;

create index if not exists idx_nx_live_created on public.war_live_events (created_at desc);
create index if not exists idx_nx_live_type    on public.war_live_events (event_type);
create index if not exists idx_nx_live_to      on public.war_live_events (country_to);

-- ── ۲) امنیت: همه می‌خوانند، هیچ‌کس از کلاینت نمی‌نویسد ──────────────
alter table public.war_live_events enable row level security;

drop policy if exists nx_live_events_read on public.war_live_events;
create policy nx_live_events_read
  on public.war_live_events
  for select
  to anon, authenticated
  using (true);

revoke insert, update, delete on public.war_live_events from anon, authenticated;
grant select on public.war_live_events to anon, authenticated;

-- ── ۳) تریگر نبردها: شروع → شلیک، پایان → پیروزی/برخورد ────────────
create or replace function public.nx_live_event_from_match()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_type  text;
  v_title text;
begin
  if new.attacker_country is null or new.defender_country is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_type  := 'launch';
    v_title := coalesce(nullif(new.public_result::text, ''), 'آغاز عملیات ترکیبی');
  elsif tg_op = 'UPDATE'
        and new.status = 'finished'
        and (old.status is distinct from 'finished') then
    if new.winner_country is not null
       and new.winner_country::text = new.attacker_country::text then
      v_type  := 'victory';
      v_title := coalesce(nullif(new.public_result::text, ''), 'پیروزی مهاجم در نبرد');
    elsif new.winner_country is not null
          and new.winner_country::text = new.defender_country::text then
      v_type  := 'intercept';
      v_title := coalesce(nullif(new.public_result::text, ''), 'دفاع موفق؛ رهگیری شد');
    else
      v_type  := 'impact';
      v_title := coalesce(nullif(new.public_result::text, ''), 'دفاع موفق؛ برخورد ثبت شد');
    end if;
  else
    return new;
  end if;

  insert into public.war_live_events (event_type, country_from, country_to, match_id, title, meta)
  values (
    v_type,
    new.attacker_country::text,
    new.defender_country::text,
    to_jsonb(new)->>'id',
    v_title,
    jsonb_build_object('mode', to_jsonb(new)->>'mode', 'status', to_jsonb(new)->>'status')
  );

  return new;
exception
  when others then
    -- هرگز نباید ثبت/پایان نبرد را بشکند (مثلاً اگر ستونی در نسخه قدیمی نبود)
    return new;
end $$;

do $$
begin
  if to_regclass('public.war_matches') is not null
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='war_matches' and column_name='attacker_country')
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='war_matches' and column_name='defender_country')
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='war_matches' and column_name='winner_country')
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='war_matches' and column_name='status')
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='war_matches' and column_name='public_result')
  then
    drop trigger if exists trg_nx_live_match on public.war_matches;
    create trigger trg_nx_live_match
      after insert or update on public.war_matches
      for each row execute function public.nx_live_event_from_match();
    raise notice '✅ trigger روی war_matches ساخته شد.';
  else
    raise notice '⚠️ جدول war_matches یا ستون‌های لازم پیدا نشد؛ تریگر نبرد ساخته نشد.';
  end if;
end $$;

-- ── ۴) تریگر تحریم‌ها ───────────────────────────────────────────────
create or replace function public.nx_live_event_from_sanction()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.attacker_country is null or new.defender_country is null then
    return new;
  end if;
  insert into public.war_live_events (event_type, country_from, country_to, title, meta)
  values (
    'sanction',
    new.attacker_country::text,
    new.defender_country::text,
    'تحریم بین‌المللی جدید علیه کشور هدف',
    jsonb_build_object('sanction', to_jsonb(new)->>'type')
  );
  return new;
exception
  when others then
    return new;
end $$;

do $$
begin
  if to_regclass('public.sanctions') is not null
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='sanctions' and column_name='attacker_country')
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='sanctions' and column_name='defender_country')
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='sanctions' and column_name='type')
  then
    drop trigger if exists trg_nx_live_sanction on public.sanctions;
    create trigger trg_nx_live_sanction
      after insert on public.sanctions
      for each row execute function public.nx_live_event_from_sanction();
    raise notice '✅ trigger روی sanctions ساخته شد.';
  else
    raise notice 'ℹ️ جدول sanctions یا ستون‌های لازم پیدا نشد؛ تریگر تحریم ساخته نشد.';
  end if;
end $$;

-- ── ۵) Real-time publication ────────────────────────────────────────
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'war_live_events'
     ) then
    alter publication supabase_realtime add table public.war_live_events;
    raise notice '✅ war_live_events به Realtime اضافه شد.';
  end if;
exception
  when others then
    raise notice 'ℹ️ افزودن به Realtime انجام نشد (دسترسی/تنظیمات): %', sqlerrm;
end $$;

-- ── ۶) پر کردن تاریخچه (فقط بار اول، اگر جدول خالی بود) ─────────────
--  از to_jsonb استفاده می‌کنیم تا اگر ستون‌های war_matches/sanctions
--  کمی متفاوت باشند، اسکریپت خطا ندهد و فقط ردیف‌های قابل‌استفاده را بردارد.
do $$
begin
  if to_regclass('public.war_matches') is not null
     and not exists (select 1 from public.war_live_events) then
    insert into public.war_live_events
      (event_type, country_from, country_to, match_id, title, created_at)
    select
      case
        when (to_jsonb(m)->>'status') = 'finished'
             and (to_jsonb(m)->>'winner_country') is not null
             and (to_jsonb(m)->>'winner_country') = (to_jsonb(m)->>'attacker_country') then 'victory'
        when (to_jsonb(m)->>'winner_country') is not null
             and (to_jsonb(m)->>'winner_country') = (to_jsonb(m)->>'defender_country') then 'intercept'
        when (to_jsonb(m)->>'status') = 'finished' then 'impact'
        else 'launch'
      end,
      to_jsonb(m)->>'attacker_country',
      to_jsonb(m)->>'defender_country',
      to_jsonb(m)->>'id',
      coalesce(nullif(to_jsonb(m)->>'public_result', ''), 'رویداد تاریخی نبرد'),
      coalesce((to_jsonb(m)->>'created_at')::timestamptz, now())
    from public.war_matches m
    where to_jsonb(m)->>'attacker_country' is not null
      and to_jsonb(m)->>'defender_country' is not null
    order by coalesce((to_jsonb(m)->>'created_at')::timestamptz, now()) desc
    limit 24;
    raise notice '✅ تاریخچه ۲۴ نبرد آخر به نقشه اضافه شد.';
  end if;
exception
  when others then
    raise notice 'ℹ️ تاریخچه نبردها کامل نشد (ساختار جدول متفاوت است): %', sqlerrm;
end $$;

do $$
begin
  if to_regclass('public.sanctions') is not null
     and not exists (select 1 from public.war_live_events where event_type = 'sanction') then
    insert into public.war_live_events (event_type, country_from, country_to, title, created_at)
    select 'sanction',
           to_jsonb(s)->>'attacker_country',
           to_jsonb(s)->>'defender_country',
           'تحریم بین‌المللی علیه کشور هدف',
           coalesce((to_jsonb(s)->>'created_at')::timestamptz, now())
    from public.sanctions s
    where to_jsonb(s)->>'defender_country' is not null
    order by coalesce((to_jsonb(s)->>'created_at')::timestamptz, now()) desc
    limit 6;
    raise notice '✅ تاریخچه تحریم‌ها به نقشه اضافه شد.';
  end if;
exception
  when others then
    raise notice 'ℹ️ تاریخچه تحریم‌ها کامل نشد (ساختار جدول متفاوت است): %', sqlerrm;
end $$;

-- ── ۷) رفرش کش API ──────────────────────────────────────────────────
notify pgrst, 'reload schema';

-- ── ۸) بررسی نهایی ──────────────────────────────────────────────────
do $$
declare
  n bigint;
begin
  select count(*) into n from public.war_live_events;
  raise notice '✅ نقشه زنده آماده است — % رویداد در جدول war_live_events.', n;
end $$;
