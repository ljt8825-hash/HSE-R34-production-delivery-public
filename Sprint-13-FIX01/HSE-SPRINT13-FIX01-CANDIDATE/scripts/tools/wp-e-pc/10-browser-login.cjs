// WP-E PC: real browser CDP login with genuine slider drag (no checkPass shortcut).
const fs = require('fs'); const path = require('path');
const { attach, sleep, BASE, OUT, NET } = require('./cdp-helper.cjs');

(async () => {
  const user = process.argv[2] || 'admin';
  const pass = process.argv[3] || 'admin123';
  const prefix = process.argv[4] || 'login-admin';
  const c = await attach();
  const result = { user, startHref: await c.evaluate('location.href') };
  await c.navigate(BASE + '/');
  await c.evaluate('localStorage.clear(); sessionStorage.clear();');
  await c.navigate(BASE + '/');
  await sleep(8000);
  result.inputs = await c.evaluate(`(() => Array.from(document.querySelectorAll('input')).map(x=>({type:x.type,ph:x.placeholder})))()`);
  await c.shot(prefix + '-01-login-page.png');

  const fill = await c.evaluate(`(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const inputs = Array.from(document.querySelectorAll('input'));
    const u = inputs.find(i => i.type === 'text' && !i.readOnly) || inputs.find(i => i.type === 'text');
    const p = inputs.find(i => i.type === 'password');
    if (!u || !p) return { ok:false, n: inputs.length };
    setter.call(u, ${JSON.stringify(user)}); u.dispatchEvent(new Event('input', {bubbles:true})); u.dispatchEvent(new Event('change', {bubbles:true}));
    setter.call(p, ${JSON.stringify(pass)}); p.dispatchEvent(new Event('input', {bubbles:true})); p.dispatchEvent(new Event('change', {bubbles:true}));
    return { ok:true, uval:u.value, plen:p.value.length };
  })()`);
  result.fill = fill;

  const geo = await c.evaluate(`(() => {
    const h = document.querySelector('div[name="captcha-action"]');
    if (!h) return null;
    const r = h.getBoundingClientRect();
    const wrap = h.closest('.relative') || h.parentElement;
    const wr = wrap ? wrap.getBoundingClientRect() : r;
    return { handle: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
             box: { x: Math.round(wr.x), y: Math.round(wr.y), w: Math.round(wr.width), h: Math.round(wr.height) } };
  })()`);
  result.geo = geo;
  if (!geo || !geo.handle) { console.log(JSON.stringify(result, null, 2)); c.ws.close(); return; }

  const sx = geo.handle.x + geo.handle.w / 2, sy = geo.handle.y + geo.handle.h / 2;
  const targetX = geo.box.x + geo.box.w - geo.handle.w / 2 - 2;
  await c.mouse('mousePressed', sx, sy, { clickCount: 1, buttons: 1 });
  const steps = 26;
  for (let i = 1; i <= steps; i++) {
    const x = sx + ((targetX - sx) * i) / steps;
    await c.mouse('mouseMoved', x, sy, { buttons: 1 });
    await sleep(12);
  }
  await c.mouse('mouseReleased', targetX, sy, { clickCount: 1, buttons: 0 });
  await sleep(1200);
  result.afterDrag = await c.evaluate(`({ text: (document.body.innerText.match(/验证成功|请按住滑块拖动|验证失败/g)||[]),
    handleLeft: document.querySelector('div[name="captcha-action"]') ? document.querySelector('div[name="captcha-action"]').style.left : null })`);
  await c.shot(prefix + '-02-after-slider.png');

  const btn = await c.evaluate(`(() => { const b = Array.from(document.querySelectorAll('button')).find(b => (b.innerText||'').trim() === '登录'); if (!b) return null; const r=b.getBoundingClientRect(); return {x:Math.round(r.x+r.width/2), y:Math.round(r.y+r.height/2), disabled:b.disabled}; })()`);
  result.loginBtn = btn;
  if (btn && !btn.disabled) { await c.mouse('mousePressed', btn.x, btn.y, { clickCount: 1 }); await sleep(60); await c.mouse('mouseReleased', btn.x, btn.y, { clickCount: 1 }); }

  let loggedIn = false; let last = null;
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    last = await c.evaluate(`({ href: location.href, token: (()=>{try{const k=Object.keys(localStorage).find(k=>k.includes('core-access'));return !!(k&&JSON.parse(localStorage.getItem(k)||'{}').accessToken)}catch(e){return false}})(), text:(document.body.innerText||'').slice(0,160)})`);
    if (last.href && !last.href.includes('/auth/login')) { loggedIn = true; break; }
    if (/密码错误|用户名或密码|验证|失败|错误/.test(last.text || '') && i > 3) break;
  }
  await sleep(1500);
  result.loggedIn = loggedIn;
  result.final = await c.evaluate(`({ href: location.href, title: document.title,
    token: (()=>{try{const k=Object.keys(localStorage).find(k=>k.includes('core-access'));return !!(k&&JSON.parse(localStorage.getItem(k)||'{}').accessToken)}catch(e){return false}})(),
    text:(document.body.innerText||'').slice(0,300) })`);
  result.apiResp = c.net.slice(-15);
  await c.shot(prefix + '-03-after-login.png');
  fs.writeFileSync(path.join(NET, prefix + '-login-result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ loggedIn, fill, geo: !!geo, afterDrag: result.afterDrag, loginBtn: btn, final: result.final }, null, 2).slice(0, 3000));
  c.ws.close();
})().catch((e) => { console.error('FATAL', e.message); process.exit(1); });
