#!/usr/bin/env node
'use strict';

/**
 * WP-E (HSE-R05) release 目录、current 切换、PID ledger 与安全门禁核心库。
 * 仅使用 Node 内置模块；跨平台安全实现：
 * - assertSafePort 拒绝 5876 与 <1024 端口；
 * - 仅停止同时满足「在本 baseDir 的 process-ledger.json 中」「PID != 5876 且非 5876 当前监听者」
 *   「OS 进程 CreationDate 与启动时记录一致（防 PID 复用）」「命令行属于本工具 rehearsal-server」的进程；
 * - 绝不按端口反查后杀不明进程；current 只允许指向 <baseDir>/releases/<dir>，绝不对真实目录做递归删除。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { execFileSync } = require('child_process');

const PROD_PORT = 5876;
const MIN_SAFE_PORT = 1024;
const DEFAULT_NODE_MODULES_DIR = 'G:/hse-worktrees/hse-r04-p05-integration-wt/server/node_modules';

function makeError(code, message, extra) {
  const e = new Error(message);
  e.code = code;
  if (extra && typeof extra === 'object') Object.assign(e, extra);
  return e;
}

function assertSafePort(port) {
  const raw = typeof port === 'string' ? port.trim() : port;
  const okType = typeof raw === 'number' || (typeof raw === 'string' && /^\d+$/.test(raw));
  const n = okType ? Number(raw) : NaN;
  if (!okType || !Number.isInteger(n) || n < MIN_SAFE_PORT || n > 65535 || n === PROD_PORT) {
    throw makeError('UNSAFE_PORT', `不安全或非法端口被拒绝 (port=${JSON.stringify(port)})：禁止 5876、禁止 <1024、须为 1024..65535 且非 5876 的整数`);
  }
  return n;
}

function assertSafeDbName(dbName) {
  if (typeof dbName !== 'string' || dbName.trim() !== dbName || !/^test_[A-Za-z0-9_]+$/.test(dbName) || dbName.length <= 5 || dbName.length > 63) {
    throw makeError('UNSAFE_DB_NAME', `数据库名门禁拒绝：必须为 test_ 前缀且仅含字母数字下划线 (收到: ${JSON.stringify(dbName)})`);
  }
  const suffix = dbName.slice(5).toLowerCase();
  if (suffix.startsWith('safety_dashboard') || suffix.startsWith('ningjin_hse') || suffix === 'hse_db' || /^(prod|production)(_|$)/.test(suffix)) {
    throw makeError('UNSAFE_DB_NAME', `数据库名疑似生产库，拒绝: ${dbName}`);
  }
  return dbName;
}

function assertSafeVersion(version) {
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/.test(version) || version.length > 80) {
    throw makeError('INVALID_VERSION', `非法版本号: ${JSON.stringify(version)}（须形如 1.0.0）`);
  }
  return version;
}

function camelCaseKey(k) {
  return k.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
}

/**
 * 统一 CLI 参数解析（不拼 shell，严格数组参数配套使用）。
 * - 布尔参数列表中的 flag 不消费下一个参数（除非写成 --flag=false）；
 * - 数组参数（如 pre-backup-arg）总是消费紧跟的一个 token，即使该 token 以 -- 开头（如 --db）。
 */
function parseArgs(argv, spec = {}) {
  const booleans = new Set((spec.booleans || []).map(camelCaseKey));
  const arrays = new Set((spec.arrays || []).map(camelCaseKey));
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith('--')) {
      (out._ || (out._ = [])).push(tok);
      continue;
    }
    const eq = tok.indexOf('=');
    const rawKey = eq >= 0 ? tok.slice(2, eq) : tok.slice(2);
    const key = camelCaseKey(rawKey);
    if (booleans.has(key)) {
      if (eq >= 0) {
        out[key] = !['false', '0', 'no'].includes(String(tok.slice(eq + 1)).toLowerCase());
      } else if (i + 1 < argv.length && /^(true|false)$/i.test(argv[i + 1])) {
        out[key] = argv[i + 1].toLowerCase() === 'true';
        i += 1;
      } else {
        out[key] = true;
      }
      continue;
    }
    let val;
    if (eq >= 0) {
      val = tok.slice(eq + 1);
    } else {
      if (i + 1 >= argv.length) throw makeError('BAD_CLI_ARGS', `参数 --${rawKey} 缺少值`);
      if (!arrays.has(key) && argv[i + 1].startsWith('--')) {
        throw makeError('BAD_CLI_ARGS', `参数 --${rawKey} 的值不能以 -- 开头（如需传 flag 值请用 --${rawKey}=<value>）`);
      }
      val = argv[++i];
    }
    if (arrays.has(key)) {
      (out[key] || (out[key] = [])).push(val);
    } else {
      out[key] = val;
    }
  }
  return out;
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function writeJsonAtomic(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', { encoding: 'utf8' });
  fs.renameSync(tmp, filePath);
}

/** 仅删除链接本身，绝不沿 junction/symlink 递归删除目标目录内容 */
function safeRemoveTree(targetPath) {
  let st;
  try {
    st = fs.lstatSync(targetPath);
  } catch (e) {
    if (e && e.code === 'ENOENT') return;
    throw e;
  }
  if (st.isSymbolicLink() || !st.isDirectory()) {
    fs.unlinkSync(targetPath);
    return;
  }
  for (const name of fs.readdirSync(targetPath)) {
    safeRemoveTree(path.join(targetPath, name));
  }
  fs.rmdirSync(targetPath);
}

function createDirLink(targetAbs, linkPath) {
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  fs.symlinkSync(path.resolve(targetAbs), linkPath, type);
}

function httpRequestJson({ url, method = 'GET', headers = {}, body, timeoutMs = 3000 }) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(url);
    } catch (e) {
      reject(makeError('BAD_URL', `非法 URL: ${url}`));
      return;
    }
    const lib = u.protocol === 'https:' ? https : http;
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const hdrs = { Connection: 'close', ...headers };
    if (payload && !hdrs['Content-Type'] && !hdrs['content-type']) hdrs['Content-Type'] = 'application/json';
    if (payload) hdrs['Content-Length'] = payload.length;
    const req = lib.request({
      agent: false, // 不复用 keep-alive 池连接，避免版本切换后复用旧进程已关闭的 socket 导致 ECONNRESET
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search,
      method,
      headers: hdrs,
      timeout: timeoutMs,
    }, (res) => {
      const chunks = [];
      let total = 0;
      res.on('data', (c) => {
        total += c.length;
        if (total <= 4 * 1024 * 1024) chunks.push(c);
      });
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (_) { /* non-json */ }
        resolve({ statusCode: res.statusCode || 0, headers: res.headers, text, json });
      });
    });
    req.on('response', (res) => {
      res.on('error', (err) => reject(err));
      res.on('aborted', () => reject(makeError('HTTP_RESPONSE_ABORTED', 'HTTP 响应中途被对端中断')));
    });
    req.on('timeout', () => req.destroy(makeError('HTTP_TIMEOUT', `HTTP 请求超时: ${method} ${u.pathname}`)));
    req.on('error', (err) => reject(err));
    if (payload) req.write(payload);
    req.end();
  });
}

/** 只读查询端口 LISTEN PID（仅用于占用检查与验证 5876 未受影响，绝不据此杀进程） */
function getListeningPids(port) {
  const p = Number(port);
  if (!Number.isInteger(p) || p < 1 || p > 65535) throw makeError('BAD_PORT', `非法端口号: ${port}`);
  if (process.platform === 'win32') {
    const out = execFileSync('netstat', ['-ano', '-p', 'tcp'], {
      encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024,
    });
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 5 || parts[0].toUpperCase() !== 'TCP' || parts[3].toUpperCase() !== 'LISTENING') continue;
      const local = parts[1];
      const idx = local.lastIndexOf(':');
      if (idx < 0) continue;
      if (Number(local.slice(idx + 1)) === p) {
        const pid = Number(parts[4]);
        if (Number.isInteger(pid) && pid > 0) pids.add(pid);
      }
    }
    return [...pids].sort((a, b) => a - b);
  }
  try {
    const out = execFileSync('sh', ['-c', `command -v lsof >/dev/null 2>&1 && lsof -nP -iTCP:${p} -sTCP:LISTEN -t || true`], {
      encoding: 'utf8', timeout: 10000,
    });
    return [...new Set(out.split(/\s+/).filter(Boolean).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  } catch (_) {
    return [];
  }
}

/** 只读查询进程启动时间 CreationDate 与 CommandLine（用于防 PID 复用校验） */
function queryProcessInfo(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return null;
  if (process.platform === 'win32') {
    const ps = `$p = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + ${n}); ` +
      'if ($p) { [pscustomobject]@{ ProcessId = [int]$p.ProcessId; ' +
      'CreationDate = $(if ($p.CreationDate) { $p.CreationDate.ToUniversalTime().ToString(' + "'o'" + ') } else { ' + "''" + ' }); ' +
      "CommandLine = [string]$p.CommandLine } | ConvertTo-Json -Compress }";
    try {
      const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
        encoding: 'utf8', windowsHide: true, timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
      if (!out) return null;
      const parsed = JSON.parse(out);
      if (!parsed || Number(parsed.ProcessId) !== n) return null;
      return { pid: n, creationDate: parsed.CreationDate || '', commandLine: parsed.CommandLine || '' };
    } catch (_) {
      return null;
    }
  }
  try {
    process.kill(n, 0);
    const stat = fs.readFileSync(`/proc/${n}/stat`, 'utf8');
    const rparen = stat.lastIndexOf(')');
    const fields = stat.slice(rparen + 2).split(' ');
    const startTicks = fields[19] || '';
    const commandLine = fs.readFileSync(`/proc/${n}/cmdline`, 'utf8').replace(/\0/g, ' ').trim();
    return { pid: n, creationDate: startTicks, commandLine };
  } catch (_) {
    return null;
  }
}

function ledgerFilePath(baseDir) {
  return path.join(path.resolve(baseDir), 'process-ledger.json');
}

function readLedger(baseDir) {
  const f = ledgerFilePath(baseDir);
  if (!fs.existsSync(f)) return { version: 1, processes: [] };
  const data = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (!data || !Array.isArray(data.processes)) {
    throw makeError('CORRUPT_LEDGER', `PID ledger 格式损坏，拒绝覆盖: ${f}`);
  }
  return data;
}

function addLedgerProcess(baseDir, entry) {
  const ledger = readLedger(baseDir);
  const rec = {
    recordId: `${entry.pid}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    ...entry,
    pid: Number(entry.pid),
    port: Number(entry.port),
    status: 'running',
    startedAt: new Date().toISOString(),
  };
  ledger.processes.push(rec);
  writeJsonAtomic(ledgerFilePath(baseDir), ledger);
  return rec;
}

function updateLedgerProcess(baseDir, recordId, patch) {
  const ledger = readLedger(baseDir);
  const rec = ledger.processes.find((r) => r.recordId === recordId);
  if (rec) {
    Object.assign(rec, patch);
    writeJsonAtomic(ledgerFilePath(baseDir), ledger);
  }
  return rec || null;
}

/**
 * 核验 ledger 记录对应的 OS 进程是否仍是当时启动的那个进程。
 */
function verifyLedgerProcessIdentity(entry) {
  if (!entry || !Number.isInteger(Number(entry.pid))) {
    return { alive: false, matches: false, reason: 'INVALID_LEDGER_ENTRY' };
  }
  const pid = Number(entry.pid);
  if (pid === PROD_PORT || Number(entry.port) === PROD_PORT) {
    return { alive: true, matches: false, reason: 'REFUSED_PROD_PORT_PID' };
  }
  try {
    assertSafePort(entry.port);
  } catch (e) {
    return { alive: true, matches: false, reason: 'REFUSED_UNSAFE_PORT' };
  }
  let pidsOn5876;
  try {
    pidsOn5876 = getListeningPids(PROD_PORT);
  } catch (_) {
    pidsOn5876 = [];
  }
  if (pidsOn5876.includes(pid)) {
    return { alive: true, matches: false, reason: 'REFUSED_PID_IS_5876_LISTENER' };
  }
  const info = queryProcessInfo(pid);
  if (!info) return { alive: false, matches: false, reason: 'PROCESS_NOT_FOUND' };
  if (entry.creationDate && info.creationDate && String(entry.creationDate) !== String(info.creationDate)) {
    return { alive: true, matches: false, reason: 'PID_REUSED_CREATION_MISMATCH', info };
  }
  const cmd = String(info.commandLine || '').replace(/\//g, '\\');
  if (!/rehearsal-server\.cjs/i.test(cmd)) {
    return { alive: true, matches: false, reason: 'COMMAND_LINE_NOT_REHEARSAL_SERVER', info };
  }
  const portRe = new RegExp(`(?:^|\\s)"?--port"?\\s+"?${Number(entry.port)}(?:\\s|"|$)`);
  if (!portRe.test(cmd) && !cmd.includes(`--port=${Number(entry.port)}`)) {
    return { alive: true, matches: false, reason: 'COMMAND_LINE_PORT_MISMATCH', info };
  }
  return { alive: true, matches: true, info };
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * 停止 ledger 中记录的进程：
 * 1. 必须能在磁盘 ledger 中按 recordId+pid+port 找到该记录；
 * 2. 必须通过 verifyLedgerProcessIdentity（非 5876、非 5876 监听者、CreationDate 匹配、命令行为 rehearsal-server）；
 * 3. 先尝试优雅退出（Windows loopback shutdown token / POSIX 进程组 SIGTERM），超时后复核身份再强制停止子进程树。
 */
async function stopLedgerProcess(baseDir, entryOrRecordId, opts = {}) {
  const graceMs = opts.graceMs || 4000;
  const diskLedger = readLedger(baseDir);
  const recordId = typeof entryOrRecordId === 'object' && entryOrRecordId ? entryOrRecordId.recordId : entryOrRecordId;
  const onDisk = diskLedger.processes.find((r) => r.recordId === recordId);
  if (!onDisk) {
    throw makeError('LEDGER_RECORD_MISSING', '拒绝停止：目标记录不在本 baseDir 的 PID ledger 中');
  }
  if (Number(onDisk.pid) === PROD_PORT || Number(onDisk.port) === PROD_PORT) {
    throw makeError('REFUSED_PROD_STOP', '拒绝停止：记录涉及生产端口/PID 5876');
  }
  const idCheck = verifyLedgerProcessIdentity(onDisk);
  if (!idCheck.alive) {
    updateLedgerProcess(baseDir, onDisk.recordId, { status: 'exited', verifiedAt: new Date().toISOString() });
    return { recordId: onDisk.recordId, pid: onDisk.pid, stopped: false, alreadyExited: true };
  }
  if (!idCheck.matches) {
    return { recordId: onDisk.recordId, pid: onDisk.pid, stopped: false, refused: true, reason: idCheck.reason };
  }

  let method = 'graceful';
  const started = Date.now();
  if (process.platform === 'win32') {
    const portPids = getListeningPids(onDisk.port);
    if (portPids.includes(onDisk.pid) && onDisk.shutdownToken) {
      try {
        await httpRequestJson({
          url: `http://127.0.0.1:${onDisk.port}/__rehearsal/shutdown`,
          method: 'POST',
          headers: { 'x-shutdown-token': onDisk.shutdownToken },
          body: { recordId: onDisk.recordId },
          timeoutMs: 2000,
        });
      } catch (_) { /* shutdown may close socket before response ends */ }
    }
  } else {
    try { process.kill(-onDisk.pid, 'SIGTERM'); } catch (_) { /* already gone */ }
  }

  while (Date.now() - started < graceMs) {
    await sleep(200);
    const still = verifyLedgerProcessIdentity(onDisk);
    if (!still.alive || !still.matches) {
      updateLedgerProcess(baseDir, onDisk.recordId, {
        status: !still.alive ? 'stopped' : 'exited',
        stoppedAt: new Date().toISOString(),
        stopMethod: method,
      });
      return { recordId: onDisk.recordId, pid: onDisk.pid, stopped: true, method };
    }
  }

  // 优雅等待超时：再次复核身份后强制停止
  const recheck = verifyLedgerProcessIdentity(onDisk);
  if (!recheck.alive) {
    updateLedgerProcess(baseDir, onDisk.recordId, { status: 'stopped', stoppedAt: new Date().toISOString() });
    return { recordId: onDisk.recordId, pid: onDisk.pid, stopped: true, method };
  }
  if (!recheck.matches) {
    return { recordId: onDisk.recordId, pid: onDisk.pid, stopped: false, refused: true, reason: recheck.reason };
  }
  method = process.platform === 'win32' ? 'taskkill-tree-after-verify' : 'group-sigkill-after-verify';
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/PID', String(onDisk.pid), '/T', '/F'], {
        stdio: 'ignore', windowsHide: true, timeout: 10000,
      });
    } catch (_) { /* 进程可能刚好退出 */ }
  } else {
    try { process.kill(-onDisk.pid, 'SIGKILL'); } catch (_) { /* already gone */ }
  }
  const killDeadline = Date.now() + 5000;
  while (Date.now() < killDeadline) {
    await sleep(150);
    const still = queryProcessInfo(onDisk.pid);
    if (!still || (onDisk.creationDate && String(still.creationDate) !== String(onDisk.creationDate))) break;
  }
  updateLedgerProcess(baseDir, onDisk.recordId, {
    status: 'stopped', stoppedAt: new Date().toISOString(), stopMethod: method,
  });
  return { recordId: onDisk.recordId, pid: onDisk.pid, stopped: true, method };
}

function releasesDir(baseDir) {
  return path.join(path.resolve(baseDir), 'releases');
}

function getCurrentReleaseDir(baseDir) {
  const linkPath = path.join(path.resolve(baseDir), 'current');
  if (!fs.existsSync(linkPath)) return null;
  const st = fs.lstatSync(linkPath);
  if (!st.isSymbolicLink()) return null;
  return fs.realpathSync(linkPath);
}

function switchCurrent(baseDir, releaseDir) {
  const absBase = path.resolve(baseDir);
  const absRelease = path.resolve(releaseDir);
  const relsRoot = releasesDir(absBase);
  if (path.dirname(absRelease) !== relsRoot) {
    throw makeError('RELEASE_OUTSIDE_RELEASES_DIR', `release 目录必须是 <baseDir>/releases 的直接子目录: ${absRelease}`);
  }
  if (!fs.existsSync(absRelease) || !fs.statSync(absRelease).isDirectory()) {
    throw makeError('RELEASE_NOT_FOUND', `release 目录不存在: ${absRelease}`);
  }
  if (!fs.existsSync(path.join(absRelease, 'release-manifest.json'))) {
    throw makeError('RELEASE_MANIFEST_MISSING', `release-manifest.json 不存在: ${absRelease}`);
  }
  fs.mkdirSync(absBase, { recursive: true });
  const linkPath = path.join(absBase, 'current');
  let hadOld = false;
  if (fs.existsSync(linkPath)) {
    const st = fs.lstatSync(linkPath);
    if (!st.isSymbolicLink()) {
      throw makeError('CURRENT_NOT_LINK', `current 已存在但不是符号链接/junction，拒绝删除: ${linkPath}`);
    }
    hadOld = true;
  }
  const tmpLink = path.join(absBase, `.current-tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
  createDirLink(absRelease, tmpLink);
  try {
    if (process.platform !== 'win32') {
      fs.renameSync(tmpLink, linkPath);
    } else {
      if (hadOld) fs.unlinkSync(linkPath);
      fs.renameSync(tmpLink, linkPath);
    }
  } catch (err) {
    try { if (fs.existsSync(tmpLink)) fs.unlinkSync(tmpLink); } catch (_) { /* ignore */ }
    if (process.platform === 'win32' && hadOld && !fs.existsSync(linkPath)) {
      try { createDirLink(absRelease, linkPath); } catch (_) { /* best effort */ }
    }
    throw err;
  }
  return absRelease;
}

function readState(baseDir) {
  const f = path.join(path.resolve(baseDir), 'state.json');
  if (!fs.existsSync(f)) return {};
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

function writeState(baseDir, patch) {
  const next = { ...readState(baseDir), ...patch, updatedAt: new Date().toISOString() };
  writeJsonAtomic(path.join(path.resolve(baseDir), 'state.json'), next);
  return next;
}

function appendHistory(baseDir, entry) {
  const f = path.join(path.resolve(baseDir), 'deploy-history.jsonl');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.appendFileSync(f, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n', 'utf8');
}

function ensureBaseDirs(baseDir) {
  const abs = path.resolve(baseDir);
  for (const sub of ['releases', path.join('shared', 'uploads'), 'backups', 'logs', path.join('state')]) {
    fs.mkdirSync(path.join(abs, sub), { recursive: true });
  }
  return abs;
}

/** 每个演练 baseDir 固定一对测试 JWT 密钥（仅存 Temp state 目录，不输出日志） */
function getOrCreateRehearsalJwtSecrets(baseDir) {
  const f = path.join(path.resolve(baseDir), 'state', 'rehearsal-secrets.json');
  if (fs.existsSync(f)) {
    const obj = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (obj.jwtSecret && obj.jwtRefreshSecret) return obj;
  }
  const secrets = {
    jwtSecret: crypto.randomBytes(48).toString('hex'),
    jwtRefreshSecret: crypto.randomBytes(48).toString('hex'),
    createdAt: new Date().toISOString(),
  };
  writeJsonAtomic(f, secrets);
  try { fs.chmodSync(f, 0o600); } catch (_) { /* windows */ }
  return secrets;
}

function loadPg(extraPaths = []) {
  const paths = [
    ...extraPaths.filter(Boolean),
    path.resolve(__dirname, '..', '..', 'server'),
    path.dirname(path.dirname(DEFAULT_NODE_MODULES_DIR)),
  ];
  return require(require.resolve('pg', { paths }));
}

function sameFsPath(a, b) {
  if (!a || !b) return false;
  const norm = (p) => {
    const s = path.resolve(String(p)).replace(/^\\\\\?\\/, '');
    return process.platform === 'win32' ? s.toLowerCase() : s;
  };
  return norm(a) === norm(b);
}

function redactText(text, secrets = []) {
  let s = String(text || '');
  for (const sec of secrets) {
    if (sec && String(sec).length >= 3) s = s.split(String(sec)).join('***REDACTED***');
  }
  s = s.replace(/(postgres(?:ql)?:\/\/[^:\s/@]+:)([^@\s]+)(@)/gi, '$1***$3');
  return s;
}

module.exports = {
  PROD_PORT,
  MIN_SAFE_PORT,
  DEFAULT_NODE_MODULES_DIR,
  makeError,
  assertSafePort,
  assertSafeDbName,
  assertSafeVersion,
  parseArgs,
  sha256Buffer,
  sha256File,
  writeJsonAtomic,
  safeRemoveTree,
  createDirLink,
  httpRequestJson,
  getListeningPids,
  queryProcessInfo,
  ledgerFilePath,
  readLedger,
  addLedgerProcess,
  updateLedgerProcess,
  verifyLedgerProcessIdentity,
  stopLedgerProcess,
  releasesDir,
  getCurrentReleaseDir,
  switchCurrent,
  readState,
  writeState,
  appendHistory,
  ensureBaseDirs,
  getOrCreateRehearsalJwtSecrets,
  loadPg,
  redactText,
  sameFsPath,
  sleep,
};
