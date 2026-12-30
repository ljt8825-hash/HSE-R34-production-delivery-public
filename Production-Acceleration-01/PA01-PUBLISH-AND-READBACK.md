# PA01 公开证据上传与逐文件回读报告

| 项 | 结果 |
| --- | --- |
| 日期 | 2026-12-30（Asia/Shanghai） |
| 公开仓库 | `ljt8825-hash/HSE-R34-production-delivery-public` |
| 目标目录 | `Production-Acceleration-01/` |
| 上传前 main | `166496b6e4a9833726e04b88f52b8ac08e6027a4`（tree `1156d1b89be63eaf34d211893747ab1747a10c14`） |
| 本次提交 commit | `1cfa88736db9da116fde55b8535f37d32b7f2dda` |
| 本次提交 tree | `50cc607d6573194f94a0d78800f7969d2ac8e08a` |
| 新增路径数 | **87**（0 覆盖、0 冲突；compare API 全部 `added`，前缀外 0 变更） |
| 逐文件回读 | **87/87 大小与 SHA256 一致，mismatch=0**（逐个读取远端 git blob 解码后与本地文件比对） |
| ZIP | `HSE-PRODUCTION-ACCELERATION-01.zip`，757,357 B，SHA256 `2764194456c7b3bdadb78fef448befa8d3749ba3a10e1dc8c584eadd4447f036` |
| 本地验证记录 | `remote-verify.json`、`upload-result.json`、`logs/upload-pa01.log`、`logs/verify-remote-pa01.log` |

## 目录结构（远端）

```text
Production-Acceleration-01/
├── HSE-PRODUCTION-ACCELERATION-01/
│   ├── README-PA01.md
│   ├── SHA256SUMS-PA01
│   ├── FILE-SIZES-PA01.tsv
│   ├── deliverables/   （PA01 全部报告与请求包）
│   ├── evidence/       （wp-a / wp-b / wp-c / wp-e 证据）
│   ├── tools/          （wp-a / wp-b 验证工具）
│   └── patches/        （2 个 git patch + commit log/diffstat/numstat）
├── HSE-PRODUCTION-ACCELERATION-01.zip
├── HSE-PRODUCTION-ACCELERATION-01.zip.sha256
├── SHA256SUMS-PA01
├── FILE-SIZES-PA01.tsv
└── README-PA01.md
```

## 安全与排除项

公开包排除了：工作树、node_modules、隔离 PG datadir、原始全仓秘密扫描文本/JSON、二进制 dump/pids/tokens、dist 构建产物；打包前对公开包执行凭据模式扫描（PostgreSQL/MySQL URL、JWT、私钥、GitHub token、API key、AWS key 等），**0 命中**（`release/package-secret-scan.json`）。未覆盖 FIX01/FIX02/FIX03 及其他工作线证据（compare API 确认仅 `Production-Acceleration-01/` 下新增 87 个路径）。

## HSE 仓库候选分支远端状态（未创建）

- 远端 `integration/hse-production-acceleration-01` 不存在（`git ls-remote` 无输出）；推送被 GitHub 拒绝，原因：OAuth App token 缺 `workflow` scope。
- 公开证据仓推送成功**不等于** HSE 代码候选分支已推送；HSE 候选分支需补齐 `workflow` scope 后按原提交 `009debc40219a0dce88f92b5e109da5181398b94` 原样推送。
