# SPRINT09-MINIPROGRAM-ASSESSMENT

- 结论：D 盘现有项目**可复用但尚未接入统一 Express v1**；真实微信环境验证 **NOT_RUN**；未覆盖 D 盘任何文件。

## 1. D 盘现有项目只读盘点

| 项 | 实测 |
|---|---|
| 路径 | `D:\WeChatProjects\miniprogram-1` |
| 文件总数 | 157 |
| 技术栈 | 原生微信小程序 + TypeScript（`.ts` 页面/工具），`project.config.json`、`tsconfig.json`、`package.json` |
| 页面清单 | `app.json` 注册 30 页：home/check/records/me/login/password/detail/stat/vio/person/confirm/rectify/done/noperm，以及 hazard 7 页、training 8 页 |
| 完成度 | 已具备巡查、隐患登记/分派/整改/复查、培训、三违、人员、统计等完整页面骨架与业务逻辑 |
| API 前缀 | 实测源码大量调用旧路径 `/api/mobile/patrol/*`、`/api/mobile/hazard/*`、`/api/mobile/summary`、`/api/mobile/inbox` 等 |
| 登录认证 | 源码含 login/session 逻辑（旧接口） |
| 角色/权限 | 页面层有 noperm、scope=all 等处理；最终权限应由服务端校验 |
| 文件上传 | 源码含巡查/整改附件上传逻辑（旧 `/api/mobile/patrol/attach` 等） |
| 运行方式 | 微信开发者工具导入 `D:\WeChatProjects\miniprogram-1` |
| 版本/未提交修改 | 非 Git 仓库或未发现 `.git`；本轮只读，未修改 |

## 2. 仓库内现有候选小程序

- `miniprogram/` 已有 160 文件、`app.json` 同为 30 页，与 D 盘页面清单对应。
- `miniprogram/api/client.ts` 已实现统一安全入口：只允许 `/api/mobile/v1/*`，显式拒绝旧 Worker `/api/mobile/*`、绝对 URL 与路径穿越；通过 `utils/config.ts` 构造地址，附件走 `/api/mobile/v1/attachments`。
- `api/mobileV1.ts` 为类型化业务封装；页面已按 v1 路径调用。

## 3. 接入结论与缺口

1. **不应从零开发**：D 盘项目已有完整页面与交互，仓库候选版本已完成 v1 路径适配，可作为接入基线。
2. **禁止覆盖 D 盘**：后续应以独立副本或版本分支方式迁移，保留原始项目。
3. 真实登录、待办、巡查、隐患登记、整改反馈、附件上传、权限拒绝、退出登录均因缺少微信开发者工具/真实微信环境而 **NOT_RUN**。
4. 后端 `GET /api/mobile/v1/todos` 当前在隔离库 503（缺 `users.employee_id`），即使前端接入也无法完整验证待办。
5. 生产 API 地址未切换，客户端未保存服务端秘密；开发/测试/生产地址需按环境配置分离并在下轮验证。

## 4. 建议

- 下轮在具备微信开发者工具的环境导入仓库 `miniprogram` 候选（不覆盖 D 盘），配置本地隔离后端与测试账号，完成 8 项最小联调；若仍无环境，维持 `NOT_RUN`。