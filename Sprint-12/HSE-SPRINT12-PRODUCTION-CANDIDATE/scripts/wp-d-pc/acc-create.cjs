const { connect } = require('./cdp.cjs');
const { EV, sleep, waitFor } = require('./flow.cjs');
const E = require('./e2e.cjs');

const TITLE = 'WP-D 闭环测试事故（E2E 浏览器登记）';
const DESC = 'WP-D 事故登记 E2E 闭环测试：一般意外事件，无人员伤亡。';

(async () => {
  const c = await connect();
  await E.ensureLogin(c, 'admin', 'admin123');
  await c.navigate('http://127.0.0.1:5190/accidents');
  await waitFor(c, () => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === '新增'), 15000, 'add');
  await sleep(1500);
  c.net.requests = []; c.net.responses = [];

  await E.realClickByText(c, '新增');
  await waitFor(c, () => !!document.querySelector('.n-modal, .n-drawer'), 5000, 'form');
  await sleep(1000);
  console.log('title:', await E.typeIntoPlaceholder(c, '请输入事故标题', TITLE, 'input'));
  // description = first textarea with placeholder 选填
  console.log('desc:', await c.evaljs((v) => {
    const ta = [...document.querySelectorAll('textarea')].find((t) => t.placeholder === '选填');
    ta.focus(); ta.click();
    return ta ? 'focused' : 'gone';
  }, [DESC]));
  await c.send('Input.insertText', { text: DESC });
  await sleep(300);
  await c.screenshot(EV + '/ui/32-accident-create-filled.png');
  await E.realClickByText(c, '保存');
  const hit = await E.waitApi(c, 'POST', '/api/accidents', 12000);
  console.log('CREATE POST', JSON.stringify(hit && { req: hit.request.postData, status: hit.response.status }));
  await sleep(2500);
  console.log('ROWS', JSON.stringify(await E.tableRows(c), null, 2));
  console.log('BTNS', JSON.stringify(await E.rowButtons(c), null, 2));
  await c.screenshot(EV + '/ui/33-accident-after-create.png');
  console.log('EXCEPTIONS', JSON.stringify(c.exceptions.map((e) => e.exception && e.exception.description)));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
