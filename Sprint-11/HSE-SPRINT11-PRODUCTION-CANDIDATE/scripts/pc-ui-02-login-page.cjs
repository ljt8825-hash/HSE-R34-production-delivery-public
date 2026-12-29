/* Sprint-11 PC UI step 2: go to login page with clean storage, dump DOM */
const fs = require('fs');
const http = require('http');
const path = require('path');
const OUT = 'F:/hse-sprint11/evidence/wp-c-pc/ui';
const CDP_PORT = 9333;
const APP = 'http://127.0.0.1:5188/';

function httpJson(method, p) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: CDP_PORT, path: p, method }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve(b); } });
    });
    req.on('error', reject); req.end();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const targets = await httpJson('GET', '/json');
  const target = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data.toString());
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, (msg) => msg.error ? reject(new Error(method + ': ' + JSON.stringify(msg.error))) : resolve(msg.result));
    ws.send(JSON.stringify({ id: mid, method, params }));
    setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); reject(new Error('timeout ' + method)); } }, 60000);
  });
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) return { error: JSON.stringify(r.exceptionDetails).slice(0, 300) };
    return r.result.value;
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
  };

  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: APP + 'auth/login' });
  await sleep(4000);
  await evaluate('localStorage.clear(); sessionStorage.clear(); true');
  await send('Page.reload', { ignoreCache: false });
  let st = null;
  for (let i = 0; i < 45; i++) {
    await sleep(2000);
    st = await evaluate(`({href:location.href, nInputs: document.querySelectorAll('input').length, text: (document.body?document.body.innerText:'').slice(0,300)})`);
    if (st && st.nInputs > 0) break;
  }
  await sleep(1500);
  await shot('03-login-page.png');
  const dom = await evaluate(`({
    href: location.href, title: document.title,
    text: (document.body?document.body.innerText:'').slice(0,800),
    inputs: Array.from(document.querySelectorAll('input')).map(i=>{const r=i.getBoundingClientRect(); return {type:i.type, placeholder:i.placeholder, name:i.name, id:i.id, x:Math.round(r.x), y:Math.round(r.y), w:Math.round(r.width), h:Math.round(r.height), cls:(i.className||'').toString().slice(0,60)};}),
    buttons: Array.from(document.querySelectorAll('button')).map(b=>{const r=b.getBoundingClientRect(); return {text:(b.innerText||'').trim().slice(0,20), x:Math.round(r.x), y:Math.round(r.y), w:Math.round(r.width), h:Math.round(r.height), cls:(b.className||'').toString().slice(0,60)};}).filter(b=>b.w>0),
    slider: (()=>{const el=document.querySelector('[class*=slider]'); if(!el) return null; const r=el.getBoundingClientRect(); return {cls:(el.className||'').toString().slice(0,100), text:(el.innerText||'').slice(0,60), x:Math.round(r.x), y:Math.round(r.y), w:Math.round(r.width), h:Math.round(r.height)};})(),
    allClasses: Array.from(new Set(Array.from(document.querySelectorAll('[class]')).map(e=>e.className.toString().split(' ')[0]).filter(Boolean))).slice(0,80)
  })`);
  fs.writeFileSync(path.join(OUT, '03-login-page.json'), JSON.stringify({ st, dom }, null, 2));
  console.log(JSON.stringify(dom, null, 2).slice(0, 4000));
  ws.close();
})();