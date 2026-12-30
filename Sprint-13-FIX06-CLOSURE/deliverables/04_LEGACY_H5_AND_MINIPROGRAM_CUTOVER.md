# 04 旧 H5 与小程序切换准备复核报告

## 0. 状态与边界

- `LEGACY_H5_CUTOVER=NOT_READY`
- 本轮只读盘点，未修改 `/opt/h5-mobile`、未修改正式 Nginx/systemd、未关闭旧 H5、未修改 `D:\WeChatProjects\miniprogram-1`、未覆盖 D 盘项目、未发布小程序、未执行真机验证、未执行历史数据回填。
- 旧 H5 仍在线：`h5-mobile.service` active，`127.0.0.1:8787`，Nginx `njbkxxhpt.cn / www.njbkxxhpt.cn` 当前 `location / → http://127.0.0.1:8787`。

## 1. 旧 H5 仍在使用的飞书写入口（直写飞书）

旧 H5 的 `server.mjs` 将 `/api/*`、`/wps/*` 交给兼容层 `worker/deploy.js`；该层使用 `FS_APP_TOKEN`、`FS_APP_SECRET`、飞书表 ID 与飞书 drive media 写入，不连接 PostgreSQL。以下为实际路由中会写飞书或修改飞书表的接口，以及 Express `/api/mobile/v1/*` 的目标替代：

| # | 旧 H5 写接口 | 旧 H5 飞书写入目标/行为 | Express v1 替代接口 | 首批范围/备注 |
|---:|---|---|---|---|
| 1 | `POST /wps/records/create` | 创建主台账记录（历史代理，验 `JWT_VERIFY_SECRET`） | `POST /api/mobile/v1/patrol/submit`（移动端主台账替代）；无任意 records 通用代理 | 旧代理需先确认零调用后随旧 H5 下线；不得迁移到 PG 以外 |
| 2 | `POST /api/mobile/auth/password` | 更新身份表密码哈希/改密时间字段 | `POST /api/mobile/v1/account/password` | 已具备替代 |
| 3 | `POST /api/mobile/upload` | 飞书 drive media 上传图片 → `file_token` | `POST /api/mobile/v1/attachments`；`GET /api/mobile/v1/attachments/:id/url` | 改为对象存储 COS + PG 元数据，不直写飞书 |
| 4 | `POST /api/mobile/patrol/submit` | 写飞书「H5员工日常不安全行为台账」主台账（可能串行触发派发写入） | `POST /api/mobile/v1/patrol/submit` | 已具备替代 |
| 5 | `POST /api/mobile/patrol/attach` | 更新主台账记录照片附件字段 | `POST /api/mobile/v1/patrol/attach`（附件走 attachments） | 已具备替代 |
| 6 | `POST /api/mobile/assign` | 更新主台账指派人/派发链路字段 | `POST /api/mobile/v1/assign` | 已具备替代 |
| 7 | `POST /api/mobile/assign/complete` | 更新主台账待办完成字段 | `POST /api/mobile/v1/assign/complete` | 已具备替代 |
| 8 | `POST /api/mobile/hazard/submit` | 写飞书隐患表（`FS_HAZARD_TABLE_ID`） | `POST /api/mobile/v1/hazard/submit` | 首批核心 |
| 9 | `POST /api/mobile/hazard/assign` | 更新飞书隐患表指派字段 | `POST /api/mobile/v1/hazard/assign` | 首批核心 |
| 10 | `POST /api/mobile/hazard/rectify` | 更新飞书隐患表整改字段 | `POST /api/mobile/v1/hazard/rectify` | 首批核心 |
| 11 | `POST /api/mobile/hazard/review` | 更新飞书隐患表验收/关闭字段 | `POST /api/mobile/v1/hazard/review` | 首批核心 |
| 12 | `POST /api/mobile/wx/bind` | 更新身份表微信推送 UID 字段（绑定/解绑） | 无 `/api/mobile/v1` 精确等价；小程序微信身份绑定走 `/api/wechat-auth/bind` | WxPusher 推送绑定不纳入首批；不得保留直写飞书作为正式业务写入口 |
| 13 | `POST /api/mobile/training/submit` | 写飞书培训记录（日常培训等） | `POST /api/mobile/v1/training/submit` | 培训不在首批范围（暂缓） |
| 14 | `POST /api/mobile/training/onboard/submit` | 写飞书入职培训记录 | `POST /api/mobile/v1/training/onboard/submit` | 培训不在首批范围（暂缓） |
| 15 | `POST /api/mobile/training/review` | 写飞书培训审核记录 | `POST /api/mobile/v1/training/review` | 培训不在首批范围（暂缓） |

说明：
- `POST /api/mobile/hazard/ai-fill` 仅调用外部视觉模型并返回辅助字段，不写飞书业务表；属于 AI 辅助，不在首批上线必需范围；不得作为最终合规状态决定依据。
- 读取类旧接口（`/api/mobile/me`、`org/*`、`roster`、`geo/regeo`、`patrol/meta|records`、`hazard/list|detail|assignable|todos`、`inbox`、`dispatched`、`summary`、`wx/status`、`photo` 等）不直接写飞书；切换后也必须改由 Express + PG/COS 提供。
- 结论：旧 H5 仍存在绕过 Express/PG 的正式业务直写路径；在替代入口完成真机验证与审批切换前，**禁止关闭旧 H5、禁止删除旧路由**。

## 2. 旧 H5 与 Express 移动端 API 差异

- 旧 H5：前缀 `/api/mobile/*`（无 `v1`）+ `/wps/records/create`，数据源/写入目标为飞书多维表格；Session 使用 `WORKER_SESSION_SECRET`。
- Express 候选：公开登录 `POST /api/mobile/auth/login`；微信认证 `POST /api/wechat-auth/login|bind|refresh|unbind`（及 admin unbind）；受保护业务 `/api/mobile/v1/*`，统一 JWT + `mobileAuthGuard`，写入 PostgreSQL 并在同事务写 `pg_sync_outbox`，Worker 异步幂等同步飞书只读副本。
- 兼容差异：旧 `GET /api/mobile/me` → `/api/mobile/v1/me`；旧 `POST /api/mobile/upload` → `/api/mobile/v1/attachments`；旧 `GET /api/mobile/photo?ft=` → `/api/mobile/v1/attachments/:id/url`；旧 `auth/password` → `/api/mobile/v1/account/password`。响应同时提供顶层兼容字段与 `data` 字段，但客户端仍须使用 v1 路径与字段合同。
- 现状缺口：Express 尚无 `wx/bind`（WxPusher）与 `/wps/records/create` 通用代理的等价实现；前者不在首批，后者需确认零调用后随旧 H5 下线。Express v1 的上述 33 个路径与小程序调用已在隔离 PG 的 FIX06 `mobile-v1-replay.cjs` 21/21、并发专项 11/11 等证据中有支撑，但尚未做真实微信真机/生产域名联调。

## 3. D 盘原有小程序只读盘点与复用评估

### 3.1 只读事实

- 路径：`D:\WeChatProjects\miniprogram-1`（项目配置 appid `wx95fb0d2562b4e5a3`，`miniprogramRoot=miniprogram/`）；本轮未写入任何文件、未重新构建、未覆盖。
- 旧配置 `miniprogram/utils/config.ts`：`export const API_BASE = 'https://njbkxxhpt.cn'`（硬编码生产域名）。
- 旧请求封装 `utils/request.ts`：`API_BASE + path`；上传固定 `API_BASE + '/api/mobile/upload'`；取图固定 `API_BASE + '/api/mobile/photo?ft=...'`。
- 源码中实际出现的旧 `/api/mobile/*` 路径共 **34 个**（去重）：`assign`、`assign/complete`、`auth/login`、`auth/password`、`dispatched`、`hazard/{ai-fill,assign,assignable,detail,list,rectify,review,submit,todos}`、`inbox`、`me`、`org/subordinates`、`patrol/{attach,meta,records,submit}`、`photo`、`roster`、`summary`、`training/{detail,inspect/candidates,list,onboard/candidates,onboard/submit,review,submit,summary,todos}`、`upload`。

### 3.2 复用评估结论

- 仓库候选 `miniprogram/` 为同一项目（同 appid、同 `project.config.json` 结构/构建插件）的 v1 迁移版本，而不是另起项目：其源码已全部切到 `/api/mobile/v1/*`（33 个 v1 路径）与 `/api/wechat-auth/*`（5 个认证路径：login/bind/refresh/unbind + admin/unbind 由服务端），且 `miniprogram/api/client.ts` 对旧 `/api/mobile/*`（非 v1）、绝对 URL、`..` 路径穿越做本地拒绝，上传固定 `/api/mobile/v1/attachments`。
- **优先复用结论**：后续切换应复用候选仓库 `miniprogram/` 版本作为发布来源，不修改/不覆盖 D 盘旧项目；D 盘旧项目保留为回滚参考与差异比对基线。正式切换前需在微信开发者工具对两份项目做只读 diff 审计，确认页面、权限菜单、字段映射一致后再以候选仓库版本走体验/发布流程。

## 4. API_BASE 切换所需改动（未执行）

1. **小程序工程来源**：使用候选 `integration/hse-sprint13-fix06-release-candidate` 的 `miniprogram/`（含 v1 guard），不直接修改 D 盘项目。
2. **构建配置**：候选 `miniprogram/utils/config.ts` 默认 `env='local'`、`productionEnabled=false`，严禁本地/测试访问生产域名；生产发布必须使用 `env='production'` + `productionEnabled=true` + `productionApiBase='https://njbkxxhpt.cn'`，且运行时 `envVersion` 必须为 `release`，否则 fail-closed。
3. **域名/Nginx 路径隔离（生产配置变更，需独立审批）**：当前 `njbkxxhpt.cn` 的 `location /` 全部反代到旧 H5 `127.0.0.1:8787`；仅把小程序的 `API_BASE` 设为该域名并不能到达 Express `8791`，且旧 H5 没有 `/api/mobile/v1/*` 与 `/api/wechat-auth/*`。
   - 方案 A（同域分流）：审批后在正式 Nginx 增加精确 `location ^~ /api/mobile/v1/` 与 `location ^~ /api/wechat-auth/`（以及必要的健康检查）代理到独立候选 `127.0.0.1:8791`，其余路径继续旧 H5；配置必须备份、校验、可一键恢复。
   - 方案 B（独立 API 域名）：为 Express 配置独立 HTTPS 域名并加入微信后台 `request/uploadFile/downloadFile` 合法域名，避免同域路由混用。
   - 两种方案本轮均未执行，不得在审批前改正式 Nginx。
4. **微信后台合法域名**：确认 `https://njbkxxhpt.cn`（或独立 API 域名）为 request/uploadFile/downloadFile 合法域名，TLS 证书有效、不能带路径；如采用方案 A 仍需确认 `/api/mobile/v1/attachments` 上传域名合法。
5. **真机/体验入口**：候选配置在 develop/trial 下只能用 local/test 私网地址；生产 HTTPS 域名只能在 release 环境生效。必须按发布流程制作体验/正式版本验证，不得通过关闭校验或硬编码绕过。

## 5. 真机验证清单（登录、员工绑定、组织权限、隐患闭环、附件上传）

> 本轮未执行真机验证；以下为切换前必须逐项签字确认的最小清单。每项均需同时核验 HTTP 结果、Express 访问日志、PG 业务表、`pg_sync_outbox`、`sys_operation_log`，并确认未访问旧 H5 `/api/mobile/*` 与飞书直写 API。

| 类别 | 验证项 | 通过标准 |
|---|---|---|
| 登录 | 已绑定微信用户 `wx.login` 换登录态 | `/api/wechat-auth/login` 成功，返回 JWT 与用户信息；`/api/mobile/v1/me` 可用；无旧 H5 请求 |
| 登录 | 首次未绑定用户 | 返回 bind ticket 流程，不泄露 openid/JWT；绑定前无法访问受保护 v1 接口 |
| 登录 | 已停用用户、无 employee_id/employee_code、离职员工 | 移动端 guard fail-closed 403；不签发/不授权业务访问 |
| 登录 | token 刷新、登出、失效 token | refresh 正常轮换；unbind/logout 后旧 token 不可继续访问 |
| 员工绑定 | 正确凭据绑定员工账号（以实际绑定表单/服务端合约为准） | 绑定成功写入微信绑定表，`/me` 返回正确 employeeCode/org；审计记录完整 |
| 员工绑定 | 重复绑定/已绑定其他微信/已绑定其他账号 | 409 冲突错误码；不覆盖既有绑定；管理员解绑受权限保护 |
| 组织权限 | 普通巡查员、安环管理部人员、乡镇/班组管理者、管理员 | `/me` 菜单权限、`/roster`、`/org/subordinates`、`/hazard/list` 数据范围符合组织权限；越权查询/操作返回 403/404 不泄露 |
| 组织权限 | 跨乡镇/跨部门访问他人隐患、待办、附件 | 均被拒绝；无横向越权 |
| 隐患闭环 | 登记隐患（含 `client_request_id`） | 写入 PG `hazards`、审计/版本/Outbox 同事务；重复提交幂等不重复建单 |
| 隐患闭环 | 指派 → 整改 → 复核通过 → 关闭 | 状态迁移、操作人权限、归属校验、Outbox revisions 连续；关闭后再次操作被拒绝 |
| 隐患闭环 | 复核退回 → 重新整改 → 再复核 | 退回状态正确；旧 pass 重放返回冲突，不覆盖新状态 |
| 隐患闭环 | 并发/重复点击（两人同时复核/指派，或重复提交） | 仅一个成功，其余 409/幂等；数据库最终状态、Outbox、审计一致（隔离 PG 并发 11/11 已支撑，真机需复验前端行为） |
| 附件上传 | 拍照上传到 `/api/mobile/v1/attachments` | HTTP 201 + `success`；PG `biz_attachments` 元数据、COS 对象存在；无 `/api/mobile/upload` 调用 |
| 附件上传 | 鉴权取图/跨用户越权/失效附件/超限文件/非法类型 | 本人或授权范围可读；越权被拒；错误类型/超大文件有明确失败提示；无飞书 token 依赖 |
| 全局观测 | 灰度窗口观测 | Express 无旧路径兜底、无编译直连飞书/DB 的客户端；Outbox 积压/重试/死信有监控；错误率、登录失败率、提交成功率达标 |

## 6. 切换前数据迁移与历史记录回填方案（未执行）

**原则**：旧 H5 飞书表是历史数据源，只读导出；PG 是切换后唯一正式业务底座；任何回填必须先隔离演练、可审计、可重复、可停止；不得直接在生产写入未经审核的数据。

1. **范围盘点**：旧飞书主台账（`FS_LEDGER_TABLE_ID` 对应「H5员工日常不安全行为台账」）、隐患表（`FS_HAZARD_TABLE_ID`）、身份表（`FS_IDENTITY_TABLE_ID`）、花名册/组织源（`FS_ROSTER_TABLE_ID` 等）与巡查生产表（`FS_PATROL_PRODUCTION_TABLE_ID`）；逐表导出只读快照（字段清单、记录数、更新时间、附件 `file_token`/文件名/大小映射）。
2. **身份与组织回填**：以手机号+员工编号为业务键映射 `users`/`employee`/组织关系；密码哈希仅按现有安全方案迁移或要求用户重置，不在公开材料输出哈希；对重复手机号/无员工编码数据生成异常清单，不自动合并。
3. **历史隐患/巡查记录回填**：
   - 建立字段映射（旧飞书表列 → `hazards` 及巡查任务目标表字段；状态映射 `待整改/processing`、`待验收/pending_review`、`已关闭/closed` 等按业务确认）；
   - 每条历史记录生成稳定幂等键（建议 `source=feishu_legacy` + 表 ID + 飞书 record_id），写入 `external_record_map`/迁移批次标记，重复执行不重复插入；
   - 历史记录的状态、原登记人/责任人、时间、整改/复核历史映射为对应业务字段及审计/版本记录；无对应员工的历史人员进入待认领清单，不伪造用户；
   - 在隔离 PG 以导出快照做全量 dry-run：对比记录总数、各状态计数、关键字段非空率、重复键计数、抽检明细；差异为 0 后才允许申请生产回填审批。
4. **历史附件回填**：从旧飞书只读下载历史附件到临时加密区，校验大小/哈希后上传 COS，写入 PG `biz_attachments` 并建立旧 `file_token` → 新附件 ID 映射；失败记录进入补偿清单，不回填残缺记录；由 Worker 异步生成飞书只读展示映射（如首批范围需要）。
5. **Outbox 与审计**：历史回填如仅迁入 PG 正式数据，需明确是否生成 Outbox 同步事件（避免把历史数据重复写回飞书）；另建迁移审计批次，记录操作者/时间/数量/校验摘要。`external_record_map` 中旧记录映射需保留，防止 Worker 误判新记录重复。
6. **切换窗口**：先冻结旧 H5 写入（只读窗口，需审批）→ 做最终增量导出与差异校验 → 完成回填 → 开放 Express 新写入 → 观察；冻结期间旧入口只读或提示维护，不丢失用户提交。
7. **验收标准**：回填后 PG 记录总数/状态分布/隐患闭环数与源快照一致；重复键=0；附件可读率 100%；关键审计、Outbox 无异常；未修改任何旧飞书历史记录。

## 7. 切换与失败回滚步骤（方案，未执行）

### 切换步骤（需变更审批）
1. 保留旧 H5 进程/配置/`/opt/h5-mobile`/Nginx 原配置快照（仅记录哈希和备份路径，不复制密钥到公开包）；备份生产 PG（如已授权且存在）。
2. 预先完成隔离 PG 联调与真机清单（上述第 5 节）；确认生产只读 Schema 核验已完成、迁移已批准。
3. 按审批窗口执行 Nginx 路径分流/独立 API 域名变更，先灰度一个小范围/少量测试账号；监控 Express `/api/health`、请求日志、PG 写入、Outbox 积压、错误率。
4. 发布/灰度小程序 v1 版本；核验所有业务请求命中 `/api/mobile/v1/*` 或 `/api/wechat-auth/*`，数据只进 PG（`hazards`/`patrol`/`biz_attachments`/`sys_operation_log`/`pg_sync_outbox`），飞书仅由 Worker 异步更新。
5. 稳定观察满足准入标准并获审批后，才可下线旧 H5 写入路径；下线前确认 `/wps/records/create`、`/api/mobile/wx/bind`、旧 `/api/mobile/*` 无业务流量或已明确废弃。

### 失败回滚步骤
1. 触发条件：登录/绑定失败率异常、跨权限泄露、业务写入失败、Outbox 持续积压、附件不可用或数据不一致；任一触发立即停止灰度/停止继续放大。
2. 恢复小程序上一已批准版本（旧 `API_BASE` 或回滚发布版本）；撤销 Nginx 路径分流（恢复旧 H5 全量 `/` 代理）或关闭新 API 入口；保留旧 H5 服务始终 active，确保用户可立即回到旧入口。
3. 停止候选/新入口写入，不删除 PG 已写入数据；记录切换窗口内新入口与旧入口可能产生的双写/漏写清单，按 `client_request_id`/时间窗口补偿；旧 H5 恢复后核验主台账/隐患表可读写。
4. 回滚后保留日志与证据，不清理失败日志；重新回到隔离环境修复并重新走验证/审批。

## 8. 结论

- 旧 H5 读盘点、飞书写入口与替代接口对照、切换/回滚方案已完成；但真机微信验证、生产域名/Nginx 分流变更、历史数据回填和旧 H5 下线均未执行，且生产 PG 权威 Schema 尚未取得，因此 `LEGACY_H5_CUTOVER=NOT_READY`。旧 H5 保持 active。
