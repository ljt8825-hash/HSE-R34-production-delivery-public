# WP-G 历史数据迁移与旧入口安全检查

## 1. 结论

- 本轮只做盘点、迁移方案和隔离演练引用，**未读取真实飞书生产数据、未执行生产导入、未关闭/切换旧 H5、未改生产飞书权限**。
- 历史数据迁移已在上一轮 `HSE-PREPRODUCTION-AND-PG-DISCOVERY-02` 使用合成数据完成可重复演练：字段映射 CSV、合成数据校验、迁移脚本草案均位于 `docs/hse-preproduction-and-pg-discovery-02/WP-E-*`，本轮交付包附引用说明，不重复冒充对生产真实数据的验证。
- 生产旧系统 `/opt/h5-mobile` 仍为旧 H5 → 飞书直写，与 HSE Express+PG 候选是两条独立链路；在未完成真实数据导入对账与切流审批前，禁止关闭旧 H5 或切断飞书写入。

## 2. 旧入口安全检查清单

| 检查项 | 本轮状态/结论 |
|---|---|
| 线上旧 H5 是否仍直写飞书 | 是（上一轮只读盘点已确认，本轮未改生产） |
| 小程序是否绕过 Express | 未发现；`api/client.ts` 拒绝旧 `/api/mobile/*`、绝对 URL、路径穿越；无直连 PG/飞书写法 |
| 小程序是否存在旧接口默认地址 | 默认 local `http://127.0.0.1:3000`；production 需显式开关且运行时 release，默认不启用 |
| 旧业务记录是否需迁入 PG | 是：旧 H5/飞书的巡查、隐患、培训、人员、附件需要按映射迁入 PG 正式表 |
| 历史附件可追溯 | 需通过 `biz_attachments` 的 legacy token 映射；未映射返回明确 404 `LEGACY_ATTACHMENT_NOT_MIGRATED` |
| 迁移幂等/断点/恢复/对账 | 上一轮合成演练已验证重复导入不重复创建、中断重跑、部分失败恢复、数量/状态/责任人/时间对账；生产实数据仍需授权后重放并逐项核对 |
| 重复/丢失/字段映射错误 | 合成演练未见重复/丢失；历史责任人和时间字段存在不能自动映射项，需人工确认（见 WP-E-FIELD-MAPPING.csv） |

## 3. 后续生产迁移门禁（本轮不执行）

1. 取得生产飞书/旧 H5 只读导出授权与脱敏样本；
2. 冻结字段映射版本，对无法自动映射字段形成人工确认清单；
3. 在独立预演库执行 dry-run，输出记录数、状态分布、责任人、时间、附件 token 对账；
4. 提交生产变更方案、备份与回滚方案，经独立审核与明确授权后才可执行导入；
5. 切流前双读核对，旧 H5 保持可回滚；禁止未经单独批准关闭旧入口或修改飞书权限。

## 4. 引用证据

- `HSE-PREPRODUCTION-AND-PG-DISCOVERY-02/WP-E-FEISHU-TO-PG-MIGRATION-REHEARSAL.md`
- `HSE-PREPRODUCTION-AND-PG-DISCOVERY-02/WP-E-FIELD-MAPPING.csv`
- `HSE-PREPRODUCTION-AND-PG-DISCOVERY-02/WP-E-SYNTHETIC-DATA-VALIDATION.md`
- 上轮旧入口/生产盘点多份只读报告（未接触生产）。
