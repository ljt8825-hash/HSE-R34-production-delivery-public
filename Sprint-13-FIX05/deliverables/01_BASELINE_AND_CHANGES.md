# 01 基线与整合变更

## 远端实时基线（执行时查询）

| 项 | SHA |
| --- | --- |
| HSE main | `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80` |
| FIX04 候选 | `1dabd89797bd76d5ce440e65ec4aa3c6905c7b34` |
| 共同祖先 | `33c820a2ccca0a1d738546cfc0ade9da475c7cf3` |
| PR #7 | OPEN，mergedAt=null，head `a14382ea1bcaf1860001cbd8fee54a3d4522711a` |

main 独有 3 个提交（`00f7da7`、`30317ab`、`dfb6b9c`）只新增 `reports/` 下 13 个历史 md 文档，不涉及登录/权限/数据库/API/依赖/部署；与 FIX04 无同文件冲突。采用独立 worktree 在 `1dabd89` 上 `git merge --no-ff github/main`，生成 merge commit：

- merge commit：`000822063cc45ee5a2b392de1bbec21d6ecc0ed5`
- tree：`8a0851b0f55d3cd63060d0184f58b1632e1ad7d8`
- parents：`1dabd89797bd76d5ce440e65ec4aa3c6905c7b34`、`dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80`

随后两个本地提交：

- `39dd958d16c407e0bd39ebbf822c83a15027bbb1`：移动端 Outbox fail-closed；DBA 只读 SQL 缺表兼容；相应单测。
- `551718f409c3e8cf4940d6aa966b3592d3c3bf11`：把运行时必需的 `zod` 从 devDependencies 移到 dependencies，并刷新 t3 AST 审计 JSON（云端 `npm ci --omit=dev` 时发现缺失 `zod` 导致启动失败，属实际部署阻断修复）。

## 唯一候选

- 分支：`integration/hse-sprint13-fix05-release-candidate`
- HEAD：`551718f409c3e8cf4940d6aa966b3592d3c3bf11`
- Tree：`bb54cf7c5c45d9a8ef8670c2b554511e16169598`
- Parent：`39dd958d16c407e0bd39ebbf822c83a15027bbb1`
- 已推送至 `ljt8825-hash/HSE` 同名分支（force=false）。
- main 保持 `dfb6b9c...` 未改；PR #7 未合并、未更新。

## 核心代码变更

1. `server/services/mobileV1OpsService.js`：新增 `transactionUnavailableError()`；`withPgTransaction(db, fn)` 当没有 `connect()` 或客户端缺少 `query/release` 时抛 `DB_TRANSACTION_REQUIRED`；`submitHazard`、`assignHazard`、`rectifyHazard`、`reviewHazard` 全部移除业务表单独写入降级路径，业务 UPDATE/INSERT 与 Outbox 入队必须在真实事务中原子提交；重复提交 23505 回滚后查询已有 `client_request_id` 返回 `idempotent:true`。
2. `deploy/fix04/dba-readonly-extract.sql`：catalog 段保持只读；账本盘点、表状态、PRECHECK、ROW_COUNT 使用 DO/EXECUTE 动态 SQL，逐表捕获 `EXCEPTION WHEN OTHERS`，输出 `MISSING / EXISTS_EMPTY / EXISTS_NONEMPTY / QUERY_FAILED` 及 SQLSTATE，不因缺表或无权限中断整个只读盘点；无生产 DDL/DML。
3. `server/package.json` / `package-lock.json`：`zod` 移入 dependencies；`server/db/audit/t3-schema-compat-audit.json` 随新测试文件和行号变化刷新。
4. 新增 `server/__tests__/fix05-mobile-outbox-fail-closed.unit.test.js`（无事务能力 fail-closed、Outbox 失败回滚、重复提交幂等）。
5. 更新 `server/__tests__/sprint07-fix05-miniprogram-contract-audit.unit.test.js` 的 fake DB 以符合必须事务契约。
