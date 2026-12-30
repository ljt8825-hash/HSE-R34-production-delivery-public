# 03 GitHub Actions 故障调查与修复结果

## 1. FIX05 三个失败 Run 的原始证据

证据目录：`evidence/actions/`，包括每个 run 的 `run-<id>.json`、`jobs-<id>.json`、`logs-<id>.bin`、`logs-<id>.err`，以及 `check-runs-551718f.json`、`gh-auth-status.txt`、`ref-main.json`、`ref-fix05.json`、`ref-fix06.json`、`pr7.json`。

| workflow | Run ID | 查询结果 |
|---|---:|---|
| `.github/workflows/deploy.yml` | 52725205316 | `status=completed`、`conclusion=failure`、`run_attempt=1`、`jobs` 为空 |
| `.github/workflows/ci-cd.yml` | 52725207051 | 同上 |
| `.github/workflows/ci.yml` | 52725203332 | 同上 |

- `GET /repos/.../commits/551718f.../check-runs` 返回 `total_count=0`。
- 三个 run 的 logs API 均返回 404（错误输出保存在 `logs-<id>.err`）。
- workflow 列表中显示的 run 名称为文件路径 `.github/workflows/*.yml`，说明 workflow 在加载/解析阶段失败（startup failure），没有创建任何 job/step。因此不是依赖安装、构建、测试或部署环节失败，也没有 job/step 日志可下载。

## 2. 定位到的真实根因与修复

使用 actionlint v1.7.7 对工作流静态检查，定位并修复：

1. `.github/workflows/ci.yml`
   - `- name: Security: npm audit`、`- name: Security: secret scan` 含冒号+空格被 YAML 解析为映射，已加双引号。
2. `.github/workflows/deploy.yml`
   - `run: echo "Deploy successful! Commit: ${{ github.sha }}"` 与失败分支同类赋值中的 `: ` 触发 YAML 解析错误，已改为 ` - Commit ` 文案并保持退出逻辑不变。
3. `.github/workflows/ci-cd.yml`
   - `docker-build.outputs.image_tag` 引用不存在的 `steps.meta.outputs.version` → 改为 `steps.meta-frontend.outputs.version`。
   - step `if` 与 `with` 中非法使用 `secrets` context → job 级增加 `env: DOCKER_REGISTRY_USER: ${{ secrets.DOCKER_REGISTRY_USER }}`，step 改为判断 `env.DOCKER_REGISTRY_USER`。
   - deploy job `environment.url` 中非法使用 `secrets.APP_URL` → 改为 `vars.APP_URL`。
   - summary job `needs` 未包含其引用的 `frontend-lint`/`frontend-test` → 补齐 `needs: [frontend-lint, frontend-test, backend-test, frontend-build]`。

修复后对 `.github/workflows/*.yml` 全量 actionlint：**exit 0**（日志 `logs/actionlint.log`）。

触发隔离现状：`ci.yml` 仅 push `main/develop` 与 PR main；`deploy.yml` 仅 push `main/master` 且路径匹配；`ci-cd.yml` push `main/master/develop/release/**`，deploy job 另受 `if` 约束，候选分支正常不会触发生产部署。

## 3. FIX06 远端 CI 阻断（如实记录）

- 本地候选提交 `fd516a5022561a4b0ae44e742bb1ec54ffa06d5b` 已创建；工作树干净。
- 执行 `git fetch/push github`：`curl 28 Failed to connect to github.com port 443 after 21090 ms`，exit 128（日志 `logs/git-fetch-main.log`、`logs/git-push-fix06.log`）；`ssh -T git@github.com` 返回 `Permission denied (publickey)`，无可用 SSH 推送密钥。
- 改用 `gh api` Git Data API：blob 创建成功，但当 tree 包含 `.github/workflows/*.yml` 更新时 GitHub 返回 HTTP 404；`gh auth status` 显示 token scopes 仅 `gist, read:org, repo`，缺少 `workflow` scope。尝试创建 FIX06 远端 ref 前查询为 404（`evidence/actions/ref-fix06.json` 与 `.err`）。
- 结论：**GitHub Actions 故障调查与 workflow 修复已完成，但 FIX06 分支推送与重新触发 CI 被 GitHub 权限/网络外部阻断**，不能伪造绿色结果。当前状态：`BLOCKED`（限定为远端推送/CI 触发；本地 workflow 修复和 actionlint 验证 PASS）。

## 4. 解除阻断所需最小条件

1. 为推送凭据增加 `workflow` scope（或由具备该权限的账号/SSH key 推送 `integration/hse-sprint13-fix06-release-candidate`）；
2. 或允许访问 `github.com:443` 后执行 `git push github integration/hse-sprint13-fix06-release-candidate`；
3. 分支成功后读取实际触发 workflow 的 run/jobs/step 结果并归档。
