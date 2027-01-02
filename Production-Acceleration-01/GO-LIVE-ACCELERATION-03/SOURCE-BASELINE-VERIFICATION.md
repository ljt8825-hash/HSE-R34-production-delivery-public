# 第三轮源码基线与最终候选核验

- 源码仓库：`ljt8825-hash/HSE`（本地 worktree，不推送远端）
- 分支：`integration/hse-go-live-acceleration-03`
- worktree：`F:\hse-production-acceleration-03\worktrees\go-live-acceleration-03`

## 第三轮基线（第二轮最终候选）

| 项目 | 值 |
| --- | --- |
| HEAD | `3b8e90b1c14f04ca7e279561bba5ae20341f3e2d` |
| Tree | `08baef8bf2644ca02e237fa1b21f5485a71d834a` |
| Parent | `b4422d8fef0c00e9e7fdf834f29614f6736ce2f3` |
| 分支（旧 worktree） | `integration/hse-go-live-acceleration-02` |

## 第三轮最终候选

| 项目 | 值 |
| --- | --- |
| HEAD | `a622f43a5c79b543365ce56ffa913827f7ab2fd4` |
| Tree | `86ac4ce9fc7daa02ba92c77740d551c8db274f39` |
| Parent | `3b8e90b1c14f04ca7e279561bba5ae20341f3e2d` |
| 相对基线新提交数 | `1` |
| 提交主题 | `feat(go-live-03): enforce PostgreSQL TLS (DB_SSLMODE) in pg pool with tests` |
| 最终提交后工作树 | 干净（`git status --short` 无输出） |

## 修改统计（相对基线）

- 变更文件：19 个（修改 9、新增 10）
- 行数：+889 / -13
- 完整补丁：`PATCHES\001-go-live-03-candidate.patch`
- 文件清单：`PATCHES\changed-files.tsv`
- 统计：`PATCHES\diff-stat.txt`
- 坐标：`PATCHES\FINAL-CANDIDATE-GIT-COORDINATES.txt`

## 约束遵守

- 未改 `main`，未合并 PR #7，未改旧 H5，未改小程序旧目录，未改 `G:\hse-dashboard`。
- 未推送 HSE 业务源码仓库，未在生产环境执行任何操作。
- 代码改动仅限于第三轮 P0 TLS 实现、配套测试/夹具、部署模板与文档、治理契约断言、T3 静态审计重新生成，以及 E2E 异步审计等待的测试稳定性修正；未越界修改其他业务模块。
