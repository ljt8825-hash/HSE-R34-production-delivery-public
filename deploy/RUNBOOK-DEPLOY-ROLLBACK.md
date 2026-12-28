# HSE 部署与回滚 Runbook（WP-E / HSE-R05）

> 适用范围：HSE 后端（Node.js/Express + PostgreSQL）与 PC 管理端（Vben 静态产物）。
> 生产边界：生产端口 `5876` 由既有 Owner（计划任务 `HSE-Backend` / 指定守护器）持有。
> AI 工具与自动化演练严禁启动/停止/重启 5876、严禁杀 PID 3208、严禁改生产 `.env` 或 `HSE-Backend` 计划任务。
> 本 Runbook 中的发布命令面向授权运维人员在目标服务器的维护窗口手工执行；隔离演练脚本另有安全门禁。

## 1. 部署架构与目录结构

- 流量入口：`HTTPS 443 (Nginx)` → PC 静态文件 `web-dist`；`/api/`、`/uploads/` 反代到 `127.0.0.1:5876`。
- 后端进程：单实例运行（`instances: 1`，避免定时任务、Outbox 与内存锁在多实例间重复触发）。
- 上传文件：用户上传与附件属于运行期共享数据，不打进 release 包，统一放 `shared/uploads`。
- 版本切换：通过切换符号链接 `current` 指向不同 release 目录完成；旧 release 目录保留以便秒级回切。

```text
/opt/hse/
├── releases/
│   ├── 1.0.0/                 # 历史 release（含 server/、web-dist/、release-manifest.json）
│   ├── 1.1.0/                 # 当前 release
│   │   ├── server/            # 后端代码；server/uploads -> ../../shared/uploads（链接）
│   │   ├── web-dist/          # PC 前端构建产物（index.html + assets/）
│   │   └── release-manifest.json  # version、gitSha、releaseId、逐文件 sha256
├── current -> /opt/hse/releases/1.1.0   # 符号链接：Nginx root 与 systemd WorkingDirectory 都引用它
├── shared/
│   ├── uploads/               # 跨版本共享的用户上传文件（绝不随版本目录删除）
│   └── logs/                  # PM2/NSSM/应用运行日志（按天切割保留 14 天）
└── backups/                   # 部署前 pg_dump custom 备份与 .meta.json / sha256
```

## 2. 环境变量分组清单与最小权限

配置存放位置：Linux 用 `/etc/hse/backend.env`（权限 `0640 root:hse`，由 `EnvironmentFile` 读取）；
禁止把真实密钥提交到 Git、写进 PM2 ecosystem 文件或放在 release 目录的 `server/.env` 中（打包器强制排除 `.env`）。

| 分组 | 变量 | 说明与最小权限要求 |
| --- | --- | --- |
| 运行与监听 | `NODE_ENV=production`、`PORT=5876`、`UPLOAD_DIR=/opt/hse/shared/uploads` | 单实例；`UPLOAD_DIR` 指向共享目录绝对路径 |
| 数据库 | `DB_HOST`、`DB_PORT=5432`、`DB_NAME`、`DB_USER`、`DB_PASSWORD` | 应用账号非超级用户、非库 owner；仅授业务表 `SELECT/INSERT/UPDATE/DELETE` 与必要 `SEQUENCE` 权限；DDL 用独立迁移账号 |
| 认证与密钥 | `JWT_SECRET`、`JWT_REFRESH_SECRET`（各 ≥64 字节随机十六进制） | 两密钥不同；与 H5 Worker `WORKER_SESSION_SECRET` 隔离，不可混用 |
| 跨域与代理 | `CORS_ORIGINS`（显式域名逗号分隔，禁止生产配 `*`）、`TRUST_PROXY=1`、`FRONTEND_URL` | Nginx 同域反代后仅放行正式 PC/H5 域名；`CORS_ALLOW_ALL` 生产不得为 `true` |
| 附件与外部源 | `STORAGE_*`/飞书只读凭证（如启用） | 只读回退凭证只给只读权限；禁止配置反向写 WPS 凭证或开启 push |
| 演练/灰度开关 | feature flag（如 `P04_V1_ENABLED` 等已有开关） | 回滚时用于关闭旧代码不理解的新写入口（见第 6 节） |

数据库账号最小权限补充：
- 应用运行时账号：禁止 `CREATE/ALTER/DROP/TRUNCATE`、禁止访问非业务 schema、禁止 `pg_catalog` 写权限。
- 迁移账号：独立 `hse_migrator` 角色，仅在 expand-only 迁移窗口使用，凭据只注入迁移命令环境，不注入应用进程。
- 密码传递：外部 CLI（`pg_dump`/`psql`）只经 `PGPASSWORD` 环境变量传入，绝不放进 argv 或日志。

## 3. 标准发布步骤（备份 → expand-only 迁移 → 候选验证 → 切流 → 健康检查 → 冒烟）

前置条件：已完成代码评审、隔离库测试通过、明确本次版本号 `VER`（语义化版本，如 `1.1.0`）与 Git SHA。

1. **构建与打包（不可变 release）**
   - 在构建机执行后端与前端构建（PC 在 `安全看板vben/apps/web-naive` 下执行 `vite build` 产出 `dist`）。
   - 后端发布目录内执行 `npm ci --omit=dev` 安装生产依赖（演练时本机复用既有 `node_modules` junction）。
   - 运行 `scripts/deploy/build-release.cjs --base-dir /opt/hse --source-dir <src> --version $VER --frontend-dist <dist>`。
   - 校验：`node scripts/deploy/build-release.cjs --verify --release /opt/hse/releases/$VER` 必须全部 sha256 匹配。
   - 防混叠规则：同版本号若内容哈希不同会被拒绝覆盖；严禁修改已发布的 `releases/<ver>` 目录。
2. **部署前数据库备份（强制门禁）**
   - 执行经审核的备份工具（WP-C `scripts/deploy/db-backup.cjs`），校验 `pg_restore --list` TOC 非空且 `.meta.json` 的 sha256 与文件一致。
   - 备份文件写入 `/opt/hse/backups/pre-$VER-<timestamp>.dump`，备份失败则中止发布，不动线上进程。
3. **数据库迁移（严格 expand-only，先于切流执行）**
   - 由迁移账号执行向后兼容的增量迁移（加可空列、加新表、加新索引 `CONCURRENTLY`）。
   - 迁移后运行 WP-C `reconcile-data.cjs` 做行数与关键约束核对；迁移失败时旧代码仍可运行（见第 4 节规则）。
4. **候选端口验证（不中断旧流量）**
   - 在候选端口（如 `5882`，非 5876）启动新 release 实例，指向生产库只读/受控冒烟账号或生产库（候选验证只读不写脏数据）。
   - 使用 `healthcheck.cjs --expect-release $VER` 确认返回的 `version`/`releaseId` 属于新版本（防旧进程误判）。
   - 使用 `smoke-test.cjs --base-url http://127.0.0.1:<候选端口> [--token <只读验证JWT>]` 做冒烟（含未认证 401 边界检查）。
5. **切流上线**
   - 候选全部通过后：优雅停止旧后端（`TimeoutStopSec=15` / `kill_timeout: 10000`），原子切换 `current` → `releases/$VER`，启动新后端。
   - `current` 变更后 Nginx 无需 reload 即可从新 `web-dist` 取文件（若已缓存 open file 可执行授权后的 reload）。
6. **上线后健康检查与冒烟**
   - `GET /api/health`（或演练器 `/healthz`）HTTP 200 且 `status === 'ok'`，DB 探测通过。
   - 跑 `smoke-test.cjs`：健康、只读接口、未认证 401、受保护只读 200 全部 PASS。
   - 观察至少 10–15 分钟错误率、P95 延迟、DB 连接数与日志异常，再清理旧候选进程；保留上一版本 release 目录。

### WP-E 编排器在隔离演练中的自动化命令（供集成演练复用）

```bash
# 部署（默认成功后目标端口保持运行；候选验证失败自动清理候选并保证旧版本继续服务）
node scripts/deploy/deploy-release.cjs deploy \
  --base-dir <dir> --source-dir <server源码目录> --version 1.0.0 \
  --port 5951 --candidate-port 5952 --db-name test_xxx \
  --db-host 127.0.0.1 --db-port 5432 --db-user postgres --db-password '<pwd>' \
  [--frontend-dist <dir>] [--pre-backup-cmd <脚本路径> --pre-backup-arg <arg>]... [--fault-mode health503|crash-on-start]

# 显式回滚（--to 省略时取 state.json.previousVersion；失败自动恢复原版本）
node scripts/deploy/rollback-release.cjs --base-dir <dir> --port 5951 --db-name test_xxx --db-password '<pwd>' [--to 1.0.0]

# 状态与统一清理（只停本 baseDir 的 process-ledger.json 中经过身份核验的子进程）
node scripts/deploy/deploy-release.cjs status --base-dir <dir>
node scripts/deploy/deploy-release.cjs stop --base-dir <dir>
```

- `--pre-backup-cmd` 通过 `spawnSync(process.execPath, [script, ...args])` 调用；未配置时报告 `backupStep: 'SKIPPED_NOT_CONFIGURED'`。
- 每次部署/回滚更新 `<baseDir>/state.json` 并追加 `<baseDir>/deploy-history.jsonl`（JSON Lines）。
- 所有服务端口强制 `assertSafePort`（拒绝 `5876` 与 `<1024`）；库名强制 `test_` 前缀（编排器仅面向隔离演练）。

## 4. 数据库迁移顺序规则（Expand-Only 向后兼容）

铁律：**应用代码可以回滚，已提交的数据库结构变更不能靠破坏性回滚撤销。**

允许随新版本先执行的 Expand（向后兼容）变更：
- 新增表、新增视图、新增可空列（`ADD COLUMN ... NULL`）、新增带安全默认值的列（不锁全表重写）、新增索引。
- 新代码同时兼容「新列存在但旧代码不写该列」的状态：新列必须有默认值或允许 NULL，且旧代码的 `INSERT` 不带新列也能成功。
- 枚举/CHECK 扩展必须先放宽约束（允许旧值+新值），待旧版本彻底退役后再收紧。

禁止在当次发布直接执行的 Destructive 变更（必须拆到后续版本/独立批准窗口）：
- `DROP TABLE`、`DROP COLUMN`、列重命名、非空改无默认值非空（破坏旧 `INSERT`）、缩小列长度/类型收窄。
- 删除旧代码仍在 `SELECT` 或 `WHERE` 中使用的列、直接改外键删除行为（如 `CASCADE` 收紧）。
- 分两步走（expand → migrate/dual-write 回填 → 下一版本代码切读 → 最后版本再 contract）：删列/改名至少相隔一个大版本。

## 5. 回滚触发条件与两条回滚路径

触发条件（任一成立即评估回滚，优先保业务可用与数据正确）：
- 上线后 `/api/health` 或演练 `/healthz` 连续失败（HTTP 非 200、`status != 'ok'`、DB `down`、5xx 飙升）。
- 关键只读/登录链路冒烟失败：未认证访问返回 200（越权风险，最高优先级立即回滚/止血）、核心业务查询 500。
- 进程崩溃循环重启、内存持续上涨触发 `max_memory_restart`、延迟或连接池耗尽超出基线阈值。
- 发现写入了旧代码无法理解的脏数据（即使进程未崩也触发数据安全回滚流程）。

### 路径 A：自动回滚（编排器已内建）

- 候选阶段失败（未通过 `expectRelease` 健康检查或冒烟，含 503 与进程崩溃）：候选进程被自动停止；`current` 不变、旧进程全程未停；退出码非 0，`status: FAILED`。
- 切流后目标端口失败：编排器停止失败的新进程 → `current` 切回 `oldReleaseDir` → 在目标端口重启旧 release → 用 `expectRelease=oldVersion` 验证健康与冒烟 → 返回 `status: ROLLED_BACK` 且退出码非 0。

### 路径 B：手动回滚（运维人员决策执行）

1. 立即停止扩大影响（必要时在 Nginx 临时摘流或挂只读维护页；若涉及脏数据写入先关新写 feature flag）。
2. 数据库侧确认：本次迁移是否为 expand-only（旧代码可直接在新 schema 上跑）。若有人工已执行的破坏性 DDL，**不能直接回滚代码**，须按第 7 节备份恢复/前滚修复方案处理并升级审批。
3. 执行回滚脚本或人工切链：`node scripts/deploy/rollback-release.cjs --to <oldVer> ...`（生产由运维按守护器执行 symlink 切换 + 优雅重启）。
4. 验证：确认 `/api/health` 200 且版本号确为 `<oldVer>`（不要只看进程在线，防旧端口残留进程），跑只读冒烟与权限 401 冒烟。
5. 保留现场证据：`state.json`、`deploy-history.jsonl`、PM2/journald 日志、失败版本进程 stderr 日志打包归档。

## 6. 数据兼容策略（新版本写入的数据，回滚后旧版本如何继续运行）

代码回滚不等于数据回滚。发布前必须回答「新版本在运行窗口内写入的行，旧代码读到会不会出错」：

1. **旧代码可读的写入**：新写入口只写旧表已有的列，或新列可空/有默认值；`NOT NULL` 新列若仅新代码理解语义，禁止在旧代码读取路径中强依赖。
2. **隔离新语义数据**：新功能产生的新状态值、新 JSON 字段或新枚举，在回滚前必须通过 feature flag 关闭新写入口（停止接收新格式写入），把流量切回旧写入口；保留只读查询能力或对新类型做旧值映射。
3. **枚举/状态词表兼容**：旧代码对未知状态值不能默认按「已完成/无风险」放行，必须先在前端过滤、后端兜底或回滚前将新状态值映射为旧词表可识别值（映射规则需业务批准，不得擅自猜测业务口径）。
4. **已产生的附件**：因为 `shared/uploads` 跨版本共享，回滚到旧版本后 2.0.0 期间上传的文件仍在磁盘上；数据库附件记录表结构只做 expand-only，保证旧查询不丢附件记录。
5. **演练实证基线**：R05 隔离演练已验证：1.0.0 插入 `R05E-DRILL-001` → 升级 2.0.0 插入 `R05E-DRILL-002` → 回滚到 1.0.0 后，1.0.0 的真实只读接口仍能同时读出 `001` 与 `002`，且共享 `sentinel.txt` 不变。
6. **严重数据错误时的 PITR/恢复**：若新版本写入的是逻辑损坏数据（非结构不兼容），禁止直接 `db-restore` 全库覆盖而丢失其它正常业务增量；优先用补偿脚本定点修正（经审批），全量恢复仅作为极端最后手段并明确丢失窗口。

## 7. 日志、监控告警与故障排查

日志位置与轮转：
- 后端应用/PM2 日志：`/opt/hse/shared/logs/`（或 systemd `journalctl -u hse-backend`）。
- Nginx：`/var/log/nginx/hse-access.log`、`hse-error.log`；logrotate 按天切割、保留 14 天（见 `deploy/nginx/hse.conf.example` 尾部片段）。
- 部署审计：`<baseDir>/state.json`、`<baseDir>/deploy-history.jsonl`、PID ledger `<baseDir>/process-ledger.json`（记录 child PID、CreationDate、角色、端口、状态）。

健康监控与告警：
- 探活频率建议 15–30s：`GET /api/health` 必须 HTTP 200 且 `status === 'ok'`；演练/灰度器使用 `/healthz`。
- 告警脚本：`scripts/deploy/alert-on-failure.cjs --url http://127.0.0.1:<port>/healthz`，健康退出 0；异常输出高亮错误、可选向 `ALERT_WEBHOOK_URL` POST JSON（超时 5s）并以退出码 1 结束。
- 告警内容只含 URL 路径、HTTP 状态码和原因码，绝不回传响应正文、SQL 原文、Token 或数据库密码。

常见故障速查：
- **端口被占/启动即退出**：先查日志是否 `EADDRINUSE`；用只读端口查询确认占用 PID，绝不盲目 kill 非自身 ledger 进程（尤其 5876）。检查 `current` 链接目标与 `server/.env` 是否误存在。
- **健康检查返回 200 但版本不对**：旧进程未退出或端口被旧实例占用，`expectRelease` 门禁会拒绝上线；切勿绕过 `expectRelease` 强切。
- **回滚后业务报 `column does not exist` / 类型错误**：说明此前执行了破坏性迁移（违反 expand-only）；停止继续重启，按备份与增量补偿方案评估数据库侧恢复，并关闭对应新功能 flag。
- **附件 404/权限拒绝**：确认 `UPLOAD_DIR` 指向 `/opt/hse/shared/uploads` 且 `server/uploads` junction 指向该目录，不要指向某个 `releases/<ver>/` 下的临时目录。
- **Nginx 502/504**：确认后端在 `127.0.0.1:5876` LISTEN、`proxy_read_timeout`（30s）未被长查询打满、后端连接池无泄漏。
