/* Navigate to a route with XHR/fetch capture installed at document-start; dump capture + text + screenshot */
const fs = require('fs');
const http = require('http');
const path = require('path');
const OUT = 'F:/hse-sprint11/evidence/wp-c-pc/ui';
const CDP_PORT = 9333;
const ROUTE = process.argv[2] || '/accidents';
const NAME = process.argv[3] || '08-page';
const WAIT_S = Number(process.argv[4] || 14);
function httpJson(method, p) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: CDP_PORT, path: p, method }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve(b); } });
    });
    req.on('error', reject); req.end();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOOK = `(() => {
  window.__cap = [];
  const O = window.XMLHttpRequest;
  const oo = O.prototype.open, os = O.prototype.send;
  O.prototype.open = function (m, u) { this.__m = m; this.__u = u; return oo.apply(this, arguments); };
  O.prototype.send = function () {
    const rec = { m: this.__m, u: String(this.__u) };
    window.__cap.push(rec);
    this.addEventListener('loadend', () => { rec.status = this.status; if (this.status === 0) rec.err = 'status0'; });
    return os.apply(this, arguments);
  };
})();`;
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
    if (r.exceptionDetails) return { __err: JSON.stringify(r.exceptionDetails).slice(0, 300) };
    return r.result.value;
  };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: HOOK });
  const url = 'http://127.0.0.1:5188' + ROUTE;
  await send('Page.navigate', { url });
  await sleep(WAIT_S * 1000);
  const st = await evaluate(`JSON.stringify({ href: location.href, title: document.title, cap: (window.__cap||[]).filter(c=>c.u.includes('/api/') && !c.u.includes('/src/api/')), rows: document.querySelectorAll('tbody tr').length, text: document.body.innerText.replace(/\\n+/g,' | ').slice(0, 1100) })`);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, NAME + '.png'), Buffer.from(shot.data, 'base64'));
  fs.writeFileSync(path.join(OUT, NAME + '.json'), st);
  console.log(st.slice(0, 3500));
  process.exit(0);
})();