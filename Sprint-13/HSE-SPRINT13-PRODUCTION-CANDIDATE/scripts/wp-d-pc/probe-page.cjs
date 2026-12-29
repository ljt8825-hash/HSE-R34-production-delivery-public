const http = require('http');
const WS = require('F:/hse-sprint13/worktrees/wp-d-pc/server/node_modules/ws');
function j(p){return new Promise((res,rej)=>{const r=http.request({host:'127.0.0.1',port:9341,path:p},x=>{let b='';x.on('data',c=>b+=c);x.on('end',()=>res(JSON.parse(b)))});r.on('error',rej);r.end();})}
(async()=>{
  const ver=await j('/json/version');
  const ws=new WS(ver.webSocketDebuggerUrl);
  await new Promise((r,e)=>{ws.once('open',r);ws.once('error',e)});
  let id=0;const pend=new Map();let sessionId=null;
  ws.on('message',(d)=>{const m=JSON.parse(d.toString());if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id)}});
  const send=(method,params={},sessionId)=>new Promise((res,rej)=>{const i=++id;pend.set(i,m=>m.error?rej(new Error(JSON.stringify(m.error))):res(m.result));ws.send(JSON.stringify({id:i,method,params,...(sessionId?{sessionId}:{})}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('to '+method))}},15000)});
  const t=(await j('/json')).find(x=>x.type==='page');
  const att=await send('Target.attachToTarget',{targetId:t.id,flatten:true});
  sessionId=att.sessionId;
  console.log('attached',sessionId);
  await send('Runtime.enable',{},sessionId);
  const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true},sessionId);return r.result.value};
  console.log('href=',await ev('location.href'));
  console.log('inputs=',await ev('Array.from(document.querySelectorAll("input")).map(i=>i.type+":"+i.placeholder)'));
  console.log('body=',(await ev('document.body.innerText.slice(0,200)')));
  ws.close();
})().catch(e=>console.error('FATAL',e.message));
