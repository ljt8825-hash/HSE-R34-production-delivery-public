// UI-flow CDP helper (WP-E): target backend-served isolated stack on 15843; evidence -> ui-flow.
const fs = require('fs');
const http = require('http');
const path = require('path');
const WS = require('F:/hse-sprint13-fix01/worktrees/wp-e-pc/server/node_modules/ws');

const CDP_PORT = 9343;
const BASE = process.env.UI_BASE || 'http://127.0.0.1:15843';
const OUT = 'F:/hse-sprint13-fix01/evidence/wp-e-pc/ui-flow';
fs.mkdirSync(OUT, { recursive: true });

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
      if (u.includes('/api/')) net.push({ kind: 'resp', url: u.replace(/^https?:\/\/[^/]+/, ''), status: m.params.response.status, method: m.params.response.requestMethod || '' });
    }
    if (m.method === 'Network.requestWillBeSent') {
      const u = m.params.request.url;
      if (u.includes('/api/')) net.push({ kind: 'req', url: u.replace(/^https?:\/\/[^/]+/, ''), method: m.params.request.method, postData: m.params.request.postData });
    }
  });
  const send = (method, params = {}, sid) => new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, (msg) => msg.error ? reject(new Error(method + ': ' + JSON.stringify(msg.error))) : resolve(msg.result));
    ws.send(JSON.stringify({ id: mid, method, params, ...(sid ? { sessionId: sid } : {}) }));
    setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); reject(new Error('timeout ' + method)); } }, 60000);
  });
  const list = await httpJson('GET', '/json');
  const pages = list.filter((t) => t.type === 'page');
  const target = pages.find((t) => t.url && t.url.startsWith('http')) || pages[0] || list[0];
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
  return { ws, sessionId, evaluate, shot, mouse, navigate, net, send, sleep, BASE, OUT };
}

module.exports = { attach, httpJson, sleep, BASE, OUT, CDP_PORT };
