const fs = require('fs');
const path = require('path');
const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'raw-inventory.json'), 'utf8'));
const SERVER = 'server';
// map require identifier -> route file
const requireToFile = {};
for (const f of raw.controllers.concat(raw.services)) {}
// app.js require('./routes/xxx')
for (const m of raw.mounts) {
  if (m.require && m.require.startsWith('./routes/')) {
    requireToFile[m.require] = m.require.replace(/^\.\//, 'routes/') + '.js';
  }
}
// group endpoints by file
const byFile = {};
for (const e of raw.endpoints) {
  (byFile[e.file] = byFile[e.file] || []).push(e);
}
const lines = [];
for (const [file, eps] of Object.entries(byFile).sort()) {
  const prefixes = raw.mounts.filter(m => m.require === file.replace(/^routes\//, './routes/').replace(/\.js$/, '')).map(m => m.prefix);
  const roles = [...new Set(eps.flatMap(e => e.roles))];
  const perms = [...new Set(eps.flatMap(e => e.permission))];
  lines.push(`${file} | n=${eps.length} | prefix=${prefixes.join(',')} | roles=[${roles.join(',')}] | perms=[${perms.join(',')}]`);
}
console.log(lines.join('\n'));
console.log('\n=== MOUNTS ===');
for (const m of raw.mounts) console.log(`${m.prefix} -> ${m.require}`);
