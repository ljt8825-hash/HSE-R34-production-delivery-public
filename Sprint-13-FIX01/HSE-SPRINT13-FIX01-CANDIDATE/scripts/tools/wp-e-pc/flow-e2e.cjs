// Bridge: Sprint-12 E2E helper semantics over the WP-E cdp-flow session.
const { attach, sleep, BASE, OUT } = require('./cdp-flow.cjs');

async function connect() {
  const c = await attach();
  const evaljs = async (expression, args = []) => {
    let expr;
    if (typeof expression === 'function') { expr = `(${expression.toString()})(...${JSON.stringify(args || [])})`; }
    else expr = expression;
    return c.evaluate(expr);
  };
  const mouseClick = async (x, y) => { await c.mouse('mousePressed', x, y, { clickCount: 1, buttons: 1 }); await sleep(60); await c.mouse('mouseReleased', x, y, { clickCount: 1, buttons: 0 }); };
  const navigate = async (u) => { await c.navigate(u); };
  const screenshot = async (file) => { await c.shot(file); };
  const net = { responses: [], requests: [] };
  c.net.forEach((n) => { if (n.kind === 'resp') net.responses.push(n); else net.requests.push(n); });
  const resetNet = () => { net.responses.length = 0; net.requests.length = 0; c.net.length = 0; };

  async function realClickByText(text, selector = 'button', match = 'exact') {
    const r = await evaljs(([sel, lit, m]) => {
      const b = [...document.querySelectorAll(sel)].find((x) => m === 'exact' ? x.innerText.trim() === lit : x.innerText.includes(lit));
      if (!b) return null;
 b.scrollIntoView({ block: 'center', inline: 'center' });
      const r = b.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), text: b.innerText.trim() };
    }, [selector, text, match]);
    if (!r) throw new Error('element not found: ' + text);
    await mouseClick(r.x, r.y);
    return r;
  }

  async function fillByPlaceholder(ph, value, kind = 'auto') {
    return evaljs(([p, v, k]) => {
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

  async function selectOption(labelText, optionText) {
    const selRect = await evaljs((label) => {
      const items = [...document.querySelectorAll('.n-modal .n-form-item, .n-drawer .n-form-item')];
      const it = items.find((x) => x.innerText.includes(label));
      if (!it) return null;
      const sel = it.querySelector('.n-select, .n-base-select, .n-base-select__selected');
      if (!sel) return null;
      const r = sel.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    }, [labelText]);
    if (!selRect) return 'no-select:' + labelText;
    await mouseClick(selRect.x, selRect.y);
    await sleep(600);
    const picked = await evaljs((opt) => {
      const opts = [...document.querySelectorAll('.n-base-select-option')];
      const uniq = [];
      for (const o of opts) { if (!uniq.some((u) => u.innerText.trim() === o.innerText.trim())) uniq.push(o); }
      const o = uniq.find((x) => x.innerText.trim() === opt) || uniq.find((x) => x.innerText.trim().includes(opt)) || uniq[0];
      if (!o) return { err: 'no-option' };
      const r = o.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), text: o.innerText.trim() };
    }, [optionText]);
    if (!picked || picked.x == null) return 'pick-failed:' + JSON.stringify(picked);
    await mouseClick(picked.x, picked.y);
    await sleep(400);
    return labelText + ' -> ' + picked.text;
  }

  async function waitApi(method, urlSubstr, timeoutMs = 12000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const hit = net.requests.find((r) => r.method === method && r.url.includes(urlSubstr));
      const resp = net.responses.find((r) => r.url.includes(urlSubstr));
      if (hit && resp) return { request: hit, response: resp };
      await sleep(300);
    }
    return null;
  }

  const tableRows = () => evaljs(() => [...document.querySelectorAll('table tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.innerText.trim()).filter(Boolean)));
  const rowButtons = () => evaljs(() => [...document.querySelectorAll('table tbody tr')].map((tr) => [...tr.querySelectorAll('button')].map((b) => b.innerText.trim()).filter(Boolean)));

  async function clickRowButton(rowText, btnText) {
    const r = await evaljs(([lit, blit]) => {
      const trs = [...document.querySelectorAll('table tbody tr')];
      const di = trs.findIndex((r) => r.innerText.includes(lit));
      if (di < 0) return null;
      const btnTrs = trs.filter((t) => t.querySelector('button'));
      const btr = btnTrs[di]; if (!btr) return null;
      const b = [...btr.querySelectorAll('button')].find((x) => x.innerText.trim() === blit);
      if (!b) return null;
      const rr = b.getBoundingClientRect();
      return { x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2), text: b.innerText.trim() };
    }, [rowText, btnText]);
    if (!r) throw new Error('row button not found: ' + rowText + ' / ' + btnText);
    await mouseClick(r.x, r.y);
    return r;
  }

  async function clickPopConfirm(positive = true) {
    await sleep(500);
    const labels = positive ? ['确认', '确定', '通过', '关闭', '提交'] : ['取消', '放弃'];
    const r = await evaljs((labels) => {
      const pop = document.querySelector('.n-popconfirm, .n-modal');
      if (!pop) return null;
      const btns = [...pop.querySelectorAll('button')];
      const b = labels.map((l) => btns.find((x) => x.innerText.trim() === l)).find(Boolean);
      if (!b) return null;
      const rr = b.getBoundingClientRect();
      return { x: Math.round(rr.left + rr.width / 2), y: Math.round(rr.top + rr.height / 2), text: b.innerText.trim() };
    }, [labels]);
    if (!r) throw new Error('popconfirm button not found: ' + labels.join('/'));
    await mouseClick(r.x, r.y);
    return r;
  }

  const waitFor = async (fn, timeoutMs = 12000, label = 'condition') => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) { const v = await evaljs(fn); if (v) return v; await sleep(300); }
    throw new Error('timeout waiting for ' + label);
  };

  return { c, evaljs, mouseClick, navigate, screenshot, net, resetNet, realClickByText, fillByPlaceholder, selectOption, waitApi, tableRows, rowButtons, clickRowButton, clickPopConfirm, waitFor, sleep, send: c.send, BASE, OUT };
}

module.exports = { connect, sleep, BASE, OUT };
