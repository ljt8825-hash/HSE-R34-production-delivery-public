# WP-C 本地预演部署与回滚手册

## 1. 组件与端口

| 组件 | 位置/参数 |
|---|---|
| 隔离 PG17 | `D:/PostgreSQL/17/bin`；数据目录 `F:/hse-preproduction-02/pg/data`；`127.0.0.1:55432`；用户 `postgres`；trust 本地认证 |
| 候选代码 | `F:/hse-preproduction-02/worktrees/code`（分支 `integration/hse-unified-preproduction-02`，HEAD `12b8f0b11dd061136fa7da2347e0b52c042286a9`） |
| 预演 Express | `127.0.0.1:5699`，`NODE_ENV=development`，本地合成 DB/JWT/微信 mock 配置；当前已停止 |
| 对象存储 | mock 驱动，不连接真实 COS |
| 日志 | `F:/hse-preproduction-02/evidence/`、`F:/hse-preproduction-02/logs/` |

## 2. 启动/停止步骤（本机隔离，仅复现用）

```powershell
# 启动隔离 PG（若未运行）
& 'D:\PostgreSQL\17\bin\pg_ctl.exe' -D 'F:\hse-preproduction-02\pg\data' -l 'F:\hse-preproduction-02\evidence\pg-server.log' start

# 启动候选 Express（使用本地合成配置；不要指向生产）
Set-Location 'F:\hse-preproduction-02\worktrees\code\server'
$env:PORT='5699'; $env:NODE_ENV='development'
$env:DB_HOST='127.0.0.1'; $env:DB_PORT='55432'; $env:DB_NAME='test_hse_preproduction_02'; $env:DB_USER='postgres'
$env:DB_PASSWORD='<本地合成非空值>'; $env:JWT_SECRET='<本地合成长值>'; $env:JWT_REFRESH_SECRET='<本地合成长值>'
$env:WECHAT_MOCK_LOGIN_ENABLED='true'; $env:WX_MINIPROGRAM_APPID='wx_local_preprod_mock'
$env:ATTACHMENT_STORAGE_DRIVER='mock'; $env:COS_BUCKET='local-preprod-bucket'; $env:COS_MOCK_BASE_URL='http://127.0.0.1:5698'
node app.js

# 停止
Stop-Process -Id (Get-Content 'F:\hse-preproduction-02\logs\server.pid')
& 'D:\PostgreSQL\17\bin\pg_ctl.exe' -D 'F:\hse-preproduction-02\pg\data' stop
```

## 3. 回滚方案（本地）

1. **服务回滚**：停止 5699 进程；无需恢复本机其他服务。
2. **数据库回滚**：本轮所有改动仅在本地隔离库，不影响生产；需要回滚时停止 PG 后删除/重命名 `F:/hse-preproduction-02/pg/data` 即可重新 initdb，不影响 `F:/hse-local-test/pgdata`（55437 旧测试集群，本轮未修改）。
3. **代码回滚**：`git -C F:/hse-preproduction-02/worktrees/code reset --hard c0f23a1810c6e1326b097c6a7ffd2e263e110936`（仅本地隔离 worktree；远端候选分支 `integration/hse-unified-preproduction-02` 可单独删除，不影响原候选分支 `integration/hse-sprint13-fix06-acceptance03-candidate`）。
4. **迁移回滚**：011 增量迁移在 `migrations-up.log` 中有对应回滚/重放脚本；本轮仅本地执行，未在生产执行。生产若需执行必须先提交影响分析、锁表评估、备份与回滚审批。

## 4. 禁止事项

- 禁止把本地 `DB_*`/mock 微信配置复制到生产；
- 禁止在腾讯云生产主机直接运行本地 `run-migrations.cjs`；
- 禁止用本地通过结果替代生产 PG 兼容性验证。
