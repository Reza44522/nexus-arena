-- ═══════════════════════════════════════════════════════════════════
--  NEXUS ARENA — 04) بازرسی و ایمن‌سازی RLS
--  اجرا در: Supabase Dashboard → SQL Editor
--
--  این فایل دو بخش دارد:
--     بخش الف: گزارش وضعیت RLS  (فقط خواندن — بی‌خطر)
--     بخش ب: فعال‌سازی RLS روی جدول‌های حساس جاافتاده + سیاست پایه
--
--  ⚠️ بخش ب فقط RLS را «روشن» می‌کند اگر خاموش باشد، و یک سیاست
--     خواندن-عمومی محافظه‌کارانه فقط برای جدول‌های محتوایی می‌گذارد.
--     هیچ سیاستی حذف یا بازنویسی نمی‌شود.
--  قابل اجرای مکرر است.
-- ═══════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────────
--  بخش الف — گزارش وضعیت (نتیجه را در تب Results ببین)
-- ─────────────────────────────────────────────────────────────────

-- ۱) جدول‌هایی که RLS روی آن‌ها خاموش است (پرتگاه امنیتی)
select
  n.nspname  as schema,
  c.relname  as table_name,
  c.relrowsecurity as rls_enabled
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where c.relkind = 'r'
  and n.nspname = 'public'
  and c.relrowsecurity = false
order by c.relname;

-- ۲) تعداد سیاست‌های RLS به تفکیک جدول (اگر صفر بود یعنی RLS بی‌اثر است)
select
  schemaname,
  tablename,
  count(*) as policy_count
from pg_policies
where schemaname = 'public'
group by schemaname, tablename
order by policy_count asc, tablename;

-- ۳) سیاست‌هایی که همه را مجاز می‌کنند (احتمال نشت داده)
select
  schemaname,
  tablename,
  policyname,
  cmd,
  coalesce(qual, '')        as using_expr,
  coalesce(with_check, '')  as with_check_expr
from pg_policies
where schemaname = 'public'
  and (qual = 'true' or with_check = 'true')
order by tablename;

-- ۴) جدول‌های حساس که باید RLS داشته باشند
select
  t.tbl as critical_table,
  case when c.relrowsecurity then '✅ RLS روشن' else '❌ RLS خاموش' end as status
from (values
  ('profiles'), ('player_countries'), ('war_matches'), ('notifications'),
  ('private_messages'), ('group_messages'), ('alliance_messages'),
  ('alliances'), ('alliance_members'), ('tickets'), ('reports')
) as t(tbl)
left join pg_class c
  on c.relname = t.tbl
 and c.relnamespace = 'public'::regnamespace
order by status, t.tbl;

-- ─────────────────────────────────────────────────────────────────
--  بخش ب — ایمن‌سازی محافظه‌کارانه
--  فقط RLS را روشن می‌کند؛ سیاست موجود را دست نمی‌زند.
--  برای جدول‌های محتواییِ عمومی که سیاست ندارند، سیاست خواندن می‌گذارد.
-- ─────────────────────────────────────────────────────────────────

do $$
declare
  t text;
  -- جدول‌هایی که همه باید بخوانند ولی فقط ادمین/مالک بنویسد
  public_read text[] := array[
    'site_settings', 'war_settings', 'market_settings',
    'military_catalog', 'store_items', 'resource_prices',
    'news_posts', 'statements', 'tournaments'
  ];
begin
  -- ۱) روشن‌کردن RLS روی همه جدول‌های public که خاموش هستند
  for t in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r'
      and n.nspname = 'public'
      and c.relrowsecurity = false
  loop
    execute format('alter table public.%I enable row level security', t);
    raise notice 'RLS enabled → %', t;
  end loop;

  -- ۲) سیاست خواندن عمومی برای جدول‌های محتوایی که هیچ سیاستی ندارند
  foreach t in array public_read loop
    if to_regclass('public.' || t) is not null then
      if not exists (
        select 1 from pg_policies
        where schemaname = 'public' and tablename = t and cmd = 'SELECT'
      ) then
        execute format(
          'create policy %I on public.%I for select to authenticated using (true)',
          'nx_public_read_' || t, t
        );
        raise notice 'read policy added → %', t;
      end if;
    end if;
  end loop;

  raise notice '✅ بازرسی و ایمن‌سازی RLS پایان یافت.';
end $$;

-- ─────────────────────────────────────────────────────────────────
--  نکته مهم:
--  اگر بازی بعد از اجرای این فایل برای کاربران عادی «داده‌ای نشان نداد»،
--  یعنی یک جدول RLS دارد ولی سیاست مناسب ندارد. در آن صورت سیاست
--  اختصاصی همان جدول را با توجه به منطق بازی اضافه کن. برای بازگشت
--  سریع، اجرای دستی این خط آن جدول را به حالت قبل برمی‌گرداند:
--     alter table public.<table_name> disable row level security;
-- ─────────────────────────────────────────────────────────────────
