# Sprint-10 基线对象与双底链对照

核验日期：2026-12-29（Asia/Shanghai）

## Sprint-09 主体链
- branch: integration/hse-sprint09-business-acceptance
- HEAD: 52b0b51c78251c0b06f448355f9d40e2106c90e3
- Tree: 6008d82e1be0724841004f7081e6c0ffbde5db66
- Parent: ffc18173aedfd73a5518cda8969eae74e06e4185
- Worktree: F:\hse-sprint09\worktrees\sprint09-mainline（坐标一致、clean）

## FIXUP02 + FIX09 双底座链
- branch: local/hse-production-readiness-fixup02-fix09
- HEAD: 33374a5dd0c768e60d17ece48b5f53a35556099a
- Tree: 14701d028b7df3fa120bc5f0a69e5346a5b02e1d
- Parent: cff96eaf72c390ea54f54c3c5724a1e19482e7c5
- Worktree: F:\HSE-FIXUP02-FIX09\worktrees\candidate（坐标一致、clean）
- Bundle: HSE-CANDIDATE-FIXUP02-FIX09.bundle
- SHA256: 22f39c86af45c3a2ea631da097d4c4d088d0642864b9cf2644ed0653347fc7d2（保持原样未重打包）
- 历史 FIXUP03 代码已存在（历史证据，不重做）：HEAD f2d731e589a3f1e1308cb77c33c1532d370d4756 / Tree a8e08ef13abae82dd69e551b54756551cf8e41ed

## 两链关系
- 共同 merge-base: 69d1bfc10a0234c0df5f4021c9e970f543839fd4
- 分叉：Sprint09 独有 ffc1817、52b0b51；FIXUP02 独有 cff96ea、33374a5（分叉 2/2）
- 本轮在独立 worktree/分支整合，未改写原历史：
  - merge commit fbbf639c3f0cc3465e423e3f6adbb65b900f39f4（父：2664b62 [Sprint10] + 33374a5 [FIXUP02/FIX09]）
  - merge commit bfa9046f2ee3a5a25a9915430cef439d6ca945c7（父：797b607 [含上一步] + f2d731e [FIXUP03 CLI 安全收口]）
  - 最终 HEAD: 32f581b8ad9e33f25ba941eea20cefd477b3868c
  - Tree: e9743593f1178a16850dad955fc2a4c8156e54d7
  - Parent: bfa9046f2ee3a5a25a9915430cef439d6ca945c7
  - 分支: integration/hse-sprint10-production-candidate
  - 状态: clean
  - Bundle: HSE-CANDIDATE-SPRINT10.bundle，119,846,929 bytes，SHA256 8675f53d70b423b3fadc607f08350eea131001a9aa61f905726433981f50686d

## P0-B 权威交付核对结论
- 双底座权威 DDL/Schema 指纹、迁移账本、业务数据访问契约、Outbox/Worker 契约、附件接口契约、事务边界与错误码的独立权威交付文件未在本机取得。
- 本地可核对资产：FIXUP02 候选代码、server/db/migrations/001/005~010、schema-contract.json 等；本报告仅将其作为本地候选能力接入，不宣称权威 Schema 已交付。
- 阻断项已写入 00-FINAL-REPORT.md / PRODUCTION-READINESS-MATRIX.md，最短关闭路径为双底座提供方交付并由 DBA 审核。

