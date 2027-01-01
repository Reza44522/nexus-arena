-- ═══════════════════════════════════════════════════════════════════════════
--  NEXUS ARENA — 13) نقشهٔ ماهواره‌ای کشور + میز طراحی سناریوی نبرد
--  اجرا در: Supabase Dashboard → SQL Editor (پس از 12_country_simulator.sql)
--  • افزایشی و idempotent: هیچ جدول/داده/تابع قبلی حذف یا بازنویسی نمی‌شود.
--  • پیش از اجرا از دیتابیس Backup بگیر (Database → Backups).
--  • طرح هر طرف تا پایان نبرد از طرف مقابل مخفی می‌ماند (RLS).
--  • اعتبارسنجی موجودی و اعمال اثرها قطعی و سمت سرور است؛ ledger یکتا
--    از کسر/اعمال تکراری جلوگیری می‌کند.
--  ═══════════════════════════════════════════════════════════════════════════

-- ── ۰) تریگر به‌روزرسانی خودکار updated_at ─────────────────────────────────
create or replace function public.war_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ── ۱) جدول طرح/پیش‌نویس سناریوی هر طرف نبرد ───────────────────────────────
create table if not exists public.war_scenario_plans (
  id                 uuid primary key default gen_random_uuid(),
  match_id           uuid not null references public.war_matches(id) on delete cascade,
  side               text not null check (side in ('att','def')),
  country_id         uuid references public.player_countries(id) on delete set null,
  status             text not null default 'draft' check (status in ('draft','submitted')),
  commit_pct         integer not null default 50 check (commit_pct between 0 and 100),
  att_text           text not null default '',
  def_text           text not null default '',
  markers            jsonb not null default '[]'::jsonb,
  zones              jsonb not null default '[]'::jsonb,
  allocations        jsonb not null default '[]'::jsonb,
  inventory_snapshot jsonb not null default '{}'::jsonb,
  preview            jsonb not null default '{}'::jsonb,
  note               text not null default '',
  submitted_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (match_id, side)
);

alter table public.war_scenario_plans add column if not exists country_id         uuid;
alter table public.war_scenario_plans add column if not exists status             text not null default 'draft';
alter table public.war_scenario_plans add column if not exists commit_pct         integer not null default 50;
alter table public.war_scenario_plans add column if not exists att_text           text not null default '';
alter table public.war_scenario_plans add column if not exists def_text           text not null default '';
alter table public.war_scenario_plans add column if not exists markers            jsonb not null default '[]'::jsonb;
alter table public.war_scenario_plans add column if not exists zones              jsonb not null default '[]'::jsonb;
alter table public.war_scenario_plans add column if not exists allocations        jsonb not null default '[]'::jsonb;
alter table public.war_scenario_plans add column if not exists inventory_snapshot jsonb not null default '{}'::jsonb;
alter table public.war_scenario_plans add column if not exists preview            jsonb not null default '{}'::jsonb;
alter table public.war_scenario_plans add column if not exists note               text not null default '';
alter table public.war_scenario_plans add column if not exists submitted_at       timestamptz;
alter table public.war_scenario_plans add column if not exists created_at         timestamptz not null default now();
alter table public.war_scenario_plans add column if not exists updated_at         timestamptz not null default now();

create index if not exists idx_war_scenario_plans_match on public.war_scenario_plans (match_id);
create index if not exists idx_war_scenario_plans_country on public.war_scenario_plans (country_id);

-- ── ۲) دفتر ثبت یکتای اثرهای طرح (ضد کسر/اعمال تکراری) ─────────────────────
create table if not exists public.war_plan_ledger (
  id          bigserial primary key,
  match_id    uuid not null references public.war_matches(id) on delete cascade,
  side        text not null check (side in ('att','def')),
  country_id  uuid references public.player_countries(id) on delete set null,
  item_kind   text not null,
  item_key    text not null,
  item_name   text not null default '',
  amount      numeric(18,2) not null default 0,
  delta       jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  unique (match_id, side, item_kind, item_key)
);

create index if not exists idx_war_plan_ledger_match on public.war_plan_ledger (match_id);

-- ── ۳) یادداشت‌ها/نقاط ثبت‌شدهٔ ادمین روی نقشهٔ کشور ───────────────────────
create table if not exists public.country_map_annotations (
  id          uuid primary key default gen_random_uuid(),
  country_id  uuid not null references public.player_countries(id) on delete cascade,
  layer       text not null default 'custom' check (layer in ('resources','facilities','trade','satisfaction','crises','projects','custom')),
  kind        text not null default 'point' check (kind in ('point','route','zone','event')),
  type        text not null default 'custom',
  title       text not null default '',
  description text not null default '',
  symbol      text,
  color       text,
  lat         double precision,
  lng         double precision,
  geometry    jsonb,
  data        jsonb not null default '{}'::jsonb,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists idx_country_map_annotations_country on public.country_map_annotations (country_id);
create index if not exists idx_country_map_annotations_layer on public.country_map_annotations (country_id, layer);

-- ── ۴) یادداشت‌های شخصی بازیکن روی نقشه (اتصال نقطه به یادداشت/سناریو) ────
create table if not exists public.country_map_notes (
  id          uuid primary key default gen_random_uuid(),
  country_id  uuid not null references public.player_countries(id) on delete cascade,
  user_id     uuid not null default auth.uid(),
  match_id    uuid references public.war_matches(id) on delete set null,
  marker_ref  text,
  lat         double precision not null,
  lng         double precision not null,
  title       text not null default '',
  body        text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists idx_country_map_notes_country on public.country_map_notes (country_id, user_id);

-- ── ۵) تریگرهای updated_at ────────────────────────────────────────────────
drop trigger if exists trg_war_scenario_plans_touch on public.war_scenario_plans;
create trigger trg_war_scenario_plans_touch
  before update on public.war_scenario_plans
  for each row execute function public.war_touch_updated_at();

drop trigger if exists trg_country_map_annotations_touch on public.country_map_annotations;
create trigger trg_country_map_annotations_touch
  before update on public.country_map_annotations
  for each row execute function public.war_touch_updated_at();

drop trigger if exists trg_country_map_notes_touch on public.country_map_notes;
create trigger trg_country_map_notes_touch
  before update on public.country_map_notes
  for each row execute function public.war_touch_updated_at();

-- ── ۶) RLS و دسترسی‌ها ────────────────────────────────────────────────────
alter table public.war_scenario_plans     enable row level security;
alter table public.war_plan_ledger        enable row level security;
alter table public.country_map_annotations enable row level security;
alter table public.country_map_notes      enable row level security;

-- طرح نبرد: فقط طرف خودش تا پایان نبرد؛ پس از پایان برای هر دو طرف و ادمین
drop policy if exists war_scenario_plans_select on public.war_scenario_plans;
create policy war_scenario_plans_select on public.war_scenario_plans
  for select to authenticated
  using (
    public.nx_is_admin()
    or exists (
      select 1 from public.war_matches m
      where m.id = war_scenario_plans.match_id
        and m.status = 'finished'
    )
    or exists (
      select 1
      from public.war_matches m
      join public.player_countries pc
        on pc.id = case when war_scenario_plans.side = 'att' then m.attacker_country else m.defender_country end
      where m.id = war_scenario_plans.match_id
        and pc.user_id = auth.uid()
    )
  );

-- دفتر اثرها: فقط پس از پایان نبرد برای شرکت‌کننده‌ها/ادمین قابل خواندن است
drop policy if exists war_plan_ledger_select on public.war_plan_ledger;
create policy war_plan_ledger_select on public.war_plan_ledger
  for select to authenticated
  using (
    public.nx_is_admin()
    or exists (
      select 1 from public.war_matches m
      join public.player_countries pc
        on pc.id in (m.attacker_country, m.defender_country)
      where m.id = war_plan_ledger.match_id
        and m.status = 'finished'
        and pc.user_id = auth.uid()
    )
  );

-- نقاط نقشه: خواندن برای کاربران واردشده، نوشتن فقط ادمین
drop policy if exists country_map_annotations_select on public.country_map_annotations;
create policy country_map_annotations_select on public.country_map_annotations
  for select to authenticated
  using (true);

drop policy if exists country_map_annotations_insert on public.country_map_annotations;
create policy country_map_annotations_insert on public.country_map_annotations
  for insert to authenticated
  with check (public.nx_is_admin());

drop policy if exists country_map_annotations_update on public.country_map_annotations;
create policy country_map_annotations_update on public.country_map_annotations
  for update to authenticated
  using (public.nx_is_admin())
  with check (public.nx_is_admin());

drop policy if exists country_map_annotations_delete on public.country_map_annotations;
create policy country_map_annotations_delete on public.country_map_annotations
  for delete to authenticated
  using (public.nx_is_admin());

-- یادداشت‌های شخصی نقشه: فقط صاحب یادداشت
drop policy if exists country_map_notes_select on public.country_map_notes;
create policy country_map_notes_select on public.country_map_notes
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists country_map_notes_insert on public.country_map_notes;
create policy country_map_notes_insert on public.country_map_notes
  for insert to authenticated
  with check (user_id = auth.uid() and exists (
    select 1 from public.player_countries pc where pc.id = country_map_notes.country_id and pc.user_id = auth.uid()
  ));

drop policy if exists country_map_notes_update on public.country_map_notes;
create policy country_map_notes_update on public.country_map_notes
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists country_map_notes_delete on public.country_map_notes;
create policy country_map_notes_delete on public.country_map_notes
  for delete to authenticated
  using (user_id = auth.uid());

-- دسترسی مستقیم جدول‌های طرح/دفتر اثر: فقط خواندن؛ نوشتن تنها از RPC امن
revoke all on table public.war_scenario_plans from public;
revoke all on table public.war_plan_ledger from public;
revoke all on table public.country_map_annotations from public;
revoke all on table public.country_map_notes from public;

do $nx_grants$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.war_scenario_plans from anon';
    execute 'revoke all on table public.war_plan_ledger from anon';
    execute 'revoke all on table public.country_map_annotations from anon';
    execute 'revoke all on table public.country_map_notes from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant select on table public.war_scenario_plans to authenticated';
    execute 'grant select on table public.war_plan_ledger to authenticated';
    execute 'grant select, insert, update, delete on table public.country_map_annotations to authenticated';
    execute 'grant select, insert, update, delete on table public.country_map_notes to authenticated';
    execute 'revoke insert, update, delete on table public.war_scenario_plans from authenticated';
    execute 'revoke insert, update, delete on table public.war_plan_ledger from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on table public.war_scenario_plans to service_role';
    execute 'grant all on table public.war_plan_ledger to service_role';
    execute 'grant all on table public.country_map_annotations to service_role';
    execute 'grant all on table public.country_map_notes to service_role';
    execute 'grant usage, select on sequence public.war_plan_ledger_id_seq to service_role';
  end if;
end $nx_grants$;

-- سازگاری با محدودیت فصلی 10_season_management.sql (در صورت نصب بودن تابع)
do $nx_season$
declare
  t text;
begin
  if to_regprocedure('public.nx_season_data_allowed()') is not null then
    foreach t in array array['war_scenario_plans','country_map_annotations','country_map_notes'] loop
      execute format('drop policy if exists nx_season_restrict_player_access on public.%I', t);
      execute format(
        'create policy nx_season_restrict_player_access on public.%I as restrictive for all to anon, authenticated using (public.nx_season_data_allowed()) with check (public.nx_season_data_allowed())',
        t
      );
    end loop;
  end if;
end $nx_season$;

-- ── ۷) توابع کمکی امن ─────────────────────────────────────────────────────
-- نرمال‌سازی تخصیص‌ها: فقط آرایه‌ای از {kind: military|resource, key, name, qty}
create or replace function public.war_normalize_allocations(p_alloc jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  e jsonb;
  k text;
  kd text;
  q numeric;
  nm text;
  v_map jsonb := '{}'::jsonb;
  v_out jsonb := '[]'::jsonb;
begin
  if p_alloc is null or jsonb_typeof(p_alloc) <> 'array' then
    return '[]'::jsonb;
  end if;
  for e in select value from jsonb_array_elements(p_alloc) limit 160 loop
    if jsonb_typeof(e) <> 'object' then continue; end if;
    kd := lower(btrim(coalesce(e->>'kind', '')));
    if kd not in ('military', 'resource') then continue; end if;
    k := lower(btrim(coalesce(e->>'key', e->>'item_key', '')));
    if k !~ '^[a-z0-9_-]{1,64}$' then continue; end if;
    if coalesce(e->>'qty', '') !~ '^[0-9]{1,12}(\.[0-9]{1,4})?$' then continue; end if;
    q := round((e->>'qty')::numeric, 2);
    if q <= 0 or q is null then continue; end if;
    nm := left(btrim(coalesce(e->>'name', '')), 120);
    v_map := jsonb_set(v_map, array[kd || ':' || k], jsonb_build_object('kind', kd, 'key', k, 'name', nm, 'qty', q), true);
  end loop;
  select coalesce(jsonb_agg(value order by value->>'kind', value->>'key'), '[]'::jsonb)
    into v_out
    from jsonb_each(v_map);
  return v_out;
end $$;

-- اعتبارسنجی قطعی موجودی یک طرف در برابر دیتابیس
create or replace function public.war_plan_validate(p_match uuid, p_side text, p_allocations jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_side text := case when p_side = 'def' then 'def' when p_side = 'att' then 'att' else null end;
  v_country uuid;
  v_mil jsonb := '{}'::jsonb;
  v_res jsonb := '{}'::jsonb;
  v_alloc jsonb;
  v_item jsonb;
  v_avail numeric;
  v_qty numeric;
  v_rows jsonb := '[]'::jsonb;
  v_errors jsonb := '[]'::jsonb;
  v_ok boolean := true;
  v_all_ok boolean := true;
begin
  if v_side is null then return jsonb_build_object('ok', false, 'error', 'طرف نبرد نامعتبر است'); end if;
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;

  select case when v_side = 'att' then m.attacker_country else m.defender_country end
    into v_country
    from public.war_matches m
   where m.id = p_match;
  if v_country is null then return jsonb_build_object('ok', false, 'error', 'نبرد پیدا نشد'); end if;

  if not public.nx_is_admin() and not exists (
    select 1 from public.player_countries pc where pc.id = v_country and pc.user_id = v_uid
  ) then
    return jsonb_build_object('ok', false, 'error', 'دسترسی به این نبرد ندارید');
  end if;

  select coalesce(jsonb_object_agg(item_key, coalesce(total, 0)), '{}'::jsonb)
    into v_mil
    from (
      select item_key, sum(coalesce(qty, 0)) as total
        from public.military_inventory
       where country_id = v_country and item_key is not null
       group by item_key
    ) s;

  select coalesce(resources, '{}'::jsonb) into v_res
    from public.player_countries where id = v_country;

  v_alloc := public.war_normalize_allocations(p_allocations);
  for v_item in select value from jsonb_array_elements(v_alloc) loop
    v_qty := coalesce((v_item->>'qty')::numeric, 0);
    if v_item->>'kind' = 'military' then
      v_avail := coalesce((v_mil->>(v_item->>'key'))::numeric, 0);
    else
      v_avail := coalesce((v_res->>(v_item->>'key'))::numeric, 0);
    end if;
    if v_avail < 0 then v_avail := 0; end if;
    if v_qty > v_avail then
      v_ok := false;
      v_errors := v_errors || jsonb_build_array(jsonb_build_object(
        'kind', v_item->>'kind', 'key', v_item->>'key', 'name', coalesce(v_item->>'name', v_item->>'key'),
        'allocated', v_qty, 'available', v_avail, 'message', 'موجودی کافی نیست'
      ));
    end if;
    v_rows := v_rows || jsonb_build_array(jsonb_build_object(
      'kind', v_item->>'kind', 'key', v_item->>'key', 'name', coalesce(nullif(v_item->>'name', ''), v_item->>'key'),
      'allocated', v_qty, 'available', v_avail,
      'remaining', greatest(0, v_avail - v_qty),
      'ok', (v_qty <= v_avail)
    ));
  end loop;

  return jsonb_build_object(
    'ok', v_ok, 'valid', v_ok, 'side', v_side, 'country_id', v_country,
    'items', v_rows, 'errors', v_errors,
    'inventory', jsonb_build_object('military', v_mil, 'resources', v_res)
  );
end $$;

-- ── ۸) ذخیرهٔ پیش‌نویس / ثبت نهایی طرح (بدون مصرف منابع در پیش‌نویس) ───────
create or replace function public.war_plan_save(p_match uuid, p_side text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_side text := case when p_side = 'def' then 'def' when p_side = 'att' then 'att' else null end;
  v_country uuid;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_existing public.war_scenario_plans%rowtype;
  v_has_existing boolean := false;
  v_row public.war_scenario_plans%rowtype;
  v_text_a text;
  v_text_d text;
  v_commit integer;
  v_status text;
  v_markers jsonb;
  v_zones jsonb;
  v_alloc jsonb;
  v_preview jsonb;
  v_note text;
  v_check jsonb;
  v_m integer;
  v_match public.war_matches%rowtype;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if v_side is null then return jsonb_build_object('ok', false, 'error', 'طرف نبرد نامعتبر است'); end if;
  if p_match is null then return jsonb_build_object('ok', false, 'error', 'شناسهٔ نبرد لازم است'); end if;

  select * into v_match from public.war_matches where id = p_match;
  if not found then return jsonb_build_object('ok', false, 'error', 'نبرد پیدا نشد'); end if;
  v_country := case when v_side = 'att' then v_match.attacker_country else v_match.defender_country end;

  if not public.nx_is_admin() and not exists (
    select 1 from public.player_countries pc where pc.id = v_country and pc.user_id = v_uid
  ) then
    return jsonb_build_object('ok', false, 'error', 'دسترسی به این نبرد ندارید');
  end if;

  select * into v_existing from public.war_scenario_plans where match_id = p_match and side = v_side for update;
  v_has_existing := found;

  v_status := case when lower(coalesce(v_payload->>'status', 'draft')) = 'submitted' then 'submitted' else 'draft' end;

  -- ثبت نهایی تکراری: خروجی موفق idempotent، بدون تغییر دوباره
  if v_has_existing and v_existing.status = 'submitted' and v_status = 'submitted' then
    return jsonb_build_object('ok', true, 'already', true, 'plan', to_jsonb(v_existing));
  end if;
  if v_has_existing and v_existing.status = 'submitted' and v_status = 'draft' then
    return jsonb_build_object('ok', false, 'error', 'طرح نهایی قبلاً ثبت شده است', 'already', true, 'plan', to_jsonb(v_existing));
  end if;

  if v_status = 'submitted' then
    if v_match.status = 'finished' then
      return jsonb_build_object('ok', false, 'error', 'این نبرد تمام شده است');
    end if;
    if v_match.scheduled_at is not null and v_match.scheduled_at < now() and v_match.mode in ('blitz', 'duel') then
      return jsonb_build_object('ok', false, 'error', 'مهلت ثبت طرح این نبرد به پایان رسیده است');
    end if;
  end if;

  v_text_a := left(coalesce(v_payload->>'attText', ''), 4000);
  v_text_d := left(coalesce(v_payload->>'defText', ''), 4000);
  v_m := case when coalesce(v_payload->>'commitPct', '') ~ '^[0-9]{1,3}$' then (v_payload->>'commitPct')::int else 50 end;
  v_commit := greatest(0, least(100, v_m));

  v_markers := coalesce(v_payload->'markers', '[]'::jsonb);
  if jsonb_typeof(v_markers) <> 'array' then v_markers := '[]'::jsonb; end if;
  if jsonb_array_length(v_markers) > 60 then
    select coalesce(jsonb_agg(value), '[]'::jsonb) into v_markers
      from (select value from jsonb_array_elements(v_markers) limit 60) t;
  end if;

  v_zones := coalesce(v_payload->'zones', '[]'::jsonb);
  if jsonb_typeof(v_zones) <> 'array' then v_zones := '[]'::jsonb; end if;
  if jsonb_array_length(v_zones) > 30 then
    select coalesce(jsonb_agg(value), '[]'::jsonb) into v_zones
      from (select value from jsonb_array_elements(v_zones) limit 30) t;
  end if;

  v_alloc := public.war_normalize_allocations(coalesce(v_payload->'allocations', '[]'::jsonb));
  v_preview := case when jsonb_typeof(v_payload->'preview') = 'object' then v_payload->'preview' else '{}'::jsonb end;
  if octet_length(v_preview::text) > 24000 then v_preview := '{}'::jsonb; end if;
  v_note := left(coalesce(v_payload->>'note', ''), 600);

  v_check := public.war_plan_validate(p_match, v_side, v_alloc);

  if v_status = 'submitted' then
    if char_length(btrim(v_text_a)) < 30 or char_length(btrim(v_text_d)) < 30 then
      return jsonb_build_object('ok', false, 'error', 'هر دو سناریوی حمله و دفاع باید حداقل ۳۰ کاراکتر باشند');
    end if;
    if coalesce((v_check->>'ok')::boolean, false) is not true then
      return jsonb_build_object('ok', false, 'error', 'اعتبارسنجی موجودی ناموفق است؛ تخصیص‌ها را بازبینی کن', 'validation', v_check);
    end if;
  end if;

  insert into public.war_scenario_plans as p (
    match_id, side, country_id, status, commit_pct, att_text, def_text,
    markers, zones, allocations, inventory_snapshot, preview, note, submitted_at
  ) values (
    p_match, v_side, v_country, v_status, v_commit, v_text_a, v_text_d,
    v_markers, v_zones, v_alloc, coalesce(v_check->'inventory', '{}'::jsonb), v_preview, v_note,
    case when v_status = 'submitted' then now() else null end
  )
  on conflict (match_id, side) do update set
    country_id         = excluded.country_id,
    status             = excluded.status,
    commit_pct         = excluded.commit_pct,
    att_text           = excluded.att_text,
    def_text           = excluded.def_text,
    markers            = excluded.markers,
    zones              = excluded.zones,
    allocations        = excluded.allocations,
    inventory_snapshot = excluded.inventory_snapshot,
    preview            = excluded.preview,
    note               = excluded.note,
    submitted_at       = coalesce(p.submitted_at, excluded.submitted_at),
    updated_at         = now()
  returning * into v_row;

  return jsonb_build_object(
    'ok', true, 'already', false, 'status', v_row.status, 'plan', to_jsonb(v_row),
    'validation', jsonb_build_object('ok', coalesce((v_check->>'ok')::boolean, false), 'items', coalesce(v_check->'items', '[]'::jsonb), 'errors', coalesce(v_check->'errors', '[]'::jsonb))
  );
end $$;

-- ── ۹) اعمال یک‌بارهٔ اثرهای طرح پس از پایان نبرد (idempotent) ──────────────
--  زیان‌دهنده: ۱۰۰٪ تخصیص‌ها، برنده: ۱۰٪ فرسایش، مساوی: ۵۰٪.
--  رضایت عمومی: برنده +۲، بازنده −۳، مساوی −۱ (در صورت وجود sim_country_state)
--  بودجه: برنده +۱۰۰، بازنده −۱۵۰، مساوی −۵۰ (در صورت وجود sim_country_state)
--  هر قلم فقط یک‌بار با کلید یکتای (match_id, side, item_kind, item_key) اعمال می‌شود.
create or replace function public.war_apply_plan_effects(p_match uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.war_matches%rowtype;
  v_plan public.war_scenario_plans%rowtype;
  v_country uuid;
  v_win text;
  v_loss numeric;
  v_item jsonb;
  v_kind text;
  v_key text;
  v_name text;
  v_qty numeric;
  v_amt numeric;
  v_applied jsonb := '[]'::jsonb;
  v_inserted integer;
  v_sat numeric;
  v_budget numeric;
  v_has_sim boolean := (to_regclass('public.sim_country_state') is not null);
begin
  if v_uid is not null then
    if not public.nx_is_admin() and not exists (
      select 1
        from public.war_matches m
        join public.player_countries pc on pc.id in (m.attacker_country, m.defender_country)
       where m.id = p_match and pc.user_id = v_uid
    ) then
      return jsonb_build_object('ok', false, 'error', 'دسترسی به این نبرد ندارید');
    end if;
  end if;

  select * into v_match from public.war_matches where id = p_match;
  if not found then return jsonb_build_object('ok', false, 'error', 'نبرد پیدا نشد'); end if;
  if v_match.mode not in ('duel', 'blitz') then
    return jsonb_build_object('ok', false, 'error', 'ai_mode_not_allowed');
  end if;
  if v_match.status <> 'finished' then
    return jsonb_build_object('ok', false, 'error', 'match_not_finished');
  end if;

  v_win := case
    when v_match.winner_country is not null and v_match.winner_country = v_match.attacker_country then 'att'
    when v_match.winner_country is not null and v_match.winner_country = v_match.defender_country then 'def'
    else 'draw'
  end;

  for v_plan in
    select * from public.war_scenario_plans
     where match_id = p_match and status = 'submitted'
     order by side
  loop
    v_country := v_plan.country_id;
    if v_country is null then
      v_country := case when v_plan.side = 'att' then v_match.attacker_country else v_match.defender_country end;
    end if;
    v_loss := case when v_win = 'draw' then 0.5 when v_plan.side = v_win then 0.1 else 1 end;

    for v_item in select value from jsonb_array_elements(coalesce(v_plan.allocations, '[]'::jsonb)) loop
      v_kind := coalesce(v_item->>'kind', '');
      v_key := lower(btrim(coalesce(v_item->>'key', '')));
      v_name := left(coalesce(v_item->>'name', ''), 120);
      v_qty := case when coalesce(v_item->>'qty', '') ~ '^[0-9]{1,12}(\.[0-9]{1,4})?$' then (v_item->>'qty')::numeric else 0 end;
      if v_qty <= 0 or v_kind not in ('military', 'resource') or v_key !~ '^[a-z0-9_-]{1,64}$' then continue; end if;
      v_amt := round(v_qty * v_loss);
      if v_amt <= 0 then continue; end if;

      insert into public.war_plan_ledger (match_id, side, country_id, item_kind, item_key, item_name, amount, delta)
      values (p_match, v_plan.side, v_country, v_kind, v_key, v_name, v_amt,
              jsonb_build_object('loss_pct', round(v_loss * 100), 'allocated', v_qty))
      on conflict (match_id, side, item_kind, item_key) do nothing;
      get diagnostics v_inserted = row_count;
      if v_inserted = 0 then continue; end if;

      if v_kind = 'military' then
        update public.military_inventory
           set qty = greatest(0, coalesce(qty, 0) - v_amt::integer)
         where country_id = v_country and item_key = v_key;
      elsif v_kind = 'resource' then
        update public.player_countries
           set resources = jsonb_set(
             coalesce(resources, '{}'::jsonb),
             array[v_key],
             to_jsonb(greatest(0, coalesce(nullif(coalesce(resources, '{}'::jsonb)->>v_key, '')::numeric, 0) - v_amt))
           )
         where id = v_country
           and (coalesce(resources, '{}'::jsonb) ? v_key);
      end if;

      v_applied := v_applied || jsonb_build_array(jsonb_build_object(
        'side', v_plan.side, 'kind', v_kind, 'key', v_key, 'name', v_name, 'amount', v_amt,
        'direction', 'loss'
      ));
    end loop;

    -- رضایت عمومی
    v_sat := case when v_win = 'draw' then -1 when v_plan.side = v_win then 2 else -3 end;
    if v_has_sim then
      begin
        insert into public.war_plan_ledger (match_id, side, country_id, item_kind, item_key, item_name, amount, delta)
        values (p_match, v_plan.side, v_country, 'satisfaction', 'public_satisfaction', 'رضایت عمومی', v_sat,
                jsonb_build_object('delta', v_sat))
        on conflict (match_id, side, item_kind, item_key) do nothing;
        get diagnostics v_inserted = row_count;
        if v_inserted > 0 then
          execute 'update public.sim_country_state set public_satisfaction = greatest(0, least(100, coalesce(public_satisfaction, 0) + $1)), updated_at = now() where country_id = $2'
            using v_sat, v_country;
          v_applied := v_applied || jsonb_build_array(jsonb_build_object(
            'side', v_plan.side, 'kind', 'satisfaction', 'key', 'public_satisfaction',
            'name', 'رضایت عمومی', 'amount', v_sat, 'direction', 'change'
          ));
        end if;
      exception when others then null;
      end;
    end if;

    -- بودجهٔ دولت
    v_budget := case when v_win = 'draw' then -50 when v_plan.side = v_win then 100 else -150 end;
    if v_has_sim then
      begin
        insert into public.war_plan_ledger (match_id, side, country_id, item_kind, item_key, item_name, amount, delta)
        values (p_match, v_plan.side, v_country, 'economy', 'budget', 'بودجهٔ دولت', v_budget,
                jsonb_build_object('delta', v_budget))
        on conflict (match_id, side, item_kind, item_key) do nothing;
        get diagnostics v_inserted = row_count;
        if v_inserted > 0 then
          execute 'update public.sim_country_state set budget = greatest(0, coalesce(budget, 0) + $1), updated_at = now() where country_id = $2'
            using v_budget::bigint, v_country;
          v_applied := v_applied || jsonb_build_array(jsonb_build_object(
            'side', v_plan.side, 'kind', 'economy', 'key', 'budget',
            'name', 'بودجهٔ دولت', 'amount', v_budget, 'direction', 'change'
          ));
        end if;
      exception when others then null;
      end;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'winnerSide', v_win, 'applied', v_applied);
end $$;

-- ── ۹.۵) عکس فوری امن کشور برای لایه‌های نقشه (بدون جلو بردن روزها) ──────
create or replace function public.country_map_snapshot(p_country uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_res public.player_countries%rowtype;
  v_state jsonb;
  v_buildings jsonb := '[]'::jsonb;
  v_events jsonb := '[]'::jsonb;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if p_country is null then return jsonb_build_object('ok', false, 'error', 'کشور نامعتبر است'); end if;
  if not public.nx_is_admin() and not exists (
    select 1 from public.player_countries pc where pc.id = p_country and pc.user_id = v_uid
  ) then
    return jsonb_build_object('ok', false, 'error', 'دسترسی ندارید');
  end if;

  select * into v_res from public.player_countries where id = p_country;
  if not found then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;

  begin
    select to_jsonb(s) into v_state from public.sim_country_state s where s.country_id = p_country;
    select coalesce(jsonb_agg(jsonb_build_object(
      'kind', b.kind, 'level', b.level, 'condition', b.condition, 'built_at', b.built_at
    ) order by b.built_at), '[]'::jsonb) into v_buildings
      from public.sim_buildings b where b.country_id = p_country;
    select coalesce(jsonb_agg(x.obj), '[]'::jsonb) into v_events from (
      select jsonb_build_object(
        'event_type', e.event_type, 'severity', e.severity, 'title', e.title,
        'description', e.description, 'created_at', e.created_at
      ) as obj
        from public.sim_events e
       where e.country_id = p_country and e.status = 'active'
       order by e.created_at desc limit 8
    ) x;
  exception when others then
    v_state := null;
  end;

  return jsonb_build_object(
    'ok', true,
    'state', v_state,
    'buildings', coalesce(v_buildings, '[]'::jsonb),
    'events', coalesce(v_events, '[]'::jsonb),
    'resources', coalesce(v_res.resources, '{}'::jsonb),
    'population', v_res.population,
    'area_km2', v_res.area_km2
  );
end $$;

-- ── ۱۰) مجوز اجرای توابع ───────────────────────────────────────────────────
revoke all on function public.war_normalize_allocations(jsonb) from public;
revoke all on function public.war_plan_validate(uuid, text, jsonb) from public;
revoke all on function public.war_plan_save(uuid, text, jsonb) from public;
revoke all on function public.war_apply_plan_effects(uuid) from public;
revoke all on function public.country_map_snapshot(uuid) from public;

do $nx_fn_grants$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.war_normalize_allocations(jsonb) from anon';
    execute 'revoke all on function public.war_plan_validate(uuid, text, jsonb) from anon';
    execute 'revoke all on function public.war_plan_save(uuid, text, jsonb) from anon';
    execute 'revoke all on function public.war_apply_plan_effects(uuid) from anon';
    execute 'revoke all on function public.country_map_snapshot(uuid) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.war_plan_validate(uuid, text, jsonb) to authenticated';
    execute 'grant execute on function public.war_plan_save(uuid, text, jsonb) to authenticated';
    execute 'grant execute on function public.war_apply_plan_effects(uuid) to authenticated';
    execute 'grant execute on function public.country_map_snapshot(uuid) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.war_plan_validate(uuid, text, jsonb) to service_role';
    execute 'grant execute on function public.war_plan_save(uuid, text, jsonb) to service_role';
    execute 'grant execute on function public.war_apply_plan_effects(uuid) to service_role';
    execute 'grant execute on function public.country_map_snapshot(uuid) to service_role';
  end if;
end $nx_fn_grants$;

notify pgrst, 'reload schema';

do $$ begin
  raise notice '✅ نقشهٔ کشور و میز طراحی سناریو (13) با موفقیت نصب شد.';
end $$;
