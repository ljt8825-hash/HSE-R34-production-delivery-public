// WP-E UI-flow: hazard create -> rectify -> submit review -> review pass -> close, driven in real browser.
const fs = require('fs'); const path = require('path');
const { connect, sleep, BASE, OUT } = require('./flow-e2e.cjs');

const STAMP = 'UI-HAZARD-' + Date.now();
const TODAY = new Date().toISOString().slice(0, 10);
const steps = [];
const rec = (k, v) => steps.push({ k, v: typeof v === 'string' ? v : JSON.stringify(v) });

(async () => {
  const c = await connect();
  await c.navigate(BASE + '/hazards/list');
  await sleep(6000);
  c.resetNet();

  // --- 1. open create modal ---
  const open = await c.evaljs(() => {
    const b = [...document.querySelectorAll('button')].find(x => x.innerText.trim() === '新增');
    if (!b) return null; b.click(); return 'ok';
  });
  rec('create-modal-open', open);
  await sleep(1200);

  const modalFields = await c.evaljs(() => ({
    inputs: [...document.querySelectorAll('.n-modal input')].map(i => i.placeholder),
    textareas: [...document.querySelectorAll('.n-modal textarea')].map(i => i.placeholder),
    selLabels: [...document.querySelectorAll('.n-modal .n-form-item label')].map(l => l.innerText.trim()),
  }));
  rec('create-modal-fields', modalFields);
  await c.screenshot('ui-flow-hazard-1-modal.png');

  // fill selects via real CDP mouse click on option dropdown
  rec('select-type', await c.selectOption('隐患类型', '设施设备'));
  rec('select-level', await c.selectOption('风险等级', '三级'));

  // text inputs
  await c.fillByPlaceholder('选填', 'UI 驱动隐患点位（宁津东区段）', 'input');
  await c.fillByPlaceholder('YYYY-MM-DD', TODAY, 'input');
  await c.fillByPlaceholder('请输入隐患描述', STAMP + '：作业现场电线裸露，需整改。', 'textarea');
  await c.fillByPlaceholder('请输入整改措施', 'UI 驱动：隔离警示并更换破损线缆。', 'textarea');
  await sleep(400);
  await c.screenshot('ui-flow-hazard-2-filled.png');

  // save
  const saveBtn = await c.evaljs(() => {
    const b = [...document.querySelectorAll('.n-modal button')].find(x => x.innerText.trim() === '保存');
    if (!b) return null; b.click(); return 'ok';
  });
  rec('save-click', saveBtn);
  await c.sleep(3000);
  const createHit = await c.waitApi('POST', '/api/hazards', 12000);
  rec('create-api', createHit ? { url: createHit.response.url, status: createHit.response.status } : 'no-api');
  await sleep(2000);
  rec('rows-after-create', await c.tableRows());
  await c.screenshot('ui-flow-hazard-3-after-create.png');

  // locate new row by stamp
  const rowIdx = await c.evaljs((stamp) => {
    const trs = [...document.querySelectorAll('table tbody tr')];
    return trs.findIndex(tr => tr.innerText.includes(stamp));
  }, [STAMP]);
  rec('new-row-index', rowIdx);

  async function rowAction(btnText) {
    const r = await c.clickRowButton(STAMP, btnText);
    await sleep(1200);
    return r;
  }

  // --- 2. rectify ---
  try {
    rec('rectify-open', await rowAction('整改'));
    await sleep(800);
    rec('rectify-modal-fields', await c.evaljs(() => ({
      inputs: [...document.querySelectorAll('.n-modal input')].map(i => i.placeholder),
      textareas: [...document.querySelectorAll('.n-modal textarea')].map(i => i.placeholder),
    })));
    const empPick = await c.selectOption('整改人', null);
    rec('rectify-handler', empPick);
    await c.fillByPlaceholder('请输入整改结果描述', 'UI 驱动：已排查并加固线缆与警示标识。', 'textarea');
    await c.fillByPlaceholder('YYYY-MM-DD', TODAY, 'input');
    await c.screenshot('ui-flow-hazard-4-rectify.png');
    const submit = await c.evaljs(() => { const b = [...document.querySelectorAll('.n-modal button')].find(x => x.innerText.trim() === '提交'); if (!b) return null; b.click(); return 'ok'; });
    rec('rectify-submit', submit);
    await sleep(3000);
    rec('rectify-api', await c.waitApi('POST', '/rectify', 12000));
  } catch (e) { rec('rectify-err', e.message); }

  // --- 3. submit review ---
  try {
    await c.sleep(1500);
    rec('submit-review', await rowAction('提交复查'));
    await c.sleep(2500);
    rec('submit-review-api', await c.waitApi('PUT', '/submit-review', 12000));
  } catch (e) { rec('submit-review-err', e.message); }

  // --- 4. review pass (popconfirm) ---
  try {
    await c.sleep(1000);
    await rowAction('复查通过');
    await c.sleep(800);
    rec('review-pop', await c.clickPopConfirm(true));
    await c.sleep(2500);
    rec('review-api', await c.waitApi('PUT', '/review', 12000));
  } catch (e) { rec('review-err', e.message); }

  // --- 5. formal close ---
  try {
    await c.sleep(1000);
    await rowAction('正式关闭');
    await c.sleep(800);
    rec('close-pop', await c.clickPopConfirm(true));
    await c.sleep(2500);
    rec('close-api', await c.waitApi('PUT', '/close', 12000));
  } catch (e) { rec('close-err', e.message); }

  await c.navigate(BASE + '/hazards/list');
  await sleep(5000);
  rec('rows-after-close', await c.tableRows());
  await c.screenshot('ui-flow-hazard-5-after-close.png');

  fs.writeFileSync(path.join(OUT, 'ui-flow-hazard.json'), JSON.stringify({ STAMP, steps }, null, 2));
  console.log(JSON.stringify({ STAMP, steps: steps.map(s => [s.k, typeof s.v === 'string' ? s.v.slice(0, 120) : s.v]) }, null, 2));
  c.c.ws.close();
})().catch(e => { console.error('FATAL', e.message); fs.writeFileSync(path.join(OUT, 'ui-flow-hazard.json'), JSON.stringify({ fatal: e.message, steps }, null, 2)); process.exit(1); });
