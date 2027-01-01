const fs=require('fs');
const b=JSON.parse(fs.readFileSync('F:/hse-local-test/business-integration-frontend-01/analysis/backend-module-inventory.json','utf8'));
console.log(Object.keys(b));
console.log('modules', b.modules.length);
for(const m of b.modules){ console.log(`${m.module} | status=${m.status} | endpoints=${m.endpoints?.length||0} | tables=${(m.tables||[]).length} | tests=${(m.testFiles||[]).length} | gaps=${(m.gaps||[]).length}`); }
const fPath='F:/hse-local-test/business-integration-frontend-01/analysis/frontend-page-api-inventory.json';
if(fs.existsSync(fPath)){const f=JSON.parse(fs.readFileSync(fPath,'utf8'));console.log('front keys',Object.keys(f)); console.log('front modules', f.modules?.length); for(const m of (f.modules||[])){ console.log(`F ${m.module} | status=${m.status} | pages=${m.pageCount||(m.pageFiles||[]).length} | linked=${m.linkedApiCount||0} | placeholders=${(m.placeholderPages||[]).length}`)}}
