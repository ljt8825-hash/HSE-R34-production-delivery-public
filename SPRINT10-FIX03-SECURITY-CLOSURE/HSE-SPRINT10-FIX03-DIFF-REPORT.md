# HSE-Sprint-10-FIX03 差异报告（对照 FIX02）

- 基线：`integration/hse-sprint10-fix02` / `df821d396156e460ea20ac9ecc1107665945c193` / Tree `dbdf366de9869454a828e84269a7e65d86a2b701`
- 候选：`integration/hse-sprint10-fix03` / `813c6c34fb8f8b81dc85fa0d8d1e23e52c73a3ba` / Tree `3846a8927304dfa4e052b7f88a8aa9f647e3e97f`
- 差异文件数：16；新增/删除行：`+400 / -44`
- 完整补丁：`patches/fix02-to-fix03-full.diff`
- 提交明细：`patches/fix03-commits.txt`

## 1. 提交级差异

| Commit | 主题 | 主要变更 |
|---|---|---|
| `5faec39` | 关闭路由守卫、事故报告人/调查与概览卡片降级缺口 | guard/core/route、users 按钮、accidents 表单与调查 API/UI、后端 accidents schema、overview 降级、构建脚本、环境模板、报告人单测 |
| `a3eea1c` | 修正构建产物校验 | index.html 校验 `/jse/` 与 `/css/`；`_app.config.js` 校验 `"VITE_GLOB_API_URL":"/api"` |
| `6abfab5` | 注册事故页 EmployeeSelector，允许 manager 访问安全总览 | 补 import；hse-01-overview authority 加 `hse_manager` |
| `8c225ce` | EmployeeSelector 契约与下拉渲染修复 | camelCase/snake_case 归一化、移除 dropdownRender 覆盖、移除 Spin 包裹、ID 数值化、change 项查找 |
| `813c6c3` | T3 静态审计快照同步 | 新增单测使 scannedJsFiles 1100→1101，重生成 `t3-schema-compat-audit.json` |

## 2. 文件级差异

```text
deploy/vben-env/analyze.env                                 |  7 ++
deploy/vben-env/base.env                                    |  8 ++
deploy/vben-env/development.env                             | 16 +++
deploy/vben-env/production.env                              | 19 +++
scripts/build-vben-candidate.ps1                            | 57 +++++++++
server/__tests__/fix03-accident-reporter-schema.unit.test.js | 31 ++++++
server/db/audit/t3-schema-compat-audit.json                 |  2 +-
server/routes/overview.js                                   | 18 +++-
server/schemas/accidents.js                                 | 17 ++-
安全看板vben/apps/web-antd/src/api/hse/accidents.ts          | 23 ++++
安全看板vben/apps/web-antd/src/components/hse/EmployeeSelector.vue | 74 ++++++-------
安全看板vben/apps/web-antd/src/router/guard.ts              | 10 ++
安全看板vben/apps/web-antd/src/router/routes/core.ts        | 11 ++
安全看板vben/apps/web-antd/src/router/routes/modules/hse-01-overview.ts | 4 +-
安全看板vben/apps/web-antd/src/views/accidents/index.vue   | 140 +++++++++++++++++++++-
安全看板vben/apps/web-antd/src/views/system/users/index.vue | 7 +-
16 files changed, 400 insertions(+), 44 deletions(-)
```

## 3. 对照 FIX02 遗留项

| FIX02 遗留 | FIX03 结果 | 证据 |
|---|---|---|
| BLK-12 manager 直访 `/system/users` 渲染页面/按钮 | 已关闭：守卫拦截 `/403`，按钮按 admin 隐藏，后端 403 保留 | `browser-e2e-result.json` A15/A16/A17a/A17b/A19/A20 |
| 事故报告人必填校验 | 已关闭：前后端统一 reporterId 契约，空阻止，选择后成功 | A10a/A10；`fix03-accident-reporter-schema.unit.test.js` |
| 事故调查仅验证入口 | 已关闭：提交/详情/刷新/数据库/审计均验证 | A11/A11b/A11c/A11d；`verify-db-after-e2e.out.txt` |
| BLK-13 `/api/overview/cards` 500 | 根因查明并降级 200；权威表归属外部确认 | A2b；`overview.js` |
| BLK-14 构建依赖个人 `.env*` | 已关闭：干净构建脚本 + `deploy/vben-env` 注入 | `BUILD-REPRODUCTION.md`、`build-result.json` |
| 503/服务不可用/超时恢复 | 真实 502 服务不可用恢复 PASS；真实 PG 锁超时恢复 PASS；真实 503 未产生 | `browser-fault-e2e-result.json`、`browser-timeout-e2e-result.json` |

## 4. 行为变化与兼容性

- 前端路由守卫增加角色二次校验：任何携带 `meta.authority` 的路由，当前用户角色不在列表则跳 `/403`；没有 `meta.authority` 的路由不受影响。管理员不受影响。
- 事故创建 schema 仅当 payload 显式包含 `reporter`/`reporterId` 时执行必填校验；不携带这两个键的历史调用保持兼容。更新 schema 仍允许部分更新。
- `GET /api/overview/cards` 在缺表时由 500 变为 200 降级响应；调用方需要识别 `degraded`/`code`/`missingObjects`，不应把空配置误判为完整成功。
- `EmployeeSelector.vue` 同时兼容后端 camelCase 和原 snake_case 字段；选项值统一为数字 ID；下拉不再被自定义 `dropdownRender` 覆盖。

## 5. 未引入的变更

- 未新增生产依赖（构建脚本使用已有 pnpm 与锁文件；未改 `package.json`/lockfile）。
- 未修改 main、PR #7、FIX01/FIX02 历史。
- 未新建权威数据库表或修改隔离库 Schema；仅向隔离库插入 E2E 测试夹具组织关系。
- 未修改 H5、小程序、飞书权限、生产配置。