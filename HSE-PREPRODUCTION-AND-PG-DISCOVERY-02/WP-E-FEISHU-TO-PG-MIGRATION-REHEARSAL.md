# WP-E 飞书→PostgreSQL 合成迁移演练报告

## 1. 边界

- 本轮**未读取、未导出、未上传任何生产飞书数据**；
- 未连接生产飞书开放平台、未调用生产飞书接口、未使用生产飞书 Token/AppSecret；
- 所有演练数据均为脚本生成的合成 fixture（`evidence/synthetic-feishu-fixtures.json`），写入本地隔离库 `test_hse_preproduction_02`。

## 2. 演练脚本与数据

脚本：`tools/feishu-migration-rehearsal.cjs`

合成数据规模：

- 人员 3 名（合成员工编码 `E9901`–`E9903`，合成手机号/姓名）；
- 巡查记录 5 条；
- 隐患 5 条（其中 `rec_hazard_005` 故意缺少 location，模拟畸形历史数据）；
- 培训记录 3 条；
- 附件 4 条（2 条挂隐患、2 条挂巡查，模拟旧飞书 file_token）。

迁移台账表：`legacy_migration_batches`、`legacy_migration_records`、`legacy_migration_failures`。

## 3. 演练阶段与结果

| 阶段 | 场景 | 结果 |
|---|---|---|
| Phase 1 | 中途中断（只处理到第 2 行） | 批次状态 `running`，`processed_lines=2`、`checkpoint_line=2`，已导入 2 条 |
| Phase 2 | 从 checkpoint 恢复并跑完 | 处理 15 条，导入 14 条，1 条 `MISSING_REQUIRED_FIELD` 进入失败台账（`rec_hazard_005`） |
| Phase 3 | 重复导入幂等 | 处理 0 条，四张业务表行数保持不变（巡查 5、隐患 5、培训 3、附件 4，含前置数据合计对比一致） |
| Phase 4 | 人工修复畸形记录后恢复 | 只补导 1 条成功；最终批次 `completed`，`staged_count=17`、`failed_count=0`，无重复记录 |
| 对账 | 行数/状态分布/责任人/时间 | 全部一致：隐患状态分布 `discovered=2, processing=1, pending_review=1, closed=1` |
| 对账 | 附件元数据与业务绑定 | 4 个 token 均绑定到存在的 hazard/patrol 记录，`legacy_feishu_file_token` 正确 |
| 对账 | 旧新 ID 映射 | 17/17 条映射完整、唯一、`status=mapped` |

原始日志：`evidence/feishu-migration-rehearsal.log`（`SUMMARY total=9 passed=9 failed=0`，exit `0`）；结构化结果：`evidence/feishu-migration-rehearsal-result.json`。

## 4. 中断/失败/恢复结论

- 批次断点 `checkpoint_line` 可在中断后恢复，不重复导入已成功记录；
- 单条失败不阻塞整批：失败进入 `legacy_migration_failures`，批次标 `completed_with_errors`；
- 人工修复后可只重放失败行，修复成功后清除对应失败记录；台账唯一键避免重复创建业务记录；
- 附件需父记录已映射，父记录缺失返回 `PARENT_NOT_FOUND`，不会产生悬挂附件；
- 真实飞书附件二进制文件、真实历史审核/作废链、异常状态和真实上传人尚未在本轮验证。

## 5. 生产导入前必须补充

1. 获得生产飞书导出/只读 API 授权，先导出到隔离目录并脱敏；
2. 按 `WP-E-FIELD-MAPPING.csv` 对真实字段做全量映射核对，人工确认无法自动映射项；
3. 先 dry-run 生成对账报告，再执行真实导入；导入前备份，失败可回滚；
4. 真实附件需下载并转存 COS，再回填 `biz_attachments` 元数据；
5. 真实导入脚本草案已具备，但本轮**未执行生产导入**，不得把合成演练通过写成生产迁移完成。
