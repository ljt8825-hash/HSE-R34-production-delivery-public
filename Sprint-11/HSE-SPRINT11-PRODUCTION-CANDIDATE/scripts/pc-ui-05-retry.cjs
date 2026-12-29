/* Install XHR/fetch capture hooks in page, click every "重试" button, dump captured requests */
const http = require('http');
const CDP_PORT = 9333;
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
  let id = 0; const pending = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data.toString());
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, (msg) => msg.error ? reject(new Error(method + ': ' + JSON.stringify(msg.error))) : resolve(msg.result));
    ws.send(JSON.stringify({ id: mid, method, params }));
    setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); reject(new Error('timeout ' + method)); } }, 60000);
  });
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) return { __err: JSON.stringify(r.exceptionDetails).slice(0, 300) };
    return r.result.value;
  };
  await send('Runtime.enable');
  const install = `(() => {
    if (window.__capInstalled) return 'already';
    window.__cap = [];
    const OrigXHR = window.XMLHttpRequest;
    const origOpen = OrigXHR.prototype.open, origSend = OrigXHR.prototype.send, origSet = OrigXHR.prototype.setRequestHeader;
    OrigXHR.prototype.open = function (m, u) { this.__m = m; this.__u = u; this.__h = {}; return origOpen.apply(this, arguments); };
    OrigXHR.prototype.setRequestHeader = function (k, v) { this.__h[k] = v; return origSet.apply(this, arguments); };
    OrigXHR.prototype.send = function (body) {
      const rec = { via: 'xhr', m: this.__m, u: String(this.__u), body: body ? String(body).slice(0, 300) : null, auth: !!(this.__h && (this.__h.Authorization || this.__h.authorization)) };
      window.__cap.push(rec);
      this.addEventListener('loadend', () => { rec.status = this.status; rec.err = this.status === 0 ? 'status0(network/cors/abort)' : null; });
      return origSend.apply(this, arguments);
    };
    const origFetch = window.fetch;
    window.fetch = function (input, init) { const rec = { via: 'fetch', u: String(input && input.url || input), init: init ? Object.keys(init) : null }; window.__cap.push(rec); return origFetch.apply(this, arguments).then(r => { rec.status = r.status; return r; }).catch(e => { rec.errMsg = String(e); throw e; }); };
    window.addEventListener('error', e => window.__cap.push({ via: 'window.onerror', msg: String(e.message), src: e.filename + ':' + e.lineno }), true);
    window.addEventListener('unhandledrejection', e => window.__cap.push({ via: 'unhandledrejection', msg: String(e.reason && (e.reason.stack || e.reason.message || e.reason)).slice(0, 500) }));
    window.__capInstalled = true; return 'installed';
  })()`;
  console.log('install:', await evaluate(install));
  const clicked = await evaluate(`(() => { const bs=[...document.querySelectorAll('button, a, span, div')].filter(b=>b.textContent.trim()==='重试' && (b.tagName==='BUTTON'||b.getAttribute('role')==='button')); const seen=new Set(); let n=0; for(const b of bs){ if(seen.has(b)) continue; seen.add(b); b.click(); n++; } return n; })()`);
  console.log('clicked retry:', clicked);
  await sleep(6000);
  const cap = await evaluate(`JSON.stringify({cap: window.__cap.slice(-30), text: document.body.innerText.slice(0, 600)})`);
  console.log(cap);
  ws.close();
})();