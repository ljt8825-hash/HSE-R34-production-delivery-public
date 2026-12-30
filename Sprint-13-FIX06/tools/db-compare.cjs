const {Client}=require('F:/hse-sprint13-fix06/worktrees/candidate/server/node_modules/pg');
const fs=require('fs');
const [db1,db2,out]=process.argv.slice(2);
async function snap(db){
 const c=new Client({host:'127.0.0.1',port:55433,user:'postgres',database:db});
 await c.connect();
 const t=await c.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1");
 const tables={};
 for(const r of t.rows){
  const n=r.table_name; const q='"'+n.replace(/"/g,'""')+'"';
  const cols=await c.query("SELECT column_name,data_type,is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position",[n]);
  const cnt=await c.query('SELECT count(*)::int AS c FROM public.'+q);
  let hash=null;
  try{const h=await c.query('SELECT md5(coalesce(string_agg(x::text, E\'\\n\' ORDER BY x::text), \'\')) AS h FROM public.'+q+' x'); hash=h.rows[0].h;}catch(e){hash='ERR:'+e.message;}
  tables[n]={count:cnt.rows[0].c,hash,columns:cols.rows};
 }
 await c.end();
 return tables;
}
(async()=>{
 const a=await snap(db1), b=await snap(db2);
 const names=[...new Set([...Object.keys(a),...Object.keys(b)])].sort();
 const diffs=[];
 for(const n of names){
  if(!a[n]||!b[n]){diffs.push({table:n,issue:a[n]?'missing_in_restore':'extra_in_restore'});continue;}
  if(a[n].count!==b[n].count||a[n].hash!==b[n].hash||JSON.stringify(a[n].columns)!==JSON.stringify(b[n].columns)) diffs.push({table:n,source:{count:a[n].count,hash:a[n].hash},restore:{count:b[n].count,hash:b[n].hash}});
 }
 const res={sourceDb:db1,restoreDb:db2,tableCount:names.length,diffCount:diffs.length,diffs};
 fs.writeFileSync(out,JSON.stringify(res,null,2));
 console.log(JSON.stringify(res,null,2));
 process.exit(diffs.length?1:0);
})().catch(e=>{console.error(e);process.exit(2)});
