#!/usr/bin/env node
'use strict';
const fs = require('fs');
const jwt = require('F:/hse-sprint13-fix01/worktrees/wp-f-runtime/server/node_modules/jsonwebtoken');
const probe = 'F:/hse-sprint13-fix01/worktrees/wp-f-runtime/deploy/tests/sprint11/app-release-launch.cjs';
const src = fs.readFileSync(probe, 'utf8');
const sec = /JWT_SECRET = '([^']+)'/.exec(src)[1];
const t = jwt.sign({ id: 1, username: 'admin', role: 'admin', type: 'access' }, sec, { expiresIn: '12h', jwtid: 'z-1' });
(async () => {
  const res = await fetch('http://127.0.0.1:15844/api/health', { headers: { Authorization: 'Bearer ' + t } });
  const body = await res.json();
  console.log('status', res.status, JSON.stringify(body.data, null, 2));
})();
