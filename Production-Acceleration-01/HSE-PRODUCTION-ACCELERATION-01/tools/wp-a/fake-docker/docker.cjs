'use strict';
/**
 * WP-A fake docker：仅用于本地行为测试，模拟 deploy/rollback 门禁依赖的 inspect/exec 行为。
 * 场景由环境变量 FAKE_SCENARIO 决定，不触碰真实 Docker。
 *
 * 场景:
 *   healthy            — running + Health.Status=healthy
 *   stale-heartbeat    — running + Health.Status=unhealthy（心跳过期）；exec CLI 退出 1
 *   exited             — State.Status=exited
 *   db-failure         — running + Health.Status=unhealthy（DB 不可达）；exec CLI 退出 1
 *   none-health        — running, 无 Health 状态；exec CLI 按场景返回（success exec-ok / fail exec-fail）
 */
const scenario = process.env.FAKE_SCENARIO || 'healthy';

function parseArgs(argv) {
  return argv.slice(2);
}

const args = parseArgs(process.argv);

function statusFor() {
  switch (scenario) {
    case 'exited':
      return 'exited';
    default:
      return 'running';
  }
}

function healthFor() {
  switch (scenario) {
    case 'healthy':
      return 'healthy';
    case 'stale-heartbeat':
    case 'db-failure':
      return 'unhealthy';
    case 'none-health':
      return 'none';
    default:
      return 'none';
  }
}

if (args[0] === 'inspect') {
  const format = args[1] || '';
  if (format.includes('State.Status')) {
    process.stdout.write(statusFor() + '\n');
    process.exit(0);
  }
  if (format.includes('State.Health')) {
    process.stdout.write(healthFor() + '\n');
    process.exit(0);
  }
  process.exit(1);
}

if (args[0] === 'exec') {
  // docker exec <container> node scripts/outbox-worker-healthcheck.cjs
  if (scenario === 'stale-heartbeat' || scenario === 'db-failure') {
    process.stdout.write(JSON.stringify({ healthy: false, reasons: ['HEARTBEAT_STALE'] }) + '\n');
    process.exit(1);
  }
  if (scenario === 'none-health' && process.env.FAKE_EXEC_FAIL === '1') {
    process.stdout.write(JSON.stringify({ healthy: false, reasons: ['DB_UNREACHABLE'] }) + '\n');
    process.exit(1);
  }
 process.stdout.write(JSON.stringify({ healthy: true }) + '\n');
  process.exit(0);
}

process.exit(1);
