# WP-D：旧 H5 与飞书直写入口收口方案

- 任务：`HSE-UNIFIED-PRODUCTION-READINESS-01`
- 盘点时间：2026-12-31（UTC+8）
- 证据：
  - `evidence/WP-B-WP-D-prod-runtime-code-raw.log`
  - `evidence/WP-B-WP-D-prod-code-summary-raw.log`
  - `evidence/WP-B-WP-D-prod-health-logs-raw.log`
  - `evidence/WP-D-prod-wps-and-frontend-raw.log`
- 约束：本轮只读盘点，未关闭旧 H5、未修改 Nginx/systemd/Cloudflare/飞书/小程序/生产配置，未写入任何飞书或数据库数据。

## 1. 当前线上 `/opt/h5-mobile` 的真实链路（VERIFIED）

```
手机浏览器 / 旧 H5 页面
  → https://njbkxxhpt.cn (Nginx 443)
  → http://127.0.0.1:8787 (h5-mobile.service, /usr/bin/node /opt/h5-mobile/node/server.mjs)
  → import worker from '../worker/deploy.js'
  → /api/* 与 /wps/* 交给旧 Worker
  → worker/storage/feishuAdapter.js → 飞书开放平台 bitable API
```

健康检查实测：

```json
{"ok":true,"service":"h5-mobile","backend":"feishu","ts":1798674670871}
```

`backend: "feishu"`，不是 PostgreSQL。

关键文件/特征：

- `/opt/h5-mobile/node/server.mjs`：12,861 bytes，SHA256 `cb4d86751e8efa6d9a06e4492701dc68759d93eed6e2eee5fa8eb1c814ce6500`；监听 `127.0.0.1:8787`；只导入 `../worker/deploy.js`；存在 `/__health`。
- `/opt/h5-mobile/worker/deploy.js`：271,667 bytes，含 `createRecords`、`updateRecord`、`batchDelete`、`uploadMedia`、`ensureField` 等飞书多维表格写调用；`feishuAdapter` 为存储适配器。
- `/opt/h5-mobile/worker/index.js`：275,402 bytes，与 `deploy.js` 内容高度相近；当前进程直接加载的是 `deploy.js`，但 `index.js` 同目录存在，收口前必须确认并处理残留版本。
- `/opt/h5-mobile/worker/storage/feishuAdapter.js`：17,390 bytes，SHA256 `11b9a734b457079b388ab6fb2361b9040d0c002684d43283bbc85dbb301f8e78`（12-23 更新）。
- 旧 Worker 关键词统计：`open.feishu.cn`=5、`bitable`=22、`createRecord`=14、`updateRecord`=32、`batchDelete`=6、`uploadMedia`=8、`ensureField`=30、`feishuAdapter`=14；`postgres`=0、`DATABASE_URL`=0、`DB_HOST`=0、`outbox`=0、`pg_sync_outbox`=0、`/api/mobile/v1`=0。
- `wrangler.toml` 仅键名显示：`STORAGE_BACKEND`、`FS_APP_TOKEN`、多个 `FS_*_TABLE_ID`、`MOBILE_LOGIN_ENABLED`、`MOBILE_SESSION_TTL_SECONDS`、`ALLOW_WPS_WRITE`、`WPS_*`、`TRAIN_*` 等；没有 `DB_*`/`DATABASE_URL`/`PG*` 键名。值未输出。

## 2. 是否仍直接写飞书？哪些功能绕过 HSE Express？

**是。生产当前唯一的业务后端就是旧 H5 Worker，它直接把业务数据写入飞书多维表格；当前没有任何 HSE Express 业务进程接收这些请求，也没有 PostgreSQL/Outbox。**

旧 Worker 路由（`deploy.js` 第 4791 行起）覆盖：

- `POST /api/mobile/auth/login`、`POST /api/mobile/auth/logout`、`POST /api/mobile/auth/password`
- `GET /api/mobile/me`、`/api/mobile/org/subordinates`、`/api/mobile/org/towns`、`/api/mobile/org/teams`、`/api/mobile/roster`、`/api/mobile/geo/regeo`
- 巡查：`/api/mobile/patrol/meta`、`/api/mobile/patrol/submit`、`/api/mobile/patrol/attach`、`/api/mobile/patrol/records`
- 隐患：`/api/mobile/hazard/submit`、`/ai-fill`、`/list`、`/detail`、`/assignable`、`/assign`、`/todos`、`/rectify`、`/review`
- 任务/汇总：`/api/mobile/assign`、`/api/mobile/assign/complete`、`/api/mobile/dispatched`、`/api/mobile/summary`、`/api/mobile/inbox`
- 培训：`/api/mobile/training/*`
- 照片：`POST /api/mobile/upload`、`GET /api/mobile/photo`
- 微信：`/api/mobile/wx/status`、`/api/mobile/wx/bind`
- 历史代理：`POST /wps/records/create`（注释明确“历史路径名保留的最小 records create 代理，后端即飞书主台账”；原 `ALLOW_WPS_WRITE` 写开关已废除，但仍写飞书）

旧 H5 前端 `frontend/app.js`、`check.app.js` 等实际调用上述 `/api/mobile/*`；`config.js` 设置 `API_BASE=''`（同源）。访问日志中也出现 `/api/mobile/*` 业务请求，说明旧链路仍在真实使用。

## 3. 身份认证与权限现状（部分验证，不能过度声明）

由旧 Worker 源码与前端代码可见：

1. **Worker Session JWT**：旧 Worker 用 `WORKER_SESSION_SECRET` 签发自己的会话 JWT；登录由手机号+派生密码/密码哈希完成。多数 `/api/mobile/*` 处理函数检查 `WORKER_SESSION_SECRET` 并调用 `verifyWorkerSession(bearerToken(request), ...)`；`/api/mobile/auth/login` 本身公开；`/api/mobile/upload`、`/api/mobile/photo` 等由 Bearer 保护。
2. **`/wps/records/create` 历史代理**：使用 `JWT_VERIFY_SECRET` 做 HS256 验签（注释说明与外层 JWT 体系共享 secret），拒绝未配置 secret 的请求；仅放行白名单字段；但这是**旧 Worker 的信任旁路**，不是 HSE Express 统一认证/权限链。
3. **旧前端本地会话**：H5 把会话 token 存在 `localStorage`（兼容迁移 `sessionStorage`），并可在用户勾选“记住我”时把手机号+密码存到 `localStorage`（用户主动选项）；这是前端设计事实，不等同于后端无认证，但属于安全风险（终端被共享/窃取时风险）。
4. **结论边界**：工具链抽样/关键词与代码片段证明多数写入口有旧 Worker 会话校验，但本轮不是逐路由渗透测试；**不能出具“旧 Worker 绝对没有未认证写入口”的保证**。可以确定的是：**所有旧 Worker 写入都不经过 HSE Express 统一身份、项目/乡镇/部门数据权限和 PostgreSQL 事务/Outbox，属于必须收口的旁路写入体系。**

旧 Worker 还保留 `/api/mobile/wx/bind`、`wx/status` 等微信绑定路由；本次未读取飞书/WPS 数据，也未调用这些接口。

## 4. 历史数据是否只在飞书？

- **已验证**：当前生产没有发现 PostgreSQL 服务/5432、没有 HSE Express；旧 Worker 没有 PG/Outbox 代码；健康检查 `backend=feishu`；旧 Worker 的存储适配器是 `feishuAdapter`。
- **因此可高置信推断**：截至本盘点时，生产业务数据（巡查、隐患、培训、照片 token 关联、任务等）的正式存储仍是飞书多维表格，未进入 PostgreSQL；旧 WPS 相关配置/历史 `/wps/records/create` 路径也存在，但代码注释表明该代理最终写飞书主台账。
- **未验证**：飞书表中的实际记录数、字段完整性、附件对象、历史脏数据、是否存在只在本地/其他表中保存的数据；读取飞书需要项目所有者授权并遵守最小范围。收口前必须导出快照做数量/字段比对，不能仅凭代码断言“无数据丢失”。

## 5. 目标架构（不可偏离）

- PostgreSQL：唯一正式业务数据底座（正式记录、版本、审计、附件元数据、业务关联）；
- HSE Express：统一业务 API，Vben PC、H5/小程序共用；
- Outbox 与业务数据同事务写入 PostgreSQL；
- Worker 异步、幂等同步飞书；飞书写入失败不影响 PostgreSQL 正式保存；
- 飞书只作为展示/协作副本，不允许飞书反向覆盖 PostgreSQL；
- 禁止双主写、禁止小程序直连 PG/直接写飞书、禁止新旧接口并行写正式数据。

## 6. 旧 H5/飞书写入口收口与切换方案（待审批，不执行）

### Phase 0：冻结范围与入口清单（前置）

- 项目所有者确认旧 H5 域名、用户范围、移动端入口和停写窗口；
- 对 `/opt/h5-mobile`、`worker/deploy.js`、`worker/index.js`、`worker/storage/feishuAdapter.js`、`/wps/records/create`、`wx/bind` 及所有 `/api/mobile/*` 写接口形成逐路由清单（方法、认证、写入表、调用页面）；
- 只读检查 `/etc/h5-mobile/h5-mobile.env` 的权限与配置归属由项目所有者/DBA 在受控环境完成；不在公开报告输出值。

### Phase 1：飞书/WPS 数据快照与基线

- 由项目所有者授权只读导出飞书多维表格（或由具备权限的人员执行）：
  - 表清单、字段、记录总数、附件 token 数量、最后更新时间；
  - 导出文件放受控私有存储，记录 SHA256 与导出时间；禁止上传公开仓库。
- 记录旧 H5 当前版本文件 SHA256、systemd 配置、Nginx 配置、Cloudflare/Worker 配置版本（脱敏）。

### Phase 2：部署统一 Express/PG 到“只读/不可对外写”状态

- 在独立环境或经审批的新发布目录部署候选 `c0f23a18`、PostgreSQL、Outbox Worker 与 Node 22 运行时；
- 先只启用健康检查和只读查询；Nginx 不切换正式流量；
- 完成 WP-C 的数据库迁移与备份门禁；
- 禁止旧 H5 与新 Express 对同一业务的并行写入（任何影子写入仅使用隔离表/隔离库，不触碰正式飞书表）。

### Phase 3：历史数据导入 PostgreSQL（一次性受控回填）

- 按“业务表→映射键→附件元数据→审计/版本”的顺序导入；
- 使用幂等键（`client_request_id`、旧记录 ID 等）防止重复；每批记录导入台账与校验和；
- 导入后核对总数、关键业务状态分布、抽样字段、照片关联、责任人/时间；
- 导入期间旧 H5 保持只读或停写（由项目所有者决定停写窗口），防止产生孤立新数据。

### Phase 4：双读比对与小范围灰度

- Express 提供候选 `/api/mobile/v1/*`；先让只读查询/后台页面使用 PG 数据；
- 对比 PG 与飞书副本的关键统计（按乡镇、状态、日期、提交人）；
- 仅对内部受控用户开启小范围写测试（测试标识/隔离项目），验证版本、审计、Outbox 同事务与飞书写副本异步成功；
- 任何双读差异记录为阻断，不能以“飞书为准”反向覆盖 PG。

### Phase 5：切换流量与关闭旧写入口

- 维护窗口内：
  1. 冻结旧 H5 **所有写入口**：Nginx 对旧写路径返回 `410/503` 或 Cloudflare/Worker 路由禁用（保留只读查询按需）；不得只在前端隐藏按钮；
  2. 将 `/api/mobile/*`、`/wps/records/create` 等旧写路径从用户可访问入口移除；保留审计日志证明无请求到达；
  3. 将前端/小程序/PC 的新请求指向 Express `/api/mobile/v1/*` 或 `/api/*`；
  4. 验证 Express 健康检查、登录、查询、写入、版本、附件、Outbox；监控错误率/延迟/写入事务；
  5. 记录切换前后的生产配置差异与时间线，全程可回滚。

### Phase 6：旧代码退役与证据

- 确认旧 Worker 无请求、无定时任务/后台批处理后，经审批停用 `h5-mobile.service` 或将其限制为静态只读；保留旧版本归档和 SHA256；
- 清理/标识 `/opt/hse-candidate/releases` 旧暂存目录，防止误启动（需审批）；
- 留存切换演练证据、停写验证、导出/回填比对、Outbox 同步记录和最终验收报告。

## 7. 失败与回滚设计（保证历史数据不丢失、业务不中断）

| 场景 | 回滚/处置 | 数据策略 |
|---|---|---|
| Phase 2/3 前失败（未切流） | 不影响旧 H5；继续旧服务运行 | 无正式数据变化；清理未上线配置/隔离数据 |
| 回填失败/校验不一致 | 停止回填，保留已导入到 PG 的隔离/记录，修复脚本后按幂等键重跑 | 不删除飞书源；保留导入批次台账 |
| 灰度期 Express 写失败 | 立即停止灰度，不放开旧写入口；修复/回退代码版本 | 已写入 PG 的记录不自动同步回飞书除非 Outbox 成功；记录补偿 |
| 切流后短时间验证失败，需回退旧 H5 | 冻结新写入 → 保留 PG 当日新增数据并导出/对账 → 恢复旧 Nginx/Worker 配置 → 对切流期间 PG 正式记录做人工/脚本补录到飞书（仅在回退审批下） | **禁止简单把旧写入口重启就恢复双写**；切流期间 PG 新数据不能丢；回滚前必须完成快照和对账 |
| 飞书同步失败（Outbox Worker） | 不影响 PG；Worker 重试/告警；修复网络/凭据后幂等补偿 | 飞书是展示副本，不得反向覆盖 PG |
| 旧 H5 读多写少、不能长停 | 采用低峰窗口 + Nginx 写路径 `410/503` + 前端只读公告；提前演练 | 停写期间记录用户/终端队列与补录流程，项目所有者确认可接受 |

回滚前提：旧 `h5-mobile.service`、`/opt/h5-mobile` 代码与 `/etc/nginx/sites-enabled/h5-mobile` 配置在切换前有完整备份和 SHA256；Cloudflare/Worker 配置版本可回退（需项目所有者授权）；回滚操作必须由项目所有者/运维执行，本轮不执行。

## 8. WP-D 结论

```
LEGACY_H5_DIRECT_FEISHU = CONFIRMED_ACTIVE
LEGACY_H5_BYPASSES_EXPRESS = CONFIRMED (all current business traffic)
UNIFIED_AUTH_WRITE_ENTRY_CONFIRMED = NO (old Worker session / shared JWT verified, but no Express unified auth; full route audit pending)
HISTORICAL_DATA_ONLY_IN_FEISHU = HIGH_CONFIDENCE (not yet exported/quantified)
CUTOVER_EXECUTED = NO
```

收口必须先把飞书历史数据快照、PG 回填、Express 双读验证和停旧写入口做成一个受控切换包；在此之前不得部署切换或声称双底座已完成。
