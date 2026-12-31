# WP-B：修复小程序生产域名默认配置

## 结论

**PASS。** 候选小程序 `miniprogram-preproduction-02/miniprogram/utils/config.ts` 已移除硬编码生产域名，改为环境隔离、缺失即 fail-closed、仅 release 运行时可显式注入生产配置的模型。

## 变更文件

- `miniprogram-preproduction-02/miniprogram/utils/config.ts`
- `miniprogram-preproduction-02/miniprogram/utils/request.ts`
- `miniprogram-preproduction-02/miniprogram/pages/me/me.ts`
- `miniprogram-preproduction-02/miniprogram/pages/login/login.ts`
- `miniprogram-preproduction-02/miniprogram/pages/login/login.wxml`

原有 30 个页面、组件和业务逻辑保留；未修改 `D:\WeChatProjects\miniprogram-1` 原始项目。

## 配置安全设计

| 环境 | 默认 API 地址 | 约束 |
|---|---|---|
| `local`（默认） | `http://127.0.0.1:3100` | 仅允许回环/RFC1918 私网地址；默认不指向生产 |
| `preproduction` | `http://127.0.0.1:3101` | 仅允许回环/RFC1918 私网地址；隔离预演 |
| `production` | 无默认地址 | 必须通过 `__HSE_MP_BUILD_CONFIG__` 显式发布注入、`productionEnabled=true`、HTTPS、公网主机、拒绝非标准端口；仅 `envVersion=release` 运行时允许 production |
| 缺失/未知环境 | 拒绝 | fail-closed，不回退到生产地址 |

- `develop` / `trial` 运行时即使构建配置注入 production 也抛出错误。
- `request.ts` 通过 `buildApiUrl` / `assertDownloadUrlAllowed` 统一构造与校验请求和下载地址，不再直接字符串拼接 `API_BASE`。
- 候选小程序源码（排除 typings）扫描无生产域名；仅配置注释中出现占位 `https://...`。

## 测试证据

- 新增 `server/__tests__/fix01-miniprogram-config.unit.test.js`，5 tests PASS：本地使用本地地址；预演使用隔离地址；未配置地址拒绝运行；测试配置不出现生产域名；普通开发构建不能自动加载生产配置。
- 原始日志：`evidence/logs/wp-b-miniprogram-config-test.log`。
- 小程序 TS 语法与适配静态检查：`evidence/logs/wp-e-miniprogram-static-check.log`（10/10 PASS，43 个 TS 文件 0 语法错误）。
- 本轮未向生产域名发起任何请求；不包含任何真实 AppID/Secret。
