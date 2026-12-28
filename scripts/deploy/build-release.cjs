#!/usr/bin/env node
'use strict';

/**
 * WP-E (HSE-R05) release 打包与 manifest 哈希校验。
 * - 输出 <baseDir>/releases/<version>；拒绝覆盖同版本但内容哈希不同的目录（防版本混叠）；
 * - server/ 排除 node_modules、.env、logs、uploads（uploads 用户文件改由共享目录 junction 提供）；
 * - 可选 --frontend-dist 打包到 release/web-dist；
 * - release/server/uploads 与 release/server/node_modules 均用 junction/symlink（Windows 无需管理员权限）；
 * - manifest files 为相对 release 根目录的 POSIX 路径 + sha256 + size，支持 --verify 完整复核。
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const {
  DEFAULT_NODE_MODULES_DIR,
  makeError,
  assertSafeVersion,
  parseArgs,
  sha256Buffer,
  sha256File,
  safeRemoveTree,
  createDirLink,
  writeJsonAtomic,
} = require('./release-lib.cjs');

function isExcludedServerEntry(name, relParent) {
  if (name === 'node_modules' || name === '.env') return true;
  if (name.startsWith('.env.') && name !== '.env.example') return true;
  if (name === 'logs' || name === 'uploads') return true;
  if (name === '.git' || name === '.DS_Store') return true;
  void relParent;
  return false;
}

function collectRegularFiles(srcDir, { filterFn } = {}) {
  const out = [];
  function walk(absDir, relDir) {
    const names = fs.readdirSync(absDir).sort();
    for (const name of names) {
      const rel = relDir ? `${relDir}/${name}` : name;
      const abs = path.join(absDir, name);
      const st = fs.lstatSync(abs);
      if (st.isSymbolicLink()) continue; // 不跟随 junction/symlink，避免把外部 node_modules 或用户 uploads 打进包
      if (filterFn && !filterFn(name, rel, st)) continue;
      if (st.isDirectory()) {
        walk(abs, rel);
      } else if (st.isFile()) {
        out.push({ abs, rel: rel.split(path.sep).join('/') });
      }
    }
  }
  walk(srcDir, '');
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

function resolveServerSourceDir(sourceDir) {
  if (!sourceDir || typeof sourceDir !== 'string') {
    throw makeError('SOURCE_DIR_REQUIRED', '必须指定 --source-dir（代码仓库根目录或 server 源码目录）');
  }
  const abs = path.resolve(sourceDir);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
    throw makeError('SOURCE_DIR_MISSING', `源码目录不存在: ${abs}`);
  }
  const nested = path.join(abs, 'server');
  let serverDir = abs;
  if (fs.existsSync(nested) && fs.statSync(nested).isDirectory() && fs.existsSync(path.join(nested, 'app.js'))) {
    serverDir = nested;
  }
  for (const reqRel of ['app.js', 'package.json', 'config/db.js', path.join('middleware', 'auth.js')]) {
    if (!fs.existsSync(path.join(serverDir, reqRel))) {
      throw makeError('SOURCE_INCOMPLETE', `源码目录不完整，缺少 ${reqRel}（目录: ${serverDir}）`);
    }
  }
  return serverDir;
}

function resolveGitSha(sourceDir, explicitSha) {
  if (explicitSha) return explicitSha;
  try {
    return execFileSync('git', ['-C', path.resolve(sourceDir), 'rev-parse', 'HEAD'], {
      encoding: 'utf8', windowsHide: true, timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch (_) {
    return null;
  }
}

function buildRelease(opts) {
  const { baseDir, sourceDir, version } = opts;
  assertSafeVersion(version);
  if (!baseDir || typeof baseDir !== 'string') throw makeError('BASE_DIR_REQUIRED', '必须指定 --base-dir');
  const absBase = path.resolve(baseDir);
  const serverSrc = resolveServerSourceDir(sourceDir);

  const nodeModulesDir = path.resolve(opts.nodeModulesDir || DEFAULT_NODE_MODULES_DIR);
  if (!fs.existsSync(nodeModulesDir) || !fs.statSync(nodeModulesDir).isDirectory() || !fs.existsSync(path.join(nodeModulesDir, 'pg'))) {
    throw makeError('NODE_MODULES_INVALID', `node_modules 目录无效或缺少 pg: ${nodeModulesDir}`);
  }

  const sharedUploadsDir = path.join(absBase, 'shared', 'uploads');
  const releasesRoot = path.join(absBase, 'releases');
  fs.mkdirSync(sharedUploadsDir, { recursive: true });
  fs.mkdirSync(releasesRoot, { recursive: true });

  const serverFiles = collectRegularFiles(serverSrc, {
    filterFn: (name, rel) => !isExcludedServerEntry(name, path.posix.dirname(rel)),
  });

  let frontendDistAbs = null;
  let webFiles = [];
  if (opts.frontendDist) {
    frontendDistAbs = path.resolve(opts.frontendDist);
    if (!fs.existsSync(frontendDistAbs) || !fs.statSync(frontendDistAbs).isDirectory() || !fs.existsSync(path.join(frontendDistAbs, 'index.html'))) {
      throw makeError('FRONTEND_DIST_INVALID', `前端产物目录无效或缺少 index.html: ${frontendDistAbs}`);
    }
    webFiles = collectRegularFiles(frontendDistAbs, {
      filterFn: (name) => name !== '.env' && !name.startsWith('.env.'),
    });
  }

  const stagingDir = path.join(releasesRoot, `.staging-${version}-${process.pid}-${Date.now()}`);
  const targetDir = path.join(releasesRoot, version);
  safeRemoveTree(stagingDir);

  try {
    const stagingServer = path.join(stagingDir, 'server');
    fs.mkdirSync(stagingServer, { recursive: true });
    const manifestFiles = [];
    for (const f of serverFiles) {
      const dest = path.join(stagingServer, ...f.rel.split('/'));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(f.abs, dest);
      manifestFiles.push({
        path: `server/${f.rel}`,
        size: fs.statSync(dest).size,
        sha256: sha256File(dest),
      });
    }
    if (frontendDistAbs) {
      for (const f of webFiles) {
        const dest = path.join(stagingDir, 'web-dist', ...f.rel.split('/'));
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(f.abs, dest);
        manifestFiles.push({
          path: `web-dist/${f.rel}`,
          size: fs.statSync(dest).size,
          sha256: sha256File(dest),
        });
      }
    }

    createDirLink(nodeModulesDir, path.join(stagingServer, 'node_modules'));
    createDirLink(sharedUploadsDir, path.join(stagingServer, 'uploads'));

    manifestFiles.sort((a, b) => a.path.localeCompare(b.path));
    const contentHash = sha256Buffer(JSON.stringify(manifestFiles.map((f) => [f.path, f.sha256, f.size])));
    const manifest = {
      manifestVersion: 1,
      version,
      releaseId: `${version}-${contentHash.slice(0, 12)}`,
      contentHash,
      gitSha: resolveGitSha(sourceDir, opts.gitSha),
      builtAt: new Date().toISOString(),
      frontendIncluded: Boolean(frontendDistAbs),
      nodeModulesDir,
      sharedUploadsDir,
      files: manifestFiles,
      links: [
        { path: 'server/node_modules', type: 'junction' },
        { path: 'server/uploads', type: 'junction' },
      ],
    };
    writeJsonAtomic(path.join(stagingDir, 'release-manifest.json'), manifest);

    if (fs.existsSync(targetDir)) {
      safeRemoveTree(stagingDir);
      const existingManifestPath = path.join(targetDir, 'release-manifest.json');
      const existing = fs.existsSync(existingManifestPath)
        ? JSON.parse(fs.readFileSync(existingManifestPath, 'utf8')) : null;
      if (!existing || existing.contentHash !== manifest.contentHash) {
        throw makeError(
          'RELEASE_VERSION_CONFLICT',
          `拒绝覆盖已存在的 release 版本 ${version}：内容哈希不同（existing=${existing ? existing.contentHash : 'unknown'}, new=${manifest.contentHash}），请递增版本号`
        );
      }
      const verified = verifyRelease(targetDir);
      if (!verified.ok) {
        throw makeError('RELEASE_VERIFY_FAILED', `已存在的 release ${version} manifest 校验失败，拒绝复用`, { details: verified });
      }
      return { ...existing, releaseDir: targetDir, reused: true, verified: true };
    }

    fs.renameSync(stagingDir, targetDir);
    return { ...manifest, releaseDir: targetDir, reused: false, verified: true };
  } catch (err) {
    safeRemoveTree(stagingDir);
    throw err;
  }
}

function isSafeRelativePosix(rel) {
  return typeof rel === 'string' && rel.length > 0 && !rel.startsWith('/') && !/^[A-Za-z]:/.test(rel) &&
    rel.split('/').every((seg) => seg !== '..' && seg !== '');
}

function verifyRelease(releaseDir) {
  const abs = path.resolve(releaseDir);
  const manifestPath = path.join(abs, 'release-manifest.json');
  if (!fs.existsSync(manifestPath)) {
    return { ok: false, releaseDir: abs, error: 'release-manifest.json 不存在', missing: ['release-manifest.json'], mismatched: [], unexpected: [] };
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const expected = new Map();
  const missing = [];
  const mismatched = [];
  for (const f of manifest.files || []) {
    if (!isSafeRelativePosix(f.path)) {
      mismatched.push({ path: f.path, reason: 'INVALID_RELATIVE_PATH' });
      continue;
    }
    expected.set(f.path, f);
    const full = path.join(abs, ...f.path.split('/'));
    if (!fs.existsSync(full)) {
      missing.push(f.path);
      continue;
    }
    const st = fs.lstatSync(full);
    if (st.isSymbolicLink() || !st.isFile()) {
      mismatched.push({ path: f.path, reason: 'NOT_REGULAR_FILE' });
      continue;
    }
    const actualSha = sha256File(full);
    if (actualSha !== f.sha256) mismatched.push({ path: f.path, reason: 'SHA256_MISMATCH' });
    else if (st.size !== f.size) mismatched.push({ path: f.path, reason: 'SIZE_MISMATCH' });
  }

  const actualFiles = collectRegularFiles(abs, {
    filterFn: (name) => name !== 'release-manifest.json',
  }).map((f) => f.rel);
  const unexpected = actualFiles.filter((rel) => !expected.has(rel));

  const linksChecked = [];
  for (const link of manifest.links || []) {
    const p = path.join(abs, ...link.path.split('/'));
    const ok = fs.existsSync(p) && fs.lstatSync(p).isSymbolicLink();
    linksChecked.push({ path: link.path, ok });
  }

  const ok = missing.length === 0 && mismatched.length === 0 && unexpected.length === 0 &&
    linksChecked.every((l) => l.ok) && (manifest.files || []).length > 0;
  return {
    ok,
    releaseDir: abs,
    version: manifest.version,
    releaseId: manifest.releaseId,
    contentHash: manifest.contentHash,
    filesChecked: (manifest.files || []).length,
    missing,
    mismatched,
    unexpected,
    linksChecked,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2), { booleans: ['verify', 'help'] });
  if (args.help) {
    console.log('Usage: node build-release.cjs --base-dir <dir> --source-dir <server源码或仓库目录> --version <ver> [--frontend-dist <dir>] [--node-modules-dir <dir>] [--git-sha <sha>]\n' +
      '       node build-release.cjs --verify (--release <releaseDir> | --base-dir <dir> --version <ver>)');
    return;
  }
  if (args.verify) {
    const target = args.release
      ? path.resolve(args.release)
      : path.join(path.resolve(args.baseDir || '.'), 'releases', String(args.version || ''));
    const res = verifyRelease(target);
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exitCode = 1;
    return;
  }
  const manifest = buildRelease({
    baseDir: args.baseDir,
    sourceDir: args.sourceDir,
    version: args.version,
    frontendDist: args.frontendDist,
    nodeModulesDir: args.nodeModulesDir,
    gitSha: args.gitSha,
  });
  console.log(JSON.stringify({
    ok: true,
    version: manifest.version,
    releaseId: manifest.releaseId,
    contentHash: manifest.contentHash,
    releaseDir: manifest.releaseDir,
    reused: manifest.reused,
    fileCount: manifest.files.length,
    frontendIncluded: manifest.frontendIncluded,
  }, null, 2));
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.log(JSON.stringify({ ok: false, code: err.code || 'ERROR', error: err.message }));
    process.exitCode = 1;
  }
}

module.exports = { buildRelease, verifyRelease, resolveServerSourceDir };
