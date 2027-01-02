# FIX06 Linux 隔离预发部署演练报告（LINUX-PREPROD-REHEARSAL）

最终状态：**NOT_RUN（部分组件演练通过）**。没有独立 HSE 预发服务器；未接触腾讯云生产服务器；仅在隔离云主机 VM 上执行了不改变生产的安全组件演练。不得将本报告解读为 Linux 预发部署已通过。

## 1. 隔离环境事实

- 环境：`vm`（独立云主机，Ubuntu 22.04.5，kernel 6.6.95，约 9.7G overlay 可用），非腾讯云生产服务器。
- 能力盘点：`sudo -n true` exit 0（免密 root）；有 `nginx 1.18.0`、`openssl`、`runuser`、`systemd-analyze`、`curl`、`node 22`。
- 限制：PID1 为 `dumb-init`，`systemctl is-system-running` 返回 `offline`（无运行中 systemd）；无 `psql/postgres/initdb`、无 docker/podman；`apt-get update` 访问 archive 503，`apt-cache policy postgresql` 无候选；`gh` 未登录。无 `ubuntu` 账号，隔离权限测试使用脚本支持的 `HSE_RUN_USER=user HSE_RUN_GROUP=user`（真实非 root 用户）。

## 2. 已实际执行的组件演练

| 组件 | 实际动作 | 结果 | 证据 |
|---|---|---|---|
| 部署脚本/回滚脚本语法与 PLAN_ONLY | `bash -n`；`deploy-production.sh`（默认 PLAN_ONLY，非生产路径变量）；`rollback-production.sh`（PLAN_ONLY） | exit 0（不改系统） | `logs/linux-rehearsal/deploy-plan-only.log`、`rollback-plan-only.log`、对应 exit.txt |
| 模板静态校验 | `node deploy/fix06/validate-deploy-templates.cjs` | exit 0 | `logs/linux-rehearsal/validate-deploy-templates-vm.log`、exit.txt |
| systemd 单元语法/字段 | 替换占位路径与 `User=user` 后对主服务/Worker 两模板执行 `systemd-analyze verify` | exit 0（仅 verify，**不是 start/stop**） | `logs/linux-rehearsal/systemd-analyze-verify.log`（空输出 exit 0） |
| 部署权限加固 + 运行账号实测 + 回滚拒绝可写 release | `test-release-permissions.sh` root 执行，真实非 root `runuser` | 最终 exit 0，`PERMISSION_TEST_PASS`；失败 attempt1/2 保留 | `logs/linux-rehearsal/permission-test-attempt3-pass.log`、DEPLOY-PERMISSION-HARDENING.md |
| Nginx 反向代理配置 | 渲染 FIX06 Nginx 模板（替换 domain、TLS 自签证书路径、web root、upstream 端口，改为高位回环端口以隔离）并 `nginx -t` | `syntax is ok / test is successful` | `logs/linux-rehearsal/nginx-syntax.log` |
| 自签 TLS + HTTPS + 跳转 + 路由/静态页面 | 启动隔离 Nginx（自签证书，TLS1.3）与本地 Node stub upstream（**明确不是真实 Express/PG**），curl 验证：`/api/health`、`/api/mobile/v1/ping`、HTTP→HTTPS 301、`/` 静态页、openssl s_client 协议 | HTTPS 200、路由转发到 upstream、301 跳转、静态页返回、TLSv1.3 握手成功（仅证明 Nginx 模板/TLS/反代可用，不是应用部署） | `logs/linux-rehearsal/nginx-tls-proxy-test.log`；首次端口 18080 bind 失败日志在容器中间未持久化，已改用 28080/28443 成功，未将其计为 PASS |
| Nginx/旧 H5 生产配置 | 未连接生产 | NOT_RUN | — |

## 3. 未执行的必选演练项（NOT_RUN）

以下任务4必选内容因隔离环境能力受限/无独立预发环境而未实际执行，禁止写成通过：

1. 真实 release 应用部署（`HSE_APPLY=YES`）到 Linux 文件系统并安装生产依赖；本轮只做权限模型独立实测与 PLAN_ONLY。
2. 真实 `systemctl start/stop/restart hse-production.service` 与 `ProtectSystem=strict`/`ReadWritePaths` 运行时行为；VM 无 systemd PID1。
3. 真实 Node Express（本候选）与 PostgreSQL 连接的 Linux 启动、`/api/health`、管理员 JWT `/api/postgres/status` `online=true` 就绪检查；VM 无 PostgreSQL server/psql 且 apt 不可用，亦未把 Windows 本机 PG/Express 结果冒充 Linux 预发。
4. 真实部署后服务异常回滚、回滚后健康检查；仅验证了回滚脚本逻辑与权限门禁（`PLAN_ONLY` + 权限测试内回滚场景），不是生产/预发真实服务回滚。
5. 真实 Nginx 配置与现有旧 H5/TLS/域名共存检查（需生产只读盘点与独立预发域名）。

## 4. 解除限制所需最小外部资源

- 一台可用的隔离 Linux 预发环境（推荐独立临时云主机或在非生产 VPS/隔离 VM 上具备 systemd PID1），允许安装 PostgreSQL server/psql 或连接独立测试 PG，并具备域名/自签或测试 TLS；
- 或授权在隔离环境使用 `systemd` 容器/完整 VM（非生产主机）进行真实 start/stop 与回滚演练；
- 若只允许本机，则使用 WSL2/独立 Linux 虚拟机安装 systemd 与 PostgreSQL 后重跑本方案；当前 `vm` 不具备上述能力。

## 5. 结论

`PREPROD_DEPLOYMENT_STATUS = PARTIAL / NOT_RUN`（组件演练通过，真实 Linux 预发部署/服务启停/Express+PG/故障回滚未执行）。生产部署仍为 **NOT_RUN / 需要外部审批**。
