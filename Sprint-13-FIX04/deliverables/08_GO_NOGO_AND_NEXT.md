# 08 生产 Go/No-Go、阻断清单与最短上线路径

## 1. 最终状态判定（独立字段）

| 状态项 | 判定 |
|---|---|
| CODE_CANDIDATE_READY | **PASS**（唯一候选 `1dabd89797bd76d5ce440e65ec4aa3c6905c7b34`） |
| DATABASE_AUTHORITY_PASS | **EXTERNAL_BLOCKED**（无生产 PG 只读入口/生产权威输出） |
| LOCAL_DEPLOYMENT_PASS | **PASS**（原生 PG17 + Express 候选隔离验证；Docker NOT_RUN） |
| CLOUD_SERVER_INVENTORY_PASS | **PASS**（只读盘点完成） |
| MOBILE_API_MIGRATION_PASS | **PASS_WITH_GAPS**（接口静态 + 隔离 PG 21/21 联调；真机/微信开发者工具 NOT_RUN） |
| LEGACY_H5_CUTOVER_READY | **NO**（旧 H5 仍在线直写飞书；替代入口生产切换回滚未验证） |
| CREDENTIAL_AUDIT_STATUS | **PARTIAL — EXTERNAL_BLOCKED**（生产 env 未匹配已知测试字符串；DB 用户层未核验） |
| PRODUCTION_DEPLOYMENT_READY | **NO / NOT_RUN** |
| PRODUCTION_RELEASE_READY | **NO** |

**生产上线 Go/No-Go 建议：NO-GO（待 ChatGPT 独立审核）**。本轮没有执行任何生产部署/变更。

## 2. P0 阻断（必须消除后方可 Go）

1. **生产数据库权威（DATABASE_AUTHORITY_STATUS=EXTERNAL_BLOCKED）**  
   需要 DBA 按 `09_DBA_READONLY_REQUEST.md` 一次性交付 `dba-readonly-extract.txt` 与 `prod-schema-fingerprint.json`；确认核心迁移/`pg_sync_outbox`/`external_record_map`/身份表结构、唯一约束、角色权限和 8 项 pending-approval 迁移状态；在此之前不得执行任何生产迁移。
2. **生产部署与运行环境（PRODUCTION_DEPLOYMENT_STATUS=NOT_RUN）**  
   生产服务器仍为 Node v20.20.2、无 Docker/psql；候选要求 Node >=22.18.0。需 ChatGPT 审核 `03_WP-B_CLOUD_AND_DEPLOYMENT.md` 中的变更单后，执行 `deploy/fix04/deploy-candidate.sh`（并行装 Node22、独立 `/opt/hse-candidate`、独立 `hse-candidate.service` 127.0.0.1:8791、独立 `/etc/hse-candidate.env`），以 Nginx 新站点模板切流并保留旧 H5/回滚。
3. **旧 H5 直写飞书与 D 盘旧小程序（LEGACY_H5_CUTOVER_READY=NO）**  
   旧 H5 `/opt/h5-mobile` 目前仍在线写飞书；仓库内已 v1 化小程序接口 32/32 匹配且隔离联调 21/21，但真实微信端与生产切换未验证。必须先完成微信开发者工具/真机联调→小程序发布/切 `API_BASE` 到 Express→真实流量观察→回滚演练，最后由 ChatGPT 审批关闭旧写入口；不得提前关闭。
4. **生产凭据复用与轮换（CREDENTIAL_AUDIT_STATUS=PARTIAL — EXTERNAL_BLOCKED）**  
   生产 env 对 4 个已知历史测试字符串均未命中，但生产 PG 用户口令/历史公开日志/旧 H5 高权限飞书凭据未完全核验；按潜在泄露处理，需 DBA 只读核验角色并用独立强随机 JWT/DB 凭据；旧 H5 切换后轮换飞书应用密钥/旧 JWT。

## 3. P1（影响首批但可明确暂缓/限制）

- 事故/三违飞书 Outbox 扩展：`P1_DEFERRED`，需真实飞书表字段契约后再评审扩展（详 `05`），当前不影响 PG 正式存储；
- 既有 `sprint04-mobile-v1.pg.integration.test.js` fixture 使用已删除的 `employee.department` 列，测试仍 FAIL（旧 fixture 兼容问题，不是服务接口失败）；建议下一轮仅更新 fixture 到当前组织 schema，保持原断言；
- 移动端真实微信开发者工具/真机 E2E 未运行（NOT_RUN）；
- Docker/Compose 运行态、容器重建未执行（NOT_RUN，本机/云端均无 Docker，且不得擅自改虚拟化/重启）；
- 生产 Nginx/HTTPS 证书与域名切换、监控告警、COS 私有附件（目前隔离验证使用 mock 存储）待生产变更审批后实施。

## 4. P2（上线后或非关键完善）

- 历史飞书数据回填/对账、自动考核扣分、AI 自动判断、高级可视化/统计分析；
- 生产日志集中化与告警阈值细化、性能与连接池压测。

## 5. 下一轮最短上线关键路径

1. **立即外部请求**：向 DBA 发 `09_DBA_READONLY_REQUEST.md`（一次交付，不拆轮次）；并行由 ChatGPT 审核生产变更单（Node22 并行安装 + 候选服务 + Nginx 新站点 + 独立 env）。
2. **生产只读核验**：拿回生产 SQL/指纹后按 02 矩阵逐条比对，确认无危险 DDL 冲突/重复数据/权限放大；若通过，`DATABASE_AUTHORITY_PASS` 可升级。
3. **生产预发布**：按批准的部署脚本启动独立 `hse-candidate`（先不切 Nginx/不连生产写库），验证 `/api/health`、登录、只读接口、备份恢复；确认旧 H5/8790 不受影响。
4. **小程序真实端联调与切换**：用候选仓库已 v1 化小程序在开发者工具/真机完成 32 接口联调，按审批切换域名与发布；仅在替代入口验证后按方案关闭旧写入口并轮换凭据。
5. **最终 Go/No-Go**：ChatGPT 逐项验收生产证据后独立决定，执行方不自行宣布生产 READY。