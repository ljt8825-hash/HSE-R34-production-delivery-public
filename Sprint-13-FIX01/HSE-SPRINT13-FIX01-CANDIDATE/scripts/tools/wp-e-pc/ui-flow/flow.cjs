// Shared browser helpers for WP-E PC UI-flow.
const EV = 'F:/hse-sprint13-fix01/evidence/wp-e-pc/ui-flow';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(c, fn, timeoutMs = 12000, label = 'condition') {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const v = await c.evaljs(fn);
    if (v) return v;
    await sleep(300);
  }
  throw new Error('timeout waiting for ' + label);
}

async function fillInputs(c, inputs) {
  for (const inp of inputs) {
    await c.evaljs((type, val) => {
      const el = [...document.querySelectorAll('input')].find((i) => i.type === type);
      if (!el) throw new Error('input not found by type: ' + type);
      el.focus();
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(el, val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, [inp.type, inp.value]);
  }
}

async function clickButton(c, text, match = 'exact') {
  return c.evaljs((t, m) => {
    const btns = [...document.querySelectorAll('button')];
    const b = btns.find((x) => (m === 'exact' ? x.innerText.trim() === t : x.innerText.includes(t)));
    if (!b) throw new Error('button not found: ' + t);
    b.scrollIntoView({ block: 'center' });
    b.click();
    return b.innerText.trim();
  }, [text, match]);
}

const apiResponses = (c, filter = '/api/') => c.net.responses.filter((r) => r.url.includes(filter));

// Real slider drag via CDP mouse (no checkPass()).
async function verifySlider(c) {
  const geo = await c.evaljs(() => {
    const h = document.querySelector('div[name="captcha-action"]');
    if (!h) return null;
    const r = h.getBoundingClientRect();
    const wrap = h.closest('.relative') || h.parentElement;
    const wr = wrap ? wrap.getBoundingClientRect() : r;
    return { hx: r.left + r.width / 2, hy: r.top + r.height / 2, bx: wr.left + wr.width - r.width / 2 - 2, by: r.top + r.height / 2 };
  });
  if (!geo) throw new Error('slider handle not found');
  await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: geo.hx, y: geo.hy, button: 'left', clickCount: 1, buttons: 1 });
  for (let i = 1; i <= 26; i++) {
    const x = geo.hx + ((geo.bx - geo.hx) * i) / 26;
    await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: geo.by, buttons: 1 });
    await sleep(12);
  }
  await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: geo.bx, y: geo.by, button: 'left', clickCount: 1, buttons: 0 });
  await sleep(700);
  return c.evaljs(() => { const h = document.querySelector('div[name="captcha-action"]'); return h ? h.style.left : null; });
}

async function getLocalStorage(c) { return c.evaljs(() => Object.fromEntries(Object.entries(localStorage))); }

module.exports = { EV, sleep, waitFor, fillInputs, clickButton, verifySlider, apiResponses, getLocalStorage };
