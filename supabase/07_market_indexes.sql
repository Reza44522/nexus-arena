-- ═══════════════════════════════════════════════════════════════════
--  NEXUS ARENA — 07) ایندکس‌های صفحهٔ بازار
--  اجرا در: Supabase Dashboard → SQL Editor
--
--  صفحهٔ /market این کوئری‌ها را دوره‌ای می‌زند:
--    • resource_prices: آخرین ۱۴۰ کندل یک منبع
--    • resource_transactions: آخرین معاملات یک منبع
--    • resource_transactions: تاریخچهٔ خرید/فروش کاربر
--
--  بدون ایندکس مرکب، هر بار کل جدول اسکن می‌شود. این فایل فقط
--  ایندکس اضافه می‌کند؛ هیچ داده‌ای تغییر نمی‌کند و اجرای مکررش بی‌خطر است.
-- ═══════════════════════════════════════════════════════════════════

do $$
declare
  rec record;
begin
  for rec in
    select * from (values
      ('resource_prices',       'idx_nx_rp_resource_time',  'resource_id', 'timestamp'),
      ('resource_transactions', 'idx_nx_rtx_resource_time', 'resource_id', 'created_at'),
      ('resource_transactions', 'idx_nx_rtx_buyer_time',    'buyer_id',    'created_at'),
      ('resource_transactions', 'idx_nx_rtx_seller_time',   'seller_id',   'created_at')
    ) as t(tbl, idx, key_col, time_col)
  loop
    if to_regclass('public.' || rec.tbl) is null then
      raise notice 'skip (table missing): %', rec.tbl;
    elsif not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = rec.tbl and column_name = rec.key_col
    ) then
      raise notice 'skip (column missing): %.%', rec.tbl, rec.key_col;
    elsif not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = rec.tbl and column_name = rec.time_col
    ) then
      raise notice 'skip (column missing): %.%', rec.tbl, rec.time_col;
    else
      begin
        execute format(
          'create index if not exists %I on public.%I (%I, %I desc)',
          rec.idx, rec.tbl, rec.key_col, rec.time_col
        );
        raise notice '✅ index ready: %', rec.idx;
      exception
        when others then
          raise notice 'skip index % → %', rec.idx, sqlerrm;
      end;
    end if;
  end loop;
end $$;

do $$ begin
  if to_regclass('public.resource_prices') is not null
     and exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'resource_prices' and column_name = 'timestamp'
     ) then
    execute 'create index if not exists idx_nx_rp_time on public.resource_prices (timestamp desc)';
    raise notice '✅ index ready: idx_nx_rp_time';
  end if;
end $$;

-- PostgREST نیازی به کش جدید ندارد؛ ایندکس‌ها بلافاصله توسط planner دیده می‌شوند.
notify pgrst, 'reload schema';

do $$ begin
  raise notice '✅ ایندکس‌های بازار آماده‌اند. برای بررسی: select * from pg_indexes where schemaname = ''public'' and tablename in (''resource_prices'',''resource_transactions'');';
end $$;
