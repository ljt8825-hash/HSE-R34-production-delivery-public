# WP-B：权限故障注入专项测试与回归报告

## 1. 测试方式

- 测试脚本：`scripts/r35/test-r35-fix07-permission-fail-closed.sh`
- 测试使用 fake `docker`/`curl`/`stat`/`chmod` wrappers 与临时隔离目录，不连接 Docker daemon、不连接网络数据库、不使用生产凭据。
- 合成测试秘密由脚本运行时拼接生成，不包含真实凭据。
- 统一入口 `scripts/r35/run-r35-validation.sh` 已注册步骤 `0g`。

## 2. 覆盖矩阵

| 场景 | 断言 | Linux 结果 |
| --- | --- | --- |
| 静态检查 | `bash -n rollback.sh`、无 `chmod ... \|\| true`、未重新引入 raw inspect 导出、未重新引入 `.env.production` 复制、保留 `umask 077` | PASS |
| 目录 chmod 成功 | 755→实际调用 chmod→最终 700；继续 compose down/up；元数据最终 600；无秘密泄露 | PASS |
| 文件 chmod 成功 | 临时文件初始 644→实际调用 chmod→最终 600；回滚退出 0；无秘密泄露 | PASS |
| 目录 chmod 失败 | 退出非零；输出脱敏错误；不执行 compose down；无最终/临时元数据；无 env 备份；无秘密泄露 | PASS |
| 文件 chmod 失败 | 退出非零；输出脱敏错误；不执行 compose down；临时与最终元数据不存在；无 env 备份；无秘密泄露 | PASS |
| 文件 stat 复验失败 | chmod 后重新 stat 失败；退出非零；输出脱敏错误；未执行 compose down；无临时/最终元数据；无秘密泄露 | PASS |
| 目录 stat 复验失败 | chmod 后重新 stat 失败；退出非零；输出脱敏错误；未执行 compose down；无临时/最终元数据；无秘密泄露 | PASS |
| FIX06 原有回归 | 正常回滚、中断清理、inspect 失败、健康失败、脱敏元数据、卷保护、日志/备份 secret-scan | PASS |

## 3. 实际执行结果

### 3.1 Linux 非生产隔离环境（真实 POSIX 权限，无 Docker）

- 环境：Linux 云主机，uid=1234，非 root，Docker=ABSENT。
- 执行日期：2026-12-29 UTC。
- 完整日志：`evidence/linux-test-evidence.log`，SHA256 `bbf58d87682488a6beef296f95bf71b1d4dee3acd3e8c936842dde6017e0d886`。

| 测试 | 总数 | 通过 | 失败 | 跳过 | 退出码 |
| --- | ---: | ---: | ---: | ---: | ---: |
| FIX06 回归 `test-r35-fix06-rollback-safety.sh` | 45 | 45 | 0 | 0 | 0 |
| FIX07 权限故障注入 `test-r35-fix07-permission-fail-closed.sh` | 43 | 43 | 0 | 0 | 0 |

### 3.2 Windows Git Bash/MSYS（辅助复跑）

| 测试 | 总数 | 通过 | 失败 | 跳过 | 退出码 |
| --- | ---: | ---: | ---: | ---: | ---: |
| FIX06 回归 | 45 | 43 | 0 | 2 | 0 |
| FIX07 故障注入 | 11 | 5 | 0 | 6 | 0 |

Windows 跳过原因：MSYS 文件系统不能跨进程持久化 POSIX 600/700 模式，运行态权限注入用例在 Windows 上跳过；该限制不用于替代 Linux 实测，真实权限结论来自 3.1。日志：`evidence/windows-fix06-test.log`、`evidence/windows-fix07-test.log`。

## 4. 测试中发现的 harness 问题与修正

Linux 首轮执行暴露测试脚本自身问题：

1. FIX07 `run_rb` 使用 `"$@"` 展开环境变量赋值时，部分 Linux bash 将其视为命令名（exit 127），测试未真正进入回滚逻辑。已改为 `env "$@"` 显式注入，随后 43/43 PASS。
2. FIX06 中断用例在 Linux 下 `kill -TERM` 仅命中外层 subshell，未直达回滚 bash，导致临时文件断言失败。已改为 `exec env ... bash ...`，使 PID 为回滚进程，trap 收到 TERM 并清理临时文件；断言未改动，随后 45/45 PASS。

上述修正仅提升测试 harness 的可移植性，不降低安全断言、不修改扫描灵敏度、不修改生产行为。