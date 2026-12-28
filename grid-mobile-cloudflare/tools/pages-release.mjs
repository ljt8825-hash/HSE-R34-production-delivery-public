#!/usr/bin/env node
/**
 * tools/pages-release.mjs —— Pages 原子发布准备（NEW-H-03）。
 *
 * 目标：
 *   1) 所有构建/同步都发生在 root 下的独立临时目录 `.pages_stage-*`，绝不先改正式 _pages_deploy；
 *   2) 在临时目录完成完整性检查、版本一致性检查、predeploy-guard.mjs（全部通过才继续）；
 *   3) 守卫失败/复制异常：删除临时目录，正式 _pages_deploy 保持原样；
 *   4) 原子切换：先 rename 原 _pages_deploy → _pages_deploy.bak-*，再 rename 临时目录 → _pages_deploy；
 *      第二步失败自动恢复备份；进程在两次 rename 之间中断时，下次运行 recoverInterruptedRelease() 先恢复；
 *   5) 重复执行：每次构建全新临时目录并整体切换，结果一致；上次残留备份自动清理；
 *   6) 本脚本只做本地目录发布准备，不执行 wrangler / 线上部署。
 *
 * 用法：
 *   node tools/pages-release.mjs [--root <dir>] [--guard <file>]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const DEFAULT_ROOT = path.resolve(path.dirname(__filename), '..');
const DEPLOY_ONLY = ['wrangler.toml', '_headers'];
export const RELEASE_LOCK_FILE = '.pages-release.lock';
export const RELEASE_LOCK_AUDIT_FILE = '.pages-release.lock.audit.jsonl';

function releaseLockError(reason, state = null) {
  const err = new Error('PAGES_RELEASE_LOCKED: 另一个 Pages 发布准备正在执行（' + reason + '）');
  err.code = 'PAGES_RELEASE_LOCKED';
  err.reason = reason;
  if (state) err.lock = state;
  return err;
}

function appendLockAudit(root, entry, appendFileImpl = fs.appendFileSync) {
  try {
    appendFileImpl(path.join(root, RELEASE_LOCK_AUDIT_FILE), JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n');
  } catch { /* 审计写失败不阻断安全动作，但回收必须已先落盘 */ }
}

/** 进程启动标记：Linux 用 /proc/<pid>/stat starttime 作为附加元数据；Windows 暂不采集（返回 null），不影响 pid+token+主机校验。 */
export function getProcessStartMarker(pid) {
  try {
    if (process.platform === 'linux') {
      const raw = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      const close = raw.lastIndexOf(')');
      if (close < 0) return null;
      const fields = raw.slice(close + 2).trim().split(/\s+/); // state 为 field 3 → starttime(field 22) 下标 19
      return fields[19] || null;
    }
  } catch { /* ignore */ }
  return null;
}

export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return true; // 非法 pid 不视为“进程不存在”，fail-closed
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    if (e && e.code === 'ESRCH') return false;
    return true; // EPERM 等：进程存在但无权探测 → 按仍存在处理
  }
}

function parseLockInfo(raw) {
  try {
    const o = JSON.parse(raw);
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    if (o.version !== 1) return null;
    if (!Number.isInteger(o.pid) || o.pid <= 0) return null;
    if (typeof o.token !== 'string' || o.token.length < 8) return null;
    if (typeof o.createdAt !== 'string' || !Number.isFinite(Date.parse(o.createdAt))) return null;
    if (typeof o.hostname !== 'string' || !o.hostname.trim()) return null;
    if (typeof o.platform !== 'string' || !o.platform.trim()) return null;
    return o;
  } catch { return null; }
}

/**
 * 检查发布锁状态（只读，不删锁）：
 *   missing / invalid / remote / environment_mismatch / active / stale
 * 只有 stale（元数据有效、同主机同平台、pid 确认不存在）才允许进入安全回收。
 */
export function inspectReleaseLock(lockPath, opts = {}) {
  let raw;
  try { raw = fs.readFileSync(lockPath, 'utf8'); } catch (e) {
    if (e && e.code === 'ENOENT') return { status: 'missing' };
    return { status: 'invalid', reason: 'lock_unreadable' };
  }
  const info = parseLockInfo(raw);
  if (!info) return { status: 'invalid', reason: 'lock_info_corrupt' };
  if (info.hostname !== (opts.hostname || os.hostname())) return { status: 'remote', info, reason: 'lock_host_mismatch' };
  if (info.platform !== (opts.platform || process.platform)) return { status: 'environment_mismatch', info, reason: 'lock_platform_mismatch' };
  const alive = typeof opts.isProcessAlive === 'function' ? opts.isProcessAlive(info.pid) : isProcessAlive(info.pid);
  if (alive) return { status: 'active', info, reason: 'lock_process_alive' };
  return { status: 'stale', info, reason: 'lock_process_not_found' };
}

/**
 * 获取发布锁（原子创建 wx）。若存在陈旧锁：仅当 inspectReleaseLock 判定 stale 时，
 * 通过 rename 隔离 → 校验 token → 记录审计日志 → 删除隔离文件 → 重新 wx 争抢；
 * 任何归属不明/信息损坏/跨主机/跨平台/进程仍存活/隔离时内容已变化 → fail-closed（抛 PAGES_RELEASE_LOCKED，不删锁）。
 */
export function acquireReleaseLock(root, opts = {}) {
  const lock = path.join(root, RELEASE_LOCK_FILE);
  const token = crypto.randomBytes(16).toString('hex');
  const meta = {
    version: 1,
    pid: process.pid,
    token,
    createdAt: new Date().toISOString(),
    hostname: os.hostname(),
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    cwd: process.cwd(),
    script: 'tools/pages-release.mjs',
    processStart: getProcessStartMarker(process.pid),
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    let fd = null;
    try {
      fd = fs.openSync(lock, 'wx');
      fs.writeFileSync(fd, JSON.stringify(meta, null, 2) + '\n');
      try { fs.fsyncSync(fd); } catch { /* ignore */ }
      fs.closeSync(fd); fd = null;
      return { lockPath: lock, token, meta };
    } catch (e) {
      if (fd !== null) { try { fs.closeSync(fd); } catch { /* ignore */ } }
      if (!e || e.code !== 'EEXIST') throw e;
    }
    const state = inspectReleaseLock(lock, opts);
    if (state.status !== 'stale') throw releaseLockError(state.reason || state.status, state);
    // 原子搬离旧锁，再校验搬离的确实是刚才检查的那把陈旧锁
    const quarantine = `${lock}.reclaim-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    try { fs.renameSync(lock, quarantine); } catch { throw releaseLockError('lock_reclaim_race'); }
    let movedRaw = '';
    try { movedRaw = fs.readFileSync(quarantine, 'utf8'); } catch { /* ignore */ }
    const moved = parseLockInfo(movedRaw);
    if (!moved || moved.token !== state.info.token) {
      // 隔离到的是另一把锁（可能是刚被其他进程替换的新锁）→ 原样放回，绝不误删
      try { if (!exists(lock)) fs.renameSync(quarantine, lock); } catch { /* ignore */ }
      throw releaseLockError('lock_changed_during_reclaim');
    }
    appendLockAudit(root, {
      evt: 'stale_lock_reclaimed',
      lockPid: moved.pid,
      lockToken: moved.token,
      lockCreatedAt: moved.createdAt,
      lockHostname: moved.hostname,
      lockPlatform: moved.platform,
      reclaimerPid: process.pid,
      reason: 'lock_process_not_found',
    }, opts.appendFileImpl);
    rmrf(quarantine);
  }
  throw releaseLockError('lock_contended_after_reclaim');
}

/** 只释放自己持有的锁：锁内容 token 不匹配（已被其他进程替换）时保留对方锁，并记审计。 */
export function releaseReleaseLock(root, held, opts = {}) {
  if (!held || !held.lockPath || !held.token) return false;
  let raw;
  try { raw = fs.readFileSync(held.lockPath, 'utf8'); } catch (e) {
    if (e && e.code === 'ENOENT') return false;
    return false;
  }
  const info = parseLockInfo(raw);
  if (!info || info.token !== held.token) {
    appendLockAudit(root, { evt: 'release_skipped_lock_not_owned', ownToken: held.token, foundToken: info ? info.token : null, lockPath: path.basename(held.lockPath), pid: process.pid }, opts.appendFileImpl);
    return false;
  }
  try { fs.unlinkSync(held.lockPath); return true; } catch { return false; }
}

function argValue(argv, flag) {
  const i = argv.indexOf(flag);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : null;
}
function exists(p) { return fs.existsSync(p); }
function rmrf(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* ignore */ } }
function copyDir(src, dst, copyFileImpl = fs.copyFileSync) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name); const d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d, copyFileImpl);
    else if (e.isFile()) copyFileImpl(s, d);
  }
}

/** 上次切换在两次 rename 之间被中断：优先用最新备份恢复正式目录；已切换成功留下的旧备份则清理。 */
export function recoverInterruptedRelease(root) {
  const deploy = path.join(root, '_pages_deploy');
  const backups = fs.readdirSync(root)
    .filter((n) => n.startsWith('_pages_deploy.bak-'))
    .sort();
  let restored = null;
  if (!exists(deploy) && backups.length) {
    const latest = path.join(root, backups[backups.length - 1]);
    fs.renameSync(latest, deploy);
    restored = latest;
    backups.pop();
  }
  if (exists(deploy)) {
    for (const b of backups) rmrf(path.join(root, b));
  }
  return { restored, remainingBackups: backups };
}

/**
 * 原子切换。renameSync 可注入用于测试中断/失败；失败时恢复原 _pages_deploy。
 * @returns {{ok:boolean, backup:string|null}}
 */
export function atomicSwitch({ root, stageDir, renameSync = fs.renameSync, cleanup = true }) {
  const deploy = path.join(root, '_pages_deploy');
  const backup = path.join(root, `_pages_deploy.bak-${Date.now()}-${process.pid}-${crypto.randomBytes(3).toString('hex')}`);
  let movedOld = false; let movedNew = false;
  try {
    if (exists(deploy)) { renameSync(deploy, backup); movedOld = true; }
    renameSync(stageDir, deploy); movedNew = true;
  } catch (err) {
    let restored = false;
    if (movedOld && !movedNew && !exists(deploy) && exists(backup)) {
      try { renameSync(backup, deploy); restored = true; } catch (e2) { err.recoveryError = e2; }
    }
    err.movedOld = movedOld; err.movedNew = movedNew; err.restored = restored;
    throw err;
  }
  if (movedNew && cleanup) {
    try { rmrf(backup); } catch { /* 旧备份留给下次 recover 清理 */ }
  }
  return { ok: true, backup: movedOld ? backup : null };
}

/** 构建临时目录：frontend 全量 + pages/functions 全量 + 部署专属文件（wrangler.toml/_headers）。 */
export function buildStage({ root, stageDir, frontendDir, pagesFunctionsDir, sourceDeployDir, copyFileImpl = fs.copyFileSync }) {
  fs.mkdirSync(stageDir, { recursive: false });
  copyDir(frontendDir, stageDir, copyFileImpl); // 覆盖全部静态文件（含 hse-session.js）
  const stageFunctions = path.join(stageDir, 'functions');
  rmrf(stageFunctions);
  copyDir(pagesFunctionsDir, stageFunctions, copyFileImpl); // 完整 API Function（含 hse-api/[[route]].js）
  for (const name of DEPLOY_ONLY) {
    const s = path.join(sourceDeployDir, name);
    if (exists(s) && fs.statSync(s).isFile()) copyFileImpl(s, path.join(stageDir, name));
  }
  // 构建后立即做最低完整性预检（守卫会再完整校验一次）
  const mustHave = ['hse-session.js', 'app.js', 'check.html', path.join('functions', 'hse-api', '[[route]].js')];
  const missing = mustHave.filter((rel) => !exists(path.join(stageDir, rel)));
  if (missing.length) {
    const err = new Error('STAGE_INCOMPLETE: ' + missing.join(','));
    err.code = 'STAGE_INCOMPLETE'; err.missing = missing; throw err;
  }
  return stageDir;
}

/** 运行预部署守卫（针对临时目录，不触碰正式 _pages_deploy）。 */
export function runGuard({ root, guardPath, frontendDir, stageDir, pagesFunctionsDir, spawnSyncImpl = spawnSync }) {
  const res = spawnSyncImpl(process.execPath, [guardPath, '--root', root, '--frontend', frontendDir, '--deploy', stageDir, '--pages-functions', pagesFunctionsDir], { encoding: 'utf8' });
  return { status: res.status, stdout: res.stdout || '', stderr: res.stderr || '' };
}

/**
 * 完整发布准备：加锁 → 恢复上次中断 → 临时目录构建 → 守卫（全通过）→ 原子切换。
 * 任一步失败都不会改动正式 _pages_deploy。
 */
export function runPagesRelease(options = {}) {
  const root = path.resolve(options.root || DEFAULT_ROOT);
  const frontendDir = path.resolve(options.frontendDir || path.join(root, 'frontend'));
  const pagesFunctionsDir = path.resolve(options.pagesFunctionsDir || path.join(root, 'pages', 'functions'));
  const deployDir = path.join(root, '_pages_deploy');
  const guardPath = path.resolve(options.guardPath || path.join(root, 'tools', 'predeploy-guard.mjs'));
  const copyFileImpl = options.copyFileImpl || fs.copyFileSync;
  const spawnSyncImpl = options.spawnSyncImpl || spawnSync;
  // HSE-R08 WP-M2（NEW-M-05）：锁生命周期 = 原子创建 → 安全识别/回收陈旧锁（可审计）→ 仅释放自己的锁。
  const held = acquireReleaseLock(root, { appendFileImpl: options.appendFileImpl });
  const stageDir = path.join(root, `.pages_stage-${process.pid}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`);
  try {
    recoverInterruptedRelease(root);
    buildStage({ root, stageDir, frontendDir, pagesFunctionsDir, sourceDeployDir: deployDir, copyFileImpl });
    const guard = runGuard({ root, guardPath, frontendDir, stageDir, pagesFunctionsDir, spawnSyncImpl });
    if (guard.status !== 0) {
      const err = new Error('PREDEPLOY_GUARD_FAILED: 预部署守卫未通过，正式部署目录保持不变\n' + guard.stdout + '\n' + guard.stderr);
      err.code = 'PREDEPLOY_GUARD_FAILED'; err.guard = guard; throw err;
    }
    const sw = atomicSwitch({ root, stageDir, renameSync: options.renameSync || fs.renameSync });
    return { ok: true, root, stageDir, backup: sw.backup, guard };
  } catch (err) {
    rmrf(stageDir);
    throw err;
  } finally {
    releaseReleaseLock(root, held, { appendFileImpl: options.appendFileImpl });
  }
}

function main() {
  const argv = process.argv.slice(2);
  const root = argValue(argv, '--root') || DEFAULT_ROOT;
  const guardPath = argValue(argv, '--guard') || undefined;
  try {
    const r = runPagesRelease({ root, guardPath });
    console.log('✅ Pages 原子发布准备通过：临时目录校验全部通过并已切换到 _pages_deploy');
    console.log(r.guard.stdout.trim().split('\n').slice(-1)[0] || '');
  } catch (e) {
    console.error('⛔ Pages 发布准备失败：' + (e && e.message ? e.message : e));
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) main();