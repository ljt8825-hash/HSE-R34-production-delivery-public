# SPRINT09-RELEASE-READINESS

- 代码候选：**已完成**（`52b0b51c78251c0b06f448355f9d40e2106c90e3`，branch `integration/hse-sprint09-business-acceptance`）。
- 独立验收：**待 ChatGPT 审查**。
- 生产环境：**未验证，PRODUCTION_NOT_READY**。
- 重要：代码候选完成 ≠ 独立验收通过 ≠ 生产准入完成 ≠ 用户授权发布。

## 1. 候选代码版本及 Git 坐标

- Repository worktree：`F:\hse-sprint09\worktrees\sprint09-mainline`
- Branch：`integration/hse-sprint09-business-acceptance`
- HEAD：`52b0b51c78251c0b06f448355f9d40e2106c90e3`
- Tree：`6008d82e1be0724841004f7081e6c0ffbde5db66`
- Parent：`ffc18173aedfd73a5518cda8969eae74e06e4185`
- 改动：17 files changed, 139 insertions(+), 18 deletions(-)；补丁见 `patches/sprint09-minimal-code.patch`。

## 2. 正式环境部署前检查（待执行）

- [ ] 独立验收通过并冻结候选提交，不再变更。
- [ ] 将 `52b0b51` 安全审计与代码评审记录归档。
- [ ] 确认生产部署包与候选提交一致（构建产物 SHA/镜像 digest）。
- [ ] 确认未携带测试账号、合成库、临时日志或占位凭据。

## 3. 数据库兼容性核验（阻断）

- [ ] 由 DBA 只读核对生产 Schema 指纹与完整迁移账本。
- [ ] 对照 `SPRINT09-EXTERNAL-DEPENDENCIES.md` 确认事故、隐患、users、roles、审计等表/列。
- [ ] 待审批迁移走独立审批、隔离库验证后，方可申请生产执行。
- [ ] 禁止本轮候选或 AI 直接执行生产 DDL/迁移。

## 4. 数据库备份与恢复

- [ ] 发布前完整备份并校验可恢复性。
- [ ] 明确 RPO/RTO、保留点与回滚窗口。
- [ ] 演练恢复到隔离环境并记录结果（本轮 `NOT_RUN/EXTERNAL`）。

## 5. 配置与秘密注入

- [ ] 生产配置使用受控秘密管理注入，不使用示例/默认弱值/占位符。
- [ ] `JWT_SECRET`、`JWT_REFRESH_SECRET`、`DB_PASSWORD`/`POSTGRES_PASSWORD` 等强随机且一致。
- [ ] 不打印、不归档真实秘密；日志保持脱敏。
- [ ] 生产环境变量确认 `DB_HOST/DB_PORT/DB_NAME` 指向正式库，测试门禁不适用生产。

## 6. 服务启动顺序

- [ ] 数据库可连接并完成兼容性核验。
- [ ] 启动 API（`hse-backend:3000`），验证 `/api/health` 200。
- [ ] 独立启动 Worker（若启用双底座），验证自身健康/心跳，不继承 API 健康。
- [ ] Nginx 上游指向 `hse-backend:3000`。
- [ ] 文件存储/附件驱动就绪；外部服务配置仅启用已批准项。

## 7. 健康检查与发布后冒烟

- [ ] API `/api/health` 200；Worker 独立健康状态。
- [ ] 登录、权限拒绝、隐患列表/创建、事故列表、移动待办/巡查核心路径冒烟。
- [ ] PC 页面登录与关键 CRUD；小程序登录、待办、隐患登记、附件上传。
- [ ] 数据库持久化结果与页面一致。

## 8. 故障停止条件

- 任一核心接口 5xx、数据库连接失败、迁移失败、审计异常、权限绕过、秘密泄露或健康检查失败，立即停止发布并保持或切回旧版本。

## 9. 回滚条件与步骤

- 保留 Sprint-08 FIX06/FIX07 失败关闭回滚脚本；回滚前确认备份与数据库兼容；按经验证的旧镜像/旧配置恢复，记录回滚原因与数据影响。

## 10. 发布后观察

- API/Worker 错误率、慢查询、数据库连接池、附件存储、登录失败率、业务写入成功率。

## 11. 用户必须明确批准的操作

- 生产数据库迁移/DDL；生产部署/重启/切流；生产配置与秘密变更；生产测试账号创建或轮换；任何生产数据修复。未经明确批准不得执行。

## 12. 最终门禁结论

当前**不具备生产发布条件**：即使代码候选与全量单测通过，B-09-01/B-09-02 等阻断未关闭，生产部署门禁不得放行。