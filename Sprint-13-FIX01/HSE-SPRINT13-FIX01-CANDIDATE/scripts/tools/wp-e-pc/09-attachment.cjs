// WP-E: upload a real file to hazard record, read back attachment metadata + business link from PG.
const fs = require('fs'); const http = require('http'); const crypto = require('crypto');
const { Pool } = require('F:/hse-sprint13-fix01/worktrees/wp-e-pc/server/node_modules/pg');
const BASE='http://127.0.0.1:15843'; const NET='F:/hse-sprint13-fix01/evidence/wp-e-pc/net';
const pool=new Pool({host:'127.0.0.1',port:55432,user:'postgres',database:'test_hse_fix01_pc'});
const hazardId=process.argv[2]||'3';
function postMultipart(token, hazardId, fields, filename, content){
  const boundary='----wp-e-boundary-'+crypto.randomBytes(8).toString('hex');
  const parts=[];
  Object.entries(fields).forEach(([k,v])=>{
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  });
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/msword\r\n\r\n`));
  parts.push(Buffer.from(content));
 parts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  const body=Buffer.concat(parts);
  return new Promise((resolve,reject)=>{
    const u=new URL(BASE+`/api/hazards/${hazardId}/attachments`);
    const r=http.request({host:u.hostname,port:+u.port,path:u.pathname,method:'POST',headers:{'Content-Type':`multipart/form-data; boundary=${boundary}`,'Content-Length':body.length,Authorization:`Bearer ${token}`}},res=>{
      let b='';res.on('data',c=>b+=c);res.on('end',()=>{let j=b;try{j=JSON.parse(b)}catch{};resolve({status:res.statusCode,body:j})});
    });
    r.on('error',reject); r.write(body); r.end();
  });
}
(async()=>{
  const lg=await new Promise((res,rej)=>{const data=JSON.stringify({username:'admin',password:'admin123'});const u=new URL(BASE+'/api/auth/login');const r=http.request({host:u.hostname,port:+u.port,path:u.pathname,method:'POST',headers:{'Content-Type':'application/json','Content-Length':data.length}},x=>{let b='';x.on('data',c=>b+=c);x.on('end',()=>res(JSON.parse(b)))});r.on('error',rej);r.write(data);r.end();});
  const token=lg.data.accessToken;
  const content='WP-E FIX01 隐患附件测试说明：此文件由隔离验收流程上传，关联隐患记录 '+hazardId+'。';
  const out={};
  const up=await postMultipart(token,hazardId,{version:'1.0'},'wp-e-hazard-attachment.doc',content);
  out.upload={status:up.status,body:up.body};
  const c=await pool.connect();
  out.dbAttachments=(await c.query('SELECT id, hazard_id, filename, original_name, file_type, file_size, file_url, uploaded_by, is_latest FROM hazard_attachments WHERE hazard_id=$1 AND is_deleted=false ORDER BY id',[hazardId])).rows;
 out.dbHazard=(await c.query('SELECT id, description, status FROM hazards WHERE id=$1',[hazardId])).rows;
  c.release(); await pool.end();
  fs.writeFileSync(NET+'/attachment-result.json',JSON.stringify(out,null,2));
  console.log(JSON.stringify({uploadStatus:up.status,code:up.body?.code,attachments:out.dbAttachments.length},null,2));
})().catch(e=>{console.error('FATAL',e.message);process.exit(1)});
