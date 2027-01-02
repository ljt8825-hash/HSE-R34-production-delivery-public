# FIX06 部署目录权限加固报告（DEPLOY-PERMISSION-HARDENING）

状态：代码修复完成；Linux 隔离环境 root + 非 root 运行账号实测通过。未在生产服务器执行。

## 1. FIX05 缺陷与修复目标

FIX05 `deploy/fix05/deploy-production.sh` 对部署目录执行递归 `chown -R ubuntu:ubuntu`，而 systemd 也以 `ubuntu` 运行，导致运行账号可修改/删除自身应用代码，存在供应链与横向权限风险。FIX06 目标：应用代码 root:root 持有、运行账号仅读/执行；运行数据目录单独授权；发布与回滚仅受控 root 流程；不通过递归放宽权限规避。

## 2. 修复前 vs 修复后权限矩阵

| 对象 | FIX05 修复前 | FIX06 修复后 | 运行账号 ubuntu/non-root |
|---|---|---|---|
| `/opt/hse-production/releases/<id>` 全树 | `ubuntu:ubuntu`，运行账号可写 | `root:root`；目录 0755；普通文件 0644；保留已有可执行位为 0755；无组/其他写 | 只读/可执行，不可写/追加/创建/删除/替换 |
| `/opt/hse-production`、`releases/` | 随递归 chown 归 ubuntu | root:root 0755，root 控制 | 不可写，不能发布 |
| `current` 软链 | 运行账号可替换 | root 持有（`root:root` 软链本身），仅 root 流程 `ln -sfn` | 不可替换 |
| `previous_release` | 可被运行账号改写 | root:root 0644 文件，内容为上一个 release 绝对路径 | 不可改写 |
| `/var/lib/hse-production`（DATA_ROOT） | 未独立隔离 | root:root 0755 | 不可写 DATA_ROOT 根 |
| `/var/lib/hse-production/{uploads,attachments,logs}` | 与应用代码混用 | `ubuntu:ubuntu` 0750，独立写授权 | 可写业务数据/上传/日志 |
| `/etc/hse-production.env` | 未强制 | root:root 0600 | 不可读 |
| log 目录 | 默认 `server/logs` 在只读 release 内，运行写入会失败 | `resolveLogDir(env, fallback)` 支持 `LOG_DIR` 指向 `/var/lib/hse-production/logs`；未配置保持历史回退 | 可写 LOG_DIR |
| systemd 沙箱 | `ProtectSystem=full` | `ProtectSystem=strict` + `ReadWritePaths=/var/lib/hse-production`，`ProtectHome=true`，`PrivateTmp/PrivateDevices/NoNewPrivileges`，空 CapabilityBoundingSet，`UMask=0027` | 运行进程只能写数据目录 |

关键实现位置：
- `deploy/fix06/lib/release-permissions.sh`：`harden_release_tree`（root:root、目录 0755、文件 0644/可执行 0755；先识别可执行再归一化，避免丢失执行位；符号链接仅校验 root 持有不跟随改写）；`verify_release_tree_root_owned`（fail-closed，非 root 或组/其他可写或非 root 软链即失败）；`verify_runtime_cannot_modify_release`（runuser 实测 `test -w`、追加 app.js、touch、rm 必须失败，且可读）；`ensure_runtime_data_dirs`；`verify_deploy_root_control`（非软链对象查 owner/group/perm，软链查 owner/group，不误把软链 0777 当可写）。
- `deploy/fix06/deploy-production.sh`：默认 PLAN_ONLY，仅 `HSE_APPLY=YES` 才执行；不再递归 chown ubuntu 应用目录；安装依赖后 harden + verify + runuser 实测；保留匿名 health 与管理员 JWT `/api/postgres/status` `"online":true` 就绪检查；不触碰旧 h5-mobile、Nginx、TLS、数据库。
- `deploy/fix06/rollback-production.sh`：默认 PLAN_ONLY；回滚前校验 deploy root 与 previous_release 全树 root 持有且不可写，不符合即拒绝，不自动放宽；回滚后 health，如有 token 追加 DB 就绪检查。
- `deploy/fix06/hse-production.service.template`、`hse-production-worker.service.template`：严格沙箱，主/Worker 仍 `User=ubuntu`、`Group=ubuntu`，仅 `ReadWritePaths=/var/lib/hse-production`。
- `deploy/fix06/env.production.example`：新增 `LOG_DIR=/var/lib/hse-production/logs`、数据目录；调度器/WPS/飞书/Outbox 默认关闭、密钥留空、`HOST=127.0.0.1`、`DB_SSL=true`。
- `server/utils/deployConfig.js`、`server/app.js`、`server/utils/logger.js`：`resolveLogDir()` 支持显式 `LOG_DIR`，默认保持历史 `server/logs` 回退；新增 `server/__tests__/fix06-deploy-hardening.unit.test.js`（3 用例，全量 Jest 通过）。

## 3. 静态校验

命令：`node deploy/fix06/validate-deploy-templates.cjs`  
结果：exit 0（Windows 与 Linux VM 均通过）；输出 JSON `evidence/deploy-template-validation-fix06.json`，退出码 `evidence/validate-deploy-templates-exit.txt`，日志 `logs/validate-deploy-templates-fix06-final.log`、`logs/linux-rehearsal/validate-deploy-templates-vm.log`。  
校验点包含：禁止递归 `chown -R ubuntu`、要求 harden/verify 调用、要求 `ProtectSystem=strict`、要求 `LOG_DIR`、要求数据目录单独授权、systemd 只读/最小能力、默认 PLAN_ONLY 等。

## 4. Linux 隔离实测（真实 root + 非 root）

环境：云主机 VM（Ubuntu 22.04.5，隔离 VM，不是生产服务器），`sudo -n` 免密 root；隔离 VM 无 `ubuntu` 账号，测试通过脚本支持的 `HSE_RUN_USER=user HSE_RUN_GROUP=user` 使用真实非 root 账号 `user`（与生产运行账号同为非特权用户，权限模型等价；生产镜像需存在 `ubuntu` 用户）。

命令：`sudo -n env HSE_RUN_USER=user HSE_RUN_GROUP=user bash deploy/fix06/test-release-permissions.sh`

失败与修复记录（保留）：
1. `logs/linux-rehearsal/permission-test-attempt1-fail.log`（exit 1）：测试脚本 `mktemp -d` 目录 0700，非 root 运行账号无法遍历，导致“无法读取 app.js”。修复：测试临时根 `chmod 0755 "$TMP"`。
2. `logs/linux-rehearsal/permission-test-attempt2-fail.log`（exit 1）：发现两个真实缺陷：① `harden_release_tree` 先 `chmod 0644` 再找 `-perm /111` 导致辅助可执行文件执行位丢失；② `verify_deploy_root_control` 把 `current` 软链的 0777 链接权限误判为可写。修复：先识别可执行文件再归一化普通文件；软链与非软链分别校验 owner/group/perm。
3. `logs/linux-rehearsal/permission-test-attempt3-pass.log`（exit 0，最终）：`PERMISSION_TEST_PASS`：
   - `[1] before(FIX05-like): ubuntu can write app.js? YES`（复现 FIX05 风险）
   - `[2] harden_release_tree: PASS (root-owned, ubuntu cannot modify/create/delete; read OK)`；app.js `root:root 644`；helper.sh `root:root 755`
   - `[3] deploy root/current/previous root-controlled: PASS`
   - `[4] runtime data dirs writable only under uploads/attachments/logs: PASS`；DATA_ROOT `root:root 755`，logs `user:user 750`
   - `[5] rollback current->r2 with root-owned read-only release: PASS`
   - `[6] rollback rejects writable release (fail-closed): PASS`

另：`logs/linux-rehearsal/deploy-plan-only.log`、`rollback-plan-only.log` exit 0；`logs/linux-rehearsal/systemd-analyze-verify.log` exit 0（替换为本机隔离路径与 `User=user` 后验证两个单元语法/沙箱字段）。

## 5. 未验证 / 限制

- 未在腾讯云生产主机执行部署、systemd restart、Nginx变更或回滚演练（无授权，禁止）。
- `ubuntu` 账号在真实生产镜像上的存在性、sudo 策略、`runuser` 可用性需生产只读盘点确认；本轮隔离 VM 以真实非 root `user` 等价验证。
- 真实 systemd PID1 下的 `ProtectSystem=strict`/`ReadWritePaths` 运行行为未实测（隔离 VM 无 systemd PID1）。

## 6. 结论

部署目录权限修复 **PASS**；运行账号代码只读验证 **PASS**（Linux 隔离、真实非 root 实测）；生产部署仍未执行（**NOT_RUN**），属外部审批阻断 B03。
