# WP-C 通信、权限与异常恢复验证矩阵

| 能力/页面 | 实际请求路径 | Express 入口/服务 | PG 落库证据 | 身份/权限控制 | 恢复/异常行为 | 完成度 |
|---|---|---|---|---|---|---|
| 登录/绑定 pages/login | `/api/wechat-auth/login|bind|refresh` | `routes/wechatAuth.js` + `wechatBindingService` | `wechat_user_bindings`、`users`、`employee`、`login_attempts`；E2E 绑定一致 | 服务端校验员工密码、员工状态、绑定一致性；OpenID 不直接授权 | 错密码 401、停用 403、身份不一致 409、未绑定 token 拒绝；401 单飞刷新 | IMPLEMENTED_AND_TESTED（mock 微信；真实微信 EXTERNAL_BLOCKED） |
| 我的 pages/me | `GET /api/mobile/v1/me` | `mobileV1Profile` | 只读身份/权限来源 users/employee/roles | 角色、permissions、menus 服务端下发，不信客户端 | 无 token 401；401 刷新失败清会话跳登录 | IMPLEMENTED_AND_TESTED |
| 隐患上报 pages/hazard/form | `POST /api/mobile/v1/hazard/submit` | `mobileV1OpsService.submitHazard` | hazards+versions+outbox+audit 同事务；E2E 验证 | 伪造 role/user_id 被忽略；绑定员工 actor | `client_request_id` 幂等；DB 不可用 503 不假成功 | IMPLEMENTED_AND_TESTED |
| 隐患列表/详情/待办 pages/hazard/{list,detail,todos} | `GET hazard/list|detail|todos` | `mobileV1OpsService` | hazards/versions；列表筛选 canonical 状态 | 数据范围/角色由服务端鉴权 | 状态统一映射；网络超时由请求层分类提示 | IMPLEMENTED_AND_TESTED |
| 隐患指派/整改/复核 pages/hazard/{assign,rectify,review} | `POST hazardous assign|rectify|review` | `mobileV1OpsService` | 每次状态变更版本递增+outbox+audit；E2E 验证 | 普通员工 assign/review 403；管理员/指派人限制 | 重复操作按业务状态拒绝；DB 失败事务回滚 | IMPLEMENTED_AND_TESTED |
| 巡查 pages/check,confirm,records,detail,stat | `patrol/meta|submit|records|attach`、`summary|inbox|dispatched` | `mobileV1OpsService` | grid_inspection_records、biz_attachments；E2E 提交落库+照片关联 | 服务端 actor；查询按数据范围 | 提交幂等/失败无假成功；detail 仅列表字段验证 | 提交/列表 IMPLEMENTED_AND_TESTED；detail/attach 部分 NOT_TESTED |
| 附件 | `POST attachments`、`GET attachments/:id/url`、`legacy/:token/url` | `mobileV1Attachments` | biz_attachments 元数据；E2E 验证 | 服务端上传人绑定；授权 URL 仅本地 | 未知 legacy token 404；附件大小/MIME 校验 | IMPLEMENTED_AND_TESTED（本地 mock 存储） |
| 密码 pages/password | `POST /api/mobile/v1/account/password` | `mobileV1OpsService.changePassword` | 页面真实调用；写 users 密码哈希未做 E2E | 需已登录绑定会话 | 401 刷新；错误提示由页面处理 | IMPLEMENTED_NOT_TESTED（页面+路由存在，无本轮写 E2E） |
| 任务办理 pages/rectify | `POST /assign|/assign/complete|/patrol/attach` | `mobileV1OpsService` | 页面真实调用；assign/complete 未做独立 E2E | 服务端角色/指派人校验 | 失败重试提示 | IMPLEMENTED_NOT_TESTED（任务完成链路） |
| 培训首页/列表/待办/汇总/乡镇/管理 | `POST /api/mobile/v1/training/list|todos|summary` | `mobileV1OpsService` | 页面真实调用；E2E 200 返回 | 服务端权限与范围 | 401 刷新/失败提示 | API smoke IMPLEMENTED_AND_TESTED；页面真机 EXTERNAL_BLOCKED |
| 培训提交/详情/审核/到岗/检查 | `POST /training/detail|submit|review|onboard/candidates|onboard/submit|inspect/candidates` | `mobileV1OpsService` | 页面真实调用；写 PG/outbox 未做 E2E | 服务端角色/审核权限 | 表单校验+请求层恢复，未真机验证 | IMPLEMENTED_NOT_TESTED |
| 人员/组织 pages/person | `GET roster|/org/subordinates` | `mobileV1OpsService` | 只读员工/组织表；E2E 200 | 服务端组织数据范围 | 401 刷新 | API smoke PASS；页面真机 EXTERNAL_BLOCKED |

恢复机制代码证据：`utils/request.ts` 统一超时、网络错误分类、401 单飞 refresh 重试一次、写请求并发去重、会话清理；应用配置默认 local，production 需显式开关。本轮 E2E 验证重复提交幂等、断库 fail-closed、未绑定/停用/身份不一致拒绝；真实弱网/断网/登录失效真机恢复为 `EXTERNAL_BLOCKED`（未授权真机环境）。
