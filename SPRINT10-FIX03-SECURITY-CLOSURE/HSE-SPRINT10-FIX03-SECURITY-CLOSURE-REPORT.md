# HSE-Sprint-10-FIX03-SECURITY-CLOSURE 安全清理与独立复现报告

生成日期：2026-12-30（UTC+8）

## 1. 交付边界与候选基线

- 候选分支：`integration/hse-sprint10-fix03`
- 候选 HEAD：`813c6c34fb8f8b81dc85fa0d8d1e23e52c73a3ba`
- 候选 Tree：`3846a8927304dfa4e052b7f88a8aa9f647e3e97f`
- 候选 Parent：`8c225ced6070721af4ca475f1758e254a3e12003`
- FIX02 基线：`df821d396156e460ea20ac9ecc1107665945c193`
- 本轮未修改 main、未更新/合并 PR #7、未部署生产、未执行生产迁移、未修改生产数据/配置/服务/飞书权限、未覆盖 D 盘原始微信小程序。
- 本轮未修改候选源码提交；独立复现从原始 bundle 解压出的提交完成。

## 2. 公开证据凭据泄露清理（PUBLIC_EVIDENCE_SECRET_SCAN）

### 2.1 旧公开交付扫描

对旧目录 `SPRINT10-FIX03` 扫描结果：15 findings / 6 files。

- `TEST_ACCOUNT_PASSWORD` 6
- `DB_PASSWORD` 2
- `JWT_SECRET` 1
- `JWT_REFRESH_SECRET` 1
- `SENSITIVE_ASSIGNMENT` 5（其中 Jest 日志中的明文密码赋值断言名称文本，仍按脱敏要求处理）

受影响文件：

- `evidence/browser-e2e.cjs`（旧测试账号密码）
- `evidence/browser-fault-e2e.cjs`（旧测试账号密码、旧 DB 密码、旧 JWT_SECRET、旧 JWT_REFRESH_SECRET）
- `evidence/browser-timeout-e2e.cjs`（旧测试账号密码、旧 DB 密码）
- `evidence/diag2-reporter.cjs`（旧测试账号密码）
- `evidence/jest-full-fix03.log`
- `evidence/jest-full-fix03-final.log`
- 旧二进制 `HSE-SPRINT10-FIX03.zip`（包含上述脚本）

### 2.2 新交付目录脱敏处置

新目录 `SPRINT10-FIX03-SECURITY-CLOSURE` 已执行：

1. 四个浏览器/诊断脚本移除全部凭据字面量，改为运行时环境变量注入：
   - `HSE_TEST_ADMIN_USERNAME` / `HSE_TEST_ADMIN_PASSWORD`
   - `HSE_TEST_MANAGER_USERNAME` / `HSE_TEST_MANAGER_PASSWORD`
   - `DB_PASSWORD`、`JWT_SECRET`、`JWT_REFRESH_SECRET`（由运行环境提供）
2. `browser-e2e.cjs` 新增输出脱敏函数 `redactSecrets`，自动将 JWT、Bearer token、token 字段值替换为 `[REDACTED_JWT]` / `[REDACTED_TOKEN]` / `[REDACTED]`。
3. `evidence/browser-e2e-result.json` 中历史 `apiLog` 的 JWT 片段已脱敏为 `[REDACTED_JWT]`。
4. 两处 Jest 全量日志中测试断言名称里的明文密码占位文本替换为 `[REDACTED_FIXTURE_TEXT]`（仅日志脱敏，不改变候选源码测试断言）。
5. 旧 `HSE-SPRINT10-FIX03.zip` 不复制、不放入新交付包；新 ZIP 由脱敏后的新目录重新生成。
6. 对所有文本交付文件复扫旧凭据字面量、JWT、Bearer token：新目录文本扫描 0 findings；ZIP 解压后复扫结果见第 7 节。

### 2.3 结论

- 新公开交付目录与重新生成的 ZIP：未发现旧测试账号密码、旧数据库密码、旧 JWT 密钥、完整 JWT、Authorization 凭据明文。
- 旧公开提交历史中的凭据泄露未被新增提交“清除”，仅在前向新目录中脱敏；历史清理状态见第 4 节。

## 3. 隔离测试凭据轮换（TEST_CREDENTIAL_ROTATION）

已完成本机隔离环境轮换：

- 隔离库 `test_hse_fix01_e2e` 的 `postgres` 角色密码已执行 `ALTER ROLE`。
- `users` 表中 `sprint10_admin`、`sprint10_manager` 的 bcrypt 密码哈希已更新。
- 新 `JWT_SECRET`、`JWT_REFRESH_SECRET` 已生成并仅保存在本机私有文件 `local-isolated-secrets/fix03-rotated-credentials.json`，未上传公开目录。
- 验证结果：两个测试账号新密码 bcrypt 校验 `true`，旧密码 bcrypt 校验 `false`。
- 旧本机 Express/静态代理进程已停止；独立复现 Express 使用新凭据启动。
- 限制说明：隔离 PostgreSQL 的 `pg_hba.conf` 为 trust（仅隔离端口 55432），无法以本机 psql 密码认证失败作为数据库角色密码轮换的独立证明；轮换以 `ALTER ROLE` 成功执行和旧应用进程停止为准。
- 未访问生产，无法独立证明旧隔离凭据未在生产或其他环境复用；该项保持 `EXTERNAL_APPROVAL_REQUIRED`，交由 DBA/运维只读盘点确认。

结论：`PASS（本机隔离环境轮换与旧账号密码失效验证）/ EXTERNAL_APPROVAL_REQUIRED（生产及其他环境未复用确认）`

## 4. Git 历史泄露清理（GIT_HISTORY_REMEDIATION）

旧公开证据提交仍位于公开仓库 `main` 历史中，未被删除或改写：

- 旧提交：`e28b591ef2f0dddd97ba7dca6814d260de306f4c`
- 旧目录：`SPRINT10-FIX03`
- 历史泄露路径：
  - `SPRINT10-FIX03/evidence/browser-e2e.cjs`
  - `SPRINT10-FIX03/evidence/browser-fault-e2e.cjs`
  - `SPRINT10-FIX03/evidence/browser-timeout-e2e.cjs`
  - `SPRINT10-FIX03/evidence/diag2-reporter.cjs`
  - `SPRINT10-FIX03/evidence/jest-full-fix03.log`
  - `SPRINT10-FIX03/evidence/jest-full-fix03-final.log`
  - `SPRINT10-FIX03/HSE-SPRINT10-FIX03.zip`

清理方案（未获授权前不执行）：

1. 先完成全部隔离凭据轮换（本轮已完成本机隔离部分）。
2. 由仓库所有者书面授权后，对公开仓库历史执行 `git filter-repo`（或 BFG）删除上述旧目录中的凭据文件与旧 ZIP。
3. 同步清理 GitHub 分支/标签/PR 引用、Actions 缓存、Release 附件及可能存在的 fork/缓存副本。
4. 强制推送改写结果并通知协作者重新克隆；需要评估公开仓库重建方案。
5. 清理后再次扫描历史对象并出具独立证据。

本轮未强制推送、未改写共享历史、未删除旧目录。`GIT_HISTORY_REMEDIATION = BLOCKED — AWAITING AUTHORIZATION`；不得使用“已新增脱敏提交”替代“历史泄露已清除”的表述。

## 5. 候选源码独立复现（SOURCE_BUNDLE_INDEPENDENT_REPLAY）

- Bundle：`HSE-FIX03-CANDIDATE.bundle`
- 实测大小：`119,877,852` bytes
- 实测 SHA256：`1263264350e149738eac9e47e13c2e53893fb22c08ff4b6c60997ed0b58fe2d1`
- `git bundle verify`：`is okay`，`records a complete history`，ref `refs/heads/integration/hse-sprint10-fix03` 指向 `813c6c34fb8f8b81dc85fa0d8d1e23e52c73a3ba`
- 独立 clone 路径：`F:\hse-replay-fix03`（未使用原 worktree）
- 独立 clone 核对：HEAD `813c6c34fb8f8b81dc85fa0d8d1e23e52c73a3ba`、Tree `3846a8927304dfa4e052b7f88a8aa9f647e3e97f`、Parent `8c225ced6070721af4ca475f1758e254a3e12003`；`git merge-base --is-ancestor df821d396156e460ea20ac9ecc1107665945c193 HEAD` 返回 0；提交列表为 `5faec39`、`a3eea1c`、`6abfab5`、`8c225ce`、`813c6c3` 共 5 笔。
- 旧泄露凭据定向扫描：候选 clone 中 0 命中旧测试账号密码、旧 DB 密码、旧 JWT_SECRET、旧 JWT_REFRESH_SECRET。
- 广义模式扫描：clone 中存在多类测试/示例/文档占位符命中（725 findings / 353 files），尚未逐条 triage，不据此宣称候选源码完全无任何凭据风险；但未命中旧 FIX03 公开泄露的特定凭据值。
- 隔离 PG：`127.0.0.1:55432` / `test_hse_fix01_e2e` 可用。
- Express：从独立 clone `server` 目录以新环境变量启动，端口 `15813`，`GET /api/health` 返回 HTTP 200 `{"code":0,"data":{"status":"ok",...}}`。
- 结论：`SOURCE_BUNDLE_INDEPENDENT_REPLAY = PASS（bundle 校验、独立 clone、基线/HEAD/Tree/Parent/祖先核对、旧凭据定向零命中）`

## 6. Vben 干净构建重放（VBEN_CLEAN_BUILD_REPLAY）

- 使用独立 clone 内 `scripts/build-vben-candidate.ps1`，`-Ref HEAD`，全新目录 `F:\hse-replay-vben-clean`
- 离线 frozen lockfile 安装：`pnpm install --offline --frozen-lockfile` 成功，1737 packages，无下载
- 构建命令：`pnpm --filter @vben/web-antd build`（production 模式）成功
- 结果：
  - ref：`813c6c34fb8f8b81dc85fa0d8d1e23e52c73a3ba`
  - `_app.config.js`：`window._VBEN_ADMIN_PRO_APP_CONF_={"VITE_GLOB_API_URL":"/api"};...`
  - `index.html` 字节数：3036
  - `dist.zip`：`3,947,470` bytes
  - `dist.zip` SHA256：`c2876acd76f4e7844e579448364001583b435cb3209cdc6cbefdaaa023298ff4`
  - 静态资源路径检查通过（`/jse/`、`/css/`）
- 原始日志：`evidence/replay/vben-clean-build.log`；结果：`evidence/replay/vben-build-result.json`
- 结论：`VBEN_CLEAN_BUILD_REPLAY = PASS`

## 7. 全量 Jest 复现（FULL_JEST_REPLAY）

独立 clone 中执行 `NODE_ENV=test npx jest --ci`，三次运行均保留日志：

1. 首次 `replay-jest-full.log`：6 suites / 6 tests 失败。根因是 clone 时全局 `core.autocrlf=true` 导致工作区文件为 CRLF；测试逐行/SHA256 断言失败。另有一个 uploads 残留文件测试竞态。
2. 修正 clone `core.autocrlf=false` 并按 blob LF 重新检出后，第二次 `replay-jest-full-lf.log` 仍有 4 个超时测试（与 Vben 干净构建并行运行造成 CPU/IO 争用）。
3. 在 Vben 构建结束后单独重跑，`replay-jest-full-lf-final.log`：
   - `Test Suites: 167 passed, 167 total`
   - `Tests: 2781 passed, 2781 total`
   - `Snapshots: 0 total`
   - `Time: 105.448 s`
   - exit code 0

结论：`FULL_JEST_REPLAY = PASS（最终独立重跑 167 suites / 2781 tests）`；前两次失败日志已保留并说明原因，不删除。

## 8. 核心浏览器 E2E 与隔离 PG 集成复现

- 服务：独立 clone Express `127.0.0.1:15813`；独立 Vben 构建产物由 `serve-vben-dist.cjs` 代理 `127.0.0.1:5175`。
- 脚本：脱敏后的 `browser-e2e.cjs`，凭据仅由运行时环境变量注入。
- 结果：27 PASS / 0 FAIL（`evidence/replay/browser-e2e-result.json`、`evidence/replay/browser-e2e.log`、`evidence/replay/screenshots/` 26 张截图）。
- 重点覆盖：
  - admin 登录、admin 菜单、用户列表、新增用户按钮存在、角色列表
  - `/api/overview/cards` 鉴权 401、管理端 200 降级（`degraded:true`、`SCHEMA_OBJECT_MISSING`、`missingObjects:["public.hse_dashboard_card_config"]`）
  - 隐患创建/整改/复查/关闭/刷新持久化
  - 事故空报告人提交被阻止（`请输入报告人`），选择报告人后创建成功
  - 事故开始调查、调查信息提交、详情读取、刷新持久化
  - 三违创建/列表/刷新持久化
  - manager 菜单差异、直接访问 `/#/system/users` 被拦截到 `/#/403`、刷新仍被拦截
  - manager 调 `/api/core/users` 返回 403；匿名调接口返回 401
  - admin 用户管理功能不受影响
- 隔离数据库核验（`evidence/replay/db-verification.json`）：
  - 最新事故 id=10，`accident_no=SG-2026-010`，`reporter_id=1`，状态 `调查中`
  - 最新调查记录 id=3，`accident_id=10`，调查员 `FIX03调查员`，结论 `一般责任事故，完善现场警示`
  - 最新审计日志包含 `auth logout/login` 以及本轮 `accidents create/update`、`violations create` 等记录
  - 最新隐患 id=14 状态 `closed`

结论：核心浏览器 E2E 与隔离 PG 集成复现 PASS。

## 9. 交付包与远端核验（PUBLIC_EVIDENCE_REUPLOAD_AND_HASH_VERIFY）

- 新目录：`SPRINT10-FIX03-SECURITY-CLOSURE`
- 新 ZIP：`HSE-SPRINT10-FIX03-SECURITY-CLOSURE.zip`（不包含旧泄露 ZIP）
- 目标公开仓库路径：`ljt8825-hash/HSE-R34-production-delivery-public/SPRINT10-FIX03-SECURITY-CLOSURE`
- 首次上传提交：`6130d4994b51c76aa8748f959f0d7be686a89504`；Tree：`3e70aaf564199d1fd09c139ab454710fa6614684`；Parent：`e28b591ef2f0dddd97ba7dca6814d260de306f4c`
- 首次上传后使用 GitHub Git Blob API 逐文件回读内容并重算：107/107 文件远端大小与 SHA256 与本地一致，0 不匹配
- ZIP 解压扫描：104 个文件，旧凭据/JWT/Bearer 模式 0 命中；ZIP 不包含自身或旧泄露 ZIP
- 本报告回填上传记录后会以同一目录再次提交更新；最终提交 SHA/Tree/Parent、逐文件核验结果以 `remote-upload-manifest-sprint10-fix03-security.json`、`remote-verify-sprint10-fix03-security.json` 和最终回执为准
- 旧泄露提交 `e28b591ef2f0dddd97ba7dca6814d260de306f4c` 与旧目录 `SPRINT10-FIX03` 经 GitHub API 实测仍可访问（未做历史改写）

## 10. 外部生产阻断状态

以下事项维持 `EXTERNAL_APPROVAL_REQUIRED`，未因本轮安全清理而关闭或提升生产状态：

| 责任方 | 材料/事项 | 状态 |
|---|---|---|
| 双底座提供方 | 完整权威 DDL、Schema 对象指纹、权威迁移账本、employee 组织关系字段定义、考核事件日志定义、三张事故辅助表定义、Outbox/Worker 契约、附件接口与存储契约、事务边界/幂等/错误码、概览卡片依赖表/视图定义 | EXTERNAL_APPROVAL_REQUIRED |
| DBA | 生产 PostgreSQL 版本与 Schema 只读盘点、权威 DDL 差异比对、备份策略与保留周期、真实备份校验、隔离恢复演练、迁移失败恢复、应用回滚与数据库恢复顺序、RPO/RTO 确认 | EXTERNAL_APPROVAL_REQUIRED |
| 运维 | 生产 Node/PostgreSQL/Git 版本、Express 运行目录与代码版本、Nginx/HTTPS/systemd/PM2、配置变量名称与缺失清单（无秘密值）、日志监控磁盘备份、H5 旧入口及飞书直写路径、非首批入口关闭方案 | EXTERNAL_APPROVAL_REQUIRED |
| 业务负责人 | 首批上线范围、事故模块首批开放、事故报告人强制规则、三违模块范围、分阶段关闭确认 | EXTERNAL_APPROVAL_REQUIRED |

## 11. 最终状态矩阵

| 项目 | 状态 |
|---|---|
| `PUBLIC_EVIDENCE_SECRET_SCAN` | `PASS（新交付目录与 ZIP 复扫零旧凭据/零 JWT 明文）` |
| `TEST_CREDENTIAL_ROTATION` | `PASS（本机隔离轮换） / 生产复用确认 EXTERNAL_APPROVAL_REQUIRED` |
| `GIT_HISTORY_REMEDIATION` | `BLOCKED — AWAITING AUTHORIZATION（旧提交仍在历史中可访问）` |
| `SOURCE_BUNDLE_INDEPENDENT_REPLAY` | `PASS` |
| `FULL_JEST_REPLAY` | `PASS（167 suites / 2781 tests）` |
| `VBEN_CLEAN_BUILD_REPLAY` | `PASS` |
| `PUBLIC_EVIDENCE_REUPLOAD_AND_HASH_VERIFY` | `PASS（107/107 逐文件远端大小与 SHA256 核验；最终更新提交以清单/回执为准）` |

最终开发状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`

生产状态：`BLOCKED — EXTERNAL_APPROVAL_REQUIRED`（双底座、DBA、运维、业务审批材料未取得，不得自动提升为生产准入通过）