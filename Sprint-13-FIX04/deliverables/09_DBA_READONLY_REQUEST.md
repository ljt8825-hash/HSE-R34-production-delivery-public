# 09 DBA 一次性只读提取请求（HSE-Sprint-13-FIX04）

> 目标：在不暴露生产秘密、不写入生产数据库的前提下，一次性取得生产 PostgreSQL 权威 Schema / 迁移账本证据，解除 `DATABASE_AUTHORITY_PASS=EXTERNAL_BLOCKED`。

## 请求对象与责任

- 执行人：具备腾讯云生产 PostgreSQL 只读权限的 DBA / 授权运维；
- 审核人：ChatGPT（项目总负责人/独立审核人）；
- 我方接口人：DeepSeek（执行负责人），负责校验输出、比对迁移矩阵并回执；
- 禁止：任何 DDL/DML/建表/迁移/GRANT/REVOKE、导出业务行明细、在工单/公开仓库中粘贴口令或连接串明文。

## 需交付文件（一次性）

1. `dba-readonly-extract.txt`：执行仓库 `deploy/fix04/dba-readonly-extract.sql` 的完整输出；
2. `prod-schema-fingerprint.json`：用只读账号运行 `deploy/fix04/db-schema-fingerprint.cjs --out prod-schema-fingerprint.json` 得到的 JSON（只含 schema 元数据与账本摘要）；
3. `sha256.txt`：上述两个文件的 SHA256 与文件大小；
4. 一页说明：连接方式（仅说明只读账号/网络通道，不含口令）、执行时间、PostgreSQL 版本、是否遇到权限不足。

## 执行命令（只读）

```bash
# 1) DBA SQL 提取（psql 只读账号）
psql -h <host> -p <port> -U <readonly_user> -d <database> -X -v ON_ERROR_STOP=1 \
  -f deploy/fix04/dba-readonly-extract.sql > dba-readonly-extract.txt

# 2) Schema 指纹（Node 18+/22，安装 pg 依赖后）
DB_HOST=<host> DB_PORT=<port> DB_NAME=<database> DB_USER=<readonly_user> DB_SSL=<true|false> \
  node deploy/fix04/db-schema-fingerprint.cjs --out prod-schema-fingerprint.json
```

> 注：第二条命令不含口令参数；口令通过只读环境变量/受控 secret 注入执行环境，禁止写入命令行历史或工单。

## 输出格式要求

- `dba-readonly-extract.txt` 必须包含脚本的 `=== SECTION 00 ... ===` 到 `=== DONE (READ-ONLY) ===` 全部 11 个分区；psql 退出码必须 0；不得截断 CSV 内容；
- `prod-schema-fingerprint.json` 必须包含 `identity.database == 目标库`、`readOnly:true`、`schemaFingerprint`（64 位 hex）、`summary` 与 `ledgerTables`；不得包含口令/连接串；
- 若脚本因生产版本/权限失败，请附完整原始错误输出与失败分区，不要手工伪造缺失分区。

## 验收标准

| 项 | 标准 |
|---|---|
| 只读性 | 输出含 `default_transaction_read_only=on` / `transaction_read_only=on`，脚本无 DDL/DML；DBA 工单确认只读账号执行 |
| 完整性 | 11 个分区全部存在；`schema_migrations`、`r04_legacy_migration_ledger`、`dual_deploy_audit` 存在与否明确；不存在时输出 NULL/仅缺失说明 |
| 迁移对照 | 能用输出逐条核对 `001/005/006/007/008/009/010` 是否已执行/对象是否兼容；8 项 `pending-approval` 与候选 FIX04 无新 DDL 的结论可判定 |
| 重复/风险 | Outbox `(aggregate_type, aggregate_id, sync_revision)` 重复数为 0 或有明确清单；`hazards(client_request_id)`/`users(phone)` 重复风险有明确数字；不允许把空值/缺失当成已通过 |
| 权限 | 输出角色成员关系/表权限可核对是否最小权限；不包含角色口令哈希/明文 |
| 指纹 | `schemaFingerprint` 在相同只读输出上可复算一致；输出文件 SHA256 记录归档 |
| 审核 | ChatGPT 查看原始输出后决定是否把 `DATABASE_AUTHORITY_PASS` 置为 PASS；在此之前保持 `EXTERNAL_BLOCKED` |

## 当前自测参照（非生产）

- 隔离库 `test_hse_fix04_iso` 上两份脚本均 exit 0（`logs/schema-fingerprint.exit=0`、`logs/dba-readonly-extract.exit=0`）；
- 隔离指纹 `29f9458314408a32842fdcf668040c236174df75359bb3af47bdbcfc84dcf5de`（176 表/3087 列）；该值仅证明工具可运行，**不得**作为生产权威证据。