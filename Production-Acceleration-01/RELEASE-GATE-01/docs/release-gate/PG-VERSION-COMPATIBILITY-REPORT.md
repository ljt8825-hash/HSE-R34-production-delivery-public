# PostgreSQL 生产版本兼容性审查报告（HSE-RELEASE-GATE-01 / 任务 A）

- 审查基线：`84ebfeef978f4463885437c6ce66de6ab7103a31`（Tree `b5c63053b449cbb63a306e8b552d52b61fd4d2fc`）
- 审查方式：候选代码/SQL/部署文件与历史归档只读审查；未连接腾讯云生产库、未执行生产 DDL、未修改生产配置。
- 重要声明：**本机 PostgreSQL 17.10 仅用于隔离验证，不能代替腾讯云生产版本兼容性证明。**

## 1. 结论摘要

| 审查问题 | 结论 |
| --- | --- |
| 当前候选代码的 PostgreSQL 最低版本 | **PostgreSQL 16+**（由 `pg_input_is_valid()` 决定） |
| 是否仅依赖 PG17 专属语法 | 否；除 `pg_input_is_valid` 外未检出 PG17 专属语法 |
| 当前腾讯云生产 PostgreSQL 精确版本 | **`NOT_CONFIRMED`**；仓库历史证据倾向 17.10，但旧文档存在 15 的矛盾，且无当前只读 `SHOW server_version` 证据 |
| 若生产为 PG 16/17 | 当前候选语法兼容，但仍需核实 `pgcrypto` 扩展/权限、Schema、迁移执行窗口与备份恢复 |
| 若生产低于 PG 16 | 当前候选 `006` 与 `unified_schema.sql` 会在 `pg_input_is_valid` 处失败；需先按第 4 节最小兼容方案在本机/目标等价版本验证后再谈发布 |
| 本机 17.10 验证是否可代表生产 | **否**；只能证明候选在 PG17 上按测试路径可运行 |
| 是否阻断生产发布 | **是（P1 外部验证阻断）**：必须取得用户授权的生产只读版本/扩展/权限/Schema 证据并完成生产兼容性确认 |

## 2. 候选代码版本敏感特性清单

### 2.1 PostgreSQL 16+ 硬依赖

| 位置 | 语句/特性 | 版本要求 | 说明 |
| --- | --- | --- | --- |
| `server/db/migrations/006_r04_dual_deploy_audit_table.sql:69` | `pg_input_is_valid(btrim(detail::text), 'jsonb')` | **PG 16+** | 用于历史 `sys_operation_log.detail` TEXT→JSONB 转换边界校验；非法 JSON 以 `{"legacy_text": ...}` 保留 |
| `sql/unified_schema.sql:708` | `pg_input_is_valid(btrim(detail::text), 'jsonb')` | **PG 16+** | 与 006 对齐的历史库兼容转换；同样是硬依赖 |

> 结论：任何 PostgreSQL 15 及以下实例执行正式迁移链（或执行新版 `unified_schema.sql` 的兼容转换块）都会在函数不存在处报错；006 位于正式迁移第 6 个文件，迁移执行器会在该迁移事务内回滚并中止，不会自动降级或跳过。

### 2.2 其他版本敏感特性

| 位置 | 特性 | 最低版本 | 结论 |
| --- | --- | --- | --- |
| `server/db/migrations/001_r03_core_tables.sql:1,8`；`013_legacy_schema_upgrade_compat.sql:50`；`sql/unified_schema.sql:782,819` | `gen_random_uuid()` | PG 13+ 内置（001 注释明确写 PostgreSQL 13+） | 与 PG 16+ 当前最低要求不冲突；但旧 PG12 及以下需 pgcrypto 提供，非候选支持基线 |
| `sql/unified_schema.sql:12` | `CREATE EXTENSION IF NOT EXISTS pgcrypto;` | 扩展可用性依赖实例/发行版 | 即使 PG16+ 已内置 `gen_random_uuid()`，`unified_schema.sql` 初始化仍会执行该校验/创建；若生产角色无权限且扩展未安装，会在此报错 |
| `001`、`005`、`007`、`010`、`011`、`012`、`013`、`014` 等 | `ADD COLUMN IF NOT EXISTS` | PG 9.6+ | 兼容 PG13+ |
| `001`、`005`、`010`、`011`、`012`、`013`、`014` 等 | `CREATE INDEX IF NOT EXISTS` | PG 9.5+ | 兼容 PG13+ |
| `010_r04_mobile_v1_operations.sql:158,645` | `ON CONFLICT` | PG 9.5+ | 兼容 PG13+ |
| `010_r04_mobile_v1_operations.sql:289,294,304` 等 | `WITH ORDINALITY` | PG 9.4+ | 兼容 PG13+ |
| `server/workers/feishuOutboxWorker.js`（运行时 SQL） | `FOR UPDATE SKIP LOCKED`、`pg_advisory_xact_lock` | PG 9.5+ | 兼容 PG13+ |
| `006/009/013`、`sql/unified_schema.sql` | `ALTER TABLE ... ALTER COLUMN ... TYPE ... USING`、`UPDATE ...` 回填、`SET NOT NULL` | 旧版本即支持 | 非版本语法问题，但存在表重写/锁与维护窗口风险（见断点清单 P0-1/P1-2） |

**扫描范围说明：** 对 `server/db/migrations/*.sql` 与 `sql/unified_schema.sql` 检查了 `pg_input_is_valid`、`MERGE INTO`、`JSON_TABLE`、`IS JSON`、`jsonb_path_*`、`@?`、`pg_input_error_info`、`GENERATED ... AS IDENTITY`、`FILTER`、`SKIP LOCKED`、`ON CONFLICT`、`CREATE INDEX IF NOT EXISTS` 等版本敏感标记；`server/**/*.{js,cjs,sql}` 仅命中 `006` 中一处 `pg_input_is_valid`。未发现 PG17 专属语法；但仍应以目标生产实际版本和扩展清单为准。

## 3. 生产 PostgreSQL 版本证据核对

### 3.1 仓库内已有证据（均为历史/静态，不是当前实时生产查询）

| 证据 | 记载版本/信息 | 性质与局限 |
| --- | --- | --- |
| `docs/191副/③决策结论/2026-10-01_花名册导入失效根因与修复（PG17.10类型推断）.md` | 标题与正文明确“PostgreSQL 17.10 升级后参数类型推断失败”，并记录生产补入库 | 历史生产事件归档，说明当时生产为 17.10；不能证明此后未被降级/迁移 |
| `docs/191副/project_memory.md:174` | 记录“PostgreSQL 17.10 升级后参数类型推断更严格”及生产补入库事实 | 同一历史事件摘要 |
| `deploy/docker-compose.production.yml:186` | `image: postgres:17-alpine` | 这是仓库 compose 的镜像声明；由于 compose 启动的是本地新库且与腾讯云生产 PG 单权威冲突，**不能当作腾讯云生产实例版本证据** |
| 部分旧基线/交付文档（如 `项目公司HSE系统V1.0功能基线.md`、`项目交付说明.md`、`codebase_analysis_report_20260717.md:423`） | 写 PostgreSQL 15 | 旧文档口径，与 2026-10-01 归档冲突；不可据此判定当前生产为 15 |
| 本机隔离测试 | PostgreSQL 17.10（`127.0.0.1:55437`，Task04 证据） | 仅本机验证环境；**不能代替生产版本兼容性证明** |
| 生产实时证据 | 无（不允许未授权连接生产库） | 当前缺少 `SHOW server_version` 等只读结果 |

### 3.2 当前判定

- **无法从仓库现有证据确定腾讯云生产 PostgreSQL 当前精确版本。**
- 历史证据（2026-10-01 生产 PG17.10 类型推断事件）比旧文档的“PostgreSQL 15”更接近当前生产事实，且 compose 也 pin 17；但仍必须以生产只读查询确认，不能把“倾向 17.10”写成“已确认 17.10”。
- 若最终确认生产为 **PG 16 或 17**：当前候选的 `pg_input_is_valid` 可用；仍需确认 `pgcrypto` 是否已安装/可创建、迁移角色 DDL 权限、扩展与目标 Schema 情况。
- 若最终确认生产为 **PG 15 或更低**：当前候选不满足最低版本要求，禁止直接发布；需先按第 4 节进行最小兼容修复并在 PG15 等价环境（预发/本地 PG15 容器或独立 PG15 实例，且不安装到生产）验证，再由用户单独授权生产变更。

## 4. 若目标版本低于 PG 16 的最小兼容修复方案（仅方案，未应用、未在生产执行）

> 本方案不改变业务逻辑、不删除/覆盖历史数据、不使用 `DROP TABLE`/`DROP COLUMN`/`CASCADE`；目标是移除对 PG16+ `pg_input_is_valid()` 的硬依赖，使 `006` 与 `unified_schema.sql` 在 PG13–17 均可幂等执行。**本轮未修改候选业务 SQL；未在 PG15 实机验证；应用前必须先在目标低版本等价环境验证 15+15 项 JSONB 断言与重复执行幂等。**

### 4.1 最小补丁思路

1. 在 `006_r04_dual_deploy_audit_table.sql` 与 `sql/unified_schema.sql` 的转换块之前，创建一个幂等、异常安全的 JSONB 转换辅助函数（PL/pgSQL 自 PostgreSQL 9.0+ 可用）：

```sql
CREATE OR REPLACE FUNCTION public.hse_try_jsonb(p_text text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
AS $fn$
BEGIN
  IF p_text IS NULL THEN
    RETURN NULL;
  END IF;
  BEGIN
    RETURN p_text::jsonb;
  EXCEPTION WHEN others THEN
    RETURN NULL;
  END;
END;
$fn$;
```

2. 将 `006` 第 67–71 行与 `unified_schema.sql` 第 705–711 行的 `CASE` 改为仅调用辅助函数的安全表达式（保持“空串/NULL → NULL；合法对象/数组 → JSONB；普通文本/非法 `{`/`[` 文本 → `legacy_text` 原样保留”的现有语义）：

```sql
ALTER TABLE public.sys_operation_log
  ALTER COLUMN detail TYPE JSONB
  USING (
    CASE
      WHEN detail IS NULL OR btrim(detail::text) = '' THEN NULL
      WHEN btrim(detail::text) ~ '^[\[{]' THEN
        COALESCE(
          public.hse_try_jsonb(btrim(detail::text)),
          jsonb_build_object('legacy_text', detail::text)
        )
      ELSE jsonb_build_object('legacy_text', detail::text)
    END
  );
```

3. 保留现有 `information_schema.columns` 判断（只在旧列类型为 `text`/`character varying` 时转换），保留 `ALTER TABLE ... TYPE ... USING` 的整表转换语义，不新增 `DROP`/`CASCADE`，不删除旧列；重复执行时列已是 JSONB，不会再次进入转换分支，保持幂等。

### 4.2 边界行为核对点（须在目标版本等价环境重新验证）

| 输入 `detail` | 目标结果 |
| --- | --- |
| `NULL` | `NULL`（不生成 `legacy_text`） |
| 空字符串/纯空白 | `NULL`（沿用当前 006 语义） |
| `{"a":1}`、`[1,2]` | 正常转换 `jsonb` 对象/数组 |
| `普通历史文本` | `{"legacy_text":"普通历史文本"}` |
| `{not json`、`[broken`（以 `{`/`[` 开头但非法） | `{"legacy_text":"原文本完全一致"}`，迁移不失败 |
| 重复执行迁移 | 无异常、无覆盖、行数与原文保留；`schema_migrations` 不重复记账 |

### 4.3 版本分支选择建议

- 若生产确认 PG16+：**不应用本补丁**，保留当前已验证的 `pg_input_is_valid` 路径即可，避免无必要 DDL 变化。
- 若生产确认 PG15 或更低：在独立分支应用最小补丁，先在 PG15 等价环境（且不得连接生产）跑 Task04 的 `run-legacy-audit-jsonb-test.ps1` 完整断言与 `006` 独立路径，再生成候选提交；随后仍需经过生产克隆/预发演练与用户单独授权才能发布。**不得直接修改生产 SQL 或绕过迁移。**

## 5. 必须取得的只读生产信息清单（需用户单独授权）

> 以下均为只读 `SHOW`/`SELECT`，不得包含业务明细、个人信息或密钥；建议由有权限的只读账号执行并保存原始时间戳、执行人、连接目标（host/db）与输出。未取得前生产版本结论保持 `NOT_CONFIRMED`。

```sql
-- 1) 版本与实例身份
SHOW server_version;
SHOW server_version_num;
SELECT version(), current_database(), current_user, session_user, pg_is_in_recovery();

-- 2) 函数可用性（PG16+ 校验）
SELECT n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS args
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE p.proname IN ('pg_input_is_valid', 'gen_random_uuid')
ORDER BY 1,2;

-- 3) pgcrypto 扩展：已安装版本与可用版本
SELECT extname, extversion FROM pg_extension WHERE extname = 'pgcrypto';
SELECT name, default_version, installed_version
FROM pg_available_extensions WHERE name = 'pgcrypto';

-- 4) 迁移账号权限（是否可建函数/表/索引/改列/装扩展）
SELECT current_user, rolsuper, rolcreatedb, rolbypassrls
FROM pg_roles WHERE rolname = current_user;
SELECT has_database_privilege(current_user, current_database(), 'CREATE') AS can_create_in_db,
       has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_in_public;
SELECT has_database_privilege(current_user, current_database(), 'TEMP') AS can_temp;

-- 5) 关键对象现状（不读取业务内容）
SELECT to_regclass('public.schema_migrations') AS migrations_ledger;
SELECT to_regclass('public.sys_operation_log') AS sys_operation_log,
       to_regclass('public.legacy_migration_batches') AS legacy_migration_batches,
       to_regclass('public.import_logs') AS import_logs,
       to_regclass('public.file_records') AS file_records;
SELECT column_name, data_type, character_maximum_length, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'sys_operation_log'
ORDER BY ordinal_position;
SELECT version, name, sha256, applied_at
FROM public.schema_migrations ORDER BY version;  -- 仅当 to_regclass 非空时执行

-- 6) 运行时与数据库基础参数（只读）
SHOW timezone;
SELECT datname, pg_encoding_to_char(encoding) AS encoding, datcollate, datctype
FROM pg_database WHERE datname = current_database();
```

### 5.1 需同时取得的非 SQL 只读信息

- 腾讯云 PostgreSQL 实例规格、主备/高可用状态、自动备份策略、备份保留期、是否支持 PITR/按时间点恢复、最近一次可恢复备份时间。
- 当前数据库连接方式（内网/SSL 模式、是否强制 SSL、连接白名单）、当前应用/Worker 使用的数据库账号角色与权限边界。
- 当前生产 `safety_dashboard` 实际表清单与最近一次结构变更记录（只读导出，不包含业务行明细）。

### 5.2 判定规则

| 只读结果 | 判定 |
| --- | --- |
| `server_version_num >= 160000` 且 `pg_input_is_valid` 存在 | 当前候选语法兼容；继续检查 pgcrypto/权限/Schema/迁移演练 |
| `server_version_num < 160000` 或 `pg_input_is_valid` 不存在 | 当前候选不兼容；必须先按第 4 节形成并验证最小兼容补丁，禁止直接发布 |
| `pgcrypto` 未安装且当前账号无权限创建 | `unified_schema.sql` 初始化/兼容块可能失败；需 DBA 预装扩展或调整部署账号授权（授权变更） |
| 无 `CREATE`/`ALTER` 权限 | 迁移无法执行；需 DBA 授权或由 DBA 在审批窗口执行正式迁移 |
| `schema_migrations` 不存在/记录与候选迁移不一致 | 生产不是候选基线状态；必须先做 Schema 差异分析与生产克隆演练，不得直接跑迁移 |

## 6. 对发布门禁的结论

- 当前候选最低要求：**PostgreSQL 16+**；且依赖可用的 `pgcrypto` 扩展（至少 `unified_schema.sql` 初始化路径）。
- 生产当前精确版本：**`NOT_CONFIRMED`**；历史证据倾向 17.10，但不能替代实时只读核验。
- 生产发布前必须完成：第 5 节只读信息采集 → 版本/扩展/权限/Schema 兼容判定 → 如低于 16 则按第 4 节走最小兼容补丁及等价环境验证 → 生产克隆/预发迁移演练（另行授权）。
- **未取得生产只读证据前，不得将本机 PG 17.10 的 PASS 写成生产兼容性 PASS，不得执行任何生产 DDL。**
