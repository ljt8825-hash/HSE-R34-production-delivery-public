const fs = require('fs');
const path = require('path');
const ev = 'F:/hse-production-acceleration-01/evidence/wp-e/logs';
const files = [
  '02-jest-full-run.log',
  '03-worker-jest.log',
  '04-perm-jest.log',
  '04-perm-guard.log',
  '05-pg-outbox-chain.log',
];
for (const f of files) {
  const p = path.join(ev, f);
  if (!fs.existsSync(p)) { console.log(f, ': MISSING'); continue; }
  const t = fs.readFileSync(p, 'latin1');
  const s = t.match(/Test Suites:\s*(\d+)\s*(passed|failed)[^\n]*?(\d+)\s*total/);
  const tt = t.match(/Tests:\s*(\d+)\s*(passed|failed)[^\n]*?(\d+)\s*total/);
  const fails = (t.match(/FAIL /g) || []).length;
  const errs = (t.match(/column "department"[^\n]*/g) || [])[0];
  console.log(f, '| suites:', s ? `${s[1]} ${s[2]}/${s[3]}` : 'NA',
    '| tests:', tt ? `${tt[1]} ${tt[2]}/${tt[3]}` : 'NA', '| FAIL-lines:', fails, errs ? `| ${errs}` : '');
}
