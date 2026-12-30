# 01 基线与改动清单

## 1. 基线核验

| 项目 | 结果 |
|---|---|
| 仓库 | `ljt8825-hash/HSE` |
| FIX05 固定基线 HEAD | `551718f409c3e8cf4940d6aa966b3592d3c3bf11` |
| FIX05 固定基线 Tree | `bb54cf7c5c45d9a8ef8670c2b554511e16169598` |
| FIX05 Parent | `39dd958d16c407e0bd39ebbf822c83a15027bbb1` |
| 远端 `main` HEAD（gh api 实时读取） | `dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80` |
| FIX05 与当前 main 关系 | `merge-base=dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80`，main 已是 FIX05 祖先 |
| PR #7 状态 | OPEN；head `a14382ea1bcaf1860001cbd8fee54a3d4522711a`；未合并 |
| FIX06 新分支 | `integration/hse-sprint13-fix06-release-candidate` |
| FIX06 本地候选 HEAD | `fd516a5022561a4b0ae44e742bb1ec54ffa06d5b` |
| FIX06 候选 Tree | `c15c5778e3cd22bda795cdd97dbf40b9bf2cf789` |
| FIX06 候选 Parent | `551718f409c3e8cf4940d6aa966b3592d3c3bf11` |
| FIX06 相对 main | ahead 169 / behind 0（无分叉） |
| FIX06 远端分支 | 未创建（GitHub token 缺 `workflow` scope；详见 03 文档） |

## 2. 实际改动文件（相对 FIX05 基线）

| 文件 | 改动 |
|---|---|
| `server/services/mobileV1OpsService.js` | 隐患状态机事务内权限/行锁/状态校验/审计/Outbox；新增连接中断 error 监听；`ASSIGNABLE_CANONICAL` 收窄为仅 `discovered` 防止重复指派 |
| `server/__tests__/fix05-mobile-outbox-fail-closed.unit.test.js` | 适配事务内锁与条件更新 mock（`rowCount:1`、`discovered`、员工/部门查询） |
| `server/__tests__/sprint07-fix05-miniprogram-contract-audit.unit.test.js` | 适配事务内权限校验及 `rowCount:1` 条件更新 |
| `server/db/audit/t3-schema-compat-audit.json` | 由 `server/scripts/audit-t3-schema-compat.cjs --out ...` 重新生成以匹配行号变化 |
| `.github/workflows/ci.yml` | 修复 `name: "Security: npm audit"` / `"Security: secret scan"` YAML 冒号解析错误 |
| `.github/workflows/deploy.yml` | 修复 `run: echo "Deploy successful - Commit ..."` 的 YAML 冒号解析错误 |
| `.github/workflows/ci-cd.yml` | 修复不存在的 `steps.meta` 引用、在 step `if/with` 中非法使用 `secrets` context、`environment.url` 非法 secrets context、summary `needs` 与引用 job 不一致 |

Diff 统计：7 files changed, 155 insertions(+), 113 deletions(-)。

## 3. 未修改项

- 未修改 `main`。
- 未合并或更新 PR #7。
- 未触碰 D 盘微信小程序源目录。
- 未修改腾讯云生产数据库、正式 Nginx、正式 systemd 单元、生产环境变量文件或飞书权限。
- 未修改生产凭据，未轮换密钥。
