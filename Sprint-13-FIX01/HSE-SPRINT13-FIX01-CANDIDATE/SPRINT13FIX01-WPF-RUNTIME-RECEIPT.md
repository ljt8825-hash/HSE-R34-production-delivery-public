# SPRINT13FIX01 WP-F RUNTIME — 交付回执（HSE-Sprint-13-FIX01）

## 1. 代码回执

- 分支：`fix01/wp-f-runtime`（worktree `F:\hse-sprint13-fix01\worktrees\wp-f-runtime`）
- HEAD：`0eaf9ad0e1b185d0134eedae1203700afa5f1ebd`
- parent：`53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（固定基线）
- baseline tree：`8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`；HEAD tree：`34c61d5a5cee1702b438e72c94ddbdd19fae75c9`
- `git show --stat HEAD`：
  ```
  deploy/tests/sprint13/fp-self-test.cjs | 4 ++--
  1 file changed, 2 insertions(+), 2 deletions(-)
  ```
- 改动：`DB_FP/DB_FP2` 适配 `FP_DB_A/FP_DB_B` 环境变量（保留 sprint13 默认值）；未重写已通过逻辑；未提交 t3 审计 JSON；未 push / 未合并 / 未改 main / PR#7。

## 2. 各验证项结论

| # | 项 | 状态 | 关键证据 |
|---|----|------|----------|
| 1 | Node 启动 / 健康 200 / 只读链路 | **PASS** | `/api/health` 200；匿名 401；带令牌 users 3 / vehicles 8 / hazards·personnel·regulations 200。`app/release-a.health.json`、`app/release-a.endpoints.json` |
| 2 | DB 连接失败 fail-closed | **PASS** | 不存在库（15845, exit 1）、错误端口 55999（15846, exit 1）均身份校验失败退出、未监听。`app/release-b-baddb.*`、`app/release-c-badport.*` |
| 3 | 配置/秘密/COS 守卫 fail-closed | **PASS** | 26 断言 `allPass=true`；MISSING/EMPTY/PLACEHOLDER/WEAK_DEFAULT/TOO_SHORT/PASSWORD_MISMATCH 全拒绝；env-guard 单测 13 过。`app/config-secret-cos.json`、`tests/env-guard-unit.log` |
| 4 | 文件存储权限 | **PASS_WITH_GAPS** | 26 单测过（穿越/归属/类型/TTL ≤300s/目录列表）；真实 COS 对象操作 **NOT_RUN**（隔离 mock，无凭据）。`tests/upload-static-unit.log` |
| 5 | 备份→恢复→逐表一致 + 指纹自测 | **PASS** | dump 1,053,804 字节 SHA256 `E01CACD9…4001B43`；恢复库 166/553 `identical=true`；fp-self-test A/B/C 4 断言全过。`db/`、`fp/fp-self-test.json` |
| 6 | 失败→回滚→重启一致性 | **PASS** | 坏版本失败关闭→release-a 200→重启 200→重启后指纹 `identical=true`。`app/release-a-rollback.health.json`、`app/release-a-restart.health.json`、`db/11-compare-fgate-after-restart.json` |
| 7 | 日志/审计/脱敏 | **PASS** | 结构化 JSON + requestId；敏感参数脱敏；日志无密码/JWT 明文；审计写 `sys_operation_log`（隔离库 11 条抽样）。`app/release-a.*.log`、隔离库 `sys_operation_log` |
| 8 | 依赖版本 / lockfile 来源 | **PASS** | Node v22.23.2；express 4.22.2 / pg 8.22.0 / jsonwebtoken 9.0.3 等；616 源仅 npm registry + npmmirror，无非 registry/git 源。`app/versions-lockfile-audit.json` |
| 9 | 正式部署方式判定 | **PASS（判定）** | 仓库声明权威编排为 `deploy/docker-compose.production.yml`；PM2 为备用。**Compose 运行态 NOT_RUN/EXTERNAL_BLOCKED**（本机无 Docker）；**生产只读核查 EXTERNAL_BLOCKED**（无授权）。 |

## 3. NOT_RUN / EXTERNAL_BLOCKED 项（未记 PASS）

- Docker Compose 生产编排运行态（构建/健康检查/多服务依赖/Worker/备份 profile）：**NOT_RUN / EXTERNAL_BLOCKED**（本机未安装 Docker）。
- 生产主机只读核查（OS/进程/端口/环境/PG/Nginx/CF/COS/Outbox/APM）：**EXTERNAL_BLOCKED**（无生产授权，未连接生产）。
- PITR / 备份加密 / 异地副本：**NOT_RUN**。
- 真实 COS 对象上传/下载/预签名：**NOT_RUN**（隔离 mock）。
- 线上 Outbox 续传 / 硬停机 / 调度器在线表现、APM/告警挂接：**NOT_RUN**。

## 4. 进程与端口清理证明

证据：`app/process-cleanup-receipt.json`。

| 进程 | PID | 端口 | 最终状态 |
|------|-----|------|----------|
| release-a | 50080 | 15844 | stopped（重启周期前停） |
| release-a-restart | 47684 | 15844 | stopped（收尾停止） |
| release-b-baddb | 43252 | 15845 | exited，exit 1 |
| release-c-badport | 43668 | 15846 | exited，exit 1 |

- 收尾核验：15844–15849 全部无监听；仅停止本轮自起 node/Express 进程，未触碰其他进程。

## 5. 交付报告（路径 + 字节数）

| 报告 | 路径 | 字节 |
|------|------|------|
| 运行态验证 | `F:\hse-sprint13-fix01\deliverables\SPRINT13FIX01-RUNTIME-VERIFICATION.md` | 16379 |
| 备份/恢复/回滚 | `F:\hse-sprint13-fix01\deliverables\SPRINT13FIX01-BACKUP-RESTORE-ROLLBACK.md` | 5854 |
| 运行手册增补 | `F:\hse-sprint13-fix01\deliverables\SPRINT13FIX01-RELEASE-RUNBOOK-DELTA.md` | 7685 |
| 配置审计要点 | `F:\hse-sprint13-fix01\deliverables\SPRINT13FIX01-PRODUCTION-CONFIG-AUDIT.md` | 4658 |

- 证据根：`F:\hse-sprint13-fix01\evidence\wp-f-runtime\`（36 个文件，含 app/db/fp/tests）。
- 日志：`F:\hse-sprint13-fix01\logs\wp-f\`。

## 6. 边界声明

- 未连接 5432 / 腾讯云 / 生产；未部署、未切流、未扩大授权；未为通过测试临时改变正式部署架构。
- 隔离原生 Node 结论仅代表应用/DB/健康/回滚行为；Compose 运行态与生产环境状态以上述 NOT_RUN/EXTERNAL_BLOCKED 为准，不得推断为生产 READY。
