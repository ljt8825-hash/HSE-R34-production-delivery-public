# WP-B 正式 PostgreSQL 真实位置定位（HSE-PREPRODUCTION-AND-PG-DISCOVERY-02）

## 1. 结论摘要

**生产主机侧：未发现 PostgreSQL 实例、客户端或连接配置。**
**腾讯云账号级：无法查询（`CLOUD_INVENTORY_BLOCKED`），不能据此判定“腾讯云没有 PostgreSQL”。**
当前可验证状态：`PRODUCTION_POSTGRESQL_INSTANCE=UNKNOWN_CLOUD_INVENTORY_BLOCKED`；主机/部署配置侧为 `NOT_FOUND_ON_HOST`。

## 2. 已执行检查（全部只读）

| 范围 | 检查结果 | 证据 |
|---|---|---|
| 生产主机系统 | Ubuntu 22.04.5 LTS，2 vCPU，3.6 GiB 内存，无 swap，磁盘可用约 50G（上一轮盘点值，本轮复核主机状态正常） | `evidence/WP-A-WP-B-prod-readonly-02.log`、上一轮 `WP-B-PRODUCTION-SERVER-INVENTORY.md` |
| PG 二进制/进程 | `psql=MISSING`、`postgres=MISSING`、`pg_ctl=MISSING`、`pg_dump=MISSING`、`postgres_process=NONE` | `evidence/WP-A-WP-B-prod-readonly-02.log` |
| 端口监听 | 22/53/80/443/8787/8790；无 5432 | 同上 |
| `h5-mobile.service` | active；`/usr/bin/node /opt/h5-mobile/node/server.mjs`；`PORT=8787`、`BIND=127.0.0.1` | 上一轮服务盘点 + 本轮补采 |
| `/etc/h5-mobile/h5-mobile.env` | `root:www-data 0640`，通过 `sudo -n` 只输出键名；键名仅见 `FS_*`、`CF_ALLOWED_ORIGINS`、`JWT_VERIFY_SECRET`、`WORKER_SESSION_SECRET` 等，**无 `DB_*`、`PG*`、`DATABASE_URL`** | `evidence/WP-A-WP-B-prod-readonly-02.log` |
| `/opt/h5-mobile` 实际运行代码 | 旧 H5 → 飞书直写；Worker 关键字 `feishuAdapter` 命中 14、`bitable` 22；`postgres/DATABASE_URL/outbox` 均为 0 | 上一轮 raw + 本轮补采 |
| 生产部署目录中的配置模板 | `/opt/hse-candidate/releases/fix05-*`、`fix06-*`、`/opt/hse-readonly` 仅见 `.env.example`/`deploy/.env.production.example`，不是生产运行配置 | `evidence/WP-A-WP-B-prod-readonly-02.log` |
| 腾讯云主机元数据 | 只读访问实例元数据：`instance-id=ins-f5tys1qb`；region/zone 接口返回 404，未取得地域字段 | 同上 |
| 云端凭据存在性 | `/home/ubuntu/.tccli`、`.tencentcloud`、`/root/.tccli`、`/root/.tencentcloud` 均不可用；主机无 `tccli`；本机 Windows 无 `tccli`、无 `TENCENTCLOUD_*` 环境变量 | 同上 + 本机环境检查 |
| `/opt/hse-readonly` | 代码只读镜像，HEAD `33c820a2ccca0a1d738546cfc0ade9da475c7cf3`，不连接 PostgreSQL，不是生产业务后端 | 上一轮 + 本轮 |

## 3. 正式 PG 判定分类

- **主机本机 PostgreSQL：不存在（已验证事实）**。
- **现有生产配置中的 PG 连接：不存在（已验证事实，仅基于 `/etc/h5-mobile/h5-mobile.env` 键名和进程检查）**。
- **腾讯云账号内是否已存在云数据库 PostgreSQL 实例：未知（外部阻断）**。原因：当前执行环境没有腾讯云只读凭据/CAM 授权，无法调用 `DescribeDBInstances`、VPC/子网/安全组查询。
- **开发/测试/历史遗留数据库：** 本机存在隔离测试 PG17（`127.0.0.1:55432`）与旧测试集群（`127.0.0.1:55437`），均为本地测试用途，不是生产库；本轮未连接任何腾讯云数据库。
- **候选项目部署目标：** 候选代码已具备 `DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD`、`DATABASE_URL` 等配置入口；未在生产环境发现对应正式配置，候选也尚无已审批的生产部署。

## 4. 对下一阶段的直接结论

1. 不能以“生产 VM 没有 5432”宣布腾讯云无 PostgreSQL；必须先获得腾讯云账号只读 CAM 权限或由所有者提供实例清单。
2. 若账号下存在实例：取得只读数据库账号后，执行本包 `WP-C-READONLY-SQL.sql`，再完成上一轮 `WP-C-PRODUCTION-PG-SCHEMA-AUDIT.md` 的真实生产兼容性结论。
3. 若账号下不存在实例：按 `WP-B-READONLY-ACCESS-REQUIREMENTS.md` 的资源建议另行申请创建，不得在未审批情况下创建或产生费用。
4. 本轮所有本地 PG17 结果只证明**候选迁移/服务逻辑在隔离环境可运行**，不替代生产兼容性验证。
