const fs = require('fs');
const path = require('path');
const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'raw-inventory.json'), 'utf8'));
const all = {};
for (const [f, ts] of Object.entries(raw.tables)) for (const t of ts) (all[t] = all[t] || []).push(f);
const keys = Object.keys(all).sort();
console.log('total tables', keys.length);
for (const k of keys) console.log(k + '  <= ' + all[k].join(' | '));
