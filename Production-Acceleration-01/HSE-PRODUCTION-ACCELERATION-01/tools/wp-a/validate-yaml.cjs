'use strict';
/**
 * WP-A 静态校验：解析 compose 与 GitHub Actions YAML，校验 WP-A 改动的结构性约束。
 * 输出 JSON 到 stdout，便于落盘为证据。不连接 Docker、不连接生产。
 */
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const root = 'F:/hse-production-acceleration-01/worktrees/candidate';
const serverRequire = createRequire(path.join(root, 'server', 'package.json'));
const yaml = serverRequire('js-yaml');

const results = { checks: [], errors: [] };

function check(name, ok, detail) {
  results.checks.push({ name, ok: Boolean(ok), detail: detail || null });
  if (!ok) results.errors.push(name);
}

function loadYaml(rel) {
  const text = fs.readFileSync(path.join(root, rel), 'utf8');
  return { text, data: yaml.load(text) };
}

// ---- docker-compose.production.yml ----
try {
  const compose = loadYaml('deploy/docker-compose.production.yml');
  const services = compose.data.services || {};
  check('compose.services.exist', ['hse-frontend', 'hse-backend', 'hse-outbox-worker', 'hse-db'].every((s) => services[s]),
    Object.keys(services).join(','));

  const worker = services['hse-outbox-worker'] || {};
  const env = worker.environment || {};
  check('compose.worker.env.heartbeatFile', env.OUTBOX_HEARTBEAT_FILE === '/tmp/outbox-worker-heartbeat.json');
  check('compose.worker.env.mergedWithBackend', env.DB_HOST === 'hse-db' && env.DB_NAME !== undefined,
    `DB_HOST=${env.DB_HOST}`);
  check('compose.worker.healthcheck.script',
    Array.isArray(worker.healthcheck && worker.healthcheck.test) &&
    String(worker.healthcheck.test.join(' ')).includes('outbox-worker-healthcheck.cjs'));
  check('compose.worker.tmpfs', Array.isArray(worker.tmpfs) && worker.tmpfs.includes('/tmp'));
  check('compose.worker.readOnly', worker.read_only === true);
  check('compose.worker.command', Array.isArray(worker.command) && worker.command.join(' ').includes('run-outbox-worker.cjs'));
} catch (err) {
  check('compose.parse', false, err.message);
}

// ---- workflows ----
async function main() {
  try {
    const cicd = loadYaml('.github/workflows/ci-cd.yml');
    const deployJob = cicd.data.jobs && cicd.data.jobs.deploy;
    check('ci-cd.deploy.jobExists', Boolean(deployJob));
    const condition = String(deployJob && deployJob.if || '');
    check('ci-cd.deploy.manualOnly',
      condition.includes('workflow_dispatch') && condition.includes('inputs.deploy_enabled'),
      condition);
    const deploySteps = JSON.stringify(deployJob && deployJob.steps || []);
    check('ci-cd.deploy.usesDeployScript', deploySteps.includes('./deploy/deploy.sh'));
    check('ci-cd.deploy.noWeakWarning', !deploySteps.includes('WARNING: Health check failed'));
  } catch (err) {
    check('ci-cd.parse', false, err.message);
  }

  try {
    const deploy = loadYaml('.github/workflows/deploy.yml');
    const jobNames = Object.keys((deploy.data.jobs) || {});
    check('deploy.yml.jobs.renamed', jobNames.includes('build-verify') && !jobNames.includes('build-and-deploy'),
      jobNames.join(','));
    const allSteps = JSON.stringify(deploy.data.jobs || {});
    check('deploy.yml.noSshDeploy', !allSteps.includes('appleboy/ssh-action'));
    check('deploy.yml.noUpCommand', !allSteps.includes('up -d'));
  } catch (err) {
    check('deploy.yml.parse', false, err.message);
  }

  results.passed = results.errors.length === 0;
  console.log(JSON.stringify(results, null, 2));
  process.exit(results.passed ? 0 : 1);
}

main();
