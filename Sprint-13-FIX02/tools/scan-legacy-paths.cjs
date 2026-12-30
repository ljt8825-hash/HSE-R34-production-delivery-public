const {execFileSync}=require('child_process'); const crypto=require('crypto');
const repo='ljt8825-hash/HSE-R34-production-delivery-public';
const ref='37b8cce5c2097aaad7f42da02b7a53adfa3856bf';
const paths=[
'SPRINT10-FIX01/evidence/browser/browser-login-test.cjs',
'SPRINT10-FIX01/evidence/browser/browser-manager-test.cjs',
'SPRINT10-FIX01/evidence/browser/browser-routes-test.cjs',
'SPRINT10-FIX02/PC-BROWSER-E2E-REPORT.md',
'SPRINT10-FIX02/evidence/browser-e2e.cjs',
'Sprint-12/HSE-SPRINT12-PRODUCTION-CANDIDATE/SPRINT12-PC-FINAL-E2E.md'];
const out=[];
for(const p of paths){
  let txt='';
  try{ const b64=execFileSync('gh',['api','repos/'+repo+'/contents/'+p+'?ref='+ref,'--jq','.content'],{encoding:'utf8',maxBuffer:20*1024*1024}); txt=Buffer.from(b64.replace(/\s+/g,''),'base64').toString('utf8'); }catch(e){ out.push({path:p,error:'github_fetch_failed'}); continue; }
  const lines=txt.split(/\r?\n/); let hits=[];
  lines.forEach((line,i)=>{
    const patterns=[/password\s*[:=]\s*['"][^'"]+['"]/i, /密码\s*[:：=]\s*[`'"][^`'"]+[`'"]/i, /admin1234?/i, /sprint10[_-]?/i];
    if(patterns.some(r=>r.test(line))){
      const red=line.replace(/(['"`])([^'"`]{3,})\1/g,(m,q,v)=>q+'<REDACTED len='+v.length+' sha256='+crypto.createHash('sha256').update(v).digest('hex').slice(0,10)+'>'+q);
      hits.push({line:i+1,redacted:red.trim().slice(0,240)});
    }
  });
  out.push({path:p,hits});
}
console.log(JSON.stringify(out,null,2));


