# HSE-R33 生产就绪与凭据轮换状态

- 生成日期：2026-12-28
- R33 代码候选：`a53bd9c3f6df47f0f1280e180d627d169794d59d`
- **生产准入：`NOT_READY`**

## 1. 当前树与历史凭据

| 项目 | 状态 | 证据 |
|---|---|---|
| R33 候选树全量扫描 | 0 findings，exit 0，7048 文件，72,542,995 bytes | `evidence/r33/credentials/r33-candidate-scan.json` |
| R33 公开本地 staging 扫描 | 0 findings，exit 0；统计见对应 JSON | `evidence/r33/credentials/r33-public-local-scan.json` |
| R33 公开远端最终扫描 | 唯一权威记录 | `release/HSE-R33-REMOTE-VERIFICATION.json > publicCredentialScan` |
| Git 历史 | 保留，未重写 | 不修改历史；历史分类沿用 R29 盘点 |
| 当前树真实凭据字面量 | 0 findings | 候选/公开最终远端扫描均为 0 |
| 测试假值与占位符 | 仅 `TEST_ONLY_*` 或严格占位符；无宽泛豁免 | R33 139/139 正反向测试 |

历史凭据类别（管理员默认口令、数据库口令字面量、云/通用密钥字面量、供应商令牌/私钥特征）继续保留在 Git 历史中作为审计证据；历史提交中的字面量**不得视为已失效**，必须通过生产轮换处置。

## 2. 生产凭据实际轮换状态

| 凭据类别 | 轮换状态 | 说明 |
|---|---|---|
| 生产 PostgreSQL 应用口令 | **NOT_EXECUTED** | 未修改数据库账号/口令，未验证旧口令失效或新口令可用 |
| 管理员账号默认口令 | **NOT_EXECUTED** | 未修改生产账号 |
| JWT / 会话签名密钥 | **NOT_EXECUTED** | 未修改生产环境变量/密钥 |
| Worker Session / 验证密钥 | **NOT_EXECUTED** | 未修改 Cloudflare Worker 配置 |
| 飞书应用凭据 | **NOT_EXECUTED** | 未修改飞书配置 |
| WPS 开放平台凭据 | **NOT_EXECUTED** | 未修改 WPS 配置 |
| COS 访问密钥 | **NOT_EXECUTED** | 未修改云存储配置 |
| 微信小程序凭据 | **NOT_EXECUTED** | 未修改小程序配置 |

汇总：`status=NOT_EXECUTED_EXTERNAL_DEPENDENCY`，**`rotatedCredentials=0`**，`oldCredentialInvalidationVerified=false`，`newCredentialUsabilityVerified=false`。未获项目所有者明确授权，本轮未修改任何生产密钥、账号或配置，未将未执行项标记为完成。

## 3. 轮换执行顺序（待所有者授权，本轮未执行）

1. 冻结轮换窗口与变更单，确认责任人和回滚联系人；记录当前生产配置版本但不输出明文。
2. 生成新凭据并写入生产密钥存储/环境变量（不提交 Git、不写入日志）。
3. 先轮换数据库应用账号口令（按数据库角色兼容路径），验证应用连接与健康检查，再使旧口令失效。
4. 轮换 JWT / Worker Session / 验证密钥，双密钥过渡窗口内验证新签发与新验签，再禁用旧密钥并强制旧会话失效。
5. 依次轮换飞书、WPS、COS、微信等外部供应商凭据；每类完成旧凭据吊销接口调用并验证旧凭据调用被拒。
6. 更新生产配置回执、重新执行凭据扫描与生产健康检查；保留可回滚版本与回滚判据。

## 4. 验证判据与回滚预案

- **新凭据可用**：生产应用健康检查通过；关键读接口与受控写验证符合预期；新签发会话/Token 可用。
- **旧凭据失效**：旧数据库口令连接被拒；旧 JWT/Worker 密钥签发的未过期 Token 验签失败；供应商旧凭据调用返回认证失败。
- **回滚判据**：新凭据上线后健康检查连续失败、关键链路异常、或旧凭据拒绝导致业务不可用，立即回退至上一版密钥存储配置；若数据库口令已吊销，按数据库管理员回滚流程恢复上一版本并重新验证。
- **回滚边界**：回滚不得将旧密钥/口令写回 Git 或交付包；所有操作须记录生产变更单与验证结果（不记录明文）。

## 5. 未完成项与门禁

- 生产凭据实际轮换：未执行（0）。
- GitHub Actions 真实成功 run 与故意失败阻断：`EXTERNAL_TECHNICAL_DEPENDENCY`（`workflow` scope/计费条件未恢复）。
- 小程序真机验证：未完成。
- 正式 PG schema/迁移、生产 ACL、部署、备份恢复演练与回滚：未完成，生产准入保持 **`NOT_READY`**。
- 本报告只记录真实状态，不自行宣布生产 READY。