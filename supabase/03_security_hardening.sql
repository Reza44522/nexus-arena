-- ═══════════════════════════════════════════════════════════════════
--  NEXUS ARENA — 03) سخت‌سازی امنیتی (مهم‌ترین فایل)
--  اجرا در: Supabase Dashboard → SQL Editor
--  قابل اجرای مکرر است. هیچ داده‌ای حذف نمی‌شود.
--
--  چه چیزی را امن می‌کند؟
--   ۱) جلوگیری از تغییر نقش/وضعیت توسط خود کاربر
--   ۲) توابع امن برای بن/آنبن/حذف کاربر توسط ادمین
--   ۳) ثبت لاگ اقدامات ادمین (Audit Log)
--   ۴) آزادسازی خودکار محدودیت‌های منقضی (سمت دیتابیس)
--   ۵) فعال‌سازی امن اولین ادمین (بدون اعتماد به مرورگر)
-- ═══════════════════════════════════════════════════════════════════

-- ══════════════════════════════════════════════════════════════════
--  ۱) توابع کمکی مجوز
-- ══════════════════════════════════════════════════════════════════
create or replace function public.nx_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and p.deleted_at is null
  );
$$;

create or replace function public.nx_is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.is_owner = true
      and p.deleted_at is null
  );
$$;

revoke all on function public.nx_is_admin() from public;
revoke all on function public.nx_is_owner() from public;
grant execute on function public.nx_is_admin() to authenticated;
grant execute on function public.nx_is_owner() to authenticated;

-- ══════════════════════════════════════════════════════════════════
--  ۲) محافظ ستون‌های حساس جدول profiles
--     کاربر عادی هرگز نمی‌تواند role / is_owner / status /
--     restrict_* / deleted_at خودش را تغییر دهد.
--     (موجودی و آمار بازی دست‌نخورده می‌ماند تا RPCهای بازی کار کنند)
-- ══════════════════════════════════════════════════════════════════
create or replace function public.nx_guard_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- اجرای داخلی توابع امن (مثل expire_bans) از این نگهبان عبور می‌کند
  if current_setting('nx.bypass_guard', true) = 'on' then
    return new;
  end if;

  -- service_role / SQL Editor / مهاجرت‌ها
  if auth.uid() is null and current_user in ('postgres', 'supabase_admin', 'service_role') then
    return new;
  end if;

  -- ادمین‌ها آزادند
  if public.nx_is_admin() then
    return new;
  end if;

  if new.role            is distinct from old.role
  or new.is_owner        is distinct from old.is_owner
  or new.status          is distinct from old.status
  or new.restrict_until  is distinct from old.restrict_until
  or new.restrict_reason is distinct from old.restrict_reason
  or new.deleted_at      is distinct from old.deleted_at
  then
    raise exception 'تغییر فیلدهای حساس حساب مجاز نیست'
      using errcode = '42501';
  end if;

  return new;
end $$;

drop trigger if exists trg_nx_guard_profile_columns on public.profiles;
create trigger trg_nx_guard_profile_columns
  before update on public.profiles
  for each row
  execute function public.nx_guard_profile_columns();

-- ══════════════════════════════════════════════════════════════════
--  ۳) لاگ اقدامات ادمین
-- ══════════════════════════════════════════════════════════════════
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

-- نوشتن در لاگ فقط از طریق توابع SECURITY DEFINER انجام می‌شود؛
-- هیچ policy برای INSERT/DELETE تعریف نمی‌کنیم.

create or replace function public.nx_audit(p_action text, p_target uuid, p_details jsonb default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.admin_audit_log (actor_id, action, target_id, details)
  values (auth.uid(), p_action, p_target, p_details);
end $$;

revoke all on function public.nx_audit(text, uuid, jsonb) from public;

-- ══════════════════════════════════════════════════════════════════
--  ۴) آزادسازی محدودیت‌های منقضی — سمت دیتابیس
-- ══════════════════════════════════════════════════════════════════
create or replace function public.expire_bans()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  affected integer;
begin
  perform set_config('nx.bypass_guard', 'on', true);

  with upd as (
    update public.profiles
       set status = 'active',
           restrict_until = null,
           restrict_reason = null
     where status in ('banned', 'blocked')
       and restrict_until is not null
       and restrict_until < now()
    returning 1
  )
  select count(*) into affected from upd;

  perform set_config('nx.bypass_guard', 'off', true);
  return affected;
end $$;

revoke all on function public.expire_bans() from public;
grant execute on function public.expire_bans() to authenticated;

-- ══════════════════════════════════════════════════════════════════
--  ۵) فعال‌سازی امن اولین ادمین (بدون اعتماد به مرورگر)
-- ══════════════════════════════════════════════════════════════════
create or replace function public.bootstrap_first_admin()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  admins integer;
  me     uuid := auth.uid();
  touched integer;
begin
  if me is null then
    return jsonb_build_object('ok', false, 'error', 'not authenticated');
  end if;

  select count(*) into admins
    from public.profiles
   where role = 'admin'
      or is_owner = true;

  if admins > 0 then
    return jsonb_build_object('ok', false, 'error', 'admin already exists');
  end if;

  perform set_config('nx.bypass_guard', 'on', true);

  update public.profiles
     set role = 'admin', is_owner = true
   where id = me;

  get diagnostics touched = row_count;

  perform set_config('nx.bypass_guard', 'off', true);

  if touched = 0 then
    return jsonb_build_object('ok', false, 'error', 'profile not found');
  end if;

  perform public.nx_audit('bootstrap_first_admin', me, null);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.bootstrap_first_admin() from public;
grant execute on function public.bootstrap_first_admin() to authenticated;

-- ══════════════════════════════════════════════════════════════════
--  ۶) توابع امن ادمین: بن/آنبن و حذف نرم
-- ══════════════════════════════════════════════════════════════════
create or replace function public.admin_set_user_status(
  p_user_id uuid,
  p_status  text,
  p_reason  text default null,
  p_until   timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  target public.profiles%rowtype;
begin
  if not public.nx_is_admin() then
    return jsonb_build_object('ok', false, 'error', 'دسترسی ندارید');
  end if;

  if p_status not in ('active', 'banned', 'blocked') then
    return jsonb_build_object('ok', false, 'error', 'وضعیت نامعتبر است');
  end if;

  if p_user_id = auth.uid() then
    return jsonb_build_object('ok', false, 'error', 'نمی‌توانید وضعیت خودتان را تغییر دهید');
  end if;

  select * into target from public.profiles where id = p_user_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'کاربر یافت نشد');
  end if;

  if target.is_owner and not public.nx_is_owner() then
    return jsonb_build_object('ok', false, 'error', 'فقط مالک می‌تواند مالک را مدیریت کند');
  end if;

  perform set_config('nx.bypass_guard', 'on', true);

  update public.profiles
     set status          = p_status,
         restrict_reason = case when p_status = 'active' then null else p_reason end,
         restrict_until  = case when p_status = 'active' then null else p_until end
   where id = p_user_id;

  perform set_config('nx.bypass_guard', 'off', true);

  perform public.nx_audit(
    'set_user_status:' || p_status,
    p_user_id,
    jsonb_build_object('reason', p_reason, 'until', p_until)
  );

  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_delete_user(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  target public.profiles%rowtype;
begin
  if not public.nx_is_admin() then
    return jsonb_build_object('ok', false, 'error', 'دسترسی ندارید');
  end if;

  if p_user_id = auth.uid() then
    return jsonb_build_object('ok', false, 'error', 'نمی‌توانید حساب خودتان را حذف کنید');
  end if;

  select * into target from public.profiles where id = p_user_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'کاربر یافت نشد');
  end if;

  if target.is_owner then
    return jsonb_build_object('ok', false, 'error', 'مالک سیستم قابل حذف نیست');
  end if;

  if target.role = 'admin' and not public.nx_is_owner() then
    return jsonb_build_object('ok', false, 'error', 'فقط مالک می‌تواند ادمین‌ها را حذف کند');
  end if;

  perform set_config('nx.bypass_guard', 'on', true);

  update public.profiles
     set deleted_at = now(),
         status = 'deleted'
   where id = p_user_id;

  perform set_config('nx.bypass_guard', 'off', true);

  perform public.nx_audit('delete_user', p_user_id, jsonb_build_object('username', target.username));
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.admin_set_user_status(uuid, text, text, timestamptz) from public;
revoke all on function public.admin_delete_user(uuid) from public;
grant execute on function public.admin_set_user_status(uuid, text, text, timestamptz) to authenticated;
grant execute on function public.admin_delete_user(uuid) to authenticated;

-- ══════════════════════════════════════════════════════════════════
--  ۶.۵) تابع امن ارتقا/تنزل نقش
-- ══════════════════════════════════════════════════════════════════
create or replace function public.admin_set_role(p_user_id uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  target public.profiles%rowtype;
begin
  if not public.nx_is_admin() then
    return jsonb_build_object('ok', false, 'error', 'دسترسی ندارید');
  end if;

  if p_role not in ('user', 'admin') then
    return jsonb_build_object('ok', false, 'error', 'نقش نامعتبر است');
  end if;

  if p_user_id = auth.uid() then
    return jsonb_build_object('ok', false, 'error', 'نمی‌توانید نقش خودتان را تغییر دهید');
  end if;

  select * into target from public.profiles where id = p_user_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'کاربر یافت نشد');
  end if;

  if target.is_owner then
    return jsonb_build_object('ok', false, 'error', 'نقش مالک سیستم قابل تغییر نیست');
  end if;

  if target.role = 'admin' and p_role <> 'admin' and not public.nx_is_owner() then
    return jsonb_build_object('ok', false, 'error', 'فقط مالک می‌تواند ادمین را تنزل دهد');
  end if;

  perform set_config('nx.bypass_guard', 'on', true);
  update public.profiles set role = p_role where id = p_user_id;
  perform set_config('nx.bypass_guard', 'off', true);

  perform public.nx_audit('set_role:' || p_role, p_user_id, jsonb_build_object('username', target.username));
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.admin_set_role(uuid, text) from public;
grant execute on function public.admin_set_role(uuid, text) to authenticated;

-- ══════════════════════════════════════════════════════════════════
--  ۷) پایان
--  (دسترسی تابع گزارش نبرد داخل فایل 01 داده شده است)
-- ══════════════════════════════════════════════════════════════════

do $$ begin
  raise notice '✅ سخت‌سازی امنیتی با موفقیت اعمال شد.';
end $$;
