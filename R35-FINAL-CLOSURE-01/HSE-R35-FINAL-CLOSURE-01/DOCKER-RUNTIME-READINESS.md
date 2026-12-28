# DOCKER-RUNTIME-READINESS：Docker 运行态与部署静态核查

> 状态：**Docker 运行态 `NOT_RUN`**；部署与切流 `BLOCKED`。本轮仅静态审查 Compose/脚本/配置引用，未执行 `docker compose up`、未连接生产 Docker、未重启或切流。不得把静态检查结果当作运行态通过。

## 1. 静态核查对象

- `deploy/docker-compose.production.yml`
- `deploy/Dockerfile*`（前端/后端等实际文件）
- `deploy/deploy.sh`、`deploy/rollback.sh`
- `scripts/r35/deploy-preflight.sh`、`scripts/r35/rollback-gate.sh`、`scripts/r35/healthcheck.sh`（按实际基线）
- `.env.production` 引用（不读取/不公开真实凭据值）
- `scripts/import_schema.sql`

## 2. Compose 静态审查结果

| 检查项 | 静态事实 | 风险/缺口 | 处置建议（生产前） |
| --- | --- | --- | --- |
| 服务构成 | `hse-frontend`、`hse-backend`、`hse-db`、`backup` profile | 无 | 运维确认实际部署 profile 与容器命名一致 |
| 镜像/构建 | 前后端 `build`，DB `postgres:17-alpine` | 生产镜像 tag/digest 未固定，运行态未验证 | 固定镜像 digest/构建产物摘要，禁止 latest 漂移 |
| 端口暴露 | frontend 80:80；backend `127.0.0.1:3000:3000`；db `127.0.0.1:5432:5432` | 前端直接暴露 80，Compose 内未见 TLS/反向代理；backend/db 仅绑定 localhost（若单机访问） | 确认生产 TLS 终止点、防火墙、安全组、是否需 443/域名；禁止公网暴露 5432/3000 |
| 健康检查 | frontend/backend/db 均定义 healthcheck；backend `/api/health`、DB `pg_isready` 类检查 | 仅静态定义，未验证生产实际响应 | 生产启动后逐容器 inspect 健康状态与调用检查 |
| 依赖/启动顺序 | frontend 依赖 backend/db healthy；backend 依赖 db healthy | Compose healthcheck 仅进程/端口级，不等于业务就绪 | 部署后执行业务健康检查与只读冒烟 |
| 重启策略 | `unless-stopped` | 异常崩溃可能重启掩盖故障 | 监控容器重启次数/退出码，纳入告警 |
| 数据卷 | `postgres_data`、`uploads_data`、backup 卷（以实际文件为准） | down 是否删除卷取决于命令参数；脚本需核验 | 生产发布/回滚只用不带 `-v` 的 down；提前备份卷 |
| 环境变量/秘密注入 | 后端 `env_file: ../.env.production` + `DB_PASSWORD`/`JWT_SECRET`/`JWT_REFRESH_SECRET` 等外部要求；DB 密码需外部注入 | `.env.production` 落盘与 `docker inspect` 可能暴露明文；Compose 文件不应含真实秘密 | 生产由受控 secret 管理/加密配置注入，文件权限最小化；禁止提交仓库；日志脱敏 |
| DB 初始化用户 | `POSTGRES_DB=safety_dashboard`、`POSTGRES_USER=hse_app`、密码外部注入；初始化使用 `scripts/import_schema.sql` | 容器初始化 `hse_app` 可能是超级用户，与 `apply-db-roles.cjs` 最小权限角色设计冲突；`import_schema.sql` 初始化路径需确认是否符合迁移器/账本机制 | **DBA/运维必须在生产前确认数据库初始化和角色策略**；不得以 `import_schema.sql` 绕过正式迁移流程 |
| backup profile | pg_dump、`pg_restore --list`、backups 卷、PGPASSWORD 从 DB_PASSWORD 注入 | 复用应用口令不利于最小权限；备份配置/存储责任未确认 | DBA/运维确认专用备份角色与安全存储（见备份报告） |
| 敏感配置输出 | `docker inspect` 可能包含环境变量 | 与 `deploy/rollback.sh` 备份动作叠加形成明文落盘风险 | 见 `DEPLOYMENT-ROLLBACK-RUNBOOK.md` 安全整改项 |

> 上述“以实际文件为准”项需在生产审查时用 Compose 实际内容逐条复核；本轮未修改 Compose 或 Dockerfile。

## 3. 隔离环境运行验证方案（本轮未执行，需运维授权）

1. 在**非生产**隔离主机/隔离 Docker 环境复制候选 Compose、构建产物与脱敏配置；创建独立测试项目名/网络/卷，不复用生产卷。
2. 静态门禁：`docker compose -f deploy/docker-compose.production.yml config`（不输出/不归档真实环境值；若需输出，使用脱敏输出或仅记录 exit code/结构哈希）。
3. 启动：`docker compose up -d --build`（隔离环境）；记录镜像摘要、容器状态、退出码。
4. 健康检查：等待所有 healthcheck healthy；执行 backend `/api/health`、frontend 页面/静态资源、DB 只读连接与表/约束/索引核验。
5. 配置注入验证：确认秘密来自受控注入/本地隔离脱敏 env；验证日志、Compose 状态与容器 inspect 不暴露真实生产秘密；检查卷持久化与重启策略。
6. 业务冒烟：只连接隔离测试数据库与测试环境，不连接生产飞书/生产数据；记录通过/失败与退出码。
7. 失败：任一 healthcheck 失败、业务冒烟失败、端口/卷/秘密暴露风险即停止，不进入生产发布；保存脱敏日志。

**本轮实际 Docker 证据：** 未执行任何 Docker 运行命令；机器无 Docker 命令可用（历史 precheck 已记录），因此运行态保持 `NOT_RUN`，不以静态检查冒充通过。

## 4. 部署前门禁清单（真实状态）

| 门禁 | 证据要求 | 当前状态 |
| --- | --- | --- |
| 已批准 commit/制品 | 批准 commit `7b4c55a...` 与制品 SHA256 清单一致 | PASS（候选基线）/ 生产批准待签 |
| 工作树干净 | Git status clean | PASS（FIX05 基线工作树干净） |
| 历史文档 finding 关闭 | 同灵敏度扫描 findings=0 且统一入口真实复跑 | BLOCKED（当前 finding 1） |
| 生产授权标记 | 受控授权文件/签署单存在，含授权范围和窗口 | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED |
| 备份报告 PASS | R35 备份与恢复演练/生产备份验证通过 | 本地隔离 PASS_WITH_GAPS；生产 NOT_CONFIRMED |
| 迁移报告 PASS | 生产迁移前检查、迁移执行与后检记录 PASS | NOT_RUN |
| 部署/回滚脚本语法 | shell 语法/静态检查通过 | PASS（本轮 14 shell `bash -n` exit 0，复用 COMPOSE 静态检查） |
| 敏感配置与回滚副本风险 | 无明文秘密落盘、权限受控 | BLOCKED（新发现：rollback.sh 保存 env/inspect 副本） |
| 隔离运行验证 | Docker 隔离运行、健康检查、业务冒烟 PASS | NOT_RUN |
| 回滚演练 | 隔离回滚演练 PASS 且不删卷/不丢数据 | NOT_RUN |

## 5. 生产授权点清单

1. 只读生产 Docker/Compose 运行态核查授权（查看容器、镜像、健康、日志、端口、卷；不导出秘密）。
2. 隔离 Docker 环境运行验证授权（非生产，不接生产数据）。
3. 生产发布窗口与 `deploy/deploy.sh` 执行授权（单独、分阶段）。
4. 生产回滚执行授权（若触发停止条件；由发布负责人批准）。
5. 数据库初始化策略/`POSTGRES_USER` 与 `apply-db-roles.cjs` 角色策略的 DBA 确认授权。
6. 秘密配置管理方式变更/整改授权（如调整 `.env.production` 与 `docker inspect` 备份行为）。