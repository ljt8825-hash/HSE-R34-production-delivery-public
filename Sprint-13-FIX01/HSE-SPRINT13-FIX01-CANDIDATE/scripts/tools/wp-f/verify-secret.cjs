#!/usr/bin/env node
'use strict';
const fs = require('fs');
const jwt = require('F:/hse-sprint13-fix01/worktrees/wp-f-runtime/server/node_modules/jsonwebtoken');
const probe = 'F:/hse-sprint13-fix01/worktrees/wp-f-runtime/deploy/tests/sprint11/app-release-launch.cjs';
const src = fs.readFileSync(probe, 'utf8');
const sec = /JWT_SECRET = '([^']+)'/.exec(src)[1];
console.log('secret len', sec.length, 'value', sec);
const t = jwt.sign({ id: 1, username: 'admin', role: 'admin', type: 'access' }, sec, { expiresIn: '12h', jwtid: 'x-verify' });
try {
  const d = jwt.verify(t, sec);
  console.log('LOCAL_VERIFY_OK', d.type, d.jti);
} catch (e) {
  console.log('LOCAL_VERIFY_FAIL', e.message);
}
fs.writeFileSync('F:/hse-sprint13-fix01/tools/wp-f/sample-token.txt', t);
