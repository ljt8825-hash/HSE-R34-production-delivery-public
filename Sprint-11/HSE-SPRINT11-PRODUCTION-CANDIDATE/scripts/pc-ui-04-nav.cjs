/* Sprint-11 PC UI step 4: navigate to a route (full load), wait, collect /api responses, screenshot, dump text */
const fs = require('fs');
const http = require('http');
const path = require('path');
const OUT = 'F:/hse-sprint11/evidence/wp-c-pc/ui';
const CDP_PORT = 9333;
const ROUTE = process.argv[2] || '/overview/safety-overview';
const NAME = process.argv[3] || '06-page';
const WAIT_S = Number(process.argv[4] || 12);

function httpJson(method, p) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: CDP_PORT, path: p, method }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve(b); } });
    });
    req.on('error', reject); req.end();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const targets = await httpJson('GET', '/json');
  const target = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const apiResp = []; const consoleErr = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data.toString());
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Network.responseReceived') {
      const u = m.params.response.url;
      if (u.includes('/api/') && !u.includes('/src/api/')) apiResp.push({ url: u.replace(/^https?:\/\/[^/]+/, ''), status: m.params.response.status });
    }
    if (m.method === 'Runtime.exceptionThrown') consoleErr.push((m.params.exceptionDetails.text || '') + ' ' + ((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || '').slice(0, 200));
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, (msg) => msg.error ? reject(new Error(method + ': ' + JSON.stringify(msg.error))) : resolve(msg.result));
    ws.send(JSON.stringify({ id: mid, method, params }));
    setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); reject(new Error('timeout ' + method)); } }, 60000);
  });
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) return { error: JSON.stringify(r.exceptionDetails).slice(0, 300) };
    return r.result.value;
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
  };

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  const url = 'http://127.0.0.1:5188' + (ROUTE.startsWith('/') ? ROUTE : '/' + ROUTE);
  await send('Page.navigate', { url });
  await sleep(WAIT_S * 1000);
  const st = await evaluate(`({
    href: location.href, title: document.title,
    text: (document.body.innerText||'').slice(0, 1200),
    tables: document.querySelectorAll('table').length,
    rows: document.querySelectorAll('tbody tr').length,
    emptyHint: /暂无数据|暂无内容|no data/i.test(document.body.innerText||''),
    token: (()=>{try{const k=Object.keys(localStorage).find(k=>k.includes('core-access'));return !!JSON.parse(localStorage.getItem(k)||'{}').accessToken}catch(e){return false}})()
  })`);
  await shot(NAME + '.png');
  const out = { route: ROUTE, st, apiResp: apiResp.slice(-20), consoleErr: consoleErr.slice(-5) };
  fs.writeFileSync(path.join(OUT, NAME + '.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ href: st.href, title: st.title, tables: st.tables, rows: st.rows, token: st.token, textHead: (st.text||'').replace(/\n+/g, ' | ').slice(0, 500), apiResp: out.apiResp, errs: out.consoleErr }, null, 2).slice(0, 3000));
  ws.close();
})();