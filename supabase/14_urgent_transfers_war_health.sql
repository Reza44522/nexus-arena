-- ═══════════════════════════════════════════════════════════════════════════
--  NEXUS ARENA — 14) رفع باگ ثبت سناریو + مهلت نبرد تن‌به‌تن + مصرف واقعی و
--  سلامت تجهیزات + اعلان بسیار فوری + انتقال منابع/تجهیزات با کارمزد و رسید +
--  کمک/برداشت مالی ادمین
--  اجرا در: Supabase Dashboard → SQL Editor (پس از 13_country_map_scenario_studio.sql)
--  • افزایشی و idempotent: هیچ جدول/داده‌ای حذف نمی‌شود؛ توابع با create or replace.
--  • پیش از اجرا از دیتابیس Backup بگیر (Database → Backups).
--  • توکن تلگرام/روبیکا فقط در env سرور (Vercel) می‌ماند؛ این فایل هیچ کلیدی ندارد.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── ۰) تریگر updated_at (در صورت نبودن 13) ──────────────────────────────────
create or replace function public.war_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ── ۱) رفع باگ war_plan_save (نوع v_m) + مهلت نبرد تن‌به‌تن ─────────────────
--  ریشهٔ خطای «LEAST types integer and jsonb cannot be matched»: متغیر v_m
--  از نوع jsonb بود ولی مقدار صحیح (commitPct) می‌گرفت. اینجا integer شد.
--  مهلت scheduled_at حالا برای هر دو مود duel و blitz (و همهٔ مودهای AI) اعمال می‌شود.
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
    -- مهلت ثبت طرح: برای نبرد تن‌به‌تن (duel) و جنگ سریع (blitz) و هر مود AI
    -- به محض عبور از scheduled_at دیگر امکان ثبت نهایی وجود ندارد.
    if v_match.scheduled_at is not null and v_match.scheduled_at < now()
       and v_match.mode in ('blitz', 'duel') then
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

-- ── ۲) سلامت تجهیزات در انبار نظامی ────────────────────────────────────────
do $nx_inv_health$
begin
  if to_regclass('public.military_inventory') is not null then
    execute 'alter table public.military_inventory add column if not exists health numeric not null default 100';
    execute 'alter table public.military_inventory add column if not exists destroyed_at timestamptz';
  end if;
end $nx_inv_health$;

-- ── ۳) اعمال واقعی اثر طرح‌ها: کسر واقعی تجهیزات/منابع + سلامت و نابودی ──────
--  • برنده ۱۰٪ (حداقل ۱ واحد تجهیزات وقتی تخصیص > ۰)، بازنده ۱۰۰٪، مساوی ۵۰٪.
--  • منابع با دقت اعشار و حداقل ۰.۰۱ کسر می‌شوند (گرد شدن به صفر ممنوع).
--  • هر قلم فقط یک‌بار با کلید یکتای (match_id, side, item_kind, item_key) اعمال می‌شود.
--  • delta دفتر شامل before/after/destroyed_qty/wiped_out/health_pct است تا UI
--    سلامت تجهیزات و اقلام کاملاً نابودشده را نمایش دهد.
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
  v_before numeric;
  v_after numeric;
  v_remaining numeric;
  v_take numeric;
  v_wiped boolean;
  v_health numeric;
  v_row_inv record;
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

      if v_kind = 'military' then
        ---------------------------------------------------------------- تجهیزات
        select coalesce(sum(coalesce(qty, 0)), 0)
          into v_before
          from public.military_inventory
         where country_id = v_country and lower(coalesce(item_key, '')) = v_key;
        if coalesce(v_before, 0) <= 0 then continue; end if;

        -- حداقل ۱ واحد مصرف شود تا فرسایش ۱۰٪ هرگز به «صفر شدن کسر» تبدیل نشود.
        v_amt := greatest(1, round(v_qty * v_loss));
        if v_amt > v_before then v_amt := v_before; end if;
        if v_amt <= 0 then continue; end if;
        if v_name = '' then
          select coalesce(nullif(name, ''), v_key) into v_name
            from public.military_inventory
           where country_id = v_country and lower(coalesce(item_key, '')) = v_key
           order by id limit 1;
          v_name := coalesce(nullif(v_name, ''), v_key);
        end if;

        v_after := v_before - v_amt;
        v_wiped := (v_after <= 0);
        v_health := case when v_before > 0 then round(100 * v_after / v_before) else 0 end;

        insert into public.war_plan_ledger (match_id, side, country_id, item_kind, item_key, item_name, amount, delta)
        values (p_match, v_plan.side, v_country, 'military', v_key, v_name, v_amt,
                jsonb_build_object(
                  'loss_pct', round(v_loss * 100), 'allocated', v_qty,
                  'before', v_before, 'after', v_after, 'destroyed_qty', v_amt,
                  'wiped_out', v_wiped, 'health_pct', v_health
                ))
        on conflict (match_id, side, item_kind, item_key) do nothing;
        get diagnostics v_inserted = row_count;
        if v_inserted = 0 then continue; end if;

        -- کسر واقعی از ردیف‌های انبار (چند ردیف هم‌کلید) به‌صورت حریصانه
        v_remaining := v_amt;
        for v_row_inv in
          select id, coalesce(qty, 0)::numeric as qty
            from public.military_inventory
           where country_id = v_country and lower(coalesce(item_key, '')) = v_key and coalesce(qty, 0) > 0
           order by id
        loop
          exit when v_remaining <= 0;
          v_take := least(v_row_inv.qty, v_remaining);
          update public.military_inventory
             set qty = greatest(0, coalesce(qty, 0) - v_take)
           where id = v_row_inv.id;
          v_remaining := v_remaining - v_take;
        end loop;

        -- به‌روزرسانی سلامت کل اقلام این کلید + ثبت زمان نابودی کامل
        select coalesce(sum(coalesce(qty, 0)), 0) into v_after
          from public.military_inventory
         where country_id = v_country and lower(coalesce(item_key, '')) = v_key;
        update public.military_inventory
           set health = case when v_before > 0 then round(100 * v_after / v_before) else 0 end,
               destroyed_at = case when coalesce(qty, 0) <= 0 then coalesce(destroyed_at, now()) else null end
         where country_id = v_country and lower(coalesce(item_key, '')) = v_key;
        v_wiped := (coalesce(v_after, 0) <= 0);
        v_health := case when v_before > 0 then round(100 * v_after / v_before) else 0 end;

      elsif v_kind = 'resource' then
        ---------------------------------------------------------------- منابع
        select coalesce(nullif(coalesce(resources, '{}'::jsonb)->>v_key, '')::numeric, 0)
          into v_before
          from public.player_countries where id = v_country;
        if coalesce(v_before, 0) <= 0 then continue; end if;

        v_amt := greatest(0.01, round(v_qty * v_loss, 2));
        if v_amt > v_before then v_amt := v_before; end if;
        if v_amt <= 0 then continue; end if;
        v_after := v_before - v_amt;
        v_wiped := (v_after <= 0);
        v_health := case when v_before > 0 then round(100 * v_after / v_before) else 0 end;

        insert into public.war_plan_ledger (match_id, side, country_id, item_kind, item_key, item_name, amount, delta)
        values (p_match, v_plan.side, v_country, 'resource', v_key, v_name, v_amt,
                jsonb_build_object(
                  'loss_pct', round(v_loss * 100), 'allocated', v_qty,
                  'before', v_before, 'after', v_after, 'destroyed_qty', v_amt,
                  'wiped_out', v_wiped, 'health_pct', v_health
                ))
        on conflict (match_id, side, item_kind, item_key) do nothing;
        get diagnostics v_inserted = row_count;
        if v_inserted = 0 then continue; end if;

        update public.player_countries
           set resources = jsonb_set(
             coalesce(resources, '{}'::jsonb),
             array[v_key],
             to_jsonb(greatest(0, v_after))
           )
         where id = v_country;
      else
        continue;
      end if;

      v_applied := v_applied || jsonb_build_array(jsonb_build_object(
        'side', v_plan.side, 'kind', v_kind, 'key', v_key, 'name', v_name,
        'amount', v_amt, 'before', v_before, 'after', v_after,
        'wiped_out', v_wiped, 'health_pct', v_health, 'direction', 'loss'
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

-- ── ۴) اعلان بسیار فوری (سراسری در سایت + هم‌زمان در تلگرام و روبیکا) ────────
create table if not exists public.urgent_announcements (
  id           uuid primary key default gen_random_uuid(),
  title        text not null default '',
  message      text not null default '',
  level        text not null default 'critical',
  active       boolean not null default true,
  sender_name  text not null default '',
  created_by   uuid default auth.uid(),
  channels     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz,
  updated_at   timestamptz not null default now()
);

alter table public.urgent_announcements add column if not exists title       text not null default '';
alter table public.urgent_announcements add column if not exists message     text not null default '';
alter table public.urgent_announcements add column if not exists level       text not null default 'critical';
alter table public.urgent_announcements add column if not exists active      boolean not null default true;
alter table public.urgent_announcements add column if not exists sender_name text not null default '';
alter table public.urgent_announcements add column if not exists channels    jsonb not null default '{}'::jsonb;
alter table public.urgent_announcements add column if not exists expires_at  timestamptz;
alter table public.urgent_announcements add column if not exists updated_at  timestamptz not null default now();

create index if not exists idx_urgent_announcements_active on public.urgent_announcements (active, created_at desc);

do $nx_urgent_cons$
begin
  begin
    alter table public.urgent_announcements drop constraint if exists urgent_announcements_level_chk;
    alter table public.urgent_announcements
      add constraint urgent_announcements_level_chk
      check (level in ('critical', 'warning', 'info'));
  exception when others then null;
  end;
end $nx_urgent_cons$;

drop trigger if exists trg_urgent_announcements_touch on public.urgent_announcements;
create trigger trg_urgent_announcements_touch
  before update on public.urgent_announcements
  for each row execute function public.war_touch_updated_at();

alter table public.urgent_announcements enable row level security;

drop policy if exists urgent_announcements_select on public.urgent_announcements;
create policy urgent_announcements_select on public.urgent_announcements
  for select to authenticated using (true);

drop policy if exists urgent_announcements_insert on public.urgent_announcements;
create policy urgent_announcements_insert on public.urgent_announcements
  for insert to authenticated with check (public.nx_is_admin());

drop policy if exists urgent_announcements_update on public.urgent_announcements;
create policy urgent_announcements_update on public.urgent_announcements
  for update to authenticated using (public.nx_is_admin()) with check (public.nx_is_admin());

drop policy if exists urgent_announcements_delete on public.urgent_announcements;
create policy urgent_announcements_delete on public.urgent_announcements
  for delete to authenticated using (public.nx_is_admin());

create or replace function public.admin_urgent_announce(
  p_title text,
  p_message text,
  p_level text default 'critical',
  p_duration_minutes integer default 0,
  p_channels jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text := left(btrim(coalesce(p_title, '')), 160);
  v_message text := left(btrim(coalesce(p_message, '')), 2000);
  v_level text := lower(btrim(coalesce(p_level, 'critical')));
  v_minutes integer := greatest(0, least(coalesce(p_duration_minutes, 0), 60 * 24 * 30));
  v_sender text;
  v_row public.urgent_announcements%rowtype;
begin
  if not public.nx_is_admin() then return jsonb_build_object('ok', false, 'error', 'دسترسی ادمین لازم است'); end if;
  if char_length(v_title) < 2 then return jsonb_build_object('ok', false, 'error', 'عنوان اعلان را کامل بنویس'); end if;
  if char_length(v_message) < 3 then return jsonb_build_object('ok', false, 'error', 'متن اعلان را کامل بنویس'); end if;
  if v_level not in ('critical', 'warning', 'info') then v_level := 'critical'; end if;
  select coalesce(nullif(username, ''), 'مدیریت') into v_sender from public.profiles where id = auth.uid();

  insert into public.urgent_announcements (title, message, level, active, sender_name, created_by, channels, expires_at)
  values (
    v_title, v_message, v_level, true, coalesce(v_sender, 'مدیریت'), auth.uid(),
    case when jsonb_typeof(coalesce(p_channels, '{}'::jsonb)) = 'object' then coalesce(p_channels, '{}'::jsonb) else '{}'::jsonb end,
    case when v_minutes > 0 then now() + (v_minutes || ' minutes')::interval else null end
  )
  returning * into v_row;

  perform public.nx_audit('urgent_announcement', v_row.id, jsonb_build_object('title', v_title, 'level', v_level, 'minutes', v_minutes));
  return jsonb_build_object('ok', true, 'announcement', to_jsonb(v_row));
exception when others then
  return jsonb_build_object('ok', false, 'error', sqlerrm);
end $$;

create or replace function public.admin_urgent_close(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.nx_is_admin() then return jsonb_build_object('ok', false, 'error', 'دسترسی ادمین لازم است'); end if;
  if p_id is null then return jsonb_build_object('ok', false, 'error', 'شناسهٔ اعلان نامعتبر است'); end if;
  update public.urgent_announcements set active = false, updated_at = now() where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'error', 'اعلان پیدا نشد'); end if;
  perform public.nx_audit('urgent_announcement_close', p_id, '{}'::jsonb);
  return jsonb_build_object('ok', true, 'id', p_id);
exception when others then
  return jsonb_build_object('ok', false, 'error', sqlerrm);
end $$;

-- ── ۵) تنظیمات انتقال (کارمزد و کول‌داون) + انتقال منابع/تجهیزات + رسید ─────
create table if not exists public.transfer_settings (
  id               integer primary key default 1,
  fee_pct          numeric(6,2) not null default 5,
  cooldown_seconds integer not null default 60,
  updated_by       uuid,
  updated_at       timestamptz not null default now()
);
insert into public.transfer_settings (id) values (1) on conflict (id) do nothing;

alter table public.transfer_settings add column if not exists fee_pct          numeric(6,2) not null default 5;
alter table public.transfer_settings add column if not exists cooldown_seconds integer not null default 60;
alter table public.transfer_settings add column if not exists updated_by       uuid;
alter table public.transfer_settings add column if not exists updated_at       timestamptz not null default now();

do $nx_transfer_settings_cons$
begin
  begin
    alter table public.transfer_settings drop constraint if exists transfer_settings_singleton_chk;
    alter table public.transfer_settings add constraint transfer_settings_singleton_chk check (id = 1);
  exception when others then null;
  end;
  begin
    alter table public.transfer_settings drop constraint if exists transfer_settings_fee_chk;
    alter table public.transfer_settings add constraint transfer_settings_fee_chk check (fee_pct >= 0 and fee_pct <= 50);
  exception when others then null;
  end;
  begin
    alter table public.transfer_settings drop constraint if exists transfer_settings_cooldown_chk;
    alter table public.transfer_settings add constraint transfer_settings_cooldown_chk check (cooldown_seconds >= 0 and cooldown_seconds <= 86400);
  exception when others then null;
  end;
end $nx_transfer_settings_cons$;

alter table public.transfer_settings enable row level security;
drop policy if exists transfer_settings_select on public.transfer_settings;
create policy transfer_settings_select on public.transfer_settings
  for select to authenticated using (true);

create table if not exists public.resource_transfers (
  id          uuid primary key default gen_random_uuid(),
  from_user   uuid not null default auth.uid(),
  to_user     uuid not null,
  from_country uuid,
  to_country  uuid,
  scope       text not null default 'personal',
  alliance_id uuid,
  kind        text not null default 'resource',
  item_key    text not null default '',
  item_name   text not null default '',
  qty         numeric(18,2) not null default 0,
  fee_pct     numeric(6,2) not null default 0,
  fee_amount  numeric(18,2) not null default 0,
  received    numeric(18,2) not null default 0,
  is_public   boolean not null default false,
  note        text not null default '',
  status      text not null default 'completed',
  created_at  timestamptz not null default now()
);

alter table public.resource_transfers add column if not exists from_country uuid;
alter table public.resource_transfers add column if not exists to_country   uuid;
alter table public.resource_transfers add column if not exists scope        text not null default 'personal';
alter table public.resource_transfers add column if not exists alliance_id  uuid;
alter table public.resource_transfers add column if not exists item_name    text not null default '';
alter table public.resource_transfers add column if not exists fee_pct      numeric(6,2) not null default 0;
alter table public.resource_transfers add column if not exists fee_amount   numeric(18,2) not null default 0;
alter table public.resource_transfers add column if not exists received     numeric(18,2) not null default 0;
alter table public.resource_transfers add column if not exists is_public    boolean not null default false;
alter table public.resource_transfers add column if not exists note         text not null default '';
alter table public.resource_transfers add column if not exists status       text not null default 'completed';
alter table public.resource_transfers add column if not exists created_at   timestamptz not null default now();

create index if not exists idx_resource_transfers_created on public.resource_transfers (created_at desc);
create index if not exists idx_resource_transfers_from on public.resource_transfers (from_user, created_at desc);
create index if not exists idx_resource_transfers_public on public.resource_transfers (is_public, created_at desc);

do $nx_transfer_cons$
begin
  begin
    alter table public.resource_transfers drop constraint if exists resource_transfers_scope_chk;
    alter table public.resource_transfers add constraint resource_transfers_scope_chk check (scope in ('personal', 'alliance'));
  exception when others then null;
  end;
  begin
    alter table public.resource_transfers drop constraint if exists resource_transfers_kind_chk;
    alter table public.resource_transfers add constraint resource_transfers_kind_chk check (kind in ('resource', 'military'));
  exception when others then null;
  end;
  begin
    alter table public.resource_transfers drop constraint if exists resource_transfers_status_chk;
    alter table public.resource_transfers add constraint resource_transfers_status_chk check (status in ('completed', 'failed'));
  exception when others then null;
  end;
end $nx_transfer_cons$;

alter table public.resource_transfers enable row level security;

drop policy if exists resource_transfers_select on public.resource_transfers;
create policy resource_transfers_select on public.resource_transfers
  for select to authenticated
  using (
    is_public = true
    or from_user = auth.uid()
    or to_user = auth.uid()
    or public.nx_is_admin()
  );

-- نوشتن فقط از طریق RPC امن (SECURITY DEFINER) انجام می‌شود؛ هیچ policy نوشتنی مستقیم نیست.
drop policy if exists resource_transfers_insert on public.resource_transfers;
drop policy if exists resource_transfers_update on public.resource_transfers;
drop policy if exists resource_transfers_delete on public.resource_transfers;

create or replace function public.admin_set_transfer_settings(
  p_fee_pct numeric default null,
  p_cooldown_seconds integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.transfer_settings%rowtype;
  v_fee numeric;
  v_cool integer;
begin
  if not public.nx_is_admin() then return jsonb_build_object('ok', false, 'error', 'دسترسی ادمین لازم است'); end if;
  insert into public.transfer_settings (id) values (1) on conflict (id) do nothing;
  select * into v_row from public.transfer_settings where id = 1 for update;
  v_fee := coalesce(p_fee_pct, v_row.fee_pct, 5);
  v_cool := coalesce(p_cooldown_seconds, v_row.cooldown_seconds, 60);
  if v_fee < 0 or v_fee > 50 then return jsonb_build_object('ok', false, 'error', 'درصد کارمزد باید بین ۰ تا ۵۰ باشد'); end if;
  if v_cool < 0 or v_cool > 86400 then return jsonb_build_object('ok', false, 'error', 'کول‌داون باید بین ۰ تا ۸۶۴۰۰ ثانیه باشد'); end if;
  update public.transfer_settings
     set fee_pct = round(v_fee, 2), cooldown_seconds = v_cool, updated_by = auth.uid(), updated_at = now()
   where id = 1
   returning * into v_row;
  perform public.nx_audit('transfer_settings', null, to_jsonb(v_row));
  return jsonb_build_object('ok', true, 'settings', to_jsonb(v_row));
exception when others then
  return jsonb_build_object('ok', false, 'error', sqlerrm);
end $$;

create or replace function public.transfer_assets(
  p_to_user uuid,
  p_scope text default 'personal',
  p_kind text default 'resource',
  p_item_key text default '',
  p_qty numeric default 0,
  p_is_public boolean default false,
  p_note text default '',
  p_item_name text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_scope text := lower(btrim(coalesce(p_scope, 'personal')));
  v_kind text := lower(btrim(coalesce(p_kind, 'resource')));
  v_key text := lower(btrim(coalesce(p_item_key, '')));
  v_qty numeric := round(coalesce(p_qty, 0), 2);
  v_note text := left(btrim(coalesce(p_note, '')), 300);
  v_name text := left(btrim(coalesce(p_item_name, '')), 120);
  v_fee_pct numeric := 0;
  v_cooldown integer := 0;
  v_fee numeric := 0;
  v_received numeric := 0;
  v_last timestamptz;
  v_wait integer := 0;
  v_from_country uuid;
  v_to_country uuid;
  v_from_res jsonb := '{}'::jsonb;
  v_alliance_id uuid;
  v_alliance_res jsonb := '{}'::jsonb;
  v_avail numeric := 0;
  v_before numeric := 0;
  v_after numeric := 0;
  v_remaining numeric := 0;
  v_take numeric := 0;
  v_ok boolean := false;
  v_row public.resource_transfers%rowtype;
  v_inv record;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if p_to_user is null then return jsonb_build_object('ok', false, 'error', 'گیرنده را انتخاب کن'); end if;
  if p_to_user = v_uid then return jsonb_build_object('ok', false, 'error', 'انتقال به خودت مجاز نیست'); end if;
  if v_scope not in ('personal', 'alliance') then return jsonb_build_object('ok', false, 'error', 'دامنهٔ انتقال نامعتبر است'); end if;
  if v_kind not in ('resource', 'military') then return jsonb_build_object('ok', false, 'error', 'نوع اقلام نامعتبر است'); end if;
  if v_key !~ '^[a-z0-9_-]{1,64}$' then return jsonb_build_object('ok', false, 'error', 'قلم انتخاب‌شده نامعتبر است'); end if;
  if v_qty <= 0 or v_qty > 1000000000 then return jsonb_build_object('ok', false, 'error', 'مقدار واردشده نامعتبر است'); end if;
  if v_kind = 'military' then
    v_qty := floor(v_qty);
    if v_qty < 1 then return jsonb_build_object('ok', false, 'error', 'تعداد تجهیزات باید حداقل ۱ باشد'); end if;
  end if;

  select exists(select 1 from public.profiles where id = p_to_user and deleted_at is null) into v_ok;
  if not v_ok then return jsonb_build_object('ok', false, 'error', 'کاربر گیرنده پیدا نشد'); end if;

  select id into v_to_country from public.player_countries where user_id = p_to_user limit 1;
  if v_to_country is null then return jsonb_build_object('ok', false, 'error', 'گیرنده هنوز کشوری انتخاب نکرده است'); end if;

  select id, coalesce(resources, '{}'::jsonb)
    into v_from_country, v_from_res
    from public.player_countries where user_id = v_uid limit 1;

  if v_scope = 'alliance' then
    if v_kind <> 'resource' then
      return jsonb_build_object('ok', false, 'error', 'انتقال تجهیزات نظامی فقط به‌صورت شخصی امکان‌پذیر است');
    end if;
    select am.alliance_id into v_alliance_id
      from public.alliance_members am
     where am.user_id = v_uid and am.role in ('leader', 'admin')
     limit 1;
    if v_alliance_id is null then
      return jsonb_build_object('ok', false, 'error', 'فقط لیدر یا ادمین اتحاد می‌تواند از خزانهٔ اتحاد انتقال دهد');
    end if;
  elsif v_from_country is null then
    return jsonb_build_object('ok', false, 'error', 'ابتدا کشور خودت را انتخاب کن');
  end if;

  -- تنظیمات کارمزد/کول‌داون که ادمین تعیین کرده است
  begin
    select coalesce(fee_pct, 0), coalesce(cooldown_seconds, 0)
      into v_fee_pct, v_cooldown
      from public.transfer_settings where id = 1;
    if not found then v_fee_pct := 0; v_cooldown := 0; end if;
  exception when others then
    v_fee_pct := 0; v_cooldown := 0;
  end;

  -- کول‌داون بین انتقال‌ها (برای هر فرستنده)
  select max(created_at) into v_last
    from public.resource_transfers
   where from_user = v_uid and status = 'completed';
  if v_last is not null and v_cooldown > 0 then
    v_wait := ceil(extract(epoch from (v_last + (v_cooldown || ' seconds')::interval) - now())))::integer;
    if v_wait > 0 then
      return jsonb_build_object(
        'ok', false, 'error', 'تا انتقال بعدی ' || v_wait || ' ثانیه صبر کن',
        'cooldown', true, 'retry_after', v_wait
      );
    end if;
  end if;

  -- محاسبهٔ کارمزد
  v_fee := round(v_qty * v_fee_pct / 100.0, 2);
  if v_kind = 'military' then
    v_fee := floor(v_fee);
    if v_fee_pct > 0 and v_fee < 1 and v_qty >= 2 then v_fee := 1; end if;
  end if;
  v_received := v_qty - v_fee;
  if v_received <= 0 then
    return jsonb_build_object('ok', false, 'error', 'مقدار برای پوشش کارمزد کافی نیست');
  end if;

  if v_kind = 'resource' then
    if v_scope = 'alliance' then
      select coalesce(resources, '{}'::jsonb) into v_alliance_res
        from public.alliances where id = v_alliance_id for update;
      if not found then return jsonb_build_object('ok', false, 'error', 'اتحاد پیدا نشد'); end if;
      v_avail := coalesce(nullif(v_alliance_res->>v_key, '')::numeric, 0);
      if v_qty > v_avail then
        return jsonb_build_object('ok', false, 'error', 'موجودی خزانهٔ اتحاد کافی نیست', 'available', v_avail);
      end if;
      update public.alliances
         set resources = jsonb_set(coalesce(resources, '{}'::jsonb), array[v_key], to_jsonb(greatest(0, v_avail - v_qty)))
       where id = v_alliance_id;
    else
      v_avail := coalesce(nullif(v_from_res->>v_key, '')::numeric, 0);
      if v_qty > v_avail then
        return jsonb_build_object('ok', false, 'error', 'موجودی کافی نیست', 'available', v_avail);
      end if;
      update public.player_countries
         set resources = jsonb_set(coalesce(resources, '{}'::jsonb), array[v_key], to_jsonb(greatest(0, v_avail - v_qty)))
       where id = v_from_country;
    end if;

    select coalesce(nullif(resources->>v_key, '')::numeric, 0)
      into v_before
      from public.player_countries where id = v_to_country for update;
    update public.player_countries
       set resources = jsonb_set(coalesce(resources, '{}'::jsonb), array[v_key], to_jsonb(coalesce(v_before, 0) + v_received))
     where id = v_to_country;
    if v_name = '' then v_name := v_key; end if;
  else
    -- تجهیزات نظامی (فقط شخصی): کسر از انبار فرستنده و افزودن به انبار گیرنده
    select coalesce(sum(coalesce(qty, 0)), 0)
      into v_avail
      from public.military_inventory
     where country_id = v_from_country and lower(coalesce(item_key, '')) = v_key;
    if v_qty > v_avail then
      return jsonb_build_object('ok', false, 'error', 'موجودی تجهیزات کافی نیست', 'available', v_avail);
    end if;

    v_remaining := v_qty;
    for v_inv in
      select id, coalesce(qty, 0)::numeric as qty, coalesce(name, '') as name
        from public.military_inventory
       where country_id = v_from_country and lower(coalesce(item_key, '')) = v_key and coalesce(qty, 0) > 0
       order by id
       for update
    loop
      exit when v_remaining <= 0;
      v_take := least(v_inv.qty, v_remaining);
      v_after := v_inv.qty - v_take;
      update public.military_inventory
         set qty = v_after,
             health = case when v_inv.qty > 0 then round(100 * v_after / v_inv.qty) else 0 end,
             destroyed_at = case when v_after <= 0 then coalesce(destroyed_at, now()) else null end
       where id = v_inv.id;
      if v_name = '' and btrim(v_inv.name) <> '' then v_name := v_inv.name; end if;
      v_remaining := v_remaining - v_take;
    end loop;

    select id, coalesce(qty, 0)::numeric as qty, coalesce(name, '') as name
      into v_inv
      from public.military_inventory
     where country_id = v_to_country and lower(coalesce(item_key, '')) = v_key
     order by id limit 1
     for update;
    if found then
      update public.military_inventory
         set qty = v_inv.qty + v_received, health = 100, destroyed_at = null
       where id = v_inv.id;
      if v_name = '' and btrim(v_inv.name) <> '' then v_name := v_inv.name; end if;
    else
      insert into public.military_inventory (country_id, item_key, name, power, qty)
      values (v_to_country, v_key, coalesce(nullif(v_name, ''), v_key), 0, v_received);
    end if;
    if v_name = '' then v_name := v_key; end if;
  end if;

  insert into public.resource_transfers (
    from_user, to_user, from_country, to_country, scope, alliance_id, kind, item_key,
    item_name, qty, fee_pct, fee_amount, received, is_public, note, status, created_at
  ) values (
    v_uid, p_to_user,
    case when v_scope = 'personal' then v_from_country else null end,
    v_to_country, v_scope, v_alliance_id, v_kind, v_key,
    left(coalesce(v_name, v_key), 120), v_qty, v_fee_pct, v_fee, v_received,
    coalesce(p_is_public, false), v_note, 'completed', now()
  )
  returning * into v_row;

  return jsonb_build_object(
    'ok', true,
    'transfer', to_jsonb(v_row),
    'fee_pct', v_fee_pct,
    'fee_amount', v_fee,
    'received', v_received,
    'cooldown_seconds', v_cooldown,
    'next_available_at', (v_row.created_at + (v_cooldown || ' seconds')::interval)
  );
exception when others then
  return jsonb_build_object('ok', false, 'error', sqlerrm);
end $$;

-- ── ۶) کمک مالی / برداشت پول توسط ادمین (اعلان فقط در سایت) ─────────────────
create or replace function public.admin_adjust_funds(
  p_user uuid,
  p_kind text default 'wd',
  p_amount bigint default 0,
  p_direction text default 'grant',
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kind text := lower(btrim(coalesce(p_kind, 'wd')));
  v_dir text := lower(btrim(coalesce(p_direction, 'grant')));
  v_amt bigint := abs(coalesce(p_amount, 0));
  v_reason text := left(btrim(coalesce(p_reason, '')), 300);
  v_before bigint := 0;
  v_after bigint := 0;
  v_applied bigint := 0;
  v_country uuid;
  v_admin text := 'مدیریت';
  v_title text;
  v_msg text;
  v_unit text;
  v_notified boolean := false;
begin
  if not public.nx_is_admin() then return jsonb_build_object('ok', false, 'error', 'دسترسی ادمین لازم است'); end if;
  if p_user is null then return jsonb_build_object('ok', false, 'error', 'کاربر را انتخاب کن'); end if;
  if v_amt <= 0 then return jsonb_build_object('ok', false, 'error', 'مبلغ باید بزرگ‌تر از صفر باشد'); end if;
  if v_kind not in ('wd', 'budget') then return jsonb_build_object('ok', false, 'error', 'نوع نامعتبر است'); end if;
  if v_dir in ('take', 'withdraw', 'deduct', 'minus', '-') then v_dir := 'take';
  elsif v_dir in ('grant', 'give', 'add', 'plus', '+') then v_dir := 'grant';
  else return jsonb_build_object('ok', false, 'error', 'جهت نامعتبر است'); end if;

  select coalesce(nullif(username, ''), 'مدیریت') into v_admin from public.profiles where id = auth.uid();

  if v_kind = 'wd' then
    v_unit := 'WD';
    select coalesce(war_dollars, 0) into v_before from public.profiles where id = p_user for update;
    if not found then return jsonb_build_object('ok', false, 'error', 'کاربر پیدا نشد'); end if;
    if v_dir = 'grant' then
      v_applied := v_amt;
      v_after := v_before + v_amt;
    else
      v_applied := least(v_before, v_amt);
      if v_applied <= 0 then return jsonb_build_object('ok', false, 'error', 'موجودی WD کاربر برای برداشت کافی نیست', 'balance', v_before); end if;
      v_after := v_before - v_applied;
    end if;
    update public.profiles set war_dollars = v_after where id = p_user;
    v_title := case when v_dir = 'grant' then '💵 کمک مالی از طرف مدیریت' else '📤 برداشت از حساب توسط مدیریت' end;
  else
    v_unit := 'واحد بودجهٔ کشور';
    select id into v_country from public.player_countries where user_id = p_user limit 1;
    if v_country is null then return jsonb_build_object('ok', false, 'error', 'کاربر هنوز کشوری انتخاب نکرده است'); end if;
    if to_regclass('public.sim_country_state') is null then return jsonb_build_object('ok', false, 'error', 'شبیه‌ساز کشور نصب نیست'); end if;
    select coalesce(budget, 0) into v_before from public.sim_country_state where country_id = v_country for update;
    if not found then return jsonb_build_object('ok', false, 'error', 'وضعیت کشور پیدا نشد'); end if;
    if v_dir = 'grant' then
      v_applied := v_amt;
      v_after := v_before + v_amt;
    else
      v_applied := least(v_before, v_amt);
      if v_applied <= 0 then return jsonb_build_object('ok', false, 'error', 'بودجهٔ کشور برای برداشت کافی نیست', 'balance', v_before); end if;
      v_after := v_before - v_applied;
    end if;
    update public.sim_country_state set budget = v_after, updated_at = now() where country_id = v_country;
    v_title := case when v_dir = 'grant' then '💵 کمک مالی به کشور از طرف مدیریت' else '📤 برداشت از بودجهٔ کشور توسط مدیریت' end;
  end if;

  if v_dir = 'grant' then
    v_msg := '✅ مبلغ ' || v_applied || ' ' || v_unit || ' از طرف مدیریت به شما اعطا شد.';
  else
    v_msg := '⚠️ مبلغ ' || v_applied || ' ' || v_unit || ' توسط مدیریت از حساب شما برداشت شد.';
  end if;
  if v_reason <> '' then v_msg := v_msg || ' دلیل: ' || v_reason; end if;

  -- اعلان فقط در سایت (خصوصی) — هیچ رویداد کانالی برای آن صدا زده نمی‌شود.
  begin
    insert into public.notifications (user_id, title, message, type, sender_name)
    values (p_user, v_title, v_msg, 'private', v_admin);
    v_notified := true;
  exception when others then
    v_notified := false;
  end;

  perform public.nx_audit('admin_adjust_funds', p_user, jsonb_build_object(
    'kind', v_kind, 'direction', v_dir, 'requested', v_amt, 'applied', v_applied,
    'before', v_before, 'after', v_after, 'reason', v_reason, 'notified', v_notified
  ));

  return jsonb_build_object(
    'ok', true, 'kind', v_kind, 'direction', v_dir, 'requested', v_amt, 'applied', v_applied,
    'before', v_before, 'after', v_after, 'notified', v_notified, 'message', v_msg,
    'title', v_title, 'reason', v_reason
  );
exception when others then
  return jsonb_build_object('ok', false, 'error', sqlerrm);
end $$;

-- ── ۷) رویدادهای کانال جدید: urgent_announcement و public_transfer ─────────
do $nx_chan_cons$
begin
  if to_regclass('public.channel_notifications') is not null then
    -- ستون‌های شمارش تلاش که nx_claim_channel_notification استفاده می‌کند (در صورت نبودن ۱۲)
    begin
      execute 'alter table public.channel_notifications add column if not exists attempts integer not null default 0';
      execute 'alter table public.channel_notifications add column if not exists last_attempt_at timestamptz';
      execute 'alter table public.channel_notifications add column if not exists finished_at timestamptz';
    exception when others then null;
    end;
    begin
      alter table public.channel_notifications drop constraint if exists channel_notifications_event_type_chk;
      alter table public.channel_notifications
        add constraint channel_notifications_event_type_chk
        check (event_type in (
          'war_finished', 'alliance_created', 'statement_created', 'country_claimed',
          'season_opened', 'season_closed', 'season_ended',
          'war_started', 'alliance_war_started', 'coord_war_started', 'admin_announcement',
          'peace_deal', 'resolution_passed', 'economic_crisis', 'natural_disaster',
          'riot', 'government_change', 'un_news',
          'urgent_announcement', 'public_transfer'
        ));
    exception when others then
      raise notice 'channel_notifications_event_type_chk به‌روزرسانی نشد: %', sqlerrm;
    end;
    begin
      if not exists (select 1 from pg_constraint where conname = 'channel_notifications_status_chk') then
        alter table public.channel_notifications
          add constraint channel_notifications_status_chk
          check (status in ('claimed', 'sent', 'failed'));
      end if;
    exception when others then null;
    end;
  end if;
end $nx_chan_cons$;

-- نسخهٔ به‌روزشدهٔ رزرو اعلان با فهرست کامل رویدادها (شامل دو رویداد جدید)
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
  if length(v_key) < 5 or length(v_key) > 200 then return false; end if;
  if v_type not in (
    'war_finished', 'alliance_created', 'statement_created', 'country_claimed',
    'season_opened', 'season_closed', 'season_ended',
    'war_started', 'alliance_war_started', 'coord_war_started', 'admin_announcement',
    'peace_deal', 'resolution_passed', 'economic_crisis', 'natural_disaster',
    'riot', 'government_change', 'un_news',
    'urgent_announcement', 'public_transfer'
  ) then
    return false;
  end if;

  insert into public.channel_notifications (event_key, event_type, status, claimed_at, attempts, last_attempt_at)
  values (v_key, v_type, 'claimed', now(), 1, now())
  on conflict (event_key) do update
     set status          = 'claimed',
         event_type      = excluded.event_type,
         claimed_at      = now(),
         finished_at     = null,
         attempts        = coalesce(public.channel_notifications.attempts, 0) + 1,
         last_attempt_at = now()
   where public.channel_notifications.status = 'failed'
      or (public.channel_notifications.status = 'claimed'
          and public.channel_notifications.claimed_at < now() - interval '3 minutes')
  returning event_key into v_claimed;

  return v_claimed is not null;
end $$;

create or replace function public.sim_admin_set_notify_settings(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.sim_notify_settings%rowtype;
  v_key text;
  v_val jsonb;
  v_bool_keys text[] := array['war_enabled','diplomacy_enabled','un_enabled','economy_enabled','disaster_enabled','politics_enabled','season_enabled','admin_enabled'];
  v_allowed_events text[] := array[
    'war_finished','alliance_created','statement_created','country_claimed','war_started','alliance_war_started','coord_war_started','admin_announcement',
    'season_opened','season_closed','season_ended',
    'peace_deal','resolution_passed','economic_crisis','natural_disaster','riot','government_change','un_news',
    'urgent_announcement','public_transfer'
  ];
  v_overrides jsonb;
  v_patch_overrides jsonb;
  v_ov_key text;
  v_ov_val jsonb;
begin
  if not public.nx_is_admin() then return jsonb_build_object('ok', false, 'error', 'دسترسی ادمین لازم است'); end if;
  if to_regclass('public.sim_notify_settings') is null then return jsonb_build_object('ok', false, 'error', 'تنظیمات اعلان نصب نیست'); end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then return jsonb_build_object('ok', false, 'error', 'درخواست نامعتبر'); end if;

  insert into public.sim_notify_settings (id) values (1) on conflict (id) do nothing;
  select * into s from public.sim_notify_settings where id = 1 for update;
  v_overrides := coalesce(s.event_overrides, '{}'::jsonb);

  foreach v_key in array v_bool_keys loop
    if p_patch ? v_key then
      v_val := p_patch->v_key;
      if jsonb_typeof(v_val) <> 'boolean' then return jsonb_build_object('ok', false, 'error', 'مقدار ' || v_key || ' باید true یا false باشد'); end if;
      execute format('update public.sim_notify_settings set %I = $1, updated_at = now(), updated_by = auth.uid() where id = 1', v_key) using (v_val::text)::boolean;
    end if;
  end loop;

  if p_patch ? 'event_overrides' then
    v_patch_overrides := p_patch->'event_overrides';
    if jsonb_typeof(v_patch_overrides) <> 'object' then return jsonb_build_object('ok', false, 'error', 'event_overrides باید شیء باشد'); end if;
    for v_ov_key, v_ov_val in select key, value from jsonb_each(v_patch_overrides) loop
      if not (v_ov_key = any(v_allowed_events)) then
        return jsonb_build_object('ok', false, 'error', 'نوع رویداد ناشناخته: ' || v_ov_key);
      end if;
      if jsonb_typeof(v_ov_val) = 'null' then
        v_overrides := v_overrides - v_ov_key;
      elsif jsonb_typeof(v_ov_val) = 'boolean' then
        v_overrides := v_overrides || jsonb_build_object(v_ov_key, v_ov_val);
      else
        return jsonb_build_object('ok', false, 'error', 'مقدار override باید true، false یا null باشد');
      end if;
    end loop;
    update public.sim_notify_settings set event_overrides = v_overrides, updated_at = now(), updated_by = auth.uid() where id = 1;
  end if;

  update public.sim_notify_settings set updated_at = now(), updated_by = auth.uid() where id = 1;
  perform public.nx_audit('sim_notify_settings', null, p_patch);
  select * into s from public.sim_notify_settings where id = 1;
  return jsonb_build_object('ok', true, 'settings', to_jsonb(s));
end $$;

create or replace function public.sim_notify_event_enabled(p_event_type text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_type text := btrim(coalesce(p_event_type, ''));
  s public.sim_notify_settings%rowtype;
  v_cat text;
  v_override jsonb;
begin
  -- اعلان بسیار فوری همیشه (فارغ از تنظیمات دسته‌ها) به کانال‌ها ارسال می‌شود.
  if v_type = 'urgent_announcement' then return true; end if;
  if to_regclass('public.sim_notify_settings') is null then return true; end if;
  select * into s from public.sim_notify_settings where id = 1;
  if not found then return true; end if;

  v_override := s.event_overrides->v_type;
  if v_override is not null and jsonb_typeof(v_override) = 'boolean' then
    return v_override::boolean;
  end if;

  v_cat := case
    when v_type in ('war_finished','war_started','alliance_war_started','coord_war_started') then 'war'
    when v_type in ('alliance_created','peace_deal','public_transfer') then 'diplomacy'
    when v_type in ('resolution_passed','un_news') then 'un'
    when v_type = 'economic_crisis' then 'economy'
    when v_type = 'natural_disaster' then 'disaster'
    when v_type in ('riot','government_change') then 'politics'
    when v_type in ('season_opened','season_closed','season_ended') then 'season'
    when v_type in ('admin_announcement','statement_created','country_claimed','urgent_announcement') then 'admin'
    else null
  end;

  return case v_cat
    when 'war' then coalesce(s.war_enabled, true)
    when 'diplomacy' then coalesce(s.diplomacy_enabled, true)
    when 'un' then coalesce(s.un_enabled, true)
    when 'economy' then coalesce(s.economy_enabled, true)
    when 'disaster' then coalesce(s.disaster_enabled, true)
    when 'politics' then coalesce(s.politics_enabled, true)
    when 'season' then coalesce(s.season_enabled, true)
    when 'admin' then coalesce(s.admin_enabled, true)
    else true
  end;
end $$;

-- ── ۸) دسترسی‌ها و امنیت ────────────────────────────────────────────────────
revoke all on table public.urgent_announcements from public;
revoke all on table public.transfer_settings from public;
revoke all on table public.resource_transfers from public;

do $nx14_grants$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.urgent_announcements from anon';
    execute 'revoke all on table public.transfer_settings from anon';
    execute 'revoke all on table public.resource_transfers from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    -- اعلان فوری: خواندن برای همهٔ کاربران واردشده؛ نوشتن مستقیم فقط با RLS ادمین (کنترل‌شده)
    execute 'grant select, insert, update, delete on table public.urgent_announcements to authenticated';
    -- تنظیمات انتقال: فقط خواندن؛ تغییر فقط از طریق admin_set_transfer_settings
    execute 'grant select on table public.transfer_settings to authenticated';
    -- رسید/فید انتقال: فقط خواندن؛ نوشتن فقط از طریق transfer_assets (SECURITY DEFINER)
    execute 'grant select on table public.resource_transfers to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on table public.urgent_announcements to service_role';
    execute 'grant all on table public.transfer_settings to service_role';
    execute 'grant all on table public.resource_transfers to service_role';
  end if;
end $nx14_grants$;

revoke all on function public.war_plan_save(uuid, text, jsonb) from public;
revoke all on function public.war_apply_plan_effects(uuid) from public;
revoke all on function public.admin_urgent_announce(text, text, text, integer, jsonb) from public;
revoke all on function public.admin_urgent_close(uuid) from public;
revoke all on function public.admin_set_transfer_settings(numeric, integer) from public;
revoke all on function public.transfer_assets(uuid, text, text, text, numeric, boolean, text, text) from public;
revoke all on function public.admin_adjust_funds(uuid, text, bigint, text, text) from public;

do $nx14_fn_grants$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.war_plan_save(uuid, text, jsonb) from anon';
    execute 'revoke all on function public.war_apply_plan_effects(uuid) from anon';
    execute 'revoke all on function public.admin_urgent_announce(text, text, text, integer, jsonb) from anon';
    execute 'revoke all on function public.admin_urgent_close(uuid) from anon';
    execute 'revoke all on function public.admin_set_transfer_settings(numeric, integer) from anon';
    execute 'revoke all on function public.transfer_assets(uuid, text, text, text, numeric, boolean, text, text) from anon';
    execute 'revoke all on function public.admin_adjust_funds(uuid, text, bigint, text, text) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.war_plan_save(uuid, text, jsonb) to authenticated';
    execute 'grant execute on function public.war_apply_plan_effects(uuid) to authenticated';
    execute 'grant execute on function public.admin_urgent_announce(text, text, text, integer, jsonb) to authenticated';
    execute 'grant execute on function public.admin_urgent_close(uuid) to authenticated';
    execute 'grant execute on function public.admin_set_transfer_settings(numeric, integer) to authenticated';
    execute 'grant execute on function public.transfer_assets(uuid, text, text, text, numeric, boolean, text, text) to authenticated';
    execute 'grant execute on function public.admin_adjust_funds(uuid, text, bigint, text, text) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.war_plan_save(uuid, text, jsonb) to service_role';
    execute 'grant execute on function public.war_apply_plan_effects(uuid) to service_role';
    execute 'grant execute on function public.admin_urgent_announce(text, text, text, integer, jsonb) to service_role';
    execute 'grant execute on function public.admin_urgent_close(uuid) to service_role';
    execute 'grant execute on function public.admin_set_transfer_settings(numeric, integer) to service_role';
    execute 'grant execute on function public.transfer_assets(uuid, text, text, text, numeric, boolean, text, text) to service_role';
    execute 'grant execute on function public.admin_adjust_funds(uuid, text, bigint, text, text) to service_role';
  end if;
end $nx14_fn_grants$;

-- ── ۹) سازگاری با محدودیت فصلی 10_season_management.sql ────────────────────
do $nx_season14$
declare
  t text;
begin
  if to_regprocedure('public.nx_season_data_allowed()') is not null then
    foreach t in array array['urgent_announcements','transfer_settings','resource_transfers'] loop
      execute format('drop policy if exists nx_season_restrict_player_access on public.%I', t);
      execute format(
        'create policy nx_season_restrict_player_access on public.%I as restrictive for all to anon, authenticated using (public.nx_season_data_allowed()) with check (public.nx_season_data_allowed())',
        t
      );
    end loop;
  end if;
end $nx_season14$;

-- ── ۱۰) Realtime برای نمایش آنی (در صورت وجود publication) ──────────────────
do $nx14_realtime$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin execute 'alter publication supabase_realtime add table public.urgent_announcements'; exception when others then null; end;
    begin execute 'alter publication supabase_realtime add table public.resource_transfers'; exception when others then null; end;
    begin execute 'alter publication supabase_realtime add table public.profiles'; exception when others then null; end;
  end if;
end $nx14_realtime$;

notify pgrst, 'reload schema';

do $$ begin
  raise notice '✅ مهاجرت ۱۴ (رفع باگ سناریو، مهلت duel، سلامت تجهیزات، اعلان فوری، انتقال با کارمزد، کمک/برداشت مالی) با موفقیت نصب شد.';
end $$;
