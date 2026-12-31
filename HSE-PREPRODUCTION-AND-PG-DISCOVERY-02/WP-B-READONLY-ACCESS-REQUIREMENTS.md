# WP-B 生产 PostgreSQL 只读访问最小权限申请清单

## 1. 云账号侧（仅查实例资产，不读业务数据）

需要项目所有者/腾讯云主账号授予的最小只读权限（二选一）：

- 托管策略：`QcloudPostgreSQLReadOnlyAccess`（只读）；
- 或自定义 CAM 策略仅允许：
  - `postgres:DescribeDBInstances`
  - `postgres:DescribeDBInstanceAttribute`
  - `postgres:DescribeBackups`
  - `postgres:DescribeDBInstanceMonitor`
  - `vpc:DescribeVpcs`、`vpc:DescribeSubnets`、`vpc:DescribeSecurityGroups`（仅用于确认网络接入位置）

禁止授予：写操作、创建/删除实例、修改参数、重置密码、备份恢复、网络变更。

## 2. 数据库侧（若实例存在）

建议创建独立只读账号（示例名称 `hse_readonly_audit`），最小权限：

```sql
-- 由 DBA 执行；本脚本仅作为申请模板，本轮未在生产执行
CREATE ROLE hse_readonly_audit LOGIN PASSWORD '<由DBA单独交付的强密码>';
ALTER ROLE hse_readonly_audit SET default_transaction_read_only = on;
GRANT CONNECT ON DATABASE <生产库名> TO hse_readonly_audit;
GRANT USAGE ON SCHEMA public TO hse_readonly_audit;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO hse_readonly_audit;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO hse_readonly_audit;
```

要求：

- 仅 `CONNECT/USAGE/SELECT`，无 `INSERT/UPDATE/DELETE/TRUNCATE/CREATE/ALTER/DROP`；
- 禁止 `SUPERUSER`、`CREATEROLE`、`CREATEDB`；
- 强制会话只读（`default_transaction_read_only=on`）；
- 连接来源限制为审计白名单出口 IP；通过 TLS 连接；
- 密码、连接串不写入仓库、日志、聊天或公开证据。

## 3. 拿到权限后的执行顺序

1. 云账号只读查询：实例 ID、地域、版本、状态、VPC/子网、内网/外网地址、备份配置、是否开启 SSL。
2. 如实例存在：使用只读账号连接，先执行 `WP-C-READONLY-SQL.sql`（仅 `SELECT`/`BEGIN READ ONLY`/`ROLLBACK`），保留原始 stdout、stderr、退出码。
3. 若实例不存在：记录 `PRODUCTION_POSTGRESQL_INSTANCE=NOT_FOUND`（需以云账号查询结果为依据），再提交创建申请：
   - 规格建议：腾讯云 PostgreSQL 16/17，2C4G 起步（生产数据量/并发测量后再定），50–100GB SSD、同 VPC 内网访问、自动备份 7 天、主备高可用（若预算允许）；
   - 网络：与 HSE Express 同 VPC/子网，仅安全组内网放行 5432；
   - 费用：以腾讯云当期报价为准，本文件不做金额承诺；创建前必须由所有者审批。

## 4. 当前阻断

- 未获得腾讯云 CAM 只读权限 → `CLOUD_INVENTORY_BLOCKED`；
- 未获得生产 PG 只读账号 → 生产 Schema 兼容性审计无法开始；
- 以上均属于 `EXTERNAL_APPROVAL_REQUIRED`，DeepSeek 无法自行获取或绕过。
