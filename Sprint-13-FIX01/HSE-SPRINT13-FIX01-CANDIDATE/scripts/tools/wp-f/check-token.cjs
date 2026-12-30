#!/usr/bin/env node
'use strict';
const fs = require('fs');
const jwt = require('F:/hse-sprint13-fix01/worktrees/wp-f-runtime/server/node_modules/jsonwebtoken');
const ev = JSON.parse(fs.readFileSync('F:/hse-sprint13-fix01/evidence/wp-f-runtime/app/release-a.endpoints.json', 'utf8'));
const probe = 'F:/hse-sprint13-fix01/worktrees/wp-f-runtime/deploy/tests/sprint11/app-release-launch.cjs';
const sec = /JWT_SECRET = '([^']+)'/.exec(fs.readFileSync(probe, 'utf8'))[1];
console.log('secret len', sec.length);
try { const d = jwt.verify(ev.token, sec); console.log('DECODE_OK', JSON.stringify(d)); } catch (e) { console.log('DECODE_FAIL', e.message); }
(async () => {
  const r = await fetch('http://127.0.0.1:15844/api/health', { headers: { Authorization: 'Bearer ' + ev.token } });
  console.log('health status', r.status);
  const h = await fetch('http://127.0.0.1:15844/api/hazards', { headers: { Authorization: 'Bearer ' + ev.token } });
  console.log('hazards status', h.status, (await h.text()).slice(0, 200));
})();
