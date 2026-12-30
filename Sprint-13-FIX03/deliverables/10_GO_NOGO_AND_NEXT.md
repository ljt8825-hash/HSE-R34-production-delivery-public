# 10 生产发布 Go/No-Go 与下一轮最短关键路径

## 1. 生产发布 Go/No-Go 判定表（执行者证据视角，最终由 ChatGPT 判定）

| 门禁 | 判定 | 说明 |
|---|---|---|
| 代码候选冻结 | PASS | 唯一候选 SHA `81ccabe710d5ede34a52a8caead6ac9464175d6b`；Tree `7458e095c62c8d1dffb3a65a5f2b3e670b846e17` |
| 隐患事务 Outbox（真实 PG） | PASS | 20/20 集成断言；Outbox 失败回滚/幂等/重试/死信重放/并发/恢复通过 |
| 本机原生隔离部署回放 | PASS_WITH_GAPS | 原生 PG17+Express 通过；Docker/Compose、Playwright 浏览器 NOT_RUN |
| Docker Compose 运行态 | NOT_RUN | 本机与云端均无 Docker；未改虚拟化 |
| 数据库权威/迁移账本 | BLOCKED | 无生产 PG 只读访问；DBA 一次性请求待提交 |
| 腾讯云正式部署 | NOT_RUN | 仅完成只读盘点；云端 Node 20.20.2 不满足 Node>=22.18；无正式 HSE 候选部署 |
| 旧 H5 直写飞书写入口 | BLOCKED（P0 风险在线） | 旧 H5 活跃；小程序 `API_BASE` 仍指向旧 H5；替代入口未验证前不得关闭 |
| 历史凭据生产复用 | UNVERIFIED / 按潜在泄露处理 | 未获得生产复用核验证明；未扩权改史；轮换需授权 |
| **生产发布 Go/No-Go** | **NO-GO（当前不可发布生产）** | 需先关闭上述 BLOCKED/NOT_RUN 阻断；执行者不自行宣布 READY |

## 2. 剩余 P0 / P1 / P2

### P0（阻断生产上线）
1. **生产数据库权威未证明**：DBA 一次性只读包（04 节）未取得；无法确认 `pg_sync_outbox` / `external_record_map` / hazards/事故/三违/身份组织表、约束与迁移账本一致。→ 提交 DBA 请求并核对。
2. **生产部署未执行且运行时不符合**：云端为 Node 20.20.2（候选 engines >=22.18.0）、无 Docker/psql/生产 HSE 部署；需 ChatGPT 审核运维方案后准备独立 Node22 运行时/服务/环境文件并演练。→ 生产变更审批 + 实施 + 验证。
3. **旧 H5 直写飞书入口仍在线且承载业务**：旧 H5 Worker 直读写飞书多维表格，小程序仍依赖旧 H5 域名；需完成 Express 移动端 API 对齐、隔离回放、切换小程序、观察后关闭旧写入口。→ 不经替代验证不得关闭。
4. **历史测试凭据生产复用未知**：按潜在泄露处理；需外部只读核验生产/其他环境是否复用并形成轮换方案/执行授权。→ 安全阻断。

### P1（影响首批业务，可通过明确范围限制暂缓）
- 事故/三违飞书 Outbox/字段映射未定义：首批仅 PG+审计，不启用事故/三违飞书同步；待 ChatGPT/业务确认契约。
- 真实飞书网络调用未验证：仅模拟适配器；生产启用前需目标表白名单与真实适配器验证。
- Docker/Compose 运行态与容器重建未验证；Playwright 浏览器 E2E 未运行（环境无 Playwright/浏览器）。
- 云端 COS 私有附件与上传回调未做真实生产验证。
- 生产安全配置（secrets 注入、Nginx/HTTPS、systemd 隔离、连接池/资源/告警）未实施。
- 旧 H5/小程序历史巡查/三违数据回填对账方案未实施（暂缓）。

### P2（上线后完善）
- 附件上传事务加入 Outbox 的扩展。
- 高级 AI 自动判断/隐患 AI 填报、自动考核扣分、高级可视化/复杂统计。
- UI/体验优化、历史数据归档优化等。

## 3. 下一轮最短上线关键路径（按顺序）

1. **DBA 只读提取（第 1 优先，外部一次性）**：用户把 04 节 DBA 请求转交数据库负责人，一次性返回 Schema/约束/索引/迁移账本/权限/重复检查与哈希；ChatGPT 审核迁移矩阵，执行者据结果确认是否补充 DDL（禁止先迁移）。
2. **并行推进旧入口替代验证**：在隔离环境完成 Express `/api/mobile/*` 与小程序现有页面接口逐项回放（登录、巡查提交、隐患流转、三违/整改、上传、统计、权限）；准备双读对账；未通过前旧 H5 不关闭。
3. **生产运维变更方案与授权**：提交独立 Node22 运行时、目录/systemd/Nginx/HTTPS/secrets/健康检查/备份回滚变更单给 ChatGPT 审核；确认 Node 升级不影响旧 H5；准备可逆步骤。
4. **生产前演练**：在隔离环境用最终候选 SHA 重跑集成、备份恢复、回滚、启动 fail-closed；如取得 Docker 能力再补 Docker Compose 与容器重建证据。
5. **生产只读核验凭据复用与轮换**：安全核验生产/其他环境；如复用旧测试口令，按方案轮换并留审计。
6. **ChatGPT 独立验收 + 生产 Go/No-Go**：满足全部 P0 后由 ChatGPT 判定，再按生产发布审批执行部署/迁移/切流/旧入口关闭；执行者不自行宣布 PRODUCTION_READY。

## 4. 交付最终状态

`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE`

生产状态：`DATABASE_AUTHORITY_STATUS=BLOCKED`、`CLOUD_SERVER_OPERATIONAL_STATUS=READ_ONLY_INVENTORY_DONE — DEPLOYMENT_NOT_RUN`、`PRODUCTION_DEPLOYMENT_STATUS=NOT_RUN`、`PRODUCTION_RELEASE_READY=NO`。
