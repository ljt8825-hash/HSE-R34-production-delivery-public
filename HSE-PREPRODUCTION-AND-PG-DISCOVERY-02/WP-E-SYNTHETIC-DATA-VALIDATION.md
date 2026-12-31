# WP-E 合成数据校验报告

## 1. 校验输入与输出

- 输入 fixture：`evidence/synthetic-feishu-fixtures.json`（全合成，无生产数据）
- 演练结果：`evidence/feishu-migration-rehearsal-result.json`
- 运行日志：`evidence/feishu-migration-rehearsal.log`
- 原始退出码：`evidence/feishu-migration-rehearsal.exit` = `0`
- 结论：`SUMMARY total=9 passed=9 failed=0`

## 2. 9 项检查结果

| # | 检查 | 结果 |
|---:|---|---|
| 1 | checkpoint 中断保留 running 状态与断点 | PASS |
| 2 | 恢复后记录部分失败（monitored malformed 行进入失败台账） | PASS |
| 3 | 重复导入幂等（0 新增、表计数不变） | PASS |
| 4 | 修复畸形记录后恢复且不重复创建 | PASS |
| 5 | 行数对账（巡查 5 / 隐患 5 / 培训 3 / 附件 4） | PASS |
| 6 | 隐患状态分布对账（discovered 2 / processing 1 / pending_review 1 / closed 1） | PASS |
| 7 | 责任人/状态/时间字段对账 | PASS |
| 8 | 附件元数据与业务记录绑定（4 个 token） | PASS |
| 9 | 旧飞书 ID→PG ID 映射完整唯一（17/17） | PASS |

## 3. 明确无法自动映射、需人工确认的字段

见 `WP-E-FIELD-MAPPING.csv`：

- 历史附件二进制文件与飞书 file_token 下载权限（仅元数据自动迁移，对象文件需单独下载并上传 COS）；
- 非标准旧字段名/附加列（落入 `payload`，是否升为正式列需业务确认）；
- 未知隐患状态、未知培训类型（进入失败台账，不猜测）；
- 员工编码/责任人缺失或重名（进入失败台账，禁止按姓名模糊绑定）；
- 历史审核人、驳回原因、作废链、历史上传人（旧数据未必完整，需保留原文并人工确认是否映射）；
- 历史记录时间若为字符串/时区不明，需人工确认后再导入；
- 重复导入的幂等键与批次 checkpoint 需以 `legacy_migration_records` 唯一约束为准。

## 4. 限制声明

本报告仅证明“合成数据 + 本地隔离 PG17”可完成迁移演练；未读取真实飞书数据，未验证真实生产数据分布，也未执行生产导入。生产真实数据导入前必须另取授权并重新对账。
