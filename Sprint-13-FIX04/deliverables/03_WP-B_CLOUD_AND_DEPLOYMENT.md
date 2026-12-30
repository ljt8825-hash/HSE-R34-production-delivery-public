# 03 WP-B 腾讯云只读盘点与候选部署/回滚脚本

> 状态：`CLOUD_SERVER_INVENTORY_PASS`（只读盘点完成）；`PRODUCTION_DEPLOYMENT_STATUS=NOT_RUN`；生产变更必须先经 ChatGPT 审核。

## 1. 只读盘点结果（脱敏）

详细脱敏摘要：`evidence/cloud-readonly-summary-fix04.md`（原始只读日志含生产路径/IP，仅留本机不公开）。

- OS：Ubuntu 22.04.5 LTS；2 vCPU，内存约 3.7GiB（可用约 2.9GiB），无 Swap；根盘 59G，可用 51G；
- 现有服务：`nginx.service` active；`h5-mobile.service` active（127.0.0.1:8787，现有线上旧 H5/Worker）；`hse-readonly-api.service` active（127.0.0.1:8790，只读代码 API）；
- 端口：80/443（Nginx）、8787（旧 H5，回环）、8790（只读 API，回环）；候选计划使用 **127.0.0.1:8791**，未监听；
- 运行时：`/usr/bin/node v20.20.2`（不满足 `node>=22.18.0`），npm 10.8.2；`docker`、`psql`、`pnpm`、本地 PostgreSQL 均 absent；
- 目录：`/opt/h5-mobile`（旧 H5）、`/opt/hse-readonly`（旧 main 只读镜像，非正式 HSE）、`/opt/hse-readonly-api`；无 `/opt/hse-candidate`、无 FIX03/FIX04 部署；
- 旧 H5 路由：`/opt/h5-mobile/worker/index.js` 有 36 个含 `/api/mobile/*`、`/wps/records/create` 的静态写入口，直写飞书表；环境文件 `/home/ubuntu/h5-mobile.env` 仅含 `FS_*`, `JWT_VERIFY_SECRET`, `WORKER_SESSION_SECRET`, `CF_ALLOWED_ORIGINS` 等键名，无 DB 连接键；
- 本次只读盘点未执行任何 `systemctl` 写操作、未改 Nginx/环境文件/旧 H5/数据库。

## 2. 部署脚本（可执行，默认安全计划模式）

目录 `deploy/fix04/`：

| 文件 | 作用 | 验证 |
|---|---|---|
| `deploy-candidate.sh` | 正式服务器候选部署：默认 PLAN_ONLY；`HSE_APPLY=YES` 才执行；并行安装 Node 22.23.2 到 `/opt/hse-node22`（下载官方包并核对 `SHASUMS256.txt`），不替换 `/usr/bin/node`；把 `HSE_RELEASE_SRC` 的 `server/`+`web/` 释放到 `/opt/hse-candidate/releases/<SHA>`，执行 `npm ci --omit=dev`、`node --check app.js`；创建 `/opt/hse-candidate/current` 软链、`/etc/hse-candidate.env`（要求提前注入且 chmod 600）、systemd `hse-candidate.service`（仅有候选服务，WorkingDirectory/ExecStart 使用独立 Node22，不关联旧 H5）；轮询 `127.0.0.1:8791/api/health`；不执行 DB 迁移、不调用 Nginx reload、不改旧 H5/旧服务 | `bash -n` exit 0；PLAN_ONLY exit 0；**未在生产执行** |
| `rollback-candidate.sh` | 仅回滚 `hse-candidate.service`：切回 `previous_release` 软链并 restart 候选服务，或停止/disable 候选服务（可选移除 unit）；明确不触碰 `h5-mobile.service`/Nginx/数据库/密钥 | `bash -n` exit 0；PLAN_ONLY exit 0；**未在生产执行** |
| `hse-candidate.service.template` | `hse-candidate.service` systemd 模板：User ubuntu、EnvironmentFile `/etc/hse-candidate.env`、Node22 独立路径、127.0.0.1:8791、日志统一 journald、限权 `NoNewPrivileges/ProtectSystem/ProtectHome` | 静态检查 |
| `nginx-hse-candidate.conf` | 新站点模板（不覆盖现有 h5-mobile 站点）：`/api/` 代理 127.0.0.1:8791、SPA 静态目录、HTTPS 占位参数 | 静态模板，**未应用生产** |
| `env.candidate.example` | 环境变量模板（DB/JWT/附件/微信/Outbox），无任何真实秘密；要求生产由审批后安全通道注入 | 静态检查；公开包扫描无真实凭据 |

### 执行前前置条件（必须全部满足后才允许 `HSE_APPLY=YES`）

1. ChatGPT 审核通过具体生产变更单（对象：`/opt/hse-node22`、`/opt/hse-candidate`、`/etc/systemd/system/hse-candidate.service`、`/etc/hse-candidate.env`；**不包含** `/opt/h5-mobile`、现有 Nginx、旧服务）；
2. `/etc/hse-candidate.env` 已由审批后的安全通道注入强随机 JWT 密钥与生产 DB/微信/附件配置（不得复用旧测试凭据），权限 600；其中 DB 连接需有生产只读核验基础和经审批的账号；
3. 已准备由 FIX04 候选构建的 `HSE_RELEASE_SRC`（含 `server/` 和 Vben `web/index.html`）；
4. 备份/回滚确认：保留现有 `/opt/h5-mobile` 与 Nginx 配置快照；记录候选回滚命令；旧 H5 不关闭；
5. 生产 `DB` 只读核验通过或明确候选暂不连接生产 DB 的降级策略（当前脚本不执行迁移）。

### 明确不执行（本轮）

- 未在腾讯云安装 Node22、未创建 `/opt/hse-candidate`、未创建/启动 `hse-candidate.service`、未修改 Nginx/HTTPS、未连生产 PG、未重启任何正式服务、未关闭旧 H5 写入口、未修改任何生产密钥。

## 3. 本机隔离部署验证（WP-B 可验证部分）

见 `07_WP-F_REGRESSION.md`：FIX04 候选代码在 `F:\hse-sprint13-fix04\worktrees\candidate` 隔离启动，Express 健康检查、真实隔离 PG 读写/Outbox/Worker/备份恢复均通过；本机无 Docker/Compose，容器运行与重建为 `NOT_RUN`（未改 Windows 虚拟化、未要求重启）。

## 4. 旧 H5 与正式切换

- 旧 H5 当前承担正式业务且直写飞书；在仓库版小程序迁移和生产替代入口验证/回滚方案未获批前禁止关闭（详 `04_WP-C_MOBILE_API_MIGRATION.md`、`08`）。