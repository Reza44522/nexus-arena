-- ═══════════════════════════════════════════════════════════════════
--  NEXUS ARENA — 02) ایندکس‌های عملکردی
--  اجرا در: Supabase Dashboard → SQL Editor
--  • همه ایندکس‌ها IF NOT EXISTS هستند → اجرای مکرر بی‌خطر است.
--  • اگر جدول یا ستونی وجود نداشته باشد، آن مورد با NOTICE رد می‌شود
--    و بقیه ایندکس‌ها ساخته می‌شوند.
-- ═══════════════════════════════════════════════════════════════════

do $$
declare
  rec record;
begin
  for rec in
    select * from (values
      -- هویت و کاربران
      ('profiles',              'idx_nx_profiles_role',        '(role)'),
      ('profiles',              'idx_nx_profiles_created',     '(created_at desc)'),
      ('profiles',              'idx_nx_profiles_status',      '(status)'),

      -- کشورها
      ('player_countries',      'idx_nx_pc_user',              '(user_id)'),

      -- اعلان‌ها
      ('notifications',         'idx_nx_notif_user_time',      '(user_id, created_at desc)'),
      ('notification_reads',    'idx_nx_notif_reads_user',     '(user_id)'),

      -- جنگ
      ('war_matches',           'idx_nx_war_status',           '(status)'),
      ('war_matches',           'idx_nx_war_created',          '(created_at desc)'),
      ('war_matches',           'idx_nx_war_attacker',         '(attacker_country)'),
      ('war_matches',           'idx_nx_war_defender',         '(defender_country)'),
      ('war_matches',           'idx_nx_war_scheduled',        '(scheduled_at)'),
      ('sanctions',             'idx_nx_sanctions_created',    '(created_at desc)'),
      ('sanctions',             'idx_nx_sanctions_defender',   '(defender_country)'),
      ('spy_ops',               'idx_nx_spy_created',          '(created_at desc)'),

      -- اتحادها
      ('alliances',             'idx_nx_alliances_created',    '(created_at desc)'),
      ('alliance_members',      'idx_nx_am_alliance',          '(alliance_id)'),
      ('alliance_members',      'idx_nx_am_user',              '(user_id)'),
      ('alliance_messages',     'idx_nx_amsg_alliance',        '(alliance_id, created_at desc)'),

      -- اجتماعی
      ('group_messages',        'idx_nx_gmsg_group',           '(group_id, created_at desc)'),
      ('private_messages',      'idx_nx_pmsg_created',         '(created_at desc)'),
      ('reports',               'idx_nx_reports_status',       '(status)'),

      -- محتوا
      ('news_posts',            'idx_nx_news_created',         '(created_at desc)'),
      ('news_posts',            'idx_nx_news_status',          '(status)'),
      ('news_comments',         'idx_nx_ncomment_post',        '(post_id)'),
      ('statements',            'idx_nx_statements_created',   '(created_at desc)'),

      -- رویدادها
      ('tournaments',           'idx_nx_tournaments_status',   '(status)'),
      ('tournament_registrations','idx_nx_treg_tour',          '(tournament_id)'),

      -- بازار / اقتصاد
      ('resource_prices',       'idx_nx_rp_symbol',            '(symbol)'),

      -- پشتیبانی
      ('tickets',               'idx_nx_tickets_status',       '(status)'),
      ('tickets',               'idx_nx_tickets_user',         '(user_id)')
    ) as t(tbl, idx, cols)
  loop
    begin
      if to_regclass('public.' || rec.tbl) is not null then
        execute format(
          'create index if not exists %I on public.%I %s',
          rec.idx, rec.tbl, rec.cols
        );
      else
        raise notice 'skip (table missing): %', rec.tbl;
      end if;
    exception
      when others then
        raise notice 'skip index % on % → %', rec.idx, rec.tbl, sqlerrm;
    end;
  end loop;
end $$;

do $$ begin
  raise notice '✅ بررسی ایندکس‌ها تمام شد. برای دیدن نتیجه: select * from pg_indexes where schemaname = ''public'';';
end $$;
