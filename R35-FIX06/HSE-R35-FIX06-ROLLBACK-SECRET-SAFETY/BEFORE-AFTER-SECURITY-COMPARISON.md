# 修复前后安全行为对比

| 对比项 | FIX05 基线（修复前） | FIX06 候选（修复后） |
| --- | --- | --- |
| `docker inspect` 落盘 | 全量 `docker inspect hse-frontend hse-backend hse-db > pre_rollback_*.json`，包含 `.Config.Env` 等环境变量 | 仅 `--format` 白名单字段生成 `rollback_metadata_*.json`，不含 Env/Labels/mount 等 |
| inspect 失败处理 | `2>/dev/null \|\| true`，失败被忽略并继续回滚 | `collect_container_metadata` 失败返回非零，输出脱敏错误并停止回滚，未执行 compose down |
| `.env.production` 备份 | `cp "$ENV_FILE" env_production_*.bak` 明文复制 | 完全移除复制路径；不生成 `env_production_*.bak` |
| 敏感备份文件名 | `pre_rollback_*.json`、`env_production_*.bak` | `rollback_metadata_*.json`（`sensitiveConfigBackup: false`） |
| 非敏感元数据保留 | 未结构化保留镜像摘要/状态等 | 保留 `schemaVersion`、`capturedAt`、`sensitiveConfigBackup:false`、`targetVersion`、3 容器 `containerName`/`imageReference`/`imageDigest`/`status` |
| 目录/文件权限 | 依赖默认 umask；未显式设置 | `umask 077`；目录目标 700、元数据文件目标 600（Linux `chmod` 加固） |
| 写入原子性 | 直接重定向到最终文件 | `mktemp` 私有临时文件 + 写入校验 + 同目录原子 `mv` |
| 中断清理 | 无专用 trap | `EXIT/INT/TERM` 清理未落位临时文件 |
| 正常回滚卷保护 | `docker compose down` 不带 `-v` | 保持不变；测试断言所有 compose 调用不带 `-v/--volumes` |
| 失败自动恢复卷保护 | 不删除卷 | 保持不变；健康失败测试断言无 `-v/--volumes` |
| 日志脱敏 | 出错可能仅靠 stderr 静默；无固化测试 | 结构化脱敏错误，不打印 inspect 原始 stderr；合成秘密不进入 logs/stdout/stderr |
| 测试覆盖 | `test-r35-hardening.sh` 只测 rollback-gate/preflight | 新增 45 项专项测试，合成秘密覆盖正常/失败/中断/健康失败/扫描/权限静态/卷保护 |
| 扫描灵敏度 | 基线扫描器 | 扫描规则/白名单/灵敏度完全未改；正控测试确认原始合成凭据仍被检测（exit 1） |
| 生产运行态验证 | 未执行 | 本机无 Docker，真实 Docker 隔离回滚仍为 `NOT_RUN`（不伪造 PASS） |

## 风险关闭判定

- **代码级风险关闭：** `docker inspect` 全量落盘与 `.env.production` 明文备份两条路径已从脚本移除，并有专项回归与秘密扫描正控证据。
- **运行态风险未完全关闭：** 当前主机无 Docker，且 Windows Git Bash 无法验证持久 POSIX 600/700 权限，因此生产使用前仍需在非生产 Docker/Linux 隔离环境完成回滚演练与权限验证。
- **生产准入：** 仍为 `BLOCKED`，不得以代码修复替代隔离演练、DBA/业务确认与逐阶段授权。