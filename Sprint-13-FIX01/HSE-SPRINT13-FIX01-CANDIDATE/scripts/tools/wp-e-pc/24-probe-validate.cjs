const { connect, sleep, BASE, OUT } = require('./flow-e2e.cjs');
(async () => {
  const c = await connect();
  await c.navigate(BASE + '/hazards/list');
  await sleep(6000);
  await c.evaljs(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.trim()==='新增'); b && b.click(); });
  await sleep(1200);
  await c.selectOption('隐患类型', '设施设备');
  await c.selectOption('风险等级', '三级');
  // focus textarea and insertText via CDP
  await c.evaljs(() => { const t = [...document.querySelectorAll('.n-modal textarea')].find(x => x.placeholder==='请输入隐患描述'); t && t.focus(); });
  await c.sleep(300);
  await c.send('Input.insertText', { text: 'UI 驱动隐患探针：现场线缆裸露。' });
  await c.evaljs(() => { const t = [...document.querySelectorAll('.n-modal textarea')].find(x => x.placeholder==='请输入隐患描述'); t && t.dispatchEvent(new Event('input',{bubbles:true})); });
  await c.sleep(300);
  const model = await c.evaljs(() => {
    const t = [...document.querySelectorAll('.n-modal textarea')].find(x => x.placeholder==='请输入隐患描述');
    return t ? t.value : 'gone';
  });
  console.log('textarea value', model);
  // click save
  await c.evaljs(() => { const b = [...document.querySelectorAll('.n-modal button')].find(x => x.innerText.trim()==='保存'); b && b.click(); });
  await c.sleep(2000);
  const msgs = await c.evaljs(() => ({
    modalOpen: !!document.querySelector('.n-modal'),
    messages: [...document.querySelectorAll('.n-message, .n-form-item .n-form-item__error, [class*=error]')].map(e => e.innerText.trim()).filter(Boolean).slice(0,20),
  }));
  msgs.api = c.net.filter(n => n.url.includes('/api/hazards'));
  console.log(JSON.stringify(msgs, null, 2));
  await c.screenshot('ui-flow-probe-validate.png');
  c.c.ws.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
