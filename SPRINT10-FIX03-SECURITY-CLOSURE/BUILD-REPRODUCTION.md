# HSE-Sprint-10-FIX03 干净构建复现说明

- 脚本：`scripts/build-vben-candidate.ps1`
- 受控环境模板：`deploy/vben-env/base.env`、`development.env`、`production.env`、`analyze.env`（仅非秘密 `VITE_*` 配置）
- 构建方式：`git archive` 导出候选源码到干净工作目录，不依赖个人工作区 `.env*`；注入模板为非秘密配置；`CI=true` 下执行 `pnpm install --offline --frozen-lockfile --store-dir C:\pnpm-store-copy --package-import-method=hardlink` 与 `pnpm --filter @vben/web-antd build`。
- 构建后校验：
  - `dist/_app.config.js` 存在且匹配 `"VITE_GLOB_API_URL": "/api"`；
  - `dist/index.html` 引用 `/jse/` 与 `/css/` 静态资源；
  - 生成本地 `dist.zip` 与 `build-result.json`。

## 复现命令

```powershell
& 'E:\hse-sprint10-fix03\scripts\build-vben-candidate.ps1' `
  -Ref '813c6c34fb8f8b81dc85fa0d8d1e23e52c73a3ba' `
  -WorkDir 'C:\hse-fix03-vben-clean' `
  -StoreDir 'C:\pnpm-store-copy' `
  -OutputDir 'F:\hse-sprint10\delivery\SPRINT10-FIX03\evidence\build-repro'
```

## 本次构建记录

- 构建源码 ref：`8c225ced6070721af4ca475f1758e254a3e12003`（最终 HEAD `813c6c34...` 的唯一后续提交只更新 `server/db/audit/t3-schema-compat-audit.json`，不属于 `安全看板vben` 前端源码；因此 Vben 构建输入与最终 HEAD 等价）
- 日志：`evidence/vben-clean-build-final.log`
- 结果 JSON：`evidence/build-final/build-result.json`
  - `appConfig`：`window._VBEN_ADMIN_PRO_APP_CONF_={"VITE_GLOB_API_URL":"/api"};Object.freeze(...);Object.defineProperty(...)`
  - `indexHtmlBytes`：3036
  - `distZipBytes`：3,947,482
  - `distZipSha256`：`5782168cb57ccaa029424838d7e55d87625dac4b03c2023d804eeb7494a7e8c0`
- 源码归档：`evidence/build-final/candidate-vben-source.zip`（19,878,765 bytes）
- 产物归档：`evidence/build-final/dist.zip`（3,947,482 bytes，SHA256 同上）
- 验证：冻结锁文件离线安装成功，生产模式构建退出码 0，`index.html` 引用 `/jse/index-index-*.js`、`/js/*`、`/css/*`，`build-result.json` 校验通过。

## 秘密管理

- 仓库内环境模板不含密码、JWT 密钥、数据库连接凭据或第三方 token。
- 生产构建/运行所需秘密必须由受控注入机制提供，不得提交仓库、不得写入构建产物 `_app.config.js`。
- 本次构建日志与结果 JSON 仅记录非秘密配置与哈希，不含秘密值。