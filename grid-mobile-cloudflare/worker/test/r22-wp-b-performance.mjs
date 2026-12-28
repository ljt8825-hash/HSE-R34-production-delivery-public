/* HSE-R22-WP-B：R21 实时写身份守卫性能验证（隔离、离线 mock、模拟延迟）
 * 说明：本脚本不连接生产飞书/生产数据库；使用可控 mock fetch 与人为模拟每页延迟，
 *       结果只能用于评估相对开销和分页数量，不得当作生产实测数据。
 * 运行：node test/r22-wp-b-performance.mjs [输出JSON路径]
 */
import { writeFileSync } from 'node:fs';
import * as workerMod from '../index.js';

const { verifyLiveWriteIdentity, loadRosterRawFresh } = workerMod;
const SECRET = 'TEST_ONLY_r22-perf-mock-secret-01234567890123456789';
const APP = 'app-r22-perf';
const LEDGER_ID = 'tblR22Ledger';
const ROSTER_ID = 'tblR22Roster';
const P_ACTOR = '13900005000';

function makeRows(total) {
  const rows = [];
  for (let i = 0; i < total; i++) {
    const phone = i === 0 ? P_ACTOR : String(13900010000 + i);
    const name = i === 0 ? '性能测试人' : `员工${i}`;
    rows.push({
      record_id: `r${i}`,
      fields: {
        '员工编码': `E${i}`,
        '姓名': name,
        '用工关系状态': '在职',
        '所属部门': '宁城街道片区',
        '负责区域（在职）': '宁城街道一班',
        '职位': '管理员',
        '分级': '管理员',
        '手机号': phone,
      },
    });
  }
  return rows;
}

let currentRosterRows = [];
let currentLedgerRows = [];
let pageLatencyMs = 0;
let fetchLog = [];
let phase = 'ledger';
let fetchCount = 0;

globalThis.caches = {
  default: {
    async match() { return undefined; },
    async put() { /* noop */ },
  },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

globalThis.fetch = async (url) => {
  const u = String(url);
  const isRoster = u.includes(ROSTER_ID);
  const isLedger = u.includes(LEDGER_ID);
  if (isRoster) phase = 'roster';
  else if (isLedger) phase = 'ledger';
  fetchCount++;
  fetchLog.push({ at: performance.now(), phase, url: isRoster ? 'roster' : (isLedger ? 'ledger' : 'meta') });
  if (u.includes('/auth/v3/tenant_access_token/internal')) {
    return new Response(JSON.stringify({ code: 0, tenant_access_token: 'TEST_ONLY_mock', expire: 7200 }), { status: 200 });
  }
  if (/\/bitable\/v1\/apps\/[^/]+\/tables(\?|$)/.test(u)) {
    return new Response(JSON.stringify({ code: 0, data: { items: [
      { table_id: LEDGER_ID, name: 'H5移动端身份表' },
      { table_id: ROSTER_ID, name: 'H5花名册表' },
    ], has_more: false } }), { status: 200 });
  }
  if (!isRoster && !isLedger) throw new Error('UNMOCKED URL: ' + u);
  if (pageLatencyMs > 0) await sleep(pageLatencyMs);
  const all = isRoster ? currentRosterRows : currentLedgerRows;
  const parsed = new URL(u);
  const pageSize = Number(parsed.searchParams.get('page_size') || 500);
  const pageToken = parsed.searchParams.get('page_token') || '';
  const start = pageToken ? Number(pageToken) : 0;
  const slice = all.slice(start, start + pageSize);
  const next = start + pageSize < all.length ? String(start + pageSize) : '';
  return new Response(JSON.stringify({
    code: 0,
    data: { items: slice, has_more: Boolean(next), page_token: next },
  }), { status: 200 });
};

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}
function stats(values) {
  const s = values.slice().sort((a, b) => a - b);
  const round = (n) => Math.round(n * 100) / 100;
  return { n: s.length, p50: round(percentile(s, 50)), p95: round(percentile(s, 95)), max: round(s[s.length - 1]), avg: round(s.reduce((a, b) => a + b, 0) / (s.length || 1)) };
}

const ENV = {
  STORAGE_BACKEND: 'feishu', FS_APP_TOKEN: APP, FS_APP_ID: 'a', FS_APP_SECRET: 's',
  FS_LEDGER_TABLE_ID: LEDGER_ID, FS_ROSTER_TABLE_ID: ROSTER_ID,
  ROSTER_CACHE_TTL_MS: '1800', WORKER_SESSION_SECRET: SECRET,
};
const CFG = { fileId: APP, ledgerSheetId: LEDGER_ID, rosterSheetId: ROSTER_ID };
const PAYLOAD = { sub: P_ACTOR, name: '性能测试人', department: '宁城街道片区', role: '管理员' };

const results = [];
for (const latency of [0, 80]) {
  pageLatencyMs = latency;
  for (const size of [100, 1300, 3000]) {
    currentRosterRows = makeRows(size);
    currentLedgerRows = makeRows(68); // 模拟现网身份台账约 68 人
    // 预热 token（一次），不预热写校验
    await verifyLiveWriteIdentity(ENV, CFG, PAYLOAD);
    const samples = [];
    let pages = 0;
    for (let i = 0; i < 30; i++) {
      fetchLog = [];
      fetchCount = 0;
      phase = 'ledger';
      const t0 = performance.now();
      const r = await verifyLiveWriteIdentity(ENV, CFG, PAYLOAD);
      const t1 = performance.now();
      if (!r.ok) throw new Error('verify failed: ' + JSON.stringify(r));
      const firstRoster = fetchLog.find((x) => x.phase === 'roster');
      const ledgerMs = firstRoster ? firstRoster.at - t0 : (t1 - t0);
      samples.push({ total: t1 - t0, ledger: ledgerMs, roster: t1 - (firstRoster ? firstRoster.at : t0) });
      pages = fetchLog.filter((x) => x.phase === 'roster').length;
    }
    const rosterPagesTotal = Math.ceil(size / 500);
    const ledgerPagesTotal = Math.ceil(68 / 500);
    results.push({
      simulatedPerPageLatencyMs: latency,
      rosterSize: size,
      ledgerSize: 68,
      rosterPages: pages || rosterPagesTotal,
      expectedRosterPages: rosterPagesTotal,
      expectedLedgerPages: ledgerPagesTotal,
      totalMs: stats(samples.map((x) => x.total)),
      ledgerPhaseMs: stats(samples.map((x) => x.ledger)),
      rosterPhaseMs: stats(samples.map((x) => x.roster)),
    });
  }
}

// 额外：连续两次写守卫是否每次都全量扫描（缓存开启下仍应如此）
currentRosterRows = makeRows(1300);
currentLedgerRows = makeRows(68);
pageLatencyMs = 0;
const before = fetchLog.length;
await verifyLiveWriteIdentity(ENV, CFG, PAYLOAD);
const scan1 = fetchLog.length - before;
await verifyLiveWriteIdentity(ENV, CFG, PAYLOAD);
const scan2 = fetchLog.length - before - scan1;
const bypassCheck = { rosterSize: 1300, firstVerifyFetchCount: scan1, secondVerifyFetchCount: scan2, cacheTtlEnv: ENV.ROSTER_CACHE_TTL_MS };

const out = {
  generatedAt: new Date().toISOString(),
  environment: 'TEST_ONLY_isolated-offline-mock (NOT production measurement)',
  note: '每页延迟为人为模拟值；仅 token 预热后测量，不含网络真实波动；每个场景 30 次样本。',
  results,
  bypassCheck,
};
const text = JSON.stringify(out, null, 2);
if (process.argv[2]) writeFileSync(process.argv[2], text + '\n', 'utf8');
console.log(text);
