-- ═══════════════════════════════════════════════════════════════════
--  NEXUS ARENA — 11) پنل ادمین ربات روبیکا (Bot Admin Panel)
--  اجرا در: Supabase Dashboard → SQL Editor
--  پیش‌نیاز: فایل 10_season_management.sql اجرا شده باشد.
--
--  هدف:
--    • ورود ادمین در ربات با همان ایمیل/رمز ادمین سایت (Supabase Auth).
--    • نشست کوتاه‌مدت و Stateless برای ادمین ربات (بدون ذخیرهٔ رمز).
--    • اعمال تنظیمات سیزن از داخل ربات با همان RPC و همان قوانین دیتابیس.
--
--  امنیت:
--    • جدول‌های bot_admin_login_state و bot_admin_sessions RLS دارند و
--      هیچ سیاست یا دسترسی مستقیمی برای anon/authenticated ندارند.
--    • فقط توابع SECURITY DEFINER به آن‌ها دسترسی دارند.
--    • رمز عبور هرگز در دیتابیس ذخیره نمی‌شود؛ ایمیل موقت ورود به‌صورت
--      رمزنگاری‌شده (AES-GCM در سرور) نگه داشته می‌شود.
--    • توکن نشست فقط به‌شکل hash ذخیره می‌شود و در سرور از روی
--      RUBIKA_WEBHOOK_SECRET مشتق می‌شود؛ در چت یا دیتابیس ذخیره نمی‌شود.
--    • ساخت نشست فقط با JWT ادمین (auth.uid + nx_is_admin) ممکن است.
--    • هر عملیات سیزن دوباره نقش ادمین را از profiles بررسی می‌کند.
--
--  کاملاً idempotent است؛ اجرای مکرر بی‌خطر است.
-- ═══════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────────
--  ۱) جدول‌های داخلی ربات
-- ─────────────────────────────────────────────────────────────────
create table if not exists public.bot_admin_login_state (
  rubika_user_id text primary key,
  chat_id        text not null,
  state          text not null default 'awaiting_email' check (state in ('awaiting_email', 'awaiting_password')),
  email_cipher   text,
  updated_at     timestamptz not null default now(),
  expires_at     timestamptz not null
);

create table if not exists public.bot_admin_sessions (
  id             bigserial primary key,
  rubika_user_id text not null,
  user_id        uuid not null,
  token_hash     text not null unique,
  slot           bigint not null,
  created_at     timestamptz not null default now(),
  expires_at     timestamptz not null,
  last_used_at   timestamptz
);

-- وضعیت ورودی‌های مرحله‌ای پنل ادمین (تنظیم مدت / زمان شروع) — فقط پس از تأیید نشست.
create table if not exists public.bot_admin_flows (
  rubika_user_id text primary key,
  chat_id        text not null,
  flow           text not null check (flow in ('duration', 'start_at')),
  updated_at     timestamptz not null default now(),
  expires_at     timestamptz not null
);

create index if not exists idx_bot_admin_sessions_user
  on public.bot_admin_sessions (rubika_user_id, expires_at desc);

create index if not exists idx_bot_admin_login_expires
  on public.bot_admin_login_state (expires_at);

create index if not exists idx_bot_admin_flows_expires
  on public.bot_admin_flows (expires_at);

alter table public.bot_admin_login_state enable row level security;
alter table public.bot_admin_sessions enable row level security;
alter table public.bot_admin_flows enable row level security;

revoke all on table public.bot_admin_login_state from public;
revoke all on table public.bot_admin_login_state from anon, authenticated;
revoke all on table public.bot_admin_sessions from public;
revoke all on table public.bot_admin_sessions from anon, authenticated;
revoke all on table public.bot_admin_flows from public;
revoke all on table public.bot_admin_flows from anon, authenticated;

-- ─────────────────────────────────────────────────────────────────
--  ۲) وضعیت مرحلهٔ ورود (فقط برای جریان دو مرحله‌ای ایمیل → رمز)
-- ─────────────────────────────────────────────────────────────────
create or replace function public.nx_bot_login_begin(
  p_user text,
  p_chat text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user text := btrim(coalesce(p_user, ''));
  v_chat text := btrim(coalesce(p_chat, ''));
begin
  if v_user !~ '^u0[A-Za-z0-9]{30}$' or v_chat !~ '^b0[A-Za-z0-9]{30}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_ids');
  end if;

  delete from public.bot_admin_login_state where expires_at <= now();
  delete from public.bot_admin_flows where expires_at <= now();

  insert into public.bot_admin_login_state (rubika_user_id, chat_id, state, email_cipher, updated_at, expires_at)
  values (v_user, v_chat, 'awaiting_email', null, now(), now() + interval '10 minutes')
  on conflict (rubika_user_id) do update
     set chat_id      = excluded.chat_id,
         state        = 'awaiting_email',
         email_cipher = null,
         updated_at   = now(),
         expires_at   = excluded.expires_at;

  return jsonb_build_object('ok', true);
end $$;

create or replace function public.nx_bot_login_set_email(
  p_user text,
  p_cipher text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user   text := btrim(coalesce(p_user, ''));
  v_cipher text := btrim(coalesce(p_cipher, ''));
  v_hit    integer := 0;
begin
  if v_user !~ '^u0[A-Za-z0-9]{30}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_user');
  end if;
  if length(v_cipher) < 16 or length(v_cipher) > 2000 then
    return jsonb_build_object('ok', false, 'error', 'invalid_cipher');
  end if;

  update public.bot_admin_login_state
     set state        = 'awaiting_password',
         email_cipher = v_cipher,
         updated_at   = now(),
         expires_at   = now() + interval '10 minutes'
   where rubika_user_id = v_user
     and state = 'awaiting_email'
     and expires_at > now();

  get diagnostics v_hit = row_count;
  if v_hit = 0 then
    return jsonb_build_object('ok', false, 'error', 'state_not_found');
  end if;

  return jsonb_build_object('ok', true);
end $$;

create or replace function public.nx_bot_login_get_state(p_user text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user text := btrim(coalesce(p_user, ''));
  s      public.bot_admin_login_state%rowtype;
begin
  if v_user !~ '^u0[A-Za-z0-9]{30}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_user');
  end if;

  select * into s from public.bot_admin_login_state where rubika_user_id = v_user;
  if not found then
    return jsonb_build_object('ok', true, 'state', 'none');
  end if;
  if s.expires_at <= now() then
    delete from public.bot_admin_login_state where rubika_user_id = v_user;
    return jsonb_build_object('ok', true, 'state', 'none');
  end if;

  return jsonb_build_object(
    'ok', true,
    'state', s.state,
    'chat_id', s.chat_id,
    'email_cipher', s.email_cipher
  );
end $$;

create or replace function public.nx_bot_login_clear(p_user text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user text := btrim(coalesce(p_user, ''));
begin
  if v_user !~ '^u0[A-Za-z0-9]{30}$' then
    return false;
  end if;
  delete from public.bot_admin_login_state where rubika_user_id = v_user;
  return true;
end $$;

-- ─────────────────────────────────────────────────────────────────
--  ۳) نشست ادمین ربات (hash توکن، بدون ذخیرهٔ توکن خام)
-- ─────────────────────────────────────────────────────────────────
create or replace function public.nx_bot_session_create(
  p_user       text,
  p_token_hash text,
  p_slot       bigint,
  p_expires_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user text := btrim(coalesce(p_user, ''));
  v_hash text := lower(btrim(coalesce(p_token_hash, '')));
  v_uid  uuid := auth.uid();
begin
  -- این تابع فقط با JWT ادمین قابل فراخوانی است.
  if not public.nx_is_admin() then
    return jsonb_build_object('ok', false, 'error', 'admin_required');
  end if;
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'admin_required');
  end if;
  if v_user !~ '^u0[A-Za-z0-9]{30}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_user');
  end if;
  if v_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_hash');
  end if;
  if p_slot is null or p_slot <= 0 then
    return jsonb_build_object('ok', false, 'error', 'invalid_slot');
  end if;
  if p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '49 hours' then
    return jsonb_build_object('ok', false, 'error', 'invalid_expiry');
  end if;

  delete from public.bot_admin_sessions
   where expires_at <= now()
      or rubika_user_id = v_user;

  insert into public.bot_admin_sessions (rubika_user_id, user_id, token_hash, slot, expires_at)
  values (v_user, v_uid, v_hash, p_slot, p_expires_at);

  return jsonb_build_object('ok', true);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'hash_conflict');
end $$;

-- هلپر داخلی: user_id ادمین معتبر را برمی‌گرداند یا null.
create or replace function public.nx_bot_session_user(
  p_user   text,
  p_hashes text[]
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user    text := btrim(coalesce(p_user, ''));
  v_session public.bot_admin_sessions%rowtype;
  v_is_admin boolean;
begin
  if v_user !~ '^u0[A-Za-z0-9]{30}$' then
    return null;
  end if;
  if p_hashes is null or array_length(p_hashes, 1) is null or array_length(p_hashes, 1) > 4 then
    return null;
  end if;
  if exists (
    select 1 from unnest(p_hashes) as h
    where h is null or h !~ '^[0-9a-f]{64}$'
  ) then
    return null;
  end if;

  select * into v_session
    from public.bot_admin_sessions s
   where s.rubika_user_id = v_user
     and s.expires_at > now()
     and s.token_hash = any(p_hashes)
   order by s.created_at desc
   limit 1;

  if not found then
    return null;
  end if;

  select exists (
    select 1 from public.profiles p
    where p.id = v_session.user_id
      and p.role = 'admin'
      and p.deleted_at is null
  ) into v_is_admin;

  if not v_is_admin then
    delete from public.bot_admin_sessions where id = v_session.id;
    return null;
  end if;

  update public.bot_admin_sessions set last_used_at = now() where id = v_session.id;
  return v_session.user_id;
end $$;

create or replace function public.nx_bot_session_check(
  p_user   text,
  p_hashes text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid      uuid;
  v_username text;
begin
  v_uid := public.nx_bot_session_user(p_user, p_hashes);
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'session_invalid');
  end if;

  select p.username into v_username from public.profiles p where p.id = v_uid;
  return jsonb_build_object(
    'ok', true,
    'user_id', v_uid,
    'username', coalesce(v_username, ''),
    'season', public.nx_season_state()
  );
end $$;

create or replace function public.nx_bot_session_delete(
  p_user   text,
  p_hashes text[]
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user text := btrim(coalesce(p_user, ''));
begin
  if v_user !~ '^u0[A-Za-z0-9]{30}$' then
    return false;
  end if;
  if p_hashes is null or array_length(p_hashes, 1) is null or array_length(p_hashes, 1) > 4 then
    return false;
  end if;
  if exists (
    select 1 from unnest(p_hashes) as h
    where h is null or h !~ '^[0-9a-f]{64}$'
  ) then
    return false;
  end if;

  delete from public.bot_admin_sessions
   where rubika_user_id = v_user
     and token_hash = any(p_hashes);

  delete from public.bot_admin_flows where rubika_user_id = v_user;

  return true;
end $$;

create or replace function public.nx_bot_session_action(
  p_user   text,
  p_hashes text[],
  p_patch  jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
begin
  v_uid := public.nx_bot_session_user(p_user, p_hashes);
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'session_invalid');
  end if;

  delete from public.bot_admin_flows where rubika_user_id = btrim(coalesce(p_user, ''));
  return public.nx_apply_season_patch(v_uid, p_patch);
end $$;

-- ─────────────────────────────────────────────────────────────────
--  ۳.۴) ضدتکرار اعلان کانال برای ربات
--       ربات فقط کلید anon دارد؛ این دو پوشش امن، نشست ادمین ربات را
--       اعتبارسنجی و سپس همان منطق nx_claim/finish را اجرا می‌کنند.
--       (بدون نیاز به SUPABASE_SERVICE_ROLE_KEY)
-- ─────────────────────────────────────────────────────────────────
create or replace function public.nx_bot_channel_claim(
  p_user       text,
  p_hashes     text[],
  p_event_key  text,
  p_event_type text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
begin
  v_uid := public.nx_bot_session_user(p_user, p_hashes);
  if v_uid is null then
    return false;
  end if;
  return public.nx_claim_channel_notification(p_event_key, p_event_type);
end $$;

create or replace function public.nx_bot_channel_finish(
  p_user       text,
  p_hashes     text[],
  p_event_key  text,
  p_delivered  boolean,
  p_channels   jsonb default '{}'::jsonb
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
begin
  v_uid := public.nx_bot_session_user(p_user, p_hashes);
  if v_uid is null then
    return false;
  end if;
  return public.nx_finish_channel_notification(p_event_key, p_delivered, p_channels);
end $$;

-- ─────────────────────────────────────────────────────────────────
--  ۳.۵) ورودی‌های مرحله‌ای پنل ادمین (مدت سیزن / زمان شروع)
--       فقط با نشست معتبر ادمین ربات قابل استفاده است.
-- ─────────────────────────────────────────────────────────────────
create or replace function public.nx_bot_flow_begin(
  p_user   text,
  p_hashes text[],
  p_chat   text,
  p_flow   text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user text := btrim(coalesce(p_user, ''));
  v_chat text := btrim(coalesce(p_chat, ''));
  v_flow text := btrim(coalesce(p_flow, ''));
  v_uid  uuid;
begin
  v_uid := public.nx_bot_session_user(v_user, p_hashes);
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'session_invalid');
  end if;
  if v_chat !~ '^b0[A-Za-z0-9]{30}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_chat');
  end if;
  if v_flow not in ('duration', 'start_at') then
    return jsonb_build_object('ok', false, 'error', 'invalid_flow');
  end if;

  delete from public.bot_admin_flows where expires_at <= now();

  insert into public.bot_admin_flows (rubika_user_id, chat_id, flow, updated_at, expires_at)
  values (v_user, v_chat, v_flow, now(), now() + interval '5 minutes')
  on conflict (rubika_user_id) do update
     set chat_id    = excluded.chat_id,
         flow       = excluded.flow,
         updated_at = now(),
         expires_at = excluded.expires_at;

  return jsonb_build_object('ok', true, 'flow', v_flow);
end $$;

create or replace function public.nx_bot_flow_get(
  p_user   text,
  p_hashes text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user text := btrim(coalesce(p_user, ''));
  v_uid  uuid;
  f      public.bot_admin_flows%rowtype;
begin
  v_uid := public.nx_bot_session_user(v_user, p_hashes);
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'session_invalid');
  end if;

  select * into f from public.bot_admin_flows where rubika_user_id = v_user;
  if not found then
    return jsonb_build_object('ok', true, 'flow', null);
  end if;
  if f.expires_at <= now() then
    delete from public.bot_admin_flows where rubika_user_id = v_user;
    return jsonb_build_object('ok', true, 'flow', null);
  end if;

  return jsonb_build_object(
    'ok', true,
    'flow', f.flow,
    'chat_id', f.chat_id,
    'duration_seconds', coalesce((public.nx_season_state()->>'duration_seconds')::bigint, 2592000)
  );
end $$;

create or replace function public.nx_bot_flow_clear(
  p_user   text,
  p_hashes text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user text := btrim(coalesce(p_user, ''));
  v_uid  uuid;
  v_hit  integer := 0;
begin
  v_uid := public.nx_bot_session_user(v_user, p_hashes);
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'session_invalid');
  end if;

  delete from public.bot_admin_flows where rubika_user_id = v_user;
  get diagnostics v_hit = row_count;
  return jsonb_build_object('ok', true, 'cleared', v_hit > 0);
end $$;

-- ─────────────────────────────────────────────────────────────────
--  ۴) دسترسی‌ها
-- ─────────────────────────────────────────────────────────────────
revoke all on function public.nx_bot_login_begin(text, text) from public;
revoke all on function public.nx_bot_login_set_email(text, text) from public;
revoke all on function public.nx_bot_login_get_state(text) from public;
revoke all on function public.nx_bot_login_clear(text) from public;
revoke all on function public.nx_bot_session_create(text, text, bigint, timestamptz) from public;
revoke all on function public.nx_bot_session_user(text, text[]) from public;
revoke all on function public.nx_bot_session_check(text, text[]) from public;
revoke all on function public.nx_bot_session_delete(text, text[]) from public;
revoke all on function public.nx_bot_session_action(text, text[], jsonb) from public;
revoke all on function public.nx_bot_channel_claim(text, text[], text, text) from public;
revoke all on function public.nx_bot_channel_finish(text, text[], text, boolean, jsonb) from public;
revoke all on function public.nx_bot_flow_begin(text, text[], text, text) from public;
revoke all on function public.nx_bot_flow_get(text, text[]) from public;
revoke all on function public.nx_bot_flow_clear(text, text[]) from public;

grant execute on function public.nx_bot_login_begin(text, text) to anon, authenticated;
grant execute on function public.nx_bot_login_set_email(text, text) to anon, authenticated;
grant execute on function public.nx_bot_login_get_state(text) to anon, authenticated;
grant execute on function public.nx_bot_login_clear(text) to anon, authenticated;
grant execute on function public.nx_bot_session_create(text, text, bigint, timestamptz) to authenticated;
grant execute on function public.nx_bot_session_check(text, text[]) to anon, authenticated;
grant execute on function public.nx_bot_session_delete(text, text[]) to anon, authenticated;
grant execute on function public.nx_bot_session_action(text, text[], jsonb) to anon, authenticated;
grant execute on function public.nx_bot_channel_claim(text, text[], text, text) to anon, authenticated;
grant execute on function public.nx_bot_channel_finish(text, text[], text, boolean, jsonb) to anon, authenticated;
grant execute on function public.nx_bot_flow_begin(text, text[], text, text) to anon, authenticated;
grant execute on function public.nx_bot_flow_get(text, text[]) to anon, authenticated;
grant execute on function public.nx_bot_flow_clear(text, text[]) to anon, authenticated;

notify pgrst, 'reload schema';

do $$ begin
  raise notice '✅ پنل ادمین ربات روبیکا با موفقیت نصب شد.';
end $$;
