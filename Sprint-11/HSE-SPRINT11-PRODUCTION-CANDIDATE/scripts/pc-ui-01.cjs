/* Sprint-11 PC UI step 1: open app, dump login page state + screenshot via CDP (no external deps) */
const fs = require('fs');
const http = require('http');
const path = require('path');

const OUT = 'F:/hse-sprint11/evidence/wp-c-pc/ui';
fs.mkdirSync(OUT, { recursive: true });
const CDP_PORT = 9333;
const APP = process.argv[2] || 'http://127.0.0.1:5188/';

function httpJson(method, p) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: CDP_PORT, path: p, method }, (res) => {
      let b = '';
      res.on('data', (c) => (b += c));
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve(b); } });
    });
    req.on('error', reject);
    req.end();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const targets = await httpJson('GET', '/json');
  let target = targets.find((t) => t.type === 'page');
  if (!target) target = await httpJson('PUT', '/json/new?about:blank');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const events = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data.toString());
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.method) events.push(m);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, (msg) => msg.error ? reject(new Error(method + ': ' + JSON.stringify(msg.error))) : resolve(msg.result));
    ws.send(JSON.stringify({ id: mid, method, params }));
    setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); reject(new Error('timeout ' + method)); } }, 60000);
  });
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) return { error: JSON.stringify(r.exceptionDetails).slice(0, 500) };
    return r.result.value;
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
  };

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Page.navigate', { url: APP });
  // wait for app mount
  let mounted = false;
  for (let i = 0; i < 60; i++) {
    await sleep(2000);
    const t = await evaluate('document.body ? document.body.innerText.trim().length : 0');
    if (t && t > 20) { mounted = true; break; }
  }
  await sleep(3000);
  await shot('01-initial.png');
  const info = await evaluate(`({
    href: location.href, title: document.title,
    text: document.body ? document.body.innerText.slice(0, 2000) : null,
    inputs: Array.from(document.querySelectorAll('input')).map(i => ({type:i.type, name:i.name, placeholder:i.placeholder, id:i.id, cls:(i.className||'').slice(0,80)})),
    buttons: Array.from(document.querySelectorAll('button')).map(b => (b.innerText||'').trim().slice(0,40)).filter(Boolean).slice(0,20),
    localStorage: Object.keys(localStorage),
  })`);
  const netReqs = events.filter((e) => e.method === 'Network.responseReceived').map((e) => ({ url: e.params.response.url, status: e.params.response.status })).slice(-30);
  fs.writeFileSync(path.join(OUT, '01-initial.json'), JSON.stringify({ mounted, info, netReqs }, null, 2));
  console.log(JSON.stringify({ mounted, href: info.href, title: info.title, textHead: (info.text||'').slice(0,300), inputs: info.inputs, buttons: info.buttons, ls: info.localStorage, netReqs: netReqs.slice(-8) }, null, 2));
  ws.close();
})();