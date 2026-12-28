# HSE-R34 生产就绪与凭据轮换状态

- 生成日期：2026-12-28
- R34 代码候选 HEAD：`02d7129d8822f31d470669d9974e9408ad7c26f0`
- **生产准入：`NOT_READY`**

## 1. 当前树与历史凭据

| 项目 | 状态 | 证据 |
|---|---|---|
| R34 候选树全量扫描 | 0 findings，exit 0，7048 文件，72,556,632 bytes | `evidence/r34/credentials/r34-candidate-scan.json` |
| 公开远端最终扫描 | 以 `release/HSE-R34-REMOTE-VERIFICATION.json > publicCredentialScan` 为唯一权威 | 公开交付仓库 |
| Git 历史 | 保留，未重写；历史凭据作为审计证据，不视为已失效 | 本轮未强推/未重写历史 |
| 当前树真实凭据字面量 | 0 findings | 候选/公开远端扫描 |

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

汇总：`status=NOT_EXECUTED_EXTERNAL_DEPENDENCY`，**`rotatedCredentials=0`**，`oldCredentialInvalidationVerified=false`，`newCredentialUsabilityVerified=false`。未获项目所有者明确授权，本轮未修改任何生产密钥、账号或配置。

## 3. 待用户授权后执行顺序（本轮未执行）

1. 冻结轮换窗口与变更单，记录生产配置版本（不输出明文）。
2. 生成新凭据并写入生产密钥存储/环境变量，不提交 Git、不写入日志。
3. 先轮换数据库应用口令，验证应用连接/健康检查后再使旧口令失效。
4. 轮换 JWT/Worker 密钥，双密钥过渡窗口验证新签发与新验签，再禁用旧密钥。
5. 依次轮换飞书、WPS、COS、微信凭据，并验证旧凭据调用被拒。
6. 更新生产配置回执，复跑凭据扫描、生产健康检查与回滚预案。

## 4. 未完成生产项

- 生产凭据轮换：未执行（0）。
- 正式 PG schema/迁移、生产 ACL、附件存储 ACL：未执行。
- 生产部署、健康检查、生产备份恢复演练、生产回滚：未执行。
- GitHub Actions 真实成功 run 与故意失败阻断 run：外部技术依赖（token 缺 `workflow` scope，最近真实 runs 为 failure/0s、jobs=[]）。
- 微信小程序真机验证：未完成（无真机/体验版登录态条件）。
- 本报告只记录真实状态，不自行宣布生产 READY。