// Minimal CDP driver for headless Chrome (no puppeteer). Reuses server ws module.
const http = require('http');
const fs = require('fs');
const path = require('path');
const WS = require('F:/hse-sprint12/worktrees/wp-d-pc/server/node_modules/ws');

const CDP_HOST = '127.0.0.1';
const CDP_PORT = 9340;

function httpGetJson(route) {
  return new Promise((resolve, reject) => {
    http.get({ host: CDP_HOST, port: CDP_PORT, path: route }, (res) => {
      let buf = '';
      res.on('data', (c) => (buf += c));
      res.on('end', () => {
        try { resolve(JSON.parse(buf)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

async function getPageTarget() {
  const targets = await httpGetJson('/json/list');
  const page = targets.find((t) => t.type === 'page');
  if (!page) throw new Error('no page target');
  return page;
}

async function connect() {
  const target = await getPageTarget();
  const ws = new WS(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  let id = 0;
  const pending = new Map();
  const events = [];
  const exceptions = [];
  const consoleLog = [];
  const net = { responses: [], requests: [] };

  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    } else if (msg.method) {
      events.push(msg);
      if (msg.method === 'Runtime.exceptionThrown') {
        exceptions.push(msg.params.exceptionDetails);
      }
      if (msg.method === 'Log.entryAdded') {
        consoleLog.push({ level: msg.params.entry.level, text: msg.params.entry.text, source: msg.params.entry.source });
      }
      if (msg.method === 'Network.responseReceived') {
        net.responses.push({
          url: msg.params.response.url,
          status: msg.params.response.status,
          method: msg.params.type,
          type: msg.params.response.type,
          timestamp: msg.params.response.timestamp,
        });
      }
      if (msg.method === 'Network.requestWillBeSent') {
        net.requests.push({
          url: msg.params.request.url,
          method: msg.params.request.method,
          postData: msg.params.request.postData,
          timestamp: msg.params.request.timestamp,
        });
      }
    }
  });

  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const mid = ++id;
      pending.set(mid, { resolve, reject });
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  }

  await send('DOM.enable');
  await send('Page.enable');
  await send('Network.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Console.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1400, deviceScaleFactor: 1, mobile: false });

  async function navigate(url) {
    await send('Page.navigate', { url });
  }

  async function evaljs(expression, args = [], awaitPromise = true) {
    let expr;
    if (typeof expression === 'function') {
      const argJson = JSON.stringify(args || []);
      expr = `(${expression.toString()})(...${argJson})`;
    } else {
      expr = expression;
    }
    const r = await send('Runtime.evaluate', {
      expression: expr,
      awaitPromise,
      returnByValue: true,
      timeout: 15000,
    });
    if (r.exceptionDetails) {
      throw new Error('eval exception: ' + JSON.stringify(r.exceptionDetails));
    }
    return r.result.value;
  }

  async function screenshot(file) {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  }

  function resetNet() { net.responses = []; net.requests = []; }

  return { send, evaljs, screenshot, navigate, net, events, exceptions, consoleLog, target, ws, resetNet };
}

module.exports = { connect, httpGetJson, CDP_HOST, CDP_PORT };
