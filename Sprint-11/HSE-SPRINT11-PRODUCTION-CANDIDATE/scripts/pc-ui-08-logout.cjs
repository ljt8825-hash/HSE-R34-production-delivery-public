/* Click "退出登录" in the open user dropdown via real mouse events, capture API + resulting state */
const fs = require('fs');
const http = require('http');
const path = require('path');
const OUT = 'F:/hse-sprint11/evidence/wp-c-pc/ui';
const CDP_PORT = 9333;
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
  let id = 0; const pending = new Map(); const api = []; const xhrCap = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data.toString());
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Network.responseReceived') { const u = m.params.response.url; if (u.includes('/api/') && !u.includes('/src/api/')) api.push({ u: u.replace(/^https?:\/\/[^/]+/, ''), s: m.params.response.status }); }
    if (m.method === 'Runtime.consoleAPICalled') { xhrCap.push({ type: m.params.type, args: (m.params.args || []).map(a => a.value || '').join(' ').slice(0, 200) }); }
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
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  // locate 退出登录 menuitem center
  const pos = await evaluate(`(() => { const it=[...document.querySelectorAll('[role=menuitem]')].find(e=>e.textContent.trim()==='退出登录' && e.getBoundingClientRect().width>0); if(!it) return null; const r=it.getBoundingClientRect(); return { x: Math.round(r.x+r.width/2), y: Math.round(r.y+r.height/2) }; })()`);
  if (!pos || pos.__err) { console.log('menuitem not found', JSON.stringify(pos)); process.exit(1); }
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pos.x, y: pos.y });
  await sleep(200);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pos.x, y: pos.y, button: 'left', clickCount: 1 });
  await sleep(80);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pos.x, y: pos.y, button: 'left', clickCount: 1 });
  await sleep(600);
  // modal confirm may appear (退出登录 / 确定)
  const modal = await evaluate(`(() => { const btns=[...document.querySelectorAll('[role=dialog] button, [role=alertdialog] button')].map(b=>({t:b.textContent.trim(), r:b.getBoundingClientRect()})); const ok=btns.find(b=>/确定|确认|退出|登出/.test(b.t)); if(ok){ ok.r0=1; const b=[...document.querySelectorAll('[role=dialog] button, [role=alertdialog] button')].find(x=>x.textContent.trim()===ok.t); b.click(); } return btns.map(b=>b.t); })()`);
  await sleep(5000);
  const st = await evaluate(`(() => { const keys=Object.keys(localStorage); let token=null; for(const k of keys){ if(k.includes('core-access')){ try{ token = JSON.parse(localStorage.getItem(k)||'{}').accessToken || null; }catch(e){ token='ERR'; } } } return JSON.stringify({ href: location.href, title: document.title, token: token ? String(token).slice(0,20)+'...' : token, keys: keys.length, text: document.body.innerText.replace(/\\n+/g,' | ').slice(0, 400) }); })()`);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, '10-after-logout.png'), Buffer.from(shot.data, 'base64'));
  fs.writeFileSync(path.join(OUT, '10-after-logout.json'), JSON.stringify({ pos, modal, api: api.filter(a => a.u !== '/api/user/info' || true).slice(-12), st }, null, 2));
  console.log('modal:', JSON.stringify(modal));
  console.log('api:', JSON.stringify(api.slice(-12)));
  console.log(st);
  process.exit(0);
})();