-- ═══════════════════════════════════════════════════════════════════
--  NEXUS ARENA — 12) شبیه‌ساز کامل کشور (سیاست، اقتصاد، سازمان ملل، بحران)
--  اجرا در: Supabase Dashboard → SQL Editor  (پس از 09، 10 و 11)
--  این فایل idempotent است؛ داده‌ای را حذف نمی‌کند و روی نصب‌های قبلی
--  فقط ستون/تابع/سیاست‌های جدید را اضافه یا جایگزین می‌کند.
--
--  چه چیزی می‌سازد؟
--   • sim_country_state      — وضعیت زندهٔ اقتصاد/جامعه/دولت هر کشور
--   • sim_buildings          — کارخانه، بیمارستان، نیروگاه، زیرساخت، مزرعه...
--   • sim_events             — بلایای طبیعی، بحران اقتصادی، شورش، کودتا...
--   • sim_elections / votes  — انتخابات و رأی‌گیری واقعی
--   • sim_treaties           — پیمان صلح/تجارت/اتحاد/عدم‌تجاوز بین کشورها
--   • sim_un_motions / votes — شورای امنیت نوین + کمک مالی + قطعنامه‌ها
--   • sim_news               — خبرگزاری جهانی (تولید خودکار از رویدادها)
--   • sim_advisor_log        — تاریخچهٔ مشاور هوش مصنوعی هر کشور
--   • sim_action_log         — تاریخچه/حسابرسی همهٔ اقدامات بازیکنان
--   • sim_notify_settings    — کلیدهای روشن/خاموش اعلان‌های کانال
--   • توابع sim_*            — همهٔ قوانین بازی سمت دیتابیس اجرا می‌شوند.
--
--  نکته: تا وقتی این فایل اجرا نشود، صفحات شبیه‌ساز خطای «جدول یافت نشد»
--  می‌دهند؛ سایر بخش‌های بازی دست‌نخورده باقی می‌مانند.
-- ═══════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────────
--  ۰) پیش‌نیازهای امن (اگر فایل‌های ۰۳/۱۰ کامل اجرا نشده باشند)
-- ─────────────────────────────────────────────────────────────────
do $nx_pre$
begin
  if to_regprocedure('public.nx_is_admin()') is null then
    execute $f$
      create or replace function public.nx_is_admin()
      returns boolean language sql stable security definer set search_path = public as $body$
        select exists (
          select 1 from public.profiles p
          where p.id = auth.uid() and p.role = 'admin' and p.deleted_at is null
        );
      $body$;
    $f$;
  end if;
  if to_regprocedure('public.nx_audit(text,uuid,jsonb)') is null then
    if to_regclass('public.admin_audit_log') is not null then
      execute $f$
        create or replace function public.nx_audit(p_action text, p_target uuid, p_details jsonb default null)
        returns void language sql security definer set search_path = public as $body$
          insert into public.admin_audit_log (actor_id, action, target_id, details)
          values (auth.uid(), coalesce(p_action, 'unknown'), p_target, p_details);
        $body$;
      $f$;
    else
      execute $f$
        create or replace function public.nx_audit(p_action text, p_target uuid, p_details jsonb default null)
        returns void language sql as $body$ select; $body$;
      $f$;
    end if;
  end if;
end $nx_pre$;

-- ─────────────────────────────────────────────────────────────────
--  ۱) جداول شبیه‌ساز
-- ─────────────────────────────────────────────────────────────────
create table if not exists public.sim_country_state (
  country_id            uuid primary key references public.player_countries(id) on delete cascade,
  user_id               uuid,
  population            bigint not null default 1000000,
  net_migration         bigint not null default 0,
  gdp                   bigint not null default 1000,
  budget                bigint not null default 1500,
  debt                  bigint not null default 0,
  tax_rate              numeric(6,2) not null default 18,
  inflation             numeric(8,2) not null default 4.5,
  unemployment          numeric(6,2) not null default 11,
  public_satisfaction   numeric(6,2) not null default 58,
  approval              numeric(6,2) not null default 55,
  stability             numeric(6,2) not null default 62,
  corruption            numeric(6,2) not null default 22,
  food_security         numeric(6,2) not null default 76,
  energy_security       numeric(6,2) not null default 60,
  exchange_rate         numeric(10,4) not null default 1,
  housing_index         numeric(10,2) not null default 100,
  stock_index           numeric(12,2) not null default 1000,
  healthcare_index      numeric(6,2) not null default 42,
  education_index       numeric(6,2) not null default 44,
  infrastructure_index  numeric(6,2) not null default 40,
  military_index        numeric(6,2) not null default 45,
  spend_health          numeric(6,2) not null default 8,
  spend_education       numeric(6,2) not null default 8,
  spend_infra           numeric(6,2) not null default 8,
  spend_military        numeric(6,2) not null default 8,
  leader_name           text not null default 'رهبر ملی',
  leader_title          text not null default 'رئیس‌جمهور',
  party                 text not null default 'مستقل',
  ideology              text not null default 'میانه‌رو',
  government_type       text not null default 'جمهوری',
  gov_status            text not null default 'stable',
  collapsed             boolean not null default false,
  collapse_reason       text,
  next_election_at      timestamptz,
  last_tick_at          timestamptz not null default now(),
  last_tax_at           timestamptz,
  last_speech_at        timestamptz,
  meta                  jsonb not null default '{}'::jsonb,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

-- اگر نسخهٔ قبلی/ناقصی از جدول وجود داشته باشد ستون‌های جدید اضافه شوند
alter table public.sim_country_state add column if not exists user_id              uuid;
alter table public.sim_country_state add column if not exists net_migration        bigint not null default 0;
alter table public.sim_country_state add column if not exists gdp                  bigint not null default 1000;
alter table public.sim_country_state add column if not exists budget               bigint not null default 1500;
alter table public.sim_country_state add column if not exists debt                 bigint not null default 0;
alter table public.sim_country_state add column if not exists tax_rate             numeric(6,2) not null default 18;
alter table public.sim_country_state add column if not exists inflation            numeric(8,2) not null default 4.5;
alter table public.sim_country_state add column if not exists unemployment         numeric(6,2) not null default 11;
alter table public.sim_country_state add column if not exists public_satisfaction  numeric(6,2) not null default 58;
alter table public.sim_country_state add column if not exists approval             numeric(6,2) not null default 55;
alter table public.sim_country_state add column if not exists stability            numeric(6,2) not null default 62;
alter table public.sim_country_state add column if not exists corruption           numeric(6,2) not null default 22;
alter table public.sim_country_state add column if not exists food_security        numeric(6,2) not null default 76;
alter table public.sim_country_state add column if not exists energy_security      numeric(6,2) not null default 60;
alter table public.sim_country_state add column if not exists exchange_rate        numeric(10,4) not null default 1;
alter table public.sim_country_state add column if not exists housing_index        numeric(10,2) not null default 100;
alter table public.sim_country_state add column if not exists stock_index          numeric(12,2) not null default 1000;
alter table public.sim_country_state add column if not exists healthcare_index     numeric(6,2) not null default 42;
alter table public.sim_country_state add column if not exists education_index      numeric(6,2) not null default 44;
alter table public.sim_country_state add column if not exists infrastructure_index numeric(6,2) not null default 40;
alter table public.sim_country_state add column if not exists military_index       numeric(6,2) not null default 45;
alter table public.sim_country_state add column if not exists spend_health         numeric(6,2) not null default 8;
alter table public.sim_country_state add column if not exists spend_education      numeric(6,2) not null default 8;
alter table public.sim_country_state add column if not exists spend_infra          numeric(6,2) not null default 8;
alter table public.sim_country_state add column if not exists spend_military       numeric(6,2) not null default 8;
alter table public.sim_country_state add column if not exists leader_name          text not null default 'رهبر ملی';
alter table public.sim_country_state add column if not exists leader_title         text not null default 'رئیس‌جمهور';
alter table public.sim_country_state add column if not exists party                text not null default 'مستقل';
alter table public.sim_country_state add column if not exists ideology             text not null default 'میانه‌رو';
alter table public.sim_country_state add column if not exists government_type      text not null default 'جمهوری';
alter table public.sim_country_state add column if not exists gov_status           text not null default 'stable';
alter table public.sim_country_state add column if not exists collapsed            boolean not null default false;
alter table public.sim_country_state add column if not exists collapse_reason      text;
alter table public.sim_country_state add column if not exists next_election_at     timestamptz;
alter table public.sim_country_state add column if not exists last_tick_at         timestamptz not null default now();
alter table public.sim_country_state add column if not exists last_tax_at          timestamptz;
alter table public.sim_country_state add column if not exists last_speech_at       timestamptz;
alter table public.sim_country_state add column if not exists meta                 jsonb not null default '{}'::jsonb;

create table if not exists public.sim_buildings (
  id               uuid primary key default gen_random_uuid(),
  country_id       uuid not null references public.player_countries(id) on delete cascade,
  kind             text not null check (kind in ('factory','hospital','power_plant','infrastructure','farm','housing','school')),
  level            integer not null default 1 check (level between 1 and 10),
  condition        numeric(6,2) not null default 100,
  built_at         timestamptz not null default now(),
  last_upgraded_at timestamptz not null default now(),
  unique (country_id, kind)
);

create table if not exists public.sim_events (
  id              uuid primary key default gen_random_uuid(),
  country_id      uuid not null references public.player_countries(id) on delete cascade,
  event_type      text not null check (event_type in (
                    'earthquake','flood','drought','fire','famine','epidemic',
                    'economic_crisis','energy_crisis','riot','protest',
                    'coup','government_collapse','election_result','government_change',
                    'economic_boom','tech_breakthrough','tourist_boom','random'
                  )),
  severity        text not null default 'moderate' check (severity in ('minor','moderate','severe','catastrophic')),
  title           text not null,
  description     text,
  effects         jsonb not null default '{}'::jsonb,
  casualties      bigint not null default 0,
  economic_loss   bigint not null default 0,
  status          text not null default 'active' check (status in ('active','resolved')),
  source          text not null default 'auto' check (source in ('auto','admin','system','un','election')),
  created_at      timestamptz not null default now(),
  resolved_at     timestamptz
);

create table if not exists public.sim_elections (
  id           uuid primary key default gen_random_uuid(),
  country_id   uuid not null references public.player_countries(id) on delete cascade,
  status       text not null default 'voting' check (status in ('voting','finished','cancelled')),
  candidates   jsonb not null default '[]'::jsonb,
  winner_id    text,
  winner_name  text,
  total_votes  integer not null default 0,
  started_at   timestamptz not null default now(),
  ends_at      timestamptz not null default (now() + interval '24 hours'),
  finished_at  timestamptz,
  created_by   uuid,
  created_at   timestamptz not null default now()
);

create table if not exists public.sim_election_votes (
  id           uuid primary key default gen_random_uuid(),
  election_id  uuid not null references public.sim_elections(id) on delete cascade,
  country_id   uuid not null references public.player_countries(id) on delete cascade,
  voter_id     uuid,
  candidate_id text not null,
  created_at   timestamptz not null default now(),
  unique (election_id, country_id)
);

create table if not exists public.sim_treaties (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null check (kind in ('peace','trade','alliance','non_aggression')),
  proposer_country uuid not null references public.player_countries(id) on delete cascade,
  target_country   uuid not null references public.player_countries(id) on delete cascade,
  status           text not null default 'pending' check (status in ('pending','active','rejected','cancelled','expired')),
  terms            jsonb not null default '{}'::jsonb,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  accepted_at      timestamptz,
  expires_at       timestamptz,
  check (proposer_country <> target_country)
);

create table if not exists public.sim_un_motions (
  id               uuid primary key default gen_random_uuid(),
  type             text not null check (type in ('aid','sanction','ceasefire','condemn','recognition','peacekeeping')),
  target_country   uuid not null references public.player_countries(id) on delete cascade,
  proposer_country uuid not null references public.player_countries(id) on delete cascade,
  title            text not null,
  descr            text,
  status           text not null default 'voting' check (status in ('voting','passed','rejected','withdrawn')),
  votes_for        integer not null default 0,
  votes_against    integer not null default 0,
  effects          jsonb not null default '{}'::jsonb,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  ends_at          timestamptz not null default (now() + interval '24 hours'),
  passed_at        timestamptz
);

create table if not exists public.sim_un_votes (
  id           uuid primary key default gen_random_uuid(),
  motion_id    uuid not null references public.sim_un_motions(id) on delete cascade,
  country_id   uuid not null references public.player_countries(id) on delete cascade,
  voter_id     uuid,
  vote         text not null check (vote in ('for','against')),
  created_at   timestamptz not null default now(),
  unique (motion_id, country_id)
);

create table if not exists public.sim_news (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  body        text not null,
  category    text not null default 'world' check (category in ('world','politics','economy','war','disaster','un','diplomacy','society','election','sports')),
  country_id  uuid references public.player_countries(id) on delete set null,
  source      text not null default 'auto' check (source in ('auto','ai','admin','un')),
  is_breaking boolean not null default false,
  meta        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create table if not exists public.sim_advisor_log (
  id          uuid primary key default gen_random_uuid(),
  country_id  uuid not null references public.player_countries(id) on delete cascade,
  user_id     uuid,
  question    text not null,
  answer      text not null,
  model       text,
  created_at  timestamptz not null default now()
);

create table if not exists public.sim_action_log (
  id          bigserial primary key,
  country_id  uuid references public.player_countries(id) on delete cascade,
  user_id     uuid,
  action      text not null,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create table if not exists public.sim_notify_settings (
  id                smallint primary key default 1 check (id = 1),
  war_enabled       boolean not null default true,
  diplomacy_enabled boolean not null default true,
  un_enabled        boolean not null default true,
  economy_enabled   boolean not null default true,
  disaster_enabled  boolean not null default true,
  politics_enabled  boolean not null default true,
  season_enabled    boolean not null default true,
  admin_enabled     boolean not null default true,
  event_overrides   jsonb not null default '{}'::jsonb,
  updated_at        timestamptz not null default now(),
  updated_by        uuid
);

insert into public.sim_notify_settings (id) values (1) on conflict (id) do nothing;

-- جدول اعلان‌های کانال + ستون‌های observability (حتی اگر 09 اجرا نشده باشد)
create table if not exists public.channel_notifications (
  event_key       text primary key,
  event_type      text not null,
  status          text not null default 'claimed',
  channels        jsonb not null default '{}'::jsonb,
  claimed_at      timestamptz not null default now(),
  finished_at     timestamptz,
  created_at      timestamptz not null default now(),
  attempts        integer not null default 0,
  last_error      text,
  last_attempt_at timestamptz,
  source_id       text
);

alter table public.channel_notifications add column if not exists event_type      text;
alter table public.channel_notifications add column if not exists status          text default 'claimed';
alter table public.channel_notifications add column if not exists channels        jsonb default '{}'::jsonb;
alter table public.channel_notifications add column if not exists claimed_at      timestamptz default now();
alter table public.channel_notifications add column if not exists finished_at     timestamptz;
alter table public.channel_notifications add column if not exists created_at      timestamptz default now();
alter table public.channel_notifications add column if not exists attempts        integer not null default 0;
alter table public.channel_notifications add column if not exists last_error      text;
alter table public.channel_notifications add column if not exists last_attempt_at timestamptz;
alter table public.channel_notifications add column if not exists source_id       text;

do $nx_chan_cons$
begin
  begin
    alter table public.channel_notifications drop constraint if exists channel_notifications_event_type_chk;
    alter table public.channel_notifications
      add constraint channel_notifications_event_type_chk
      check (event_type in (
        'war_finished', 'alliance_created', 'statement_created', 'country_claimed',
        'season_opened', 'season_closed', 'season_ended',
        'war_started', 'alliance_war_started', 'coord_war_started', 'admin_announcement',
        'peace_deal', 'resolution_passed', 'economic_crisis', 'natural_disaster',
        'riot', 'government_change', 'un_news'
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
end $nx_chan_cons$;

alter table public.channel_notifications enable row level security;

do $nx_chan_priv$
begin
  execute 'revoke all on table public.channel_notifications from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.channel_notifications from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.channel_notifications from authenticated';
  end if;
end $nx_chan_priv$;

-- ─────────────────────────────────────────────────────────────────
--  ۲) ایندکس‌ها
-- ─────────────────────────────────────────────────────────────────
create index if not exists idx_sim_state_user          on public.sim_country_state (user_id);
create index if not exists idx_sim_buildings_country   on public.sim_buildings (country_id);
create index if not exists idx_sim_events_country_time on public.sim_events (country_id, created_at desc);
create index if not exists idx_sim_events_type_time    on public.sim_events (event_type, created_at desc);
create index if not exists idx_sim_elections_country   on public.sim_elections (country_id, created_at desc);
create index if not exists idx_sim_treaties_pair       on public.sim_treaties (proposer_country, target_country, status);
create index if not exists idx_sim_treaties_status     on public.sim_treaties (status, created_at desc);
create index if not exists idx_sim_un_motions_status   on public.sim_un_motions (status, ends_at);
create index if not exists idx_sim_un_votes_motion     on public.sim_un_votes (motion_id);
create index if not exists idx_sim_news_time           on public.sim_news (created_at desc);
create index if not exists idx_sim_news_country        on public.sim_news (country_id, created_at desc);
create index if not exists idx_sim_advisor_country     on public.sim_advisor_log (country_id, created_at desc);
create index if not exists idx_sim_action_country      on public.sim_action_log (country_id, created_at desc);

-- ─────────────────────────────────────────────────────────────────
--  ۳) توابع کمکی داخلی
-- ─────────────────────────────────────────────────────────────────

-- تبدیل ارقام لاتین به فارسی برای متن‌های تولیدی دیتابیس
create or replace function public.sim_fa(p_val anyelement)
returns text
language sql
immutable
as $$
  select translate(coalesce(p_val::text, ''), '0123456789', '۰۱۲۳۴۵۶۷۸۹');
$$;

-- آیا سیزن فعلی به بازیکن اجازه فعالیت می‌دهد؟ (ادمین همیشه آزاد است)
create or replace function public.sim_season_allows()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_ok boolean := true;
begin
  begin
    if public.nx_is_admin() then return true; end if;
  exception when others then
    null;
  end;
  if to_regclass('public.season_settings') is null then return true; end if;
  begin
    execute $q$
      select coalesce((
        select public.nx_season_status(s.manual_state, s.starts_at, s.ends_at, now()) = 'active'
           and coalesce(s.login_open, true)
        from public.season_settings s where s.id = 1
      ), true)
    $q$ into v_ok;
  exception when others then
    v_ok := true;
  end;
  return coalesce(v_ok, true);
end $$;

-- شناسهٔ کشور کاربر فعلی
create or replace function public.sim_my_country_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select c.id from public.player_countries c where c.user_id = auth.uid() limit 1;
$$;

-- ثبت تاریخچهٔ اقدامات بازیکن
create or replace function public.sim_log(p_country uuid, p_action text, p_details jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.sim_action_log (country_id, user_id, action, details)
  values (p_country, auth.uid(), coalesce(p_action, 'action'), coalesce(p_details, '{}'::jsonb));
$$;

-- قدرت مؤثر یک نوع تأسیسات (سطح × وضعیت)
create or replace function public.sim_building_power(p_country uuid, p_kind text)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(level * (0.35 + 0.65 * condition / 100.0)), 0)::numeric
  from public.sim_buildings
  where country_id = p_country and kind = p_kind;
$$;

-- ساخت (یا بازگرداندن) ردیف وضعیت کشور با مقادیر اولیهٔ واقع‌گرایانه
create or replace function public.sim_ensure_state(p_country uuid)
returns public.sim_country_state
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country public.player_countries%rowtype;
  v_state   public.sim_country_state%rowtype;
  v_pop     bigint;
  v_gdp     bigint;
begin
  select * into v_state from public.sim_country_state where country_id = p_country;
  if found then return v_state; end if;
  select * into v_country from public.player_countries where id = p_country;
  if not found then return null; end if;

  v_pop := greatest(1000, coalesce(v_country.population, 1000000));
  v_gdp := greatest(800, round(v_pop * 0.00005)::bigint);

  insert into public.sim_country_state (
    country_id, user_id, population, gdp, budget, debt, tax_rate, inflation,
    unemployment, public_satisfaction, approval, stability, corruption,
    food_security, energy_security, exchange_rate, housing_index, stock_index,
    healthcare_index, education_index, infrastructure_index, military_index,
    spend_health, spend_education, spend_infra, spend_military,
    leader_name, leader_title, party, ideology, government_type,
    next_election_at, last_tick_at, created_at, updated_at
  ) values (
    p_country, v_country.user_id, v_pop, v_gdp, greatest(1500, round(v_gdp * 0.4)::bigint), 0, 18, 4.5,
    11, 58, 55, 62, 22,
    76, 60, 1.0, 100, 1000,
    42, 44, 40, 45,
    8, 8, 8, 8,
    'رهبر ملی', 'رئیس‌جمهور', 'مستقل', 'میانه‌رو', 'جمهوری',
    now() + interval '30 days', now(), now(), now()
  ) on conflict (country_id) do nothing;

  select * into v_state from public.sim_country_state where country_id = p_country;
  perform public.sim_refresh_indices(p_country);
  select * into v_state from public.sim_country_state where country_id = p_country;
  return v_state;
end $$;

-- به‌روزرسانی شاخص‌های خدماتی بر اساس تأسیسات و بودجهٔ بخش‌ها
create or replace function public.sim_refresh_indices(p_country uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_h numeric;
  v_e numeric;
  v_i numeric;
  v_m numeric;
begin
  v_h := public.sim_building_power(p_country, 'hospital');
  v_e := public.sim_building_power(p_country, 'school');
  v_i := public.sim_building_power(p_country, 'infrastructure');
  v_m := public.sim_building_power(p_country, 'housing');
  update public.sim_country_state s
     set healthcare_index     = least(100, greatest(0, 24 + v_h * 9 + s.spend_health * 1.6)),
         education_index      = least(100, greatest(0, 26 + v_e * 9 + s.spend_education * 1.6)),
         infrastructure_index = least(100, greatest(0, 24 + v_i * 9 + s.spend_infra * 1.5 + v_m * 1.2)),
         updated_at           = now()
   where s.country_id = p_country;
end $$;

-- اعمال شوک یک رویداد روی وضعیت کشور (خروجی: عنوان، شرح، اثرات، خسارت‌ها)
create or replace function public.sim_apply_shock(p_country uuid, p_type text, p_severity text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.sim_country_state%rowtype;
  m numeric;
  v_names text[] := array['احمد رضایی','مریم موسوی','علی کریمی','سارا احمدی','حسین نوری','زهرا صادقی','رضا شریفی','نگار امینی'];
  v_new_leader text;
  v_title text;
  v_desc text;
  v_effects jsonb := '{}'::jsonb;
  v_casualties bigint := 0;
  v_loss bigint := 0;
  v_gdp bigint;
  v_pop bigint;
  v_mil numeric;
begin
  select * into s from public.sim_country_state where country_id = p_country;
  if not found then return null; end if;

  m := case coalesce(p_severity, 'moderate')
    when 'minor' then 0.5
    when 'severe' then 1.8
    when 'catastrophic' then 3.0
    else 1.0
  end;
  v_gdp := greatest(500, s.gdp);
  v_pop := greatest(1000, s.population);

  if p_type = 'earthquake' then
    v_title := 'زمین‌لرزهٔ ' || case p_severity when 'minor' then 'خفیف' when 'severe' then 'شدید' when 'catastrophic' then 'ویرانگر' else 'متوسط' end;
    v_desc := 'زمین‌لرزه‌ای به بزرگی قابل توجه زیرساخت‌ها و خانه‌های ' || 'کشور را لرزاند.';
    v_casualties := round(v_pop * 0.00012 * m)::bigint;
    v_loss := round(v_gdp * 0.06 * m)::bigint;
    update public.sim_country_state set
      public_satisfaction = greatest(0, public_satisfaction - 5 * m),
      stability = greatest(0, stability - 4 * m),
      budget = greatest(0, budget - round(v_loss * 0.5)::bigint),
      infrastructure_index = greatest(0, infrastructure_index - 6 * m),
      updated_at = now()
    where country_id = p_country;
    update public.sim_buildings set condition = greatest(10, condition - 14 * m) where country_id = p_country and kind in ('infrastructure','housing','hospital','power_plant');

  elsif p_type = 'flood' then
    v_title := 'سیل ویرانگر';
    v_desc := 'بارش‌های سیل‌آسا زمین‌های کشاورزی و جاده‌های کشور را زیر آب برد.';
    v_casualties := round(v_pop * 0.00008 * m)::bigint;
    v_loss := round(v_gdp * 0.05 * m)::bigint;
    update public.sim_country_state set
      public_satisfaction = greatest(0, public_satisfaction - 4 * m),
      food_security = greatest(0, food_security - 8 * m),
      infrastructure_index = greatest(0, infrastructure_index - 5 * m),
      budget = greatest(0, budget - round(v_loss * 0.4)::bigint),
      updated_at = now()
    where country_id = p_country;
    update public.sim_buildings set condition = greatest(10, condition - 12 * m) where country_id = p_country and kind in ('farm','infrastructure','housing');

  elsif p_type = 'drought' then
    v_title := 'خشکسالی گسترده';
    v_desc := 'کاهش بارندگی و بحران آب، امنیت غذایی و تولید کشاورزی را تهدید می‌کند.';
    v_loss := round(v_gdp * 0.035 * m)::bigint;
    update public.sim_country_state set
      food_security = greatest(0, food_security - 15 * m),
      public_satisfaction = greatest(0, public_satisfaction - 3 * m),
      budget = greatest(0, budget - round(v_loss * 0.3)::bigint),
      updated_at = now()
    where country_id = p_country;
    update public.sim_buildings set condition = greatest(10, condition - 8 * m) where country_id = p_country and kind = 'farm';

  elsif p_type = 'fire' then
    v_title := 'آتش‌سوزی مهیب';
    v_desc := 'آتش‌سوزی گسترده در جنگل‌ها و مراکز صنعتی خسارات سنگینی بر جای گذاشت.';
    v_casualties := round(v_pop * 0.00004 * m)::bigint;
    v_loss := round(v_gdp * 0.04 * m)::bigint;
    update public.sim_country_state set
      public_satisfaction = greatest(0, public_satisfaction - 3 * m),
      food_security = greatest(0, food_security - 5 * m),
      energy_security = greatest(0, energy_security - 4 * m),
      budget = greatest(0, budget - round(v_loss * 0.35)::bigint),
      updated_at = now()
    where country_id = p_country;
    update public.sim_buildings set condition = greatest(10, condition - 12 * m) where country_id = p_country and kind in ('factory','farm','power_plant','housing');

  elsif p_type = 'famine' then
    v_title := 'قحطی و بحران غذا';
    v_desc := 'کمبود شدید مواد غذایی، بازارها را خالی و نارضایتی عمومی را شعله‌ور کرده است.';
    v_casualties := round(v_pop * 0.00025 * m)::bigint;
    v_loss := round(v_gdp * 0.03 * m)::bigint;
    update public.sim_country_state set
      food_security = greatest(0, food_security - 22 * m),
      public_satisfaction = greatest(0, public_satisfaction - 8 * m),
      stability = greatest(0, stability - 8 * m),
      updated_at = now()
    where country_id = p_country;

  elsif p_type = 'epidemic' then
    v_title := 'همه‌گیری بیماری';
    v_desc := 'شیوع یک بیماری واگیردار، نظام سلامت و اقتصاد کشور را تحت فشار قرار داده است.';
    v_casualties := round(v_pop * 0.00018 * m)::bigint;
    v_loss := round(v_gdp * 0.035 * m)::bigint;
    update public.sim_country_state set
      healthcare_index = greatest(0, healthcare_index - 8 * m),
      public_satisfaction = greatest(0, public_satisfaction - 6 * m),
      unemployment = least(60, unemployment + 2 * m),
      updated_at = now()
    where country_id = p_country;

  elsif p_type = 'economic_crisis' then
    v_title := 'بحران اقتصادی';
    v_desc := 'سقوط بازار سهام، جهش تورم و افزایش بدهی، اقتصاد کشور را وارد رکود کرد.';
    v_loss := round(v_gdp * 0.05 * m)::bigint;
    update public.sim_country_state set
      inflation = least(150, inflation + 7 * m),
      stock_index = greatest(100, stock_index * (1 - least(0.5, 0.14 * m))),
      public_satisfaction = greatest(0, public_satisfaction - 7 * m),
      stability = greatest(0, stability - 6 * m),
      unemployment = least(60, unemployment + 1.5 * m),
      debt = debt + round(v_gdp * 0.04 * m)::bigint,
      exchange_rate = least(20, exchange_rate * (1 + 0.08 * m)),
      updated_at = now()
    where country_id = p_country;

  elsif p_type = 'energy_crisis' then
    v_title := 'بحران انرژی';
    v_desc := 'کمبود برق و سوخت، کارخانه‌ها و بیمارستان‌ها را با خاموشی‌های گسترده روبه‌رو کرده است.';
    v_loss := round(v_gdp * 0.03 * m)::bigint;
    update public.sim_country_state set
      energy_security = greatest(0, energy_security - 22 * m),
      public_satisfaction = greatest(0, public_satisfaction - 6 * m),
      unemployment = least(60, unemployment + 1 * m),
      updated_at = now()
    where country_id = p_country;
    update public.sim_buildings set condition = greatest(10, condition - 6 * m) where country_id = p_country and kind in ('factory','hospital');

  elsif p_type = 'riot' then
    v_title := 'شورش خیابانی';
    v_desc := 'معترضان به خیابان‌ها آمدند؛ درگیری با نیروهای امنیتی به زیرساخت‌ها و کسب‌وکارها آسیب زد.';
    v_casualties := round(v_pop * 0.00002 * m)::bigint;
    v_loss := round(v_gdp * 0.025 * m)::bigint;
    update public.sim_country_state set
      public_satisfaction = greatest(0, public_satisfaction - 4 * m),
      stability = greatest(0, stability - 16 * m),
      budget = greatest(0, budget - round(v_loss * 0.5)::bigint),
      gov_status = case when collapsed then gov_status else 'riot' end,
      updated_at = now()
    where country_id = p_country;
    update public.sim_buildings set condition = greatest(10, condition - 8 * m) where country_id = p_country and kind in ('infrastructure','housing','factory');

  elsif p_type = 'protest' then
    v_title := 'اعتراضات سراسری';
    v_desc := 'نارضایتی عمومی به اعتراضات خیابانی تبدیل شده است.';
    update public.sim_country_state set
      public_satisfaction = greatest(0, public_satisfaction - 2 * m),
      stability = greatest(0, stability - 6 * m),
      gov_status = case when collapsed or gov_status = 'riot' then gov_status else 'protest' end,
      updated_at = now()
    where country_id = p_country;

  elsif p_type in ('coup', 'government_collapse') then
    v_new_leader := v_names[1 + floor(random() * array_length(v_names, 1))::int];
    if p_type = 'coup' then
      v_title := 'کودتای نظامی';
      v_desc := 'ارتش با یک کودتای سریع دولت را سرنگون کرد و ' || v_new_leader || ' قدرت را در دست گرفت.';
      update public.sim_country_state set
        leader_name = v_new_leader,
        leader_title = 'فرمانده شورای نظامی',
        party = 'شورای نظامی',
        ideology = 'نظامی‌گرا',
        government_type = 'دولت نظامی',
        public_satisfaction = greatest(0, public_satisfaction - 8 * m),
        stability = greatest(0, stability - 12 * m),
        approval = 42,
        gov_status = 'riot',
        collapsed = false,
        updated_at = now()
      where country_id = p_country;
    else
      v_title := 'فروپاشی دولت';
      v_desc := 'دولت در پی نارضایتی گسترده و ناآرامی‌ها فروپاشید. ' || v_new_leader || ' رهبری دولت موقت را بر عهده گرفت.';
      update public.sim_country_state set
        leader_name = v_new_leader,
        leader_title = 'رهبر دولت موقت',
        party = 'دولت موقت',
        ideology = 'گذار',
        government_type = 'دولت موقت',
        public_satisfaction = greatest(0, public_satisfaction - 6 * m),
        stability = greatest(0, stability - 20 * m),
        approval = 25,
        gov_status = 'collapsed',
        collapsed = true,
        collapse_reason = 'نارضایتی عمومی و فروپاشی نظم',
        next_election_at = now() + interval '5 days',
        updated_at = now()
      where country_id = p_country;
    end if;
    v_effects := jsonb_build_object('new_leader', v_new_leader, 'old_leader', s.leader_name);

  elsif p_type in ('government_change', 'election_result') then
    update public.sim_country_state set
      public_satisfaction = least(100, public_satisfaction + 2),
      stability = least(100, greatest(stability, 55)),
      approval = 55,
      gov_status = 'stable',
      collapsed = false,
      collapse_reason = null,
      updated_at = now()
    where country_id = p_country;
    v_title := 'انتخابات ریاست‌جمهوری برگزار شد';
    v_desc := 'ملت پای صندوق‌های رأی رفتند و رئیس‌جمهور جدید کشور انتخاب شد.';

  elsif p_type = 'economic_boom' then
    v_title := 'رونق اقتصادی';
    v_desc := 'سرمایه‌گذاری داخلی و خارجی، تولید و اشتغال را افزایش داد.';
    update public.sim_country_state set
      gdp = round(gdp * (1 + 0.04 * m))::bigint,
      stock_index = least(30000, stock_index * (1 + 0.08 * m)),
      public_satisfaction = least(100, public_satisfaction + 3 * m),
      unemployment = greatest(1, unemployment - 1 * m),
      updated_at = now()
    where country_id = p_country;

  elsif p_type = 'tech_breakthrough' then
    v_title := 'جهش فناوری';
    v_desc := 'پژوهشگران کشور به فناوری جدیدی دست یافتند که بهره‌وری را بالا می‌برد.';
    update public.sim_country_state set
      education_index = least(100, education_index + 6),
      gdp = round(gdp * 1.02)::bigint,
      public_satisfaction = least(100, public_satisfaction + 2),
      updated_at = now()
    where country_id = p_country;

  elsif p_type = 'tourist_boom' then
    v_title := 'رونق گردشگری';
    v_desc := 'جاذبه‌های کشور میزبان موج تازه‌ای از گردشگران خارجی شد.';
    update public.sim_country_state set
      gdp = round(gdp * 1.015)::bigint,
      budget = budget + round(greatest(500, gdp) * 0.02)::bigint,
      public_satisfaction = least(100, public_satisfaction + 2),
      updated_at = now()
    where country_id = p_country;

  else
    v_title := 'رویداد غیرمنتظره';
    v_desc := 'رویدادی پیش‌بینی‌نشده کشور را تحت تأثیر قرار داد.';
    update public.sim_country_state set
      public_satisfaction = greatest(0, public_satisfaction - 1),
      updated_at = now()
    where country_id = p_country;
  end if;

  v_effects := coalesce(v_effects, '{}'::jsonb) || jsonb_build_object(
    'severity', coalesce(p_severity, 'moderate'),
    'type', p_type,
    'economic_loss', v_loss,
    'casualties', v_casualties
  );

  return jsonb_build_object(
    'title', v_title,
    'description', v_desc,
    'effects', v_effects,
    'casualties', v_casualties,
    'economic_loss', v_loss
  );
end $$;

-- ایجاد رویداد + خبر خودکار + اعمال اثرات
create or replace function public.sim_create_event(
  p_country uuid,
  p_type text,
  p_severity text default 'moderate',
  p_source text default 'auto',
  p_title text default null,
  p_description text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shock jsonb;
  v_id uuid;
  v_title text;
  v_desc text;
  v_cat text;
  v_country_name text;
  v_flag text;
begin
  select coalesce(name_fa, name_en, 'کشور'), coalesce(flag, '🌍') into v_country_name, v_flag
    from public.player_countries where id = p_country;
  if not found then return null; end if;

  v_shock := public.sim_apply_shock(p_country, p_type, p_severity);
  if v_shock is null then return null; end if;

  v_title := coalesce(nullif(btrim(p_title), ''), v_shock->>'title');
  v_desc := coalesce(nullif(btrim(p_description), ''), v_shock->>'description');

  insert into public.sim_events (country_id, event_type, severity, title, description, effects, casualties, economic_loss, source, created_at)
  values (
    p_country, p_type, coalesce(p_severity, 'moderate'), v_title, v_desc,
    coalesce(v_shock->'effects', '{}'::jsonb),
    coalesce((v_shock->>'casualties')::bigint, 0),
    coalesce((v_shock->>'economic_loss')::bigint, 0),
    coalesce(p_source, 'auto'), now()
  ) returning id into v_id;

  v_cat := case
    when p_type in ('earthquake','flood','drought','fire','famine','epidemic') then 'disaster'
    when p_type in ('economic_crisis','energy_crisis','economic_boom','tourist_boom') then 'economy'
    when p_type in ('riot','protest','coup','government_collapse','government_change','election_result') then 'politics'
    else 'world'
  end;

  insert into public.sim_news (title, body, category, country_id, source, is_breaking, meta)
  values (
    v_flag || ' ' || v_title || ' در ' || v_country_name,
    v_desc || case when coalesce((v_shock->>'economic_loss')::bigint, 0) > 0
      then E'\n\nخسارت اقتصادی برآوردشده: ' || public.sim_fa((v_shock->>'economic_loss')::bigint) || ' دلار جنگ'
      else '' end,
    v_cat, p_country, case when coalesce(p_source, 'auto') = 'admin' then 'admin' else 'auto' end,
    p_type in ('earthquake','flood','drought','fire','coup','government_collapse','famine','epidemic'),
    jsonb_build_object('event_id', v_id, 'event_type', p_type, 'severity', coalesce(p_severity, 'moderate'))
  );

  return v_id;
end $$;

-- یک روز کامل از شبیه‌سازی کشور (خروجی: تعداد رویدادهای ایجادشده)
create or replace function public.sim_step_day(p_country uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.sim_country_state%rowtype;
  v_fact numeric; v_hosp numeric; v_power numeric; v_infra numeric; v_farm numeric; v_house numeric; v_school numeric;
  v_trade int; v_alliance int; v_peace int;
  v_drought int; v_riot int; v_ecrisis int; v_energycrisis int;
  v_revenue bigint; v_expense bigint; v_gdp bigint; v_pop bigint;
  v_spend_pct numeric; v_unemp_t numeric; v_food_t numeric; v_energy_t numeric;
  v_sat_t numeric; v_appr_t numeric; v_infl_t numeric; v_exch_t numeric;
  v_health numeric; v_edu numeric; v_infra_idx numeric; v_hosp_idx numeric;
  v_pop_growth numeric; v_mig_rate numeric; v_net_mig bigint; v_gdp_old bigint; v_stability numeric;
  v_events int := 0;
  v_roll numeric;
  v_type text;
  v_sev text;
  v_has_riot boolean := false;
  v_id uuid;
begin
  select * into s from public.sim_country_state where country_id = p_country for update;
  if not found then return 0; end if;

  -- رویدادهای قدیمی‌تر از ۱۴ روز خودکار بسته می‌شوند (به‌جز فروپاشی)
  update public.sim_events
     set status = 'resolved', resolved_at = now()
   where country_id = p_country and status = 'active'
     and created_at < now() - interval '14 days'
     and event_type not in ('government_collapse');

  v_fact := public.sim_building_power(p_country, 'factory');
  v_hosp := public.sim_building_power(p_country, 'hospital');
  v_power := public.sim_building_power(p_country, 'power_plant');
  v_infra := public.sim_building_power(p_country, 'infrastructure');
  v_farm := public.sim_building_power(p_country, 'farm');
  v_house := public.sim_building_power(p_country, 'housing');
  v_school := public.sim_building_power(p_country, 'school');

  select count(*) into v_trade from public.sim_treaties where status = 'active' and kind = 'trade' and (proposer_country = p_country or target_country = p_country);
  select count(*) into v_alliance from public.sim_treaties where status = 'active' and kind = 'alliance' and (proposer_country = p_country or target_country = p_country);
  select count(*) into v_peace from public.sim_treaties where status = 'active' and kind = 'peace' and (proposer_country = p_country or target_country = p_country);

  select count(*) into v_drought from public.sim_events where country_id = p_country and status = 'active' and event_type in ('drought','famine') and created_at > now() - interval '14 days';
  select count(*) into v_riot from public.sim_events where country_id = p_country and status = 'active' and event_type = 'riot' and created_at > now() - interval '5 days';
  select count(*) into v_ecrisis from public.sim_events where country_id = p_country and status = 'active' and event_type = 'economic_crisis' and created_at > now() - interval '14 days';
  select count(*) into v_energycrisis from public.sim_events where country_id = p_country and status = 'active' and event_type in ('energy_crisis','fire') and created_at > now() - interval '7 days';

  v_health := least(100, greatest(0, 24 + v_hosp * 9 + s.spend_health * 1.6));
  v_edu := least(100, greatest(0, 26 + v_school * 9 + s.spend_education * 1.6));
  v_infra_idx := least(100, greatest(0, 24 + v_infra * 9 + s.spend_infra * 1.5 + v_house * 1.2));
  v_hosp_idx := v_health;
  v_spend_pct := coalesce(s.spend_health, 8) + coalesce(s.spend_education, 8) + coalesce(s.spend_infra, 8) + coalesce(s.spend_military, 8);

  v_gdp_old := greatest(500, s.gdp);
  v_revenue := round(v_gdp_old * (greatest(0, s.tax_rate) / 100.0) * 0.32 * (0.75 + s.public_satisfaction / 400.0))::bigint;
  v_expense := round(v_gdp_old * (v_spend_pct / 100.0) * 0.22)::bigint;

  -- بودجه و بدهی
  s.budget := coalesce(s.budget, 0) + v_revenue - v_expense;
  if s.budget < 0 then
    s.debt := coalesce(s.debt, 0) + (-s.budget);
    s.budget := 0;
  end if;
  s.debt := coalesce(s.debt, 0) + round(coalesce(s.debt, 0) * 0.0008)::bigint;
  -- بازپرداخت خودکار بدهی در صورت مازاد بودجه
  if s.debt > 0 and s.budget > v_gdp_old * 0.25 then
    declare v_pay bigint := least(s.debt, (s.budget - round(v_gdp_old * 0.25)::bigint));
    begin
      s.debt := s.debt - v_pay;
      s.budget := s.budget - v_pay;
    end;
  end if;

  -- نرخ بیکاری
  v_unemp_t := least(60, greatest(2, 14 - v_fact * 1.3 - v_infra * 0.55 - (v_edu - 40) * 0.06 + case when s.energy_security < 40 then 3 else 0 end + case when v_ecrisis > 0 then 3 else 0 end));
  s.unemployment := greatest(1, s.unemployment + (v_unemp_t - s.unemployment) * 0.18);

  -- امنیت غذایی و انرژی
  v_food_t := least(100, greatest(5, 72 + v_farm * 9 - v_drought * 18 + v_trade * 3 - (s.population / 1000000000.0) * 10 + case when s.budget >= 0 and s.spend_infra > 8 then 3 else 0 end));
  s.food_security := greatest(0, s.food_security + (v_food_t - s.food_security) * 0.25);

  v_energy_t := least(100, greatest(5, 52 + v_power * 13 - v_energycrisis * 22 + case when s.spend_infra >= 10 then 4 else 0 end));
  s.energy_security := greatest(0, s.energy_security + (v_energy_t - s.energy_security) * 0.25);

  -- رضایت عمومی و محبوبیت
  v_sat_t := 56
    + (25 - s.tax_rate) * 0.35
    + (v_health + v_edu + v_infra_idx) / 12.0
    - s.unemployment * 0.6
    - greatest(0, s.inflation) * 0.45
    - case when s.food_security < 50 then 12 else 0 end
    - case when s.energy_security < 40 then 8 else 0 end
    - v_riot * 10
    - v_ecrisis * 5
    + s.approval * 0.08
    + v_trade * 1.2 + v_alliance * 1.5 + v_peace * 1.0
    - case when s.collapsed then 10 else 0 end;
  v_sat_t := least(100, greatest(0, v_sat_t));
  s.public_satisfaction := greatest(0, least(100, s.public_satisfaction + (v_sat_t - s.public_satisfaction) * 0.22));

  v_appr_t := least(100, greatest(0, 50 + (s.public_satisfaction - 50) * 0.6 - greatest(0, s.inflation) * 0.3 + case when s.gov_status = 'stable' then 5 else 0 end));
  s.approval := greatest(0, least(100, s.approval + (v_appr_t - s.approval) * 0.15));

  -- تورم
  v_infl_t := 3.5
    + (v_spend_pct - s.tax_rate) * 0.25
    + (coalesce(s.debt, 0) / v_gdp_old::numeric) * 6.0
    + case when s.energy_security < 40 then 3 else 0 end
    + case when s.food_security < 50 then 3 else 0 end
    + v_ecrisis * 4
    - (s.public_satisfaction - 50) * 0.02;
  v_infl_t := least(150, greatest(-5, v_infl_t));
  s.inflation := greatest(-5, s.inflation + (v_infl_t - s.inflation) * 0.22);

  -- شاخص‌ها
  s.healthcare_index := v_health;
  s.education_index := v_edu;
  s.infrastructure_index := v_infra_idx;
  s.military_index := least(100, greatest(0, 30 + s.spend_military * 2 + coalesce((select count(*) from public.military_inventory mi where mi.country_id = p_country), 0) * 1.5));

  -- تولید ناخالص داخلی
  v_gdp := round(greatest(500,
    s.population * 0.00005
    * (0.62 + 0.38 * s.public_satisfaction / 100.0)
    * (1 + (v_health + v_edu + v_infra_idx - 130) / 600.0)
    * (1 - s.unemployment / 250.0)
    * (1 + v_trade * 0.02 + v_alliance * 0.015)
    * (1 - greatest(0, s.inflation) / 400.0)
  ))::bigint;
  s.gdp := v_gdp;

  -- نرخ ارز، مسکن و بورس
  v_exch_t := 1 + (s.inflation - 3) / 100.0 * 0.6 + (coalesce(s.debt, 0) / v_gdp::numeric) * 0.25 - (s.public_satisfaction - 50) / 300.0;
  v_exch_t := least(50, greatest(0.3, v_exch_t));
  s.exchange_rate := greatest(0.2, s.exchange_rate + (v_exch_t - s.exchange_rate) * 0.2);

  -- جمعیت
  v_pop_growth := 0.00002 + (s.public_satisfaction - 50) * 0.0000012
    + case when s.food_security > 70 then 0.00002 else 0 end
    - case when s.food_security < 40 then 0.00015 else 0 end
    + (v_health - 50) * 0.0000008
    - case when s.collapsed then 0.0005 else 0 end;
  v_pop_growth := greatest(-0.002, least(0.0015, v_pop_growth));

  -- مهاجرت خالص: ورود/خروج جمعیت بر اساس جذابیت اقتصادی، رفاه و ثبات
  v_mig_rate := (s.public_satisfaction - 50) * 0.000012
    - greatest(0, s.unemployment - 10) * 0.000014
    + case when s.food_security > 65 then 0.00003 else 0 end
    - case when s.food_security < 45 then 0.00018 else 0 end
    + case when s.energy_security > 65 then 0.00002 else 0 end
    - case when s.energy_security < 40 then 0.00009 else 0 end
    - case when s.stability < 35 then 0.00010 else 0 end
    - v_riot * 0.00020
    - v_ecrisis * 0.00008;
  if s.collapsed then v_mig_rate := v_mig_rate - 0.0007; end if;
  v_mig_rate := greatest(-0.003, least(0.0015, v_mig_rate));
  v_net_mig := round(s.population * v_mig_rate)::bigint;
  s.population := greatest(1000, round(s.population * (1 + v_pop_growth + v_mig_rate))::bigint);

  s.housing_index := least(800, greatest(30, s.housing_index * (1 + (s.inflation / 100.0) / 365.0 + (v_pop_growth + v_mig_rate) * 3 + (s.public_satisfaction - 50) / 6000.0)));
  s.stock_index := least(30000, greatest(100, s.stock_index * (1 + (s.public_satisfaction - 50) / 100.0 * 0.012 - greatest(0, s.inflation) / 100.0 * 0.004 + (v_gdp - v_gdp_old) / greatest(v_gdp_old, 1)::numeric * 0.5 + (random() - 0.5) * 0.008)));

  -- ثبات سیاسی
  v_stability := 0.6 * s.stability + 0.4 * (s.public_satisfaction * 0.7 + (100 - s.unemployment) * 0.2 + case when s.gov_status = 'stable' then 10 else 0 end - case when s.inflation > 20 then 15 else 0 end - v_riot * 20 + v_peace * 5);
  s.stability := least(100, greatest(0, v_stability));

  -- به‌روزرسانی وضعیت دولت بر اساس آستانه‌ها
  if not s.collapsed then
    if s.public_satisfaction < 5 and s.approval < 20 and random() < 0.35 then
      v_type := 'government_collapse';
    elsif s.public_satisfaction < 14 and random() < 0.28 and v_events < 2 then
      v_type := 'riot';
    elsif s.public_satisfaction < 28 and s.gov_status = 'stable' and v_events < 2 then
      v_type := 'protest';
    elsif s.public_satisfaction > 42 and s.gov_status in ('protest', 'riot') and s.stability > 45 then
      s.gov_status := 'stable';
    end if;
  end if;

  -- نوشتن وضعیت روز
  update public.sim_country_state set
    population = s.population,
    net_migration = v_net_mig,
    gdp = s.gdp,
    budget = s.budget,
    debt = s.debt,
    inflation = s.inflation,
    unemployment = s.unemployment,
    public_satisfaction = s.public_satisfaction,
    approval = s.approval,
    stability = s.stability,
    food_security = s.food_security,
    energy_security = s.energy_security,
    exchange_rate = s.exchange_rate,
    housing_index = s.housing_index,
    stock_index = s.stock_index,
    healthcare_index = s.healthcare_index,
    education_index = s.education_index,
    infrastructure_index = s.infrastructure_index,
    military_index = s.military_index,
    gov_status = s.gov_status,
    last_tick_at = s.last_tick_at + interval '1 day',
    updated_at = now()
  where country_id = p_country;

  if v_type is not null then
    v_sev := case when v_type = 'protest' then 'minor' when v_type = 'government_collapse' then 'severe' else 'moderate' end;
    v_id := public.sim_create_event(p_country, v_type, v_sev, 'auto');
    if v_id is not null then v_events := v_events + 1; end if;
    v_type := null;
  end if;

  -- رویدادهای تصادفی متناسب با وضعیت کشور (حداکثر ۲ رویداد در روز)
  if v_events < 2 then
    v_roll := random();
    if v_roll < 0.018 then
      v_sev := case when random() < 0.12 then 'catastrophic' when random() < 0.35 then 'severe' when random() < 0.55 then 'minor' else 'moderate' end;
      if v_infra_idx < 35 and random() < 0.45 then
        v_type := 'flood';
      elsif s.food_security < 55 and random() < 0.35 then
        v_type := 'drought';
      elsif v_energycrisis > 0 and random() < 0.35 then
        v_type := 'fire';
      else
        v_type := (array['earthquake','flood','drought','fire'])[1 + floor(random() * 4)::int];
      end if;
    elsif v_roll < 0.032 then
      if (s.inflation > 16 or coalesce(s.debt, 0) > v_gdp * 0.9) and random() < 0.75 then
        v_type := 'economic_crisis';
        v_sev := case when s.inflation > 40 or coalesce(s.debt, 0) > v_gdp * 1.8 then 'severe' else 'moderate' end;
      elsif s.energy_security < 45 and random() < 0.6 then
        v_type := 'energy_crisis'; v_sev := 'moderate';
      elsif s.food_security < 45 and random() < 0.6 then
        v_type := 'famine'; v_sev := 'severe';
      elsif random() < 0.4 then
        v_type := 'economic_boom'; v_sev := 'minor';
      end if;
    elsif v_roll < 0.04 then
      v_type := (array['economic_boom','tech_breakthrough','tourist_boom'])[1 + floor(random() * 3)::int];
      v_sev := 'minor';
    end if;
    if v_type is not null then
      v_id := public.sim_create_event(p_country, v_type, coalesce(v_sev, 'moderate'), 'auto');
      if v_id is not null then v_events := v_events + 1; end if;
    end if;
  end if;

  return v_events;
end $$;

-- ─────────────────────────────────────────────────────────────────
--  ۴) توابع بازیکن — تیک، مالیات، بودجه، ساخت‌وساز
-- ─────────────────────────────────────────────────────────────────

-- اجرای تیک تنبل: هر بار که بازیکن وارد می‌شود، روزهای سپری‌شده محاسبه می‌شوند
create or replace function public.sim_tick(p_country uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_country uuid;
  v_is_admin boolean := false;
  v_state public.sim_country_state%rowtype;
  v_days int := 0;
  v_loops int := 0;
  v_events jsonb := '[]'::jsonb;
  v_since timestamptz := now();
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  begin v_is_admin := public.nx_is_admin(); exception when others then v_is_admin := false; end;

  v_country := coalesce(p_country, public.sim_my_country_id());
  if v_country is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;
  if not v_is_admin and v_country <> public.sim_my_country_id() then
    return jsonb_build_object('ok', false, 'error', 'دسترسی ندارید');
  end if;
  if not v_is_admin and not public.sim_season_allows() then
    return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست');
  end if;

  v_state := public.sim_ensure_state(v_country);
  if v_state is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;

  while v_loops < 30 and coalesce(v_state.last_tick_at, now()) + interval '1 day' <= now() loop
    perform public.sim_step_day(v_country);
    v_loops := v_loops + 1;
    select * into v_state from public.sim_country_state where country_id = v_country;
  end loop;
  v_days := v_loops;

  -- اگر بیش از ۳۰ روز غیبت بوده، ساعت را به حال بیاور تا تیک بعدی دوباره انبوه نشود
  if v_days >= 30 and coalesce(v_state.last_tick_at, now()) + interval '1 day' <= now() then
    update public.sim_country_state set last_tick_at = now(), updated_at = now() where country_id = v_country;
  end if;

  -- رویدادهایی که در همین تراکنش (در جریان تیک) ایجاد شده‌اند
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'event_type', e.event_type, 'severity', e.severity, 'title', e.title,
    'description', e.description, 'casualties', e.casualties, 'economic_loss', e.economic_loss,
    'created_at', e.created_at, 'effects', e.effects
  ) order by e.created_at desc), '[]'::jsonb) into v_events
  from public.sim_events e
  where e.country_id = v_country and e.created_at >= v_since;

  select * into v_state from public.sim_country_state where country_id = v_country;
  return jsonb_build_object(
    'ok', true,
    'days', v_days,
    'state', to_jsonb(v_state),
    'events', coalesce(v_events, '[]'::jsonb)
  );
end $$;

-- تغییر سیاست‌های مالی/اقتصادی و مشخصات دولت
create or replace function public.sim_set_policy(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country uuid := public.sim_my_country_id();
  s public.sim_country_state%rowtype;
  v_tax numeric; v_sh numeric; v_se numeric; v_si numeric; v_sm numeric;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if not public.sim_season_allows() then return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست'); end if;
  if v_country is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then return jsonb_build_object('ok', false, 'error', 'درخواست نامعتبر'); end if;

  perform public.sim_ensure_state(v_country);
  select * into s from public.sim_country_state where country_id = v_country for update;

  v_tax := coalesce((p_patch->>'tax_rate')::numeric, s.tax_rate);
  v_sh := coalesce((p_patch->>'spend_health')::numeric, s.spend_health);
  v_se := coalesce((p_patch->>'spend_education')::numeric, s.spend_education);
  v_si := coalesce((p_patch->>'spend_infra')::numeric, s.spend_infra);
  v_sm := coalesce((p_patch->>'spend_military')::numeric, s.spend_military);

  if v_tax < 0 or v_tax > 60 then return jsonb_build_object('ok', false, 'error', 'نرخ مالیات باید بین ۰ تا ۶۰ درصد باشد'); end if;
  if v_sh < 0 or v_sh > 30 or v_se < 0 or v_se > 30 or v_si < 0 or v_si > 30 or v_sm < 0 or v_sm > 30 then
    return jsonb_build_object('ok', false, 'error', 'هر هزینهٔ بخش باید بین ۰ تا ۳۰ درصد باشد');
  end if;
  if (v_sh + v_se + v_si + v_sm) > 70 then
    return jsonb_build_object('ok', false, 'error', 'مجموع هزینه‌های بخش‌ها نمی‌تواند از ۷۰ درصد بیشتر باشد');
  end if;

  update public.sim_country_state set
    tax_rate = v_tax,
    spend_health = v_sh,
    spend_education = v_se,
    spend_infra = v_si,
    spend_military = v_sm,
    leader_name = coalesce(nullif(btrim(p_patch->>'leader_name'), ''), leader_name),
    leader_title = coalesce(nullif(btrim(p_patch->>'leader_title'), ''), leader_title),
    party = coalesce(nullif(btrim(p_patch->>'party'), ''), party),
    ideology = coalesce(nullif(btrim(p_patch->>'ideology'), ''), ideology),
    updated_at = now()
  where country_id = v_country;

  perform public.sim_refresh_indices(v_country);
  perform public.sim_log(v_country, 'policy_update', jsonb_build_object('tax_rate', v_tax, 'spend_health', v_sh, 'spend_education', v_se, 'spend_infra', v_si, 'spend_military', v_sm));
  select * into s from public.sim_country_state where country_id = v_country;
  return jsonb_build_object('ok', true, 'state', to_jsonb(s));
end $$;

-- دریافت مالیات (تیک + محاسبهٔ درآمد روزانه؛ هر ۲۴ ساعت یک‌بار پیام موفقیت)
create or replace function public.sim_collect_taxes()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country uuid := public.sim_my_country_id();
  v_uid uuid := auth.uid();
  v_tick jsonb;
  s public.sim_country_state%rowtype;
  v_ready boolean;
  v_daily bigint;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if not public.sim_season_allows() then return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست'); end if;
  if v_country is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;

  v_tick := public.sim_tick(v_country);
  if coalesce((v_tick->>'ok')::boolean, false) is not true then return v_tick; end if;

  select * into s from public.sim_country_state where country_id = v_country;
  v_ready := s.last_tax_at is null or s.last_tax_at <= now() - interval '24 hours';
  v_daily := round(greatest(500, s.gdp) * (s.tax_rate / 100.0) * 0.32 * (0.75 + s.public_satisfaction / 400.0))::bigint;
  if v_ready then
    update public.sim_country_state set last_tax_at = now(), updated_at = now() where country_id = v_country;
    perform public.sim_log(v_country, 'collect_taxes', jsonb_build_object('daily_estimate', v_daily));
    return jsonb_build_object('ok', true, 'amount', v_daily, 'collected', true, 'tick', v_tick, 'state', to_jsonb(s));
  end if;
  perform public.sim_log(v_country, 'collect_taxes', jsonb_build_object('daily_estimate', v_daily, 'already_collected', true));
  return jsonb_build_object('ok', true, 'amount', 0, 'collected', false, 'daily_estimate', v_daily, 'tick', v_tick, 'state', to_jsonb(s));
end $$;

-- انتقال دلار جنگ (WD) از کیف پول بازیکن به بودجهٔ دولت
create or replace function public.sim_fund_budget(p_amount bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country uuid := public.sim_my_country_id();
  v_uid uuid := auth.uid();
  v_amt bigint := coalesce(p_amount, 0);
  v_wd bigint;
  s public.sim_country_state%rowtype;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if not public.sim_season_allows() then return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست'); end if;
  if v_country is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;
  if v_amt < 10 or v_amt > 1000000 then return jsonb_build_object('ok', false, 'error', 'مبلغ باید بین ۱۰ تا ۱٬۰۰۰٬۰۰۰ دلار جنگ باشد'); end if;

  perform public.sim_ensure_state(v_country);
  select war_dollars into v_wd from public.profiles where id = v_uid for update;
  if coalesce(v_wd, 0) < v_amt then return jsonb_build_object('ok', false, 'error', 'دلار جنگ کافی نداری'); end if;

  update public.profiles set war_dollars = war_dollars - v_amt where id = v_uid;
  update public.sim_country_state set budget = budget + v_amt, updated_at = now() where country_id = v_country;
  perform public.sim_log(v_country, 'fund_budget', jsonb_build_object('amount', v_amt));
  select * into s from public.sim_country_state where country_id = v_country;
  return jsonb_build_object('ok', true, 'added', v_amt, 'state', to_jsonb(s));
end $$;

-- هزینهٔ پایهٔ ساخت هر نوع تأسیسات
create or replace function public.sim_build_cost(p_kind text)
returns bigint
language sql
immutable
as $$
  select case p_kind
    when 'factory' then 1200::bigint
    when 'hospital' then 1800::bigint
    when 'power_plant' then 2200::bigint
    when 'infrastructure' then 1500::bigint
    when 'farm' then 900::bigint
    when 'housing' then 1000::bigint
    when 'school' then 1100::bigint
    else 0::bigint
  end;
$$;

-- ساخت تأسیسات جدید (کسر از بودجه؛ در صورت کمبود، بدهی)
create or replace function public.sim_build(p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country uuid := public.sim_my_country_id();
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_cost bigint;
  v_build public.sim_buildings%rowtype;
  s public.sim_country_state%rowtype;
  v_from_budget bigint;
  v_borrow bigint;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if not public.sim_season_allows() then return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست'); end if;
  if v_country is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;
  v_cost := public.sim_build_cost(v_kind);
  if v_cost <= 0 then return jsonb_build_object('ok', false, 'error', 'نوع تأسیسات نامعتبر است'); end if;

  perform public.sim_ensure_state(v_country);
  select * into s from public.sim_country_state where country_id = v_country for update;
  select * into v_build from public.sim_buildings where country_id = v_country and kind = v_kind;
  if found then
    return jsonb_build_object('ok', false, 'error', 'این تأسیسات قبلاً ساخته شده — آن را ارتقا بده');
  end if;

  v_from_budget := least(s.budget, v_cost);
  v_borrow := v_cost - v_from_budget;

  update public.sim_country_state
     set budget = budget - v_from_budget,
         debt = debt + v_borrow,
         updated_at = now()
   where country_id = v_country;

  insert into public.sim_buildings (country_id, kind, level, condition)
  values (v_country, v_kind, 1, 100);

  perform public.sim_refresh_indices(v_country);
  perform public.sim_log(v_country, 'build', jsonb_build_object('kind', v_kind, 'cost', v_cost, 'borrowed', v_borrow));
  select * into s from public.sim_country_state where country_id = v_country;
  return jsonb_build_object('ok', true, 'kind', v_kind, 'cost', v_cost, 'borrowed', v_borrow, 'state', to_jsonb(s));
end $$;

-- ارتقای تأسیسات موجود (حداکثر سطح ۱۰)
create or replace function public.sim_upgrade_building(p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country uuid := public.sim_my_country_id();
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_build public.sim_buildings%rowtype;
  v_base bigint; v_cost bigint; v_from_budget bigint; v_borrow bigint;
  s public.sim_country_state%rowtype;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if not public.sim_season_allows() then return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست'); end if;
  if v_country is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;
  v_base := public.sim_build_cost(v_kind);
  if v_base <= 0 then return jsonb_build_object('ok', false, 'error', 'نوع تأسیسات نامعتبر است'); end if;

  perform public.sim_ensure_state(v_country);
  select * into s from public.sim_country_state where country_id = v_country for update;
  select * into v_build from public.sim_buildings where country_id = v_country and kind = v_kind for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'اول این تأسیسات را بساز'); end if;
  if v_build.level >= 10 then return jsonb_build_object('ok', false, 'error', 'این تأسیسات در حداکثر سطح است'); end if;

  v_cost := round(v_base * v_build.level * 1.35)::bigint;
  v_from_budget := least(s.budget, v_cost);
  v_borrow := v_cost - v_from_budget;

  update public.sim_country_state
     set budget = budget - v_from_budget, debt = debt + v_borrow, updated_at = now()
   where country_id = v_country;
  update public.sim_buildings
     set level = level + 1, condition = least(100, condition + 8), last_upgraded_at = now()
   where id = v_build.id;

  perform public.sim_refresh_indices(v_country);
  perform public.sim_log(v_country, 'upgrade_building', jsonb_build_object('kind', v_kind, 'level', v_build.level + 1, 'cost', v_cost, 'borrowed', v_borrow));
  select * into s from public.sim_country_state where country_id = v_country;
  return jsonb_build_object('ok', true, 'kind', v_kind, 'level', v_build.level + 1, 'cost', v_cost, 'borrowed', v_borrow, 'state', to_jsonb(s));
end $$;

-- سخنرانی رهبر کشور: هر ۱۲ ساعت یک‌بار، اثر مثبت کوتاه‌مدت روی رضایت و محبوبیت
create or replace function public.sim_hold_speech(p_topic text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country uuid := public.sim_my_country_id();
  s public.sim_country_state%rowtype;
  v_topic text := left(coalesce(nullif(btrim(p_topic), ''), 'برنامهٔ ملی دولت'), 120);
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if not public.sim_season_allows() then return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست'); end if;
  if v_country is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;
  perform public.sim_ensure_state(v_country);
  select * into s from public.sim_country_state where country_id = v_country for update;
  if s.last_speech_at is not null and s.last_speech_at > now() - interval '12 hours' then
    return jsonb_build_object('ok', false, 'error', 'تا سخنرانی بعدی باید صبر کنی');
  end if;
  update public.sim_country_state set
    public_satisfaction = least(100, public_satisfaction + 3),
    approval = least(100, approval + 4),
    stability = least(100, stability + 2),
    last_speech_at = now(),
    updated_at = now()
  where country_id = v_country;
  perform public.sim_log(v_country, 'speech', jsonb_build_object('topic', v_topic));
  select * into s from public.sim_country_state where country_id = v_country;
  return jsonb_build_object('ok', true, 'topic', v_topic, 'state', to_jsonb(s));
end $$;

-- ─────────────────────────────────────────────────────────────────
--  ۵) سیاست — انتخابات، رأی‌گیری، تغییر دولت
-- ─────────────────────────────────────────────────────────────────
create or replace function public.sim_election_candidates(p_country uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.sim_country_state%rowtype;
  v_names text[] := array['احمد رضایی','مریم موسوی','علی کریمی','سارا احمدی','حسین نوری','زهرا صادقی'];
  v_parties text[] := array['حزب توسعه و آبادانی','جبههٔ عدالت اجتماعی','ائتلاف آزادی و بازار','جنبش اصلاحات ملی','حزب کار و تولید','جریان استقلال'];
  v_ideologies text[] := array['اصلاح‌طلب','سوسیال‌دموکرات','لیبرال اقتصادی','محافظه‌کار','ملی‌گرا','میانه‌رو'];
  v_platforms text[] := array[
    'کاهش تورم و افزایش یارانهٔ سلامت و آموزش',
    'ایجاد شغل، حمایت از کارگران و گسترش تأمین اجتماعی',
    'کاهش مالیات، جذب سرمایه و رونق بازار آزاد',
    'تقویت امنیت ملی، سنت‌ها و نظم عمومی',
    'خودکفایی صنعتی، توسعهٔ زیرساخت و انرژی',
    'مبارزه با فساد و اصلاح ساختار دولت'
  ];
  v_out jsonb := '[]'::jsonb;
  i int;
  v_idx int;
  v_used int[] := array[]::int[];
  v_leader_first text;
begin
  select * into s from public.sim_country_state where country_id = p_country;
  v_leader_first := coalesce(s.leader_name, 'رهبر ملی');
  for i in 1..4 loop
    v_idx := 1 + floor(random() * array_length(v_names, 1))::int;
    while v_idx = any(v_used) loop
      v_idx := 1 + floor(random() * array_length(v_names, 1))::int;
    end loop;
    v_used := array_append(v_used, v_idx);
    if i = 1 and s.leader_name is not null then
      -- نامزد حزب حاکم: رهبر فعلی با اولویت، یا نام جدید در صورت فروپاشی
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'id', 'c' || i,
        'name', case when s.collapsed then v_names[v_idx] else v_leader_first end,
        'party', coalesce(nullif(s.party, ''), 'حزب حاکم'),
        'ideology', coalesce(nullif(s.ideology, ''), 'میانه‌رو'),
        'platform', 'ادامهٔ برنامه‌های دولت فعلی و ثبات اقتصادی',
        'incumbent', true
      ));
    else
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'id', 'c' || i,
        'name', v_names[v_idx],
        'party', v_parties[v_idx],
        'ideology', v_ideologies[v_idx],
        'platform', v_platforms[v_idx],
        'incumbent', false
      ));
    end if;
  end loop;
  return v_out;
end $$;

create or replace function public.sim_election_start()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country uuid := public.sim_my_country_id();
  s public.sim_country_state%rowtype;
  v_active int;
  v_last timestamptz;
  v_candidates jsonb;
  v_id uuid;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if not public.sim_season_allows() then return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست'); end if;
  if v_country is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;

  perform public.sim_ensure_state(v_country);
  select * into s from public.sim_country_state where country_id = v_country for update;

  select count(*) into v_active from public.sim_elections where country_id = v_country and status = 'voting';
  if v_active > 0 then return jsonb_build_object('ok', false, 'error', 'یک انتخابات در حال برگزاری است'); end if;

  select max(finished_at) into v_last from public.sim_elections where country_id = v_country and status = 'finished';
  if not s.collapsed and v_last is not null and v_last > now() - interval '7 days' then
    return jsonb_build_object('ok', false, 'error', 'تا انتخابات بعدی باید حداقل ۷ روز صبر کنی');
  end if;

  v_candidates := public.sim_election_candidates(v_country);
  insert into public.sim_elections (country_id, status, candidates, started_at, ends_at, created_by)
  values (v_country, 'voting', v_candidates, now(), now() + interval '24 hours', auth.uid())
  returning id into v_id;

  perform public.sim_log(v_country, 'election_start', jsonb_build_object('election_id', v_id));
  return jsonb_build_object('ok', true, 'id', v_id, 'election_id', v_id, 'candidates', v_candidates, 'ends_at', now() + interval '24 hours');
end $$;

create or replace function public.sim_election_vote(p_election uuid, p_candidate text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country uuid := public.sim_my_country_id();
  e public.sim_elections%rowtype;
  v_candidate_id text := btrim(coalesce(p_candidate, ''));
  v_found boolean := false;
  v_total int;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if not public.sim_season_allows() then return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست'); end if;
  if v_country is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;
  select * into e from public.sim_elections where id = p_election for update;
  if not found or e.country_id <> v_country then return jsonb_build_object('ok', false, 'error', 'انتخابات پیدا نشد'); end if;
  if e.status <> 'voting' then return jsonb_build_object('ok', false, 'error', 'این انتخابات به پایان رسیده است'); end if;
  if e.ends_at <= now() then return jsonb_build_object('ok', false, 'error', 'زمان رأی‌گیری تمام شده است'); end if;

  select exists (
    select 1 from jsonb_array_elements(e.candidates) c where c->>'id' = v_candidate_id
  ) into v_found;
  if not v_found then return jsonb_build_object('ok', false, 'error', 'نامزد نامعتبر است'); end if;

  insert into public.sim_election_votes (election_id, country_id, voter_id, candidate_id)
  values (p_election, v_country, auth.uid(), v_candidate_id)
  on conflict (election_id, country_id) do update
    set candidate_id = excluded.candidate_id, voter_id = excluded.voter_id, created_at = now();

  select count(*) into v_total from public.sim_election_votes where election_id = p_election;
  update public.sim_elections set total_votes = v_total where id = p_election;
  perform public.sim_log(v_country, 'election_vote', jsonb_build_object('election_id', p_election, 'candidate', v_candidate_id));
  return jsonb_build_object('ok', true, 'candidate', v_candidate_id, 'total_votes', v_total);
end $$;

create or replace function public.sim_election_close(p_election uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_country uuid := public.sim_my_country_id();
  v_is_admin boolean := false;
  e public.sim_elections%rowtype;
  s public.sim_country_state%rowtype;
  v_win record;
  v_old_leader text;
  v_event uuid;
  v_changed boolean := false;
  v_votes int;
  v_title text;
  v_desc text;
  v_news uuid;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  begin v_is_admin := public.nx_is_admin(); exception when others then v_is_admin := false; end;
  select * into e from public.sim_elections where id = p_election for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'انتخابات پیدا نشد'); end if;
  if not v_is_admin and e.country_id <> coalesce(v_country, '00000000-0000-0000-0000-000000000000'::uuid) then
    return jsonb_build_object('ok', false, 'error', 'دسترسی ندارید');
  end if;
  if e.status <> 'voting' then return jsonb_build_object('ok', false, 'error', 'این انتخابات قبلاً بسته شده است'); end if;

  select count(*) into v_votes from public.sim_election_votes where election_id = p_election;
  if v_votes = 0 then return jsonb_build_object('ok', false, 'error', 'هنوز رأیی ثبت نشده است'); end if;
  if not v_is_admin and e.ends_at > now() and not (v_votes >= 1 and e.started_at <= now() - interval '10 minutes') then
    return jsonb_build_object('ok', false, 'error', 'زمان رأی‌گیری هنوز تمام نشده است');
  end if;

  perform public.sim_ensure_state(e.country_id);
  select * into s from public.sim_country_state where country_id = e.country_id for update;

  -- ترکیب رأی بازیکن با رأی‌های شبیه‌سازی‌شدهٔ افکار عمومی (بر اساس رضایت عمومی)
  with cand as (
    select
      c->>'id' as id,
      c->>'name' as name,
      c->>'party' as party,
      c->>'ideology' as ideology,
      coalesce((c->>'incumbent')::boolean, false) as incumbent,
      (select count(*) from public.sim_election_votes v
        where v.election_id = p_election and v.candidate_id = c->>'id')::int as player_votes
    from public.sim_elections e2
    cross join lateral jsonb_array_elements(e2.candidates) c
    where e2.id = p_election
  ),
  weighted as (
    select cand.*,
      case
        when incumbent then greatest(0, round(360 * greatest(0, least(100, s.public_satisfaction)) / 100.0))::int
        else greatest(0, round(
          ((1000 - greatest(0, round(360 * greatest(0, least(100, s.public_satisfaction)) / 100.0))) / 3.0)
          * (1 + (random() - 0.5) * 0.16)
        ))::int
      end
      + player_votes * 120 as score
    from cand
  )
  select id, name, party, ideology, player_votes as votes, score
    into v_win
  from weighted
  order by score desc, incumbent desc
  limit 1;

  if v_win is null or v_win.id is null then return jsonb_build_object('ok', false, 'error', 'نامزدی یافت نشد'); end if;

  v_old_leader := s.leader_name;
  v_changed := coalesce(v_old_leader, '') <> coalesce(v_win.name, '');

  update public.sim_country_state set
    leader_name = v_win.name,
    leader_title = 'رئیس‌جمهور',
    party = coalesce(v_win.party, 'مستقل'),
    ideology = coalesce(v_win.ideology, 'میانه‌رو'),
    government_type = 'جمهوری',
    next_election_at = now() + interval '30 days',
    updated_at = now()
  where country_id = e.country_id;

  v_title := 'انتخابات ریاست‌جمهوری برگزار شد';
  v_desc := v_win.name || ' از ' || coalesce(v_win.party, 'حزب مستقل') || ' با ' || public.sim_fa(v_win.votes) || ' رأی برندهٔ انتخابات شد.';
  v_event := public.sim_create_event(e.country_id, 'election_result', 'minor', 'election', v_title, v_desc);
  if v_event is not null then
    update public.sim_events set effects = coalesce(effects, '{}'::jsonb) || jsonb_build_object(
      'winner', v_win.name, 'winner_id', v_win.id, 'party', v_win.party,
      'old_leader', v_old_leader, 'votes', v_win.votes, 'changed', v_changed,
      'public_satisfaction', s.public_satisfaction, 'score', v_win.score
    ) where id = v_event;
  end if;

  update public.sim_elections set
    status = 'finished', winner_id = v_win.id, winner_name = v_win.name,
    total_votes = v_votes, finished_at = now()
  where id = p_election;

  select id into v_news from public.sim_news where meta->>'event_id' = v_event::text limit 1;
  perform public.sim_log(e.country_id, 'election_close', jsonb_build_object('election_id', p_election, 'winner', v_win.name, 'changed', v_changed));
  return jsonb_build_object(
    'ok', true, 'winner', v_win.name, 'winner_id', v_win.id, 'party', v_win.party,
    'votes', v_win.votes, 'changed', v_changed, 'event_id', v_event, 'news_id', v_news
  );
end $$;

-- ─────────────────────────────────────────────────────────────────
--  ۶) دیپلماسی نوین — پیمان صلح/تجارت/اتحاد/عدم‌تجاوز بین کشورها
-- ─────────────────────────────────────────────────────────────────
create or replace function public.sim_propose_treaty(p_kind text, p_target uuid, p_terms jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country uuid := public.sim_my_country_id();
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_id uuid;
  v_target_name text;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if not public.sim_season_allows() then return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست'); end if;
  if v_country is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;
  if v_kind not in ('peace','trade','alliance','non_aggression') then
    return jsonb_build_object('ok', false, 'error', 'نوع پیمان نامعتبر است');
  end if;
  if p_target is null or p_target = v_country then
    return jsonb_build_object('ok', false, 'error', 'کشور مقصد را درست انتخاب کن');
  end if;
  select name_fa into v_target_name from public.player_countries where id = p_target;
  if v_target_name is null then return jsonb_build_object('ok', false, 'error', 'کشور مقصد پیدا نشد'); end if;

  if exists (
    select 1 from public.sim_treaties
    where kind = v_kind and status in ('pending','active')
      and ((proposer_country = v_country and target_country = p_target) or (proposer_country = p_target and target_country = v_country))
  ) then
    return jsonb_build_object('ok', false, 'error', 'برای این نوع پیمان از قبل درخواست یا پیمان فعالی وجود دارد');
  end if;

  insert into public.sim_treaties (kind, proposer_country, target_country, status, terms, created_by)
  values (v_kind, v_country, p_target, 'pending', coalesce(p_terms, '{}'::jsonb), auth.uid())
  returning id into v_id;

  perform public.sim_log(v_country, 'treaty_propose', jsonb_build_object('treaty_id', v_id, 'kind', v_kind, 'target', p_target));
  return jsonb_build_object('ok', true, 'id', v_id, 'treaty_id', v_id, 'kind', v_kind, 'target', p_target, 'status', 'pending');
end $$;

create or replace function public.sim_respond_treaty(p_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country uuid := public.sim_my_country_id();
  t public.sim_treaties%rowtype;
  v_status text;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if not public.sim_season_allows() then return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست'); end if;
  if v_country is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;
  select * into t from public.sim_treaties where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'پیمان پیدا نشد'); end if;
  if t.target_country <> v_country then return jsonb_build_object('ok', false, 'error', 'فقط کشور مقصد می‌تواند پاسخ دهد'); end if;
  if t.status <> 'pending' then return jsonb_build_object('ok', false, 'error', 'این درخواست قبلاً پاسخ داده شده است'); end if;

  if coalesce(p_accept, false) then
    v_status := 'active';
    update public.sim_treaties set status = 'active', accepted_at = now() where id = p_id;
    insert into public.sim_news (title, body, category, country_id, source, is_breaking, meta)
    select
      '🤝 پیمان ' || case t.kind when 'peace' then 'صلح' when 'trade' then 'تجارت' when 'alliance' then 'اتحاد' else 'عدم‌تجاوز' end || ' امضا شد',
      coalesce(pc.name_fa, 'کشور') || ' و ' || coalesce(tc.name_fa, 'کشور') || ' پیمان ' ||
        case t.kind when 'peace' then 'صلح' when 'trade' then 'تجارت' when 'alliance' then 'اتحاد' else 'عدم‌تجاوز' end ||
        ' را امضا کردند. از این پس منافع دو ملت بیش از پیش به هم گره خورده است.',
      'diplomacy', tc.id, 'auto', true,
      jsonb_build_object('treaty_id', p_id, 'kind', t.kind)
    from public.player_countries pc, public.player_countries tc
    where pc.id = t.proposer_country and tc.id = t.target_country;

    perform public.sim_log(v_country, 'treaty_accept', jsonb_build_object('treaty_id', p_id, 'kind', t.kind));
  else
    v_status := 'rejected';
    update public.sim_treaties set status = 'rejected' where id = p_id;
    perform public.sim_log(v_country, 'treaty_reject', jsonb_build_object('treaty_id', p_id, 'kind', t.kind));
  end if;

  return jsonb_build_object('ok', true, 'id', p_id, 'treaty_id', p_id, 'status', v_status, 'kind', t.kind,
    'proposer_country', t.proposer_country, 'target_country', t.target_country);
end $$;

create or replace function public.sim_cancel_treaty(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country uuid := public.sim_my_country_id();
  v_is_admin boolean := false;
  t public.sim_treaties%rowtype;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  begin v_is_admin := public.nx_is_admin(); exception when others then v_is_admin := false; end;
  select * into t from public.sim_treaties where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'پیمان پیدا نشد'); end if;
  if not v_is_admin and coalesce(v_country, '00000000-0000-0000-0000-000000000000'::uuid) not in (t.proposer_country, t.target_country) then
    return jsonb_build_object('ok', false, 'error', 'دسترسی ندارید');
  end if;
  if t.status not in ('pending','active') then return jsonb_build_object('ok', false, 'error', 'این پیمان دیگر فعال نیست'); end if;
  update public.sim_treaties set status = 'cancelled' where id = p_id;
  if v_country is not null then
    perform public.sim_log(v_country, 'treaty_cancel', jsonb_build_object('treaty_id', p_id));
  end if;
  return jsonb_build_object('ok', true, 'id', p_id, 'treaty_id', p_id, 'status', 'cancelled', 'kind', t.kind);
end $$;

-- ─────────────────────────────────────────────────────────────────
--  ۷) سازمان ملل نوین — قطعنامه‌ها، تحریم، کمک مالی، دبیرکل (AI)
-- ─────────────────────────────────────────────────────────────────
create or replace function public.sim_un_propose(
  p_type text,
  p_target uuid,
  p_title text default null,
  p_descr text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country uuid := public.sim_my_country_id();
  v_type text := lower(btrim(coalesce(p_type, '')));
  v_id uuid;
  v_title text;
  v_default text;
  v_target_name text;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if not public.sim_season_allows() then return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست'); end if;
  if v_country is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;
  if v_type not in ('aid','sanction','ceasefire','condemn','recognition','peacekeeping') then
    return jsonb_build_object('ok', false, 'error', 'نوع قطعنامه نامعتبر است');
  end if;
  if p_target is null then return jsonb_build_object('ok', false, 'error', 'کشور هدف را انتخاب کن'); end if;
  select name_fa into v_target_name from public.player_countries where id = p_target;
  if v_target_name is null then return jsonb_build_object('ok', false, 'error', 'کشور هدف پیدا نشد'); end if;
  if v_type <> 'aid' and p_target = v_country then
    return jsonb_build_object('ok', false, 'error', 'نمی‌توانی علیه کشور خودت قطعنامه بدهی');
  end if;
  if exists (
    select 1 from public.sim_un_motions
    where status = 'voting' and type = v_type and target_country = p_target and proposer_country = v_country
  ) then
    return jsonb_build_object('ok', false, 'error', 'برای این موضوع از قبل قطعنامهٔ در حال رأی‌گیری وجود دارد');
  end if;
  if (select count(*) from public.sim_un_motions where status = 'voting' and proposer_country = v_country) >= 3 then
    return jsonb_build_object('ok', false, 'error', 'حداکثر ۳ قطعنامهٔ در حال رأی‌گیری هم‌زمان می‌توانی داشته باشی');
  end if;

  v_default := case v_type
    when 'aid' then 'کمک مالی اضطراری به ' || v_target_name
    when 'sanction' then 'تحریم اقتصادی ' || v_target_name
    when 'ceasefire' then 'آتش‌بس فوری برای ' || v_target_name
    when 'condemn' then 'محکومیت رسمی ' || v_target_name
    when 'recognition' then 'به‌رسمیت شناختن دولت ' || v_target_name
    else 'استقرار نیروهای حافظ صلح در ' || v_target_name
  end;
  v_title := left(coalesce(nullif(btrim(p_title), ''), v_default), 160);

  insert into public.sim_un_motions (type, target_country, proposer_country, title, descr, status, created_by, ends_at)
  values (v_type, p_target, v_country, v_title, left(coalesce(p_descr, ''), 600), 'voting', auth.uid(), now() + interval '24 hours')
  returning id into v_id;

  -- رأی موافق خود پیشنهاددهنده به‌صورت خودکار ثبت می‌شود
  insert into public.sim_un_votes (motion_id, country_id, voter_id, vote)
  values (v_id, v_country, auth.uid(), 'for')
  on conflict (motion_id, country_id) do nothing;
  update public.sim_un_motions
     set votes_for = (select count(*) from public.sim_un_votes where motion_id = v_id and vote = 'for'),
         votes_against = (select count(*) from public.sim_un_votes where motion_id = v_id and vote = 'against')
   where id = v_id;

  perform public.sim_log(v_country, 'un_propose', jsonb_build_object('motion_id', v_id, 'type', v_type, 'target', p_target));
  return jsonb_build_object('ok', true, 'id', v_id, 'motion_id', v_id, 'type', v_type, 'target_country', p_target, 'status', 'voting');
end $$;

-- میان‌بر درخواست کمک مالی: یک قطعنامهٔ aid به نفع کشور خودت می‌سازد
create or replace function public.sim_request_aid(p_amount bigint default 500, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country uuid := public.sim_my_country_id();
  v_res jsonb;
  v_amt bigint := greatest(100, least(coalesce(p_amount, 500), 100000));
begin
  if v_country is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;
  v_res := public.sim_un_propose(
    'aid', v_country,
    'درخواست کمک مالی اضطراری ' || public.sim_fa(v_amt) || ' دلاری',
    'درخواست کمک ' || public.sim_fa(v_amt) || ' دلار جنگ: ' || left(coalesce(nullif(btrim(p_reason), ''), 'بازسازی و رفع بحران اقتصادی'), 400)
  );
  if coalesce((v_res->>'ok')::boolean, false) then
    update public.sim_un_motions
       set effects = coalesce(effects, '{}'::jsonb) || jsonb_build_object('requested_amount', v_amt)
     where id = (v_res->>'id')::uuid;
    v_res := v_res || jsonb_build_object('requested_amount', v_amt);
  end if;
  return v_res;
end $$;

create or replace function public.sim_un_vote(p_motion uuid, p_vote text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country uuid := public.sim_my_country_id();
  m public.sim_un_motions%rowtype;
  v_vote text := lower(btrim(coalesce(p_vote, '')));
  v_for int; v_against int;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if not public.sim_season_allows() then return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست'); end if;
  if v_country is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;
  if v_vote not in ('for','against') then return jsonb_build_object('ok', false, 'error', 'رأی نامعتبر است'); end if;
  select * into m from public.sim_un_motions where id = p_motion for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'قطعنامه پیدا نشد'); end if;
  if m.status <> 'voting' then return jsonb_build_object('ok', false, 'error', 'رأی‌گیری این قطعنامه بسته شده است'); end if;
  if m.ends_at <= now() then return jsonb_build_object('ok', false, 'error', 'زمان رأی‌گیری تمام شده است'); end if;

  insert into public.sim_un_votes (motion_id, country_id, voter_id, vote)
  values (p_motion, v_country, auth.uid(), v_vote)
  on conflict (motion_id, country_id) do update set vote = excluded.vote, voter_id = excluded.voter_id, created_at = now();

  select count(*) filter (where vote = 'for'), count(*) filter (where vote = 'against')
    into v_for, v_against from public.sim_un_votes where motion_id = p_motion;
  update public.sim_un_motions set votes_for = v_for, votes_against = v_against where id = p_motion;
  perform public.sim_log(v_country, 'un_vote', jsonb_build_object('motion_id', p_motion, 'vote', v_vote));
  return jsonb_build_object('ok', true, 'motion_id', p_motion, 'vote', v_vote, 'votes_for', v_for, 'votes_against', v_against);
end $$;

create or replace function public.sim_un_withdraw(p_motion uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_country uuid := public.sim_my_country_id();
  m public.sim_un_motions%rowtype;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if not public.sim_season_allows() then return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست'); end if;
  select * into m from public.sim_un_motions where id = p_motion for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'قطعنامه پیدا نشد'); end if;
  if m.proposer_country <> coalesce(v_country, '00000000-0000-0000-0000-000000000000'::uuid) then
    return jsonb_build_object('ok', false, 'error', 'فقط پیشنهاددهنده می‌تواند قطعنامه را پس بگیرد');
  end if;
  if m.status <> 'voting' then return jsonb_build_object('ok', false, 'error', 'این قطعنامه بسته شده است'); end if;
  update public.sim_un_motions set status = 'withdrawn' where id = p_motion;
  perform public.sim_log(v_country, 'un_withdraw', jsonb_build_object('motion_id', p_motion));
  return jsonb_build_object('ok', true, 'id', p_motion, 'status', 'withdrawn');
end $$;

-- بستن قطعنامه‌های منقضی و اجرای اثرات قطعنامه‌های تصویب‌شده
create or replace function public.sim_un_close_expired()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  m public.sim_un_motions%rowtype;
  v_passed boolean;
  v_effects jsonb;
  v_closed jsonb := '[]'::jsonb;
  v_title text;
  v_desc text;
  v_target_name text;
  v_news uuid;
  v_contrib bigint;
  v_count int;
  v_budget bigint;
  v_gdp bigint;
  v_share bigint;
  v_countries int;
  v_is_admin boolean := false;
  v_ids uuid[] := array[]::uuid[];
  r record;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  begin v_is_admin := public.nx_is_admin(); exception when others then v_is_admin := false; end;
  if not v_is_admin and not public.sim_season_allows() then
    return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست');
  end if;

  select count(*) into v_countries from public.player_countries;
  v_countries := greatest(1, coalesce(v_countries, 1));

  for m in
    select * from public.sim_un_motions where status = 'voting' and ends_at <= now() order by ends_at for update skip locked
  loop
    v_passed := m.votes_for >= least(2, v_countries) and m.votes_for > m.votes_against;
    select coalesce(name_fa, 'کشور') into v_target_name from public.player_countries where id = m.target_country;
    v_effects := jsonb_build_object('votes_for', m.votes_for, 'votes_against', m.votes_against);

    if v_passed then
      perform public.sim_ensure_state(m.target_country);
      select * into r from public.sim_country_state where country_id = m.target_country for update;
      v_budget := coalesce(r.budget, 0);
      v_gdp := greatest(500, coalesce(r.gdp, 1000));

      if m.type = 'aid' then
        declare
          v_requested bigint := greatest(100, least(coalesce((m.effects->>'requested_amount')::bigint, 500), 100000));
          v_fund bigint := 0;
        begin
          v_contrib := 0;
          for r in
            select v.country_id from public.sim_un_votes v
             where v.motion_id = m.id and v.vote = 'for' and v.country_id <> m.target_country
          loop
            select s.budget into v_budget from public.sim_country_state s where s.country_id = r.country_id for update;
            if found and v_budget is not null and v_budget > 0 then
              v_share := least(round(v_budget * 0.05)::bigint, 150::bigint);
              if v_share > 0 then
                update public.sim_country_state set budget = budget - v_share, updated_at = now() where country_id = r.country_id;
                v_contrib := v_contrib + v_share;
              end if;
            end if;
          end loop;
          -- صندوق اضطراری جهانی تا سقف مبلغ درخواستی، کمبود کمک کشورها را جبران می‌کند
          if v_contrib < v_requested then
            v_fund := least(v_requested - v_contrib, 100000);
            v_contrib := v_contrib + v_fund;
          end if;
          if v_contrib <= 0 then v_contrib := 100; v_fund := 100; end if;
          update public.sim_country_state set budget = budget + v_contrib, updated_at = now() where country_id = m.target_country;
          v_effects := v_effects || jsonb_build_object('aid_amount', v_contrib, 'requested_amount', v_requested, 'global_fund', v_fund);
        end;

      elsif m.type = 'sanction' then
        update public.sim_country_state set
          public_satisfaction = greatest(0, public_satisfaction - 8),
          approval = greatest(0, approval - 6),
          gdp = round(gdp * 0.96)::bigint,
          exchange_rate = least(50, exchange_rate * 1.06),
          inflation = least(150, inflation + 2),
          updated_at = now()
        where country_id = m.target_country;
        begin
          update public.player_countries
             set sanctions = jsonb_build_object(
               'until', now() + interval '24 hours',
               'sell_mult', 0.75, 'buy_mult', 1.15, 'tax_mult', 0.8,
               'collect_mult', 0.8, 'buy_cost_mult', 1.15, 'source', 'un', 'motion_id', m.id
             )
           where id = m.target_country;
        exception when others then
          null;
        end;
        v_effects := v_effects || jsonb_build_object('sanction_hours', 24);

      elsif m.type = 'ceasefire' then
        begin
          update public.war_matches
             set status = 'finished', finished_at = now(), public_result = coalesce(public_result, 'آتش‌بس شورای امنیت جهانی')
           where status not in ('finished','cancelled','canceled','invalid','rejected','void','expired')
             and (attacker_country = m.target_country or defender_country = m.target_country);
        exception when others then
          null;
        end;
        update public.sim_country_state set public_satisfaction = least(100, public_satisfaction + 3), updated_at = now() where country_id = m.target_country;
        v_effects := v_effects || jsonb_build_object('ceasefire', true);

      elsif m.type = 'condemn' then
        update public.sim_country_state set
          approval = greatest(0, approval - 10),
          public_satisfaction = greatest(0, public_satisfaction - 4),
          budget = greatest(0, budget - round(v_gdp * 0.02)::bigint),
          updated_at = now()
        where country_id = m.target_country;

      elsif m.type = 'recognition' then
        update public.sim_country_state set
          public_satisfaction = least(100, public_satisfaction + 6),
          approval = least(100, approval + 5),
          stability = least(100, stability + 5),
          updated_at = now()
        where country_id = m.target_country;

      elsif m.type = 'peacekeeping' then
        update public.sim_country_state set
          stability = least(100, stability + 15),
          public_satisfaction = least(100, public_satisfaction + 3),
          gov_status = case when gov_status = 'riot' then 'protest' else gov_status end,
          updated_at = now()
        where country_id = m.target_country;
      end if;

      update public.sim_un_motions set status = 'passed', passed_at = now(), effects = v_effects where id = m.id;

      v_title := 'قطعنامهٔ شورای امنیت تصویب شد: ' || m.title;
      v_desc := 'شورای امنیت جهانی با ' || public.sim_fa(m.votes_for) || ' رأی موافق در برابر ' || public.sim_fa(m.votes_against) || ' رأی مخالف، قطعنامهٔ «' || m.title || '» دربارهٔ ' || v_target_name || ' را تصویب کرد.';
      insert into public.sim_news (title, body, category, country_id, source, is_breaking, meta)
      values (v_title, v_desc, 'un', m.target_country, 'un', true,
        jsonb_build_object('motion_id', m.id, 'type', m.type, 'votes_for', m.votes_for, 'votes_against', m.votes_against, 'effects', v_effects))
      returning id into v_news;

      v_closed := v_closed || jsonb_build_array(jsonb_build_object(
        'id', m.id, 'type', m.type, 'title', m.title, 'status', 'passed', 'target_country', m.target_country,
        'votes_for', m.votes_for, 'votes_against', m.votes_against, 'news_id', v_news, 'effects', v_effects
      ));
    else
      update public.sim_un_motions set status = 'rejected', effects = v_effects where id = m.id;
      v_title := 'قطعنامهٔ شورای امنیت رد شد: ' || m.title;
      v_desc := 'قطعنامهٔ «' || m.title || '» دربارهٔ ' || v_target_name || ' با ' || public.sim_fa(m.votes_for) || ' رأی موافق و ' || public.sim_fa(m.votes_against) || ' رأی مخالف تصویب نشد.';
      insert into public.sim_news (title, body, category, country_id, source, is_breaking, meta)
      values (v_title, v_desc, 'un', m.target_country, 'un', false,
        jsonb_build_object('motion_id', m.id, 'type', m.type, 'votes_for', m.votes_for, 'votes_against', m.votes_against))
      returning id into v_news;

      v_closed := v_closed || jsonb_build_array(jsonb_build_object(
        'id', m.id, 'type', m.type, 'title', m.title, 'status', 'rejected', 'target_country', m.target_country,
        'votes_for', m.votes_for, 'votes_against', m.votes_against, 'news_id', v_news
      ));
    end if;
    v_ids := array_append(v_ids, m.id);
  end loop;

  return jsonb_build_object('ok', true, 'closed', v_closed, 'count', jsonb_array_length(v_closed));
end $$;

-- ─────────────────────────────────────────────────────────────────
--  ۸) خبرگزاری جهانی، مشاور AI و نمای کلی جهان
-- ─────────────────────────────────────────────────────────────────

-- انتشار خبر (برای تولید AI / دبیرکل / ادمین) با محدودیت نرخ ضداسپم
create or replace function public.sim_publish_news(
  p_title text,
  p_body text,
  p_category text default 'world',
  p_source text default 'ai',
  p_country uuid default null,
  p_is_breaking boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_title text := left(btrim(coalesce(p_title, '')), 180);
  v_body text := left(btrim(coalesce(p_body, '')), 2000);
  v_category text := coalesce(nullif(btrim(p_category), ''), 'world');
  v_source text := lower(btrim(coalesce(p_source, 'ai')));
  v_is_admin boolean := false;
  v_recent int;
  v_id uuid;
  v_country uuid := p_country;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  begin v_is_admin := public.nx_is_admin(); exception when others then v_is_admin := false; end;
  if not v_is_admin and not public.sim_season_allows() then return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست'); end if;
  if length(v_title) < 4 then return jsonb_build_object('ok', false, 'error', 'عنوان خبر خیلی کوتاه است'); end if;
  if length(v_body) < 10 then return jsonb_build_object('ok', false, 'error', 'متن خبر خیلی کوتاه است'); end if;
  if v_category not in ('world','politics','economy','war','disaster','un','diplomacy','society','election','sports') then
    v_category := 'world';
  end if;
  if v_source not in ('ai','un','admin','auto') then return jsonb_build_object('ok', false, 'error', 'منبع خبر نامعتبر است'); end if;
  if v_source = 'admin' and not v_is_admin then v_source := 'ai'; end if;
  if v_source = 'auto' and not v_is_admin then v_source := 'ai'; end if;

  if v_country is null and v_category in ('politics','economy','disaster','society','election') then
    v_country := public.sim_my_country_id();
  end if;
  if v_country is not null and not exists (select 1 from public.player_countries where id = v_country) then
    v_country := null;
  end if;

  select count(*) into v_recent from public.sim_news
   where source in ('ai','un') and meta->>'published_by' = v_uid::text and created_at > now() - interval '10 minutes';
  if not v_is_admin and v_recent >= 3 then
    return jsonb_build_object('ok', false, 'error', 'تعداد اخبار منتشرشده زیاد است؛ کمی بعد دوباره تلاش کن');
  end if;

  insert into public.sim_news (title, body, category, country_id, source, is_breaking, meta)
  values (v_title, v_body, v_category, v_country, v_source, coalesce(p_is_breaking, false),
    jsonb_build_object('published_by', v_uid::text, 'ai_generated', v_source in ('ai','un')))
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id, 'news_id', v_id, 'category', v_category, 'source', v_source);
end $$;

-- نمای کلی جهان برای دیپلماسی/سازمان ملل/خبرگزاری (شامل کشورهایی که هنوز وضعیت شبیه‌ساز ندارند)
create or replace function public.sim_world_overview()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when not public.sim_season_allows() then '[]'::jsonb else (
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.gdp desc), '[]'::jsonb)
  from (
    select
      c.id as country_id, c.user_id, c.name_fa, c.name_en, c.flag, c.capital_fa,
      coalesce(c.population, s.population, 0)::bigint as population,
      coalesce(s.gdp, greatest(800, round(coalesce(c.population, 1000000) * 0.00005)::bigint))::bigint as gdp,
      coalesce(s.public_satisfaction, 58)::numeric as public_satisfaction,
      coalesce(s.approval, 55)::numeric as approval,
      coalesce(s.stability, 62)::numeric as stability,
      coalesce(s.inflation, 4.5)::numeric as inflation,
      coalesce(s.unemployment, 11)::numeric as unemployment,
      coalesce(s.food_security, 76)::numeric as food_security,
      coalesce(s.energy_security, 60)::numeric as energy_security,
      coalesce(s.gov_status, 'stable') as gov_status,
      coalesce(s.collapsed, false) as collapsed,
      coalesce(s.leader_name, 'رهبر ملی') as leader_name,
      coalesce(s.party, 'مستقل') as party,
      coalesce(s.ideology, 'میانه‌رو') as ideology,
      coalesce(s.tax_rate, 18)::numeric as tax_rate,
      coalesce(s.budget, 0)::bigint as budget,
      coalesce(s.debt, 0)::bigint as debt
    from public.player_countries c
    left join public.sim_country_state s on s.country_id = c.id
  ) x
  ) end;
$$;

-- بستهٔ زمینهٔ کشور برای مشاور AI (فقط صاحب کشور یا ادمین)
create or replace function public.sim_ai_context(p_country uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_is_admin boolean := false;
  v_country uuid;
  v_state public.sim_country_state%rowtype;
  v_country_row record;
  v_buildings jsonb;
  v_events jsonb;
  v_treaties jsonb;
  v_history jsonb;
  v_news jsonb;
  v_world jsonb;
  v_army jsonb;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  begin v_is_admin := public.nx_is_admin(); exception when others then v_is_admin := false; end;
  v_country := coalesce(p_country, public.sim_my_country_id());
  if v_country is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;
  if not v_is_admin and v_country <> public.sim_my_country_id() then
    return jsonb_build_object('ok', false, 'error', 'دسترسی ندارید');
  end if;
  if not v_is_admin and not public.sim_season_allows() then
    return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست');
  end if;

  v_state := public.sim_ensure_state(v_country);
  if v_state is null then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;
  select id, name_fa, name_en, flag, capital_fa, population, area_km2, cabinet, sanctions
    into v_country_row from public.player_countries where id = v_country;

  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'level', level, 'condition', condition)), '[]'::jsonb)
    into v_buildings from public.sim_buildings where country_id = v_country;

  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'event_type', event_type, 'severity', severity, 'title', title, 'description', description, 'casualties', casualties, 'economic_loss', economic_loss, 'created_at', created_at, 'status', status) order by created_at desc), '[]'::jsonb)
    into v_events from (select * from public.sim_events where country_id = v_country order by created_at desc limit 8) e;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'kind', t.kind, 'status', t.status,
      'direction', case when t.proposer_country = v_country then 'outgoing' else 'incoming' end,
      'other_country', case when t.proposer_country = v_country then t.target_country else t.proposer_country end,
      'other_name', case when t.proposer_country = v_country then tc.name_fa else pc.name_fa end,
      'other_flag', case when t.proposer_country = v_country then tc.flag else pc.flag end,
      'created_at', t.created_at
    ) order by t.created_at desc), '[]'::jsonb)
    into v_treaties
    from public.sim_treaties t
    join public.player_countries pc on pc.id = t.proposer_country
    join public.player_countries tc on tc.id = t.target_country
    where t.proposer_country = v_country or t.target_country = v_country;

  select coalesce(jsonb_agg(jsonb_build_object('question', question, 'answer', answer, 'created_at', created_at) order by created_at desc), '[]'::jsonb)
    into v_history from (select * from public.sim_advisor_log where country_id = v_country order by created_at desc limit 4) h;

  select coalesce(jsonb_agg(jsonb_build_object('title', title, 'category', category, 'body', left(body, 240), 'created_at', created_at) order by created_at desc), '[]'::jsonb)
    into v_news from (select * from public.sim_news where country_id = v_country or country_id is null order by created_at desc limit 6) n;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('name', name, 'power', power, 'qty', qty)), '[]'::jsonb)
      into v_army from (select name, power, qty from public.military_inventory where country_id = v_country limit 20) mi;
  exception when others then
    v_army := '[]'::jsonb;
  end;

  v_world := public.sim_world_overview();
  if jsonb_typeof(v_world) = 'array' then
    select coalesce(jsonb_agg(x order by (x->>'gdp')::bigint desc), '[]'::jsonb)
      into v_world from (select x from jsonb_array_elements(v_world) x limit 8) w;
  end if;

  return jsonb_build_object(
    'ok', true,
    'country', jsonb_build_object(
      'id', v_country, 'name_fa', v_country_row.name_fa, 'name_en', v_country_row.name_en,
      'flag', v_country_row.flag, 'capital_fa', v_country_row.capital_fa,
      'area_km2', v_country_row.area_km2, 'cabinet', coalesce(v_country_row.cabinet, '[]'::jsonb),
      'sanctions', coalesce(v_country_row.sanctions, '{}'::jsonb)
    ),
    'state', to_jsonb(v_state),
    'buildings', v_buildings,
    'events', v_events,
    'treaties', v_treaties,
    'advisor_history', v_history,
    'news', v_news,
    'army', v_army,
    'world_top', v_world,
    'server_time', now()
  );
end $$;

-- ثبت پاسخ مشاور AI در تاریخچه (فقط صاحب کشور)
create or replace function public.sim_log_advisor(
  p_country uuid,
  p_question text,
  p_answer text,
  p_model text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_country uuid := coalesce(p_country, public.sim_my_country_id());
  v_id uuid;
  v_q text := left(btrim(coalesce(p_question, '')), 1000);
  v_a text := left(btrim(coalesce(p_answer, '')), 6000);
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'error', 'ورود لازم است'); end if;
  if v_country is null or v_country <> public.sim_my_country_id() then
    return jsonb_build_object('ok', false, 'error', 'دسترسی ندارید');
  end if;
  if not public.sim_season_allows() then return jsonb_build_object('ok', false, 'error', 'سیزن فعال نیست'); end if;
  if length(v_q) < 2 or length(v_a) < 2 then return jsonb_build_object('ok', false, 'error', 'متن نامعتبر است'); end if;

  insert into public.sim_advisor_log (country_id, user_id, question, answer, model)
  values (v_country, v_uid, v_q, v_a, left(coalesce(p_model, ''), 80))
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- ─────────────────────────────────────────────────────────────────
--  ۹) توابع ادمین — رویداد دستی، تیک جهانی، اعلان‌های کانال
-- ─────────────────────────────────────────────────────────────────
create or replace function public.sim_admin_trigger_event(
  p_type text,
  p_severity text default 'moderate',
  p_country uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text := lower(btrim(coalesce(p_type, '')));
  v_sev text := lower(btrim(coalesce(p_severity, 'moderate')));
  v_country uuid := p_country;
  v_event uuid;
  v_news uuid;
  v_country_row record;
  v_ev record;
begin
  if not public.nx_is_admin() then return jsonb_build_object('ok', false, 'error', 'دسترسی ادمین لازم است'); end if;
  if v_type not in ('earthquake','flood','drought','fire','famine','epidemic','economic_crisis','energy_crisis','riot','protest','coup','government_collapse','economic_boom','tech_breakthrough','tourist_boom','random') then
    return jsonb_build_object('ok', false, 'error', 'نوع رویداد نامعتبر است');
  end if;
  if v_sev not in ('minor','moderate','severe','catastrophic') then v_sev := 'moderate'; end if;

  if v_country is null then
    -- رویداد جهانی: روی همهٔ کشورها اعمال نمی‌شود؛ یکی تصادفی انتخاب می‌شود
    select id into v_country from public.player_countries order by random() limit 1;
    if v_country is null then return jsonb_build_object('ok', false, 'error', 'هیچ کشوری وجود ندارد'); end if;
  end if;

  select id, name_fa, flag into v_country_row from public.player_countries where id = v_country;
  if not found then return jsonb_build_object('ok', false, 'error', 'کشور پیدا نشد'); end if;
  perform public.sim_ensure_state(v_country);

  v_event := public.sim_create_event(v_country, v_type, v_sev, 'admin');
  if v_event is null then return jsonb_build_object('ok', false, 'error', 'ایجاد رویداد ناموفق بود'); end if;
  select id into v_news from public.sim_news where meta->>'event_id' = v_event::text limit 1;
  select id, event_type, severity, title, description, effects, casualties, economic_loss, created_at
    into v_ev from public.sim_events where id = v_event;

  perform public.nx_audit('sim_trigger_event', v_country, jsonb_build_object('event_id', v_event, 'type', v_type, 'severity', v_sev));
  return jsonb_build_object(
    'ok', true, 'event_id', v_event, 'id', v_event, 'news_id', v_news,
    'event_type', v_type, 'severity', v_sev, 'title', v_ev.title, 'description', v_ev.description,
    'country_id', v_country, 'country_name', v_country_row.name_fa, 'country_flag', v_country_row.flag,
    'effects', v_ev.effects, 'casualties', v_ev.casualties, 'economic_loss', v_ev.economic_loss
  );
end $$;

create or replace function public.sim_admin_resolve_event(p_event uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.nx_is_admin() then return jsonb_build_object('ok', false, 'error', 'دسترسی ادمین لازم است'); end if;
  update public.sim_events set status = 'resolved', resolved_at = now() where id = p_event and status = 'active';
  if not found then return jsonb_build_object('ok', false, 'error', 'رویداد فعال پیدا نشد'); end if;
  perform public.nx_audit('sim_resolve_event', null, jsonb_build_object('event_id', p_event));
  return jsonb_build_object('ok', true, 'id', p_event);
end $$;

create or replace function public.sim_admin_tick_all(p_max_days int default 7)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c record;
  v_loops int;
  v_days_limit int := greatest(1, least(coalesce(p_max_days, 7), 30));
  v_total int := 0;
  v_count int := 0;
begin
  if not public.nx_is_admin() then return jsonb_build_object('ok', false, 'error', 'دسترسی ادمین لازم است'); end if;
  for c in select id from public.player_countries loop
    perform public.sim_ensure_state(c.id);
    v_loops := 0;
    while v_loops < v_days_limit loop
      exit when (select last_tick_at from public.sim_country_state where country_id = c.id) + interval '1 day' > now();
      perform public.sim_step_day(c.id);
      v_loops := v_loops + 1;
      v_total := v_total + 1;
    end loop;
    v_count := v_count + 1;
  end loop;
  perform public.nx_audit('sim_tick_all', null, jsonb_build_object('countries', v_count, 'days', v_total));
  return jsonb_build_object('ok', true, 'countries', v_count, 'days', v_total);
end $$;

-- تنظیمات اعلان کانال (فقط ادمین)
create or replace function public.sim_admin_notify_settings()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s public.sim_notify_settings%rowtype;
begin
  if not public.nx_is_admin() then return jsonb_build_object('ok', false, 'error', 'دسترسی ادمین لازم است'); end if;
  select * into s from public.sim_notify_settings where id = 1;
  if not found then
    insert into public.sim_notify_settings (id) values (1) on conflict (id) do nothing;
    select * into s from public.sim_notify_settings where id = 1;
  end if;
  return jsonb_build_object('ok', true, 'settings', to_jsonb(s));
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
    'peace_deal','resolution_passed','economic_crisis','natural_disaster','riot','government_change','un_news'
  ];
  v_overrides jsonb;
  v_patch_overrides jsonb;
  v_ov_key text;
  v_ov_val jsonb;
begin
  if not public.nx_is_admin() then return jsonb_build_object('ok', false, 'error', 'دسترسی ادمین لازم است'); end if;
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

-- آیا این نوع رویداد برای ارسال به کانال فعال است؟ (پیش‌فرض: بله)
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
  if to_regclass('public.sim_notify_settings') is null then return true; end if;
  select * into s from public.sim_notify_settings where id = 1;
  if not found then return true; end if;

  v_override := s.event_overrides->v_type;
  if v_override is not null and jsonb_typeof(v_override) = 'boolean' then
    return v_override::boolean;
  end if;

  v_cat := case
    when v_type in ('war_finished','war_started','alliance_war_started','coord_war_started') then 'war'
    when v_type in ('alliance_created','peace_deal') then 'diplomacy'
    when v_type in ('resolution_passed','un_news') then 'un'
    when v_type = 'economic_crisis' then 'economy'
    when v_type = 'natural_disaster' then 'disaster'
    when v_type in ('riot','government_change') then 'politics'
    when v_type in ('season_opened','season_closed','season_ended') then 'season'
    when v_type in ('admin_announcement','statement_created','country_claimed') then 'admin'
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

-- فهرست ارسال‌های ناموفق/ناقص برای پنل ادمین
create or replace function public.sim_notify_failures(p_limit int default 50)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit int := greatest(1, least(coalesce(p_limit, 50), 200));
  v_rows jsonb;
  v_stats jsonb;
begin
  if not public.nx_is_admin() then return jsonb_build_object('ok', false, 'error', 'دسترسی ادمین لازم است'); end if;
  if to_regclass('public.channel_notifications') is null then
    return jsonb_build_object('ok', true, 'rows', '[]'::jsonb, 'stats', jsonb_build_object('total', 0, 'failed', 0, 'sent', 0));
  end if;

  execute format($q$
    select coalesce(jsonb_agg(jsonb_build_object(
      'event_key', event_key, 'event_type', event_type, 'status', status, 'channels', channels,
      'attempts', attempts, 'last_error', last_error, 'last_attempt_at', last_attempt_at,
      'claimed_at', claimed_at, 'finished_at', finished_at, 'created_at', created_at,
      'source_id', source_id
    ) order by finished_at desc nulls last, created_at desc), '[]'::jsonb)
    from (
      select * from public.channel_notifications
      where status = 'failed'
         or (status = 'sent' and coalesce(channels::text, '') like '%"ok": false%')
      order by finished_at desc nulls last, created_at desc
      limit %s
    ) t
  $q$, v_limit) into v_rows;

  execute $q$
    select jsonb_build_object(
      'total', count(*),
      'failed', count(*) filter (where status = 'failed'),
      'sent', count(*) filter (where status = 'sent'),
      'claimed', count(*) filter (where status = 'claimed'),
      'partial', count(*) filter (where status = 'sent' and coalesce(channels::text, '') like '%"ok": false%')
    ) from public.channel_notifications
  $q$ into v_stats;

  return jsonb_build_object('ok', true, 'rows', coalesce(v_rows, '[]'::jsonb), 'stats', coalesce(v_stats, '{}'::jsonb));
end $$;

create or replace function public.sim_notify_reset(p_event_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := btrim(coalesce(p_event_key, ''));
begin
  if not public.nx_is_admin() then return jsonb_build_object('ok', false, 'error', 'دسترسی ادمین لازم است'); end if;
  if to_regclass('public.channel_notifications') is null then return jsonb_build_object('ok', false, 'error', 'جدول اعلان‌ها نصب نیست'); end if;
  update public.channel_notifications
     set status = 'failed', finished_at = null, last_error = coalesce(last_error, 'manual_retry')
   where event_key = v_key;
  if not found then return jsonb_build_object('ok', false, 'error', 'ردیف اعلان پیدا نشد'); end if;
  perform public.nx_audit('sim_notify_reset', null, jsonb_build_object('event_key', v_key));
  return jsonb_build_object('ok', true, 'event_key', v_key);
end $$;

-- خواندن یک ردیف اعلان برای تلاش مجدد ادمین
create or replace function public.sim_admin_notify_get(p_event_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := btrim(coalesce(p_event_key, ''));
  v_row public.channel_notifications%rowtype;
begin
  if not public.nx_is_admin() then return jsonb_build_object('ok', false, 'error', 'دسترسی ادمین لازم است'); end if;
  select * into v_row from public.channel_notifications where event_key = v_key;
  if not found then return jsonb_build_object('ok', false, 'error', 'ردیف اعلان پیدا نشد'); end if;
  return jsonb_build_object(
    'ok', true,
    'event_key', v_row.event_key,
    'event_type', v_row.event_type,
    'status', v_row.status,
    'channels', coalesce(v_row.channels, '{}'::jsonb),
    'source_id', v_row.source_id,
    'attempts', v_row.attempts,
    'last_error', v_row.last_error
  );
end $$;

-- ذخیرهٔ شناسهٔ منبع روی ردیف اعلان (برای تلاش مجدد؛ متن دوباره از دیتابیس ساخته می‌شود)
create or replace function public.sim_notify_attach(
  p_event_key text,
  p_source_id text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := btrim(coalesce(p_event_key, ''));
begin
  if to_regclass('public.channel_notifications') is null then return false; end if;
  -- فقط روی ردیف تازه‌رزروشده و بدون شناسهٔ منبع قابل ثبت است (جلوگیری از دستکاری)
  update public.channel_notifications
     set source_id = left(btrim(coalesce(p_source_id, '')), 120)
   where event_key = v_key
     and source_id is null
     and status = 'claimed'
     and claimed_at > now() - interval '3 minutes'
     and length(btrim(coalesce(p_source_id, ''))) between 1 and 120;
  return found;
end $$;

-- ثبت خطای ارسال/تلاش (از سرور notifyCore صدا زده می‌شود)
create or replace function public.sim_notify_record_error(p_key text, p_error text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := btrim(coalesce(p_key, ''));
begin
  if to_regclass('public.channel_notifications') is null then return false; end if;
  execute $q$
    update public.channel_notifications
       set last_error = left($2, 300), last_attempt_at = now()
     where event_key = $1
       and finished_at is not null
       and finished_at > now() - interval '3 minutes'
  $q$ using v_key, coalesce(p_error, 'unknown');
  return found;
end $$;

-- نسخهٔ ارتقایافتهٔ رزرو اعلان: شمارندهٔ تلاش‌ها را زیاد می‌کند (امضای قبلی حفظ شده)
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
    'riot', 'government_change', 'un_news'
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

-- ثبت نتیجهٔ ارسال (در صورت نبودن 09 نیز در دسترس است)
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
     set status          = case when coalesce(p_delivered, false) then 'sent' else 'failed' end,
         channels        = coalesce(p_channels, '{}'::jsonb),
         finished_at     = now(),
         last_attempt_at = now()
   where event_key = v_key;
  return found;
end $$;

-- ─────────────────────────────────────────────────────────────────
--  ۱۰) امنیت، RLS، مجوزها و Realtime
-- ─────────────────────────────────────────────────────────────────
alter table public.sim_country_state   enable row level security;
alter table public.sim_buildings       enable row level security;
alter table public.sim_events          enable row level security;
alter table public.sim_elections       enable row level security;
alter table public.sim_election_votes  enable row level security;
alter table public.sim_treaties        enable row level security;
alter table public.sim_un_motions      enable row level security;
alter table public.sim_un_votes        enable row level security;
alter table public.sim_news            enable row level security;
alter table public.sim_advisor_log     enable row level security;
alter table public.sim_action_log      enable row level security;
alter table public.sim_notify_settings enable row level security;

-- سیاست‌های خواندن (نوشتن فقط از طریق توابع SECURITY DEFINER)
drop policy if exists sim_read_world on public.sim_country_state;
create policy sim_read_world on public.sim_country_state for select to authenticated using (true);
drop policy if exists sim_read_world on public.sim_buildings;
create policy sim_read_world on public.sim_buildings for select to authenticated using (true);
drop policy if exists sim_read_world on public.sim_events;
create policy sim_read_world on public.sim_events for select to authenticated using (true);
drop policy if exists sim_read_world on public.sim_elections;
create policy sim_read_world on public.sim_elections for select to authenticated using (true);
drop policy if exists sim_read_world on public.sim_election_votes;
create policy sim_read_world on public.sim_election_votes for select to authenticated using (true);
drop policy if exists sim_read_world on public.sim_treaties;
create policy sim_read_world on public.sim_treaties for select to authenticated using (true);
drop policy if exists sim_read_world on public.sim_un_motions;
create policy sim_read_world on public.sim_un_motions for select to authenticated using (true);
drop policy if exists sim_read_world on public.sim_un_votes;
create policy sim_read_world on public.sim_un_votes for select to authenticated using (true);
drop policy if exists sim_read_world on public.sim_news;
create policy sim_read_world on public.sim_news for select to authenticated using (true);

drop policy if exists sim_read_own on public.sim_advisor_log;
create policy sim_read_own on public.sim_advisor_log for select to authenticated
  using (user_id = auth.uid() or public.nx_is_admin());
drop policy if exists sim_read_own on public.sim_action_log;
create policy sim_read_own on public.sim_action_log for select to authenticated
  using (user_id = auth.uid() or public.nx_is_admin());

-- sim_notify_settings: هیچ سیاست و هیچ دسترسی مستقیمی ندارد

revoke all on table public.sim_country_state, public.sim_buildings, public.sim_events,
  public.sim_elections, public.sim_election_votes, public.sim_treaties, public.sim_un_motions,
  public.sim_un_votes, public.sim_news, public.sim_advisor_log, public.sim_action_log,
  public.sim_notify_settings from public, anon, authenticated;
grant select on table public.sim_country_state, public.sim_buildings, public.sim_events,
  public.sim_elections, public.sim_election_votes, public.sim_treaties, public.sim_un_motions,
  public.sim_un_votes, public.sim_news, public.sim_advisor_log, public.sim_action_log to authenticated;

-- مجوز اجرای توابع
do $nx_grants$
declare
  fn text;
  internal_fns text[] := array[
    'public.sim_fa(anyelement)',
    'public.sim_my_country_id()',
    'public.sim_log(uuid,text,jsonb)',
    'public.sim_building_power(uuid,text)',
    'public.sim_ensure_state(uuid)',
    'public.sim_refresh_indices(uuid)',
    'public.sim_apply_shock(uuid,text,text)',
    'public.sim_create_event(uuid,text,text,text,text,text)',
    'public.sim_step_day(uuid)',
    'public.sim_election_candidates(uuid)'
  ];
  player_fns text[] := array[
    'public.sim_tick(uuid)',
    'public.sim_set_policy(jsonb)',
    'public.sim_collect_taxes()',
    'public.sim_fund_budget(bigint)',
    'public.sim_build(text)',
    'public.sim_upgrade_building(text)',
    'public.sim_hold_speech(text)',
    'public.sim_election_start()',
    'public.sim_election_vote(uuid,text)',
    'public.sim_election_close(uuid)',
    'public.sim_propose_treaty(text,uuid,jsonb)',
    'public.sim_respond_treaty(uuid,boolean)',
    'public.sim_cancel_treaty(uuid)',
    'public.sim_un_propose(text,uuid,text,text)',
    'public.sim_request_aid(bigint,text)',
    'public.sim_un_vote(uuid,text)',
    'public.sim_un_withdraw(uuid)',
    'public.sim_un_close_expired()',
    'public.sim_publish_news(text,text,text,text,uuid,boolean)',
    'public.sim_world_overview()',
    'public.sim_ai_context(uuid)',
    'public.sim_log_advisor(uuid,text,text,text)',
    'public.sim_admin_trigger_event(text,text,uuid)',
    'public.sim_admin_resolve_event(uuid)',
    'public.sim_admin_tick_all(integer)',
    'public.sim_admin_notify_settings()',
    'public.sim_admin_set_notify_settings(jsonb)',
    'public.sim_notify_failures(integer)',
    'public.sim_notify_reset(text)',
    'public.sim_admin_notify_get(text)'
  ];
begin
  foreach fn in array internal_fns loop
    begin
      execute format('revoke all on function %s from public, anon, authenticated', fn);
    exception when others then null;
    end;
  end loop;
  foreach fn in array player_fns loop
    begin
      execute format('revoke all on function %s from public, anon', fn);
      execute format('grant execute on function %s to authenticated', fn);
    exception when others then null;
    end;
  end loop;
  -- توابعی که RLS / ربات / سرور اعلان با anon هم باید اجرا کنند
  begin
    execute 'revoke all on function public.sim_season_allows() from public, anon, authenticated';
    execute 'grant execute on function public.sim_season_allows() to anon, authenticated';
  exception when others then null;
  end;
  begin
    execute 'revoke all on function public.sim_notify_event_enabled(text) from public';
    execute 'grant execute on function public.sim_notify_event_enabled(text) to anon, authenticated';
  exception when others then null;
  end;
  begin
    execute 'revoke all on function public.sim_notify_record_error(text,text) from public, anon';
    execute 'grant execute on function public.sim_notify_record_error(text,text) to authenticated';
  exception when others then null;
  end;
  begin
    execute 'revoke all on function public.sim_notify_attach(text,text) from public, anon';
    execute 'grant execute on function public.sim_notify_attach(text,text) to authenticated';
  exception when others then null;
  end;
  begin
    execute 'revoke all on function public.nx_claim_channel_notification(text,text) from public, anon';
    execute 'grant execute on function public.nx_claim_channel_notification(text,text) to authenticated';
    execute 'revoke all on function public.nx_finish_channel_notification(text,boolean,jsonb) from public, anon';
    execute 'grant execute on function public.nx_finish_channel_notification(text,boolean,jsonb) to authenticated';
  exception when others then null;
  end;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    begin
      execute 'grant execute on function public.sim_season_allows() to service_role';
    exception when others then null;
    end;
    begin
      execute 'grant execute on function public.sim_notify_event_enabled(text) to service_role';
      execute 'grant execute on function public.sim_notify_record_error(text,text) to service_role';
      execute 'grant execute on function public.sim_notify_attach(text,text) to service_role';
      execute 'grant execute on function public.nx_claim_channel_notification(text,text) to service_role';
      execute 'grant execute on function public.nx_finish_channel_notification(text,boolean,jsonb) to service_role';
    exception when others then null;
    end;
    foreach fn in array player_fns loop
      begin
        execute format('grant execute on function %s to service_role', fn);
      exception when others then null;
      end;
    end loop;
  end if;
end $nx_grants$;

-- محدودیت سیزن برای جداول شبیه‌ساز (ادمین همیشه آزاد است)
do $nx_season_rls$
declare
  t text;
  sim_tables text[] := array[
    'sim_country_state','sim_buildings','sim_events','sim_elections','sim_election_votes',
    'sim_treaties','sim_un_motions','sim_un_votes','sim_news','sim_advisor_log','sim_action_log'
  ];
begin
  foreach t in array sim_tables loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists nx_season_restrict_player_access on public.%I', t);
      execute format(
        'create policy nx_season_restrict_player_access on public.%I as restrictive for all to anon, authenticated using (public.sim_season_allows()) with check (public.sim_season_allows())',
        t
      );
    end if;
  end loop;
end $nx_season_rls$;

-- افزودن جداول زنده به Realtime (در صورت وجود publication)
do $nx_realtime$
declare
  t text;
  rt_tables text[] := array['sim_events','sim_news','sim_un_motions','sim_treaties','sim_country_state','sim_elections'];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array rt_tables loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then null; when others then null;
      end;
    end loop;
  end if;
end $nx_realtime$;

notify pgrst, 'reload schema';

do $nx_done$
begin
  raise notice '✅ شبیه‌ساز کشور (12_country_simulator.sql) با موفقیت نصب شد.';
end $nx_done$;
