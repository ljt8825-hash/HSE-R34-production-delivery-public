-- R05 WP-C 最小权限 NOLOGIN 组角色脚本（纯标准 SQL，可用 pg client 或 psql 执行）
--
-- 角色命名：
--   由会话 GUC `r05.role_prefix` 指定前缀（默认 r05_hse_），后缀固定：
--     <prefix>app_runtime    —— 运行时组角色（生产前缀 hse_ => hse_app_runtime）
--     <prefix>backup_reader  —— 只读备份组角色（生产前缀 hse_ => hse_backup_reader）
--     <prefix>migrator       —— 迁移窗口组角色（生产前缀 hse_ => hse_migrator）
--   本脚本仅创建 NOLOGIN / NOSUPERUSER / NOCREATEDB / NOCREATEROLE / NOBYPASSRLS 组角色；
--   生产上线时由运维创建独立 LOGIN 角色并在部署窗口 GRANT 给对应运维/服务登录账号（密码不入库脚本）。
--
-- 权限口径（幂等：每次先 REVOKE 三个角色的表/序列/库/Schema 旧权限再按精确矩阵授权）：
--   - schema_migrations：app_runtime 仅 SELECT（绝不 INSERT/UPDATE/DELETE/DDL）；
--   - 追加型审计表（r04_hazard_transition_audit、r04_biz_review_audit、r05_biz_review_audit、sys_operation_log、r05_migration_run_log）：
--     app_runtime 仅 SELECT, INSERT（无 UPDATE / 无 DELETE）；审计表存在与否均可安全执行（按 pg_tables 实表循环）。
--   - token_blacklist：app_runtime 仅 SELECT, INSERT。
--     代码实证：server/middleware/auth.js:70 为 INSERT ... ON CONFLICT DO NOTHING，:56/:240 为 SELECT；
--     auth.js:78-84 cleanupBlacklist() 含 DELETE FROM token_blacklist WHERE expires_at < NOW()，但全仓检索确认
--     cleanupBlacklist 在生产代码中从未被调度/调用（仅测试 mock 引用）。因此运行角色默认不授予 DELETE；
--     若后续运维启用定期清理，必须使用独立维护角色执行，严禁给 app_runtime 放开 DELETE。
--   - 普通业务表：默认 SELECT, INSERT, UPDATE（软删/作废走 UPDATE record_status/is_deleted/bind_status）；
--     仅当显式设置 r05.allow_delete_tables（逗号分隔表白名单，且不得含审计/黑名单/账本表）时才追加 DELETE。
--   - 序列：对有 INSERT 权限表的属主序列授予 app_runtime USAGE, SELECT（保障 serial/bigserial INSERT 可用）；
--     backup_reader 对所有表和序列仅 SELECT（满足 pg_dump 读取表数据与 sequence last_value）。
--   - migrator 组角色：GRANT USAGE, CREATE ON SCHEMA public + 全表 ALL PRIVILEGES + 全序列 ALL。
--     注意：PostgreSQL 中 ALTER/DROP TABLE 要求「表所有者」而非普通 GRANT ALL；生产部署窗口应由表所有者执行迁移，
--     或将迁移登录账号加入表所有者角色（migrator 登录账号仅在部署窗口启用，部署完成立即禁用/回收成员关系）。
--
-- 安全保护：若同名角色已存在且为 LOGIN 或 SUPERUSER（如既有 hse_app），立即抛错拒绝修改，绝不接管既有账号。

DO $$
DECLARE
  prefix text := coalesce(nullif(current_setting('r05.role_prefix', true), ''), 'r05_hse_');
  delete_list_raw text := coalesce(current_setting('r05.allow_delete_tables', true), '');
  r_app text;
  r_bak text;
  r_mig text;
  rn text;
  v_tbl record;
  v_seq record;
  privs text;
  owner_tbl text;
  insert_tables text[] := ARRAY[]::text[];
  delete_tables text[] := ARRAY[]::text[];
  item text;
BEGIN
  IF prefix !~ '^[a-z][a-z0-9_]*$' THEN
    RAISE EXCEPTION '非法 role_prefix: %（必须匹配 ^[a-z][a-z0-9_]*$）', prefix;
  END IF;

  r_app := prefix || 'app_runtime';
  r_bak := prefix || 'backup_reader';
  r_mig := prefix || 'migrator';

  FOR item IN SELECT trim(x) FROM unnest(string_to_array(delete_list_raw, ',')) AS x LOOP
    CONTINUE WHEN item = '';
    IF item !~ '^[a-z_][a-z0-9_]*$' THEN
      RAISE EXCEPTION '非法 allow_delete_tables 表名: %', item;
    END IF;
    IF item IN ('schema_migrations', 'token_blacklist', 'r04_hazard_transition_audit', 'r04_biz_review_audit', 'r05_biz_review_audit', 'sys_operation_log', 'r05_migration_run_log') THEN
      RAISE EXCEPTION '禁止给审计/账本/令牌黑名单表 % 配置运行 DELETE 白名单', item;
    END IF;
    delete_tables := array_append(delete_tables, item);
  END LOOP;

  -- 1. 创建或校验 NOLOGIN 组角色
  FOREACH rn IN ARRAY ARRAY[r_app, r_bak, r_mig] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = rn) THEN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = rn AND (rolcanlogin OR rolsuper OR rolcreaterole)) THEN
        RAISE EXCEPTION '角色 % 已存在且具有 LOGIN/SUPERUSER/CREATEROLE 属性，拒绝接管修改', rn;
      END IF;
    ELSE
      EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS', rn);
    END IF;
  END LOOP;

  -- 2. 数据库与 schema 级权限
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM %I, %I, %I', current_database(), r_app, r_bak, r_mig);
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO %I, %I, %I', current_database(), r_app, r_bak, r_mig);

  EXECUTE format('REVOKE ALL ON SCHEMA public FROM %I, %I, %I', r_app, r_bak, r_mig);
  EXECUTE format('GRANT USAGE ON SCHEMA public TO %I, %I', r_app, r_bak);
  EXECUTE format('GRANT USAGE, CREATE ON SCHEMA public TO %I', r_mig);

  -- 3. 逐表精确授权
  FOR v_tbl IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I, %I, %I', v_tbl.tablename, r_app, r_bak, r_mig);

    IF v_tbl.tablename = 'schema_migrations' THEN
      privs := 'SELECT';
    ELSIF v_tbl.tablename IN ('r04_hazard_transition_audit', 'r04_biz_review_audit', 'r05_biz_review_audit', 'sys_operation_log', 'r05_migration_run_log', 'token_blacklist') THEN
      privs := 'SELECT, INSERT';
    ELSE
      IF v_tbl.tablename = ANY(delete_tables) THEN
        privs := 'SELECT, INSERT, UPDATE, DELETE';
      ELSE
        privs := 'SELECT, INSERT, UPDATE';
      END IF;
    END IF;

    IF position('INSERT' IN privs) > 0 THEN
      insert_tables := array_append(insert_tables, v_tbl.tablename);
    END IF;

    EXECUTE format('GRANT %s ON TABLE public.%I TO %I', privs, v_tbl.tablename, r_app);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO %I', v_tbl.tablename, r_bak);
    EXECUTE format('GRANT ALL PRIVILEGES ON TABLE public.%I TO %I', v_tbl.tablename, r_mig);
  END LOOP;

  -- 4. 序列权限
  FOR v_seq IN SELECT sequencename FROM pg_sequences WHERE schemaname = 'public' ORDER BY sequencename LOOP
    EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM %I, %I, %I', v_seq.sequencename, r_app, r_bak, r_mig);

    SELECT own_cls.relname INTO owner_tbl
    FROM pg_class seq_cls
    JOIN pg_depend dep ON dep.objid = seq_cls.oid AND dep.deptype IN ('a', 'i')
    JOIN pg_class own_cls ON own_cls.oid = dep.refobjid
    WHERE seq_cls.relname = v_seq.sequencename AND seq_cls.relkind = 'S' AND own_cls.relnamespace = 'public'::regnamespace
    LIMIT 1;

    IF owner_tbl IS NOT NULL AND owner_tbl = ANY(insert_tables) THEN
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE public.%I TO %I', v_seq.sequencename, r_app);
    END IF;
    EXECUTE format('GRANT SELECT ON SEQUENCE public.%I TO %I', v_seq.sequencename, r_bak);
    EXECUTE format('GRANT ALL PRIVILEGES ON SEQUENCE public.%I TO %I', v_seq.sequencename, r_mig);
    owner_tbl := NULL;
  END LOOP;

  RAISE NOTICE 'R05 least-privilege roles applied in db=%: %, %, % (insert-capable tables=%, delete-whitelist=%)',
    current_database(), r_app, r_bak, r_mig, array_length(insert_tables, 1), coalesce(array_length(delete_tables, 1), 0);
END $$;
