#!/usr/bin/env node
/**
 * HSE-Sprint-13-FIX02 WP-B — 正式 Compose 编排静态审查工具（只读）。
 *
 * 目的：在没有 Docker / docker compose 的环境下，对唯一权威生产编排
 *   deploy/docker-compose.production.yml 做结构化解析与不变量核对，
 *   输出 JSON 报告供验收报告引用。本工具不启动任何容器、不构建镜像、不访问网络/数据库。
 *
 * 用法：
 *   node compose-static-review.mjs --worktree <candidate-worktree> --out <report.json>
 *
 * 退出码：
 *   0 = 静态解析完成（不变量核对结果以 JSON 内 invariants.*.ok 为准，不因观察项失败而置 1）
 *   2 = 解析/读取失败
 *
 * 注意：js-yaml 取自候选工作树 server/node_modules（只读引用），不写入仓库。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--worktree') o.worktree = argv[++i];
    else if (a.startsWith('--worktree=')) o.worktree = a.slice('--worktree='.length);
    else if (a === '--out') o.out = argv[++i];
    else if (a.startsWith('--out=')) o.out = a.slice('--out='.length);
  }
  return o;
}

const opts = parseArgs(process.argv.slice(2));
if (!opts.worktree || !opts.out) {
  console.error('--worktree 与 --out 为必填');
  process.exit(2);
}

const composeRel = path.join('deploy', 'docker-compose.production.yml');
const composePath = path.join(opts.worktree, composeRel);

let yaml;
try {
  const yamlPath = path.join(opts.worktree, 'server', 'node_modules', 'js-yaml');
  yaml = await import('module').then((m) => m.createRequire(fileURLToPath(import.meta.url))(yamlPath));
} catch (e) {
  console.error('无法加载 js-yaml:', e.message);
  process.exit(2);
}

let raw, doc;
try {
  raw = fs.readFileSync(composePath, 'utf8');
  doc = yaml.load(raw);
} catch (e) {
  console.error('解析编排文件失败:', e.message);
  process.exit(2);
}

// ---- 提取环境变量引用（静态文本扫描；跳过注释行，避免把注释里的 ${VAR:?…} 占位示例计入） ----
const required = []; // ${VAR:?message} 缺一则 compose 解析失败
const optional = []; // ${VAR:-default}
const codeLines = raw.split(/\r?\n/).filter((ln) => ln.trimStart().charAt(0) !== '#');
const codeText = codeLines.join('\n');
const varRe = /\$\{([A-Z0-9_]+)(:[-?][^}]*)\}/g;
let m;
while ((m = varRe.exec(codeText)) !== null) {
  const [, name, tail] = m;
  if (tail.startsWith(':?')) required.push(name);
  else optional.push(name);
}
const uniq = (a) => [...new Set(a)];

const services = doc.services || {};
const findings = [];
function addFinding(sev, code, service, detail, file, refs) {
  findings.push({ severity: sev, code, service: service || null, detail, file: file || composeRel, refs: refs || [] });
}

// ---- 服务级不变量核对 ----
const svcReport = {};
function checkService(name) {
  const s = services[name];
  if (!s) {
    addFinding('fail', 'SERVICE_MISSING', name, '编排中未定义该服务');
    return null;
  }
  const r = {
    restart: s.restart || null,
    image: s.image || null,
    build: s.build || null,
    ports: s.ports || [],
    networks: s.networks || [],
    depends_on: s.depends_on || null,
    healthcheck: s.healthcheck || null,
    volumes: s.volumes || [],
    deploy: s.deploy || null,
    security: { security_opt: s.security_opt || null, cap_drop: s.cap_drop || null, read_only: s.read_only || null },
    logging: s.logging || null,
    invariants: [],
  };
  const ok = (cond, code, detail) => r.invariants.push({ code, ok: !!cond, detail });
  // backup 为一次性 profile 服务，不设 restart 策略；其余常驻服务要求 unless-stopped。
  if (name !== 'backup') {
    ok(s.restart === 'unless-stopped', 'RESTART_UNLESS_STOPPED', 'restart 策略应为 unless-stopped');
  } else {
    r.invariants.push({ code: 'RESTART_POLICY_NA', ok: true, detail: '一次性备份服务，不设 restart 策略（符合预期）' });
  }
  ok(Array.isArray(r.networks) && r.networks.includes('hse-network'), 'NETWORK_HSE', '应接入 hse-network');
  return r;
}

for (const name of ['hse-frontend', 'hse-backend', 'hse-outbox-worker', 'hse-db', 'backup']) {
  svcReport[name] = checkService(name);
}

// hse-db 专属
const db = svcReport['hse-db'];
if (db) {
  db.invariants.push({ code: 'DB_IMAGE', ok: services['hse-db'].image === 'postgres:17-alpine', detail: '数据库镜像 postgres:17-alpine' });
  const hp = services['hse-db'].healthcheck || {};
  db.invariants.push({ code: 'DB_HEALTHCHECK', ok: Array.isArray(hp.test) || typeof hp.test === 'string', detail: '应配置 pg_isready 健康检查' });
  const boundLocal = (services['hse-db'].ports || []).some((p) => String(p).startsWith('127.0.0.1:'));
  db.invariants.push({ code: 'DB_PORT_LOCALONLY', ok: boundLocal, detail: '数据库端口应仅绑定 127.0.0.1' });
  const vol = (services['hse-db'].volumes || []).some((v) => String(v).includes('postgres_data:/var/lib/postgresql/data'));
  db.invariants.push({ code: 'DB_PERSIST_VOLUME', ok: vol, detail: '数据目录应挂持久化卷 postgres_data' });
}

// hse-backend 专属
const be = svcReport['hse-backend'];
if (be) {
  const hp = services['hse-backend'].healthcheck || {};
  be.invariants.push({ code: 'BE_HEALTHCHECK_FETCH', ok: JSON.stringify(hp.test).includes('/api/health'), detail: '健康检查应探活 /api/health' });
  const local = (services['hse-backend'].ports || []).some((p) => String(p).startsWith('127.0.0.1:'));
  be.invariants.push({ code: 'BE_PORT_LOCALONLY', ok: local, detail: '后端端口应仅绑定 127.0.0.1' });
  be.invariants.push({ code: 'BE_UPLOADS_VOLUME', ok: (services['hse-backend'].volumes || []).some((v) => String(v).includes('uploads_data:/app/uploads')), detail: '上传目录应挂持久化卷' });
}

// hse-outbox-worker 专属
const wk = svcReport['hse-outbox-worker'];
if (wk) {
  const hp = services['hse-outbox-worker'].healthcheck || {};
  wk.invariants.push({ code: 'WORKER_HEALTHCHECK_DISABLED', ok: hp && hp.disable === true, detail: 'Worker 无 HTTP，应禁用继承的 API 健康检查（不伪造 healthy）' });
  wk.invariants.push({ code: 'WORKER_READONLY', ok: services['hse-outbox-worker'].read_only === true, detail: 'Worker 根文件系统应只读' });
  wk.invariants.push({ code: 'WORKER_REPLICA_ONE', ok: (services['hse-outbox-worker'].deploy || {}).replicas === 1, detail: 'Worker 应为单副本' });
  wk.invariants.push({ code: 'WORKER_COMMAND', ok: JSON.stringify(services['hse-outbox-worker'].command).includes('run-outbox-worker.cjs'), detail: 'Worker 命令应为 outbox worker 脚本' });
}

// hse-frontend 专属
const fe = svcReport['hse-frontend'];
if (fe) {
  const hp = services['hse-frontend'].healthcheck || {};
  fe.invariants.push({ code: 'FE_HEALTHCHECK', ok: JSON.stringify(hp.test).includes('wget'), detail: '前端健康检查使用 busybox wget' });
}

// backup 专属
const bk = svcReport['backup'];
if (bk) {
  bk.invariants.push({ code: 'BACKUP_PROFILE', ok: JSON.stringify(services['backup'].profiles || []).includes('backup'), detail: '备份服务应挂 backup profile（一次性执行）' });
}

// ---- 顶层不变量 ----
const top = {
  volumes: Object.keys(doc.volumes || {}),
  networks: Object.keys(doc.networks || {}),
  requiredEnv: uniq(required),
  optionalEnv: uniq(optional),
};

// ---- 观察项（静态，非实测失败） ----
// 1) CI workflow 仍引用旧编排/旧服务名（ci-cd.yml / deploy.yml），与权威编排服务名不一致。
addFinding('observation', 'CI_COMPOSE_LEGACY_REF', null,
  'CI 工作流 ci-cd.yml/deploy.yml 仍使用 `docker-compose.yml -f docker-compose.production.yml` 与旧服务名 frontend/backend/nginx；权威编排服务名为 hse-frontend/hse-backend/hse-outbox-worker/hse-db。需在具备 Docker 的环境核对 CI 部署目标是否已切换。',
  '.github/workflows/ci-cd.yml',
  ['.github/workflows/ci-cd.yml:355', '.github/workflows/ci-cd.yml:358', '.github/workflows/deploy.yml:133', '.github/workflows/deploy.yml:134']);
// 2) 备份/回滚脚本的服务列表未含 Worker。
addFinding('observation', 'SCRIPT_WORKER_NOT_RESTARTED', 'hse-outbox-worker',
  'deploy.sh/rollback.sh 的重启/回滚服务列表为 hse-db/hse-backend/hse-frontend，未显式包含 hse-outbox-worker；需运行态确认 Worker 随栈恢复或由 restart:unless-stopped 自动拉起。',
  'deploy/deploy.sh',
  ['deploy/deploy.sh:154', 'deploy/rollback.sh:339', 'deploy/rollback.sh:498']);
// 3) Shell 备份脚本读取 DB_PASSWORD，与统一 POSTGRES_PASSWORD 模型可能不一致。
addFinding('observation', 'BACKUP_SCRIPT_PASSWORD_SOURCE', 'backup',
  'deploy/backup-db.sh 与 deploy/cron-backup.sh 从 .env.production 读取 DB_PASSWORD；权威模型已统一为 POSTGRES_PASSWORD 单一来源（compose 注入 DB_PASSWORD/PGPASSWORD）。若 .env.production 仅写 POSTGRES_PASSWORD，Shell 备份路径可能取不到密码，需运行态核对。',
  'deploy/backup-db.sh',
  ['deploy/backup-db.sh:52', 'deploy/cron-backup.sh:87', 'deploy/cron-backup.sh:89']);
// 4) 环境变量面：runbook 列 DATA_ENCRYPTION_KEY/TRUST_PROXY/PYTHON_PATH 等，compose 示例未列全。
addFinding('observation', 'ENV_SURFACE_RECONCILE', null,
  'PRODUCTION_READINESS_RUNBOOK.md 列有 DATA_ENCRYPTION_KEY、TRUST_PROXY、PYTHON_PATH、OUTBOX_IN_PROCESS_WORKER_ENABLED、ALLOW_INTEGRATION_TESTS 等生产变量；deploy/.env.production.example 未全部列出，需在外部环境核对最终 env 面。',
  'deploy/PRODUCTION_READINESS_RUNBOOK.md',
  ['deploy/PRODUCTION_READINESS_RUNBOOK.md:21-29', 'deploy/.env.production.example:13-41']);
// 5) 存在两份前端 Dockerfile；权威 compose 使用 deploy/Dockerfile.frontend（含 nginx.conf）。
addFinding('observation', 'FRONTEND_DOCKERFILE_DUAL', 'hse-frontend',
  'deploy/Dockerfile.frontend 复制 deploy/nginx.conf；deploy/frontend/Dockerfile 未复制 nginx 配置。权威编排 hse-frontend.build.dockerfile = deploy/Dockerfile.frontend，需运行态确认另一副本未被误用。',
  'deploy/Dockerfile.frontend',
  ['deploy/Dockerfile.frontend:44', 'deploy/frontend/Dockerfile:16-22']);
// 6) 监控编排文件缺失（可选，脚本按 ! -f 跳过）。
addFinding('observation', 'MONITORING_COMPOSE_ABSENT', null,
  'deploy.sh 引用 monitoring/docker-compose.monitoring.yml，但该文件不在候选工作树；脚本按 ! -f 守卫跳过监控起停。生产若启用可观测性，需先补齐该编排。',
  'deploy/deploy.sh',
  ['deploy/deploy.sh:37', 'deploy/deploy.sh:220-224', 'deploy/deploy.sh:247-250']);
// 7) 监控默认弱口令仅出现在脚本提示文案，需确认生产不以默认口令启用 Grafana。
addFinding('observation', 'MONITORING_DEFAULT_CRED_HINT', null,
  'deploy.sh:235 文案提示 Grafana 默认 admin/admin；该提示仅在可选监控启用时出现。生产环境若启用监控，必须更换默认口令并核对编排无硬编码弱口令。',
  'deploy/deploy.sh',
  ['deploy/deploy.sh:235']);

const report = {
  tool: 'compose-static-review.mjs',
  generatedAt: new Date().toISOString(),
  worktree: opts.worktree,
  compose: composeRel,
  parseOk: true,
  requiredEnv: top.requiredEnv,
  optionalEnv: top.optionalEnv,
  volumes: top.volumes,
  networks: top.networks,
  services: svcReport,
  findings,
};

fs.writeFileSync(opts.out, JSON.stringify(report, null, 2), 'utf8');
console.log('static review written:', opts.out);
console.log('services:', Object.keys(svcReport).join(','));
console.log('requiredEnv:', top.requiredEnv.join(','));
console.log('findings:', findings.length);
