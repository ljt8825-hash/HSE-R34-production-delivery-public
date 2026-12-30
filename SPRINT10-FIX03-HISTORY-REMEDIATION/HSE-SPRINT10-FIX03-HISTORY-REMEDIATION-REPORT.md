# HSE-SPRINT10-FIX03 公开证据仓库 Git 历史清理与独立核验报告

生成日期：2026-12-30（UTC+8）

## 1. 授权范围与仓库基线

- 授权仓库：`ljt8825-hash/HSE-R34-production-delivery-public`（公开证据仓库）
- 未修改 `ljt8825-hash/HSE` 业务源码仓库、HSE main、PR #7、生产服务、生产数据库、飞书权限或 D 盘微信小程序。
- 仓库可见性：public；默认分支：main
- 清理目标：旧泄露提交 `e28b591ef2f0dddd97ba7dca6814d260de306f4c` 中的目录 `SPRINT10-FIX03`
- 必须保留：`SPRINT10-FIX03-SECURITY-CLOSURE` 全部 107 个文件及提交内容
- 改写前可见引用盘点：
  - 分支：仅 `refs/heads/main` = `f4ac2757be329a5e5c5d6f33323a8cc4697f66db`
  - 标签：无
  - PR：0；Release：0；Fork：0；Actions Cache：0；Actions Artifact：0；Pages：未启用
- 初始 HEAD 与预期 `f4ac2757be329a5e5c5d6f33323a8cc4697f66db` 一致；强制推送前再次读取并由 `--force-with-lease=refs/heads/main:<expected>` 保护。

## 2. 私有完整 Mirror 备份

- 备份位置：本机私有、非公开目录 `F:\hse-sprint10\private-backups`（未上传公开仓库，未包含在公开交付 ZIP 中）
- 备份形式：完整 bare mirror clone + all-refs git bundle
- 备份时间：`2026-12-30T08:32:05.2576100+08:00`
- 备份 HEAD：`f4ac2757be329a5e5c5d6f33323a8cc4697f66db`
- 备份 refs：`refs/heads/main` 仅此一条
- 备份提交数：38
- 备份 bundle 大小：259,630,298 bytes
- 备份 bundle SHA256：`676616d9658608f2fe95772042869c42307ebbda7c54dbdf4c8c26c578a778a2`
- 详见 `PRIVATE-BACKUP-RECORD.json`（不包含备份内容与秘密值）

## 3. Git 历史改写

- 工具：`git-filter-repo 2.47.0`（通过隔离路径 `F:\hse-sprint10\tools\git-filter-repo-lib` 调用）
- 参数：`--path SPRINT10-FIX03/ --invert-paths --force --replace-refs delete-no-add`
- 结果：
  - 原 `f4ac2757be329a5e5c5d6f33323a8cc4697f66db` 改写为 `53353213b4024a352f419fea69ef06281a40bc23`
  - 新 Tree：`6f1cf510fe75c3aa7270c4f8585a732851926f57`
  - 新 Parent：`f42b12116debe288af1514fadd638c4a99c447f0`
  - 保留提交数：37（原 38；旧提交 e28b 去除目标目录后成为与父提交 e5e3117 相同的空变更，被 filter-repo 修剪）
  - 全部可达历史中 `SPRINT10-FIX03/` 路径数：0；旧顶层目录：0；旧目录对象：0
  - 新版安全目录 Tree：`5e55694a12a9ca527b71a63b317c5016ea33ee45`，与改写前一致；107 个文件 blob 映射逐一相同
- 原始日志：`git-filter-repo.log`

## 4. 远端强制推送

- 推送前远端 `refs/heads/main`：`f4ac2757be329a5e5c5d6f33323a8cc4697f66db`
- lease 条件：`refs/heads/main:f4ac2757be329a5e5c5d6f33323a8cc4697f66db`
- 推送结果：`+ f4ac275...5335321 main -> main (forced update)`
- 推送引用的认证令牌仅在进程环境中临时使用，未写入日志和交付文件
- 推送日志：`remote-force-push.log`
- 改写后远端可见引用：仅 `refs/heads/main` = `53353213b4024a352f419fea69ef06281a40bc23`；无标签、无其他分支

## 5. 全历史凭据扫描

扫描对象：改写后 `rev-list --objects --all` 全部可达对象 7,806 个，其中 blob 6,433 个。

### 5.1 精确值扫描

| 类别 | 命中 |
|---|---:|
| 旧测试账号密码 | 6 |
| 旧 DB 密码 | 0 |
| 旧 JWT_SECRET | 0 |
| 旧 JWT_REFRESH_SECRET | 0 |
| 完整 JWT-like token | 0 |

旧测试账号密码的 6 个命中均位于**不在本轮授权删除范围、必须保留的非目标目录**：

- `SPRINT10-FIX01/evidence/browser/browser-login-test.cjs`
- `SPRINT10-FIX01/evidence/browser/browser-manager-test.cjs`
- `SPRINT10-FIX01/evidence/browser/browser-routes-test.cjs`
- `SPRINT10-FIX02/PC-BROWSER-E2E-REPORT.md`
- `SPRINT10-FIX02/evidence/browser-e2e.cjs`
- `Sprint-12/HSE-SPRINT12-PRODUCTION-CANDIDATE/SPRINT12-PC-FINAL-E2E.md`

处理说明：

- 该测试账号密码已在本机隔离环境完成轮换，旧密码对隔离测试账号已失效；但不能据此证明生产或其他环境未复用。
- 上述文件属于授权要求保留的其他交付目录；本轮未擅自改写其内容，因此列为**剩余风险/授权范围外缺口**，建议后续单独授权清理或确认对应隔离账号仅存在于已撤销测试环境。
- `SPRINT10-FIX03/` 旧目录内容在改写后可达历史中 0 命中。

### 5.2 广义模式扫描与分类

| 模式类别 | 命中 | 分类 |
|---|---:|---|
| `SENSITIVE_ASSIGNMENT` | 416 | 文档、补丁、测试、扫描器自测及环境变量引用占位符，误报/非真实凭据明文 |
| `AUTHORIZATION_ASSIGNMENT` | 9 | 变量/模板 Authorization 请求头或测试代码，误报 |
| `AUTHORIZATION_BEARER` | 27 | Bearer 协议前缀、变量插值或文档示例，误报 |
| `BEARER_TOKEN` | 23 | 测试/文档占位符或代码变量，无完整 JWT，误报 |
| `POSTGRES_URI` | 10 | 安全加固文档、测试断言、扫描器测试及占位 URI，未命中旧 DB 密码，误报/占位符 |
| `TEST_ACCOUNT_PASSWORD` | 6 | 非目标保留目录中的旧测试密码明文，剩余风险（见 5.1） |
| 完整 JWT / 旧 DB 密码 / 旧 JWT 密钥 | 0 | — |

说明：广义扫描为自动分类，全部结果（仅路径/对象/类别/分类/长度，不含秘密值）保存于 `HISTORY-SECRET-SCAN.json`；未对旧测试密码在保留目录中的 6 处明文做隐藏或删除。

## 6. 新版安全目录完整性核验

- `SPRINT10-FIX03-SECURITY-CLOSURE` 在改写后 main 中保持完整。
- 改写前后安全目录 Tree 均为 `5e55694a12a9ca527b71a63b317c5016ea33ee45`。
- 改写前后 107 个文件路径与 blob 映射逐一比较：差异 0。
- 详见 `SECURITY-CLOSURE-INTEGRITY.json`。
- 远端逐文件回读大小与 SHA256 核验在交付上传完成后由远端核验记录给出（107/107）。

## 7. 旧路径匿名访问验证

已匿名访问验证：

| URL | HTTP | 结果 |
|---|---:|---|
| `github.com/.../tree/main/SPRINT10-FIX03` | 404 | 当前 main 无法访问旧目录（通过） |
| `raw.githubusercontent.com/.../main/SPRINT10-FIX03/evidence/browser-e2e.cjs` | 404 | 当前 main 无法读取旧文件（通过） |
| `github.com/.../tree/main/SPRINT10-FIX03-SECURITY-CLOSURE` | 200 | 新安全目录可访问（通过） |
| `github.com/.../commit/e28b591ef2f0dddd97ba7dca6814d260de306f4c` | 200 | **旧提交按精确 SHA 仍可从 GitHub 网页匿名访问（未通过缓存清除目标）** |
| `github.com/.../blob/e28b591.../SPRINT10-FIX03/evidence/browser-e2e.cjs` | 200 | **旧泄露文件按精确旧提交 SHA 仍可被 GitHub 网页渲染（未通过缓存清除目标）** |
| `raw.githubusercontent.com/.../e28b.../SPRINT10-FIX03/...` | 000 | 本环境连接超时，无法判定，未宣称已清除 |

结论：分支/标签引用可达性已清除；旧目录当前 main 路径 404；但 GitHub 对旧提交/旧文件的按 SHA 缓存或悬空对象访问仍返回 200，属于外部平台缓存限制，仓库所有者 API 无法直接清除，需 GitHub Support 或等待平台 GC，不能宣称 GitHub 缓存已清除。

## 8. GitHub PR、Release、缓存、Fork 处理状态

- PR：0（无旧提交 PR 引用）
- Release：0（无 Release 附件）
- Fork：0（检查时 API 可见 fork 为 0；不能据此推断不存在外部克隆/下载副本）
- Actions Cache：0
- Actions Artifact：0
- Pages：未启用
- 分支/标签：仅 main，无其他 refs
- 详见 `GITHUB-VISIBLE-REFERENCES.json`
- GitHub 网页按旧 SHA 的缓存/悬空对象：仍可访问，未清除（见第 7 节）
- 外部用户克隆、下载的 ZIP/报告、第三方缓存：无法由仓库所有者控制或验证，列为剩余风险

## 9. 凭据撤销/轮换核实

- 旧测试账号密码：本机隔离环境已完成 bcrypt 轮换，旧密码对隔离账号失效；生产及其他环境复用情况未确认，按已泄露处理，需 DBA/运维/业务负责人确认撤销或轮换。
- 旧 DB 密码：本机隔离库角色已 `ALTER ROLE`；隔离库 pg_hba 为 trust，无法以密码认证失败独立证明；生产及其他环境未确认，需 DBA 确认。
- 旧 JWT_SECRET / JWT_REFRESH_SECRET：本机隔离 Express 已停止并改用新密钥；生产及其他环境未访问、未修改，需运维确认旧密钥未在任何环境复用并完成撤销/轮换。
- 上述未确认项保持 `EXTERNAL_APPROVAL_REQUIRED`。

## 10. 最终状态

- **`GIT_HISTORY_REMEDIATION = PASS_WITH_GAPS`**
  - 已完成：镜像备份、filter-repo 改写、lease 强制推送、旧目录从全部可达引用移除、新目录完整性核验、分支/标签与 main 路径匿名验证。
  - 剩余缺口：
    1. GitHub 网页仍按旧提交精确 SHA 提供旧提交/旧文件缓存访问（匿名 200）；
    2. 非目标保留目录（SPRINT10-FIX01/FIX02/Sprint-12）仍有 6 处旧测试密码明文命中，超出本轮授权删除范围；
    3. 生产及其他环境凭据轮换/未复用确认仍需外部责任方完成；
    4. 外部克隆/下载副本不可控。
- **最终开发状态：`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`**
- **生产发布准入：`BLOCKED — EXTERNAL_APPROVAL_REQUIRED`**

## 11. 交付上传坐标

- 交付目录：`SPRINT10-FIX03-HISTORY-REMEDIATION`
- 历史改写后提交：`53353213b4024a352f419fea69ef06281a40bc23`（Tree `6f1cf510fe75c3aa7270c4f8585a732851926f57`，Parent `f42b12116debe288af1514fadd638c4a99c447f0`）
- 交付首次上传提交：`0d6cab15c764fc697e3185c56c916e2c641e2d37`（Tree `8e8411530cfebe6bc412478199bfd0c65d7e2103`，Parent `53353213b4024a352f419fea69ef06281a40bc23`，13 个文件）
- 本报告回填记录后以同一目录再次提交更新；最终提交 SHA/Tree/Parent 以最终远端清单、核验记录和最终回执为准。