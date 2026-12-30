# 01 基线、候选与代码差异

## 1. 基线核验（执行前）

- FIX03 唯一候选：`81ccabe710d5ede34a52a8caead6ac9464175d6b`，Tree `7458e095c62c8d1dffb3a65a5f2b3e670b846e17`，Parent `719238ea4d32863efc272e58a627ea250629a46d`；FIX02 基线 `a585862f3b0b275b8f7bcd4ae52072dafd94230c`。
- 本轮从 `81ccabe...` 新建独立 worktree/分支 `integration/hse-sprint13-fix04-release-candidate`；未修改 main、未操作 PR #7。
- 候选仓库自带 `miniprogram/` 已切到 Express `/api/mobile/v1/*`（32 个接口均匹配），而用户 D 盘旧项目 `D:\WeChatProjects\miniprogram-1` 仍为旧 H5 接口（只读盘点，未修改）。

## 2. 最终候选

| 项 | 值 |
|---|---|
| 分支 | `integration/hse-sprint13-fix04-release-candidate` |
| HEAD | `1dabd89797bd76d5ce440e65ec4aa3c6905c7b34` |
| Tree | `9b305d7e4fc3736ba8228a7a4e209cf0a7f9650f` |
| Parent | `81ccabe710d5ede34a52a8caead6ac9464175d6b` |
| 远端分支 | 已推送到 `ljt8825-hash/HSE` 同名分支；main `dfb6b9c0...` 未变 |

## 3. 文件清单与差异摘要（相对 FIX03 81ccabe）

见 `evidence/code-diff-stat.txt` 与 `evidence/code-diff.patch`：

```
 deploy/fix04/db-schema-fingerprint.cjs      | 209 ++++++++++++++++++++
 deploy/fix04/dba-readonly-extract.sql       |  99 +++++++++++++
 deploy/fix04/deploy-candidate.sh            | 125 ++++++++++++++
 deploy/fix04/env.candidate.example          |  34 +++++
 deploy/fix04/hse-candidate.service.template |  30 ++++
 deploy/fix04/inventory-migrations.cjs       |  98 ++++++++++
 deploy/fix04/nginx-hse-candidate.conf       |  37 +++++
 deploy/fix04/rollback-candidate.sh          |  54 +++++++
 server/db/audit/t3-schema-compat-audit.json |  16 +--
 server/services/mobileV1OpsService.js       |  87 ++++++++---
 10 files changed, 761 insertions(+), 28 deletions(-)
```

### 关键源码改动

`server/services/mobileV1OpsService.js`：

- 导入 `enqueueOutboxNextRevision`；
- `submitHazard`：真实 pool（具备 `connect`）时在 `withPgTransaction` 内执行 `INSERT hazards` + `enqueueOutboxNextRevision(hazard, rev=MAX+1)`，Outbox 插入失败回滚隐患创建；保留旧 fake db 直查 fallback，避免破坏原有 mock 单元测试；
- `assignHazard` / `rectifyHazard` / `reviewHazard`：更新 `hazards` 与写入 Outbox 在同一事务提交/回滚；审核通过/退回均生成对应 payload 事件；
- 未改事故/三违写入逻辑、未改 Worker/同步映射、未改 PC 隐患路径。

`server/db/audit/t3-schema-compat-audit.json`：因 `mobileV1OpsService.js` 行号变化重新生成（`node server/scripts/audit-t3-schema-compat.cjs --out ...`，exit 0），未改变审计规则。生成证据 JSON 因测试副作用含时间戳，测试后 `git checkout --` 恢复，工作树 clean。

## 4. 安全边界遵守情况

- 未修改 HSE `main`、未更新/合并 PR #7、未强推、未删除失败日志、未降低断言；
- 未覆盖 `D:\WeChatProjects\miniprogram-1`；
- 未修改生产/云端服务器任何配置、密钥、服务或数据库；只执行只读 SSH 盘点；
- 未连接腾讯云生产数据库，未执行生产迁移、DDL、写操作；
- 未输出任何口令/令牌/私钥值；公开包敏感信息扫描见 `06_WP-E_CREDENTIAL_AUDIT.md`。