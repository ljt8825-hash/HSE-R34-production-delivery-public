# FIX05 CHANGELOG

固定基线：`304c544d41fdf8057723e3ab0966da65befb1cdf`（Tree `6e037bc48f7ac8267e6ac847eace472555ce61bd`）
分支：`integration/hse-preproduction-fix05-release-readiness`
本地提交（worktree）：`07cb012dcae7471056038aa28c47ec858e2dd426`（本地父提交 `6721f33caf271ed566c65e6b5d602beebcf19138`，本地 Tree `e51b530a31654186f7e0c95da023090a193c7b7a`；因本地父提交为同 Tree 的工作分支提交，上传远端时需以固定基线 `304c544d...` 为父提交、基线 Tree `6e037bc4...` 为 base_tree 生成最终远端提交并回报真实远端 Commit/Parent/Tree）。

## 1. 生产运行代码改动

| 文件 | 改动 | 原因/边界 |
|---|---|---|
| `server/utils/deployConfig.js`（新增） | `resolveListenHost`（未设 HOST 默认 `0.0.0.0`，显式 HOST 生效）；`readPositiveInt`/`buildPoolConfig`（DB_POOL_MAX 默认 30、IDLE 30000ms、CONNECTION 5000ms）；`buildSslConfig`（DB_SSL 开关、默认校验证书、DB_SSL_CA_PATH、显式关闭校验）；`isHealthCheckSchedulerEnabled`（默认启用，仅 false 关闭） | 生产部署所需配置能力，不改变原有默认值/无 SSL 行为 |
| `server/config/db.js` | 连接池改用 `buildPoolConfig(process.env)`，按 `buildSslConfig` 注入 ssl | 支持腾讯云 PG TLS 与连接池调优；默认行为保持不变 |
| `server/app.js` | 引入 `resolveListenHost`，新增 HOST 常量；显式 HOST 时 `listen(PORT, HOST, cb)`，未设置 HOST 保持历史两参 `listen(PORT, cb)`；启动日志输出 host | 修复历史忽略 HOST 始终监听全网卡的问题，同时兼容既有 mock 测试契约 |
| `server/services/employeeHealthCheckScheduler.js` | 硬编码启用改为 `isHealthCheckSchedulerEnabled(process.env)` | 允许生产模板显式关闭健康巡检调度器，默认仍启用 |
| `server/scripts/run-outbox-worker.cjs`、`server/workers/feishuOutboxWorker.js` | Worker 自有 `pg.Pool` 增加 `buildSslConfig` 的 ssl 配置 | 使独立 Worker 与主服务 DB_SSL 口径一致 |
| `server/db/audit/t3-schema-compat-audit.json` | 由官方 `server/scripts/audit-t3-schema-compat.cjs --out` 重生成（`scannedJsFiles` 1127→1129，`feishuOutboxWorker.js` 行号 1433→1434；`occurrences=3718` 不变） | 代码行号/新增 JS 文件引起确定性审计快照漂移；未修改测试断言/基线逻辑 |

未改动：正式业务逻辑、数据库迁移 SQL、`main`、PR、旧 H5/旧 Worker、D 盘原始小程序、生产凭据/配置。

## 2. 新增测试

| 文件 | 用例数 | 结果 |
|---|---|---|
| `server/__tests__/fix05-deploy-config.unit.test.js` | 4 | PASS：`resolveListenHost` 默认/显式 HOST；连接池默认与非法值回退；SSL 默认校验/CA/显式关闭；health scheduler 开关 |

## 3. 新增部署与审计工具（`deploy/fix05/`）

- `build-readonly-audit-sql.cjs`：从 `schema-fingerprint.json` + 9 个核心迁移 SHA256 生成 41 条只读 SQL（40 个 check_id；含新增 `A7C_UNEXPECTED_TABLES`）。
- `PRODUCTION-PG-READONLY-AUDIT.sql`（生成物，145,971 bytes）：仅 SELECT/WITH，系统目录只读查询。
- `validate-readonly-audit-sql.cjs`：静态只读校验 + 本地隔离 PG 满库/临时空库执行验证；本次结果 passed=true、41 语句/40 check_id、0 违规。
- `verify-local-express-readiness.cjs`：真实启动 `server/app.js`（NODE_ENV=production）验证 HOST 绑定、匿名/认证 health、postgres status、mobile me、DB 不可达场景、探针临时用户清理。
- `build-api-inventory.cjs`：生成 `express-api-inventory.json` 与 `EXPRESS-API-INVENTORY.md`（107 挂载/544 方法路径，人工核验关键链路契约）。
- `env.production.example`、`hse-production.service.template`、`hse-production-worker.service.template`、`nginx-hse-production.conf.template`：生产模板草案（未应用）。
- `deploy-production.sh`（默认 PLAN_ONLY，APPLY 需 root/env/管理员 JWT token 文件并校验 health + 管理员 `/api/postgres/status` online true；不改 Nginx/旧 H5/不迁移）、`rollback-production.sh`（默认 PLAN_ONLY）。
- `validate-deploy-templates.cjs`：模板静态校验。

## 4. 证据与本地验证新增

- `local-readonly-audit-full-report.txt`（本地样本，非生产结果）
- `readonly-audit-sql-validation.json`、`local-express-readiness.json`、`deploy-template-validation.json`
- `feishu-write-audit-static.json`、`migration-inventory-static.json`、`local-core-schema-constraints.txt`
- 原始日志与退出码：`logs/fix05-full-jest-attempt1-failed.log`（首轮失败，保留）、`fix05-full-jest-attempt2.log`（提交后重跑）、`fix05-targeted-rerun-jest.log`、`fix05-validate-audit-sql.log`、`fix05-deploy-config-jest.log`、`fix05-migration-status.log`、`fix05-integration-schema-status.log` 及对应 exit 文件。

## 5. 本次未做/禁止项

- 未连接生产 PG、未执行生产迁移、未部署/重启生产服务、未修改生产 Nginx/TLS/凭据/权限；
- 未执行真实微信/飞书/COS 联调，未写生产飞书/COS；
- 未修改 `main`、未合并 PR、未覆盖 D 盘原始小程序、未修改测试基线/断言。
