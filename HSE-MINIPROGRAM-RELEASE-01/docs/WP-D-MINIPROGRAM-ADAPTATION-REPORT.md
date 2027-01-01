# WP-D 小程序适配实施报告（FIX03）

## 1. 基线选择

- 原始项目 `D:\WeChatProjects\miniprogram-1` 保持只读，未覆盖/移动/修改。
- FIX02 仓库内 `miniprogram/` 已具备统一 v1 请求封装、环境隔离、禁止旧 `/api/mobile/*` 与 v1 附件实现，本轮以该源码为候选成果复核，无需从零重写。
- 代码侧本轮新增/修改集中在服务端状态映射修复、E2E 脚本、回归测试、日期敏感测试与 T3 审计快照；未大改小程序 UI/业务流程。

## 2. 已具备的适配能力

- `api/client.ts`：仅允许 `/api/mobile/v1/*`，拒绝旧 Worker 路径、绝对 URL、路径穿越；统一包络 `buildApiResult`；POST 幂等键注入；附件上传 `POST /api/mobile/v1/attachments`。
- `utils/request.ts`：Bearer Token、401 单飞刷新最多重试一次、并发写去重、超时分类、会话一致性保护。
- `api/mobileV1.ts`：`wx.login` → `/api/wechat-auth/login`；未绑定返回 bindTicket → 员工账号密码 `/api/wechat-auth/bind`；refresh/unbind；`/me` 非破坏性合并服务端权限。
- `utils/config.ts`：local/test/production 三环境隔离；production 需显式 `productionEnabled=true` + 白名单主机 + HTTPS + release 运行时，否则 fail-closed。
- 附件：`/attachments` 上传、`/attachments/:id/url` 授权下载、`/attachments/legacy/:token/url` 历史 token 映射；未知历史 token 返回 404。

## 3. 验证与缺口

- 已用模拟微信登录（`WX_MINIPROGRAM_APPID=wx_local_fix03_mock`、`WECHAT_MOCK_LOGIN_ENABLED=true`）完成接口与权限测试 35/35 PASS。
- 真实微信 AppID/Secret/测试账号/真机编译体验为 `EXTERNAL_BLOCKED`；不得把模拟登录写成真实微信联调。
- 页面级培训/密码/任务办理 E2E、过渡封装收口列为 P2 后续项。
