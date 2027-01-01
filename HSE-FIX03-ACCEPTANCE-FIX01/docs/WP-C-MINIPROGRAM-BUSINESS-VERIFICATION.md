# WP-C 小程序真实业务链路验证报告

## 1. 结论

在 FIX03 已有候选小程序基础上复核，未改 D 盘原始项目；本地真实 Express + 隔离 PostgreSQL 17 重新运行安全加固后的 E2E：**36/36 PASS，exit 0**，并完成运行级清理（所有本轮表残留 0）。真实微信开发者工具编译/登录/真机仍因外部授权缺失标记 `EXTERNAL_BLOCKED`，不把静态检查或本地 API 测试等同于页面真机可用。

## 2. 页面/API 实际对应与 Mock 核查

- 完整 30 页矩阵见 `WP-C-PAGE-API-MATRIX.csv`；通信与恢复详表见 `WP-C-TRAFFIC-AND-RECOVERY-MATRIX.md`。
- 静态扫描（`evidence/fix01-miniprogram-static-inventory.json`）：144 个小程序文件、47 条 `/api/` 端点字面量；未发现直接写飞书、直连 PostgreSQL、硬编码 AppSecret/Token；`wx.request` 仅集中在 `utils/request.ts`，`wx.uploadFile` 在统一附件封装。
- `utils/config.ts` 默认 local `http://127.0.0.1:3000`；生产域名 `njbkxxhpt.cn` 仅在显式 production 且运行时 release 的受控路径启用，默认不误连生产。扫描命中的 external URL 仅 sitemap 文档链接、配置注释与 production 常量。
- 页面实际调用 Express 的源码位置已核对：密码页 `pages/password/password.ts:58` 调 `/api/mobile/v1/account/password`；任务办理 `pages/rectify/rectify.ts:69,74,100,129` 调 `/assign/complete`、`/patrol/attach`、`/org/subordinates`、`/assign`；培训 8 页分别调 `/training/{summary,todos,detail,submit,onboard/candidates,onboard/submit,list,review,inspect/candidates}`，均为真实 HTTP API，无页面内硬编码假数据或跳过 Express。
- 过渡封装 `utils/api.ts` 和 `utils/request.ts` 旧路径映射仍是 P2 收口项；页面已统一走 `/api/mobile/v1/*` 与 `/api/wechat-auth/*`。

## 3. 本地 E2E 真实落库范围（真实 Express+PG，无 Mock DB）

报告 `evidence/fix01-miniprogram-release-e2e-report.json`，日志 `logs/fix01-miniprogram-release-e2e.log`：

1. 未绑定微信登录返回 bindTicket；错密码 401 无绑定；正确绑定后 `wechat_user_bindings.employee_id` 与 `users.employee_id` 一致；已绑定登录成功；`/me` 返回服务端身份与权限；无 token 401；未绑定密码 token 被 `WECHAT_BINDING_REQUIRED` 拒绝；停用 403；身份不一致 409。
2. 客户端伪造 `role/user_id/employee_id` 被忽略，正式隐患 actor 为真实绑定员工；PG 写入 `hazards`、`hazard_versions`、`outbox`、`sys_operation_log` 同事务；重复 `client_request_id` 幂等不新增版本/Outbox。
3. 隐患指派→整改→复核通过：版本 `1.0→1.3`；Outbox 4 条不同 `sync_revision`；审计 4 个动作；普通员工指派/复核 403。
4. 附件上传 201、`biz_attachments` 元数据与上传人、授权 URL 仅本地、legacy token 映射 200、未知 token 404。
5. 巡查提交落 `grid_inspection_records`（关联照片 attachmentId）；`patrol/meta|records`、`summary`、`inbox`、`dispatched`、`roster`、`org/subordinates`、`training/list|todos|summary` 全部 200。
6. `hazard/ai-fill` 明确返回 503 `AI_PROVIDER_NOT_CONFIGURED`，不伪造 AI 结果。
7. 第二个 Express 故意 DB 端口失败：业务提交 503、`createdRows=0`、无假成功。
8. 最终对账 hazard=2、outbox=9、versions=11、attachments=1；清理后本轮全部表残留 0。

## 4. 未真实落库/仅部分验证项

- 培训写操作（submit/review/onboard/inspect）：页面代码存在且调用真实 Express 端点，本轮 E2E 仅验证 training list/todos/summary 200；submit/review/onboard/submit/inspect 未做真实落库 E2E，标记 `IMPLEMENTED_NOT_TESTED`（Jest/代码层覆盖，不得写成已端到端可用）。
- 密码修改、任务办理 assign/complete：页面真实调 Express，本轮 E2E 验证 assign 仅隐患指派路径；account/password、assign/complete 独立写链路未新增 E2E，标记 `IMPLEMENTED_NOT_TESTED`。
- `home`、`done`、`noperm` 等展示/提示页无独立业务写接口；不把模板存在当业务已验证。
- 真实微信 AppID 登录、开发者工具编译、真机弱网体验未执行（EXTERNAL_BLOCKED）。
