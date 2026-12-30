# 01 远端分支发布与提交一致性报告

## 1. 认证与推送过程

- 初始 `gh auth status`：账号 `ljt8825-hash`，token scopes 为 `gist, read:org, repo`，缺少 `workflow`。
- 首次实际推送被 GitHub 拒绝（返回错误原文如下；成功推送日志保存在 `logs/git-push-closure.log`）：
  `refusing to allow an OAuth App to create or update workflow '.github/workflows/ci-cd.yml' without 'workflow' scope`。
- 未绕过权限、未改写/删除 workflow 文件规避保护、未使用其他来源凭据。
- 通过 GitHub OAuth Device Flow 由账号所有者完成授权后，`gh auth status` 确认 scopes 为：`gist, read:org, repo, workflow`（日志 `logs/gh-auth-refresh2.err`，未记录 Token 原文）。
- 使用既有 `github` remote 推送固定候选 commit（未 amend、未重新提交）：
  `git push github HEAD:refs/heads/integration/hse-sprint13-fix06-release-candidate`
  exit 0，日志 `logs/git-push-closure.log`、退出码 `logs/git-push-closure.exit`。

## 2. 远端回读结果

证据：`evidence/closure-ref-fix06.json`、`closure-commit-fix06.json`、`closure-ls-remote.txt`、`closure-remote-readback-summary.json`、`closure-local-remote-diff.txt`。

| 项目 | 本地候选 | GitHub 远端 | 一致性 |
|---|---|---|---|
| 分支 | `integration/hse-sprint13-fix06-release-candidate` | 同名分支已创建 | 一致 |
| HEAD / commit | `fd516a5022561a4b0ae44e742bb1ec54ffa06d5b` | `fd516a5022561a4b0ae44e742bb1ec54ffa06d5b` | **PASS** |
| Tree | `c15c5778e3cd22bda795cdd97dbf40b9bf2cf789` | `c15c5778e3cd22bda795cdd97dbf40b9bf2cf789` | **PASS** |
| Parent | `551718f409c3e8cf4940d6aa966b3592d3c3bf11` | `551718f409c3e8cf4940d6aa966b3592d3c3bf11` | **PASS** |

- `git ls-remote github refs/heads/integration/hse-sprint13-fix06-release-candidate` 返回
  `fd516a5022561a4b0ae44e742bb1ec54ffa06d5b`。
- `git fetch github refs/heads/integration/hse-sprint13-fix06-release-candidate:refs/remotes/github/closure-fix06` exit 0；远端 fetch 对象与本地 HEAD 相同。
- `git diff --exit-code HEAD refs/remotes/github/closure-fix06` exit 0，diff 为空；文件内容逐字节一致（Git 对象同一 Tree）。
- 候选提交为原固定提交，工作树干净；本轮未产生新的候选 commit。

## 3. main、PR #7 与新建草稿 PR #8

证据：`evidence/closure-ref-main.json`、`closure-pr7.json`、`closure-pr8.json`。

- 当前远端 `main`：`dfb6b9c0cab8f48ec5af7d29552f503fd0a15e80`，本轮未修改。
- PR #7：`state=open`、`merged=false`、head `a14382ea1bcaf1860001cbd8fee54a3d4522711a`、base `main`，本轮未更新、未合并。
- 为触发 `pull_request` CI，新建独立草稿 PR #8（不修改 PR #7，不合并）：
  - 标题：`DRAFT: HSE Sprint-13 FIX06 release candidate (CI validation only, do not merge)`
  - URL：`https://github.com/ljt8825-hash/HSE/pull/8`
  - `draft=true`、`state=open`、head `fd516a5022561a4b0ae44e742bb1ec54ffa06d5b`、base `main`
  - 仅用于 CI 验证，明确标记 do not merge。
- 未触发任何合并操作，未改变 main 历史。

## 4. 结论

- `FIX06_REMOTE_BRANCH=PASS`
- `FIX06_COMMIT_IDENTITY=PASS`
