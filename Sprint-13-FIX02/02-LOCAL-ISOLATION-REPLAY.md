# 02-LOCAL-ISOLATION-REPLAY — WP-B 本机隔离生产运行环境验证

执行环境：Windows 11 本机；未使用独立测试服务器；未连接腾讯云生产、未使用生产凭据、未连接真实飞书、未覆盖 D 盘微信小程序、未修改生产 Nginx/systemd/服务/端口。

## 1. 条件检查

| 项 | 实测 | 结论 |
| --- | --- | --- |
| Node.js | v22.23.2 | 满足服务端运行 |
| npm / pnpm | npm 10.9.7 / pnpm 10.28.1 | 可用 |
| Python | 3.14.6 | 可用 |
| Git | 2.52.0.windows.1 | 可用 |
| PostgreSQL | D:\PostgreSQL\17\bin（PG17.1），系统 5432 服务存在但**未使用** | 使用独立 `initdb` 实例 55433 |
| Docker | `docker` / `docker compose` 均不存在 | **不可用** |
| WSL / Hyper-V | 虚拟化固件未启用、虚拟化平台未启用、WSL 无已安装发行版 | Docker Desktop 不可直接运行 |
| 独立隔离资源 | 工作区 `F:\hse-sprint13-fix02\`；PG 数据 `isolated\pgdata`；端口 15853/55433；独立合成密钥仅注入进程环境变量 | 与生产隔离 |

### Docker 可执行安装方案（本轮未安装、未改生产）

前提：由用户/运维授权并接受需要管理员权限与重启；不修改生产服务器。

```powershell
# 1) 启用 WSL2 / 虚拟机平台（管理员 PowerShell，需重启）
dism.exe /online /enable-feature /featurename:Microsoft-Windows-Subsystem-Linux /all /norestart
dism.exe /online /enable-feature /featurename:VirtualMachinePlatform /all /norestart
wsl --install --no-distribution
# 2) 重启后安装 Docker Desktop（winget 或官方安装包），并加入 docker-users 组
winget install --id Docker.DockerDesktop -e
# 3) 重新登录后验证
docker version; docker compose version
# 4) 在授权隔离主机执行真实 Compose（需先准备隔离 .env 与独立端口/库）
docker compose -f deploy/docker-compose.production.yml --env-file <isolated-env-file> up -d
```

未执行上述安装；Compose 运行态记 `NOT_RUN`。

## 2. 本机隔离搭建（实际执行）

```powershell
# 独立 worktree
git -C F:\hse-sprint07\repo.git worktree add F:\hse-sprint13-fix02\worktrees\candidate `
  -b integration/hse-sprint13-fix02-release-candidate a585862f3b0b275b8f7bcd4ae52072dafd94230c
# 独立 PG 数据目录（未动 5432）
D:\PostgreSQL\17\bin\initdb.exe -D F:\hse-sprint13-fix02\isolated\pgdata -U postgres -A trust -E UTF8 --no-locale
D:\PostgreSQL\17\bin\postgres.exe -D F:\hse-sprint13-fix02\isolated\pgdata -p 55433 -h 127.0.0.1 `
  -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c autovacuum=off -c checkpoint_timeout=30min
# 隔离库恢复基线模板 + 应用 4 段候选迁移
createdb -h 127.0.0.1 -p 55433 -U postgres test_hse_fix02_iso
pg_restore -h 127.0.0.1 -p 55433 -U postgres --dbname=test_hse_fix02_iso --no-owner --no-privileges `
  --exit-on-error F:\hse-sprint10\evidence\test_hse_sprint10_e2e.dump
# 候选 Express（真实 PG 探针后监听，所有秘密仅环境变量注入）
$env:NODE_ENV='test'; $env:PORT='15853'; $env:DB_HOST='127.0.0.1'; $env:DB_PORT='55433'
$env:DB_NAME='test_hse_fix02_iso'; $env:DB_USER='postgres'
# 以下秘密变量名在运行时由当前会话注入，不写入脚本/文档/日志
# DB_PASSWORD / JWT_SECRET / JWT_REFRESH_SECRET：仅由运行时会话环境变量注入，不使用文档或脚本内字面量
$env:FEISHU_SYNC_ENABLED='false'; $env:ATTACHMENT_STORAGE='mock'
node F:\hse-sprint13-fix02\tools\isolated-launch.cjs
```

说明：慢盘导致 initdb/restore 耗时较长；为隔离验证速度关闭 fsync 等持久化参数，**不得用于生产**。Express 通用启动脚本在 `NODE_ENV=test` 下不会自动执行 `testConnection`，因此本轮使用独立 `isolated-launch.cjs` 先执行真实 `pool.query(current_database(), inet_server_port())` 与 `testConnection()`，输出 `EXPRESS_READY_REALDB` 后才测试；未修改候选源码。

## 3. 验证结果与命令

| # | 验证 | 命令/结果 | 退出码/日志 |
| --- | --- | --- | --- |
| 1 | 全新隔离环境启动 | PG 初始化、启动；候选 worktree 创建；Express 监听 15853，`/api/health` 200，body `data.status=ok` | initdb=0；health=200；`logs/pg-init.log`、`logs/express-iso.out.log` |
| 2 | 数据库初始化和迁移 | 基线 dump 恢复 166 表→应用 4 段候选迁移全部 exit=0；候选迁移往返 harness `ok:true, problems:0` | apply=0×4；harness=0；`evidence/migration-verify.json` |
| 3 | Express 健康检查 | 匿名 GET `/api/health` → 200 | `logs/express-iso.out.log` |
| 4 | PC 前端构建和访问 | Vben `pnpm run build:naive` exit=0；dist 429 文件 7,825,276 bytes；index.html sha256 `c566ea...`；本轮未启动静态页浏览器访问（Playwright NOT_RUN） | build=0；`logs/vben-clean-build.log` |
| 5 | 核心 API 登录/权限/读写 | admin 登录 200 发 token；匿名受保护 401；manager `/api/core/users` 403；admin 200；`/api/hazards` `/api/accidents` `/api/violations` `/api/core/users` 读取均 200 | API 脚本 exit=0；`evidence/api-replay.json` |
| 6 | 隐患闭环 | 创建→整改→提交复查→复查→关闭全部 200；PG `hazards.id=3 status=closed` | 16/16 断言通过 |
| 7 | 事故登记和调查 | 创建→调查→整改→提交→验证→结案；PG `accidents.id=3 status=已结案`、调查行落库 | 同上 |
| 8 | 三违记录及审计 | 创建→整改→复核；PG `violation_records.id=2 status=已关闭` | 同上 |
| 9 | Outbox 生成/Worker 消费/失败重试 | 隔离 API 运行态查询 `pg_sync_outbox` 计数 0（该批次业务写入未生成）；本轮真实飞书禁用，Worker 消费/失败重试 **NOT_RUN**；单元/治理测试在全量 Jest 中通过（含 `r03-outbox-worker`、`r04-feishu-write-governance`） | Jest 166/166 |
| 10 | 服务重启持久性 | 停止 Express（端口 15853 监听=0）→重启→health 200；重启前后 `hazards=3, accidents=3, violation_records=2` 一致，id=3/3/2 状态可回读 | `logs/express-iso-restart.out.log` |
| 11 | 容器重建持久性 | **NOT_RUN**：本机无 Docker，未进行容器重建 | 诚实标记 |
| 12 | 数据库备份和恢复 | `pg_dump -Fc` exit=0，1,073,812 bytes，sha256 `72e1c1abab7cfd4abc0f3a5db8ccbb57984f4511692ea6f5066ba06ff45f2a49`；`createdb+pg_restore --exit-on-error` exit=0；对比 169 表/630 行全部 count+md5 一致，diff=0 | `logs/backup.log`、`logs/restore-verify.log`、`evidence/db-compare.json` |
| 13 | 关键失败场景和回滚 | 错误 DB 端口启动 exit=1，`DB_CONNECT_FAILED ECONNREFUSED 127.0.0.1:55999`，15859 未监听；迁移链 down/up 回滚还原一致 | `logs/fail-baddbport.log`、`evidence/migration-verify.json` |
| 14 | 全量回归 | **166 suites / 166 passed；2778 tests / 2778 passed；0 failed；Time 488.941s** | `logs/jest-full.log`、`evidence/jest-full.json` |
| 15 | 依赖/秘密扫描 | 见 `11-SECURITY-SCAN.md` | 扫描报告 |

## 4. 失败与未执行（禁止写成 PASS）

- Docker / Docker Compose 运行态：**NOT_RUN**（无 Docker；已给安装方案）。
- Compose 容器重建持久性：**NOT_RUN**。
- Playwright 本轮新增：**NOT_RUN**（源码与 FIX01 相同，沿用 FIX01 通过证据，见 README §5）。
- 真实飞书 Worker 消费/重试/死信：**NOT_RUN**（`FEISHU_SYNC_ENABLED=false`）。
- 真实 COS 附件读写/预签名：**NOT_RUN**（mock 存储）。
- 首次 Jest 166/166 加载失败与中断安装：失败日志已保留，不计通过；最终通过结果以第二次完整依赖下运行为准。
- 本机未执行任何生产写操作。

## 5. 清理

隔离 PG 端口 55433 与 Express 15853 为本轮测试进程，完成后可停止；独立目录位于 `F:\hse-sprint13-fix02\`，未触碰系统 5432 数据库、D 盘微信小程序、生产目录。