# 06 候选部署准备、Node22 启动与回滚演练

## 1. 腾讯云环境与部署目录方案

- 系统 Node：`/usr/bin/node` v20.20.2，保持不改，继续服务旧 H5/search 只读接口。
- 并行 Node22：`/opt/hse-node22/bin/node` v22.23.2（FIX05 已安装；本轮只读核验）。注意当前实际目录不是 `current` 软链；`deploy/fix04/deploy-candidate.sh` 在检测不到 `/opt/hse-node22/current/bin/node` 时会按校验和下载安装并创建 `current`，不覆盖 `/usr/bin/node`。
- 隔离候选根目录：`/opt/hse-candidate/releases/`，本轮烟测 release：`/opt/hse-candidate/releases/fix06-fd516a5`（含 `server/`、`web/`、`deploy/`）。
- 候选端口：`127.0.0.1:8791`，不占用旧 H5 的 8787、只读接口 8790、Nginx 的 80/443。
- 候选环境变量：`/etc/hse-candidate.env`（当前不存在，本轮未创建生产候选环境/密钥文件；需审批后由安全通道注入，`chmod 600 root:root`）。
- 候选 systemd 模板：`deploy/fix04/hse-candidate.service.template`（独立服务名 `hse-candidate.service`，本轮未安装到 `/etc/systemd/system`）。
- 候选 Nginx 配置：`deploy/fix04/nginx-hse-candidate.conf`（独立站点/端口，本轮未写入 `/etc/nginx`）。
- 日志/诊断：systemd 使用 journal（`journalctl -u hse-candidate`），应用日志由服务输出；部署脚本健康检查失败时输出最近 80 行候选日志，不触碰正式服务日志。

## 2. 本次隔离烟测实际执行（不影响正式服务）

日志：`logs/cloud-candidate-smoke-fix06.log`

1. 从本地候选构建输出打包 `server/ + web/ + deploy/`（ZIP/tar 仅私有传输），解压到 `/opt/hse-candidate/releases/fix06-fd516a5`。
2. 使用 `/opt/hse-node22/bin/node` v22.23.2 + npm 10.9.8，在 release `server/` 执行 `npm ci --omit=dev --no-audit --no-fund`，exit 0；`zod` 版本 4.4.3；`node --check app.js` exit 0。
3. 启动候选进程使用非生产临时环境：`NODE_ENV=production`、`PORT=8791`、`HOST=127.0.0.1`，数据库指向 `127.0.0.1:5432` 的不存在 smoke 库/临时占位凭据（并故意不提供生产凭据），关闭 Worker。启动日志明确出现数据库 `ECONNREFUSED`，但应用成功监听并返回健康检查：`HTTP 200`，响应 `{"code":0,"data":{"status":"ok",...,"environment":"production"}}`；`ss` 显示监听 `*:8791`（node pid 3419290），未连接或迁移任何生产数据库，日志中 DDL/DML/migration 关键命中为 0。
4. 停止烟测进程后复核：`nginx=active`、`h5-mobile=active`、`hse-readonly-api=active`、`hse-candidate=inactive`（未创建服务）；监听端口恢复为 22/80/443/8787/8790，无 8791。
5. 验证 `deploy/fix04/rollback-candidate.sh`（默认 `PLAN_ONLY`，只打印计划不改服务器）与 `deploy/fix04/deploy-candidate.sh`（默认 `PLAN_ONLY`）均 exit 0。
6. 未修改正式 Nginx、未安装候选 systemd、未设置 enable/start 正式服务、未修改 `/etc/hse-candidate.env`、未重启旧 H5、未触碰生产数据库。

## 3. 正式部署（需审批后执行，不自动执行）

部署脚本：`deploy/fix04/deploy-candidate.sh`，要求 `HSE_APPLY=YES`、root、`HSE_RELEASE_SRC` 含 `server/package.json` 与 `web/index.html`、已注入 `/etc/hse-candidate.env`：

1. 记录部署前 `h5-mobile` 状态并检查 `8791` 空闲/归属候选服务；
2. 保证 Node22 在 `/opt/hse-node22/current/bin/node` 可用；
3. 复制 release 到 `/opt/hse-candidate/releases/<release>`，`npm ci --omit=dev`，`node --check app.js`；
4. 记录 `previous_release`，切换 `current` 软链；
5. 安装独立 `hse-candidate.service`（只重启/启动候选服务，不改旧 H5/Nginx）；
6. 轮询 `http://127.0.0.1:8791/api/health`；失败输出日志并退出，不自动切换流量；
7. 部署后确认旧 `h5-mobile` 仍 active，未改 Nginx/旧 H5/生产 DB。

## 4. 回滚步骤

- 脚本：`deploy/fix04/rollback-candidate.sh`，默认 `PLAN_ONLY`；审批后 `HSE_APPLY_ROLLBACK=YES` root 执行。
- 若存在 `previous_release`：将 `/opt/hse-candidate/current` 切回上一 release，仅重启 `hse-candidate.service`，轮询候选 8791 `/api/health`；不触碰 `h5-mobile.service`、Nginx、数据库或密钥。
- 若不存在 `previous_release`：停止并 disable `hse-candidate.service`（可选 `HSE_STOP_SERVICE=YES` 删除候选 unit），保留失败日志。
- 本轮演练结果：隔离 release 已成功启动并健康检查 200；停止后旧服务与端口状态不变，`rollback-candidate.sh` / `deploy-candidate.sh` PLAN_ONLY 均正常输出。正式 systemd/Nginx 接管因生产变更审批边界未执行，状态为 `NOT_RUN`。

## 5. 状态

`LOCAL_DEPLOYMENT_PASS=PASS — ISOLATED_NODE22_SMOKE_AND_STOP_ROLLBACK`
`CLOUD_CANDIDATE_DEPLOYMENT_PASS=PASS (isolated runtime smoke only; formal systemd/Nginx cutover NOT_RUN, pending approval)`
