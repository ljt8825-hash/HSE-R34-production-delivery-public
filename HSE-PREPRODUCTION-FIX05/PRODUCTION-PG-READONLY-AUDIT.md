# FIX05 生产 PostgreSQL 只读审计说明

状态：`LOCAL_EXECUTION_PASSED` / `PRODUCTION_AUDIT_NOT_RUN`
适用基线：`304c544d41fdf8057723e3ab0966da65befb1cdf`
SQL 文件：`PRODUCTION-PG-READONLY-AUDIT.sql`（由 `deploy/fix05/build-readonly-audit-sql.cjs` 从基线 `schema-fingerprint.json` 和 9 个核心迁移文件 SHA256 生成）

## 1. 执行方式与安全边界

1. 只使用生产数据库**只读账号**，在只读事务中执行：`psql "host=... port=... dbname=... user=... sslmode=require" -v ON_ERROR_STOP=1 -f PRODUCTION-PG-READONLY-AUDIT.sql`。
2. 文件仅包含 `SELECT` / `WITH ... SELECT` 与系统目录只读查询，不创建临时表、函数，不执行 `INSERT/UPDATE/DELETE/DDL`。
3. 结果重定向保存为 `production-readonly-audit-result.txt`，作为后续兼容性判定的唯一依据；本报告当前不包含真实生产库执行结果。
4. 任何一条语句报错、连接被拒或权限不足，均视为审计未完成，不得据此宣布生产库兼容。

## 2. 每条检查的目的、预期结果与异常判定

### 2.1 实例与结构基线（A 组）

| check_id | 目的 | 预期结果 | 异常判定/动作 |
|---|---|---|---|
| A1_SERVER_INFO | 读取版本、库名、角色、地址、只读状态、采样时间 | 只读事务，记录完整 | 非只读事务、库/角色不符 → 停止审计并核查连接串 |
| A2_SCHEMAS | public schema 归属 | public 存在且 owner 符合运维口径 | 不存在或 owner 异常 → DBA 确认 |
| A3_SCHEMA_SIZE | public 表数量与总占用 | 作为容量基线记录 | 仅记录，用于容量与备份评估 |
| A4_PUBLIC_TABLES | 列出全部 public 普通表/分区、估算行数、大小、RLS | 返回完整表清单 | 表数量显著少于预期或存在未解释表 → 记录 |
| A5_LEDGER_COLUMNS | 检查 `schema_migrations` 列结构 | 与 `schema-fingerprint.json` 账本列一致（version/name/checksum/applied_at 等） | 缺失/类型不符 → `INCOMPATIBLE`，不得直接跑迁移 |
| A6_LEDGER_ROWS_XML | 以 XML 安全输出 `schema_migrations` 已登记迁移行 | 行集合应与 9 个核心迁移的审批/账本计划对齐 | 存在未知版本、缺版本、校验和不符 → 需 DBA 处置 |
| A7_EXPECTED_TABLES | 逐表核对 200 张期望表（199 业务表 + schema_migrations）是否存在 | 全部 `PRESENT` | 任一 `MISSING_TABLE` → 生产库不满足当前 000–011 指纹，禁止执行迁移 |
| A7B_EXPECTED_TABLE_SUMMARY | 汇总期望/存在/缺失/额外表数量 | `missing_tables=0` 且 `unexpected_extra_tables=0` | 任一非 0 → `PARTIAL_OR_INCOMPATIBLE`，需先形成差异表与兼容方案 |
| A7C_UNEXPECTED_TABLES | 列出不在指纹内的额外 public 表 | 0 行 | 任一额外表 → `run-migrations.cjs` 的完整指纹比较 fail-closed，逐表确认归属 |
| A8_CORE_COLUMN_DIFFS | 核对 420 个核心表期望列（名称/顺序/类型/长度/可空/默认值）差异 | 0 行 | 任一 `MISSING_COLUMN`/`TYPE_MISMATCH`/`NULLABILITY_MISMATCH`/`DEFAULT_MISMATCH` → 不兼容，按差异出迁移/补偿方案 |
| A8B_CORE_COLUMN_SUMMARY | 汇总核心列检查数、通过数、差异数 | `diff_count=0` | 非 0 → 禁止迁移 |
| A9_CORE_INDEX_MISSING | 核对 138 个核心期望索引 | 0 行 | 任一缺失 → 唯一约束/性能风险，需补索引方案；唯一索引缺失需先查重复数据 |
| A9B_CORE_INDEX_SUMMARY | 汇总索引总数/存在/缺失 | `missing_indexes=0` | 非 0 → 不兼容 |
| A10_CORE_CONSTRAINTS | 列出核心表 PK/UNIQUE/FK/CHECK 约束定义 | 与迁移定义一致 | 缺失/定义不符 → 记录并评估写入与级联风险 |
| A11_AUDIT_COMPLETED | 审计完成标记 | 返回 `AUDIT_COMPLETED` 与时间 | 未返回 → 审计中断，结果无效 |

### 2.2 数据质量与冲突风险（D 组，全部只读）

| check_id | 目的 | 预期结果 | 异常判定/动作 |
|---|---|---|---|
| D01_USERS_ORPHAN_EMPLOYEE | users.employee_id 指向不存在 employee | 0 行 | 存在孤儿 → 先补员工或置空方案，不得直接加 FK |
| D02_DUP_USERS_EMPLOYEE_ID | 多个用户绑定同一 employee_id | 0 行 | 存在重复 → 先清理/人工确认一人一号 |
| D03_DUP_USERS_USERNAME | username 重复 | 0 行 | 存在重复 → 与唯一约束兼容性冲突，先清理 |
| D04_WX_ACTIVE_BINDING_MISMATCH | 活跃微信绑定指向不存在/非活跃用户或员工 | 0 行 | 存在 → 修正绑定，避免登录/权限错配 |
| D05_DUP_WX_APPID_OPENID | 同一 appid+openid 多条活跃绑定 | 0 行 | 存在 → 先解绑/合并，不能直接加唯一索引 |
| D06_DUP_EMPLOYEE_CODE | employee_code 重复 | 0 行 | 存在 → 影响 legacy 员工精确解析与绑定 |
| D07_DUP_EMPLOYEE_PHONE | phone 重复 | 0 行 | 存在 → 手机号身份配对不可唯一，需业务确认 |
| D08_USER_PHONE_EMPLOYEE_MISMATCH | users.phone 与 employee.phone 不一致 | 0 行 | 存在 → 核查是否历史脏数据，影响登录/员工映射 |
| D09_DUP_HAZARDS_CLIENT_REQUEST_ID | hazards 中非空 client_request_id 重复 | 0 行 | 存在 → 幂等键失效，需先消歧 |
| D10_DUP_GIR_CLIENT_REQUEST_ID | grid_inspection_records 中 client_request_id 重复 | 0 行 | 存在 → 幂等/去重风险 |
| D11_DUP_ATTACHMENT_OBJECT_KEY | biz_attachments.object_key 重复 | 0 行 | 存在 → 对象存储覆盖/引用风险，先清理再建唯一约束 |
| D12_ATTACHMENT_ORPHAN_UPLOADER | 附件 uploader_user_id 无对应用户 | 0 行 | 存在 → 核查历史用户删除/导入数据 |
| D13_DUP_HAZARD_VERSIONS | hazard_versions 同一隐患同一版本号重复 | 0 行 | 存在 → 唯一索引迁移失败风险 |
| D14_HAZARD_VERSION_ORPHAN | hazard_versions 指向不存在 hazard | 0 行 | 存在 → 外键/清理风险 |
| D15_OUTBOX_ACTIVE_DUP | 同一业务对象存在多条未终态 Outbox 事件 | 0 行（或说明预期并行事件类型） | 存在 → Worker 重复投递/乱序风险，需评估事件键设计 |
| D16_HAZARDS_ORPHAN_INSPECTION | hazards.inspection_record_id 指向不存在巡检记录 | 0 行 | 存在 → 历史数据链路不完整，需业务确认 |
| D17_OUTBOX_STATUS_DISTRIBUTION | Outbox 各状态数量 | 仅记录基线 | 大量 pending/failed → 生产切换前先对账/清理方案 |
| D18_OUTBOX_RECENT_ERRORS | 最近 Outbox 错误摘要 | 仅记录（无敏感 payload） | 出现配置/鉴权/映射错误 → 飞书联调阻断项 |
| D19_LOGIN_ATTEMPTS_SUMMARY | login_attempts 总量、时间范围、按用户名聚合 | 仅记录基线 | 异常量/长期未清理 → 清理策略需单独审批 |
| D20_LOGIN_ATTEMPTS_TOP_USERNAMES | 登录尝试最多用户名 TOP | 仅记录基线 | 识别异常账号/暴力尝试，不修改数据 |
| D21_ATTACHMENT_STATUS_SUMMARY | 附件状态分布（staging/bound 等） | 仅记录基线 | 大量 staging/孤儿 → GC 策略与 COS 迁移范围评估 |
| D22_HAZARDS_COUNTS_ACTIVE_DELETED | 隐患有效/删除数量 | 仅记录基线 | 计数异常 → 数据质量复核 |
| D24_INVALID_INDEXES | 无效/未就绪索引 | 0 行 | 存在 → 需重建或 DBA 评估 |
| D25_NOT_VALID_CONSTRAINTS | NOT VALID 约束 | 0 行 | 存在 → 约束未覆盖历史数据，需补校验 |
| D26_SEQUENCE_BEHIND_RISK | 序列 last_value 与表 max(id) 的落后风险 | 0 行 | 存在 → 迁移/导入后会出现主键冲突，先修复序列（属只读风险识别，修复另行审批） |

说明：不包含 D23（编号保留，避免与既有审计编号混淆）。

## 3. 本地隔离验证证据

- 执行脚本：`deploy/fix05/validate-readonly-audit-sql.cjs`
- 证据：`evidence/readonly-audit-sql-validation.json`
- 验证内容：
  - 静态检查：仅 SELECT/WITH、无 DML/DDL/写系统函数；0 违规；
  - 在隔离 PG `127.0.0.1:55433` 的 `test_hse_fix03_safety`（205 张 public 表）与临时新建空库上执行全部语句，全部成功，事务在只读模式下运行；
  - 本地样本结果：`evidence/local-readonly-audit-full-report.txt`（截断长表清单，仅作格式与可用性样例，不代表生产结果）；
  - 验证中发现并修正 CASE 分支 bigint/text 类型冲突、validator 注释语法问题；所有缺失表/列查询通过 `to_regclass`/`information_schema.columns` + `query_to_xml` 常量 SQL 守卫，在空库返回 SKIP 而不报错。

## 4. 当前结论与限制

- `LOCAL_AUDIT_SQL_STATUS = PASS`（语法、只读性、空库/满库可执行性）。
- `PRODUCTION_READONLY_AUDIT_STATUS = NOT_RUN`：未获得生产只读账号/网络/DBA 窗口，未连接任何生产 PG。
- **不得宣称生产数据库兼容**。只有取得真实生产只读审计结果并逐项消解 A7/A8/A9/A10 与 D 组阻塞后，才可进入迁移执行方案审批。
