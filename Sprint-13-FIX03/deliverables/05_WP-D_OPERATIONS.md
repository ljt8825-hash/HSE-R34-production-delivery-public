# 05 WP-D 运维部署执行清单（DeepSeek 负责实施）

> 本轮执行者身份：开发/实施/运维执行负责人。下列为本轮已完成的隔离验证、需要腾讯云只读核验、需要运维授权执行、以及生产变更审批后才能执行的项目；未获审批前不触碰生产。

## 1. 腾讯云主机只读盘点（已完成，脱敏）

| 项 | 实测摘要 |
|---|---|
| OS/内核 | Ubuntu 22.04.5 LTS，内核 5.15.0-181-generic |
| 资源 | 2 vCPU，Mem 3.6 GiB（可用约 2.9 GiB），Swap 0；根盘 59G ext4，已用 6.2G，可用 51G |
| Node/npm | Node `v20.20.2`（`/usr/bin/node`），npm 10.8.2；**低于候选 engines >=22.18.0** |
| 容器/数据库/工具 | 无 Docker/containerd、无 pnpm、无 psql 客户端、无本地 PostgreSQL 实例/5432 监听 |
| Web | nginx 1.18.0 运行中；443 HTTPS 站点启用（证书 Let's Encrypt 自动续期路径存在），80 重定向 443；本机反代到 127.0.0.1:8787 |
| systemd 服务 | `h5-mobile.service` active running（`/opt/h5-mobile/node/server.mjs`，经 8787 本地 worker）；`hse-readonly-api.service` active running，仅 127.0.0.1:8790 |
| 目录性质 | `/opt/h5-mobile` 为线上旧 H5（含 worker 与 Feishu适配器）；`/opt/hse-readonly` 只是旧 main 提交 `33c820a2...` 的只读 Git 镜像（2026-12-05 合并提交）；`/opt/hse-readonly-api` 为只读代码 API，不是 FIX02/FIX03 正式 HSE 服务 |
| 正式 HSE 候选部署 | **不存在**；生产数据库连接路径未发现，无本地 PG |
| 旧凭据文件 | `/home/ubuntu/h5-mobile.env` 存在（含旧 H5/飞书配置键名；本轮未读取/未输出任何值） |

只读原始日志以脱敏摘要形式保留，不公开生产域名/IP与路径明细；原始只读输出留存执行者私有目录 `F:\hse-sprint13-fix03\private` 与 `logs` 中，不随公开包上传。

## 2. 本机可验证项（已完成）

- Node 22 兼容：本机 Node v22.23.2 启动 Express、API 回放与 Outbox 集成通过。
- 后端构建/运行：Express 直接加载候选源码，健康检查/登录/权限/业务/Outbox 通过。
- Vben 正式构建：`pnpm run build:naive` exit 0，dist 429 文件 7,825,276 bytes，`index.html` SHA256 `c566ea1bd5f6601daf09ab2cd95fd78c6ba3d8a4db06f683f3a95489ee8f8283`。
- 环境变量/密钥注入模式：本地使用进程级随机临时密钥（仅隔离私有文件，未入包），启动脚本 fail-closed；生产必须用 systemd EnvironmentFile 或密钥管理器，不写入代码/镜像/公开证据。
- 数据库备份恢复/失败回滚：隔离 PG `pg_dump -Fc` + `pg_restore --exit-on-error` + 逐表 count/md5 169/169 一致；Outbox 故障业务回滚通过。
- 旧 H5/小程序盘点与迁移前依赖：完成（见 07）。

## 3. 需要腾讯云只读核验（尚需授权/凭据）

1. 实际生产 PostgreSQL 的只读 Schema、迁移账本、表/索引/约束/权限（DBA 请求见 04；执行者未获得访问路径，BLOCKED）。
2. 旧 H5 `h5-mobile.env` 中是否复用历史测试凭据、是否存在多环境共用（只检查键来源/轮换指纹，不输出值；见 08）。
3. 旧 H5 当前真实写路由调用量与业务归属（已只读确认 systemd 运行与 worker 含写路由；24h journal 约 3558 行、含 337 行写方法/路径日志线索，需 ChatGPT 评估关闭窗口）。
4. 证书域名与 DNS 归属、防火墙/端口开放、现有 Nginx 其他站点；生产域名/IP不在公开包披露。
5. 现有 COS 桶/访问策略/对象生命周期与私有化访问能力（需只读云 API 或控制台只读）。

## 4. 生产部署实施清单（需 ChatGPT 审核 + 生产变更审批后执行）

### 4.1 运行时与目录（建议方案，未执行）
- 升级/并行安装 Node 22.18+（当前 20.20.2 不满足 engines）；禁止直接覆盖现有系统 node 导致旧 H5 中断，优先使用独立运行时目录（如 `/opt/hse/node22`）+ systemd 绝对路径，或经审批的容器方案。
- 独立运行目录 `/opt/hse-candidate`，独立 systemd 服务名（如 `hse-express.service`），独立端口（如 127.0.0.1:8788，避开 8787/8790），独立环境文件（权限 600，属专用低权用户）；不得复用旧 H5 服务名/端口/工作目录。
- 依赖安装：锁定 lockfile，生产 `npm ci --omit=dev`（或项目既定包管理器冻结安装），校验 Vben dist 文件清单与 SHA256；不在生产现场构建未冻结源码。

### 4.2 数据库与迁移（必须先 DBA 确认）
- 取得 04 节 DBA 包并对照候选迁移矩阵；确认 FIX03 依赖的 `pg_sync_outbox`/`external_record_map`/`hazards` 结构、约束、索引。
- 执行前：在独立库或生产备份副本演练；生产迁移前做一次只读基线（04 的 row_counts）+ 全库/关键库逻辑备份并校验 SHA256 与可恢复性。
- 迁移执行需单独授权，优先低峰维护窗口；执行后核验表结构、约束、索引、迁移账本、关键接口健康检查；失败回滚脚本与数据恢复需演练后再上线。
- 严禁读取/写入生产库使用旧测试口令或公开证据里的任何凭据。

### 4.3 环境变量与秘密（只列键名，不存值）
必需：数据库连接（host/port/name/user/password，生产使用只读副本或主库最小权限账号）、JWT 访问/刷新签名密钥、服务端口、NODE_ENV=production、前端 API 基址/允许来源、COS 私有桶与最小权限凭据（若启用附件）、飞书应用凭据（仅 Worker 最小权限，不进前端）。
注入方式：`EnvironmentFile`（600）或密钥管理服务，部署前 `systemd-analyze security`/文件权限校验；秘密轮换单独授权，日志与错误输出禁止打印值。

### 4.4 Nginx / HTTPS
- 新增独立 `server` 或子路径，不修改旧 H5 的现有 `location /` 与证书续期；独立 upstream 到 HSE Express 端口；配置安全头、请求体上限、超时、禁止缓存敏感 API。
- 修改前 `nginx -t` + 配置备份；变更后 reload（非 stop 旧服务），验证旧 H5 与 HSE 新站互不影响；回滚为恢复备份配置并 reload。
- 生产 HTTPS 证书路径继续使用现有 Let's Encrypt，新增域名需 DNS/证书验证，不擅自改生产域名。

### 4.5 日志、健康检查、告警、资源
- systemd `Restart=on-failure`、启动限速、日志进 journald 并设置保留；Express `/api/health` 健康探针；Outbox Worker 独立服务/定时器或 Express 进程外 Worker，带租约与并发上限。
- 资源建议：2C/3.6GiB 主机较紧，Express 单实例、Node heap 限制（如 512–768MB），Worker 并发 1–2；PostgreSQL 连接池上限按 DB 规格先取小值（如 5–10）；Swap 为 0 需监控 OOM。
- 告警：健康检查失败、5xx 比例、Outbox pending/dead 增长、Worker 失败、磁盘>80%、内存>85%、备份失败。
- 监控/日志不得记录访问令牌、口令、连接串或飞书密钥。

### 4.6 附件/COS 与 Outbox Worker
- 启用附件前只读确认 COS 私有桶、最小权限子账号、上传签名/下载鉴权、对象生命周期；不得把生产桶凭据写入前端或公开证据。
- Worker 运行配置：使用独立 Worker 标识（`workerId`/hostname+pid）、`maxAttempts` 与退避参数、死信人工重放仅管理员 API/脚本且写 `outbox_replay` 审计；真实飞书适配器需 ChatGPT 审核目标表白名单后启用。

### 4.7 旧 H5 写入口关闭方案（禁止现在执行）
- 当前旧 H5 仍在正式业务中，且微信小程序 API 基址仍指向旧 H5 域名（见 07）；关闭前必须先完成小程序向 Express `/api/mobile/*` 切换并在隔离环境回放通过。
- 过渡方案：保留旧 H5 读写；在 Nginx 层先只记录/比对调用与 Express 新入口数据一致性；准备维护窗口切换小程序后端基址到 HSE Express 正式域名/路径；确认新入口覆盖登录、巡查、隐患、三违、上传、统计后再关闭旧写路由。
- 回滚：Nginx 配置与小程序版本可回退到旧 H5；旧服务在观察期内保持可启动但不再接收新写请求。任何关闭/切流需 ChatGPT 审核和用户生产高风险授权。

### 4.8 备份、恢复与回滚验证
- 每日逻辑备份（至少关键表或全库，具体按 DBA 规范），保留策略由 ChatGPT/用户确认；每周恢复演练到独立库，逐表 count+md5 验证（沿用 FIX03 方法）。
- 应用回滚：保留上一版本目录与 dist 校验和、systemd 环境文件备份、Nginx 配置备份、数据库迁移前备份；回滚后验证健康检查、登录、核心 API、旧 H5 未受影响。
- 回滚触发条件、责任人和时间窗在变更审批单中列明；未演练不执行生产迁移。

## 5. 执行边界

以上生产项状态均为 **NOT_RUN / 待授权**，不因清单完成而视为部署完成；本机隔离通过、Vben 构建通过、文档齐全均不等于生产 READY。