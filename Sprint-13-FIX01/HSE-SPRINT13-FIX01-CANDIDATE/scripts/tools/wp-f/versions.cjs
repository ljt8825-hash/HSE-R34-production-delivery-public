#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const W = 'F:/hse-sprint13-fix01/worktrees/wp-f-runtime';
const NM = path.join(W, 'server', 'node_modules');
const deps = ['express','pg','jsonwebtoken','bcrypt','bcryptjs','multer','winston','ws','dotenv','cors','helmet','compression','express-rate-limit'];
const depVersions = {};
for (const d of deps) {
  const p = path.join(NM, d, 'package.json');
  if (fs.existsSync(p)) depVersions[d] = JSON.parse(fs.readFileSync(p, 'utf8')).version;
}
const lock = fs.readFileSync(path.join(W, 'server', 'package-lock.json'), 'utf8');
const hosts = {};
for (const m of lock.matchAll(/"resolved":\s*"https?:\/\/([^/"]+)\//g)) { hosts[m[1]] = (hosts[m[1]] || 0) + 1; }
const nonRegistry = Object.keys(hosts).filter((h) => !/registry\.npmjs\.org|registry\.npmjs\.com|registry\.npmmirror\.com/.test(h));
const out = {
  node: process.version,
  dependencyVersions: depVersions,
  lockfile: 'server/package-lock.json',
  resolvedHosts: hosts,
  nonRegistryHosts: nonRegistry,
  hasGitOrNonRegistrySource: nonRegistry.length > 0,
};
const ev = 'F:/hse-sprint13-fix01/evidence/wp-f-runtime/app/versions-lockfile-audit.json';
fs.mkdirSync(path.dirname(ev), { recursive: true });
fs.writeFileSync(ev, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
