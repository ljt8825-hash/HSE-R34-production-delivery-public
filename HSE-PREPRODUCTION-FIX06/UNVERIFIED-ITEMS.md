# FIX06 未验证项清单（UNVERIFIED-ITEMS）

本清单列出所有未实测或仅静态/方案层面的结论；任何一项不得被解读为生产 PASS。

| 项 | 状态 | 未验证原因 | 最小外部资源/动作 | 影响 |
|---|---|---|---|---|
| 生产 PostgreSQL 版本/Schema/表/列/索引/约束/迁移台账只读审计 | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 无生产只读账号与网络白名单；未连接生产 | DBA 提供只读账号执行 `PRODUCTION-PG-READONLY-AUDIT.sql` 并回传结果 | 无法确认生产 schema 与代码兼容，迁移无法审批 |
| 生产迁移基线与迁移窗口 | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 同上；`run-migrations.cjs` 仅允许 `test_*` 库 | DBA 审核迁移/回滚方案、提供窗口；先隔离库预演 | 阻断数据库变更上线 |
| 生产备份策略、PITR 与隔离恢复演练 | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 无备份实例权限/记录 | DBA 提供备份/PITR 证据与恢复演练记录 | 无法证明 RTO/RPO 与回滚可用性 |
| 生产主机只读审计（systemd/Nginx/TLS/证书/目录/权限/环境变量/旧 H5） | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 未授权、禁止连接生产 | 运维提供只读账号与盘点窗口 | 生产部署方案无法定稿 |
| 旧 Cloudflare Worker 生产部署版本、环境变量、路由/访问日志 | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 无 Cloudflare 只读访问；本轮禁止修改 | 运维/CF 管理员只读核验并审批下线/隔离 | P0 直写飞书风险无法关闭 |
| 生产 Nginx/systemd/生产环境变量实际配置 | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 生产零变更 | 生产只读盘点/变更审批 | 无法确认未启用 WPS/飞书/旧入口 |
| 旧 H5 访问流量与写接口现状 | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 无生产 Nginx/日志访问 | 生产只读盘点访问日志与 location | 无法确认旧 H5 不构成第二写入口 |
| 真实微信小程序登录/绑定/权限/解绑、真机 | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 无 AppID/AppSecret/HTTPS 白名单/测试员工 | 小程序管理员提供测试资源；按清单真机联调 | 小程序上线阻断 |
| 真实飞书测试租户 Worker 同步：幂等/限流/重试/死信/对账 | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 无测试租户/表副本/最小权限应用/字段映射 | 飞书管理员+业务提供资源并验证 | `FEISHU_SYNC_ENABLED` 必须保持 false |
| 真实 COS 上传/下载/短时签名/过期/越权/删除权限/生命周期/GC | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 无隔离测试桶；未连接生产桶 | 云管理员提供隔离桶与最小权限子账号 | `ATTACHMENT_STORAGE_DRIVER` 保持 local |
| 历史飞书/旧 H5 数据只读导出、试迁、全量/抽样核对、回滚与旧入口关闭 | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 无真实导出/业务口径；部分历史迁移脚本未形成 | 业务导出、研发补齐脚本、DBA 隔离库预演 | 历史数据迁移无法实施 |
| Linux 隔离预发真实部署（`HSE_APPLY=YES`）、真实依赖安装与文件落盘 | NOT_RUN | 隔离 VM 无 systemd PID1、无 PG server/psql、apt 503；无独立预发环境 | 提供具备 systemd + PostgreSQL 的隔离 Linux 预发，或 WSL2/独立 VM | 无法完成真实部署演练 |
| 真实 systemd `start/stop/restart` 与 `ProtectSystem=strict` 运行时行为 | NOT_RUN | 隔离 VM PID1=dumb-init，`systemctl` offline；仅 `systemd-analyze verify` 通过 | 同上；或生产变更窗口内经审批执行 | 部署预案仅静态验证 |
| 真实 Express（本候选）+ PostgreSQL 在 Linux 启动、`/api/health` 与管理员 JWT `/api/postgres/status` `online=true` | NOT_RUN | 隔离 VM 无 PG；Windows 本机隔离 PG/专用集成测试不等同 Linux 预发 | 在隔离预发部署真实 Express+PG 验证 | 阻断部署验收 |
| 真实部署后服务异常回滚与回滚后健康检查 | NOT_RUN | 无真实可回滚的预发服务；仅验证脚本逻辑和权限门禁 | 隔离预发或生产审批窗口演练 | 回滚能力未实机验证 |
| 生产服务器部署、重启、Nginx/TLS 配置、监控告警/日志脱敏 | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 本轮无生产变更授权 | 生产变更审批与运维执行 | 上线阻断 |
| 生产正式域名/证书签发与 DNS 生效 | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 未提供域名/证书决策 | 业务/运维确定独立子域，签发/配置证书 | 阻断 HTTPS 与小程序 |
| Vben 生产产物在预发 HTTPS 托管的加载、路由刷新、登录/接口行为 | NOT_RUN | 仅本地构建与静态配置审计完成 | 隔离预发部署后浏览器加载验证 | 前端运行时未真实验证 |
| 小程序生产包域名/路径/密钥只读扫描 | NOT_RUN | D 盘原始小程序禁止修改；发布前另行只读扫描 | 发布前经批准只读扫描 | 发布前检查项 |
| `ubuntu` 运行账号在真实生产镜像的存在性、`runuser`/sudo 策略 | NOT_RUN / EXTERNAL_APPROVAL_REQUIRED | 未盘点生产主机；隔离 VM 用非 root `user` 等价验证 | 生产主机只读盘点 | 部署脚本适配确认 |

## 已实际验证（区别于以上未验证项）

- Linux 隔离 VM root + 真实非 root 运行账号的部署目录权限模型（可写/创建/删除/替换软链失败、只读通过、回滚拒绝可写 release、数据子目录单独可写）——实测 PASS。
- 部署模板静态校验、`systemd-analyze verify`、`nginx -t`、自签 TLS + HTTPS + 反代 + 301 + 静态页（stub upstream）——组件级实测通过，不等于真实部署。
- 本地隔离 PG 17.10 专用库夹具 + schema-status 集成测试 3/3 PASS。
- 全量 Jest 178 suites / 2872 tests PASS（第2轮）。
- Vben PC 生产构建 exit 0、429 文件 / 7,827,701 bytes、dist gate 0 findings、配置审计无 mock 域名/示例 key。
- 飞书直写路径静态审计重跑 exit 0（34 findings，分类计数与 FIX05 一致）。
