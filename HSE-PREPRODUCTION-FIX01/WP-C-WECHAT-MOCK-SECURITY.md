# WP-C：加强微信 Mock 登录安全

## 结论

**PASS。** `server/services/wechatBindingService.js` 不再使用“只要不是 production 就允许 Mock”的判断，改为显式环境白名单，缺失/未知环境一律拒绝；真实微信登录路径未改动。

## 实现规则

- 导出 `WECHAT_MOCK_ALLOWED_NODE_ENVS = ['local', 'test', 'preproduction']`。
- `isWechatMockLoginAllowed(env)`：
  - `NODE_ENV=production`：永远拒绝；
  - `NODE_ENV` 缺失/未知/不符合白名单：拒绝；
  - `local` / `test`：还必须 `WECHAT_MOCK_LOGIN_ENABLED === 'true'` 明确开启；
  - `preproduction`：还必须同时具备隔离标识 `preproduction-isolated` 与独立测试配置 `preproduction-test-only`，且 `WECHAT_MOCK_LOGIN_ENABLED === 'true'`。
- 真实微信 `code2Session` 路径不变；未授权真实 AppID/Secret 的联调仍为外部待授权，不在本轮宣称通过。

## 测试证据

- 新增 `server/__tests__/fix01-wechat-mock-security.unit.test.js`：7 tests PASS，覆盖 production+Mock 拒绝、NODE_ENV 缺失+Mock 拒绝、未知环境+Mock 拒绝、test+Mock 允许、preproduction 须隔离标识与独立测试配置、真实路径不误判等。
- 原始日志：`evidence/logs/wp-c-wechat-mock-test.log`。
- 本地隔离 API 预演以 `NODE_ENV=preproduction` + 隔离标识 + 独立测试配置运行，模拟微信登录绑定成功；未连接生产。
