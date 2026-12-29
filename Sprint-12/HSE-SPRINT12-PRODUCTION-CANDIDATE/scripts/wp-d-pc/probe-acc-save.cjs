const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

function readForm(c) {
  return c.evaljs(() => {
    const inp = [...document.querySelectorAll('input')].find((i) => i.placeholder === '请输入事故标题');
    let inst = inp && inp.__vueParentComponent;
    for (let i = 0; i < 20 && inst; i++) { const ss = inst.setupState || {}; if (ss.formModel) return { title: ss.formModel.title, description: ss.formModel.description, level: ss.formModel.level, status: ss.formModel.status, occurredAt: ss.formModel.occurredAt }; inst = inst.parent; }
    return null;
  });
}

(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/accidents');
  await waitFor(c, () => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === '新增'), 15000, 'add');
  await sleep(1500);
  await E.realClickByText(c, '新增');
  await waitFor(c, () => !!document.querySelector('.n-modal, .n-drawer'), 5000, 'form');
  await sleep(1000);
  console.log('title', await E.typeIntoPlaceholder(c, '请输入事故标题', 'WP-D 调试标题', 'input'));
  console.log('FORM BEFORE', JSON.stringify(await readForm(c)));
  const invoked = await c.evaljs(() => {
    const inp = [...document.querySelectorAll('input')].find((i) => i.placeholder === '请输入事故标题');
    let inst = inp && inp.__vueParentComponent;
    for (let i = 0; i < 20 && inst; i++) { const ss = inst.setupState || {}; if (ss.formModel) { ss.onSubmit(); return 'called-onSubmit'; } inst = inst.parent; }
    return 'no-comp';
  });
  console.log('INVOKE', invoked);
  await sleep(2500);
  console.log('NET POST', JSON.stringify(c.net.requests.filter((r) => r.method === 'POST').map((r) => r.url + ' :: ' + r.postData)));
  console.log('RESP', JSON.stringify(c.net.responses.filter((r) => r.url.includes('/api/accidents') && r.method !== 'GET').map((r) => ({ u: r.url, s: r.status }))));
  console.log('MSG', JSON.stringify(await c.evaljs(() => [...document.querySelectorAll('.n-message, .n-notification')].map((m) => m.innerText))));
  console.log('MODAL STILL', await c.evaljs(() => !!document.querySelector('.n-modal, .n-drawer')));
  await c.screenshot(EV + '/ui/debug-acc-save.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
