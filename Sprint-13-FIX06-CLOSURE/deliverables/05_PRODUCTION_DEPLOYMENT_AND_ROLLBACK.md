# 05 生产部署与回滚方案（更新版，仅方案未执行）

## 1. 版本与前置条件

- 候选分支：`integration/hse-sprint13-fix06-release-candidate`
- 候选 commit：`fd516a5022561a4b0ae44e742bb1ec54ffa06d5b`（Tree `c15c5778e3cd22bda795cdd97dbf40b9bf2cf789`，Parent `551718f409c3e8cf4940d6aa966b3592d3c3bf11`）
- 已推送远端分支并由草稿 PR #8 触发 CI，但 CI 因 GitHub 计费在 step 0 前被阻断（见 02 报告）；**正式部署前必须以真实 CI 通过（或独立验证书面豁免）作为准入条件之一**。
- 腾讯云只读盘点事实（FIX06）：Ubuntu 22.04.5 LTS，根盘约 59G/可用约 50G；系统 Node `/usr/bin/node` v20.20.2 不改；独立 Node22 `/opt/hse-node22/bin/node` v22.23.2；`nginx`、`h5-mobile`（127.0.0.1:8787）、`hse-readonly-api`（127.0.0.1:8790）active；8791 空闲；无 `/etc/hse-candidate.env`；无 `hse-candidate.service`；无生产 PG 入口/凭据。
- 部署路径方案：隔离候选根 `/opt/hse-candidate`；release 目录 `/opt/hse-candidate/releases/<release-id>`；当前软链 `/opt/hse-candidate/current`；仅监听 `127.0.0.1:8791`；独立 systemd `hse-candidate.service`；独立环境文件 `/etc/hse-candidate.env`（root:root 600）。不得改动旧 `h5-mobile.service`、`hse-readonly-api.service`、正式 Nginx 既有配置或 `/usr/bin/node`。

## 2. 部署前准备（需审批后才可在腾讯云执行）

1. **GitHub CI**：等待/恢复 Actions 计费后重跑 PR #8 3 个 workflow，归档真实 step 日志与退出码；`HSE Deploy`/`HSE CI/CD` 的部署 job 不得在候选阶段触发生产部署。
2. **环境与制品冻结**：
   - 从固定候选提交干净构建 release（`server/`、`web/`、`deploy/`、`miniprogram/` 如需发布），生成清单/SHA256；不使用未冻结本地修改。
   - Vben 构建命令使用 `npm run build:naive`（`npm run build` 因 backend-mock 缺 `nitro` 不适用于当前构建，FIX06 已验证 `build:naive` exit 0）。
3. **Node22 兼容性预检**：确认 `/opt/hse-node22/bin/node --version` ≥ 22.18.0；当前实际目录不是 `/opt/hse-node22/current` 软链，而 `deploy/fix04/deploy-candidate.sh` 在找不到 `/opt/hse-node22/current/bin/node` 时会按脚本校验和下载安装并建 `current`。执行前须确认网络/下载校验和/磁盘和脚本行为，或经批准在某次维护窗口建立指向 `/opt/hse-node22` 的 `current` 软链（不得覆盖 `/usr/bin/node`）。
4. **候选环境文件**：由安全通道单独注入 `/etc/hse-candidate.env`（`NODE_ENV=production`、`PORT=8791`、`HOST=127.0.0.1`、生产 DB 连接、JWT 密钥、COS/飞书 Worker 配置等按实际需要最小化；权限 600 root:root）。**不得**把生产凭据写入仓库/公开证据/日志；未获批准不创建、不改动。
5. **数据库准备（前置阻断解除后）**：取得生产 DBA 只读核验输出并评审、执行迁移审批；执行前完成生产库备份并验证可恢复；候选服务默认不应在启动时擅自连接生产库执行迁移，部署前需检查启动入口/迁移开关（FIX06 烟测使用非生产库确认未触发迁移；生产启用前需二次核验）。
6. **Nginx**：如首批仅内部试用，可先不接正式域名，仅本机 8791 健康检查；如需对外，需按审批的独立候选站点/同域路径分流配置，备份现有 `/etc/nginx/sites-enabled/h5-mobile`，`nginx -t` 通过后再平滑 reload；不得关闭旧 H5。
7. **变更单**：明确变更窗口、操作人、审批人、备份位置、验证命令、回滚触发条件、通讯方式。

## 3. 部署步骤（需正式生产变更审批，本轮未执行）

1. 记录部署前基线：`systemctl status nginx h5-mobile hse-readonly-api hse-candidate`、`ss -ltnp`、当前 `/opt/hse-candidate/current` 指向与 release 列表、磁盘、旧 H5 健康状态、日志位置。
2. 备份：生产 PG（按 DBA/云数据库能力执行逻辑/物理备份并校验恢复）；备份现有 Nginx 配置与候选 systemd unit（如存在）；保留旧 release。
3. 上传并解压固定 release 到 `/opt/hse-candidate/releases/<release-id>`；核对 SHA256SUMS；执行 `npm ci --omit=dev --no-audit --no-fund`（只限于候选目录）；`node --check app.js`。
4. 预检 `/etc/hse-candidate.env` 权限和关键变量存在性（不打印 secret 值）；确认 8791 空闲且属于候选；确认不会改 `/usr/bin/node` 与旧端口 8787/8790。
5. 按 `deploy/fix04/deploy-candidate.sh` 审批执行（`HSE_APPLY=YES` root）；或按等效手工步骤：记录 `previous_release` → 切换 `/opt/hse-candidate/current` → 安装/刷新独立 `hse-candidate.service` → 仅启动/重启候选 → 健康检查。
6. 健康检查：轮询 `http://127.0.0.1:8791/api/health` 返回 200；检查候选日志无 DB 连接/迁移错误/未授权任务；检查 `ss` 仅 8791 新监听，8787/8790/80/443 不受影响；确认 `h5-mobile`、`hse-readonly-api`、`nginx` 仍 active。
7. 如接 Nginx：先 `nginx -t` 再平滑 reload，核验旧域名既有路径仍到 8787、新 `/api/mobile/v1/`、`/api/wechat-auth/` 到 8791（如采用），观测 5xx/延迟；旧 H5 保持可回退。
8. 记录部署后证据：release hash、服务状态、端口、健康检查响应、日志片段、无生产迁移/无 DB 结构变更声明。

## 4. 部署后验证清单

- [ ] 候选进程使用 `/opt/hse-node22/...` Node ≥22.18.0，监听 127.0.0.1:8791；
- [ ] `/api/health` 200，登录/身份绑定/权限/隐患闭环/附件最小冒烟通过（使用经批准的测试账号，不打印 token）；
- [ ] 请求只写入 PG，不直写飞书；Outbox 产生并由 Worker 异步同步（首批范围）；审计写入正常；
- [ ] 旧 H5 `h5-mobile.service` active、8787 正常；`hse-readonly-api` active；正式 Nginx 旧路径无回归；
- [ ] 未发生生产库结构/数据未授权变更；部署日志和失败日志完整保留。

## 5. 回滚方案（需审批执行）

触发条件（任一）：候选启动/健康检查失败、旧 H5 或只读接口受影响、登录/权限/业务写入异常、数据不一致、Outbox 严重积压且无法在窗口内控制。

1. **流量层**：立即撤回/禁用新入口路由（恢复 Nginx 旧配置并 `nginx -t && reload`，或关闭候选域名）；确保所有用户回到旧 H5。旧 H5 全程不停止、不修改，天然作为第一回滚面。
2. **应用层**：
   - 若存在 `previous_release`：执行 `deploy/fix04/rollback-candidate.sh`（`HSE_APPLY_ROLLBACK=YES`），仅将 `/opt/hse-candidate/current` 切回上一 release、只重启 `hse-candidate.service`、轮询 8791 `/api/health`；
   - 若为首次部署无上一 release：停止并 disable `hse-candidate.service`（经批准可保留/删除候选 unit），保留候选日志与失败现场，不触碰 `h5-mobile.service`。
3. **数据层**：不删除已写入 PG 数据；记录切换窗口内新增/失败记录清单，按 `client_request_id`/审计与 Outbox 做补偿或标注，不覆盖历史数据；如迁移已执行且需回退，必须按经审批的数据库回滚/备份恢复方案执行，不得擅自改生产库。
4. **恢复验证**：旧 H5 登录/巡查/隐患/上传读写正常；旧服务 active、监听端口恢复；错误率回落；保留全部日志与证据，事后复盘再评审。

## 6. 隔离演练现状与本轮边界

- 已有隔离演练：Node22 启动候选 release `/opt/hse-candidate/releases/fix06-fd516a5`，`/api/health` HTTP 200，8791 监听；停止后旧服务/端口不变；`deploy-candidate.sh`、`rollback-candidate.sh` PLAN_ONLY exit 0（FIX06 证据）。
- 本轮未重新执行云部署/变更；未创建/修改 `/etc/hse-candidate.env`、systemd unit、正式 Nginx；未重启正式服务；未执行生产库备份/迁移/部署。
- 生产部署/回滚最终须结合生产 PG 只读核验结果、CI 恢复结果和正式变更审批执行；当前状态保持 `PRODUCTION_DEPLOYMENT=NOT_RUN`、`PRODUCTION_MIGRATION=NOT_RUN`。
