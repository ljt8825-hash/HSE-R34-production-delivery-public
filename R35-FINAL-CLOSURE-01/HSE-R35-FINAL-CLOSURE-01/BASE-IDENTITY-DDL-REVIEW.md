# BASE-IDENTITY-DDL-REVIEW：BASE 身份表权威 DDL 确认清单

> 状态：`EXTERNAL_APPROVAL_REQUIRED`。本轮为只读静态分析，未连接生产数据库，未读取生产元数据，未执行任何 DDL。以下条目均需 DBA/业务负责人以权威 DDL 与只读核查结果确认。

## 1. 依赖结论

- 候选迁移脚本（001/059/060/061）**不创建、不修改** BASE 身份表；仅将其 `id` 列作为外键/引用目标依赖。
- 契约文件：`server/db/migrations/r07/059_r07_r04_baseline.contract.json`。
- 迁移器前检 `scripts/deploy/r07-r04-baseline-precheck.cjs` 仅检查相关列存在与类型（`public.users(id)` 类型 `integer|bigint`，`public.employee(id)` 类型 `bigint|integer`），**不验证主键/唯一约束、数据完整性、权限或扩展**；这些必须由 DBA 用权威 DDL 与只读查询确认。
- 未发现最终迁移脚本创建 `public.users`/`public.employee`；若生产缺少 BASE 表或主键/唯一约束，迁移将失败或 FK 创建失败，不能由本轮自行补建 BASE。

## 2. BASE 表权威 DDL 确认清单

| 检查项 | 候选契约/迁移依赖 | 权威 DDL 要求 | 生产实况（DBA 填，`NOT_CONFIRMED`） | 结论 |
| --- | --- | --- | --- | --- |
| `public.users` 存在且为表 | 多项迁移引用 `users(id)` | 权威 DDL 明确 schema/表名/所有者 | NOT_CONFIRMED |  |
| `public.users.id` 类型 | `integer` 或 `bigint`（契约） | 与实际 DDL 完全一致；不得隐式转换导致 FK 类型不匹配 | NOT_CONFIRMED |  |
| `public.users.id` 是否主键 | 作为 FK 目标需 PK 或 UNIQUE | 明确 `PRIMARY KEY` 或 `UNIQUE` 约束及约束名 | NOT_CONFIRMED |  |
| `public.users.id` 非空/生成策略 | 由 BASE DDL 定义 | 确认 `NOT NULL`、序列/identity/默认值策略 | NOT_CONFIRMED |  |
| `public.employee` 存在且为表 | 多项迁移引用 `employee(id)` | 权威 DDL 明确 schema/表名/所有者 | NOT_CONFIRMED |  |
| `public.employee.id` 类型 | `bigint` 或 `integer`（契约） | 与实际 DDL 完全一致；确认与 `users.id` 映射关系（如有） | NOT_CONFIRMED |  |
| `public.employee.id` 是否主键 | 作为 FK 目标需 PK 或 UNIQUE | 明确 `PRIMARY KEY` 或 `UNIQUE` 约束及约束名 | NOT_CONFIRMED |  |
| 外键引用列与数据一致性 | 子表对 `users(id)`/`employee(id)` 建 FK | 权威 DDL 确认被引用列无重复/空值；现有数据可满足 FK | NOT_CONFIRMED |  |
| 表所有权与迁移账号权限 | 迁移账号需在目标 schema 建表/加 FK | 确认迁移账号拥有目标 schema 权限；不得使用超级用户应用账号 | NOT_CONFIRMED |  |
| 现有表/列/索引命名冲突 | 001/059/061 创建新表和新约束 | 检查是否已有同名表/约束/索引或不同结构对象 | NOT_CONFIRMED |  |
| 对 BASE 表的变更限制 | 迁移和业务不得 ALTER BASE | 确认本轮迁移不修改 BASE；如生产 BASE 与权威 DDL 不一致，另立变更单 | NOT_CONFIRMED |  |
| Row Level Security/授权 | 应用角色仅按业务权限访问 | 确认 BASE 表是否启用 RLS、授权对象和默认权限 | NOT_CONFIRMED |  |
| 备份/恢复覆盖 | 备份必须覆盖 BASE 表与序列 | 确认生产备份策略包含 `public.users`/`public.employee` 及依赖序列 | NOT_CONFIRMED |  |

## 3. 需 DBA 提供的权威 DDL 与只读证据

1. `pg_dump --schema-only` 或等价权威 DDL 中 `public.users`、`public.employee` 定义（含主键、唯一、索引、默认值、触发器、RLS）。
2. `information_schema.columns`、`pg_constraint`、`pg_indexes`、`pg_class.relowner` 的只读查询结果。
3. 现有表数据量与重复/空值检查：
   - `SELECT COUNT(*) AS total, COUNT(DISTINCT id) AS distinct_id, COUNT(*) FILTER (WHERE id IS NULL) AS nulls FROM public.users;`
   - `SELECT COUNT(*) AS total, COUNT(DISTINCT id) AS distinct_id, COUNT(*) FILTER (WHERE id IS NULL) AS nulls FROM public.employee;`
   - 以上查询本轮未执行，需 DBA 在授权只读窗口执行并保存结果。
4. 现有引用 BASE 的 FK 约束清单与命名规则，确认候选迁移新增约束不会命名冲突。
5. 迁移完成后对 BASE 表只读校验：记录数/校验和前后一致、BASE 对象未被修改（表定义哈希或 DDL 对比一致）。

## 4. 差异处置原则

- 若生产 BASE DDL 与契约类型不一致：**暂停迁移**，提交独立 DDL 变更方案与回滚方案，由 DBA/业务负责人批准后另行执行；不得在迁移脚本中夹带修改 BASE。
- 若缺少 PK/UNIQUE：迁移将无法建立 FK，需先补齐约束；是否可在生产补约束由 DBA 评估锁表/数据风险并签字确认。
- 若存在重名对象或历史遗留表：由 DBA 提供对象定义与处置意见，禁止直接 DROP/覆盖。
- 本轮未修改任何 BASE DDL、迁移脚本或业务 Schema。

## 5. 签字确认

| 确认项 | 结果 | 证据/说明 |
| --- | --- | --- |
| 权威 DDL 已提供并与契约比对 | PASS/FAIL/NOT_CONFIRMED |  |
| `users.id` / `employee.id` 类型、PK/UNIQUE、非空确认 | PASS/FAIL/NOT_CONFIRMED |  |
| 现有数据满足 FK 前置条件 | PASS/FAIL/NOT_CONFIRMED |  |
| 迁移账号权限满足且最小化 | PASS/FAIL/NOT_CONFIRMED |  |
| 禁止修改 BASE 的边界确认 | PASS/FAIL/NOT_CONFIRMED |  |

DBA 签字：______________  日期：______________  
业务负责人签字：______________  日期：______________