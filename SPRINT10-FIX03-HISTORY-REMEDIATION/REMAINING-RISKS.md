# 剩余风险与外部平台限制清单

1. **GitHub 旧提交缓存访问未清除**：匿名访问 `https://github.com/ljt8825-hash/HSE-R34-production-delivery-public/commit/e28b591ef2f0dddd97ba7dca6814d260de306f4c` 仍返回 HTTP 200；旧泄露文件按该提交 SHA 的 blob 页面同样返回 200。分支/标签已不再可达该提交，main 路径已 404。仓库所有者无 API 可直接清除 GitHub 缓存/悬空对象；需向 GitHub Support 申请清理或等待平台 GC，并重新验证。
2. **非目标保留目录仍有旧测试密码明文 6 处**：位于 `SPRINT10-FIX01`、`SPRINT10-FIX02`、`Sprint-12`，属于本轮“保留其他无关交付目录”的范围。该密码已在本机隔离环境轮换，但生产及其他环境复用情况未确认；需后续授权决定是否清理这些历史文件。
3. **生产及其他环境旧凭据撤销/轮换无法由本机隔离验证**：旧 DB 密码、旧 JWT_SECRET、旧 JWT_REFRESH_SECRET 在本机隔离环境已轮换，但无法证明生产或其他环境未复用；按已泄露处理，需 DBA/运维核实并完成撤销或轮换。
4. **GitHub Fork/缓存/外部克隆不可控**：API 当前显示 0 fork、0 PR、0 Release、0 Actions Cache/Artifact；无法证明不存在外部用户克隆、下载 ZIP、搜索结果缓存或第三方镜像。若后续出现 fork，旧提交对象可能仍在 fork 中可达。
5. **`raw.githubusercontent.com` 旧提交路径在本环境超时**：未能取得确定性状态码，未据此宣称 raw 缓存已清除。
6. **私有 mirror 备份仍包含旧历史**：备份仅存本机私有目录，未上传公开仓库、未包含在 ZIP 中；需按安全保留策略管理或授权后销毁。
7. **生产发布准入不变**：`BLOCKED — EXTERNAL_APPROVAL_REQUIRED`。