// Shared CDP helper for WP-E PC (port 9343 / base 5193). Read-only attach + evaluate + screenshots + net capture.
const fs = require('fs');
const http = require('http');
const path = require('path');
const WS = require('F:/hse-sprint13-fix01/worktrees/wp-e-pc/server/node_modules/ws');

const CDP_PORT = 9343;
const BASE = 'http://127.0.0.1:5193';
const OUT = 'F:/hse-sprint13-fix01/evidence/wp-e-pc/ui';
const NET = 'F:/hse-sprint13-fix01/evidence/wp-e-pc/net';
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(NET, { recursive: true });

function httpJson(method, p) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: CDP_PORT, path: p, method }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve(b); } });
    });
    req.on('error', reject); req.end();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function attach() {
  const ver = await httpJson('GET', '/json/version');
  const ws = new WS(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  let id = 0; const pending = new Map(); const net = []; let sessionId = null;
  ws.on('message', (ev) => {
    const m = JSON.parse(ev.toString());
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Network.responseReceived') {
      const u = m.params.response.url;
      if (u.includes('/api/')) net.push({ url: u.replace(/^https?:\/\/[^/]+/, ''), status: m.params.response.status, method: m.params.response.requestMethod || '' });
    }
  });
  const send = (method, params = {}, sid) => new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, (msg) => msg.error ? reject(new Error(method + ': ' + JSON.stringify(msg.error))) : resolve(msg.result));
    ws.send(JSON.stringify({ id: mid, method, params, ...(sid ? { sessionId: sid } : {}) }));
    setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); reject(new Error('timeout ' + method)); } }, 60000);
  });
  const target = (await httpJson('GET', '/json')).find((t) => t.type === 'page');
  const att = await send('Target.attachToTarget', { targetId: target.id, flatten: true });
  sessionId = att.sessionId;
  await send('Page.enable', {}, sessionId);
  await send('Runtime.enable', {}, sessionId);
  await send('Network.enable', {}, sessionId);
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, sessionId);
    if (r.exceptionDetails) return { __error: JSON.stringify(r.exceptionDetails).slice(0, 500) };
    return r.result.value;
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' }, sessionId);
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
  };
  const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', ...extra }, sessionId);
  const navigate = async (href) => { await send('Page.navigate', { url: href }, sessionId); await sleep(2500); };
  return { ws, sessionId, evaluate, shot, mouse, navigate, net, send, sleep, BASE };
}

module.exports = { attach, httpJson, sleep, BASE, OUT, NET, CDP_PORT };
