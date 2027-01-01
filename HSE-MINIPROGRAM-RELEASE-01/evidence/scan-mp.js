const fs = require('fs');
const path = require('path');
const root = process.argv[2];
function walk(d, out = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!['node_modules', '.git', 'dist', 'build'].includes(e.name)) walk(p, out); } else out.push(p);
  }
  return out;
}
const mp = path.join(root, 'miniprogram', 'miniprogram');
const files = walk(mp);
const endpoints = new Map();
function add(ep, src, method) {
  const key = (method || 'ANY') + ' ' + ep;
  if (!endpoints.has(key)) endpoints.set(key, { method: method || 'ANY', endpoint: ep, sources: [] });
  if (!endpoints.get(key).sources.includes(src)) endpoints.get(key).sources.push(src);
}
for (const f of files) {
  if (!/\.(ts|js|wxml)$/.test(f)) continue;
  const s = fs.readFileSync(f, 'utf8');
  const rel = path.relative(mp, f).replace(/\\/g, '/');
  for (const m of s.matchAll(/['"`](\/api\/[A-Za-z0-9_\-/:${}.?=&]+)['"`]/g)) add(m[1], rel);
  for (const m of s.matchAll(/mobileApi(Get|Post)(?:<[^>]*>)?\(\s*['"`](\/api\/[^'"`]+)['"`]/g)) add(m[2], rel, m[1] === 'Get' ? 'GET' : 'POST');
}
const suspicious = [];
const pats = [
  [/wx\.request\s*\(/g, 'wx.request direct'],
  [/feishu|open\.feishu|bitable/gi, 'feishu reference'],
  [/api\.weixin\.qq\.com|wx\.login|wx\.uploadFile/g, 'wechat sdk'],
  [/touristappid|wx[0-9a-f]{16}/gi, 'potential appid literal'],
  [/secret|appsecret/gi, 'secret keyword'],
  [/\/api\/mobile\/(?!v1)/g, 'legacy mobile path'],
  [/https?:\/\/(?!127\.0\.0\.1|localhost)[^\s'"`)]+/g, 'external url']
];
for (const f of files) {
  if (!/\.(ts|js|json|wxml)$/.test(f)) continue;
  const s = fs.readFileSync(f, 'utf8');
  const rel = path.relative(mp, f).replace(/\\/g, '/');
  for (const [re, label] of pats) {
    for (const m of s.matchAll(re)) suspicious.push({ file: rel, line: s.slice(0, m.index).split('\n').length, type: label, excerpt: m[0].slice(0, 160) });
  }
}
const out = { scannedAt: new Date().toISOString(), miniprogramFiles: files.length, endpoints: [...endpoints.values()].sort((a, b) => a.endpoint.localeCompare(b.endpoint)), suspicious };
fs.writeFileSync(process.argv[3], JSON.stringify(out, null, 2));
console.log('files', files.length, 'endpoints', out.endpoints.length, 'suspicious', suspicious.length);
