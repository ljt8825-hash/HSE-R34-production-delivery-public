# WP-F 测试治理、缺陷清单与准入判断

## 1. 测试结果摘要（详见 TEST-RESULTS-AND-EXITS.md）

- 全量 Jest：174 suites / 2834 tests 全 PASS，exit 0。
- 小程序发布 E2E（真实 Express + 本地隔离 PG17）：36/36 PASS，exit 0，清理后残留 0。
- Worker HTTP Mock E2E：16/16 PASS，exit 0（仅本地 HTTP Mock，非真实飞书）。
- 结构指纹破坏性测试：8/8 PASS，exit 0，每个 case 拒绝且 status 未改变对象/数据。
- 测试数据库安全拒绝 + 中断清理恢复：allPass=true，exit 0。
- 新增安全单测+状态映射回归：2 suites / 24 tests PASS。
- 迁移 `--status` 只读：`readOnly=true`、`transactionReadOnlySetting=on`、结构指纹一致，exit 0。
- 小程序 `tsc --noEmit`：项目源码 0 错、vendored 微信类型 1 条错误 exit 2（如实保留，未用假通过）。
- 真实微信/真实飞书/Vben PC UI：NOT_RUN / EXTERNAL_BLOCKED。

## 2. P0/P1/P2 缺陷清单

| ID | 级别 | 状态 | 描述 | 修复/证据 |
|---|---|---|---|---|
| FIX01-D-001 | P0 | FIXED | E2E 仅凭 localhost+test 前缀认定测试库；无真实实例身份、可误连远程/隧道/生产；固定 ID 预删除 | 新增 `lib/fix03-test-safety.cjs` 严格白名单+PG身份校验+唯一 run 命名空间+精确清理；E2E 36/36 PASS，拒绝/中断测试全 PASS |
| FIX01-D-002 | P0 | FIXED | 原结构指纹用交集算法，历史独有结构被静默排除；nullable 未比较；唯一索引可被普通索引归一化掩盖 | 新 `schema-fingerprint-engine.cjs` 完整结构与 strict compare；8 项破坏性测试全 PASS；旧库额外表 `hse_material_price` 被准确拒绝 |
| FIX01-D-003 | P1 | FIXED | `--status` 未强制只读事务且只对部分状态做 legacy 预检 | `getStatus` 包裹 `BEGIN TRANSACTION READ ONLY` + 验证 `transaction_read_only=on`，始终返回完整 structuralCheck |
| FIX01-D-004 | P1 | FIXED | 测试清理脚本误用不存在的 `grid_inspection_records.description` 列，中断清理失败 | 改为仅按本轮捕获 ID 删除；中断清理恢复测试 residual=0 |
| FIX01-D-005 | P1 | FIXED | 旧测试历史附件 token `fld_synth_fix03_001` 在重复运行/旧数据存在时冲突 | 改为每轮随机 token，E2E 36/36 PASS |
| FIX01-D-006 | P1 | EXTERNAL_BLOCKED | 真实微信 AppID/Secret/测试账号/开发者工具登录态缺失 | 见 WP-E；未伪造编译/真机通过 |
| FIX01-D-007 | P1 | EXTERNAL_BLOCKED | 真实飞书测试租户/多维表格/API 权限缺失 | 仅本地 Mock 16/16；不得表述为真实飞书联调 |
| FIX01-D-008 | P1 | OPEN（上线前） | 培训写操作、密码修改、任务完成链路未做本轮真实 PG E2E；巡检/培训/任务 PC 跨端未 E2E | 见 WP-C/WP-D；后续候选补齐 |
| FIX01-D-009 | P2 | OPEN | `utils/api.ts` 过渡封装与旧路径映射未完全收口至 `api/client.ts` | 后续统一封装时清理 |
| FIX01-D-010 | P2 | OPEN | `hazard/ai-fill` 未配置外部 AI 提供方返回 503 | 明确未配置不伪造，按需配置 |
| FIX01-D-011 | P2 | OPEN | 未运行 Vben PC 构建/UI 自动化；小程序 vendored typings 1 条类型错误 | 发布前补测/升级 typing |

## 3. 准入判断

- **内部试用：`EXTERNAL_BLOCKED` / `NOT_READY`**。本地真实 Express+PG 主链路和清理安全已通过，但缺少真实微信端和真实飞书测试环境证据，不能判定具备内部试用条件。
- **正式生产：`PRODUCTION_NOT_READY` / `EXTERNAL_APPROVAL_REQUIRED`**。未做生产库只读结构审计、备份恢复、权限收口、历史真实数据迁移、切流和回滚审批；本地通过不等于生产 READY。
- **本轮交付最终状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**。不自行宣布小程序可正式使用，不自行宣布生产 READY。

## 4. 后续不再需要项目所有者逐项参与的事项

测试数据库身份/白名单/清理加固、完整结构指纹与破坏性测试、本地隔离 PG 的 E2E/Worker Mock/全量 Jest/审计更新、缺陷修复与证据整理可由执行方独立完成；项目所有者仅需提供 WP-E 外部授权资源并在生产变更审批节点决策。
