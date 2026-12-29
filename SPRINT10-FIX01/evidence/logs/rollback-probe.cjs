'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Client } = require('F:/hse-sprint10/worktrees/sprint10-fix01/server/node_modules/pg');
const runner = require('F:/hse-sprint10/worktrees/sprint10-fix01/server/db/migrations/run-sprint10-migrations.cjs');
const REPO = 'F:/hse-sprint10/worktrees/sprint10-fix01';
const dbName = process.argv[2] || 'test_hse_fix01_rollback';
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fix01-rollback-'));
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO, 'server/db/migrations/sprint10-migration-manifest.json'), 'utf8'));
  for (const e of manifest.entries) {
    const src = path.join(REPO, e.file);
    const dst = path.join(tmp, e.file);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
  const badRel = 'server/sql/fix01_rollback_probe.sql';
  const badSql = 'BEGIN;\nCREATE TABLE public.fix01_rollback_probe (id int);\nSELECT 1/0;\nCOMMIT;\n';
  const badAbs = path.join(tmp, badRel);
  fs.mkdirSync(path.dirname(badAbs), { recursive: true });
  fs.writeFileSync(badAbs, badSql);
  manifest.entries.push({
    order: 12,
    id: 'fix01.rollback_probe',
    file: badRel,
    sha256: crypto.createHash('sha256').update(badSql).digest('hex'),
    dependsOn: ['assessment.phase2_violation_adapter'],
    idempotency: 'PROBE_ONLY',
    rollbackPolicy: 'ROLLBACK_PROBE',
    authoritySource: 'TEST_PROBE_NOT_FOR_PRODUCTION',
    authorityStatus: 'TEST_ONLY',
  });
  const manifestPath = path.join(tmp, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

  const client = new Client({ host: '127.0.0.1', port: 55432, user: 'postgres', database: dbName });
  await client.connect();
  let error = null;
  try {
    await runner.applyManifest(client, { expectedDbName: dbName, manifestPath, repoRoot: tmp });
  } catch (e) {
    error = e.message;
  }
  const probe = (await client.query("SELECT to_regclass('public.fix01_rollback_probe') AS reg")).rows[0].reg;
  const ledger = Number((await client.query('SELECT count(*)::int AS n FROM public.sprint10_migration_ledger')).rows[0].n);
  console.log(JSON.stringify({ database: dbName, expectedFailure: true, error, probeTableExists: Boolean(probe), ledgerCount: ledger, rollbackVerified: Boolean(error) && !probe && ledger === 11 }, null, 2));
  await client.end();
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(1); });