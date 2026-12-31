# WP-F：完整回归、安全检查与部署回滚方案

## 回归执行摘要

| 回归项 | 执行方式 | 结果 | 证据 |
|---|---|---|---|
| PostgreSQL 全新初始化 | 空库 `test_hse_fix01_base_01` 执行 `run-migrations.cjs --up` | PASS，9 项账本 | `wp-a-empty-init-pass.log` |
| PostgreSQL 历史 Schema 增量升级 | 199 表历史库 `test_hse_fix01_legacy_01` | PASS，`[adopted-legacy]` + 001/005～011 | `wp-a-legacy-upgrade.log` |
| 重复迁移幂等 | 同库再次 `--up` | PASS，输出 `[]` | `wp-a-idempotent-rerun.log` |
| 迁移中途失败回滚 | 临时副本 012 失败 | PASS，标记表不存在、账本无 012 | `wp-a-mid-failure*.log` |
| 迁移 SHA256 变更拒绝 | 临时副本篡改 001 | PASS，拒绝执行且账本不变 | `wp-a-sha-mismatch*.log` |
| Schema 审计 | 关键表/主键/外键/唯一/检查/索引 | 17/17 关键表存在，200 主键 | `wp-a-schema-audit.log` |
| 隐患全生命周期、版本递增、审计 actor、事务回滚、断库 fail-closed、Outbox 同事务、附件原子性、并发防重 | `fix06-acceptance03-pg-verify.cjs` 在新 000 基线库重跑 | **14/14 PASS** | `wp-f-acc03-pg-verify.log` |
| 36 项 API 集成（移动端/PC API、隐患、培训、巡查、附件、wechat 绑定、密码修改等） | 本机隔离 Express 5699 + `test_hse_fix01_api_01` | **36/36 PASS** | `wp-f-api-integration-final.log` |
| 38 项小程序 API 契约回归 | 既有 34 个旧端点 + 4 个新增端点的矩阵；`r04-t1` 用真实 Express router stack 动态核验每条 v1Evidence/路由 | 矩阵测试 PASS（7 tests）；36 项 HTTP 集成 PASS | `wp-e-jest-full-final.log`、`WP-D` 上一轮矩阵 |
| 微信绑定与权限负向 | 单测 7 项 + 真实 PG 3 项 | PASS | `wp-d-employee-bind-test*.log`、`wp-d-binding-integration-final.log` |
| 完整 Jest | `--runInBand --ci` | **172 suites / 2810 tests PASS，exit 0** | `wp-e-jest-full-final.log` |
| 前端构建 | build / typecheck / lint | build PASS（exit 0）；typecheck exit 2（229 既有错误）；lint exit 1（3230 既有问题） | `wp-e-vben-*.log` |
| 小程序静态检查 | TS 语法 + 适配 | 10/10 PASS；微信开发者工具编译 BLOCKED | `wp-e-miniprogram-static-check.log` |

### 关键安全性质（acc03 实测）

- `isConnected=false`、`pool.connect` 缺失/拒绝时，正式隐患 create/update/remove/附件/风险生成全部 fail-closed，不产生内存假成功；计数前后不变。
- `BEGIN`/版本插入/`COMMIT`/Outbox 插入失败均完整回滚，业务行、`hazard_versions`、`pg_sync_outbox` 计数不变。
- 正常创建、编辑、上传、删除：`hazard_versions` 版本链 `1.0→1.1→1.2→1.3→1.4→1.5`；审计 actor 为真实员工姓名（Acc03 Creator/Editor/Uploader/Deleter）。
- 巡查桥接隐患幂等；并发写入无重复或版本回退；缺失操作人被拒绝，伪造 body actor 被忽略。
- Outbox Worker 幂等重试/死信：由完整 Jest 中 `r03-outbox-worker.unit.test.js`、`r03-closure-outbox-sync.unit.test.js`、`r04-t0b-pkg2-worker-di.unit.test.js` 等套件覆盖（本地 fake DB / fake Feishu client，不连接生产飞书）；本轮未额外使用真实 HTTP 模拟飞书服务，故 `OUTBOX_AND_WORKER` 记为 `PASS_WITH_GAPS`。

## 部署方案

本交付为技术候选，不包含生产部署动作。经独立验收和审批后的受控部署顺序：

1. 校验代码 commit/tree 与交付证据 SHA256；确认目标环境是隔离预演还是生产审批窗口。
2. 预演环境（唯一允许本轮实际验证的形态）：本机 PostgreSQL 17 隔离端口 `55432`、隔离库 `test_hse_fix01_api_01`、候选 Express 端口 `5699`、`NODE_ENV=preproduction` + 隔离标识 + 独立测试配置；`ATTACHMENT_STORAGE_DRIVER=mock`；不配置生产域名/生产飞书/生产 DB。
3. 数据库：仅对隔离库执行 `node server/db/migrations/run-migrations.cjs --up`，执行前 `--status` 核对 baseline/ledger；核对失败即停止。
4. 启动 Express 后检查 `/api/health`；按 `tools/preproduction-api-integration.cjs` 与 `tools/fix01-binding-integration.cjs` 验收。
5. 生产发布必须另行审批，不得复用本地合成密码、mock 登录开关或测试配置。

## 回滚方案

- 代码：候选分支独立；未合并 main/PR，回滚只需不部署该提交，原生产保持当前旧 H5。
- 数据库（仅隔离预演）：重建全新测试库 `DROP/CREATE DATABASE test_hse_fix01_*`（仅在隔离实例、确认非生产后执行），再按需重跑 `--up`；迁移器自身在事务失败时回滚，不留半成品。
- 服务：停止隔离 `node app.js` 进程（PID 文件 `logs/wp-f-api-server.pid`，本轮已停止）即可，不影响生产 systemd/Nginx/Cloudflare。
- 历史库迁移风险：如已应用迁移 SHA 变化，runner 会拒绝继续执行；不得删除 `schema_migrations` 记录绕过。
- 未执行任何生产回滚操作。
