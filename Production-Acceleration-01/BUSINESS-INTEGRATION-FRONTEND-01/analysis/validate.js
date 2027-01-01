const j = require('./backend-module-inventory.json');
const raw = require('./raw-inventory.json');
const cs = new Set([...raw.controllers, ...raw.services]);
const allT = new Set();
for (const ts of Object.values(raw.tables)) for (const t of ts) allT.add(t);
let bad = 0;
for (const m of j.modules) {
  for (const f of m.controllerServiceFiles) if (!cs.has(f)) { console.log('MISSING CS', m.module, f); bad++; }
  for (const t of m.tables) if (!allT.has(t)) { console.log('MISSING TABLE', m.module, t); bad++; }
}
console.log('bad refs:', bad);
console.log('cs total', j.modules.reduce((a, m) => a + m.controllerServiceFiles.length, 0));
console.log('tables total', j.modules.reduce((a, m) => a + m.tables.length, 0));
console.log('endpoints total', j.modules.reduce((a, m) => a + m.endpoints.length, 0));
// endpoint files exist
const routeFiles = new Set(raw.endpoints.map(e => e.file));
for (const m of j.modules) for (const e of m.endpoints) if (!routeFiles.has(e.file)) { console.log('MISSING EP FILE', e.file); bad++; }
