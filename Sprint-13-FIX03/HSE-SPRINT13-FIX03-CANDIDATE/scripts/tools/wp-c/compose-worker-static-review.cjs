// HSE-Sprint-13-FIX03 WP-C — 权威 Compose + Outbox Worker 静态审查（只读）
// 输出 JSON：服务不变量、Worker 健康证据面、O-1~O-7 静态核对结果。
const yaml = require("F:/hse-sprint13-fix03-gate/worktrees/wp-c/server/node_modules/js-yaml");
const fs = require("node:fs");
const path = require("node:path");

const wt = process.argv[2] || "F:/hse-sprint13-fix03-gate/worktrees/wp-c";
const composePath = path.join(wt, "deploy/docker-compose.production.yml");
const doc = yaml.load(fs.readFileSync(composePath, "utf8"));

const services = doc.services || {};
const svc = (name) => services[name] || null;

const invariant = (ok, detail) => ({ ok, detail });

const review = {
  composeFile: "deploy/docker-compose.production.yml",
  services: {},
  worker: { evidenceSurface: {}, gaps: [] },
};

function inspect(name) {
  const s = svc(name);
  if (!s) return { exists: false };
  const healthcheck = s.healthcheck || {};
  const depends = s.depends_on || {};
  return {
    exists: true,
    restart: s.restart || null,
    replicas: (s.deploy && s.deploy.replicas) ?? null,
    readOnly: s.read_only === true,
    healthcheckDisabled: healthcheck.disable === true,
    healthcheckTest: healthcheck.test || null,
    dependsOn: Object.keys(depends).map((k) => ({
      service: k,
      condition: (depends[k] && depends[k].condition) || null,
    })),
    envFile: s.env_file || null,
    securityOpt: s.security_opt || null,
    capDrop: s.cap_drop || null,
    command: s.command || null,
    ports: s.ports || null,
  };
}

for (const name of ["hse-frontend", "hse-backend", "hse-outbox-worker", "hse-db", "backup"]) {
  review.services[name] = inspect(name);
}

const checks = [];
const w = review.services["hse-outbox-worker"];
checks.push(invariant(w.exists, "Worker 服务定义存在"));
checks.push(invariant(w.command && /run-outbox-worker\.cjs/.test(JSON.stringify(w.command)), "Worker 命令 = node scripts/run-outbox-worker.cjs"));
checks.push(invariant(w.healthcheckDisabled, "Worker healthcheck.disable=true（不伪造 healthy）"));
checks.push(invariant(w.restart === "unless-stopped", "Worker restart=unless-stopped"));
checks.push(invariant(w.replicas === 1, "Worker 单副本 replicas=1"));
checks.push(invariant(w.readOnly === true, "Worker read_only=true"));
checks.push(
  invariant(
    w.dependsOn.some((d) => d.service === "hse-db" && d.condition === "service_healthy"),
    "Worker depends_on hse-db service_healthy"
  )
);
checks.push(invariant(!w.ports, "Worker 不监听宿主/栈内 HTTP 端口"));

const b = review.services["hse-backend"];
checks.push(invariant(b.dependsOn.some((d) => d.service === "hse-db" && d.condition === "service_healthy"), "Backend depends_on hse-db service_healthy"));
const f = review.services["hse-frontend"];
checks.push(
  invariant(
    f.dependsOn.some((d) => d.service === "hse-backend" && d.condition === "service_healthy"),
    "Frontend depends_on hse-backend service_healthy"
  )
);
const db = review.services["hse-db"];
checks.push(invariant((db.ports || []).join("").includes("127.0.0.1"), "DB 端口仅绑回环"));

review.invariants = checks.map((c, i) => ({ idx: i + 1, ...c }));
review.invariantsAllOk = checks.every((c) => c.ok);

review.worker.evidenceSurface = {
  stateMachine: "pg_sync_outbox.status: pending / retry_wait / processing / done / dead；映射表 sync_status: pending / synced / error / manual_review",
  countersPerRunOnce: "claimed, done, retry_wait, dead, skipped_duplicate, lease_lost, manual_review, released（runOnce summary JSON）",
  heartbeat: "OUTBOX_HEARTBEAT_INTERVAL_MS；批内尾部行续租 UPDATE locked_at；租约过期回收由 claimBatch 识别",
  leaseGuard: "所有状态 CAS 带 status='processing' AND locked_by=workerId；租约丢失零 map 写入",
  idempotency: "mapRow.sync_status=synced 时 skipped_duplicate；upsert feishu_record_id/sync_hash",
  gracefulExit: "SIGTERM/SIGINT → runtime.stop 中断退避、等待在途、releaseUnprocessed 归还租约、关闭自有 Pool；二次信号强制退出",
  adminStatsEndpoint: "GET /api/admin/outbox/stats（admin/system_admin）：outboxByStatus / mapByStatus / oldestPendingAgeSeconds",
  runtimeStateExposed: false,
  runtimeStateNote: "runtime.getState()（runsCompleted/consecutiveErrors/lastSuccessAt/lastSummary/workerId）仅进程内，独立 Worker 容器无 HTTP 端点暴露；/api/health 不含 Worker 运行态。",
};

console.log(JSON.stringify(review, null, 2));
