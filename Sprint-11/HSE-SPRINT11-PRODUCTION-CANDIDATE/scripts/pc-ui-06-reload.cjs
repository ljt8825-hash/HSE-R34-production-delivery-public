/* Reload current page with XHR/fetch capture installed at document-start, then dump capture + text + screenshot */
const fs = require('fs');
const http = require('http');
const path = require('path');
const OUT = 'F:/hse-sprint11/evidence/wp-c-pc/ui';
const CDP_PORT = 9333;
const NAME = process.argv[2] || '07-reload';
const WAIT_S = Number(process.argv[3] || 14);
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
  const oo = O.prototype.open, os = O.prototype.send, oh = O.prototype.setRequestHeader;
  O.prototype.open = function (m, u) { this.__m = m; this.__u = u; this.__h = {}; return oo.apply(this, arguments); };
  O.prototype.setRequestHeader = function (k, v) { this.__h[k] = v; return oh.apply(this, arguments); };
  O.prototype.send = function () {
    const rec = { m: this.__m, u: String(this.__u) };
    window.__cap.push(rec);
    this.addEventListener('loadend', () => { rec.status = this.status; rec.t = Date.now(); if (this.status === 0) rec.err = 'status0'; });
    return os.apply(this, arguments);
  };
  const of = window.fetch;
  window.fetch = function (i) { const u = String(i && i.url || i); const rec = { via: 'fetch', u }; window.__cap.push(rec); return of.apply(this, arguments).then(r => { rec.status = r.status; return r; }).catch(e => { rec.netErr = String(e); throw e; }); };
  window.addEventListener('unhandledrejection', e => window.__cap.push({ via: 'unhandledrejection', msg: String(e.reason && (e.reason.message || e.reason)).slice(0, 300) }));
  window.__t0 = Date.now();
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
  await send('Page.reload', { ignoreCache: false });
  await sleep(WAIT_S * 1000);
  const st = await evaluate(`JSON.stringify({ href: location.href, t0: window.__t0, now: Date.now(), cap: window.__cap, text: document.body.innerText.slice(0, 500), textLen: document.body.innerText.length, rows: document.querySelectorAll('tbody tr').length })`);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, NAME + '.png'), Buffer.from(shot.data, 'base64'));
  fs.writeFileSync(path.join(OUT, NAME + '.json'), st);
  console.log(st.slice(0, 3500));
  process.exit(0);
})();