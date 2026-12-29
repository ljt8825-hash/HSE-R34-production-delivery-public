/* Sprint-13 WP-D PC: real CDP mouse drag on slider captcha, admin login (browser-level attach). */
const fs = require('fs');
const http = require('http');
const path = require('path');
const WS = require('F:/hse-sprint13/worktrees/wp-d-pc/server/node_modules/ws');

const CDP_PORT = 9341;
const BASE = 'http://127.0.0.1:5191';
const OUT = 'F:/hse-sprint13/evidence/wp-d-pc/ui';
const NET = 'F:/hse-sprint13/evidence/wp-d-pc/net';
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(NET, { recursive: true });
const USER = process.argv[2] || 'admin';
const PASS = process.argv[3] || 'admin123';
const PREFIX = process.argv[4] || 'login';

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

  await evaluate('localStorage.clear(); sessionStorage.clear(); location.reload(); "cleared"');
  await sleep(4000);
  const result = { user: USER, startHref: await evaluate('location.href') };
  await shot(PREFIX + '-01-login-page.png');

  result.inputs = await evaluate(`(() => { const i = Array.from(document.querySelectorAll('input')); return i.map(x=>({type:x.type,ph:x.placeholder})); })()`);

  const fill = await evaluate(`(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const inputs = Array.from(document.querySelectorAll('input'));
    const u = inputs.find(i => i.type === 'text' && !i.readOnly) || inputs.find(i => i.type === 'text');
    const p = inputs.find(i => i.type === 'password');
    if (!u || !p) return { ok:false, n: inputs.length };
    setter.call(u, ${JSON.stringify(USER)}); u.dispatchEvent(new Event('input', {bubbles:true})); u.dispatchEvent(new Event('change', {bubbles:true}));
    setter.call(p, ${JSON.stringify(PASS)}); p.dispatchEvent(new Event('input', {bubbles:true})); p.dispatchEvent(new Event('change', {bubbles:true}));
    return { ok:true, uval:u.value, plen:p.value.length };
  })()`);
  result.fill = fill;

  const geo = await evaluate(`(() => {
    const h = document.querySelector('div[name="captcha-action"]') || document.querySelector('.cursor-move');
    if (!h) return null;
    const r = h.getBoundingClientRect();
    const wrap = h.closest('.relative') || h.parentElement;
    const wr = wrap ? wrap.getBoundingClientRect() : r;
    return { handle: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
             box: { x: Math.round(wr.x), y: Math.round(wr.y), w: Math.round(wr.width), h: Math.round(wr.height) },
             text: (document.body.innerText.match(/请按住滑块拖动|验证成功|验证失败/g) || []) };
  })()`);
  result.geo = geo;
  if (!geo || !geo.handle) { console.log(JSON.stringify(result, null, 2)); ws.close(); return; }

  const sx = geo.handle.x + geo.handle.w / 2, sy = geo.handle.y + geo.handle.h / 2;
  const targetX = geo.box.x + geo.box.w - geo.handle.w / 2 - 2;
  await mouse('mousePressed', sx, sy, { clickCount: 1, buttons: 1 });
  const steps = 26;
  for (let i = 1; i <= steps; i++) {
    const x = sx + ((targetX - sx) * i) / steps;
    await mouse('mouseMoved', x, sy, { buttons: 1 });
    await sleep(12);
  }
  await mouse('mouseReleased', targetX, sy, { clickCount: 1, buttons: 0 });
  await sleep(1200);
  result.afterDrag = await evaluate(`({ text: (document.body.innerText.match(/验证成功|请按住滑块拖动|验证失败/g)||[]),
    handleLeft: (document.querySelector('div[name="captcha-action"]')||{}).style ? document.querySelector('div[name="captcha-action"]').style.left : null })`);
  await shot(PREFIX + '-02-after-slider.png');

  const btn = await evaluate(`(() => { const b = Array.from(document.querySelectorAll('button')).find(b => (b.innerText||'').trim() === '登录'); if (!b) return null; const r=b.getBoundingClientRect(); return {x:Math.round(r.x+r.width/2), y:Math.round(r.y+r.height/2), disabled:b.disabled}; })()`);
  result.loginBtn = btn;
  if (btn) { await mouse('mousePressed', btn.x, btn.y, { clickCount: 1 }); await sleep(60); await mouse('mouseReleased', btn.x, btn.y, { clickCount: 1 }); }

  let loggedIn = false; let last = null;
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    last = await evaluate(`({ href: location.href, token: (()=>{try{const k=Object.keys(localStorage).find(k=>k.includes('core-access'));return !!(k&&JSON.parse(localStorage.getItem(k)||'{}').accessToken)}catch(e){return false}})(), text:(document.body.innerText||'').slice(0,160)})`);
    if (last.href && !last.href.includes('/auth/login')) { loggedIn = true; break; }
    if (/密码错误|用户名或密码|验证|失败|错误/.test(last.text || '') && i > 3) break;
  }
  await sleep(1500);
  result.loggedIn = loggedIn;
  result.final = await evaluate(`({ href: location.href, title: document.title,
    token: (()=>{try{const k=Object.keys(localStorage).find(k=>k.includes('core-access'));return !!(k&&JSON.parse(localStorage.getItem(k)||'{}').accessToken)}catch(e){return false}})(),
    text:(document.body.innerText||'').slice(0,300) })`);
  result.apiResp = net.slice(-15);
  await shot(PREFIX + '-03-after-login.png');
  fs.writeFileSync(path.join(NET, PREFIX + '-login-result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ loggedIn, fill, geo, afterDrag: result.afterDrag, loginBtn: btn, final: result.final, apiResp: result.apiResp }, null, 2).slice(0, 3500));
  ws.close();
})().catch((e) => { console.error('FATAL', e.message); process.exit(1); });
