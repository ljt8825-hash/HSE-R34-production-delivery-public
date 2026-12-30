# 腾讯云主机只读盘点摘要（脱敏，2026-12-30）

> 原始只读日志含生产域名、IP、路径与配置键名，仅保留执行者私有目录，不随公开包发布。

- 主机可只读登录（现有 SSH 密钥），主机名 `VM-0-17-ubuntu`，未执行任何写操作。
- OS：Ubuntu 22.04.5 LTS，内核 5.15.0-181-generic。
- 资源：2 vCPU AMD EPYC 7K62，内存 3.6 GiB（可用约 2.9 GiB），Swap 0；根盘 59G ext4，已用 6.2G，可用 51G。
- 运行时：Node v20.20.2（`/usr/bin/node`），npm 10.8.2；无 Docker/containerd、无 pnpm、无 psql 客户端、无本地 PostgreSQL 服务/5432 监听。
- Web：nginx 1.18.0 运行中；HTTPS 站点启用（Let's Encrypt 证书路径存在），80 重定向 443；反代到 127.0.0.1:8787 旧 H5 本地服务。
- systemd：
  - `h5-mobile.service` active running，运行旧 H5 `/opt/h5-mobile/node/server.mjs`（静态资源 + `/api/*`、`/wps/*` 代理给旧 worker）；
  - `hse-readonly-api.service` active running，仅 127.0.0.1:8790，为旧只读代码 API。
- 目录性质：`/opt/h5-mobile` 为线上旧 H5（含 worker 与 Feishu 适配器）；`/opt/hse-readonly` 仅为旧 main 提交 `33c820a2...` 的只读 Git 镜像（2026-12-05）；`/opt/hse-readonly-api` 为只读代码 API。
- 旧 H5 环境文件存在，含旧飞书/Session/JWT 配置键名；本轮未读取或输出任何值。
- 最近 24 小时 `h5-mobile.service` journal 约 3558 行，其中约 337 行包含写方法/路径日志线索，表明旧入口仍活跃。
- 正式 HSE FIX02/FIX03 候选：未部署；生产 PostgreSQL 实例/连接路径：未发现/未验证。
- 本轮未修改 Nginx、systemd、环境变量、生产库、飞书权限或旧 H5。