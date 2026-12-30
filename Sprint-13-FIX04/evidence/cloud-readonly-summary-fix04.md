# 腾讯云正式服务器只读盘点摘要（FIX04 WP-B）

> 本摘要已脱敏，不含公网 IP、域名、密钥值、环境变量值。原始只读日志保存在本地私有目录，不进入公开交付包。

## 盘点方式

- 通过只读 SSH 会话执行系统/运行时/服务/端口/目录/环境变量键名查询；
- 时间：2026-12-30；未修改任何服务、配置、密钥或数据库；未重启任何服务。

## 主机与资源

| 项 | 实测 |
|---|---|
| 操作系统 | Ubuntu 22.04.5 LTS，内核 5.15.0-181-generic |
| CPU / 内存 | 2 vCPU / 约 3.7 GiB RAM（可用约 2.9 GiB），无 Swap |
| 根磁盘 | 59G，总占用约 6.2G，可用 51G（11%） |
| 现有进程 | `nginx.service` active；`h5-mobile.service` active running（127.0.0.1:8787）；`hse-readonly-api.service` active running（127.0.0.1:8790） |
| 监听端口 | 80/443 Nginx；8787 旧 H5 Worker（仅回环）；8790 只读代码 API（仅回环） |
| 运行时 | Node `v20.20.2`（`/usr/bin/node`），npm 10.8.2；**不满足候选 `node>=22.18.0`** |
| 缺失工具 | Docker absent、psql absent、pnpm absent、本地 PostgreSQL absent |
| 现有目录 | `/opt/h5-mobile`、`/opt/hse-readonly`（旧 main 只读 Git 镜像，非正式 HSE）、`/opt/hse-readonly-api`；**无 `/opt/hse-candidate`，无 FIX03/FIX04 候选部署** |

## 旧 H5 与环境（只读）

- 旧 H5 仍为在线正式入口：`h5-mobile.service` → 127.0.0.1:8787，通过现有 Nginx 443 站点反代；`/opt/h5-mobile/worker/index.js` 仍包含直写飞书路由：`/api/mobile/hazard/submit|assign|rectify|review`、`/api/mobile/patrol/submit|attach`、`/api/mobile/assign|assign/complete`、`/api/mobile/training/*`、`/api/mobile/upload|photo`、`/api/mobile/wx/bind|status`、`/api/mobile/auth/*`、`/wps/records/create` 等 36 个静态路由路径（含 `/wps`）。
- `/home/ubuntu/h5-mobile.env` 仅检查键名，未输出值：`CF_ALLOWED_ORIGINS, FS_APP_ID, FS_APP_SECRET, FS_APP_TOKEN, FS_HAZARD_TABLE_ID, FS_IDENTITY_TABLE_ID, FS_LEDGER_TABLE_ID, FS_PATROL_PRODUCTION_TABLE_ID, FS_ROSTER_TABLE_ID, JWT_VERIFY_SECRET, WORKER_SESSION_SECRET`。未包含 PostgreSQL 连接键。
- 历史 4 个已知测试凭据字符串与旧 H5 环境文件逐字节匹配：**均 no match**（不输出任何值）；未发现硬编码 DB 密码键。其他环境/数据库用户级复用仍按外部核验项处理。

## 结论与限制

- `CLOUD_SERVER_INVENTORY_PASS`（只读盘点完成）。
- 未执行 Node22 安装、候选部署、systemd 变更、Nginx 变更、旧入口关闭、生产 DB 连接/迁移；均需 ChatGPT 审核后的生产变更单。
- 候选部署脚本已准备：`deploy/fix04/deploy-candidate.sh`、`rollback-candidate.sh`、systemd 模板、Nginx 模板、环境变量模板；均默认 PLAN_ONLY，显式 `HSE_APPLY=YES` 才可执行，且不触碰旧 H5 服务与现有 Nginx。