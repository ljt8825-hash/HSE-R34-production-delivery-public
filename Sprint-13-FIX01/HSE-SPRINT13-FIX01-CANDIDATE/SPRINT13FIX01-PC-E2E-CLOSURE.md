# SPRINT13FIX01-PC-E2E-CLOSURE — 三业务闭环实测与 DB 回读（WP-E）

## 0. 测试方式与口径

- 后端：隔离 Express `http://127.0.0.1:15843`，前端：隔离 Vite `http://127.0.0.1:5193`，数据库：隔离 PG `127.0.0.1:55432/test_hse_fix01_pc`。三者为本轮 PC 前端消费的同一套隔离后端/数据底座，未连 5432 / 腾讯云 / 生产。
- 闭环写入与流转：通过真实 Express 接口（admin 认证 token）逐步提交，每步记录 HTTP 状态与业务 code；终态由隔离 PG 直接 SQL 回读。
- 浏览器侧：CDP 真实滑块登录（见 `SPRINT13FIX01-PC-RELEASE-READINESS.md` 第 3 节），随后在浏览器中打开隐患清单、事故清单、三违记录页并刷新，核验本轮记录在列表中持久存在、终态可见。
- 时间戳标识：本轮记录描述含 stamp `1798582722058`，用于与种子数据区分。
- 证据：`evidence/wp-e-pc/net/api-closure.json`、`net/violation-closure-fix.json`、`net/attachment-result.json`、`db/db-readback.json`、`ui/verify-*.png`。

> 口径说明：三类记录的创建与状态流转由 API 完成（与 PC 前端调用同一后端）；浏览器表单未逐字段点选建单。本报告如实区分「API 实测写入/回读」与「浏览器列表刷新持久化核验」。

## 1. 隐患闭环（hazard #3）

端点：`POST /api/hazards` → `POST /:id/rectify` → `POST /:id/submit-review` → `POST /:id/review` → `POST /:id/close`。

| 步骤 | 接口 / 动作 | HTTP | 业务 code | DB 状态演进 |
|---|---|---:|---|---|
| 登记 | `POST /api/hazards`（描述含 stamp `1798582722058`，位置「宁津县城东区段」，一般隐患/一般） | 200 | 0「创建成功」 | 初始 `discovered` |
| 整改 | `POST /3/rectify`（整改措施「WP-E FIX01 临时隔离警示，待整改。」） | 200 | 0 | 进入整改态 |
| 提交复核 | `POST /3/submit-review` | 200 | 0 | 进入待复核 |
| 复核 | `POST /3/review`（复核通过） | 200 | 0 | 复核通过 |
| 关闭 | `POST /3/close` | 200 | 0 | 终态 |

DB 回读（`db/db-readback.json` hazard id=3）：

- `status` = `closed`；`hazard_type` = `一般隐患`；`level` = `一般`；`location` = `宁津县城东区段`；`rectify_date`、`review_date` 均已落库；`updated_at` = `2026-12-29T22:18:42.260Z`。
- 另有首轮重跑产生的隐患 #2，终态同样为 `closed`（过程记录，非最终交付记录）。

浏览器核验：打开 `/hazards/list`，刷新后记录在列，状态为已关闭，可执行动作转为只读（`ui/verify-hazard-list.png`；`net/browser-verify.json`）。

## 2. 事故闭环（accident #2）

端点：`POST /api/accidents` → `POST /:id/investigations` → `POST /:id/rectifications` → `POST /:id/rectifications/:rid/submit` → `POST /:id/rectifications/:rid/verify` → `POST /:id/close`。

| 步骤 | 接口 / 动作 | HTTP | 业务 code / 消息 | DB 状态演进 |
|---|---|---:|---|---|
| 登记 | `POST /api/accidents`（标题/描述含 stamp `1798582722058`，车辆事故/一般） | 200 | 0「创建成功」，`accidentNo=SG-2026-002` | `processing`（处理中） |
| 调查记录 | `POST /2/investigations`（负责人「安环管理员」，发现「倒车观察不足，责任明确」，结论「属一般责任事故」） | 200 | 0 | 调查台账落库 1 条 |
| 整改措施 | `POST /2/rectifications`（措施「开展倒车盲区培训，加装倒车影像」，责任单位「清运一公司」） | 200 | 0「整改措施已创建」，rectification id=1 | 措施 `pending`（待整改） |
| 提交整改 | `POST /2/rectifications/1/submit` | 200 | 0 | 措施进入待验证 |
| 验证通过 | `POST /2/rectifications/1/verify` | 200 | 0 | 措施 `已通过`，`verified_by=admin` |
| 结案 | `POST /2/close` | 200 | 0 | 终态 |

DB 回读（`db/db-readback.json` accident id=2）：

- 主记录：`status` = `已结案`；`level` = `一般`；`accident_type` = `车辆事故`；`close_date` 已落库。
- 调查台账（`accidentInvestigations` id=2）：`investigator=安环管理员`、`findings=倒车观察不足，责任明确`、`conclusion=属一般责任事故`。
- 整改措施（`accidentRectifications` id=1）：`status=已通过`、`responsible_team=清运一公司`、`verified_by=admin`。

浏览器核验：打开事故清单 `/accidents`，刷新后记录在列、终态已结案（`ui/verify-accident-list.png`；`net/browser-verify.json`）。

## 3. 三违闭环（violation #2）

端点：`POST /api/violations` → `POST /:id/rectify`（须带 `handlerId`）→ `POST /:id/review`（`reviewResult` 仅接受 `合格`/`不合格`）。

| 步骤 | 接口 / 动作 | HTTP | 业务 code / 消息 | DB 状态演进 |
|---|---|---:|---|---|
| 登记 | `POST /api/violations`（描述含 stamp `1798582722058`，违章作业/一般，违章人「测试违规人员」，处理人 handlerId=2 / Sprint10 Manager） | 200 | 0「创建成功」 | `待处理` |
| 整改 | `POST /2/rectify`（整改「已进行安全教育并佩戴劳保用品」，**body 带 `handlerId=2`**） | 200 | 0「整改提交成功」 | `待复查` |
| 复核 | `POST /2/review`（`reviewResult=合格`，备注「复核整改合格」） | 200 | 0「复查完成」 | 终态 `已关闭` |

DB 回读（`db/db-readback.json` violation id=2）：

- `status` = `已关闭`；`review_result` = `合格`；`handler_id` = `2`；`handler_name` = `Sprint10 Manager`；`rectification` = `已进行安全教育并佩戴劳保用品`。

**过程踩坑（已定位并绕过，非源码缺陷）**：三违整改接口在 body 不带 `handlerId` 时仍返回 HTTP 200，但业务未更新、状态停留在 `待处理`，导致后续复核因状态非「待复查」无法流转。补传 `handlerId=2`（对应 employee 表 id=2 的 Sprint10 Manager）后整改 code=0、复核通过。证据：首轮 `net/api-closure.json` 中 violation dbRow 为 `待处理`；修正后 `net/violation-closure-fix.json` dbRow 为 `已关闭`。

浏览器核验：打开三违记录页 `/site/violation/records`，刷新后记录在列（违章人「测试违规人员」、已关闭）。该列表当前不展示「三违行为/描述」列，描述 stamp 不出现在 innerText，故浏览器侧以违章人 + 状态 + DB 回读佐证（`ui/verify-violation-list.png`；`net/browser-verify.json`）。

## 4. 附件关联（隐患 #3 / attachment #1）

端点：`POST /api/hazards/:id/attachments`（multipart，允许 `.pdf/.doc/.docx`）。

- 上传文件：`wp-e-hazard-attachment.doc`（100 字节；`.txt` 被 fileFilter 拒绝，MIME `application/msword`）。
- DB 回读（`db/db-readback.json` attachment id=1）：`hazard_id=3`、`filename=1798582789393_t1n0n3xli.doc`、`original_name=wp-e-hazard-attachment.doc`、`file_type=document`、`file_size=100`、`file_url=http://127.0.0.1:15843/uploads/documents/1798582789393_t1n0n3xli.doc`、`uploaded_by=系统管理员`（取自认证身份）、`is_latest=true`。
- 磁盘文件：`F:\hse-sprint13-fix01\tmp\wp-e\uploads\documents\1798582789393_t1n0n3xli.doc`（100 字节，与 DB `file_size` 一致）。
- 存储模式：**本地磁盘**（COS 预签名/对象存储未启用，环境未配置）；静态 `/uploads/...` 访问需鉴权，匿名/无 token GET 返回 401（私有存储预期行为）。

## 5. 浏览器截图清单（`evidence/wp-e-pc/ui/`）

| 文件 | 内容 |
|---|---|
| `login-admin-01-login-page.png` | 登录页初始状态（账号 admin，口令已填） |
| `login-admin-02-after-slider.png` | 滑块拖动后、提交前 |
| `login-admin-03-after-login.png` | 登录成功跳转安全总览 |
| `verify-hazard-list.png` | 隐患清单刷新后本轮记录在列、已关闭 |
| `verify-accident-list.png` | 事故清单刷新后本轮记录在列、已结案 |
| `verify-violation-list.png` | 三违记录页刷新后本轮记录在列、已关闭 |

## 6. 缺口与限制（如实记录，不计 PASS 覆盖）

1. 前序三闭环（第 1~3 节）经隔离 Express API 完成；浏览器 UI 驱动结果见 §7：隐患/事故/三违三条 UI 全链均 PASS（第三轮修正 vxe 双 tr 行映射后重跑）。
2. 附件为本地磁盘模式；COS 对象存储/预签名本轮未验证。
3. 三违列表不展示描述列，浏览器侧以违章人 + 状态 + DB 回读佐证。
4. 仅 PC 端；H5 / 微信小程序不在本轮 WP-E 范围。
5. 过程留痕：首轮隐患脚本因 DB 无 `closed_at` 列在回读处抛错，留 `net/api-closure-fatal.json`（历史过程记录，非最终态）；最终闭环以本报告第 1~3 节为准。

## 7. 浏览器 UI 驱动闭环（CDP page-target + 真实鼠标/键盘）

> 本节为 follow-up 第二轮：CDP 直连 `/json/list` 中 `type=page` 的页面 target（非 browser 级 target），`Input.insertText` 与 `Input.dispatchMouseEvent` 均为 page session 方法，逐字段填表、CDP 鼠标真实点选下拉/按钮/滑块。与第 1~3 节 API 闭环并存。详细回执见 `evidence/wp-e-pc/ui-flow/UI-FLOW-RECEIPT.md`，DB 回读见 `ui-flow/db-readback.json`。

### 7.1 真实浏览器登录 —— PASS

CDP 页面 target 直连，admin/admin123 填入用户名/口令（原生 setter + input/change 事件），真实拖动滑块，点「登录」，跳转 `/overview/safety-overview`。证据 `ui-flow/flow-login-result.json`、`ui-flow/flow-login-0{1,2,3}.png`、`probe-login.png`。

### 7.2 三业务 UI 表单驱动（本轮 stamp：`UI2-*`）

| 业务 | UI 驱动结果 | 逐步骤 HTTP / 页面 / DB 回读 |
|---|---|---|
| 隐患 | **PASS（UI 全链闭环）** | 新增弹窗：类型=设施设备、等级=三级、位置、检查时间、隐患描述、整改措施填入 → `POST /api/hazards` 200（id=4）→ 列表出现新行（正常/发现）→ 整改弹窗填整改结果/日期 → `PUT /api/hazards/4/rectify` 200 → `PUT /submit-review` 200 → 复查通过（popconfirm）→ `PUT /review` 200 → 正式关闭（popconfirm）→ `PUT /close` 200；刷新后行终态「已完成/已关闭」。DB 回读 `hazards.id=4 status=closed`，与页面一致。截图 `hazard-1-create-filled.png`、`hazard-2-after-create.png`、`hazard-3-rect-filled.png`、`hazard-4-after-close.png`；证据 `hazard-result.json`。 |
| 事故 | **PASS（UI 全链闭环）** | 登记表单：标题、事故描述、调查负责人、原因分析、调查过程填入 → `POST /api/accidents` 200（id=3，调查完整性 3/3）→ 抽屉「整改措施」逐条处置；措施 id=4（待验证）行内点「通过」→ 验证弹窗「确认通过」→ `POST /api/accidents/3/rectifications/4/verify` 200，措施 id=2/3/4 全部「已通过」→ 抽屉点「结案」→ 可见 popconfirm「确认」→ `POST /api/accidents/3/close` 200；抽屉终态「已结案」，刷新后事故清单终态「已结案」。DB 回读 `accidents.id=3 status=已结案 close_date=2026-12-29`，rectifications id=2/3/4 均「已通过」，与页面一致。截图 `acc-verify-modal.png`、`acc-close-pop.png`、`acc-after-close.png`、`acc-final-after-refresh.png`；证据 `accident-close-result.json`。 |
| 三违 | **PASS（UI 全链闭环）** | 记录 id=3（stamp `UI2-VIOL-1798587157577`）：列表按状态定位唯一「待处理」行 → 点「整改」→ 整改弹窗选处理人员（handlerId=2 / Sprint10 Manager）、填整改措施 → `PUT /api/violations/3/rectify` 200，状态转「待复查」→ 同行动作行点「复查」→ 复查结果选「合格」、填备注 → `PUT /api/violations/3/review` 200；刷新后行终态「已关闭」，动作行仅剩只读按钮。DB 回读 `violation_records.id=3 status=已关闭 handler_id=2 review_result=合格`，与页面一致。截图 `viol-rect-filled.png`、`viol-review-filled.png`、`viol-after-review.png`、`viol-after-refresh.png`；证据 `violation-flow-result.json`、`persist-result.json`。 |

### 7.3 本轮定位的驱动侧问题（非产品源码缺陷）

- 首轮 `Input.insertText -32601`：CDP 误连 browser 级 target；本轮改连 page target 后方法可用。
- 填表未绑定：脚本内 `evaljs` 回调参数被数组解构（`([u,p])`）导致口令/值为 `undefined`；改为平铺参数后 vben NInput/NForm 模型正常接收。
- 行级按钮定位：vxe-table 主记录行与动作行分离，且列表渲染顺序不等于 DB id 顺序；第三轮改用「按主行状态标签（待处理/待复查/待验证）定位 + 主记录行/动作行同序配对」，事故措施行与三违整改/复查行均命中。属自动化脚本行映射修正，非前端页面缺入口或后端校验缺陷。
- 隔离库夹具补全：初始库内员工无 active 组织关系，员工选择器视图 `v_employee_org_full`（过滤 `is_current=true`）返回空，整改弹窗处理人员下拉无候选。已在本地隔离库补最小夹具（`hse_org_unit` id=19；`hse_employee_relation` id=1/2，employee 1/2 挂组织 19、`is_current=true/is_primary=true/status=active`）；选择器仍走原有真实 SQL，未放宽后端守卫。详见 `ui-flow/db-readback.json` 的 `fixtureSeeding`。
- 过程副作用：首轮三违行映射误点到本已关闭的记录 id=1，其整改文案被本轮文案覆盖、`handler_id=2`、`review_result=合格`；隔离库内既有记录，不影响 id=3 闭环判定。
- 本轮未改动 PC 产品源码；仅在 `tools/wp-e-pc/ui-flow/` 新增/调整驱动脚本。git 工作树源码无变更（见回执 commit 段）。

### 7.4 结论口径

- 前序 API 三闭环（隐患 #3 `closed`、事故 #2 `已结案`、三违 #2 `已关闭`）在同一隔离 Express/PG 上的真实写入与 DB 回读结论不变。
- 本轮浏览器 UI 实测（第三轮，CDP page-target + 真实鼠标/键盘）：隐患、事故、三违三条全链均 PASS；各链 HTTP 200、页面终态与 DB SQL 回读一致，F5 刷新后状态保持。
- 剩余缺口：附件仍为本地磁盘模式（COS 未验证）；三违列表不展示描述列，浏览器侧以状态 + 违章人 + DB 回读佐证；仅 PC 端，H5 / 微信小程序不在本轮 WP-E 范围。
- 环境备注：Vite 用系统 node v24.18.0 启动；本轮栈（Express 15843 / Vite 5193 / Chrome CDP 9343）结束后已停止并核验端口释放。
