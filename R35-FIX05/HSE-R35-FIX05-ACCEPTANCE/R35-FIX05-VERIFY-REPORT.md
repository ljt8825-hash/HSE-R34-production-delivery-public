# R35-FIX05-VERIFY-REPORT：基线、保护边界与公开交付核验

## 1. 基线核验

- FIX04 唯一代码基线 `6950cdfa8baf3c6f050c1964c3ec14ca4bd77e97` 存在且可读取，类型 commit，Tree `f9b6e5d9b5b4a0f9c898c0eb3518478a82840fb4`，Parent `bfbe433be6f5071c3b2b105f5d74f0a1bac0eb70`，提交时间 `2026-12-28 20:58:23 +0800`。
- FIX04 工作树 `fix04-mainline` 核验时干净、HEAD 正确；FIX04 原始测试、扫描日志与证据文件完整。
- FIX05 代码工作树 `F:\hse-r35-fix05\worktrees\fix05-mainline` 从基线创建分支 `integration/hse-r35-fix05-acceptance`，基线核验及候选扫描时工作树 clean。
- FIX05 文档工作树 `F:\hse-r35-fix05\worktrees\fix05-docs` 分支 `docs/hse-r35-fix05-acceptance`，起点 FIX04 文档提交 `388f50ad5a1fc2b07270fcb4152db235d8ecdd2c`。

## 2. 最终代码坐标

- HEAD：`7b4c55aaa037c165ccad6d70b7e9db420514bd72`
- Tree：`ea91807738f1cbbc0a9cfdfa5075b49213cb97d2`
- Parent：`6950cdfa8baf3c6f050c1964c3ec14ca4bd77e97`
- 扫描器修复前 SHA256：`d71322c1950e6ce902a89bb960de2077175871c73ba973d0371e000ed1015624`（30,694 字节）
- 扫描器修复后 SHA256：`a2518f69994e491572ed3ea575ab8cfc4fc6ccf4f63298ad6b0fb537528f93bf`（33,284 字节）

## 3. 保护边界核验

- 未修改 `main`；未合并或修改 PR #7；未修改业务架构、数据库 Schema、JWT、登录、权限。
- 未连接生产数据库；未执行生产迁移、DDL、数据写入、部署、切流、生产凭据轮换；未进入 R36。
- 未修改历史文档 `docs/191副/_index.md`，未读取或输出其疑似凭据明文，未加入白名单/排除文件/降低灵敏度。
- 未重复执行未变化的生产环境检查；统一入口静态模式将生产/DB/Docker 项如实记为 NOT_RUN。

## 4. 交付包与远端回读

- 公开证据仓库：`ljt8825-hash/HSE-R34-production-delivery-public`
- 目标公开目录：`R35-FIX05/HSE-R35-FIX05-ACCEPTANCE/`
- 保留既有 R35、FIX01、FIX02、FIX03、FIX04 历史交付目录，不覆盖或删除。
- 交付包内容仅含公开文档、允许公开的扫描器/测试/入口脚本、补丁、脱敏证据、ZIP 与 SHA256 清单；不含私有业务源代码、生产数据、凭据、疑似凭据明文或敏感日志。
- ZIP、解压目录与 `SHA256SUMS` 已逐文件核验；远端逐文件大小与 SHA256 核验结果与公开上传/回读记录保存在本地证据 `F:\hse-r35-fix05\evidence\fix05-public-readback.json`（公开包内不嵌入私有回执）。
- 最终公开提交 SHA、Tree、Parent 与逐文件核验结果以本地证据文件和最终回执为准。