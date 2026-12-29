# Sprint-12 工作线 D — PC 管理端最终收口 E2E 报告（web-naive）

- 工作线：WP-D-PC（真实浏览器 + 隔离后端；写操作均在页面上真实点击/填表/上传）
- 执行时间：2026-12-29（Asia/Shanghai）；本轮为收口续作（第二轮），补齐事故结案与三违整改/复核闭环
- 候选基线：`integration/hse-sprint12-production-candidate` @ `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`（tree `aff69807edd39e8b39105a4085055752ff08d93f`）
- 本线 worktree：`F:\hse-sprint12\worktrees\wp-d-pc`，分支 `sprint12/wp-d-pc`（未 push、未合并、未碰 main/PR#7/其他 worktree）
- 隔离库：`test_hse_sprint12_pc` @ PG `127.0.0.1:55432`（postgres/trust，二进制 `D:\PostgreSQL\17\bin`）；隔离 Express 端口 `15823`；Vite dev `5190`（strictPort）；headless Chrome CDP `9340`
- 总体状态：**PASS_WITH_GAPS**（隐患/事故/三违三条业务闭环均已在真实浏览器走完并经 DB 回读；遗留缺口仅为基线既有 typecheck 类型债、`check_source` 落库映射、滑块集成、manager 密码夹具，见第 10 节）

> 说明：本报告区分实测证据（浏览器网络响应 + 页面回显 + psql 回读）与说明性判断；未把 NOT_RUN / PASS_WITH_GAPS 记为 PASS。

---

## 1. 状态总表

| 子项 | 状态 | 证据 / 回读 |
|---|---|---|
| `/api/core/menus` 500 根因修复验证 | **PASS** | WP-B 候选迁移已应用到隔离库；迁移后 `GET /api/core/menus` 200；浏览器侧边菜单树完整渲染。证据 `evidence/wp-d-pc/api-core-menus-after-migration.json`；DB 列核验 `menus.is_deleted` 存在 |
| `pnpm run typecheck`（vue-tsc） | **PASS_WITH_GAPS（记录，基线类型债未修）** | 退出码 2，**229** 条业务类型错误，与基线持平；本轮改动文件 `site/violation/index.vue` 无新增类型错误。未弱化 tsconfig、未改 Vben 核心。日志 `logs/pc-typecheck-r2.log`，基线汇总 `evidence/wp-d-pc/typecheck-summary.json` |
| `pnpm run build:naive` | **PASS** | 11/11 tasks 成功，退出码 0，`Cached: 10 cached, 11 total`，`✓ built in 30.18s`（web-naive 增量构建）。日志 `logs/pc-build-naive-r2.log` |
| 隐患闭环（新增→整改→提交复查→复核通过→关闭） | **PASS** | 浏览器全流程 + DB 回读 `hazards.id=2` 状态 `closed`、`review_result=pass`、`reviewer_id=1` |
| 事故：登记 → 附件上传 → 整改措施 → 验证通过 → **结案** | **PASS** | `accidents.id=3` 回读 `status=已结案`、`close_date=2026-12-29`；调查台账 1 行（5 项齐全）；`accident_attachments.id=1`（PDF 432B）；`accident_rectifications.id=1` 已通过；`accident_versions` 含结案快照；审计 create/investigation/update/close 均记 admin |
| 三违：新增 → 整改反馈 → **复核关闭** | **PASS** | `violation_records.id=2` 回读 `status=已关闭`、`review_result=合格`、`handler_id=1`、`handler_name=Sprint10 Admin`、`rectification`/`review_time` 已写库；审计 rectify/review 均记 admin |
| admin vs hse_manager 权限差异（浏览器 + 接口） | **PASS** | manager 访问 `/api/core/users` **403**（admin 200）；`/api/core/roles` 两者均 200；菜单差集已记录。证据 `evidence/wp-d-pc/perm-admin.json`、`perm-sprint10_manager.json`、`perm-diff.json` |
| 不同组织数据可见范围 | **PASS_WITH_GAPS（受限取证）** | manager 无部门绑定（`users.department=NULL`），未做完整多组织矩阵（归 WP-E）；本线仅记录单管理员/单 manager 视角 |
| 刷新后持久化 | **PASS** | 隐患/事故/三违列表硬刷新后记录均来自后端 PG，非前端内存。证据 `evidence/wp-d-pc/persist-refresh.json`、`ui/r2-persist-*.png` |
| 前端缺陷修复 commit | **已提交** | 分支 `sprint12/wp-d-pc`，commit `c0116263e0b5fcd474c2d19594ddafd2d0850cb5`，1 文件 4+/4-（见第 9 节） |

---

## 2. 环境与依赖复用

- 基线 worktree 复用依赖：离线 `pnpm install --frozen-lockfile --offline` 链接阶段失败后，按任务允许方式对 `安全看板vben/node_modules` 做 junction 复用 Sprint-11 已安装依赖：
  - Junction 目标：`F:\hse-sprint11\worktrees\wp-c-pc\安全看板vben\node_modules`
  - pnpm v10.33.4；install 日志 `logs/pc-pnpm-install.log`
- 本轮隔离 Express / Vite / Chrome 由本线自行启动；PID 与端口释放记录见第 11 节。
- 未引入新 UI 组件库；未修改 `@vben/*` 核心包源码。

---

## 3. 任务 1：`/api/core/menus` 500 根因与修复验证

### 3.1 根因（Sprint-11 结论复核）
- 隔离库 `menus` 表缺 `is_deleted` 列，菜单树查询读取该列时报 500。

### 3.2 迁移应用（WP-B 候选，只读引用 HANDOFF）
- HANDOFF：`F:\hse-sprint12\evidence\wp-b-migration\HANDOFF.txt`
- 候选迁移：`F:\hse-sprint12\worktrees\wp-b-migration\server\sql\pending-approval\20261229_sprint12_schema_drift.sql`（up，幂等；rollback 同名 `_rollback.sql`）
- 已应用到本线隔离库 `test_hse_sprint12_pc`。
- DB 直查核验：

```sql
SELECT column_name FROM information_schema.columns
 WHERE table_name='menus' AND column_name='is_deleted';
-- 结果：is_deleted（存在）
```

### 3.3 接口与浏览器验证
- 迁移后 `GET /api/core/menus` 返回 **200**，响应体 `code=0, success=true`，菜单树数据完整（证据 `evidence/wp-d-pc/api-core-menus-after-migration.json`）。
- 浏览器登录后侧边栏菜单树完整渲染（隐患治理/事故管理/台账中心/现场管理/检查管理/人员管理/培训考核/应急管理/保险管理/系统管理等），菜单可用。
- 注：本次仅在自己隔离库应用候选迁移；该候选仍为 PENDING APPROVAL，未纳入正式 migration 账本，生产执行须独立审批（WP-B 交接说明）。

---

## 4. 任务 2：typecheck 与 build:naive

### 4.1 typecheck
- 命令：`pnpm --dir apps/web-naive run typecheck`（脚本 `vue-tsc --noEmit --skipLibCheck`，见 `apps/web-naive/package.json`）。
- 基线（第一轮）：退出码 **2**，**229** 条 TypeScript 错误，属基线 14f7a4c 既有业务类型债。
- 本轮（第二轮，含本线前端修复后复跑）：退出码 **2**，错误总数 **229**（与基线持平）；`site/violation/index.vue` 经检索 **0 条**本文件新增错误。日志 `logs/pc-typecheck-r2.log`。
- 错误分类（基线 Top code）：TS18048（可能为 null/undefined）107、TS2322（类型不可赋值）61、TS6133（未使用变量）14、TS2304（找不到名称）8、TS2345（参数不可赋值）7，其余 32。集中在 analysis/cockpit、analysis/assessment、hse/assessment-rule、inspection/tasks、accidents 等视图。
- 处置：这些错误属基线既有类型债，非本线收口阻断缺陷；按任务约束**未弱化 tsconfig 门禁、未改 Vben 核心、未批量改动业务代码**。本轮仅修复 2 处业务字段映射/枚举缺陷（见第 9 节），未批量治理类型债。

### 4.2 build:naive
- 命令：`pnpm run build:naive`（`pnpm run build --filter=@vben/web-naive`，turbo）。
- 本轮结果：**PASS**，`Tasks: 11 successful, 11 total`，`Cached: 10 cached, 11 total`，web-naive `✓ built in 30.18s`，退出码 0。日志 `logs/pc-build-naive-r2.log`。

---

## 5. 任务 3：浏览器 E2E 写操作闭环

> 所有写操作均通过真实 CDP 鼠标事件点击、真实输入框插入文本、真实文件选择器上传；网络响应、页面回显、psql 库内回读三段证据齐全。脚本位于 `tools/wp-d-pc/`，截图位于 `evidence/wp-d-pc/ui/`。

### 5.1 隐患闭环 —— **PASS**

账号：`admin / admin123`。流程（页面真实操作）：

1. 列表 `/hazards/list` → 点「新增」。
2. 表单：隐患类型=设施设备、风险等级=三级、隐患位置=WP-D E2E 测试点位、检查时间=2026-12-29、隐患描述=「WP-D 闭环测试隐患（E2E 浏览器新增）」、整改措施=「WP-D 整改措施：排查并加固防护设施」→ 保存，`POST /api/hazards` **200**。
3. 整改：弹窗填写整改结果 + 整改日期 → 提交，`PUT /:id/rectify` **200**，状态 `processing`（整改中）。
4. 提交复查：`PUT /:id/submit-review` **200**，状态 `pending_review`（待复查）。
5. 复查通过：NPopconfirm 确认，`PUT /:id/review` **200**，payload `{"reviewResult":"pass"}`。
6. 正式关闭：NPopconfirm 确认，`PUT /:id/close` **200**。
7. 刷新后状态保持。

**DB 回读（`hazards`，id=2）：**

| 字段 | 值 |
|---|---|
| status | `closed` |
| hazard_type | 设施设备 |
| risk_level | 三级 |
| location | WP-D E2E 测试点位 |
| rectification | WP-D 整改结果：已加固防护设施并复查合格 |
| review_result | `pass` |
| reviewer_id | 1 |
| review_date / rectify_date | 2026-12-29 |

审计：`sys_operation_log` 记录 `hazards` create / rectify / submit_review / review / close（id 15→19）。
截图：`ui/10-hazard-list.png`、`11/12/13`（新增）、`20/21/22/23/24`（流转与关闭）。

### 5.2 事故闭环 —— **PASS（含结案）**

账号：`admin / admin123`；目标事故 `accidents.id=3`（标题「WP-D 事故登记 E2E 闭环测试：一般意外事件，无人员伤亡。」）。

#### 5.2.1 登记（PASS，第一轮已取证）
- 列表 `/accidents` → 「新增」→ 填标题/描述 → 保存，`POST /api/accidents` **200**。
- DB 回读 `accidents.id=3`：`level=一般`、`accident_date=2026-12-29`、`casualties=0`、`injuries=0`、`loss_amount=0`（事故无独立 title 列，标题并入 description）。

#### 5.2.2 附件上传（PASS，真实 PDF）
- 首次样本为 PNG（`upload-sample.png`），被 document 槽位拒收：服务端 `500 不支持的文件类型: .png，支持的类型: .pdf, .doc, .docx`（document 槽位签名 = PDF + WORD；图片走独立 image 槽位）。
- 更换小合法 PDF 样本（`upload-sample.pdf`，432B，魔数 `%PDF`）经页面文件选择器上传，`POST /api/accidents/3/attachments` **200**。
- DB 回读 `accident_attachments.id=1`：`accident_id=3`、`original_name=upload-sample.pdf`、`file_type=document`、`file_size=432`、`version=1.0`、`uploaded_by=admin`、`is_latest=true`、`file_url=http://127.0.0.1:15823/uploads/documents/1798545360332_imnyam9dq.pdf`。

#### 5.2.3 整改措施 → 提交实施 → 验证通过（PASS，第一轮已取证）
- 详情抽屉「整改措施」页签 → 「新增整改措施」：措施内容、责任单位（安全管理部门）、责任人（管理员）、完成期限（日期面板选当天 29）→ 保存，`POST /api/accidents/3/rectifications` **200**。
- 整改行「提交实施」→ 填写实施情况 → `POST /:rid/submit` **200**；整改行「通过」→ `POST /:rid/verify` **200**。
- DB 回读 `accident_rectifications.id=1`：`status=已通过`、`responsible_team=安全管理部门`、`responsible_person=管理员`、`deadline=2026-12-29`。

#### 5.2.4 调查台账 → 状态推进 → 结案（PASS，本轮补齐）
- **维护调查记录**：详情抽屉点「维护调查记录」→ 弹窗填写 5 项：调查负责人=管理员、调查日期=2026-12-29、调查过程、调查发现、调查结论 → 保存，`POST /api/accidents/3/investigations` **200**；抽屉回显「调查完整性 完整（3/3）」。
- **开始调查**：抽屉「开始调查」→ NPopconfirm 确认，`PUT /api/accidents/3` **200**，状态 `reported → investigating（调查中）`。
- **开始处理**：抽屉「开始处理」→ NPopconfirm 确认，`PUT /api/accidents/3` **200**，状态 `investigating → processing（处理中）`。
- **结案**：整改措施已「已通过」、调查台账完整、状态已达处理中；点「结案」→ NPopconfirm 确认，`POST /api/accidents/3/close` **200**，抽屉回显「处理状态 已结案」。
- **DB 回读（本轮 `db/readback-r2.txt`）**：

| 表 / 字段 | 值 |
|---|---|
| `accidents.status`（id=3） | `已结案` |
| `accidents.close_date` | 2026-12-29 |
| `accident_investigations`（id=2, accident_id=3） | investigator=管理员，investigate_date=2026-12-29，process_detail / findings / conclusion 三项齐全 |
| `accident_versions`（id=3/4/5/6/7） | 创建事故记录 / 维护事故调查记录 / 更新事故记录 ×2 / 事故结案（调查证据完整且整改措施全部验证通过） |
| 审计 `sys_operation_log`（id 32→36） | create 调查记录、维护调查记录、update ×2、close，`username=admin` |

- 后端结案守卫（`server/services/accidentService.js` `accidentClose`）未被绕过：状态=处理中 + 调查台账完整 + 整改措施全部验证通过三条均满足后才放行。
- 截图：`ui/r2-acc-drawer.png`、`r2-inv-modal.png`、`r2-inv-filled.png`、`r2-after-inv-save.png`、`r2-start-investigating-pop.png`、`r2-after-investigating.png`、`r2-start-processing-pop.png`、`r2-after-processing.png`、`r2-close-pop.png`、`r2-after-close.png`；网络摘要 `evidence/wp-d-pc/r2-acc-close-net.json`。

### 5.3 三违闭环 —— **PASS（含整改与复核关闭）**

路由 `/site/violation/records`（表 `violation_records`）。账号 `admin / admin123`；目标记录 `violation_records.id=2`。

#### 5.3.1 新增（PASS，第一轮已取证）
- 「新增」→ 三违类型=违章作业、严重程度=一般、查处来源=公司检查、违章日期=2026-12-29、违章描述=「WP-D 三违闭环测试：骑行未佩戴安全头盔（E2E 浏览器新增）」→ 保存，`POST /api/violations` **200**。
- DB 回读 `violation_records.id=2`：`violation_type=违章作业`、`violation_level=一般`、`violation_date=2026-12-29`。

#### 5.3.2 隔离库最小合成夹具（非代码、非迁移）
- 第一轮阻塞根因：员工公共选择器返回空。复核 DB 视图依赖：
  - `v_employee_org_full` 依赖 `hse_employee_relation`（员工组织分配，`is_current=true AND is_primary=true`）；
  - `v_employee_current` 依赖 `employee_assignment`（显式员工身份核验，`is_current=true AND is_primary=true`）；
  - 隔离 dump 中两张关系表均 0 行，两员工 `is_current=NULL`，选择器 `is_current=true` 过滤为空，显式身份核验亦不通过。
- 按任务授权，在**隔离库 `test_hse_sprint12_pc`** 内补最小合成夹具：1 个组织单元（`WP-D-FIX-ORG`）、1 个岗位（`WP-D-FIX-POS`）、员工 1/2 在 `hse_employee_relation` 与 `employee_assignment` 各 1 行当前主组织分配。
- 夹具 SQL 落盘：`evidence/wp-d-pc/seed/20261229_wp_d_employee_fixture.sql`（幂等、按 code 先查后插；文件头注明：合成夹具、非代码/非迁移改动、仅本隔离库、不影响其他库、不回填业务评分/扣分）。
- 应用后视图核验：`v_employee_org_full` 与 `v_employee_current` 均返回员工 1（Sprint10 Admin）、2（Sprint10 Manager）。

#### 5.3.3 整改反馈 → 复核关闭（PASS，本轮补齐，含 2 处前端缺陷修复）
- 整改弹窗「处理人员」选择器经页面搜索后可选中员工（Sprint10 Admin / SP10-E001）；填写整改措施 → 提交整改，`PUT /api/violations/2/rectify` **200**，状态 → `待复查`。
- 复查弹窗选择「合格」→ 提交复查，`PUT /api/violations/2/review` **200**，状态 → `已关闭`。
- **DB 回读（本轮 `db/readback-r2.txt`）**：

| 字段 | 值 |
|---|---|
| `status`（id=2） | `已关闭` |
| `review_result` | `合格` |
| `handler_id` / `handler_name` | 1 / Sprint10 Admin |
| `rectification` | WP-D 整改反馈：已开展安全头盔佩戴教育与现场复测，作业人员已落实防护要求。 |
| `rectification_time` | 2026-12-29 20:50:34 |
| `review_time` | 2026-12-29 20:51:02 |
| 审计 `sys_operation_log`（id 37/38） | rectify / review，`username=admin` |

- 截图：`ui/r2-viol-list.png`、`r2-viol-rectify-modal.png`、`r2-viol-rectify-filled.png`、`r2-viol-after-rectify.png`、`r2-viol-review-filled.png`、`r2-viol-after-review.png`。
- 前端缺陷定位与修复（详见第 9 节 commit）：
  1. **选择器字段映射**：选择器 API 返回 camelCase `employeeId/employeeCode`，视图 `resolveEmployeeId` 仅读 snake_case `employee_id`，解析为 0，导致 `handlerId` 无法提交；选项标签同样漏读 `employeeCode`。
  2. **复查结果枚举**：前端选项下发 `通过/不通过`，后端 `violationService.review` 白名单仅接受 `合格/不合格`，前端值被拒。

---

## 6. 任务 4：admin 与 hse_manager 权限差异

### 6.1 账号与取证
- `admin / admin123`（role=admin，部门=安全管理部门）；`sprint10_manager`（role=hse_manager，`department=NULL`，无 `user_role` 关联行）。
- 注：隔离 dump 中 `sprint10_manager` 密码哈希不匹配任务指定凭据 `admin123`（实测常见口令与 Sprint10 历史口令 `Fix01Test#2026` 均不匹配）；为按任务指定凭据完成权限比对，已在**隔离库**将该测试账号密码哈希重置为 `admin123`（测试夹具重置，非代码改动、非生产操作；脚本 `tools/wp-d-pc/reset-manager-pw.cjs`）。

### 6.2 接口状态对比

| 接口 | admin | sprint10_manager |
|---|---|---|
| `GET /api/auth/codes`（权限码） | 200，非空权限码集 | 200，非空权限码集 |
| `GET /api/core/menus` | 200 | 200 |
| `GET /api/core/users`（用户管理） | **200** | **403** `权限不足，无法执行此操作` |
| `GET /api/core/roles`（角色列表） | 200 | 200（只读） |
| `GET /api/hse/employee/employees/selector` | 200（夹具补齐后返回员工 1/2） | 200（同上） |

### 6.3 浏览器可见菜单差异（仅 admin 可见，manager 无独有菜单）
证据 `evidence/wp-d-pc/perm-diff.json`、`ui/perm-admin.png`、`ui/perm-sprint10_manager.png`。

仅 admin 可见菜单（25 项）：
驾驶员风险中心、目标责任书版本管理、物资价格库、安全费用支出、年度预算、月度购买计划、安全文化建设、月度考核门户、扣分规则库、网格长巡查台账、转运站管理、网格长巡查管理、交通安全档案、驾驶员违章记录、驾驶员月度考核、员工列表、组织管理、岗位管理、员工档案、花名册导入、超龄人员、人员保险、车辆保险、其他保险、用户管理、角色管理、审计日志。

- manager 侧无独有菜单（`menus_only_manager=[]`）。
- 权限口径与后端 `server/middleware/auth.js` 角色映射一致：admin = 管理员权限集 + 现场管理生产写权限；hse_manager 为监督/业务权限集，不含用户/角色管理与现场管理生产执行写权限。

### 6.4 组织数据可见范围
- `admin.department=安全管理部门`；`sprint10_manager.department=NULL`（未绑定组织）。
- 本线仅完成 admin / manager 两视角的可见性与关键接口取证；**完整多组织数据矩阵归 WP-E 覆盖**，本线不复制其工作。

---

## 7. 任务 5：刷新后持久化

- 三个列表页硬刷新（重新 navigate）后，记录均来自后端 PG，非前端内存缓存。证据 `evidence/wp-d-pc/persist-refresh.json`、`ui/r2-persist-hazards.png`（第一轮 `60-persist-hazards.png`）、`ui/r2-persist-accidents.png`、`ui/r2-persist-violations.png`。

| 列表 | 刷新后回显 | 说明 |
|---|---|---|
| 隐患 `/hazards/list` | PASS | WP-D 隐患记录刷新后可见，DB 状态 `closed` |
| 事故 `/accidents` | PASS | WP-D 事故记录刷新后可见，DB 状态 `已结案` |
| 三违 `/site/violation/records` | PASS | 刷新后列表接口返回 id=2 `已关闭`、id=1 `待处理`；主表不直接展示描述列，描述在详情抽屉 |

---

## 8. 证据索引

| 类别 | 路径 |
|---|---|
| 报告 | `F:\hse-sprint12\deliverables\SPRINT12-PC-FINAL-E2E.md` |
| 菜单接口响应 | `F:\hse-sprint12\evidence\wp-d-pc\api-core-menus-after-migration.json` |
| typecheck 汇总（基线） | `F:\hse-sprint12\evidence\wp-d-pc\typecheck-summary.json` |
| 权限比对 | `F:\hse-sprint12\evidence\wp-d-pc\perm-admin.json`、`perm-sprint10_manager.json`、`perm-diff.json` |
| 持久化取证 | `F:\hse-sprint12\evidence\wp-d-pc\persist-refresh.json` |
| DB 回读（第一轮） | `F:\hse-sprint12\evidence\wp-d-pc\db\readback.txt` |
| DB 回读（第二轮，事故/三违闭环后） | `F:\hse-sprint12\evidence\wp-d-pc\db\readback-r2.txt` |
| 事故结案网络摘要 | `F:\hse-sprint12\evidence\wp-d-pc\r2-acc-close-net.json` |
| 三违夹具 SQL | `F:\hse-sprint12\evidence\wp-d-pc\seed\20261229_wp_d_employee_fixture.sql` |
| 浏览器截图 | `F:\hse-sprint12\evidence\wp-d-pc\ui\`（00/01/02 登录；10~24 隐患/事故；30~45 三违；50~57 事故整改；60/r2 持久化；r2-* 事故结案与三违整改/复查；perm-*） |
| 服务端日志 | `F:\hse-sprint12\evidence\wp-d-pc\server-stdout-r2.log`、`server-stderr-r2.log`（第一轮 `server-stdout.log`/`server-stderr.log`） |
| 运行日志 | `F:\hse-sprint12\logs\pc-typecheck-r2.log`、`pc-build-naive-r2.log`、`pc-typecheck.log`、`pc-build-naive.log` |
| 驱动/脚本 | `F:\hse-sprint12\tools\wp-d-pc\`（cdp.cjs / e2e.cjs / flow.cjs / 事故 `acc-r2-close.cjs` / 三违 `viol-r2-rectify2.cjs`、`viol-r2-review.cjs` / 各 probe / `db-readback.cjs`） |

---

## 9. 代码改动与 commit

### 9.1 本轮提交
- 分支：`sprint12/wp-d-pc`；commit：`c0116263e0b5fcd474c2d19594ddafd2d0850cb5`
- 提交信息（conventional）：`fix(violation): align employee selector field mapping and review result enum with backend`
- Diff 统计：**1 文件，4 insertions, 4 deletions**；文件 `安全看板vben/apps/web-naive/src/views/site/violation/index.vue`。

改动明细：

1. `resolveEmployeeId` 增加 camelCase `employeeId` 读取；选项标签增加 `employeeCode` 读取（选择器 API 返回 camelCase，此前 id 解析为 0、handlerId 无法提交）。
2. 复查结果选项由 `通过/不通过` 对齐为后端白名单 `合格/不合格`（前端此前下发 `通过/不通过`，被 `violationService.review` 拒绝）。

### 9.2 约束遵守
- 未改 Vben 核心（`@vben/*` 包源码）；未新增任何 UI 组件库；未弱化 tsconfig 门禁。
- 未 push、未合并、未改 main / PR#7 / 其他集成分支。
- 夹具 SQL 为隔离库数据层合成数据，不进入代码仓库；本 commit 仅含视图层 4 行映射/枚举修正。
- 提交后工作树干净；基线父提交 `14f7a4c6fc54cc1d67bf9cc3b1259b250f5fb919`。

### 9.3 审计用户名观察项结论
- 第一轮事故整改/提交/验证三条审计（log 28/29/30）`username=sprint10_manager`，而创建/附件（21/22）记 `admin`；本轮干净 `admin` 会话下事故 create/investigation/update/close 与三违 rectify/review 审计（32→38）均正确记为 `admin`，**未复现**该不一致。
- 一句话结论：判定为**上一轮浏览器会话残留 manager 身份 token/缓存导致的测试会话观察项**，非本轮可复现的产品缺陷；后端 `auditLog` 取 `req.user.username`，本轮会话身份一致，未改动审计逻辑。

---

## 10. 未闭环 / 遗留项（Gaps）

1. **typecheck 229 条业务类型错误未修复**：基线既有类型债，未弱化门禁；建议后续按模块分批治理（Top 集中在 analysis/assessment/hse 考核类视图）。本轮修复文件未引入新增类型错误。
2. **三违 `check_source` 落库为空**：前端选「公司检查」后 DB 列未写入，字段落库映射待核（不影响新增→整改→关闭主流程）。
3. **滑块验证码**：stock SliderCaptcha 父模板 `actionRef` 未在本 Vben 表单集成中绑定（`actionRef.value=null`），鼠标拖动无法触发；E2E 通过组件实例 `checkPass()` 绕过客户端滑块门禁，后续仍走真实 `/api/auth/login` 网络调用。属前端集成缺陷观察项，未改 Vben 核心。
4. **manager 密码夹具重置**：隔离库 `sprint10_manager` 原哈希与任务指定 `admin123` 不符，已在隔离库重置为 `admin123`；正式账号口令须由发布/管理员流程管理。
5. **三违动作行 DOM 顺序**：vxe 主记录行与独立动作行顺序在本视图呈反向（动作行 0 绑定列表第 2 条、动作行 1 绑定第 1 条）；E2E 脚本按实测绑定定位，未改动表格组件；建议后续在视图层确认行/动作行配对顺序是否符合预期。

> 已闭环：事故结案、三违整改→复核关闭（第一轮判 BLOCKED 的两项，本轮均在真实浏览器走完并经 DB 回读确认）。

---

## 11. 收尾：本线自起进程记录（已全部停止）

| 角色 | 端口 | PID | 状态 |
|---|---|---|---|
| Express（隔离后端） | 15823 | 28716 | 已停止，端口释放 |
| Vite dev | 5190 | 42968 | 已停止，端口释放 |
| headless Chrome（CDP） | 9340，profile `F:\hse-sprint12\tools\chrome-profile-9340` | 44376 | 已停止，端口释放 |

- 停止后复核无 wp-d-pc 残留进程，15823/5190/9340 端口均空闲；记录见 `evidence/wp-d-pc/process-shutdown-r2.json`，PID 快照见 `server.pid` / `vite.pid` / `chrome.pid`。
- 本线未操作生产库 / 5432 / 腾讯云 / Cloudflare / Nginx / WPS / 飞书 / G 盘。

---

## 12. 边界声明

- 未连接 5432 / 腾讯云 / 生产库；未 DROP 其他库；未触碰 `G:\hse-dashboard`。
- 未伪造测试、构建、远端提交或数据库证据；未把未完成项标记为 PASS。
- 候选迁移、事故附属表迁移、三违员工夹具均为隔离库验证；生产准入仍 BLOCKED / NOT_READY，代码通过不等于生产就绪。
