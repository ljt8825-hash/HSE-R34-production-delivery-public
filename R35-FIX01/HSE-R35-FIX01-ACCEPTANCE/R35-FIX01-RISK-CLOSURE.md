# R35-FIX01-RISK-CLOSURE：风险关闭清单

## 已关闭

| 编号 | 风险/缺陷 | 原问题 | 修复与证据 | 状态 |
| --- | --- | --- | --- | --- |
| FIX01-R01 | 文档无引号凭据赋值漏检 | `bareDocCodeRe` 将 Markdown/TXT/RST 中含点号/斜杠/问号/冒号等标点的无引号赋值整体豁免 | 新增 `isPseudoCodeValue()` 精确伪代码识别；文档、注释、代码块继续扫描；专项 73/73 PASS；`secret-scan.mjs` SHA256 前 `64e6de60...` → 后 `80ceab15...` | **CLOSED** |
| FIX01-R02 | 源文件注释凭据赋值被标点规则跳过 | `bareSourceCodeRe` 未区分注释行 | 标点代码表达式豁免仅限非注释行；JS/Python/文档注释正向测试通过 | **CLOSED** |
| FIX01-R03 | 新增专项测试未进入执行入口 | 仅有独立脚本不能保证回归门禁覆盖 | `run-r35-validation.sh` 第 0 步显式执行专项测试，失败阻断后续；脚本可执行位 100755；独立运行 73/73 PASS | **CLOSED** |
| FIX01-R04 | 修复后回归破坏 R34/R35 既有安全规则 | 可能误伤占位符/URL/备份 env 检查 | 扫描器 205/205、硬化 111/111、备份脚本 env 56/56 全 PASS | **CLOSED** |

## 仍未关闭 / 范围外风险（如实保留，未擅自公开或复述明文）

| 编号 | 风险 | 证据 | 当前状态与要求 |
| --- | --- | --- | --- |
| FIX01-R05 | 历史文档 `docs/191副/_index.md:29` 疑似测试口令文本风险仍然存在 | 候选全量扫描命中（规则 `hardcoded_credential_assignment`，medium）；文件相对 R35 基线未修改 | **OPEN / 范围外**：由文档所有者按安全策略脱敏；不得将含该风险文档纳入公开交付包；不得在报告/日志复述明文 |
| FIX01-R06 | 历史测试夹具注释暴露疑似测试凭据（`grid-mobile-cloudflare/worker/test/seed-feishu-test-account.mjs:5`、`verify-feishu-tables.mjs:3`） | 候选全量扫描命中（high，测试夹具注释）；文件未修改 | **OPEN / 范围外**：建议所有者清理注释并轮换非生产测试账号；FIX01 不修改业务/测试夹具文件 |
| FIX01-R07 | R35 原始私有代码提交不能从公开 GitHub 仓库读取 | GitHub API 对 `21911898...` 返回 HTTP 422 No commit found；本地 origin 可读 | **说明性阻断**：公开仓库仅承载公开交付快照，不推送私有业务候选；未提升权限、未绕过 |
| FIX01-R08 | R35 原始公开包在新扫描器下出现 3 项文档示例命中 | `R35-R34-GAP-CLOSURE.md:21` 三处示例赋值；原始 R35 公开包按保护要求未覆盖 | **说明性保留**：FIX01 独立目录交付，FIX01 包扫描 0；历史包保留原样 |

## 生产操作声明

本轮未连接生产数据库、未执行生产只读预检/迁移/备份/恢复/部署/切流，未修改 main、PR #7、GitHub Actions workflow，未轮换任何生产凭据。  
生产准入保持 `NOT_READY`；不自行进入 R36。