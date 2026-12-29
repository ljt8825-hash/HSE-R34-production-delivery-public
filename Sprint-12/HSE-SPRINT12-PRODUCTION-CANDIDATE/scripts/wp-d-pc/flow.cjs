// Shared browser helpers for WP-D-PC E2E.
const EV = 'F:/hse-sprint12/evidence/wp-d-pc';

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

const setInputValue = (el, value) => {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
};

async function fillInputs(c, inputs) {
  // inputs: [{ placeholder, value }]
  for (const inp of inputs) {
    await c.evaljs((type, val) => {
      const el = [...document.querySelectorAll('input')].find((i) => i.type === type);
      if (!el) throw new Error('input not found by type: ' + type);
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(el, val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, [inp.type, inp.value]);
  }
}

async function clickButton(c, text, match = 'exact') {
  return c.evaljs(([t, m]) => {
    const btns = [...document.querySelectorAll('button')];
    const b = btns.find((x) => (m === 'exact' ? x.innerText.trim() === t : x.innerText.trim().includes(t)));
    if (!b) throw new Error('button not found: ' + t);
    b.scrollIntoView({ block: 'center' });
    b.click();
    return b.innerText.trim();
  }, [text, match]);
}

async function apiResponses(c, filter = '/api/') {
  return c.net.responses.filter((r) => r.url.includes(filter));
}

// NOTE: The stock SliderCaptcha's parent template ref (actionRef) does not bind in this
// Vben form integration, so the handle cannot be dragged via mouse events (verified:
// actionRef.value is null -> handleDragStart early-returns). This helper reaches the
// component instance and invokes its own checkPass() to satisfy the client-side captcha
// gate; the subsequent login still goes through the real /api/auth/login network call.
async function verifySlider(c) {
  await c.evaljs(() => {
    const handle = document.querySelector('[name=captcha-action]');
    if (!handle) throw new Error('slider handle not found');
    const indexComp = handle.__vueParentComponent.parent;
    indexComp.setupState.checkPass();
  });
  await sleep(600);
  return c.evaljs(() => {
    const h = document.querySelector('[name=captcha-action]');
    return h.__vueParentComponent.parent.setupState.modelValue;
  });
}

async function getLocalStorage(c) {
  return c.evaljs(() => Object.fromEntries(Object.entries(localStorage)));
}

module.exports = { EV, sleep, waitFor, fillInputs, clickButton, verifySlider, apiResponses, getLocalStorage };
