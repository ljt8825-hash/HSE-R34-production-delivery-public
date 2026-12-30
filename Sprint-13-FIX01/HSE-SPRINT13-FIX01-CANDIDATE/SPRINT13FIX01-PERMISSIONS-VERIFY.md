# SPRINT13FIX01-PERMISSIONS-VERIFY — 执行与回执证据

## 1. Git 坐标

| 项 | 值 |
|---|---|
| 分支 | `fix01/wp-d-permissions` |
| 基线 HEAD | `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`（tree `8a7bc7cb3fdc5734c57ec1ebe9ca0f3eeccb857c`） |
| 本轮 HEAD | `d6c30cb41ae460964a95524e6b3257170c050b33` |
| 父提交 | `53933c1ccf3c1b41d53412fdce5140ee7f6cd225` |
| 提交 tree | `1582331409b71445e0908dc49a8702cb4ca9cea1` |
| `git status --porcelain` | 干净（工作区无未提交改动） |

`git show --stat HEAD`：5 files changed, 112 insertions(+), 15 deletions(-)

| 文件 | 改动 |
|---|---|
| `server/__tests__/site-mgmt-write-authorization-closure.unit.test.js` | +1/-1（补 mock 清单 `gridRecordDetail`） |
| `server/controllers/siteMgmtController.js` | +4（`gridRecordDetail` handler + 导出） |
| `server/routes/site-mgmt/main.js` | +1（GET `/grid-records/:id`） |
| `server/services/mobileV1OpsService.js` | +14/-12（G-4 写侧规范态、G-7 部门读法 join、占位序号修正） |
| `server/services/siteMgmtService.js` | +92/-2（G-3 身份 fail-closed、G-5 详情服务） |

## 2. 测试命令与退出码

| 项 | 命令 | 退出码 | 结果 | 日志 |
|---|---|---:|---|---|
| Jest 聚焦回归（8 套件） | `node node_modules\jest\bin\jest.js <8 paths>`（`server\` 下） | **0** | Test Suites: 8 passed, 8 total；Tests: 121 passed, 121 total | `F:\hse-sprint13-fix01\logs\wp-d\jest-focused.log` |
| 语法检查 | `node --check` × 4 改动文件 | 0 | 全部通过 | 无独立日志（命令输出） |

Jest 路径：`site-mgmt-write-authorization-closure.unit.test.js`、`specialHazardStatus.unit.test.js`、`hazard-state-guard.unit.test.js`、`hazardResolvedMapping.unit.test.js`、`w2-b-violation-identity.unit.test.js`、`lineATrainingOrgScope.unit.test.js`、`lineBTrainingIsolation.unit.test.js`、`trainingRecordClosure.unit.test.js`。

未跑全量 Jest（组织者统一）；未提交 t3 审计 JSON。

## 3. E2E 环境与进程回执

- 隔离 PG：`127.0.0.1:55432`，库 `test_hse_fix01_perm`（仅本轮使用；未连 5432 / 腾讯云 / 生产）。
- Express：端口 `15842`，启动脚本 `tools\wp-d-permissions\launch-express.ps1`。
- 结束核验：PID 已不存在，端口 15842 监听数 = 0（`evidence\wp-d-permissions\express-stop-proof.json`：`port_released=true, process_gone=true`）。

## 4. 关键 HTTP + DB 结果摘要

| 缺口 | 关键结果 | 证据 |
|---|---|---|
| G-3 | 未绑定/无组织/离职访问台账列表 → 403（EMPLOYEE_NOT_BOUND / EMPLOYEE_NO_ACTIVE_ORG），不再 200 空列表；DB 指纹前后 2 条一致 | `verify-grid-detail-matrix.json`、`db-fp-grid-before/after.txt` |
| G-5 | 新增台账详情 GET；乡镇A员工仅见记录 3、乡镇B员工仅见记录 4，跨组织 -2 不可见；特权全量 | `verify-grid-detail-matrix.json` |
| G-7 | 培训检查候选 / 入职候选 POST 200，部门经组织关联解析，无 500 | `e2e-wpd-results.json` G7 |
| G-4 | 移动隐患上报落库 `status=discovered`（规范态） | `e2e-wpd-results.json` G4 |
| G-8 | 派发 200；越权完成 403 TASK_FORBIDDEN 且 DB 不变；本人完成 200，任务 `done` | `e2e-wpd-results.json` G8 |

## 5. 交付物清单（`F:\hse-sprint13-fix01\deliverables\`）

| 文件 | 字节 |
|---|---:|
| `SPRINT13FIX01-PERMISSIONS-AUDIT.md` | 16470 |
| `SPRINT13FIX01-PERMISSIONS-RBAC-MATRIX.md` | 7332 |
| `SPRINT13FIX01-PERMISSIONS-VERIFY.md` | 本文件 |

## 6. 未关闭缺口（回执）

- G-1 NOT_RUN：inspector / township_manager 宽读待业务裁定是否收敛。
- G-2 PASS_WITH_GAPS：特权跨组织无行级组织过滤；三违当事人跨组织未 403。
- G-4 PASS_WITH_GAPS：非隐患域写侧词表与存量中文数据回填未迁移。
- G-6 PASS_WITH_GAPS：员工/事故写路径字段级行级隔离未逐字段展开。
- G-7 PASS_WITH_GAPS：保险/考核等非培训直接路径 dept 读法待复核。
- G-8 PASS_WITH_GAPS：跨组织派发业务校验、dispatched/inbox 行级断言未展开。

## 7. 边界声明

未 push、未合并、未改 main / PR #7；未部署、未切流；未扩大管理员权限；未大范围重构 JWT / login / auth；隔离库仅含合成 WPD01 前缀夹具。
