(async()=>{
 for (const body of [{username:'pcfe20270102a_admin',password:'[REDACTED_LOCAL_TEST_PASSWORD]'}]) {
  const r=await fetch('http://127.0.0.1:5800/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const j=await r.json().catch(()=>null); console.log('login',r.status,JSON.stringify(j).slice(0,500));
  const token=(j&&(j.data?.token||j.data?.accessToken||j.token||j.data?.access_token))||null; console.log('token?',!!token);
  if(!token) return;
  const g=await fetch('http://127.0.0.1:5800/api/site-mgmt/grid-records?page=1&pageSize=5',{headers:{Authorization:'Bearer '+token}});
  console.log('grid',g.status,(await g.text()).slice(0,600));
  const u=await fetch('http://127.0.0.1:5800/api/user/info',{headers:{Authorization:'Bearer '+token}});
  console.log('userinfo',u.status,(await u.text()).slice(0,500));
 }
})().catch(e=>{console.error(e);process.exit(1)});
