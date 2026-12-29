# WP-A：回滚脚本敏感信息落盘风险分析

## 1. 审计范围（只读检查）

- `deploy/rollback.sh`（唯一需要修改的代码文件）
- `deploy/deploy.sh`
- `deploy/docker-compose.production.yml`
- `scripts/r35/rollback-gate.sh`
- `scripts/r35/run-r35-validation.sh`
- `scripts/r35/test-r35-hardening.sh`
- `scripts/ci/secret-scan.mjs`（只读约束：本轮不修改扫描规则/白名单/灵敏度）

## 2. FIX05 基线中的真实风险

### 2.1 `docker inspect` 全量输出落盘

原 `backup_current_config()` 执行：

```bash
docker inspect hse-frontend hse-backend hse-db 2>/dev/null > "$config_backup" || true
```

- 输出文件为普通目录 `<project>/backups/rollback/pre_rollback_<timestamp>.json`。
- `docker inspect` 默认 JSON 包含 `.Config.Env`（容器环境变量）、`.Config.Labels`、mount 信息、命令/入口参数等；若容器由 Compose `--env-file .env.production` 注入，则数据库密码、JWT 密钥、第三方密钥等生产凭据会明文进入普通备份文件。
- 同时 `|| true` 忽略了 inspect 失败，可能在容器配置未成功保存时继续回滚，恢复信息不完整且无显式停止。

### 2.2 `.env.production` 明文复制

原脚本在 inspect 之后继续：

```bash
if [ -f "$ENV_FILE" ]; then
  cp "$ENV_FILE" "$ROLLBACK_BACKUP_DIR/env_production_${TIMESTAMP}.bak"
  ok "环境变量已备份"
fi
```

- 直接把项目根目录 `.env.production` 复制为普通明文备份。
- 与 inspect 输出共同形成“双份生产秘密落盘”。
- 仅靠备份目录权限或 `umask` 不能视为安全；必须从数据流上避免敏感秘密写入普通备份文件。

### 2.3 其他文件审计结论

| 文件 | 审计结论 | 本轮处理 |
| --- | --- | --- |
| `deploy/deploy.sh` | `--down` 路径使用 `docker compose down`，未带 `-v/--volumes`；未发现明文秘密备份逻辑 | 不修改 |
| `deploy/docker-compose.production.yml` | 通过环境变量注入配置；无 Rollback 专用持久化明文秘密逻辑 | 不修改 |
| `scripts/r35/rollback-gate.sh` | 只读输出回滚门禁决策 JSON，不执行回滚；不写生产秘密 | 不修改 |
| `scripts/r35/test-r35-hardening.sh` | 覆盖 rollback-gate/preflight，未覆盖 rollback 备份落盘安全 | 保留不变，新增独立专项测试 |
| `scripts/ci/secret-scan.mjs` | 既有扫描器保持不变，避免通过降低灵敏度掩盖问题 | 不修改 |

## 3. 最小修复方案

保持原有回滚主流程、容器名、镜像识别、Compose 启停、健康检查、自动恢复和卷保护逻辑不变，仅替换步骤 6 的备份实现并增加失败/中断安全处理：

1. 顶部设置 `umask 077`。
2. 新增 `ROLLBACK_METADATA_TMP` 全局临时路径与 `EXIT/INT/TERM` trap，任何退出路径清理未完成的临时元数据文件。
3. 新增 `collect_container_metadata()`，仅通过 `docker inspect --format=...` 读取白名单字段：
   - `containerName`
   - `imageReference`
   - `imageDigest`
   - `status`
4. 明确不导出 `.Config.Env`、`Env`、`Labels`、mount 等字段，也不复制 `.env.production`。
5. 元数据 JSON 仅包含：
   - `schemaVersion: 1`
   - `capturedAt`（UTC 时间戳）
   - `sensitiveConfigBackup: false`
   - `targetVersion`
   - `containers`（3 个容器的白名单元数据）
6. 使用 `(umask 077; mkdir -p ...)`、`(umask 077; mktemp ...)` 创建私有临时文件，写入后 `mv` 原子落位；目录/文件目标权限 `700/600`，Linux 下通过 `chmod` 加固。
7. 任一容器 `docker inspect` 读取失败：输出脱敏错误 `无法读取容器配置元数据（<容器名>）；已停止回滚，未执行任何容器变更`，清理临时文件并 `return 1`，在主流程 `set -e` 下停止，不执行 `docker compose down`。
8. 未引入加密秘密存储机制：当前回滚不需要恢复 `.env.production` 明文副本，故直接移除敏感配置备份，避免引入新依赖或未经验证的加密方案。若未来业务上确需保存秘密恢复材料，必须另行设计经验证的 KMS/加密存储与受控恢复方案，并取得额外授权。

## 4. 敏感数据不落盘保证与边界

- 回滚脚本正常/失败/中断路径均不复制 `.env.production`。
- 回滚脚本不再把 `docker inspect` 原始全量 JSON 写入备份文件。
- `info/ok/warn/error` 日志函数只记录脚本控制的脱敏字符串；不打印 `docker inspect` stderr 内容、不打印环境变量值。
- 备份目录仍可能包含 `docker-compose.rollback.<timestamp>.yml`（由原逻辑生成，内容为配置模板+目标镜像 tag，不含环境变量值）和非敏感元数据 JSON。
- 测试源码使用动态拼接合成测试秘密，不落入真实生产凭据；任何真实生产凭据不得进入 Git、公开证据仓库、普通日志、普通 ZIP 或未加密备份目录。

## 5. 已知限制

- 当前环境无 Docker，无法执行真实容器运行态回滚验证；该部分为 `NOT_RUN`。
- 当前 Windows Git Bash/MSYS 文件系统不会跨进程持久化 POSIX 600/700 权限位，专项测试中 2 项运行态权限断言标记为 `skip`；脚本静态具备 `umask 077` 与权限加固调用，但 Linux 真实权限验证需要在 Linux 主机补跑。
- 原私有裸 Git 仓库缺失导致基线对象链不能精确复现，详见 `GIT-BASELINE-DISCREPANCY.md`。