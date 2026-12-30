# UI-FLOW-RECEIPT — WP-E 真实浏览器三闭环（第三轮：CDP page-target，三链全 PASS）

## 1. 范围与环境

- 分支：`fix01/wp-e-pc`；worktree `F:\hse-sprint13-fix01\worktrees\wp-e-pc`；HEAD `9790e56c323215320a535b961517a26c081bbf83`，`git status` 干净，**本轮无新增 commit、未改产品源码**（仅在 `tools/wp-e-pc/ui-flow/` 新增/调整驱动脚本）。
- 隔离栈：Express `127.0.0.1:15843`（后端工作区 `fix01-mainline\server`，含已合并修复），PG `127.0.0.1:55432/test_hse_fix01_pc`，Vite `127.0.0.1:5193`（前端源码取自 wp-e-pc worktree `web-naive`），Chrome CDP `9343`（独立 profile）。未连 5432/腾讯云/生产。
- CDP：直连 `/json/list` 中 `type=page` 的 webSocketDebuggerUrl（page session），`Input.insertText`、`Input.dispatchMouseEvent` 可用；滑块为 CDP 鼠标真实拖动，未调组件 `checkPass()`。
- 驱动脚本：`tools/wp-e-pc/ui-flow/`：`cdp.cjs`、`flow.cjs`、`e2e.cjs`、`02-hazard.cjs`、`07-accident.cjs`、`09-accident-cont.cjs`、`13-acc-rect-verify.cjs`、`14-violation.cjs` 及若干探针。
- DB 回读：`ui-flow/db-readback.json`（只读 SQL）。

## 2. 真实浏览器登录 —— PASS

- 填充 admin / admin123，真实拖动滑块，点「登录」，跳转 `/overview/safety-overview`，localStorage 持有 accessToken。
- 证据：`flow-login-result.json`、`flow-login-0{1,2,3}.png`、`probe-login.png`、`01-login-probe.cjs`。

## 3. 三业务 UI 驱动结果（stamp `UI2-*`）

### 3.1 隐患（id=4，stamp `UI2-HAZARD-1798586436791`）—— PASS，UI 全链闭环

| 步骤 | HTTP | 页面可见状态 | DB 回读 |
|---|---|---|---|
| 新增：类型=设施设备、等级=三级、位置、检查时间、隐患描述、整改措施 | `POST /api/hazards` 200 | 列表出现新行（正常/发现） | 落库 discovered |
| 整改：整改结果、整改日期 | `PUT /api/hazards/4/rectify` 200 | 进入整改态 | 整改结果落库 |
| 提交复查 | `PUT /api/hazards/4/submit-review` 200 | 待复核 | — |
| 复核（复查通过，popconfirm） | `PUT /api/hazards/4/review` 200 | 复核通过 | — |
| 正式关闭（popconfirm） | `PUT /api/hazards/4/close` 200 | 行终态「已完成/已关闭」 | `hazards.status=closed` |

- 截图：`hazard-1-create-filled.png`、`hazard-2-after-create.png`、`hazard-3-rect-filled.png`、`hazard-4-after-close.png`；证据 `hazard-result.json`。
- 页面终态与 DB 一致（`closed`）。

### 3.2 事故（id=3，stamp `UI2-ACC-1798586533784`）—— PASS，UI 全链闭环

| 步骤 | HTTP | 页面 / DB |
|---|---|---|
| 登记：标题、事故描述、调查负责人、原因分析、调查过程 | `POST /api/accidents` 200 | 调查完整性 3/3；`accidents.status=处理中` 起点 |
| 措施 id=4 验证通过 | `POST /api/accidents/3/rectifications/4/verify` 200 | 抽屉措施行标签「已通过」；id=2/3/4 全部「已通过」 |
| 结案（popconfirm「确认」） | `POST /api/accidents/3/close` 200 | 抽屉终态「已结案」；`accidents.status=已结案 close_date=2026-12-29` |

- 截图：`acc-verify-modal.png`、`acc-close-pop.png`、`acc-after-close.png`、`acc-final-after-refresh.png`；证据 `accident-close-result.json`。
- 页面终态与 DB 一致（已结案，3 条措施均已通过）。

### 3.3 三违（id=3，stamp `UI2-VIOL-1798587157577`）—— PASS，UI 全链闭环

| 步骤 | HTTP | 页面 / DB |
|---|---|---|
| 新增（前序 UI 登记） | `POST /api/violations` 200 | 列表出现新行，`status=待处理` |
| 整改：选处理人员（handlerId=2 / Sprint10 Manager）+ 整改措施 | `PUT /api/violations/3/rectify` 200 | 状态转「待复查」，动作行出现「复查」 |
| 复查：复查结果=合格 + 备注 | `PUT /api/violations/3/review` 200 | 行终态「已关闭」；`handler_id=2 review_result=合格` |

- 列表按主行状态标签（待处理/待复查）定位行，vxe 主记录行/动作行同序配对；未依赖描述文字匹配（描述列不展示）。
- 截图：`viol-rect-filled.png`、`viol-review-filled.png`、`viol-after-review.png`、`viol-after-refresh.png`；证据 `violation-flow-result.json`、`persist-result.json`。
- 页面终态与 DB 一致（已关闭，合格）。

## 4. 本轮驱动侧问题与夹具（已定位，非产品源码缺陷）

1. CDP 误连 browser 级 target → `Input.insertText -32601`；改连 page target 后解决。
2. 脚本 `evaljs` 回调参数误用数组解构（`([u,p])`），导致口令/文本为 `undefined`；改为平铺参数后 vben 模型正常接收。
3. 行级按钮定位：vxe 主记录行与动作行分离，且列表顺序不等于 DB id 顺序；第三轮改为按主行状态标签定位 + 同序配对，事故措施验证、三违整改/复查均命中。属脚本行映射修正。
4. 隔离库夹具补全：员工无 active 组织关系导致选择器视图 `v_employee_org_full`（`is_current=true`）返回空、处理人员下拉无候选。已补最小夹具：`hse_org_unit` id=19；`hse_employee_relation` id=1/2（employee 1/2，org_unit_id=19，is_current=true/is_primary=true/status=active）。未放宽后端守卫，选择器仍走原有 SQL。详见 `db-readback.json` `fixtureSeeding`。
5. 过程副作用：首轮三违行映射误点到本已关闭的记录 id=1，其整改文案被本轮文案覆盖、`handler_id=2`、`review_result=合格`；隔离库既有记录，不影响 id=3 判定。

## 5. 前序 API 闭环（仍有效，未被本轮否定）

隐患 #3 `closed`、事故 #2 `已结案`、三违 #2 `已关闭` 在同一隔离 Express/PG 上经真实接口写入并 DB 回读一致；证据 `evidence/wp-e-pc/net/api-closure.json`、`net/violation-closure-fix.json`、`db/db-readback.json`。

## 6. 剩余缺口（如实记录）

1. 附件仍为本地磁盘模式；COS 对象存储/预签名本轮未验证。
2. 三违列表不展示描述列，浏览器侧以状态 + 违章人 + DB 回读佐证。
3. 仅 PC 端；H5 / 微信小程序不在本轮 WP-E 范围。
4. 未 push、未合并、未改 main / PR#7 / 生产环境；未修改产品源码，无新 commit。

## 7. 进程与端口清理

- 本轮启动的 backend / frontend / Chrome 进程在交付前停止；15843 / 5193 / 9343 释放情况以收尾核验记录为准（见 `logs/wp-e-ui-*` 与本回执补充段）。
