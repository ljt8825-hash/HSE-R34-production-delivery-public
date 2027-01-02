const fs=require('fs');const j=JSON.parse(fs.readFileSync('F:/HSE-PC-FRONTEND-COMPLETION-01/working/e2e-b/result.json','utf8'));
console.log('finished',j.finishedAt);
for(const [name,v] of Object.entries(j.results)){
 console.log('\n===',name,'status=',v.status);
 for(const [k,val] of Object.entries(v)){
  if(k==='status'||k==='module')continue;
  if(typeof val==='string') console.log(' ',k+':',val.slice(0,500));
  else if(Array.isArray(val)){ console.log(' ',k+`[${val.length}]:`); for(const x of val.slice(0,10)) console.log('   -',JSON.stringify(x).slice(0,500)); }
  else console.log(' ',k+':',JSON.stringify(val).slice(0,450));
 }
}
console.log('\napiLog entries',(j.apiLog||[]).length);
