# HSE-MINIPROGRAM-RELEASE-01 交付索引

## 基线与分支

- 代码基线（FIX02）：`0107203b96ad2d610e3111429bb763d93af38d30`
- FIX03 代码分支：`integration/hse-preproduction-fix03-candidate`
- FIX03 代码提交：`fd4f91a9f4d7a844b98090585a81992b0d0c157e`
- FIX03 Tree：`f5357a461728828c42b8225f9596330ddb1234a7`
- FIX03 Parent：`0107203b96ad2d610e3111429bb763d93af38d30`
- 文档分支：`docs/hse-preproduction-fix03`（基于执行时远端 main `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80`）
- 原始 D 盘小程序：`D:\WeChatProjects\miniprogram-1` 未修改。

## 变更文件（代码提交）

1. `server/services/mobileV1OpsService.js`：隐患 canonical 状态→小程序展示状态映射、`canonicalStatus`、closedAt/overdue/rejectCount、列表状态筛选兼容、导出 mapper。
2. `server/__tests__/fix03-mobile-hazard-status-mapping.unit.test.js`：新增 9 项回归测试。
3. `server/scripts/fix03-miniprogram-release-e2e.cjs`：真实 Express+PG 小程序发布 E2E（35 项）。
4. `server/__tests__/personnel-insurance.unit.test.js`：日期敏感测试改为相对当前业务日动态 fixture。
5. `server/db/audit/t3-schema-compat-audit.json`：重生成 T3 兼容审计快照。

## 最终状态

- 小程序：`EXTERNAL_BLOCKED`（真实微信授权/编译/真机未执行）
- 双数据底座：`IMPLEMENTED_BUT_NOT_PRODUCTION_VERIFIED`
- 生产准入：`EXTERNAL_APPROVAL_REQUIRED`
- 交付状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`

## 文档清单

- `WP-A-MINIPROGRAM-INVENTORY.md`、`WP-A-PAGE-API-MATRIX.csv`
- `WP-B-WECHAT-LOGIN-AND-BINDING.md`
- `WP-C-MINIPROGRAM-TO-POSTGRES.md`
- `WP-D-MINIPROGRAM-API-COMPATIBILITY.md`、`WP-D-MINIPROGRAM-ADAPTATION-REPORT.md`、`WP-D-OUTBOX-AND-FEISHU-SYNC.md`
- `WP-E-PC-MINIPROGRAM-INTEROP.md`
- `WP-F-COMPILE-AND-RUNTIME-ACCEPTANCE.md`
- `WP-G-LEGACY-ENTRY-AND-MIGRATION-PLAN.md`
- `WP-H-EVIDENCE-DEFECTS-AND-STATUS.md`、`WP-H-DEFECTS.csv`
- `BLOCKERS-AND-ROLLBACK.md`、`TEST-RESULTS-AND-EXIT-CODES.md`

原始日志、报告 JSON、静态扫描结果随证据包 `logs/`、`evidence/` 目录提交；校验清单为 `SHA256SUMS`、`FILE_SIZES`、`REMOTE_VERIFY.json`。
