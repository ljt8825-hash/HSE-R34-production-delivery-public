# 证据索引

> 各文件 SHA256 与字节数见根目录 `SHA256SUMS` / `SHA256SUMS.txt`。所有证据均不含真实生产凭据、生产数据或私有业务代码。

| 路径 | 用途 |
| --- | --- |
| `evidence/fix07-branch.txt` | 候选分支名 |
| `evidence/fix07-head.txt` | 候选 HEAD commit |
| `evidence/fix07-parent.txt` | 候选 Parent commit |
| `evidence/fix07-tree.txt` | 候选 Tree |
| `evidence/fix07-git-log.txt` | 快照基线→FIX06→FIX07 提交链 |
| `evidence/fix07-git-status.txt` | 提交后工作树状态（clean） |
| `evidence/fix07-diff-numstat.txt` | 修改文件新增/删除行统计 |
| `evidence/fix07-diff-name-status.txt` | 修改文件清单 |
| `evidence/fix07-minimal-code.diff` | 本轮完整统一补丁 |
| `evidence/fix07-changed-files-sha256.txt` | 4 个修改/新增文件 SHA256 |
| `evidence/linux-test-evidence.log` | Linux 非生产隔离环境 FIX06 45/45、FIX07 43/43 完整原始日志及环境信息 |
| `evidence/windows-fix06-test.log` | Windows 辅助复跑 FIX06 回归日志 |
| `evidence/windows-fix07-test.log` | Windows 辅助复跑 FIX07 测试日志 |
| `evidence/fix07-git-baseline-recovery-inventory.txt` | WP-D 原 FIX05 对象库只读盘点记录与结论 |
| `evidence/fix07-public-package-scan.txt` | 公开包凭据扫描文本结果（No findings） |
| `evidence/fix07-public-package-scan.json` | 公开包凭据扫描结构化结果（ok=true, exit 0） |
| `evidence/fix07-public-package-scan.log` | 公开包凭据扫描标准输出/错误日志 |
| `patches/fix07-minimal-code.diff` | 补丁副本 |
| `scripts/r35/test-r35-fix07-permission-fail-closed.sh` | 权限故障注入测试脚本副本 |
| `scripts/r35/test-r35-fix06-rollback-safety.sh` | FIX06 回滚安全回归测试脚本副本（含 Linux harness 修正） |

## 敏感信息落盘扫描结论

- 公开交付包：`node scripts/ci/secret-scan.mjs --workspace <package> ...` 退出码 `0`，`No findings`。
- Linux 隔离测试内已对 fake repo 的 logs/backups 与清理后的工作区运行同一扫描器正控与零 finding 检查（见 `linux-test-evidence.log` 末尾）。
- 扫描规则、白名单与灵敏度未修改。