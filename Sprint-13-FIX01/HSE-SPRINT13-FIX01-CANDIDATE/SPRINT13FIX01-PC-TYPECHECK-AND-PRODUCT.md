# SPRINT13FIX01-PC-TYPECHECK-AND-PRODUCT — 类型检查收口与生产产物扫描（WP-E）

## 1. TypeScript 类型检查

### 1.1 命令与结果

- 命令：`pnpm --dir apps/web-naive run typecheck`（=`vue-tsc --noEmit --skipLibCheck`）。
- 修前（pre）：**229 条**，exit=2；日志 `logs/wp-e-typecheck-pre.log`。
- 修后（post）：**229 条**，exit=2；日志 `logs/wp-e-typecheck-post.log`。
- 本轮改动文件（`src/bootstrap.ts`、`src/views/_core/authentication/login.vue`）类型错误 **0 条**（`errorsInTouchedFiles=[]`）。
- 证据：`evidence/wp-e-pc/typecheck-summary.json`；脚本 `tools/wp-e-pc/15-typecheck-summary.cjs`。

### 1.2 错误码分布（pre = post，无新增、无消解）

| 错误码 | 条数 | 错误码 | 条数 |
|---|---:|---|---:|
| TS18048（对象可能为 null/undefined） | 107 | TS2532 | 5 |
| TS2322（类型不可赋值） | 61 | TS7053（索引签名） | 4 |
| TS6133（未使用变量） | 14 | TS2551 | 4 |
| TS2345（参数类型不匹配） | 7 | TS2304（找不到名称） | 8 |
| TS2339（属性不存在） | 3 | TS2694 | 3 |
| TS7006（隐式 any） | 3 | TS18046 | 3 |
| TS18047 | 1 | TS2367 | 1 |
| TS2561 | 1 | TS2769 | 1 |
| TS2353 | 1 | TS2739 | 1 |
| TS7031 | 1 | | |

共 19 个 distinct 错误码；pre/post 各码条数一致，本轮未产生新类型错误，也未消解历史债。

### 1.3 主要出错文件（post，节选）

- `src/views/analysis/assessment-rule/index.vue` 22；`src/views/analysis/cockpit/index.vue` 38；`src/views/analysis/assessment/index.vue` 33；`src/views/analysis/cockpit-dashboard/index.vue` 15；
- `src/views/inspection/tasks/index.vue` 13；`src/views/accidents/index.vue` 13；`src/views/hazards/special-inspection/index.vue` 9；`src/views/hazards/index.vue` 6；
- 其余分散在 training、objectives、risk-control、meeting-records、meeting-records 等视图与 `src/api/company-ai.ts`、`src/components/hse/useLedgerCrud.ts`。

### 1.4 处置口径

- 本轮优先修复的是**本轮触及代码**造成的错误；两个改动文件无类型错误。
- 未为清零而大范围修改无关模块；未弱化/放宽 tsconfig（未改任何 tsconfig、`skipLibCheck` 维持基线）。
- 剩余 229 条为 Sprint-13 基线历史类型债（与 WP-D 收口时 229→229 一致），留待后续专项收口。

## 2. 生产构建

- 命令：`pnpm run build:naive`（=`pnpm run build --filter=@vben/web-naive` → `vite build --mode production`）。
- 结果：**exit=0**；`Tasks: 11 successful, 11 total`；日志 `logs/wp-e-build-naive.log`。
- 产物：`apps/web-naive/dist` 共 **429 文件 / 7,825,276 字节**（js 363、css 63、html 1、ico 1、geojson 1）。
- 构建告警（不阻断）：`%VITE_APP_TITLE% is not defined` 提示；部分 chunk 体积超阈值（vxe-table / echarts / xlsx 等）。

## 3. 产物密钥 / 测试地址扫描

### 3.1 扫描范围与方法

- 脚本：`tools/wp-e-pc/06-scan-dist.ps1`；证据 `evidence/wp-e-pc/dist-secret-scan.json`。
- 扫描 `dist/**` 内可检索文本（js/css/html/ico/geojson），共 427 文件、7,708,694 字节。
- 检索模式：演示口令 `admin123`、`admin1234`；隔离端口/地址 `127.0.0.1:15843`、`localhost:15843`、`127.0.0.1:5193`、`localhost:5193`、裸 `15843`、`http://localhost`。

### 3.2 命中结果与判定

| 模式 | 命中 | 文件 | 判定 |
|---|---:|---|---|
| `127.0.0.1:15843` / `localhost:15843` | 0 | — | 通过：隔离后端地址未入产物 |
| 裸 `15843` | 0 | — | 通过 |
| `127.0.0.1:5193` / `localhost:5193` | 0 | — | 通过 |
| 裸 `5193` | 2 | `js/auth-jGDF86nW.js`、`js/Warning-BAjcY98j.js` | **误报**：数字 `5193` 出现在 SVG 路径/坐标等非端口上下文，非接口地址 |
| `http://localhost` | 1 | `js/request-Da35binT.js` | **误报**：vben 全局 baseURL 兜底常量，非环境接口地址 |
| `admin123` | 1 | `js/users-C_-hlSPJ.js` | 见 3.3 分类 |
| `admin1234` | 1 | 同上 | 见 3.3 分类 |

### 3.3 演示口令处置与分类

- `admin123` / `admin1234` 在产物中各 1 处，均来自 `src/views/system/users/index.vue` 的 `COMMON_WEAK_WORDS` **弱口令拒绝字典**（与 `qwertyuiop`、`letmein`、`welcome1` 等同列）：其用途是**阻止**用户把口令设成这些弱值，属于校验黑名单，**不是默认登录凭据，也不是代码内回退口令**。
- 决策：**保留该字典字面量**（拒绝词典属安全约束；移除会削弱弱口令校验）。
- 本轮已移除的内置默认凭据（源码改动，已提交）：
  1. `src/bootstrap.ts`：devAutoLogin 去掉内置默认 `admin/admin123` 兜底，username/password 缺省为空；无显式开发账号/口令则跳过自动登录。
  2. `src/views/_core/authentication/login.vue`：选择 mock 账号时不再预填口令 `admin123`。
- 与 Sprint-13 WP-D 旧结论对照：WP-D 记录的 2 个 chunk 含演示口令 `admin123`（F1/F3）为**默认登录凭据**；本轮收口后，构建产物内已不存在 devAutoLogin 内置默认口令兜底，残留字面量仅为上述弱口令拒绝字典。

### 3.4 测试环境地址结论

- 隔离后端 `127.0.0.1:15843`、隔离 Vite `5193`、CDP `9343` 均未作为可调用接口地址入包；生产构建通过相对 `/api` 与构建期注入配置接入。
- 未在 dist 中发现测试管理员凭据作为默认值使用。

## 4. 提交与工作树

- 提交 HEAD：`9790e56c323215320a535b961517a26c081bbf83`，父提交 `53933c1ccf3c1b41d53412fdce5140ee7f6cd225`。
- 改动：2 文件 +6/-3（`bootstrap.ts`、`login.vue`）；未 push、未合并；跟踪文件干净；未提交 t3 审计 JSON。
