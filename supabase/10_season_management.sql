-- ═══════════════════════════════════════════════════════════════════
--  NEXUS ARENA — 10) مدیریت سیزن (Season Management)
--  اجرا در: Supabase Dashboard → SQL Editor
--  پیش‌نیاز: فایل‌های 01 تا 09 اجرا شده باشند.
--
--  این فایل:
--    ۱) جدول تک‌ردیفی season_settings را می‌سازد.
--    ۲) وضعیت مؤثر سیزن را از روی تاریخ شروع/پایان و حالت دستی محاسبه می‌کند
--       (active / waiting / ended / closed).
--    ۳) ثبت‌نام و ورود بازیکنان را در سطح دیتابیس و Auth مسدود می‌کند؛
--       ورود ادمین در هر وضعیتی آزاد است.
--    ۴) دسترسی بازیکنان و مهمان‌ها به جدول‌های اصلی بازی را هنگام بسته‌بودن
--       سیزن با RLS Restrictive می‌بندد (ادمین همیشه آزاد است).
--    ۵) RPC امن مدیریت سیزن را فقط برای ادمین‌ها فعال می‌کند.
--
--  کاملاً idempotent است؛ اجرای مکرر بی‌خطر است.
--  هیچ داده‌ای حذف نمی‌شود. مقدار اولیه، سایت را باز و فعال نگه می‌دارد.
-- ═══════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────────
--  ۱) جدول تنظیمات سیزن (فقط یک ردیف: id = 1)
-- ─────────────────────────────────────────────────────────────────
create table if not exists public.season_settings (
  id                 smallint primary key default 1 check (id = 1),
  season_name        text not null default 'سیزن ۱',
  manual_state       text not null default 'auto' check (manual_state in ('auto', 'closed')),
  starts_at          timestamptz,
  ends_at            timestamptz,
  duration_seconds   integer not null default 2592000 check (duration_seconds between 60 and 315360000),
  registration_open  boolean not null default true,
  login_open         boolean not null default true,
  closed_message     text not null default 'سیزن در حال حاضر غیرفعال است.',
  updated_by         uuid,
  updated_by_name    text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- سازگاری با نسخه‌های احتمالی قبلی
alter table public.season_settings add column if not exists season_name text not null default 'سیزن ۱';
alter table public.season_settings add column if not exists manual_state text not null default 'auto';
alter table public.season_settings add column if not exists starts_at timestamptz;
alter table public.season_settings add column if not exists ends_at timestamptz;
alter table public.season_settings add column if not exists duration_seconds integer not null default 2592000;
alter table public.season_settings add column if not exists registration_open boolean not null default true;
alter table public.season_settings add column if not exists login_open boolean not null default true;
alter table public.season_settings add column if not exists closed_message text not null default 'سیزن در حال حاضر غیرفعال است.';
alter table public.season_settings add column if not exists updated_by uuid;
alter table public.season_settings add column if not exists updated_by_name text;
alter table public.season_settings add column if not exists created_at timestamptz not null default now();
alter table public.season_settings add column if not exists updated_at timestamptz not null default now();

insert into public.season_settings (id)
values (1)
on conflict (id) do nothing;

-- فقط خواندن عمومی؛ نوشتن فقط از طریق RPCهای امن ادمین.
alter table public.season_settings enable row level security;
drop policy if exists nx_season_public_read on public.season_settings;
create policy nx_season_public_read
  on public.season_settings
  for select
  to anon, authenticated
  using (true);

revoke all on table public.season_settings from public;
revoke all on table public.season_settings from anon, authenticated;
grant select on table public.season_settings to anon, authenticated;

-- Realtime (اختیاری) — اگر publication موجود باشد.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.season_settings;
    exception when duplicate_object then
      null;
    end;
  end if;
exception when others then
  raise notice 'season_settings realtime skipped: %', sqlerrm;
end $$;

-- ─────────────────────────────────────────────────────────────────
--  ۱.۵) جدول لاگ اقدامات ادمین (تضمین وجود)
--  اگر فایل 03_security_hardening.sql قبلاً اجرا نشده باشد، این جدول
--  وجود ندارد و ثبت لاگ باعث خطای «relation public.admin_audit_log
--  does not exist» و شکست کل عملیات سیزن می‌شد. اینجا idempotent ساخته
--  می‌شود تا مدیریت سیزن به فایل ۰۳ وابسته نباشد.
-- ─────────────────────────────────────────────────────────────────
create table if not exists public.admin_audit_log (
  id         bigserial primary key,
  actor_id   uuid,
  action     text        not null,
  target_id  uuid,
  details    jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_nx_audit_created on public.admin_audit_log (created_at desc);
create index if not exists idx_nx_audit_actor   on public.admin_audit_log (actor_id);

alter table public.admin_audit_log enable row level security;

drop policy if exists "audit_admin_read" on public.admin_audit_log;
create policy "audit_admin_read"
  on public.admin_audit_log
  for select
  to authenticated
  using (public.nx_is_admin());

-- فقط خواندن برای ادمین‌ها؛ نوشتن صرفاً از طریق توابع SECURITY DEFINER.
revoke all on table public.admin_audit_log from anon;
revoke insert, update, delete, truncate, references, trigger on table public.admin_audit_log from authenticated;
grant select on table public.admin_audit_log to authenticated;

-- ─────────────────────────────────────────────────────────────────
--  ۲) محاسبه وضعیت سیزن
-- ─────────────────────────────────────────────────────────────────
create or replace function public.nx_season_status(
  p_manual_state text,
  p_starts_at    timestamptz,
  p_ends_at      timestamptz,
  p_now          timestamptz default now()
)
returns text
language sql
stable
as $$
  select case
    when coalesce(p_manual_state, 'auto') = 'closed' then 'closed'
    when p_starts_at is not null and p_now < p_starts_at then 'waiting'
    when p_ends_at is not null and p_now >= p_ends_at then 'ended'
    else 'active'
  end;
$$;

create or replace function public.nx_season_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  s         public.season_settings%rowtype;
  v_now     timestamptz := now();
  v_status  text;
begin
  select * into s from public.season_settings where id = 1;

  if not found then
    return jsonb_build_object(
      'season_name', 'سیزن ۱',
      'status', 'active',
      'manual_state', 'auto',
      'starts_at', null,
      'ends_at', null,
      'duration_seconds', 2592000,
      'registration_open', true,
      'login_open', true,
      'registration_allowed', true,
      'login_allowed', true,
      'players_allowed', true,
      'closed_message', 'سیزن در حال حاضر غیرفعال است.',
      'server_time', v_now,
      'updated_at', null
    );
  end if;

  v_status := public.nx_season_status(s.manual_state, s.starts_at, s.ends_at, v_now);

  return jsonb_build_object(
    'season_name', s.season_name,
    'status', v_status,
    'manual_state', s.manual_state,
    'starts_at', s.starts_at,
    'ends_at', s.ends_at,
    'duration_seconds', s.duration_seconds,
    'registration_open', s.registration_open,
    'login_open', s.login_open,
    'registration_allowed', (v_status in ('waiting', 'active') and s.registration_open),
    'login_allowed', (v_status in ('waiting', 'active') and s.login_open),
    'players_allowed', (v_status = 'active' and s.login_open),
    'closed_message', s.closed_message,
    'server_time', v_now,
    'updated_at', s.updated_at
  );
end $$;

create or replace function public.nx_season_registration_allowed()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select public.nx_season_status(s.manual_state, s.starts_at, s.ends_at, now()) in ('waiting', 'active')
       and s.registration_open
    from public.season_settings s
    where s.id = 1
  ), true);
$$;

create or replace function public.nx_season_login_allowed()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select public.nx_season_status(s.manual_state, s.starts_at, s.ends_at, now()) in ('waiting', 'active')
       and s.login_open
    from public.season_settings s
    where s.id = 1
  ), true);
$$;

create or replace function public.nx_season_data_allowed()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.nx_is_admin() or coalesce((
    select public.nx_season_status(s.manual_state, s.starts_at, s.ends_at, now()) = 'active'
       and s.login_open
    from public.season_settings s
    where s.id = 1
  ), true);
$$;

revoke all on function public.nx_season_status(text, timestamptz, timestamptz, timestamptz) from public;
revoke all on function public.nx_season_state() from public;
revoke all on function public.nx_season_registration_allowed() from public;
revoke all on function public.nx_season_login_allowed() from public;
revoke all on function public.nx_season_data_allowed() from public;

grant execute on function public.nx_season_state() to anon, authenticated;
grant execute on function public.nx_season_registration_allowed() to anon, authenticated;
grant execute on function public.nx_season_login_allowed() to anon, authenticated;
grant execute on function public.nx_season_data_allowed() to anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
--  ۳) بررسی ادمین و تازگی کاربر برای Triggerهای Auth
-- ─────────────────────────────────────────────────────────────────
create or replace function public.nx_auth_user_is_admin(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = p_user_id
      and p.role = 'admin'
      and p.deleted_at is null
  );
$$;

create or replace function public.nx_auth_user_is_new(p_user_id uuid, p_seconds integer default 300)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from auth.users u
    where u.id = p_user_id
      and u.created_at > now() - make_interval(secs => greatest(30, least(coalesce(p_seconds, 300), 3600)))
  );
$$;

revoke all on function public.nx_auth_user_is_admin(uuid) from public;
revoke all on function public.nx_auth_user_is_new(uuid, integer) from public;

create or replace function public.nx_revoke_player_sessions()
returns integer
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  affected integer := 0;
begin
  delete from auth.sessions s
  where not exists (
    select 1
    from public.profiles p
    where p.id = s.user_id
      and p.role = 'admin'
      and p.deleted_at is null
  );

  get diagnostics affected = row_count;
  return affected;
exception when others then
  raise notice 'nx_revoke_player_sessions skipped: %', sqlerrm;
  return 0;
end $$;

revoke all on function public.nx_revoke_player_sessions() from public;

-- ─────────────────────────────────────────────────────────────────
--  ۴) Triggerهای Auth: مسدودسازی ثبت‌نام/ورود بازیکنان
--     (ادمین در هر وضعیتی آزاد است)
-- ─────────────────────────────────────────────────────────────────
create or replace function public.nx_season_guard_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.nx_season_registration_allowed() then
    return new;
  end if;

  -- اگر هنوز هیچ ادمینی وجود ندارد، اجازهٔ ساخت اولین ادمین را بده.
  if not exists (
    select 1 from public.profiles p
    where p.role = 'admin' and p.deleted_at is null
  ) then
    return new;
  end if;

  raise exception 'season_registration_closed'
    using errcode = '42501',
          hint = 'Registration is closed for this season.';
end $$;

create or replace function public.nx_season_guard_login()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.nx_auth_user_is_admin(new.user_id) then
    return new;
  end if;

  if public.nx_season_login_allowed() then
    return new;
  end if;

  -- ثبت‌نامی که همین حالا انجام شده و ثبت‌نام باز است، می‌تواند سشن اولیه بگیرد.
  -- دسترسی به داده‌های بازی همچنان با RLS بسته است.
  if public.nx_season_registration_allowed()
     and public.nx_auth_user_is_new(new.user_id, 300) then
    return new;
  end if;

  raise exception 'season_login_closed'
    using errcode = '42501',
          hint = 'Login is closed for this season.';
end $$;

revoke all on function public.nx_season_guard_signup() from public;
revoke all on function public.nx_season_guard_login() from public;

do $$
begin
  if to_regclass('auth.users') is null or to_regclass('auth.sessions') is null then
    raise exception 'NX season: auth.users / auth.sessions not found; auth triggers were NOT installed';
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgname = 'nx_season_guard_signup'
      and tgrelid = 'auth.users'::regclass
  ) then
    execute 'create trigger nx_season_guard_signup before insert on auth.users for each row execute function public.nx_season_guard_signup()';
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgname = 'nx_season_guard_login'
      and tgrelid = 'auth.sessions'::regclass
  ) then
    execute 'create trigger nx_season_guard_login before insert on auth.sessions for each row execute function public.nx_season_guard_login()';
  end if;

  raise notice '✅ سیزن: Auth triggers نصب شدند (signup + login).';
end $$;

-- ─────────────────────────────────────────────────────────────────
--  ۵) هستهٔ اعمال تغییرات سیزن (فقط از طریق RPCهای امن صدا زده می‌شود)
-- ─────────────────────────────────────────────────────────────────
create or replace function public.nx_apply_season_patch(
  p_actor uuid,
  p_patch jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s               public.season_settings%rowtype;
  v_action        text;
  v_manual        text;
  v_start         timestamptz;
  v_end           timestamptz;
  v_duration      integer;
  v_reg           boolean;
  v_login         boolean;
  v_name          text;
  v_message       text;
  v_has_start     boolean := false;
  v_has_end       boolean := false;
  v_has_duration  boolean := false;
  v_has_reg       boolean := false;
  v_has_login     boolean := false;
  v_now           timestamptz := now();
  v_status        text;
  v_span          bigint;
  v_actor_name    text;
begin
  if p_actor is null then
    return jsonb_build_object('ok', false, 'error', 'شناسهٔ ادمین نامعتبر است');
  end if;

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'درخواست نامعتبر است');
  end if;

  select * into s from public.season_settings where id = 1 for update;
  if not found then
    insert into public.season_settings (id) values (1) returning * into s;
  end if;

  v_action       := nullif(btrim(coalesce(p_patch->>'action', '')), '');
  v_manual       := s.manual_state;
  v_start        := s.starts_at;
  v_end          := s.ends_at;
  v_duration     := greatest(60, least(coalesce(s.duration_seconds, 2592000), 315360000));
  v_reg          := s.registration_open;
  v_login        := s.login_open;
  v_name         := s.season_name;
  v_message      := s.closed_message;

  if v_action is not null and v_action not in
     ('save', 'start_now', 'end_now', 'close', 'reopen', 'toggle_registration', 'toggle_login') then
    return jsonb_build_object('ok', false, 'error', 'عملیات نامعتبر است');
  end if;

  v_has_start    := p_patch ? 'starts_at';
  v_has_end      := p_patch ? 'ends_at';
  v_has_duration := p_patch ? 'duration_seconds';
  v_has_reg      := p_patch ? 'registration_open';
  v_has_login    := p_patch ? 'login_open';

  if v_has_start then
    if p_patch->'starts_at' is null or jsonb_typeof(p_patch->'starts_at') = 'null'
       or btrim(coalesce(p_patch->>'starts_at', '')) = '' then
      v_start := null;
    else
      begin
        v_start := (p_patch->>'starts_at')::timestamptz;
      exception when others then
        return jsonb_build_object('ok', false, 'error', 'تاریخ شروع نامعتبر است');
      end;
    end if;
  end if;

  if v_has_end then
    if p_patch->'ends_at' is null or jsonb_typeof(p_patch->'ends_at') = 'null'
       or btrim(coalesce(p_patch->>'ends_at', '')) = '' then
      v_end := null;
    else
      begin
        v_end := (p_patch->>'ends_at')::timestamptz;
      exception when others then
        return jsonb_build_object('ok', false, 'error', 'تاریخ پایان نامعتبر است');
      end;
    end if;
  end if;

  if v_has_duration then
    begin
      v_duration := (p_patch->>'duration_seconds')::integer;
    exception when others then
      return jsonb_build_object('ok', false, 'error', 'مدت سیزن نامعتبر است');
    end;
    if v_duration < 60 or v_duration > 315360000 then
      return jsonb_build_object('ok', false, 'error', 'مدت سیزن باید بین ۱ دقیقه و ۱۰ سال باشد');
    end if;
  end if;

  if v_has_reg then
    begin v_reg := (p_patch->>'registration_open')::boolean;
    exception when others then return jsonb_build_object('ok', false, 'error', 'وضعیت ثبت‌نام نامعتبر است'); end;
  end if;

  if v_has_login then
    begin v_login := (p_patch->>'login_open')::boolean;
    exception when others then return jsonb_build_object('ok', false, 'error', 'وضعیت ورود نامعتبر است'); end;
  end if;

  if p_patch ? 'manual_state' then
    v_manual := nullif(btrim(coalesce(p_patch->>'manual_state', '')), '');
    if v_manual not in ('auto', 'closed') then
      return jsonb_build_object('ok', false, 'error', 'حالت سیزن نامعتبر است');
    end if;
  end if;

  if p_patch ? 'season_name' then
    v_name := left(btrim(coalesce(p_patch->>'season_name', '')), 80);
    if v_name = '' then v_name := 'سیزن'; end if;
  end if;

  if p_patch ? 'closed_message' then
    v_message := left(btrim(coalesce(p_patch->>'closed_message', '')), 500);
    if v_message = '' then v_message := 'سیزن در حال حاضر غیرفعال است.'; end if;
  end if;

  if v_action = 'start_now' then
    v_manual := 'auto';
    v_start  := v_now;
    v_end    := v_now + make_interval(secs => v_duration);
  elsif v_action = 'end_now' then
    v_manual := 'auto';
    v_end    := v_now;
    -- اگر سیزن هنوز شروع نشده (شروع در آینده) یا شروع ندارد، بازه را معتبر نگه دار.
    if v_start is null or v_start >= v_now then
      v_start := v_now - make_interval(secs => v_duration);
    end if;
  elsif v_action = 'close' then
    v_manual := 'closed';
  elsif v_action = 'reopen' then
    v_manual := 'auto';
  elsif v_action = 'toggle_registration' then
    v_reg := not s.registration_open;
  elsif v_action = 'toggle_login' then
    v_login := not s.login_open;
  elsif v_action = 'save' or v_action is null then
    -- منطق تاریخ/مدت برای ذخیرهٔ دستی:
    --   • اگر duration_seconds فرستاده شود و شروع مشخص باشد: پایان = شروع + مدت
    --   • اگر duration_seconds فرستاده شود و نه شروع و نه پایان مشخص نباشد: فقط مدت ذخیره می‌شود
    --   • اگر شروع/پایان هر دو مشخص باشند و مدتی فرستاده نشود: مدت از فاصلهٔ آن‌ها محاسبه می‌شود
    --   • اگر فقط یکی از تاریخ‌ها عوض شود، تاریخ دیگر حفظ می‌شود
    if v_has_duration then
      if v_start is not null then
        v_end := v_start + make_interval(secs => v_duration);
      elsif v_end is not null then
        return jsonb_build_object('ok', false, 'error', 'ابتدا زمان شروع سیزن را تعیین کنید');
      end if;
    elsif v_start is not null and v_end is not null then
      if v_end <= v_start then
        return jsonb_build_object('ok', false, 'error', 'زمان پایان باید بعد از زمان شروع باشد');
      end if;
      v_span := extract(epoch from (v_end - v_start))::bigint;
      if v_span < 60 or v_span > 315360000 then
        return jsonb_build_object('ok', false, 'error', 'مدت سیزن باید بین ۱ دقیقه و ۱۰ سال باشد');
      end if;
      v_duration := v_span::integer;
    end if;
  end if;

  if v_start is not null and v_end is not null and v_end <= v_start then
    return jsonb_build_object('ok', false, 'error', 'زمان پایان باید بعد از زمان شروع باشد');
  end if;

  v_duration := greatest(60, least(coalesce(v_duration, 2592000), 315360000));

  select p.username into v_actor_name from public.profiles p where p.id = p_actor;

  update public.season_settings
     set season_name       = v_name,
         manual_state      = v_manual,
         starts_at         = v_start,
         ends_at           = v_end,
         duration_seconds  = v_duration,
         registration_open = v_reg,
         login_open        = v_login,
         closed_message    = v_message,
         updated_by        = p_actor,
         updated_by_name   = v_actor_name,
         updated_at        = v_now
   where id = 1;

  -- ثبت لاگ هرگز نباید مانع اعمال تنظیمات سیزن شود.
  begin
    insert into public.admin_audit_log (actor_id, action, target_id, details)
    values (
      p_actor,
      'season_update:' || coalesce(v_action, 'save'),
      null,
      jsonb_build_object(
        'manual_state', v_manual,
        'starts_at', v_start,
        'ends_at', v_end,
        'duration_seconds', v_duration,
        'registration_open', v_reg,
        'login_open', v_login
      )
    );
  exception when others then
    null;
  end;

  -- وقتی ورود بسته است، سشن بازیکنان فعلی هم باطل می‌شود.
  if not public.nx_season_login_allowed() then
    perform public.nx_revoke_player_sessions();
  end if;

  v_status := public.nx_season_status(v_manual, v_start, v_end, v_now);

  return jsonb_build_object(
    'ok', true,
    'status', v_status,
    'season', public.nx_season_state()
  );
exception when others then
  return jsonb_build_object('ok', false, 'error', sqlerrm);
end $$;

revoke all on function public.nx_apply_season_patch(uuid, jsonb) from public;
revoke all on function public.nx_apply_season_patch(uuid, jsonb) from anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
--  ۶) RPC امن مدیریت سیزن (فقط ادمین)
-- ─────────────────────────────────────────────────────────────────
create or replace function public.admin_update_season(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.nx_is_admin() then
    return jsonb_build_object('ok', false, 'error', 'دسترسی ادمین لازم است');
  end if;

  return public.nx_apply_season_patch(auth.uid(), p_patch);
end $$;

revoke all on function public.admin_update_season(jsonb) from public;
grant execute on function public.admin_update_season(jsonb) to authenticated;

-- ─────────────────────────────────────────────────────────────────
--  ۷) RLS Restrictive برای داده‌های اصلی بازی
--     ادمین همیشه آزاد است. هنگام بسته‌بودن ورود/سیزن، بازیکن عادی
--     و مهمان حتی با توکن معتبر هم به این جدول‌ها دسترسی ندارد.
-- ─────────────────────────────────────────────────────────────────
do $$
declare
  t text;
  game_tables text[] := array[
    'profiles', 'player_countries', 'wars', 'war_matches', 'war_settings',
    'war_live_events', 'war_tournaments', 'tournament_registrations', 'matches',
    'alliances', 'alliance_members', 'alliance_messages', 'alliance_wars',
    'alliance_announcements', 'alliance_help_requests', 'coord_battles',
    'spy_ops', 'spy_settings', 'sanctions', 'market_settings', 'resources',
    'resource_prices', 'resource_transactions', 'military_inventory',
    'user_inventory', 'companies', 'missions', 'mission_claims',
    'achievements', 'user_achievements', 'tech_tree', 'country_tech',
    'notifications', 'notification_reads', 'private_messages', 'friendships',
    'friend_notifications', 'blocks', 'groups', 'group_members',
    'group_messages', 'tickets', 'ticket_replies', 'reports', 'treaties',
    'un_resolutions', 'un_votes', 'chat_messages', 'store_items',
    'statements', 'news_comments', 'news_reactions', 'news_views'
  ];
begin
  foreach t in array game_tables loop
    if to_regclass('public.' || t) is not null then
      if exists (
        select 1 from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = t and c.relrowsecurity
      ) then
        execute format('drop policy if exists nx_season_restrict_player_access on public.%I', t);
        execute format(
          'create policy nx_season_restrict_player_access on public.%I as restrictive for all to anon, authenticated using (public.nx_season_data_allowed()) with check (public.nx_season_data_allowed())',
          t
        );
        raise notice 'season restrictive policy applied → %', t;
      else
        raise notice 'season restrictive policy skipped (RLS off) → %', t;
      end if;
    end if;
  end loop;

  raise notice '✅ سیزن: RLS بازیکنان اعمال شد.';
end $$;

notify pgrst, 'reload schema';

do $$ begin
  raise notice '✅ مدیریت سیزن با موفقیت نصب شد.';
end $$;
