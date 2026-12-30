// Supplement: complete violation vId=2 closure (rectify with handlerId required, then review 合格), capture body codes.
const fs = require('fs'); const http = require('http');
const { Pool } = require('F:/hse-sprint13-fix01/worktrees/wp-e-pc/server/node_modules/pg');
const BASE='http://127.0.0.1:15843'; const NET='F:/hse-sprint13-fix01/evidence/wp-e-pc/net';
const pool=new Pool({host:'127.0.0.1',port:55432,user:'postgres',database:'test_hse_fix01_pc'});
function req(method,p,token,body){return new Promise((resolve,reject)=>{const data=JSON.stringify(body);const u=new URL(BASE+p);const r=http.request({host:u.hostname,port:+u.port,path:u.pathname+u.search,method,headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`,'Content-Length':Buffer.byteLength(data)}},res=>{let b='';res.on('data',c=>b+=c);res.on('end',()=>{let j=b;try{j=JSON.parse(b)}catch{};resolve({status:res.statusCode,body:j})})});r.on('error',reject);r.write(data);r.end();});}
(async()=>{
  const lg=await req('POST','/api/auth/login',null,{username:'admin',password:'admin123'});
  const token=lg.body.data.accessToken;
  const vId=process.argv[2]||'2';
  const out={};
  const rect=await req('PUT',`/api/violations/${vId}/rectify`,token,{rectification:'已进行安全教育并佩戴劳保用品',handlerId:2,rectifyDate:new Date().toISOString().slice(0,10)});
  out.rectify={status:rect.status,body:rect.body};
  const rev=await req('PUT',`/api/violations/${vId}/review`,token,{reviewResult:'合格',remark:'复核整改合格',reviewDate:new Date().toISOString().slice(0,10)});
  out.review={status:rev.status,body:rev.body};
  const c=await pool.connect();
  out.dbRow=(await c.query('SELECT id,status,review_result,handler_id,handler_name,rectification FROM violation_records WHERE id=$1',[vId])).rows;
  c.release(); await pool.end();
  fs.writeFileSync(NET+'/violation-closure-fix.json',JSON.stringify(out,null,2));
  console.log(JSON.stringify({rect:rect.status,rectCode:rect.body?.code,review:rev.status,reviewCode:rev.body?.code,db:out.dbRow},null,2));
})().catch(e=>{console.error('FATAL',e.message);process.exit(1)});
