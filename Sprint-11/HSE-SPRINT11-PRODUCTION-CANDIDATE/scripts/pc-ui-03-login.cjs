/* Sprint-11 PC UI step 3: fill login form (admin/admin123), drag slider captcha, submit, verify login */
const fs = require('fs');
const http = require('http');
const path = require('path');
const OUT = 'F:/hse-sprint11/evidence/wp-c-pc/ui';
const CDP_PORT = 9333;
const USER = process.argv[2] || 'admin';
const PASS = process.argv[3] || 'admin123';
const SHOT_PREFIX = process.argv[4] || '04';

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
  let id = 0; const pending = new Map(); const apiResp = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data.toString());
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Network.responseReceived' && m.params.response.url.includes('/api/')) {
      apiResp.push({ url: m.params.response.url.replace(/^https?:\/\/[^/]+/, ''), status: m.params.response.status, method: m.params.response.requestMethod || '' });
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, (msg) => msg.error ? reject(new Error(method + ': ' + JSON.stringify(msg.error))) : resolve(msg.result));
    ws.send(JSON.stringify({ id: mid, method, params }));
    setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); reject(new Error('timeout ' + method)); } }, 60000);
  });
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) return { error: JSON.stringify(r.exceptionDetails).slice(0, 400) };
    return r.result.value;
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
  };
  const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', button_left: type !== 'mouseMoved' ? undefined : undefined, ...extra });

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  // Make sure we are on login page with empty storage
  const href0 = await evaluate('location.href');
  if (!href0.includes('/auth/login')) throw new Error('not on login page: ' + href0);

  // Fill inputs using native setter
  const fill = await evaluate(`(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const inputs = Array.from(document.querySelectorAll('input'));
    const u = inputs.find(i => i.type === 'text' && (i.placeholder||'').includes('用户名')) || inputs.find(i => i.type === 'text');
    const p = inputs.find(i => i.type === 'password');
    if (!u || !p) return { ok:false, n: inputs.length };
    setter.call(u, ${JSON.stringify(USER)}); u.dispatchEvent(new Event('input', {bubbles:true})); u.dispatchEvent(new Event('change', {bubbles:true}));
    setter.call(p, ${JSON.stringify(PASS)}); p.dispatchEvent(new Event('input', {bubbles:true})); p.dispatchEvent(new Event('change', {bubbles:true}));
    return { ok:true, uval:u.value, plen:p.value.length };
  })()`);

  // Find slider handle geometry
  const geo = await evaluate(`(() => {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) {
      if (n.textContent.includes('请按住滑块拖动') || n.textContent.includes('验证成功')) {
        let box = n.parentElement; for (let i=0;i<2;i++) box = box.parentElement;
        const br = box.getBoundingClientRect();
        const handle = box.querySelector('.cursor-move') || box.querySelector('div[class*="cursor"]');
        const hr = handle ? handle.getBoundingClientRect() : null;
        return { box:{x:Math.round(br.x),y:Math.round(br.y),w:Math.round(br.width),h:Math.round(br.height)}, handle: hr?{x:Math.round(hr.x),y:Math.round(hr.y),w:Math.round(hr.width),h:Math.round(hr.height)}:null, text:n.textContent };
      }
    }
    return null;
  })()`);
  const result = { user: USER, fill, geo };
  if (!geo || !geo.handle) { console.log(JSON.stringify(result, null, 2)); ws.close(); return; }

  const sx = geo.handle.x + geo.handle.w / 2, sy = geo.handle.y + geo.handle.h / 2;
  const targetX = geo.box.x + geo.box.w - geo.handle.w / 2 - 2;
  await mouse('mousePressed', sx, sy, { clickCount: 1 });
  const steps = 24;
  for (let i = 1; i <= steps; i++) {
    const x = sx + ((targetX - sx) * i) / steps;
    await mouse('mouseMoved', x, sy, { buttons: 1 });
    await sleep(12);
  }
  await mouse('mouseReleased', targetX, sy, { clickCount: 1 });
  await sleep(1200);
  const afterDrag = await evaluate(`({text:(document.body.innerText||'').match(/验证成功|请按住滑块拖动|验证失败/g), loginBtnDisabled: (Array.from(document.querySelectorAll('button')).find(b=>(b.innerText||'').trim()==='登录')?.disabled) ?? null})`);
  result.afterDrag = afterDrag;
  await shot(SHOT_PREFIX + '-after-slider.png');

  // Click login button
  const btn = await evaluate(`(() => { const b = Array.from(document.querySelectorAll('button')).find(b => (b.innerText||'').trim() === '登录'); if (!b) return null; const r=b.getBoundingClientRect(); return {x:Math.round(r.x+r.width/2), y:Math.round(r.y+r.height/2)}; })()`);
  result.loginBtn = btn;
  if (btn) {
    await mouse('mousePressed', btn.x, btn.y, { clickCount: 1 });
    await sleep(60);
    await mouse('mouseReleased', btn.x, btn.y, { clickCount: 1 });
  }
  // wait for login result
  let loggedIn = false; let last = null;
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    last = await evaluate(`({href:location.href, token: !!(localStorage.getItem(Object.keys(localStorage).find(k=>k.includes('core-access'))||'')||'').includes('accessToken'), text:(document.body.innerText||'').slice(0,200)})`);
    if (last.href && !last.href.includes('/auth/login')) { loggedIn = true; break; }
    if (/密码错误|用户名或密码|验证|失败|错误/.test(last.text || '') && i > 3) break;
  }
  await sleep(2000);
  result.loggedIn = loggedIn;
  result.final = await evaluate(`({href:location.href, title:document.title, token:(()=>{try{const k=Object.keys(localStorage).find(k=>k.includes('core-access'));return !!JSON.parse(localStorage.getItem(k)||'{}').accessToken}catch(e){return false}})(), text:(document.body.innerText||'').slice(0,400)})`);
  result.apiResp = apiResp.slice(-15);
  await shot(SHOT_PREFIX + '-after-login.png');
  fs.writeFileSync(path.join(OUT, SHOT_PREFIX + '-login-result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ fill, geo, afterDrag, loginBtn: btn, loggedIn, final: result.final, apiResp: result.apiResp }, null, 2).slice(0, 3500));
  ws.close();
})();