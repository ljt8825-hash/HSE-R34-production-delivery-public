/* HSE-Sprint-13-FIX03 WP-D: generate merged production approval checklist (JSON + MD) from single source of truth. */
const fs = require('fs');
const path = require('path');
const ROOT = 'F:/hse-sprint13-fix03-gate';

const meta = {
  task: 'HSE-Sprint-13-FIX03 WP-D · 生产审批材料最终整理（合并 FIX01/FIX02/FIX03 外部阻断唯一清单）',
  checklist_version: 'FIX03-v1',
  report_date: '2026-12-30',
  timezone: 'Asia/Shanghai (UTC+8)',
  candidate_baseline: {
    branch: 'integration/hse-sprint13-fix02-release-gate',
    commit: '8aab5c50a8f069e009d5e57b15498cadc3b6a2e5',
    tree: 'b3445bec2c44224c72044de6784b2a2fcbf0bb28',
  },
  candidate_branch: 'integration/hse-sprint13-fix03-final-hardening',
  status_legend: {
    '已提供': '外部责任方已交付且可复核（本轮无一项达到此状态）',
    '部分': '候选侧有代码/脚本/隔离实测，但生产权威交付物或成文基准缺失',
    '缺失': '仓库、候选证据与隔离证据均无对应交付物',
    'EXTERNAL_BLOCKED': '依赖外部责任方交付或生产授权，本轮无权限获取，不计 PASS、不计已提供',
    'EXTERNAL_APPROVAL_REQUIRED': '业务规则未获书面批准，系统保守维持 fail-closed / 待审批，不得擅自放宽',
  },
  impact_legend: {
    '阻断': '不关闭前不受理首批生产发布审批',
    '条件阻断': '不关闭则对应首批能力不得对外放行/不得作为首批承诺',
    '非阻断': '属后置能力，首批不切流、不开放，但须在发布说明中冻结旧链路',
  },
  boundary: '本轮未连接/修改腾讯云生产库、未执行生产 DDL/迁移/部署/切流、未改 main/PR#7、未重建双底座；本清单不构成生产发布授权。未收到材料一律不标“已提供”。',
};

const items = [
  // ================= DBA =================
  { id: 'DBA-1', group: 'DBA', title: '权威 PostgreSQL 完整 DDL（除 BASE 身份表外全量基础表）', owner: 'DBA + 数据架构权威方（架构负责人会签；安全负责人复核 RLS）', source: 'FIX01 D1a/B-01 · FIX02 P0-1',
    materials: ['PostgreSQL 17 可执行、UTF-8、无 MySQL 方言的全量基础表 DDL（文件号前缀与执行顺序确定）', '逐表列类型/长度/精度/可空/默认值/CHECK/唯一/外键/注释/GRANT/RLS 策略', '幂等口径（可重复执行、失败整体回滚不产生半套结构）', '与历史碎片 server/sql/*.sql、sql/*.sql、tools/ningjin_hse_schema.sql 的替代/保留/归档/废止关系', '逐文件 SHA256 与责任人签字位'],
    status: 'EXTERNAL_BLOCKED', detail: '未交付。仓库无权威全量 DDL；server/db/migrations 仅覆盖局部表；历史碎片为空库不可复现或 MySQL 方言。FIX03 未自行生成权威 Schema 替代 DBA 交付。',
    acceptance: '逐文件 SHA256 登记 → 空 test_ 库按 DDL+迁移账本 fail-closed 重建无半套结构 → 与 DBA-3 指纹、DBA-5 清单一致 → 独立评审签字冻结', impact: '阻断' },
  { id: 'DBA-2', group: 'DBA', title: 'BASE public.users / public.employee 身份表定义', owner: 'DBA + 数据架构权威方（安全负责人复核身份字段/RLS；架构负责人会签）', source: 'FIX01 D1b/B-02/B-03 · FIX02 P0-2',
    materials: ['public.users：id 类型与 001 外键 integer 口径对齐或书面裁定、主键/唯一/非空/生成策略、employee_id 关联、登录字段、状态字段', 'public.employee：id 类型（bigint 口径对齐或裁定）、主键/唯一/非空/生成策略、组织/岗位/用工关系/在职字段', '两表权限与 RLS 策略冻结', '不得内置生产默认口令、种子账号或业务数据'],
    status: 'EXTERNAL_BLOCKED', detail: '未交付。FIX03 WP-B 跨组织收敛直接依赖 employee/users 组织归属字段的真实权威定义，当前以既有代码/隔离库字段为据并保留业务裁定项。',
    acceptance: '隔离空库按权威定义建表成功 → 与代码列引用对照一致 → 安全负责人复核 RLS/无默认口令 → 签字冻结', impact: '阻断' },
  { id: 'DBA-3', group: 'DBA', title: '权威 Schema 指纹', owner: 'DBA（独立评审人复核）', source: 'FIX01 D2/B-04 · FIX02 P0-3',
    materials: ['冻结的表数量、列/约束/索引规模计数', '关键对象哈希（表名、主键、唯一约束、外键、关键索引）', '规范化口径（主键稳定序、无主键表行哈希 multiset、jsonb/json 文本规范化、与物理 ctid 解耦）', '生成工具版本与 PG 版本声明、哈希算法（SHA256 或书面说明）', '隔离复算命令与复算结果'],
    status: 'EXTERNAL_BLOCKED', detail: '未交付。Sprint-12/13 候选指纹 JSON 为隔离库快照（非权威生产基准），不得替代 DBA 冻结指纹。',
    acceptance: 'DBA 冻结指纹与 DBA-1/账本重建库复算一致、逐对象可复现（两次独立计算一致），独立评审签字', impact: '阻断' },
  { id: 'DBA-4', group: 'DBA', title: '权威迁移版本账本', owner: 'DBA + 后端负责人（架构负责人复核）', source: 'FIX01 D3/B-05 · FIX02 P0-4',
    materials: ['账本权威基线起点（是否以 DBA-1 DDL 为前置）', '全量版本登记：版本号、文件名、文件 SHA256、依赖顺序、审批状态与审批人', '上滚/下滚语句与失败回滚口径', 'MySQL 残留脚本处置口径（转 PG17/归档/废止）', '运行期 ensureTables 引导表建表归属裁定', '候选链 01/02/13 + FIX01/FIX02/FIX03 候选 SQL 审批留痕后登记入账本的位置'],
    status: 'EXTERNAL_BLOCKED', detail: '未交付。候选链 SQL 仅隔离库验证，未入 DBA 账本；FIX03 未新增生产迁移。',
    acceptance: '账本逐条与文件 SHA256 一致 → 空库按账本顺序执行达到目标版本 → 逆向回滚演练成功 → DBA 签字', impact: '阻断' },
  { id: 'DBA-5', group: 'DBA', title: '完整表 / 字段 / 约束 / 索引权威清单', owner: 'DBA（独立评审人复核）', source: 'FIX01 D4/B-06 · FIX02 P0-5',
    materials: ['全量表逐列对照：表名、列名、类型/长度/可空/默认值、约束、索引、注释', '废弃/保留/迁移判定（COMPATIBLE/NEEDS_MIGRATION/BUSINESS_CONFIRMATION_REQUIRED/BLOCKED）', '与代码引用列的对照及差异裁定记录位', 'DBA 签字位与独立评审人复核位'],
    status: 'EXTERNAL_BLOCKED', detail: '未交付。t3-schema-compat-audit.json 为代码侧候选对照（1103 文件扫描），不是权威清单。',
    acceptance: '权威清单与 DBA-1/3 一致、代码引用列差异逐项有裁定或修复计划，签字归档', impact: '阻断' },
  { id: 'DBA-6', group: 'DBA', title: '正式迁移与回滚验证（生产/预发隔离实例执行记录）', owner: 'DBA（后端负责人配合；运维负责人执行窗口）', source: 'FIX01 MIGRATION-VERIFY/ROLLBACK · FIX02 P0-4/OPS-4 · FIX03 延续',
    materials: ['在正式（或与生产同版本的预发）PostgreSQL 实例上，按 DBA-4 账本执行候选迁移链的完整输出日志（含退出码）', '迁移后权威 Schema 指纹（与 DBA-3 对照）与关键表行数', '逆向回滚脚本在正式/预发实例的执行记录与回滚后指纹', '迁移失败恢复顺序（停写/停 Worker → 事务处置 → 回滚 → 日志）演练记录'],
    status: 'EXTERNAL_BLOCKED', detail: '未执行。候选侧仅在隔离 PG 17.10（127.0.0.1:55434/55435）验证；禁止本轮连接生产或执行生产 DDL。',
    acceptance: '正式/预发实例迁移 exit 0 + 指纹匹配 + 回滚 exit 0 + 回滚后指纹/行数一致，DBA 签字', impact: '阻断' },
  { id: 'DBA-7', group: 'DBA', title: '备份恢复验证（生产策略 + 真实恢复演练）', owner: 'DBA + 运维负责人（后端负责人配合）', source: 'FIX01 BACKUP-RESTORE-ROLLBACK · FIX02 OPS-2',
    materials: ['生产备份策略成文：全量/增量/WAL 归档频率、保留周期、加密、异地副本、存储位置与最小权限', '生产备份真实校验记录：备份文件大小/SHA256、恢复到独立库的逐表一致性比对', '备份工具与命令（候选 deploy/backup-db.sh、deploy/cron-backup.sh 为基础）', 'COS 附件对象备份/异地口径'],
    status: '部分', detail: '候选侧隔离实测已做（pg_dump/pg_restore 逐表行数/SHA256 一致）；生产侧备份策略、真实备份文件校验与恢复演练 EXTERNAL_BLOCKED。',
    acceptance: '按生产策略生成备份 → 恢复到独立实例 → 逐表行数/SHA256 与权威指纹一致 → 记录归档并由 DBA/运维签字', impact: '阻断' },
  { id: 'DBA-8', group: 'DBA', title: 'PITR（WAL 归档与时间点恢复）', owner: 'DBA + 运维负责人', source: 'FIX01/FIX02 OPS-2/OPS-3 · FIX03 单列',
    materials: ['生产 PostgreSQL WAL 归档开启状态与归档目标存储', 'base backup + WAL 回放的时间点恢复操作手册与命令', '一次真实 PITR 演练记录：目标时间点、恢复后数据一致性验证、耗时', 'PITR 不可用时的书面风险接受与替代恢复方案'],
    status: 'EXTERNAL_BLOCKED', detail: '未执行。候选侧无生产 WAL 归档环境；PITR NOT_RUN。',
    acceptance: 'PITR 演练恢复至指定时间点，一致性与耗时达标，DBA/运维签字归档', impact: '阻断' },
  { id: 'DBA-9', group: 'DBA', title: 'RPO / RTO 目标', owner: '发布审批人 + 业务代表（DBA + 运维负责人给出可达性评估）', source: 'FIX02 OPS-3（缺失） · FIX03 延续',
    materials: ['成文 RPO（可容忍数据丢失窗口）与 RTO（故障恢复时间目标）指标', '与备份策略（DBA-7）、PITR（DBA-8）、备用节点、回滚预案对应的可达性说明', '指标未达标时的风险接受签字'],
    status: '缺失', detail: '候选侧 Runbook 与隔离报告均未给出 RPO/RTO 指标；无签字风险接受。',
    acceptance: 'RPO/RTO 成文并由发布审批人+业务代表签字，DBA/运维给出可达性评估并通过（或书面风险接受）', impact: '阻断' },

  // ================= 双底座负责人 =================
  { id: 'DB-1', group: '双底座负责人', title: 'PostgreSQL 权威底座定义', owner: '双底座负责人（架构负责人会签）', source: 'FIX01/FIX02 双底座契约 · FIX03 延续',
    materials: ['PostgreSQL 为唯一正式业务数据底座与长期保存源的成文定义（权威表清单、禁止双主写边界）', 'Express 为统一业务 API 入口的边界条款', 'PC/H5/小程序仅经 Express 访问 PG 的成文约束', '禁止飞书反向覆盖 PG、禁止新旧接口并行写入的显式条款', 'HSE Express 与 PG 权威边界同 FIX01/FIX02 冻结口径的确认签字'],
    status: 'EXTERNAL_BLOCKED', detail: '架构口径已有候选侧文档与代码守卫（含 FIX02 隐藏测试），但双底座负责人书面定义/会签未取得。',
    acceptance: '双底座负责人签字冻结权威底座定义与写入边界，与代码守卫/测试清单逐条对应', impact: '阻断' },
  { id: 'DB-2', group: '双底座负责人', title: '飞书只读副本契约', owner: '双底座负责人（安全负责人复核反向写边界）', source: 'FIX02 P1-1/P1-2 · FIX03 延续',
    materials: ['飞书仅为只读展示副本的成文定位与同步方向（PG→飞书）', '飞书字段映射与只读约束、禁止反向覆盖 PG 业务表的条款', '飞书侧失败/不可达时对 PG 业务与 Outbox 的影响口径', '同步延迟/对账/告警指标'],
    status: 'EXTERNAL_BLOCKED', detail: '未成文契约；真实飞书连通 NOT_RUN。',
    acceptance: '契约签字版归档，代码/配置与契约逐条对照一致，安全负责人复核反向写边界', impact: '条件阻断' },
  { id: 'DB-3', group: '双底座负责人', title: 'Outbox / Worker 契约', owner: '双底座负责人 + 后端负责人（安全负责人复核反向写边界）', source: 'FIX01 D6/B-14 · FIX02 P1-1 · FIX03 延续',
    materials: ['同事务入队边界成文条款（业务行+附件+Outbox 同提交/回滚）', '幂等键定义（aggregate_type/aggregate_id/sync_revision/event_type）', '状态机（pending/processing/retry_wait/done/dead）、租约/重试/死信规则', 'external_record_map 回写边界与禁止飞书反向覆盖 PG 的显式条款', 'Worker 健康指标（吞吐/失败/堆积/心跳）契约与告警阈值', 'WPS→PG pull 允许写入的表/字段/幂等键/冲突处置与开关口径'],
    status: 'EXTERNAL_BLOCKED', detail: '未成文契约。候选侧代码/Compose 已有 Worker 实现与健康计数，但正式契约与健康指标阈值未获双底座负责人签字；运行态验证见 OPS-7 EXTERNAL_BLOCKED。',
    acceptance: '契约签字版与部署脚本/Worker 代码逐条对齐，含幂等/重试/死信/健康指标与告警阈值', impact: '条件阻断' },
  { id: 'DB-4', group: '双底座负责人', title: '同步失败 / 重试 / 幂等规则', owner: '双底座负责人 + 后端负责人', source: 'FIX02 P1-1 · FIX03 延续',
    materials: ['失败分类（可重试/不可重试）与重试次数/退避策略成文规则', '幂等键与唯一约束兜底、重复消费不重复写的验收口径', '死信/人工重放流程与审计要求', '对账与补偿机制（漂移发现/修复/告警）'],
    status: 'EXTERNAL_BLOCKED', detail: '未成文规则；候选侧代码与单测体现重试/幂等实现，但无负责人签字的规则文本与生产运行证据。',
    acceptance: '规则文本签字 + 隔离/预发环境按规则验证重复消费、失败重试、死信重放均符合预期', impact: '条件阻断' },
  { id: 'DB-5', group: '双底座负责人', title: '附件及 COS 契约', owner: '双底座负责人 + 后端负责人 + 安全负责人', source: 'FIX01 D8/B-14/B-15 · FIX02 P1-3',
    materials: ['对象存 COS、PG 存元数据与业务关联的成文口径', '对象键规则、签名 URL 有效期/算法', '大小/类型(MIME)/魔数校验口径', '生命周期/孤儿回收规则、删除一致性（对象与元数据一致或可对账）', '桶/环境隔离、最小权限/服务端加密/防盗链（安全负责人复核）'],
    status: 'EXTERNAL_BLOCKED', detail: '未成文契约；真实 COS NOT_RUN。代码层 attachmentStorage.js 有 put/get/delete 抽象与本地替代，不能替代生产 COS 契约与验证。',
    acceptance: '契约签字 + 预发桶按契约验证上传/下载/预签名/删除一致性/权限最小化', impact: '条件阻断' },
  { id: 'DB-6', group: '双底座负责人', title: '事务边界与错误码契约', owner: '双底座负责人 + 后端负责人（安全负责人复核越权/回滚条款）', source: 'FIX01 D7/B-07 · FIX02 P0-6',
    materials: ['全量错误码表：码值、HTTP 状态、含义、触发条件、客户端处置', '事务边界成文规范（业务行+附件+Outbox 同提交/回滚）', '跨表/跨服务一致性判定标准、失败回滚与部分失败口径', '幂等键与唯一约束兜底口径成文', '越权/回滚条款安全负责人复核签字位'],
    status: 'EXTERNAL_BLOCKED', detail: '未成文契约。错误码分散在 constants/r03Contracts.js 与各 Service；FIX03 新增的自动考核关闭码/权限拒绝码为候选侧约定，待并入契约。',
    acceptance: '错误码表与事务边界契约签字版归档，代码/测试与契约逐条一致', impact: '阻断' },

  // ================= 运维 =================
  { id: 'OPS-1', group: '运维', title: '正式服务器版本与生产只读盘点', owner: '运维负责人 + DBA（发布审批人授权；安全负责人复核脱敏）', source: 'FIX01 B-09/R-13 · FIX02 OPS-1',
    materials: ['授权后生产主机只读盘点留档：OS 版本/补丁、运行进程、监听端口、进程环境（脱敏）、PG 版本与扩展、Nginx/Cloudflare 版本与配置、COS 桶与 Outbox 在线状态、APM/日志采集挂接', '输出与隔离配置对照'],
    status: 'EXTERNAL_BLOCKED', detail: '无生产只读授权；未连接生产域名/5432/腾讯云；仓库只读核查不能替代生产主机盘点。',
    acceptance: '授权只读盘点报告归档并与候选配置差异逐项裁定', impact: '阻断' },
  { id: 'OPS-2', group: '运维', title: 'Node / PostgreSQL / Git 版本基线', owner: '运维负责人 + 后端负责人（DBA 提供 PG 版本）', source: 'FIX02 OPS-5',
    materials: ['生产与候选一致的 Node 版本（engines >=22.18.0；隔离实测 v22.23.2）', '生产 PostgreSQL 主/小版本与扩展清单（须为 PG 17 口径或书面裁定）', '生产构建 Git 版本与基线提交 SHA（可追溯至 8aab5c5 / FIX03 候选 HEAD）', '关键依赖锁定版本核对（express、pg、jsonwebtoken、bcrypt、multer、winston 等）'],
    status: '部分', detail: '候选侧版本已记录（Node v22.23.2、PG 17.10 隔离），生产版本未核查（EXTERNAL_BLOCKED）。',
    acceptance: '生产只读命令输出与候选版本基线逐项一致或差异有书面裁定', impact: '条件阻断' },
  { id: 'OPS-3', group: '运维', title: 'Nginx / HTTPS / 域名与边缘路由', owner: '运维负责人（安全负责人复核 TLS/上游）', source: 'FIX02 OPS-6/OPS-8 · FIX03 延续',
    materials: ['Nginx 站点配置（上游、端口、TLS 证书/协议/加密套件、HTTPS 跳转）', '证书来源/续期与到期时间', '域名解析/Cloudflare/边缘路由与旧链路保留口径', '上游超时/缓冲区/请求体大小与 Express 限制一致性核对'],
    status: 'EXTERNAL_BLOCKED', detail: '生产 Nginx/HTTPS/边缘配置未获取、未验证。',
    acceptance: '配置脱敏副本归档 + 预发/生产只读校验（TLS 扫描、上游探测）通过并签字', impact: '阻断' },
  { id: 'OPS-4', group: '运维', title: 'systemd / PM2 / Compose 正式编排形态裁定', owner: '运维负责人 + 后端负责人', source: 'FIX02 OPS-6 · FIX03 WP-C',
    materials: ['正式编排形态书面裁定：仓库自声明唯一权威生产编排为 deploy/docker-compose.production.yml；PM2 ecosystem.config.js / systemd 是否并存及处置', '正式编排文件版本与基线提交对应（含 FIX03 WP-C 修复后的 deploy/deploy.sh、rollback.sh、compose 文件）', '进程管理器看护/自动拉起/重启策略配置', 'Express 运行目录、工作目录、非 root 运行用户、环境变量来源与最小权限'],
    status: '部分', detail: '候选侧权威编排文件与静态审查已具备（FIX03 WP-C 修复 deploy/rollback Worker 覆盖等，见 FIX03 Compose 报告）；生产侧编排形态裁定与运行配置 EXTERNAL_BLOCKED。',
    acceptance: '运维出具正式编排裁定签字页 + 配置文件与候选基线 SHA256 对齐', impact: '阻断' },
  { id: 'OPS-5', group: '运维', title: '正式配置变量名称清单', owner: '运维负责人 + 后端负责人', source: 'FIX02 OPS-6/O-4 · FIX03 延续',
    materials: ['生产正式环境变量名称清单（不含值）：DB_*、JWT/SECRET、COS、FEISHU_*、OUTBOX_*、HSE_AUTO_ASSESSMENT_ENABLED（须显式为非 true 或由运维书面确认关闭）等', '与 server/.env.example、compose 文件 env_file/environment、deploy 脚本引用变量的对照表', '密钥来源（密钥管理/注入方式）与轮换责任人', '缺失/非法值默认关闭的变量口径确认（HSE_AUTO_ASSESSMENT_ENABLED 等）'],
    status: '缺失', detail: '无生产正式变量名称清单；FIX02 O-4 已指出 env 面文档不一致；FIX03 未获取生产 env 面。',
    acceptance: '变量名对照表签字归档，生产配置（脱敏）逐项匹配且无未声明变量', impact: '阻断' },
  { id: 'OPS-6', group: '运维', title: '日志、监控、磁盘、备份观测', owner: '运维负责人 + 后端负责人（安全负责人复核日志脱敏）', source: 'FIX01 B-18/R-14 · FIX02 OPS-7',
    materials: ['生产日志路径、轮转/保留策略、脱敏规则落地确认', '监控/APM 挂接：健康探针、错误率、响应时间、Outbox 堆积、Worker 失败告警', '磁盘容量/inode/附件与日志增长预警', '备份任务在线状态与失败告警', '审计日志（sys_operation_log）落库与可检索口径'],
    status: '部分', detail: '候选侧结构化日志与隔离证据已有；生产监控/磁盘/备份观测 NOT_RUN、告警未接入（EXTERNAL_BLOCKED）。',
    acceptance: '生产监控面板/告警规则截图或配置清单归档，触发一次测试告警验证送达', impact: '阻断' },
  { id: 'OPS-7', group: '运维', title: 'Outbox Worker 运行态健康证据（正式 Compose）', owner: '运维负责人（提供可用容器宿主/CI runner；后端负责人配合验证）', source: 'FIX03 WP-C · FIX02 WP-B EXTERNAL_BLOCKED',
    materials: ['可用容器运行时环境（Docker Engine + Compose v2 或等价，隔离主机/CI runner）——本轮本机与云主机均无运行时、GitHub runners=0', '按 deploy/docker-compose.production.yml 启动隔离环境的完整输出：所有服务 healthy、hse-outbox-worker 进程真实运行', 'Outbox 事件产生→领取→处理→状态变化证据（合成数据 + 隔离 PG）', 'Worker 异常退出后恢复、数据库断连后恢复、重复消费不重复业务写入证据', '部署与回滚后 Worker 正常启动证据、Worker 日志无秘密敏感数据检查、Worker 健康状态可监控检查（非仅 running）'],
    status: 'EXTERNAL_BLOCKED', detail: 'FIX03 WP-C 结论：运行态 EXTERNAL_BLOCKED（无 Docker/Compose 运行时，不安装 Docker、不把静态检查冒充运行态测试）；仅完成静态审查与脚本修复。最小外部环境需求/可复制命令/预期结果见 SPRINT13FIX03-COMPOSE-WORKER-VERIFICATION.md。',
    acceptance: '在具备容器运行时的隔离环境按报告命令逐项执行，11 项运行态断言全部 PASS 并留原始日志与状态表快照，运维/后端签字', impact: '阻断' },
  { id: 'OPS-8', group: '运维', title: '备份回滚与迁移失败恢复顺序（含 Worker 覆盖）', owner: '运维负责人 + DBA + 后端负责人（架构负责人复核）', source: 'FIX02 OPS-4 · FIX03 WP-C 修复',
    materials: ['生产迁移失败恢复顺序：停止写入与 Worker → 失败事务处置 → 增量迁移回滚（按账本逆向 SQL，人工审批）→ 保留日志', '应用回滚顺序：停看护/自动拉起 → 停当前 release 并确认端口释放 → 回退制品/配置 → 拉起上一稳定版本（含 hse-outbox-worker）→ 健康复核（含 Worker）→ 数据复核 → 记录上报', '已提交增量迁移不自动 DROP 的裁定口径', '回滚后指纹/关键表行数对账基准', 'deploy/backup-db.sh、cron-backup.sh、deploy.sh、rollback.sh 在正式环境的版本与执行权限'],
    status: '部分', detail: '候选侧 deploy/rollback 脚本与 Runbook 候选已具备（FIX03 WP-C 补齐 Worker 覆盖/重启校验，见 Compose 报告）；生产成文基准与真实演练 EXTERNAL_BLOCKED。',
    acceptance: '预发环境完整演练迁移失败→回滚→应用回滚→Worker 恢复→数据复核，记录归档并由运维/DBA 签字', impact: '阻断' },
  { id: 'OPS-9', group: '运维', title: '旧 H5 / 旧 Worker 写入路径处置方案', owner: '运维负责人 + 后端负责人 + 前端负责人（业务代表确认范围）', source: 'FIX01 B2/B3/B-20 · FIX02 OPS-8',
    materials: ['旧 H5 现状清单：前端仍调用旧 /api/mobile/*（71 处）、0 处 v1；旧会话模型在线状态', '旧 Worker（Cloudflare Worker/旧域名反代）现状与并行关系', '处置方案：首批不切流、不关闭旧链路；旧 H5 全量迁移到 Express v1、主机侧部署核实、边缘放开 v1、灰度/回退预案', '旧 Worker 下线前置条件（移动端 v1 全量切流+边缘路由放开+回退预案验证）', '首批发布说明中旧链路保留/后置的书面口径'],
    status: '部分', detail: '候选侧已有“首批不切流、旧链路冻结”口径；生产侧旧链路现状核实与下线/迁移方案 EXTERNAL_BLOCKED。',
    acceptance: '旧链路现状核实报告 + 首批冻结口径写入发布说明并获业务代表确认签字', impact: '非阻断' },

  // ================= 业务负责人 =================
  { id: 'BIZ-1', group: '业务负责人', title: 'D-1~D-6 权限书面裁定', owner: '业务负责人（安全负责人会签；发布审批人确认）', source: 'FIX01 G-1/G-2/G-6 · FIX02 决策表 D-1~D-6 · FIX03 WP-B',
    materials: ['D-1：township_manager 隐患列表可见范围（仅本乡镇 / 本乡镇+公司 / 全量）', 'D-2：员工选择器/档案/证件/画像/岗位/培训要求对非监督角色的可见角色×组织范围×字段', 'D-3：监督角色（admin/system_admin/hse_manager）在事故/三违记录上是否行级组织收敛', 'D-4：三违被检查人、事故责任部门是否允许跨组织选择及字段级归属规则', 'D-5：员工历史 /history/employee/:id、部门树 /departments、/departments/tree 是否纳入组织收敛', 'D-6：证件 / 安全画像 / 岗位培训要求导出与明细的本人或直属上级可见规则', '每项须有批准人、批准时间、决策版本、可见角色集合、组织范围、允许字段与验收口径'],
    status: 'EXTERNAL_APPROVAL_REQUIRED', detail: 'FIX02 决策表 D-1~D-6 全部未批准；FIX03 WP-B 未自行编造业务决定，仅对可确定组织边界的跨组织敏感访问做服务端行级过滤/fail-closed，并保持未批准项待审批状态（详见 SPRINT13FIX03-PERMISSIONS-CROSS-ORG-HARDENING.md）。',
    acceptance: '业务负责人逐项书面签字（批准人/时间/版本/口径）→ 决策表登记 → 对应守卫按批准口径解除/保留 → 隔离与回归复测通过', impact: '阻断' },
  { id: 'BIZ-2', group: '业务负责人', title: '首批事故模块开放范围', owner: '业务负责人（安全负责人会签）', source: 'FIX01 FIRST-RELEASE-SCOPE-FREEZE · FIX03 延续',
    materials: ['首批是否开放事故模块（列表/详情/新建）及开放角色/组织范围', '事故记录跨组织可见与责任部门归属口径（与 BIZ-1 D-3/D-4 联动）', '不开放项的菜单/权限/告知冻结口径'],
    status: 'EXTERNAL_APPROVAL_REQUIRED', detail: '未见业务负责人书面确认首批事故模块开放范围；候选侧按既有权限守卫未扩大开放。',
    acceptance: '业务负责人书面确认开放范围与角色矩阵，并写入首批发布说明', impact: '条件阻断' },
  { id: 'BIZ-3', group: '业务负责人', title: '三违首批人工业务范围', owner: '业务负责人', source: 'FIX01/FIX02 首批范围 · FIX03 延续',
    materials: ['三违首批开放的人工流程清单：人工登记 / 整改 / 复核 / 关闭 / 人工扣分登记 / 审核 / 调整 / 解锁 / 人工评分快照汇总', '三违被检查人/责任部门组织归属口径（与 BIZ-1 D-4 联动）', '首批不依赖自动扣分/自动撤销/自动传导的确认口径'],
    status: 'EXTERNAL_APPROVAL_REQUIRED', detail: '未见业务负责人书面确认三违首批人工业务范围；FIX03 WP-A 已验证人工 MANUAL 流程在开关关闭态正常（隔离库）。',
    acceptance: '业务负责人书面确认人工流程清单与角色范围，并写入首批发布说明', impact: '条件阻断' },
  { id: 'BIZ-4', group: '业务负责人', title: '自动考核关闭范围', owner: '业务负责人 + 双底座负责人（运维执行配置）', source: 'FIX01 B4 · FIX02 WP-A · FIX03 WP-A',
    materials: ['首批明确关闭的自动考核能力清单：自动扣分、自动撤销、自动传导、自动快照重算、自动补扣/历史回填（除授权人工补录外）、定时扫描、事件订阅、台账导入联动、台账喂数调度', '关闭状态的生产配置口径：HSE_AUTO_ASSESSMENT_ENABLED 缺失/空/非 true 一律关闭；生产显式不启用或书面确认', '解锁条件：WP-B/运行态 PASS + 经理岗权威台账（或书面豁免）+ 迁移入账本 + 独立验收签字 + 运维显式置 true 灰度', '自动考核关闭期间人工流程保持正常的确认'],
    status: 'EXTERNAL_APPROVAL_REQUIRED', detail: 'FIX03 WP-A 已在代码层封堵全部绕过路径并隔离实测；业务负责人对“自动考核首批关闭范围与解锁条件”的书面确认未取得。',
    acceptance: '业务负责人签字确认关闭范围/解锁条件；运维确认生产配置不含 enabled=true', impact: '条件阻断' },
  { id: 'BIZ-5', group: '业务负责人', title: '非首批入口隔离确认', owner: '业务负责人（安全负责人复核）', source: 'FIX01/FIX02 非首批清单 · FIX03 WP-A/WP-B',
    materials: ['非首批入口清单：自动考核类入口（自动评分/历史补录/调度触发/补偿重放等）、员工域未批准宽读端点、未批准跨组织访问、移动端 v1 未切流旧链路、COS 附件闭环等', '各入口的隔离方式确认：后端默认关闭/fail-closed/403/409 业务码/前端隐藏不替代后端控制', '首批发布说明中对用户/管理员的告知口径与回退预案'],
    status: 'EXTERNAL_APPROVAL_REQUIRED', detail: 'FIX03 已在服务端对自动考核与非批准跨组织访问实施默认关闭/fail-closed；业务负责人对非首批入口隔离清单的书面确认未取得。',
    acceptance: '业务负责人确认非首批入口隔离清单并签字，与候选隔离实测结果一致', impact: '条件阻断' },
];

const groupOrder = ['DBA', '双底座负责人', '运维', '业务负责人'];
function summarize() {
  const byGroup = {};
  const byStatus = {};
  const byImpact = {};
  for (const it of items) {
    byGroup[it.group] = byGroup[it.group] || { total: 0, status: {}, impact: {} };
    byGroup[it.group].total += 1;
    byGroup[it.group].status[it.status] = (byGroup[it.group].status[it.status] || 0) + 1;
    byGroup[it.group].impact[it.impact] = (byGroup[it.group].impact[it.impact] || 0) + 1;
    byStatus[it.status] = (byStatus[it.status] || 0) + 1;
    byImpact[it.impact] = (byImpact[it.impact] || 0) + 1;
  }
  return { total: items.length, byGroup, byStatus, byImpact, provided: byStatus['已提供'] || 0 };
}
const summary = summarize();
const json = { ...meta, summary, items };
fs.mkdirSync(path.join(ROOT, 'evidence', 'wp-d'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'evidence', 'wp-d', 'approval-checklist.json'), JSON.stringify(json, null, 2));

// ---------------- Markdown ----------------
const L = [];
L.push('# SPRINT13FIX03-PRODUCTION-APPROVAL-CHECKLIST — HSE-Sprint-13-FIX03 WP-D「生产审批材料最终整理（唯一清单）」', '');
L.push('| 项 | 内容 |', '| --- | --- |');
L.push(`| 工作线 | ${meta.task} |`);
L.push('| 候选基线 | `integration/hse-sprint13-fix02-release-gate` @ `8aab5c50a8f069e009d5e57b15498cadc3b6a2e5`（tree `b3445bec2c44224c72044de6784b2a2fcbf0bb28`） |');
L.push(`| 本轮候选分支 | \`${meta.candidate_branch}\` |`);
L.push('| 合并来源 | FIX01 `SPRINT13FIX01-EXTERNAL-DELIVERY-MATRIX.md` / `SPRINT13FIX01-EXTERNAL-REQUEST.md` / `SPRINT13FIX01-PRODUCTION-BLOCKERS.md`、FIX02 `SPRINT13FIX02-PRODUCTION-APPROVAL-CHECKLIST.md` / `evidence/wp-d/approval-checklist.json`（18 项） / `SPRINT13FIX02-PRODUCTION-BLOCKERS.md`、FIX03 WP-A/WP-B/WP-C 报告 |');
L.push('| 机器可读清单 | `F:\\hse-sprint13-fix03-gate\\evidence\\wp-d\\approval-checklist.json`（与本文件同口径、同编号） |');
L.push(`| 报告日期 | ${meta.report_date}（${meta.timezone}） |`);
L.push('| 生产准入口径 | **NOT_READY**；本清单不构成部署、切流、回滚、密钥轮换或生产发布授权 |');
L.push('');
L.push('> **状态口径**：`已提供`（外部责任方已交付且可复核）、`部分`（候选侧有代码/脚本/隔离实测，但生产权威交付物或成文基准缺失）、`缺失`（仓库、候选证据与隔离证据均无对应交付物）、`EXTERNAL_BLOCKED`（依赖外部责任方交付或生产授权，本轮无权限获取，不计 PASS）、`EXTERNAL_APPROVAL_REQUIRED`（业务规则未获书面批准，系统保守维持 fail-closed / 待审批）。');
L.push('> **禁止口径**：`NOT_RUN`、`EXTERNAL_BLOCKED`、`EXTERNAL_APPROVAL_REQUIRED`、`部分`、`缺失` 均不计 PASS；未收到材料不得标为“已提供”；不得自行生成权威 Schema/BASE 表/权威指纹替代 DBA 交付；代码通过、单测通过、报告完成、上传成功均 ≠ 生产 READY。');
L.push('');
L.push('---', '', '## 1. 统计总览', '');
L.push('| 分组 | 项数 | 状态分布 | 阻断等级分布 |', '| --- | --- | --- | --- |');
for (const g of groupOrder) {
  const s = summary.byGroup[g];
  L.push(`| ${g} | ${s.total} | ${Object.entries(s.status).map(([k, v]) => `${k} ${v}`).join('；')} | ${Object.entries(s.impact).map(([k, v]) => `${k} ${v}`).join('；')} |`);
}
L.push(`| **合计** | **${summary.total}** | ${Object.entries(summary.byStatus).map(([k, v]) => `${k} ${v}`).join('；')} | ${Object.entries(summary.byImpact).map(([k, v]) => `${k} ${v}`).join('；')} |`);
L.push('');
L.push(`**汇总**：唯一清单共 **${summary.total} 项**；**已提供 = ${summary.provided} 项**（外部权威材料在本轮窗口内无一项到位）；` +
  `EXTERNAL_BLOCKED ${summary.byStatus['EXTERNAL_BLOCKED'] || 0} 项、EXTERNAL_APPROVAL_REQUIRED ${summary.byStatus['EXTERNAL_APPROVAL_REQUIRED'] || 0} 项、部分 ${summary.byStatus['部分'] || 0} 项、缺失 ${summary.byStatus['缺失'] || 0} 项；` +
  `阻断 ${summary.byImpact['阻断'] || 0} 项、条件阻断 ${summary.byImpact['条件阻断'] || 0} 项、非阻断 ${summary.byImpact['非阻断'] || 0} 项。`);
L.push('');
L.push('## 2. 唯一清单总表', '');
L.push('| 编号 | 分组 | 项 | 责任人（主责+会签） | 当前状态 | 阻断等级 | 合并来源 |', '| --- | --- | --- | --- | --- | --- | --- |');
for (const it of items) L.push(`| ${it.id} | ${it.group} | ${it.title} | ${it.owner} | ${it.status} | ${it.impact} | ${it.source} |`);
L.push('', '---', '', '## 3. 逐项明细（责任人 · 材料 · 当前状态 · 验收标准 · 阻断等级）', '');
for (const g of groupOrder) {
  L.push(`### 3.${groupOrder.indexOf(g) + 1} ${g}`, '');
  for (const it of items.filter((x) => x.group === g)) {
    L.push(`#### ${it.id} ${it.title}`, '');
    L.push('| 字段 | 内容 |', '| --- | --- |');
    L.push(`| 编号 / 分组 | ${it.id} / ${g} |`);
    L.push(`| 责任人 | ${it.owner} |`);
    L.push(`| 合并来源 | ${it.source} |`);
    L.push(`| 必须提供的具体材料 | ${it.materials.map((m, i) => `${i + 1}) ${m}`).join('；')} |`);
    L.push(`| 当前状态 | **${it.status}** — ${it.detail} |`);
    L.push(`| 验收标准（可执行） | ${it.acceptance} |`);
    L.push(`| 阻断等级 | **${it.impact}** |`);
    L.push('');
  }
}
L.push('---', '', '## 4. 与 FIX02 清单的合并映射', '');
L.push('| FIX03 编号 | 合并自 FIX01/FIX02 项 | 说明 |', '| --- | --- | --- |');
const map = [['DBA-1', 'FIX02 P0-1 / FIX01 D1a', '原样保留'], ['DBA-2', 'FIX02 P0-2 / FIX01 D1b', '原样保留'], ['DBA-3', 'FIX02 P0-3 / FIX01 D2', '原样保留'], ['DBA-4', 'FIX02 P0-4 / FIX01 D3', '原样保留'], ['DBA-5', 'FIX02 P0-5 / FIX01 D4', '原样保留'], ['DBA-6', 'FIX02 P0-4 / OPS-4 / FIX01 MIGRATION-VERIFY', '由迁移账本与回滚中单列“正式实例执行验证”'], ['DBA-7', 'FIX02 OPS-2 / FIX01 BACKUP-RESTORE', '归入 DBA 组'], ['DBA-8', 'FIX02 OPS-2/OPS-3 中的 PITR', '单列为独立项'], ['DBA-9', 'FIX02 OPS-3', '原样保留（责任人保留发布审批人+业务代表）'], ['DB-1', 'FIX01/FIX02 双底座定义', '新增归组：双底座负责人'], ['DB-2', 'FIX02 P1-1/P1-2 中飞书只读副本条款', '单列飞书只读副本契约'], ['DB-3', 'FIX02 P1-1', '原样保留 + FIX03 Worker 健康指标'], ['DB-4', 'FIX02 P1-1 中重试/幂等', '单列同步失败/重试/幂等规则'], ['DB-5', 'FIX02 P1-3', '原样保留'], ['DB-6', 'FIX02 P0-6', '原样保留'], ['OPS-1', 'FIX02 OPS-1', '原样保留'], ['OPS-2', 'FIX02 OPS-5', '原样保留'], ['OPS-3', 'FIX02 OPS-6 中 Nginx/HTTPS', '单列 Nginx/HTTPS/边缘'], ['OPS-4', 'FIX02 OPS-6', '原样保留 + FIX03 WP-C'], ['OPS-5', 'FIX02 OPS-6 / FIX02 WP-B O-4', '单列正式配置变量名称清单'], ['OPS-6', 'FIX02 OPS-7', '原样保留'], ['OPS-7', 'FIX03 WP-C 新增', 'Outbox Worker 正式 Compose 运行态健康证据（EXTERNAL_BLOCKED）'], ['OPS-8', 'FIX02 OPS-4', '原样保留 + FIX03 WP-C 修复 Worker 覆盖'], ['OPS-9', 'FIX02 OPS-8', '原样保留'], ['BIZ-1', 'FIX02 决策表 D-1~D-6（FIX02 WP-C）', '权限书面裁定（EXTERNAL_APPROVAL_REQUIRED）'], ['BIZ-2', 'FIX01/FIX02 首批范围', '事故模块开放范围'], ['BIZ-3', 'FIX01/FIX02 首批范围', '三违首批人工业务范围'], ['BIZ-4', 'FIX01 B4 / FIX02 WP-A / FIX03 WP-A', '自动考核关闭范围与解锁条件'], ['BIZ-5', 'FIX03 WP-A/WP-B', '非首批入口隔离确认']];
for (const r of map) L.push(`| ${r[0]} | ${r[1]} | ${r[2]} |`);
L.push('', '---', '', '## 5. 与 FIX02 清单（18 项）的覆盖对照', '');
L.push('- FIX02 P0-1…P0-6 → FIX03 DBA-1…DBA-5、DB-6（全部保留，状态不变）。');
L.push('- FIX02 P1-1 → DB-3 + DB-4 + DB-2；P1-2 → DB-1 + DB-6（API 契约并入）；P1-3 → DB-5；P1-4（经理岗三违与月度考核权威台账定义）→ 并入 BIZ-3/BIZ-4 与 DB-3（自动考核解锁前置，单独书面豁免仍待提供）。');
L.push('- FIX02 OPS-1…OPS-8 → OPS-1…OPS-9（拆出 OPS-3 Nginx/HTTPS、OPS-5 正式配置变量名称清单；PITR 拆为 DBA-8；新增 OPS-7 Outbox Worker 运行态健康证据；其余保留）。');
L.push('- 新增业务负责人组 BIZ-1…BIZ-5（FIX01/FIX02/FIX03 业务裁定与范围确认汇总）。');
L.push('- **FIX02 原 18 项无一项被删除或放宽；所有 FIX02 状态为 EXTERNAL_BLOCKED/部分/缺失 的项在 FIX03 全部仍为 EXTERNAL_BLOCKED/部分/缺失；无一项被标为“已提供”。**');
L.push('', '---', '', '## 6. 本轮新增/变化说明（FIX03）', '');
L.push('- 新增 `OPS-7 Outbox Worker 运行态健康证据`：FIX03 WP-C 复核无 Docker/Compose 运行时，运行态 **EXTERNAL_BLOCKED**（不安装 Docker、不把静态检查冒充运行态测试）；补充静态审查、脚本修复与最小外部环境需求/可复制命令/预期结果（`SPRINT13FIX03-COMPOSE-WORKER-VERIFICATION.md`）。');
L.push('- 新增业务负责人组 `BIZ-1…BIZ-5`：D-1~D-6 仍全部未批准（`EXTERNAL_APPROVAL_REQUIRED`）；FIX03 WP-B 仅做保守实现（可确定组织边界做服务端行级过滤；无法确定继续 fail-closed），未编造业务决定、未扩大管理员权限。');
L.push('- 自动考核：FIX03 WP-A 封堵残留绕过（`fillMissingDeductions*`、`executionMode=backfill` 参数伪造、`executeScoring` 按日期隐式 backfill、台账喂数调度），但“自动考核关闭范围与解锁条件”仍待 `BIZ-4` 书面确认；“自动考核解锁前置（经理岗权威台账/豁免）”仍待交付。');
L.push('- 本清单为**唯一权威生产审批清单**；FIX01/FIX02 清单仅作历史来源引用，如有冲突以本清单为准。');
L.push('', '---', '', '## 7. 边界声明', '');
L.push('- ' + meta.boundary);
L.push('- 未把任何 `EXTERNAL_BLOCKED` / `EXTERNAL_APPROVAL_REQUIRED` / `NOT_RUN` / `部分` / `缺失` 写成 PASS 或已提供。');
L.push('- 代码通过、单测通过、隔离库实测、报告完成、上传成功均不等于 ChatGPT 独立验收通过，更不等于生产 READY。');
L.push('');
fs.writeFileSync(path.join(ROOT, 'deliverables', 'SPRINT13FIX03-PRODUCTION-APPROVAL-CHECKLIST.md'), L.join('\n'));
console.log(JSON.stringify({ total: summary.total, byGroup: Object.fromEntries(groupOrder.map((g) => [g, summary.byGroup[g].total])), byStatus: summary.byStatus, byImpact: summary.byImpact }));