# Sprint-08 代码变更报告

## 1. Git 坐标

| 项 | 值 |
| --- | --- |
| 候选分支 | `integration/hse-sprint08-production-closure` |
| HEAD | `ffc18173aedfd73a5518cda8969eae74e06e4185` |
| Tree | `2700d163310d00408e10dc0f117333106d7b5e35` |
| Parent | `69d1bfc10a0234c0df5f4021c9e970f543839fd4` |
| 集成前基线 | `69d1bfc10a0234c0df5f4021c9e970f543839fd4`（Tree `767b91a641e4cb6284b3bf6b3202503a93fc0e4a`） |
| 基线父链 | `69d1bfc...` → `1cb58e440278f4c6c090691432108c6aa59aaac0` → `ba711fd0df7be366737e9bb7e4109f66c9fc9550` |
| Sprint-07 参考候选 | `a4504c62974278b01d7753e1a0d9fd342ee98164`，Tree `ba245f2d6d6cdf8a7931693c0c65a4ae0864be7c`（独立核实 clean） |

未修改 `main`、未修改/合并 PR #7、未推送远端代码仓库。所有代码修改仅在独立候选分支。

## 2. 变更文件清单

| 文件 | 变更 | 说明 | 最终 SHA256 |
| --- | --- | --- | --- |
| `deploy/rollback.sh` | M | 移植 FIX07 失败关闭版回滚脚本（650 行） | `E0861C62651C296B049017DA070A16AAB060CF534A6E625B345351C9ECBBEE40` |
| `deploy/nginx.conf` | M | 上游后端 `backend:3000` → `hse-backend:3000` | `AA5B8A9159C9B049A38FBE2D7E35C2286FA5BBD638292371F01C3572CD1EB321` |
| `server/utils/productionEnvGuard.js` | M | 拒绝占位符/弱默认/示例/过短密钥，脱敏报错 | `DDF3D48C00B0C62B3843204E17B87374D52117B66A8E8529FA58770DA3094A66` |
| `server/__tests__/sprint07-fix01-production-env-guard.unit.test.js` | M | 新增弱默认/占位/过短/脱敏及 Nginx 一致性测试 | `9942ADB2F691E119316E0D333172598D88BC651655FC2851246B36A0788A73D4` |
| `deploy/ci/secret-scan.mjs` | A | 引入 FIX07 同哈希扫描器（被 `.gitignore` 的 `*secret*` 忽略，使用 `git add -f`） | `A2518F69994E491572ED3EA575AB8CFC4FC6CCF4F63298AD6B0FB537528F93BF` |
| `deploy/tests/sprint08/test-010-migration-isolated.cjs` | A | 010 迁移隔离 PG 专项测试（非 Jest 扫描目录，避免污染审计计数） | `56AB02ACBADD2F4FECA71D53EF59A23D138F9CFA6AB9B704DED77CED9D3CD8BF` |
| `scripts/r35/test-r35-fix06-rollback-safety.sh` | A | FIX06 回滚/清理/卷保护/脱敏安全测试 | `27EC38D93E2D8962F97D2A397DAA50B451CC5CDFA888FD3F82C43DDF48284967` |
| `scripts/r35/test-r35-fix07-permission-fail-closed.sh` | A | FIX07 权限故障注入专测 | `BD8CC72D4CDE81C4F2AAE1378F6DC9119225A79D49ABDEE9D1BAB065464161D8` |

Diff 统计：8 files changed, 1388 insertions(+), 25 deletions(-)；完整 diff 见 `patches/sprint08-minimal-code.diff`（含新增扫描器和测试文件）。

## 3. 关键修复说明

### 3.1 A1：010 迁移索引校验（基线已实现，本轮补隔离实测）

- 基线 `69d1bfc` 的 `server/db/migrations/010_r04_mobile_v1_operations.sql` 已实现 11 个索引的**系统目录全定义校验**：表归属、唯一性、键列、INCLUDE、表达式、排序、谓词、valid/ready/live、操作符类等；同名但定义不同会 `RAISE EXCEPTION` 并整笔回滚，不静默跳过。
- 本轮未修改该迁移 SQL；新增 `test-010-migration-isolated.cjs`，仅连接本地隔离 PostgreSQL 17.10（127.0.0.1:55432），覆盖：首次应用 11 索引；删除账本重放后 45 对象来源不变、11 索引不变；同名不同定义（`idx_hazards_township`）报 `[010][INDEX_DEFINITION_MISMATCH]` 且事务回滚、不加列不登记；修正后重跑成功；非唯一同名 `ux_hazards_client_request_id` 同样报错回滚；恢复后成功。结果 13/13 PASS，测试库已清理。

### 3.2 A2：Worker 独立运行与健康检查（基线已实现，静态/单测核验）

- `deploy/docker-compose.production.yml`：`hse-outbox-worker` 使用 `command: ["node","scripts/run-outbox-worker.cjs"]`，`healthcheck: { disable: true }`，仅依赖 `hse-db: service_healthy`，`restart: unless-stopped`，`stop_grace_period: 60s`，`read_only: true`，单副本；不依赖 API 健康状态，也不继承 `Dockerfile.backend` 的 HTTP 健康检查。
- `server/scripts/run-outbox-worker.cjs` 含 production secret guard、自有 `pg.Pool`、SIGTERM/SIGINT 优雅停止。
- 全量 Jest 及定向回归中 `r03-outbox-worker.unit.test.js`、`r04-t0b-pkg2-worker-di.unit.test.js` 通过；真实 Docker Worker 容器运行态因环境无 Docker 标 `NOT_RUN`。

### 3.3 A3：生产配置安全

`server/utils/productionEnvGuard.js` 在原有缺失/空/`__REQUIRED_`/两库密码一致性检查上扩展：

- 拒绝占位标记：`__REQUIRED_`、`CHANGE_ME/CHANGEME/CHANGE-ME`、`REPLACE_ME/REPLACEME/REPLACE-ME`、`YOUR_SECRET/YOUR-SECRET`、`EXAMPLE`、`SAMPLE`、尖括号 `<...>` 占位；
- 拒绝常见弱默认/示例值（`password`、`postgres`、`admin`、`root`、`123456`、`secret`、`jwt_secret`、`hse_app`、`safety_dashboard`、`default`、`test`、`dev`、`example`、`sample`、`placeholder` 等），保留合法表达式与既有治理探针的可用性；
- trim 后长度 `< 12` 拒绝；
- 错误码 `PLACEHOLDER` / `WEAK_DEFAULT` / `TOO_SHORT`，报错信息不回显密钥明文。

### 3.4 A4：回滚权限失败关闭

`deploy/rollback.sh` 保留 FIX06 白名单元数据、原子写入、`umask 077`、秘密不落盘、卷保护，并移植 FIX07 修复：

- `enforce_private_mode()`：先检查权限，不合格才 chmod；chmod 失败返回非零，禁止 `|| true` 掩盖；chmod 后重新 `stat` 验证；
- 目录未确认达到 `700` 立即停止回滚；临时文件未确认达到 `600` 删除临时文件并停止；
- 所有失败路径清理临时文件；权限验证失败后不执行 `docker compose down`、不停止容器；
- 错误输出脱敏；不重新引入 `.env.production` 明文备份或 `docker inspect` 全量输出。

### 3.5 新发现并修复：生产 Nginx 上游服务名不一致

- 原 `deploy/nginx.conf` 第 18 行 `server backend:3000;`，但 `deploy/docker-compose.production.yml` 中 API 服务名是 `hse-backend`（`container_name: hse-backend`）。在 Docker 网络内 `backend` 不可解析，`Dockerfile.frontend` 复制的正是 `deploy/nginx.conf`，会导致前端健康检查/API 反代失败。
- 修复为 `server hse-backend:3000;`，与 `deploy/nginx/hse.conf` 和 `scripts/health-check.sh` 的 `hse-backend:3000` 语义一致；在 `sprint07-fix01-production-env-guard.unit.test.js` 增加静态回归断言。
- 该修复仅改仓库配置，未执行 docker compose / 未触碰生产。

## 4. 明确未修改的范围

- 未改 `main`、PR #7、Vben 核心、认证/权限/JWT/业务 Schema。
- 未改 010 迁移 SQL、Docker Compose 生产编排、Worker 运行入口、双底座 Schema/Outbox/Worker/飞书同步实现。
- 未修改 D 盘已有小程序项目、`F:\hse-fix07-test`、`F:\hse-fix08-preview` 既有交付/证据。
- 未降低扫描器灵敏度，未关闭历史敏感信息 finding，未修改历史文档风险原文。
- 未引入新依赖；`server/node_modules` 为本地 junction，不提交。