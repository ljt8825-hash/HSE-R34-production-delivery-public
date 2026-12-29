const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');
(async () => {
  const c = await connect();
  await c.navigate('http://127.0.0.1:5190/accidents');
  await waitFor(c, () => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === '新增'), 15000, 'add');
  await sleep(1500);
  await E.realClickByText(c, '新增');
  await waitFor(c, () => !!document.querySelector('.n-modal, .n-drawer'), 5000, 'form');
  await sleep(1000);
  console.log('title:', await E.typeIntoPlaceholder(c, '请输入事故标题', 'WP-D 测试标题', 'input'));
  await sleep(300);
  const v = await c.evaljs(() => {
    const t = [...document.querySelectorAll('input')].find((i) => i.placeholder === '请输入事故标题');
    return { val: t && t.value, msg: [...document.querySelectorAll('.n-message, .n-notification')].map((m) => m.innerText) };
  });
  console.log('title val', JSON.stringify(v));
  await E.realClickByText(c, '保存');
  await sleep(2500);
  console.log('NET', JSON.stringify(c.net.requests.filter((r) => r.method === 'POST').map((r) => r.url), null, 2));
  console.log('RESP', JSON.stringify(c.net.responses.filter((r) => r.url.includes('/api/accidents')).map((r) => ({ u: r.url, s: r.status })), null, 2));
  const msg = await c.evaljs(() => [...document.querySelectorAll('.n-message, .n-notification')].map((m) => m.innerText));
  console.log('MSG', JSON.stringify(msg));
  await c.screenshot(EV + '/ui/debug-acc-title.png');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
