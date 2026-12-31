# WP-B：腾讯云正式环境只读盘点

- 任务：`HSE-UNIFIED-PRODUCTION-READINESS-01`
- 盘点时间：2026-12-31（UTC+8）
- 访问方式：通过 SSH 以 `ubuntu` 用户在腾讯云正式主机 `VM-0-17-ubuntu` 上执行只读命令；未部署、未重启、未改配置、未写数据库、未输出密钥或连接串。
- 说明：公开证据中的生产主机地址、客户端 IP 已替换为 `<IP>`；原始输出仅保留在受控本地工作区。
- 原始证据：
  - `evidence/WP-B-prod-inventory-raw.log`
  - `evidence/WP-B-prod-service-nginx-raw.log`
  - `evidence/WP-B-WP-D-prod-runtime-code-raw.log`
  - `evidence/WP-B-WP-D-prod-code-summary-raw.log`
  - `evidence/WP-B-WP-D-prod-health-logs-raw.log`
  - `evidence/WP-D-prod-wps-and-frontend-raw.log`
  - 只读脚本：`tools/prod-inventory-01.sh` 至 `06.sh`
  - 退出码：`evidence/EXIT-CODES.txt`

> 证据完整性说明：`prod-inventory-03.sh`、`prod-inventory-04.sh` 的尾部存在脚本自身引号/语法错误（SSH 退出码 2），其已产生的有效前半输出已保存；随后用修正后的 `prod-inventory-05.sh`、`prod-inventory-06.sh` 重新采集健康检查、Nginx 日志、旧 Worker 认证与 WPS 线索，退出码均为 0。**不是生产命令执行失败，也不是生产服务异常。**

## 1. 操作系统、硬件与运行时（VERIFIED）

| 项目 | 生产实际值 |
|---|---|
| 操作系统 | Ubuntu 22.04.5 LTS；内核 `5.15.0-181-generic`；`x86_64` |
| CPU | 2 vCPU（AMD EPYC 7K62，2 core，1 thread/core） |
| 内存 | 3.6 GiB；盘点时已用约 466 MiB，available 约 2.9 GiB；**无 swap** |
| 根盘 | `/dev/vda2` ext4 59G；已用 7.0G，可用 50G（约 13% 使用） |
| Node（默认 PATH） | `v20.20.2`，`/usr/bin/node` |
| 额外 Node | `/opt/hse-node22/bin/node` 存在且可执行，版本 `v22.23.2` |
| npm | `10.8.2` |
| git | `2.34.1` |
| Python | `3.10.12` |
| nginx | `1.18.0` |
| PostgreSQL 客户端 | `psql`：NOT_FOUND；`pg_dump`：NOT_FOUND |
| PostgreSQL 服务端 | `postgres` 进程：未发现；`5432` 端口：未监听 |
| pm2 | NOT_FOUND |

### Node 版本与候选要求兼容性

从候选工作树 `c0f23a1810c6e1326b097c6a7ffd2e263e110936` 读取：

- 根 `package.json`：`engines.node >=22.18.0`、`engines.npm >=10.0.0`、`packageManager: pnpm@10.33.4`
- `安全看板vben/package.json`：`engines.node: "^22.18.0 || ^24.0.0"`、`engines.pnpm >=10.0.0`
- `server/package.json`：未声明 `engines`

结论：**生产默认 `node v20.20.2` 不满足候选根项目/Vben 的 Node 要求**；`/opt/hse-node22/bin/node v22.23.2` 满足版本数值要求，但当前没有任何生产服务使用它。部署前必须由审批后的启动单元显式固定 Node 22，并验证原生依赖、构建产物和进程管理方式。

### 服务器资源承载判断（基于只读数据的谨慎推断）

- 当前主机只运行旧 H5 与代码只读 API；可用内存约 2.9 GiB、磁盘可用 50G。
- 统一架构需要同时运行 **HSE Express、PostgreSQL（或外部托管 PG）、Outbox Worker、可选 Vben 前端静态站点/Nginx**，且需要备份、日志和监控空间。
- 仅凭现有只读数据**不能证明** 3.6 GiB 无 swap 主机可以稳定承载 PostgreSQL + Express + Worker + 前端；尤其在生产数据量、连接数、并发和备份未测量前，内存是高风险项。
- 建议：优先评估外部托管 PostgreSQL 或经审批扩容内存/增加 swap；任何资源变更和生产配置变更不在本轮执行。

## 2. 正式环境当前真实部署与进程（VERIFIED）

| systemd 服务 | 状态 | 实际命令/用户 | 说明 |
|---|---|---|---|
| `h5-mobile.service` | active / running | `/usr/bin/node /opt/h5-mobile/node/server.mjs`；用户 `www-data`；WorkingDirectory `/opt/h5-mobile`；`EnvironmentFile=/etc/h5-mobile/h5-mobile.env`；`PORT=8787`；`BIND=127.0.0.1`；`NODE_ENV=production`；`Restart=always`；MainPID 995838；启动 `2026-12-23 08:59:36 CST` | **当前唯一对外业务服务**：旧 H5 + 旧 Cloudflare Worker 的 Node 适配器，直接写飞书多维表格 |
| `hse-readonly-api.service` | active / running | `/usr/bin/node /opt/hse-readonly-api/server.js`；用户 `ubuntu`；仅 `127.0.0.1:8790` | 代码只读 API，不是业务后端，不连接 PostgreSQL |
| `nginx.service` | active | 1.18.0 | 80→443，443 反向代理到 `127.0.0.1:8787` |

监听端口（`ss` 只读结果）：`0.0.0.0:22`、`0.0.0.0:80`、`0.0.0.0:443`、`127.0.0.1:8787`、`127.0.0.1:8790`、`127.0.0.53:53` 以及 IPv6 的 22/80/443；**没有 `5432`**。

未发现任何 HSE Express 业务进程、PostgreSQL 进程、Docker 或 PM2 托管进程。

## 3. `/opt` 目录与代码版本（VERIFIED）

| 路径 | 实际状态 | 是否当前运行 |
|---|---|---|
| `/opt/h5-mobile/node/server.mjs` | 12,861 bytes；SHA256 `cb4d86751e8efa6d9a06e4492701dc68759d93eed6e2eee5fa8eb1c814ce6500`；导入 `../worker/deploy.js`，将 `/api/*`、`/wps/*` 交给旧 Worker；含 `/__health` | **是**（`h5-mobile.service`） |
| `/opt/h5-mobile/worker/deploy.js` | 271,667 bytes；含大量飞书多维表格写入调用 | **是**（被 `server.mjs` 导入） |
| `/opt/h5-mobile/worker/index.js` | 275,402 bytes；与 `deploy.js` 内容相近，疑似同源版本 | 未确认被当前进程直接加载；与 `deploy.js` 同在运行目录，须纳入收口 |
| `/opt/h5-mobile/worker/storage/feishuAdapter.js` | 17,390 bytes；SHA256 `11b9a734b457079b388ab6fb2361b9040d0c002684d43283bbc85dbb301f8e78`；最后修改 12-23 | **是**（被 `deploy.js` 动态导入） |
| `/opt/h5-mobile/frontend/` | 旧 H5 前端；`config.js` 中 `API_BASE=''`，调用 `/api/mobile/*` | **是** |
| `/opt/h5-mobile/_backup_20261222_weekly_split`、`_backup_20261223_weekly_base` | 历史备份目录 | 否 |
| `/opt/hse-readonly` | git 只读代码镜像；HEAD `33c820a2ccca0a1d738546cfc0ade9da475c7cf3`，Tree `765c45b91fec3b31ee4e7cd7b886b5a8a4ce7007`，提交 `2026-12-05T12:10:21+08:00`，origin `git@github.com:ljt8825-hash/HSE.git` | 否，仅代码镜像；**不是生产运行代码** |
| `/opt/hse-readonly-api/server.js` | 196 行、10,036 bytes；`127.0.0.1:8790`；Bearer 鉴权的只读代码 API | 是（只读辅助服务） |
| `/opt/hse-node22/bin/node` | v22.23.2 | 否，当前服务未使用 |
| `/opt/hse-candidate/releases/fix05-39dd958` | 暂存解压目录，无 `.git`；迁移目录到 `010_r04_mobile_v1_operations.sql`，无 011 | 否；无进程指向 |
| `/opt/hse-candidate/releases/fix05-551718f` | 同上；迁移到 010，无 011 | 否 |
| `/opt/hse-candidate/releases/fix06-fd516a5` | 同上；迁移到 010，无 011 | 否 |

结论：

1. **生产当前运行的是旧 H5 → 飞书直写链路，不是候选 Express/PostgreSQL 架构。**
2. 生产运行代码与候选无直接 Git 关系；`/opt/hse-readonly` 只是较旧的代码镜像，不能替代运行代码盘点。
3. `/opt/hse-candidate/releases/*` 都不是运行中发布，且不包含候选 `011_r04_hazard_versions_audit.sql`；不能声称生产已具备候选 `hazard_versions` 迁移。

## 4. Nginx 与域名（VERIFIED）

- enabled 站点：`/etc/nginx/sites-enabled/h5-mobile`
- `server_name`：`njbkxxhpt.cn`、`www.njbkxxhpt.cn`
- HTTP 80 重定向到 HTTPS 443；443 使用 `/etc/letsencrypt/live/njbkxxhpt.cn/fullchain.pem` 与 privkey（未输出内容）
- 443 `location /`：`proxy_pass http://127.0.0.1:8787`
- `include snippets/hse-code-api.conf`（只读代码 API 路径）
- 访问日志：`/var/log/nginx/h5-mobile.access.log`（96K，仍在写入）；错误日志：`/var/log/nginx/h5-mobile.error.log`（757 bytes）
- 访问日志聚合显示旧 H5 页面与 `/api/mobile/*` 请求仍活跃；日志中同时存在大量外部扫描路径（404），属于公网暴露噪声，不是应用成功访问

未发现第二个业务入口或多个生产 HSE 版本；但存在多个历史备份目录与未运行候选目录，应在受控发布前清理/标记以防误启动。

## 5. 健康检查与运行日志（VERIFIED）

- `GET http://127.0.0.1:8787/` → `200 text/html`
- `GET http://127.0.0.1:8787/__health` → `200`，响应：

```json
{"ok":true,"service":"h5-mobile","backend":"feishu","ts":1798674670871}
```

`backend: "feishu"` 直接证明当前旧 H5 存储后端是飞书，而不是 PostgreSQL。

- `8787/health`、`8787/api/health` → 404；`8790/`、`8790/health` → 401（只读代码 API 需要 Bearer）
- Nginx 错误日志尾部为外部 TLS 握手/异常连接噪声，未见应用 5xx 堆栈；不代表业务质量已验收。
- 服务启动于 2026-12-23；访问日志显示 2026-12-31 仍有手机端页面请求，说明**旧 H5 是活跃生产链路**。

## 6. 配置与权限边界（VERIFIED / NOT_READABLE）

- `/etc/h5-mobile/h5-mobile.env`：权限 `root:www-data 0640`、2,520 bytes；`ubuntu` 无读取权限，返回 `ENV_FILE_NOT_READABLE_BY_UBUNTU`。本轮未提权读取、未输出内容。
- 因此无法确认该 env 的全部键名/是否存在历史密钥；但其运行进程和源码路径表明当前后端为旧 H5/飞书。
- `/opt/h5-mobile/worker/wrangler.toml` 仅提取键名（未输出值），包括：`STORAGE_BACKEND`、`FS_APP_TOKEN`、多个 `FS_*_TABLE_ID`、`MOBILE_LOGIN_ENABLED`、`MOBILE_SESSION_TTL_SECONDS`、`ALLOW_WPS_WRITE`、`WPS_*`、`TRAIN_*` 等；没有出现 `DB_*`/`DATABASE_URL`/`PG*` 键名。
- 旧 Worker 代码关键词统计：`open.feishu.cn` 5、`bitable` 22、`createRecord` 14、`updateRecord` 32、`batchDelete` 6、`uploadMedia` 8、`ensureField` 30、`feishuAdapter` 14；`postgres` 0、`DATABASE_URL` 0、`DB_HOST` 0、`outbox` 0、`pg_sync_outbox` 0、`/api/mobile/v1` 0。

## 7. WP-B 风险与结论

| 项 | 判定 | 说明 |
|---|---|---|
| 当前生产是否运行 HSE Express | 已验证：否 | 只有旧 H5/只读 API；无 Express 业务进程 |
| 当前生产是否有 PostgreSQL | 已验证：否（本机） | 无 psql/postgres/pg_dump、无 5432 监听；生产只读访问尚未取得，见 WP-C |
| 生产运行代码来源 | 已验证：旧 H5 Worker + 只读镜像 | 候选未部署；历史暂存目录非运行、缺 011 |
| 默认 Node 20 与候选要求 | 已验证：不兼容 | 根/Vben 要求 Node >=22.18；`/opt/hse-node22` 有 v22.23.2 但未使用 |
| 资源承载统一架构 | 推测：内存偏紧、未压测 | 3.6 GiB、2 vCPU、无 swap；需容量方案和受控验证 |
| 公网入口与旧链路 | 已验证：活跃 | Nginx 443→8787；访问日志和健康检查均证明业务在线 |

```
WP-B_STATUS = COMPLETED (real server read-only inventory)
PRODUCTION_RUNTIME = LEGACY_H5_FEISHU (NOT HSE Express / NOT PostgreSQL)
PRODUCTION_DEPLOYMENT = NOT_PERFORMED / PRODUCTION_UNCHANGED
```
