# Sprint-10 测试结果汇总

候选 HEAD：`32f581b8ad9e33f25ba941eea20cefd477b3868c`

## 1. 全量 Jest（最终候选）

- 命令：`cd server && npx jest --runInBand`
- 结果：**165 suites passed / 165 total；2766 tests passed / 2766 total；0 failed；172.668s；exit 0**
- 日志：`evidence/logs/jest-full-sprint10.log`
- 类型：Mock/静态单元与契约测试，不使用真实 PostgreSQL、真实飞书/COS/微信。

## 2. 定向测试（保留失败前日志）

- 首轮合并后定向（5 套件）：66 passed / 2 failed；失败为新增 SQL 导致 T3 审计 JSON 未重新生成（`evidence/logs/jest-sprint10-targeted-post-merge.log`）。
- 重生成审计后 22/22 PASS（`evidence/logs/jest-sprint10-schema-audit-rerun.log`）。
- 合并 FIXUP03 后首轮定向（4 套件）：39 passed / 2 failed；失败为新增测试文件导致 T3 审计 JSON 的 `scannedJsFiles` 少 1（`evidence/logs/jest-sprint10-post-fixup03-targeted-failed.log`）。
- 重生成审计后复跑：**4 suites / 41 tests PASS**（`evidence/logs/jest-sprint10-post-fixup03-targeted-rerun.log`）。
- 最终 `fix08-wp-g-fixes`、`fixup03-void-activity-cli-security`、`fixup01-activity-void-audit`、`r04-t3-schema-compat-audit` 均通过。

## 3. 真实 Express + 隔离 PostgreSQL 17 E2E

环境见 `evidence/DATABASE-AND-E2E-EVIDENCE.md`；请求/服务日志见 `evidence/logs/express-sprint10-e2e.out.log` 与 `.err.log`（JWT/测试口令已脱敏）。

- 登录 admin（employee 1）与 hse_manager（employee 2）成功。
- 隐患：`POST /api/hazards`（id=1）→ rectify → submit-review → review(pass) → close 全部 code=0；DB 终态 `closed/pass/reviewer_id=2`；hazard_versions=8；隐患审计 5 条。
- 三违：`GET /api/violations` 成功；`POST /api/violations`（checkSource=company）成功 id=1。
- 事故：`GET /api/accidents` 成功；`POST /api/accidents` 成功 id=1 / `SG-2026-001`；`POST /api/accidents/1/investigations` 成功 id=1。
- 权限：hse_manager `GET /api/core/users` → 403；`GET /api/hazards` → 200；未绑定微信 `GET /api/mobile/v1/todos` → 401 `WECHAT_BINDING_REQUIRED`。
- `sys_operation_log` 共 11 条。

## 4. 本机隔离备份恢复

- `pg_dump -Fc` exit 0；1,052,699 bytes；SHA256 `b4cdf2f883f27ec14df8bfc2b18e76b17ba5238d2701547e294d2ac22a552ebc`。
- `createdb` + `pg_restore --no-owner --exit-on-error` exit 0。
- 源库/恢复库一致：表 166、列 3035、migrations 7、hazards 1、hazard_versions 8、violation_records 1、accidents 1、accident_investigations 1、sys_operation_log 11、users 3。

## 5. 外部真实环境

飞书、COS、微信：`EXTERNAL_BLOCKED`，未执行真实请求；Mock PASS 不记为真实环境 PASS。生产只读盘点、生产备份恢复：`NOT_VERIFIED`。