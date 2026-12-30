# 03 WP-C 腾讯云独立候选部署准备

## 云端只读盘点结论（未改动正式服务）

- 主机：Ubuntu 22.04.5 LTS，SSH 用户 ubuntu；当时根盘 51G 可用、内存约 3.7G。
- 现有运行时：`/usr/bin/node` v20.20.2，不满足候选 Node >= 22.18.0；无 pnpm/docker/psql。
- 现有服务：`nginx`、`h5-mobile`、`hse-readonly-api` 均 active；监听 80/443、127.0.0.1:8787、127.0.0.1:8790；8791 空闲。
- 盘点时 `/opt/hse-node22`、`/opt/hse-candidate`、`/etc/hse-candidate.env`、`/etc/systemd/system/hse-candidate.service` 均不存在。
- 原始只读盘点日志中的生产路径不进入公开包；公开包只保留结果摘要。

## 安全准备动作（已执行，不影响生产服务）

1. 并行安装独立 Node v22.23.2 到 `/opt/hse-node22`（SHASUMS256 校验通过，未覆盖系统 `/usr/bin/node`）。
2. 上传并解压候选 bundle 到 `/opt/hse-candidate/releases/fix05-551718f`，包含 `server/`、Vben `dist` 放到 `web/`、`deploy/fix04/`。
3. 使用 `/opt/hse-node22/bin/npm ci --omit=dev` 安装生产依赖；首次发现 `zod` 被声明在 devDependencies 导致启动失败，已在候选提交 `551718f` 中修复并重新部署；复测 `ZOD_OK 4.4.3`、`node --check app.js` 通过。
4. 仅用临时随机环境变量在 127.0.0.1:8791 启动候选做运行时烟测：`/api/health` HTTP 200、`{"code":0,"data":{"status":"ok",...}}`，`ss` 确认 8791 监听；测试后已停止该临时进程。测试连向 `DB_PORT=1` 的占位地址，未连接生产库、未执行迁移。
5. 准备前后 `nginx`、`h5-mobile`、`hse-readonly-api` 均保持 active；未创建/重启正式 systemd 服务，未写 `/etc/hse-candidate.env`，未改 Nginx，未触碰生产密钥/数据库配置。

日志：`logs/cloud-candidate-prep.log`、`logs/cloud-candidate-smoke.log`。

## 状态判定

`CLOUD_CANDIDATE_DEPLOYMENT_PASS = PARTIAL — ISOLATED_RUNTIME_SMOKE_PASS`
- 通过：云端独立 Node22、独立候选目录、生产依赖安装、`node --check`、独立端口 8791 启动与健康检查、旧服务无影响。
- 未执行（`NOT_RUN / PENDING APPROVAL`）：`/etc/hse-candidate.env` 正式内容、`hse-candidate.service` 安装与启用、独立 Nginx 站点、连接生产只读/正式数据库、systemd 环境下重启与回滚验证。上述涉及正式配置或生产 DB，须先提交操作方案经 ChatGPT 审核并授权。

## 可执行部署与回滚

候选仓库已提供并可复用的脚本：`deploy/fix04/deploy-candidate.sh`、`rollback-candidate.sh`、`env.candidate.example`、`hse-candidate.service.template`、`nginx-hse-candidate.conf`。部署脚本要求 `HSE_APPLY=YES` 且 root，安装/校验 Node22，复制 release，`npm ci --omit=dev`，检查 `/etc/hse-candidate.env`，安装/重启 `hse-candidate.service`，轮询 8791 `/api/health`，校验 `h5-mobile` 前后 active；回滚脚本默认 `PLAN_ONLY`。获得批准后再执行正式 service/Nginx/生产 DB 接入步骤。
