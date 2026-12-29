/* Evaluate JS on the current CDP page target. Usage: node pc-ui-eval.cjs <out-screenshot-name|-> "<js expr>" */
const fs = require('fs');
const http = require('http');
const path = require('path');

const OUT = 'F:/hse-sprint11/evidence/wp-c-pc/ui';
const CDP_PORT = 9333;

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

(async () => {
  const [shotName, expr, waitMs] = process.argv.slice(2);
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
  if (waitMs) await new Promise((r) => setTimeout(r, Number(waitMs)));
  if (expr && expr !== '-') {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) console.log('EXCEPTION', JSON.stringify(r.exceptionDetails).slice(0, 800));
    else console.log(typeof r.result.value === 'string' ? r.result.value : JSON.stringify(r.result.value, null, 2));
  }
  if (shotName && shotName !== '-') {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, shotName), Buffer.from(shot.data, 'base64'));
    console.log('screenshot->', path.join(OUT, shotName));
  }
  ws.close();
})();