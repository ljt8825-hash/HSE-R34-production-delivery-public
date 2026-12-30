# SPRINT13 FIX02 · WP-C 权限边界 · HTTP + PostgreSQL 双验证报告（PERMISSIONS-VERIFY）

- 任务：HSE-Sprint-13-FIX02 WP-C
- 分支 / 工作树：`fix02/wp-c` @ `F:\hse-sprint13-fix02-gate\worktrees\wp-c`
- 基线 HEAD：`a585862f3b0b275b8f7bcd4ae52072dafd94230c`（tree `5c5812029ec2bd9b5cfd6be4313460eb714039c4`）
- 验证日期：2026-12-30
- 证据：`F:\hse-sprint13-fix02-gate\evidence\wp-c\probe-result.json`

## 1. 验证环境（隔离）

| 项 | 值 |
| --- | --- |
| PostgreSQL | `127.0.0.1:55434`，user `postgres`，trust，库 `test_hse_fix02_wpc`（pg_restore 自 `F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump`，种子 `seed-wpc02-permissions.sql`） |
| Express | `127.0.0.1:15854`（15854–15856 段内），`NODE_ENV=development`，内嵌 outbox / 飞书 / WPS 调度器未启用 |
| 未触碰 | 5432、55432、55433、腾讯云、生产库、Cloudflare、Nginx、飞书、WPS |
| 探针 | `tools/wp-c/probe-permissions.js`（Node 22.23.2，内置 `pg` + 全局 `fetch`） |

> 注：隔离 PG 为 sprint10 模板 dump，schema 与最新迁移版本存在少量列漂移；不影响权限闸门判定（闸门在 handler 之前生效），受影响的服务读查询在 §6 单独标注。

## 2. 夹具账号（隔离库合成数据，前缀 WPC02）

| 账号 | 角色 | 档案 / 组织 | 用途 |
| --- | --- | --- | --- |
| wpc02_admin | admin | 绑定 EMP01 | 监督角色放行对照 |
| wpc02_manager | hse_manager | 绑定 EMP02 | 监督角色放行对照 |
| wpc02_inspector | grid_inspector | 绑定 EMP03，在职 乡镇A | 未决角色拒绝对照 |
| wpc02_orgA_admin | township_manager | 绑定 EMP04，在职 乡镇A | 未决角色拒绝对照 |
| wpc02_orgA_emp | production | 绑定 EMP05，在职 乡镇A | 未决角色拒绝对照 |
| wpc02_orgB_emp | production | 绑定 EMP07，在职 乡镇B | 跨组织未决角色拒绝对照 |
| wpc02_nobind | production | `users.employee_id` 为空 | 身份未绑定 fail-closed 对照 |
| wpc02_noorg | production | 绑定 EMP08，无在职指派 | 无组织归属 fail-closed 对照 |
| wpc02_resigned | production | 绑定 EMP11，指派已 terminated | 离职 fail-closed 对照 |
| wpc02_disabled | production | `is_active=false` | 禁用账号对照 |

夹具业务归属：隐患 2 条（乡镇A / 乡镇B 各 1）；三违 1 条（被检查人为乡镇B EMP07）；事故 1 条（责任部门乡镇B）；网格巡查 2 条（A/B 各 1）。

## 3. 验证方法与步骤

1. 种子重置到干净状态；启动隔离 Express；
2. 逐账号 `POST /api/auth/login` 取 token（disabled 预期 403，不发 token）；
3. **T0 指纹**：登录完成后，对 14 张业务/鉴权/审计表取 `count(*)` 与整表 `md5(string_agg(t::text,...))`；
4. 闸门探测：7 个未决特征码端点 × 10 账号 + 无 token，逐角色记录 HTTP 状态与响应码；
5. 回归探测：三违 / 事故越权写路径；
6. 观察项（只读，不计判定）：隐患 / 三违 / 事故列表现状可见性；
7. **T1 指纹**：探测完成后再次取指纹，与 T0 逐表比对。

## 4. 闸门端点探测结果（核心）

**判定口径**：监督角色 `admin/system_admin/hse_manager` → 放行 200；其余已登录角色 → 403（拒绝层可能为未决闸门 `PERMISSION_PENDING_APPROVAL`，也可能为上游身份/组织 fail-closed 中间件 `403`；两者均为保守拒绝、不写库）；无 token → 401。

7 个特征码 × 11 探测对象 = **77 项，全部 PASS，0 失败**（`probe-result.json: gated[]`，`verdicts.failures = []`）。

| 特征码 / 端点 | admin | hse_manager | grid_inspector | township_manager | production A | production B | nobind | noorg | resigned | disabled | 无 token |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| WPC02-EMP-SELECTOR `GET /employees/selector` | 200 | 200 | 403 | 403 | 403 | 403 | 403 | 403 | 403 | 401 | 401 |
| WPC02-EMP-PROFILE `GET /employees/profile/list` | 200* | 200* | 403 | 403 | 403 | 403 | 403 | 403 | 403 | 401 | 401 |
| WPC02-EMP-DEPT-EMPLOYEES `GET /departments/:id/employees` | 200* | 200* | 403 | 403 | 403 | 403 | 403 | 403 | 403 | 401 | 401 |
| WPC02-EMP-CERTIFICATE `GET /certificates` | 200 | 200 | 403 | 403 | 403 | 403 | 403 | 403 | 403 | 401 | 401 |
| WPC02-EMP-SAFETY-PROFILE `GET /safety-profiles` | 200 | 200 | 403 | 403 | 403 | 403 | 403 | 403 | 403 | 401 | 401 |
| WPC02-POSITION-LIST `GET /positions` | 200 | 200 | 403 | 403 | 403 | 403 | 403 | 403 | 403 | 401 | 401 |
| WPC02-TRAINING-REQ `GET /position-training-requirements` | 200 | 200 | 403 | 403 | 403 | 403 | 403 | 403 | 403 | 401 | 401 |

\* 200 但 body `code=-1`：到达 handler 后命中隔离 dump 既有列漂移（见 §6），闸门放行判定本身有效。

- 非监督角色被拒时，闸门返回码 `PERMISSION_PENDING_APPROVAL`；nobind/noorg/resigned 由上游身份解析中间件先行拒绝（`code=403`，消息为「未绑定员工身份 / 无有效在职组织归属」），同样为 fail-closed。
- 无 token 一律 401（`authMiddleware`，闸门未旁路）。

## 5. 回归探测（FIX01 已闭环契约保持）

| 探测 | 实际状态 | 实际码 | 判定 | 说明 |
| --- | --- | --- | --- | --- |
| grid_inspector `POST /api/violations/` | 200 | -1 | PASS | MOBILE-05 允许进入提交入口，服务端权威身份/检查来源 fail-closed（校验拦截「查处来源为必填项」），无 DB 写入 |
| production_orgA `POST /api/violations/` | 403 | 403 | PASS | 非监督角色角色闸门拒绝「权限不足」 |
| township_manager_orgA `POST /api/accidents/` | 403 | 403 | PASS | 非监督角色角色闸门拒绝「权限不足」 |

## 6. 观察项（G-1 现状，只读，不计判定）

| 端点 | admin | hse_manager | township_manager A | production A | production B | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `GET /api/hazards` | 200 / 3 条 | 200 / 3 条 | 200 / 3 条 | 200 / 1 条 | 200 / 1 条 | production 已按组织收敛；township_manager 仍可见全量（G-1 待决，未擅自收窄，见决策表 D-1） |
| `GET /api/violations/` | 200 / 2 条 | 200 / 2 条 | 403 | 403 | 403 | 非监督角色 403（既有闭环） |
| `GET /api/accidents/` | 200 / 2 条 | 200 / 2 条 | 403 | 403 | 403 | 非监督角色 403（既有闭环） |

## 7. PostgreSQL 指纹比对（拒绝请求前后无变化）

**T0（登录完成后） vs T1（全部探测完成后）逐表比对：无差异（`fingerprint.noChange = true`，`fingerprint.changes = []`）。**

| 表 | T0 计数 | T1 计数 | T0 哈希（md5） | T1 哈希 |
| --- | --- | --- | --- | --- |
| users | 14 | 14 | 73cddcc851c13e4b0ec9feb5a115a122 | 同 T0 |
| employee | 12 | 12 | ed4b786751a06474f8b6a6b9f30f2776 | 同 T0 |
| hse_org_unit | 3 | 3 | d73f5a1f428445ae7f161f7d7c1a0817 | 同 T0 |
| employee_assignment | 6 | 6 | 90b1e8f3da8fe43790ca624ef042823a | 同 T0 |
| employee_certificate | 0 | 0 | null | null |
| hazards | 3 | 3 | e7ed76246474596ac98a2ffa7e6cbcec | 同 T0 |
| violation_records | 2 | 2 | f99ba055c0d7c62af683b87c32c682e2 | 同 T0 |
| accidents | 2 | 2 | 10373a8cc466cd07c17067ce616fe206 | 同 T0 |
| grid_inspection_records | 2 | 2 | 0ff151bb58a0f4432a851f574acea79a | 同 T0 |
| wechat_user_bindings | 8 | 8 | 42816f5367666101a4c2c0bf166ee7eb | 同 T0 |
| hse_assessment_deduction | 0 | 0 | null | null |
| token_blacklist | 0 | 0 | null | null |
| sys_operation_log | 38 | 38 | 6744ef5391da1419cb4b3d9941d8dcc4 | 同 T0 |
| pg_sync_outbox | 0 | 0 | null | null |

> 说明：`sys_operation_log` 在 T0（登录后）已为 38 条；探测阶段未新增。登录侧副作用（`login_attempts`、`last_login_at`）在 T0 前发生，不纳入 T0→T1 写入比对。被拒绝的写探测（三违/事故）未产生任何业务行。

## 8. 隔离与清理证明

- 验证后 Express 进程已停止，端口 15854 已释放（`Get-NetTCPConnection -LocalPort 15854` 无监听）；15855/15856 未占用。
- `server/` 目录无 `.env`（仅保留 `.env.example`）；无遗留临时环境变量注入到代码库。
- 种子与探针为合成夹具；未向远端推送，未修改 main / PR #7 / FIX01 候选 worktree。
- 日志：`F:\hse-sprint13-fix02-gate\logs\wp-c\express-15854.log`。

## 9. 缺口与未完成项（如实标注）

1. **G-1 业务口径未裁定**：township_manager 隐患全量可见、员工域宽读可见范围仍待业务书面确认（决策表 D-1/D-2/D-5）；当前闸门只对未决员工域宽读 fail-closed，隐患列表乡镇口径未收窄。
2. **隔离 dump schema 漂移**：`WPC02-EMP-PROFILE`、`WPC02-EMP-DEPT-EMPLOYEES` 监督角色到达 handler 后报 `column ea.dept_name does not exist` / `column org_unit_id does not exist`，属模板 dump 缺列，不在本轮权限收口范围；在完整迁移库上需复测监督角色读查询返回。
3. **未跑全量 Jest**：本轮以隔离 HTTP + PG 双验证为准；全量 Jest 由组织者统一调度（避免改写既有证据 JSON）。
4. **G-2/G-6 字段级归属**：特权角色行级收敛、被检查人/责任部门跨组织选择规则未实现，待 D-3/D-4 决策。
5. 状态：**PASS_WITH_GAPS**（闸门 fail-closed 与 DB 不变已验证；业务授权范围待裁定）。

## 10. 代码位置索引

| 项 | 位置 |
| --- | --- |
| 闸门中间件 / 注册表 / 监督角色 | `server/middleware/pendingApprovalGuard.js:25,32-47,90` |
| 选择器闸门 | `server/routes/hse-employee/selector.js:15,17,20,23` |
| 档案闸门 | `server/routes/hse-employee/profile-center.js:19,21,24,27,30,33` |
| 部门-人员闸门 | `server/routes/hse-employee/org-tree.js:12,31` |
| 证件闸门 | `server/routes/hse-employee/certificates.js:11,25,28,31,34,46,49` |
| 画像闸门 | `server/routes/hse-employee/safety-profiles.js:11,29,32,35,47,50,53,56` |
| 岗位闸门 | `server/routes/hse-employee/position.js:11,20` |
| 培训要求闸门 | `server/routes/hse-employee/trainings.js:10,46,49,52,55` |

提交 SHA：`d57c361cc0c5f47c3d733585e570ddabedfec3ad`（tree `e47ac655ccc97fb45357e4ce090fdc2e085b373b`，parent `a585862f3b0b275b8f7bcd4ae52072dafd94230c`），分支 `fix02/wp-c`，提交前缀 `fix(fix02-wp-c): ...`；未推送远端。
