# WP-A 默认管理员清除与历史库采纳门禁

## 默认管理员清除
- `sql/auth_schema.sql` 删除原固定 `admin` + `admin123` + 固定 bcrypt + `ON CONFLICT DO UPDATE` 初始化块，仅保留空表状态 SELECT。
- `tools/build-baseline-migration.cjs` 增加凭据/破坏性 DML guard：禁止 `admin123`、bcrypt 字面量、`INSERT INTO users/employee`、`UPDATE users password_hash`、`UPDATE employee SET`、`DELETE FROM`、`TRUNCATE`、残留 `ON CONFLICT DO UPDATE`。
- 新增一次性 `server/db/bootstrap-admin.cjs`：`--confirm-db` 与环境库名一致；与迁移器一致的测试库/非 5432/回环安全校验；密码只能隐藏 TTY 或一次性环境注入，读取即从进程环境删除；12–128 位且至少三类字符；事务 + advisory lock；拒绝已有管理员或用户名冲突；不打印密码、哈希、JWT；创建 `role=admin, must_change_password=true`。

## 历史库结构指纹门禁
- `server/db/migrations/schema-fingerprint.json`：198 业务表、3540 列、198 主键、58 外键、53 唯一约束、973 索引；来源为干净基线与 199 表历史库的兼容交集。
- `run-migrations.cjs` 状态分类：`FRESH_EMPTY`、`COMPLETE_LEGACY_WITHOUT_LEDGER`、`PARTIAL_OR_INCOMPATIBLE`、`PARTIAL_INITIALIZATION`、`COMPLETE_LEGACY_WITH_PARTIAL_LEDGER` 等。
- 完整历史库仅指纹 `ok` 时允许在单事务登记 000 `[adopted-legacy]`；部分/不兼容/已有部分账本库在创建 ledger 或任何 DDL 前失败。`--status` 严格只读，不创建/修改账本。

## 实测矩阵（22/22 PASS）
| 场景 | 结果 |
| --- | --- |
| 空库 `--status` | 只读 `FRESH_EMPTY`，无账本，对象前后哈希一致 |
| 空库 `--up` | exit 0，200 表、9 条 ledger、`users=0`，无默认可登录管理员 |
| 空库重复 `--up` | exit 0，对象哈希与 ledger 稳定 |
| 未 bootstrap 登录 | 自选强密码与 `admin123` 均 401 |
| bootstrap 错误/生产库名、5432、弱密码、重复执行、--confirm-db 缺失/不匹配 | 全部非 0 拒绝且对象哈希不变；日志无密码/哈希 |
| bootstrap 首次创建 | 创建单个 admin，`must_change_password=true`，可登录且签发 Token |
| 完整 198 表历史库 `--status` | 只读，`COMPLETE_LEGACY_WITHOUT_LEDGER`，指纹 ok，无账本 |
| 完整历史库 `--up` | 000 指纹零差异采纳，001/005–011 应用，共 9 条 ledger |
| 历史库重复 `--up` | exit 0，对象哈希不变 |
| 缺关键表/缺关键列/缺唯一约束/缺所需索引 | 全部 fail-closed，exit 1，零对象变化、无 ledger |
| 已有业务数据部分库（2 行） | exit 1，表/对象哈希与行数据哈希前后一致，无 DDL/DML |
| 完整库但部分账本（仅 001） | exit 1（SHA/账本门禁），零对象变化 |
| SHA256 篡改 001 | exit 1，拒绝执行，对象哈希不变 |
| 001 中途失败 | 事务回滚，无 `training_activity_records`/`idx_tar_batch_no`，ledger 仅 000；修复后恢复至 9 条 |

原始日志：`logs/wp-a-b-matrix.log`、`logs/wp-ab/`，结构化结果：`evidence/wp-a-b-matrix.json`。
