// E2E helpers over the adapted cdp.cjs (page-target session).
const { EV, sleep, waitFor, verifySlider } = require('./flow.cjs');
const BASE = process.env.UI_BASE || 'http://127.0.0.1:5193';

async function mouseClick(c, x, y) {
  await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await sleep(60);
  await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

async function rectOf(c, finder) {
  return c.evaljs((fn) => {
    const el = eval(fn)();
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height), text: el.innerText.trim().slice(0, 30) };
  }, [finder]);
}

async function realClickByText(c, text, selector = 'button', match = 'exact') {
  const lit = JSON.stringify(text);
  const sel = JSON.stringify(selector);
  const cmp = match === 'exact' ? `b.innerText.trim()===${lit}` : `b.innerText.includes(${lit})`;
  const finder = `() => [...document.querySelectorAll(${sel})].find((b)=>${cmp})`;
  await c.evaljs((sel, lit, m) => {
    const b = [...document.querySelectorAll(sel)].find((x) => m === 'exact' ? x.innerText.trim() === lit : x.innerText.includes(lit));
    if (b) b.scrollIntoView({ block: 'center', inline: 'center' });
  }, [selector, text, match]);
  await sleep(200);
  const r = await rectOf(c, finder);
  if (!r) throw new Error('element not found: ' + text);
  await mouseClick(c, r.x, r.y);
  return r;
}

async function fillByPlaceholder(c, ph, value, kind = 'auto') {
  return c.evaljs((p, v, k) => {
    if (k !== 'input') {
      const area = [...document.querySelectorAll('textarea')].find((t) => t.placeholder === p);
      if (area) { const s = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set; s.call(area, v); area.dispatchEvent(new Event('input', { bubbles: true })); area.dispatchEvent(new Event('change', { bubbles: true })); return 'textarea'; }
    }
    const inp = [...document.querySelectorAll('input')].find((i) => i.placeholder === p);
    if (!inp) return 'not-found';
    const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    s.call(inp, v); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); return 'input';
  }, [ph, value, kind]);
}

async function typeIntoPlaceholder(c, ph, value, kind = 'input') {
  const rect = await c.evaljs((p, k) => {
    const pool = k === 'textarea' ? [...document.querySelectorAll('textarea')] : [...document.querySelectorAll('input')];
    const el = pool.find((i) => i.placeholder === p);
    if (!el) return null;
    el.focus();
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  }, [ph, kind]);
  if (!rect) return 'not-found';
  await mouseClick(c, rect.x, rect.y);
  await c.evaljs((p, k) => {
    const pool = k === 'textarea' ? [...document.querySelectorAll('textarea')] : [...document.querySelectorAll('input')];
    const el = pool.find((i) => i.placeholder === p);
    if (el) { el.focus(); el.select(); }
  }, [ph, kind]);
  await c.send('Input.insertText', { text: value });
  await sleep(300);
  return c.evaljs((p, k) => {
    const pool = k === 'textarea' ? [...document.querySelectorAll('textarea')] : [...document.querySelectorAll('input')];
    const el = pool.find((i) => i.placeholder === p);
    return el ? el.value : 'gone';
  }, [ph, kind]);
}

async function selectOption(c, labelText, optionText, keyword) {
  const selRect = await c.evaljs((label) => {
    const items = [...document.querySelectorAll('.n-modal .n-form-item, .n-drawer .n-form-item')];
    const it = items.find((x) => x.innerText.includes(label));
    if (!it) return null;
    const sel = it.querySelector('.n-select, .n-base-select, .n-base-select__selected');
    if (!sel) return null;
    const r = sel.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  }, [labelText]);
  if (!selRect) return 'no-select:' + labelText;
  await mouseClick(c, selRect.x, selRect.y);
  await sleep(500);
  if (keyword) {
    const inp = await c.evaljs((label) => {
      const it = [...document.querySelectorAll('.n-modal .n-form-item')].find((x) => x.innerText.includes(label));
      const i = it && it.querySelector('input'); if (i) i.focus(); return !!i;
    }, [labelText]);
    if (inp) { await c.send('Input.insertText', { text: keyword }); await sleep(900); }
  }
  const picked = await c.evaljs((opt) => {
    const opts = [...document.querySelectorAll('.n-base-select-option')];
    const uniq = [];
    for (const o of opts) { if (!uniq.some((u) => u.innerText.trim() === o.innerText.trim())) uniq.push(o); }
    const o = uniq.find((x) => x.innerText.trim() === opt) || uniq.find((x) => x.innerText.trim().includes(opt)) || uniq[0];
    if (!o) return { err: 'no-option' };
    const r = o.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), text: o.innerText.trim() };
  }, [optionText]);
  if (!picked || picked.x == null) return 'pick-failed:' + JSON.stringify(picked);
  await mouseClick(c, picked.x, picked.y);
  await sleep(400);
  return labelText + ' -> ' + picked.text;
}

async function waitApi(c, method, urlSubstr, timeoutMs = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const hit = c.net.requests.find((r) => r.method === method && r.url.includes(urlSubstr));
    const resp = c.net.responses.find((r) => r.url.includes(urlSubstr));
    if (hit && resp) return { request: hit, response: resp };
    await sleep(300);
  }
  return null;
}

const tableRows = (c) => c.evaljs(() => [...document.querySelectorAll('table tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.innerText.trim()).filter(Boolean)));
const rowButtons = (c) => c.evaljs(() => [...document.querySelectorAll('table tbody tr')].map((tr) => [...tr.querySelectorAll('button')].map((b) => b.innerText.trim()).filter(Boolean)));

async function clickRowButton(c, rowText, btnText) {
  const lit = JSON.stringify(rowText); const blit = JSON.stringify(btnText);
  const finder = `() => {
    const trs=[...document.querySelectorAll('table tbody tr')];
    const di=trs.findIndex((r)=>r.innerText.includes(${lit}));
    if(di<0) return null;
    const btnTrs=trs.filter((t)=>t.querySelector('button'));
    const btr=btnTrs[di]; if(!btr) return null;
    const b=[...btr.querySelectorAll('button')].find((x)=>x.innerText.trim()===${blit});
    if(!b) return null;
    const r=b.getBoundingClientRect();
    return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),text:b.innerText.trim()};
  }`;
  const r = await c.evaljs('(' + finder + ')()');
  if (!r) throw new Error('row button not found: ' + rowText + ' / ' + btnText);
  await mouseClick(c, r.x, r.y);
  return r;
}

// Pair vxe dual-tr: main records (no buttons) followed by action rows (buttons only).
function pairRows(scope) {
  const trs = [...scope.querySelectorAll('table tbody tr')];
  const main = trs.filter((t) => t.querySelectorAll('button').length === 0);
  const acts = trs.filter((t) => t.querySelectorAll('button').length > 0);
  return { main, acts };
}

async function dumpRowButtons(c, scopeSel = 'document') {
  return c.evaljs((sel) => {
    const scope = sel === 'document' ? document : document.querySelector(sel) || document;
    const trs = [...scope.querySelectorAll('table tbody tr')];
    const main = trs.filter((t) => t.querySelectorAll('button').length === 0);
    const acts = trs.filter((t) => t.querySelectorAll('button').length > 0);
    return acts.map((a, i) => ({
      mainText: main[i] ? main[i].innerText.replace(/\s+/g, ' ').slice(0, 30) : null,
      btns: [...a.querySelectorAll('button')].map((b) => b.innerText.trim()),
    }));
  }, [scopeSel]);
}

// Click action-row button paired with the main row whose text contains mainText.
async function clickActionButton(c, mainText, btnLabel, scopeSel = 'document') {
  const r = await c.evaljs((text, label, sel) => {
    const scope = sel === 'document' ? document : document.querySelector(sel) || document;
    const trs = [...scope.querySelectorAll('table tbody tr')];
    const main = trs.filter((t) => t.querySelectorAll('button').length === 0);
    const acts = trs.filter((t) => t.querySelectorAll('button').length > 0);
    const di = main.findIndex((t) => t.innerText.includes(text));
    if (di < 0) return { found: false, reason: 'main row not found', mains: main.map((t) => t.innerText.replace(/\s+/g, ' ').slice(0, 30)) };
    const a = acts[di];
    if (!a) return { found: false, reason: 'action row missing', di };
    const b = [...a.querySelectorAll('button')].find((x) => x.innerText.trim() === label);
    if (!b) return { found: false, reason: 'label missing', di, btns: [...a.querySelectorAll('button')].map((x) => x.innerText.trim()) };
    b.scrollIntoView({ block: 'center' });
    const rr = b.getBoundingClientRect();
    return { found: true, x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2) };
  }, [mainText, btnLabel, scopeSel]);
  if (!r.found) throw new Error('action button not found: ' + mainText + ' / ' + btnLabel + ' ' + JSON.stringify(r));
  await mouseClick(c, r.x, r.y);
  return r;
}

async function clickPopConfirm(c, positive = true) {
  await sleep(500);
  const labels = positive ? ['确认', '确定', '通过', '关闭', '提交'] : ['取消', '放弃'];
  const r = await c.evaljs((labels) => {
    const pops = [...document.querySelectorAll('.n-popconfirm')].filter(p => p.offsetParent !== null);
    const pop = pops[0] || document.querySelector('.n-modal');
    if (!pop) return null;
    const btns = [...pop.querySelectorAll('button')];
    const b = labels.map((l) => btns.find((x) => x.innerText.trim() === l)).find(Boolean);
    if (!b) return null;
    const rr = b.getBoundingClientRect();
    return { x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2), text: b.innerText.trim() };
  }, [labels]);
  if (!r) throw new Error('popconfirm button not found: ' + labels.join('/'));
  await mouseClick(c, r.x, r.y);
  return r;
}

async function ensureLogin(c, username, pwd) {
  await c.navigate(BASE + '/auth/login');
  await sleep(1200);
  const authed = await c.evaljs(() => ({ url: location.href, hasForm: [...document.querySelectorAll('input')].some((i) => i.type === 'text'), hasApp: document.body.innerText.includes('安全总览') }));
  if (authed.hasForm) {
    await c.evaljs((u, p) => {
      const inputs = [...document.querySelectorAll('input')];
      const un = inputs.find((i) => i.type === 'text'); const pw = inputs.find((i) => i.type === 'password');
      if (un) { un.focus(); const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; s.call(un, u); un.dispatchEvent(new Event('input', { bubbles: true })); }
      if (pw) { pw.focus(); const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; s.call(pw, p); pw.dispatchEvent(new Event('input', { bubbles: true })); }
    }, [username, pwd]);
    await sleep(400);
    await verifySlider(c);
    await sleep(400);
    await realClickByText(c, '登录');
    await sleep(5000);
  }
  return c.evaljs(() => ({ url: location.href, body: document.body.innerText.slice(0, 100) }));
}

module.exports = { EV, BASE, sleep, waitFor, mouseClick, realClickByText, fillByPlaceholder, selectOption, waitApi, tableRows, rowButtons, rectOf, ensureLogin, verifySlider, clickRowButton, clickPopConfirm, typeIntoPlaceholder, clickActionButton, dumpRowButtons };
