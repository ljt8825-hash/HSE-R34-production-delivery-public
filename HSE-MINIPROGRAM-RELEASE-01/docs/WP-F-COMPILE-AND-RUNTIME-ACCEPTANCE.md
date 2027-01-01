# WP-F 小程序编译、运行和体验验收报告

## 1. 结论

**真实微信开发者工具编译与真机体验为 `EXTERNAL_BLOCKED`，未完成。** 不将静态检查、TypeScript 检查或本地 API E2E 冒充真实编译/真机验收。

## 2. 已完成的静态与运行前检查

| 项目 | 结果 | 证据 |
|---|---|---|
| 30 个页面文件完整性 | PASS | `WP-A-PAGE-API-MATRIX.csv`、`evidence/miniprogram-static-inventory.json` |
| 环境隔离与防误连生产 | PASS（Jest 7 suites/81 tests） | `logs/jest-mp-baseline.log` |
| lint/语法/TS 项目源码 | 项目自身 TS 0 错误；`tsc --noEmit` exit 2 仅 vendored `typings/types/wx/lib.wx.app.d.ts(265,57)` TS2344 | `logs/miniprogram-tsc.log` |
| 本地 Express + PG 业务 API 运行 | PASS（35/35） | `logs/fix03-miniprogram-release-e2e.log` |
| 微信开发者工具 CLI 存在性 | 存在 `C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat` | 仅检测存在，未用未授权 AppID 执行编译 |
| 基础库/项目配置 | `project.config.json` libVersion `2.32.3`，默认环境 local，productionEnabled=false | 源码审阅 |

## 3. 未执行项（EXTERNAL_BLOCKED）

- 使用合法获授权 AppID 的微信开发者工具真实编译（无授权测试账号与登录态，未运行可能弹窗/登录的 CLI）。
- 开发版/体验版真机运行：页面路由逐页打开、微信登录与员工绑定、表单校验、列表/详情、图片/附件上传预览、弱网/断网/超时/重复点击、无权限/登录失效提示与恢复。
- 真机网络域名白名单/HTTPS 调试配置验证。

## 4. 所需资源与用途

1. 授权使用的 AppID 与仅存服务端环境变量的 AppSecret；
2. 测试员工账号（非生产真实账号）与测试微信号；
3. 微信开发者工具已登录并允许 CLI/HTTP 服务端口，提供版本号与编译日志保存路径；
4. 内部测试域名及 HTTPS 证书（真机请求与 uploadFile 合法域名）；
5. 授权后可另跑：`cli auto --project <独立副本> --auto-port ...` 编译日志、截图与逐页体验清单。

在上述资源到位前，小程序状态只能为 `EXTERNAL_BLOCKED` / 不具备真实内部试用准入。
