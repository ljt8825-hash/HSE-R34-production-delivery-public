# 安全总览（PC 首页）隐患统计数据契约 — RECHECK-C

> 任务：PC 首发隐患统计以 `public.hazards` 为**唯一权威台账**，移除对 `hazard_record` /
> `rectification_task` / `review_record` 的查询与当前统计域；前端首页不得出现「旧链/新链」表述。
>
> 基线：分支 `fix/recheck-c-overview-authority`，HEAD `f1517b8996484d9effd83282116a7981562f5d5e`，
> Tree `69b27da1382cf8d293670369d9e6658b9858dd98`，Parent `a622f43a5c79b543365ce56ffa913827f7ab2fd4`。

---

## 1. 接口与鉴权

| 项 | 值 |
|---|---|
| 路由 | `GET /api/hse/safety-overview/summary`（`server/routes/safety-overview.js`） |
| 权限码 | `requirePermission('hse:overview:view')`（未认证 → 401；无权限 → 403；admin 持有 → 200） |
| 服务入口 | `safetyOverviewService.summary(query)`（`server/services/safetyOverviewService.js`） |
| Controller | `server/controllers/safetyOverviewController.js`（先 await 描述符，再 `respond` 统一封套） |
| 查询参数 | `year`（缺省当前年）、`month`（1–12，缺省全年；非法 → `err(-2)`） |
| 读权限 | 服务只读，零 INSERT/UPDATE/DDL。 |

成功封套：`{ code: 0, success: true, message, data: { meta, domains, integrity } }`。
整体不可用封套：`{ code: -1, success: false, message, reason: 'DATABASE_UNAVAILABLE', probe, affectedDomains? }`。

## 2. 隐患域（`domains.hazard`）输出契约（修改后）

隐患统计**仅**来自 `public.hazards`（`COALESCE(is_deleted, false) = false`）。

| 字段 | 类型 | 口径 / 派生来源 |
|---|---|---|
| `status` | `'ok' \| 'schema_missing' \| 'error'` | 单域降级语义，见 §6 |
| `source` | string | 固定文案：`public.hazards（PC 首发隐患唯一权威台账）` |
| `sourceNote` | string | 明确：仅查 `public.hazards`；不查询 `hazard_record` / `rectification_task` / `review_record`，不与历史链合并，不构成第二套当前闭环；归属口径与 `hazardScope` 一致（`responsible_dept_id`） |
| `cumulative.total` | number | 权威 hazards 全历史总数 |
| `cumulative.open` | number | `COALESCE(status,'') <> 'closed'` |
| `cumulative.closed` | number | `status = 'closed'` |
| `cumulative.overdue` | number | 未闭环 且 `hazard_date` 非空 且 `hazard_date + COALESCE(deadline_days,30) * INTERVAL '1 day' < CURRENT_DATE`（与 `hazardService` 逾期口径同源） |
| `cumulative.orgAttributed` | number | `responsible_dept_id IS NOT NULL` |
| `cumulative.orgUnattributed` | number | `responsible_dept_id IS NULL`（未归属记录不随意归入部门） |
| `byStatus.discovered` | number | `status = 'discovered'` |
| `byStatus.processing` | number | `status = 'processing'` |
| `byStatus.pendingReview` | number | `status = 'pending_review'` |
| `byStatus.closed` | number | `status = 'closed'`（与 `cumulative.closed` 同源） |
| `byReviewResult.pass` | number | `review_result = 'pass'` |
| `byReviewResult.fail` | number | `review_result = 'fail'` |
| `period.count` | number | 本期（year[/month] 范围，按 `hazard_date`）新增条数 |
| `byLevel` | `Record<risk_level, number>` | 按 `risk_level` 真实分组，空值归 `未定级` |

**权威状态机**：`hazards.status ∈ discovered / processing / pending_review / closed`；
`review_result ∈ pass / fail`。前端卡片与 C 区分布全部由上述当前行状态派生，不查询旧表、不编造字段。

### 2.1 前端实际消费字段（`web-naive`）

API 类型 `安全看板vben/apps/web-naive/src/api/hse/safety-overview.ts`：

- `HazardDomain.cumulative.{total, open, closed, overdue, orgAttributed, orgUnattributed}`
- `HazardDomain.byStatus.{discovered, processing, pendingReview, closed}`
- `HazardDomain.byReviewResult.{pass, fail}`
- `HazardDomain.period.count`、`HazardDomain.byLevel`

页面 `安全看板vben/apps/web-naive/src/views/hse/safety-overview/index.vue`：

| 页面位置 | 消费字段 |
|---|---|
| 卡片「隐患总量」 | `cumulative.total`；子项 `period.count`（本期新增）、`cumulative.closed`（已闭环） |
| 卡片「待闭环隐患」 | `cumulative.open`；子项 `cumulative.overdue`（逾期未闭环） |
| 卡片「隐患待复查」 | `byStatus.pendingReview`；子项 `byReviewResult.fail`（复查未通过）、`byReviewResult.pass`（复查通过） |
| 卡片「整改中隐患」 | `byStatus.processing`；子项 `byStatus.pendingReview`（待复查） |
| C 区「隐患治理情况」 | `byLevel` 分级标签；`byStatus.*` 状态分布；`cumulative.orgAttributed / orgUnattributed` 组织归属 |

其余域（`inspection / violation / training / accident / targets / org`）契约与本次收口前保持不变，
`integrity.domainsOk` 随实际域数量统计（当前 7 域）。

## 3. 修改前后输出契约对比

### 3.1 后端 `domains` 域键

| | 修改前 | 修改后 |
|---|---|---|
| 域键集合 | `hazard`、`hazardRecord`、`rectification`、`inspection`、`violation`、`training`、`accident`、`targets`、`org`（隐患相关三套并存） | `hazard`、`inspection`、`violation`、`training`、`accident`、`targets`、`org`（7 域） |
| 隐患数据来源 | `hazards` 与 `hazard_record` 双写口径并列，另由 `rectification_task` / `review_record` 派生整改/复查统计 | 仅 `public.hazards` |
| `hazardRecord` 域 | 输出 `hazard_record` 当前统计（被前端当作「新链」展示） | **已移除**，响应体不出现 `hazardRecord` 域键 |
| `rectification` 域 | 输出 `rectification_task` 当前统计 | **已移除**，响应体不出现 `rectification` 域键 |
| 历史三表 SQL | 服务内存在 `hazard_record` / `rectification_task` / `review_record` 查询 | 服务内无任何对三张历史链表的查询（单测回归断言） |

### 3.2 前端

| | 修改前 | 修改后 |
|---|---|---|
| 首页卡片 | 同时展示 `hazards`（旧链）与 `hazard_record`（新链）两套隐患统计，含「隐患待复查（新链）」「整改逾期（未完成）」等旧链卡 | 仅展示权威 `hazards` 派生卡片；移除旧链卡片 |
| 文案 | 出现「旧链/新链」两套口径表述 | 页面 DOM 无 `旧链 / 新链 / 旧隐患链 / 新隐患链 / 旧隐患 / 新隐患` 字样；C 区标题由「隐患治理情况（旧链）」改为「隐患治理情况」 |
| 类型 | 含 `HazardRecordDomain`、`RectificationDomain` 及 domains 中 `hazardRecord` / `rectification` | 类型已删除；`HazardDomain` 增补 `byStatus` / `byReviewResult` |

> 说明：仓库内其他模块（检查中心、三违、事故、考核分析等）自身的 `rectification*` 字段与
> `hazard_record` 只读历史展示属于既有业务边界，**不在本次收口范围**，未改动。

## 4. 错误语义（保持不变，不得伪装成零）

| 场景 | 语义 |
|---|---|
| 真实零值（表存在、无匹配行） | 对应计数为 0，`status=ok` |
| 缺表 `42P01` / 缺列 `42703` | 单域 `status='schema_missing'`（reason `TABLE_MISSING` / `COLUMN_MISSING`），其余域仍正常返回 |
| 单域其他异常 | `status='error'`（reason `UNEXPECTED_DB_ERROR`），真实故障上浮，不按 0 处理 |
| 整体断连（探针 `SELECT 1` 失败，或域查询阶段命中连接类错误 08xxx/57P01-03/53300/ECONNREFUSED 等） | 整体 `err(-1)`，`reason='DATABASE_UNAVAILABLE'`，带 `probe` / `affectedDomains`，绝不返回全 0 假正常 |
| `month` 参数非法 | `err(-2)`，不返回数据 |

## 5. 修改文件清单（业务源码，4 个）

| 文件 | 改动 |
|---|---|
| `server/services/safetyOverviewService.js` | 隐患域收口为仅查 `public.hazards`；删除 `runHazardRecordDomain`、`runRectificationDomain` 及对应 runner；新增 `byStatus` / `byReviewResult` 派生；`source/sourceNote` 标注唯一权威台账；逾期/分级/归属口径对齐 `hazardService` / `hazardScope` |
| `server/__tests__/safetyOverview.unit.test.js` | 新增回归断言：服务 SQL 不命中 `hazard_record|rectification_task|review_record`，隐患域只引用 `hazards` 与 `responsible_dept_id`（不得出现 `org_unit_id`）；覆盖缺表/缺列/异常/断连/targets 未配置/org 分层/controller 契约 |
| `安全看板vben/apps/web-naive/src/api/hse/safety-overview.ts` | 删除 `HazardRecordDomain`、`RectificationDomain` 及 domains 旧链键；`HazardDomain` 增补 `byStatus` / `byReviewResult` |
| `安全看板vben/apps/web-naive/src/views/hse/safety-overview/index.vue` | 移除旧链卡片与旧链文案；隐患卡片改绑权威 hazards 派生字段；C 区展示状态分布与归属口径 |
| `安全看板vben/apps/web-naive/src/views/hse/__tests__/overview-authority.spec.ts` | 前端源码级回归断言：页面无旧链/新链表述、API 类型无 `hazardRecord`/`rectification` 旧链域、页面只绑定 hazards 派生字段 |

非交付物（测试脚本、日志、截图、结果文档）位于 `working/tasks/c/`，不进入业务仓库提交。

## 6. 播种期望值（API 与浏览器同一套，基准日 2027-01-02）

| 指标 | 值 |
|---|---|
| `cumulative.total / open / closed / overdue` | 6 / 5 / 1 / 1 |
| `orgAttributed / orgUnattributed` | 4 / 2 |
| `byStatus` | discovered 2 / processing 2 / pendingReview 1 / closed 1 |
| `byReviewResult` | pass 2 / fail 1 |
| `byLevel` | 一般 4 / 较大 1 / 重大 1 |
| `period(2027).count` | 2 |

旧表干扰哨兵行：`hazard_record` 5 行、`rectification_task` 4 行、`review_record` 7 行；
响应隐患统计**不得**计入这些哨兵行，响应体不出现旧表域键。

---

## 最终集成复核补充（WP-D，最终 HEAD 6a888964）

- 最终候选 HEAD \6a8889649e1d0484aa800010bfd473417ada8596\ 上从正式 worktree 复跑 API E2E：**24/24 PASS**，脚本末步残留断言计数偏移已修正（统计在最后一条断言之后计算）；残留全 0，日志与结果见 \TASK-EVIDENCE/D/api-e2e.log\、\TASK-EVIDENCE/D/api-e2e-result.json\。
- 真实浏览器 E2E 复跑：**19/19 PASS**（Console 0、PageError 0、网络失败/4xx 0）；在主动导航/刷新前增加 networkidle 等待以避免在途请求被主动取消误记为网络失败，未放宽断言；最终截图见 \SCREENSHOTS/\。

