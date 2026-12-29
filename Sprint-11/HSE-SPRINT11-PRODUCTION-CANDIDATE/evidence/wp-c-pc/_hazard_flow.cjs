const fs = require('fs');
const http = require('http');
const EVID = 'F:/hse-sprint11/evidence/wp-c-pc';
const h = JSON.parse(fs.readFileSync(EVID + '/login-admin.json', 'utf8'));
const token = (h.data || h).accessToken;

function api(method, path, body) {
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({
      host: '127.0.0.1', port: 15812, path, method,
      headers: {
        Authorization: 'Bearer ' + token,
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
      },
    }, (res) => {
      let b = '';
      res.on('data', (c) => b += c);
      res.on('end', () => resolve({ status: res.statusCode, body: b }));
    });
    req.on('error', (e) => resolve({ status: 0, body: e.message }));
    if (data) req.write(data);
    req.end();
  });
}

(async () => {
  const id = '2';
  const trace = { steps: [] };
  const steps = [
    ['GET', '/api/hazards/' + id, null, 'detail-初始'],
    ['PUT', `/api/hazards/${id}/rectify`, { rectification: '已补装防护栏并设警示标识', rectifyDate: '2026-12-29' }, '整改提交'],
    ['PUT', `/api/hazards/${id}/submit-review`, null, '提交复查'],
    ['PUT', `/api/hazards/${id}/review`, { reviewResult: 'pass', reviewNote: '护栏到位，复查合格', reviewDate: '2026-12-29' }, '复查合格'],
    ['PUT', `/api/hazards/${id}/close`, null, '正式关闭'],
    ['GET', '/api/hazards/' + id, null, '关闭后回显'],
  ];
  for (const [m, p, b, label] of steps) {
    const r = await api(m, p, b);
    let parsed; try { parsed = JSON.parse(r.body); } catch { parsed = { raw: r.body }; }
    trace.steps.push({ label, method: m, path: p, status: r.status, response: parsed });
    console.log(label, m, p, '->', r.status, JSON.stringify(parsed.data ? { id: parsed.data.id, status: parsed.data.status, reviewResult: parsed.data.reviewResult } : parsed.message || parsed.raw).slice(0, 160));
  }
  fs.writeFileSync(EVID + '/hazard-flow.json', JSON.stringify(trace, null, 2));
})();
