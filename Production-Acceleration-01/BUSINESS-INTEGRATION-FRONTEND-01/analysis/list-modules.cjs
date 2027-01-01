const fs=require('fs');
const b=JSON.parse(fs.readFileSync('F:/hse-local-test/business-integration-frontend-01/analysis/backend-module-inventory.json','utf8'));
console.log('BACKEND MODULES:'); b.modules.forEach((m,i)=>console.log(i+1,m.module,'eps='+m.endpoints.length,'tables='+(m.tables||[]).length,'tests='+(m.testFiles||[]).length));
const f=JSON.parse(fs.readFileSync('F:/hse-local-test/business-integration-frontend-01/analysis/frontend-page-api-inventory.json','utf8').replace(/^\uFEFF/,''));
console.log('\nFRONT MODULES:'); f.modules.forEach((m,i)=>console.log(i+1,m.module,'pages='+(m.pageCount||0),'linked='+(m.linkedApiCount||0),'placeholder='+(m.placeholderPages||[]).length));
console.log('\nROUTES first 40'); f.routes.slice(0,40).forEach(r=>console.log(r.path,'|',r.module,'|',r.viewFile,'|',r.metaPermission||''));
