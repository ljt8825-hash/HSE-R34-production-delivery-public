# Sprint-10 基线与 Git 审计

## 一、Sprint-09 基线核验结果

| 项目 | 历史坐标 | 本轮核验 |
|---|---|---|
| 候选分支 | `integration/hse-sprint09-business-acceptance` | 存在 |
| HEAD | `52b0b51c78251c0b06f448355f9d40e2106c90e3` | 一致 |
| Tree | `6008d82e1be0724841004f7081e6c0ffbde5db66` | 一致 |
| Parent | `ffc18173aedfd73a5518cda8969eae74e06e4185` | 一致 |
| 公开证据提交 | `96773fc855bc3377567d6a2d65250128b5c202d2` | `gh api` 可读，Tree `509985111ee47dabad6027dc1fa78e5c966eee75` |
| Sprint-09 工作区 | `F:\hse-sprint09\worktrees\sprint09-mainline` | clean |

基线结论：`VALID`，未发现 `BASELINE_UNVERIFIED`。

## 二、Sprint-10 独立候选分支

- 工作区：`F:\hse-sprint10\worktrees\sprint10-mainline`
- 分支：`integration/hse-sprint10-production-candidate`
- 起始提交：`52b0b51c78251c0b06f448355f9d40e2106c90e3`
- 最终 HEAD：`1353ed5d26668764ac5c6f1ac0a938bb7f4fd849`
- 最终 Tree：`0f82645c7e3a9712715c0591630b03bdaa986ea0`
- 最终 Parent：`52b0b51c78251c0b06f448355f9d40e2106c90e3`
- 提交标题：`fix(sprint10): close test DB port gaps and subject schema/rbac defects`
- 变更统计：18 files changed, 249 insertions(+), 49 deletions(-)
- 工作树提交后状态：clean

## 三、边界核验

- 未修改 `main`；
- 未更新或合并 PR #7；
- 未修改/覆盖 Sprint-09 历史证据与公开证据；
- 未覆盖 `D:\WeChatProjects\miniprogram-1`；
- 未连接腾讯云正式数据库，未执行生产 DDL/迁移/部署/重启/切流/回滚；
- 公开仓库仅新增独立 `Sprint-10/` 目录。

## 四、公开证据上传与回读

使用 GitHub Git Data API 上传到 `ljt8825-hash/HSE-R34-production-delivery-public` 独立 `Sprint-10/` 目录，不覆盖历史目录。上传后逐文件回读远端大小与 SHA256：**TOTAL=29，MISMATCH=0**。远端回读明细与上传结果在本机 `F:\hse-sprint10\remote-verify.json`、`F:\hse-sprint10\upload-result.json` 留存。