/**
 * HSE-R05 WP-B：本地私有附件对象存储驱动（实现 put / get / delete / getSignedUrl 接口契约）
 *
 * 安全约束：
 * - rootDir（或 dir / env.ATTACHMENT_LOCAL_DIR）必须显式配置，绝不回退默认目录或 mock。
 * - 对象 key 严格白名单校验：禁止 `..`、反斜杠、绝对路径、盘符、空段与控制字符。
 * - 读写路径经 path.resolve 后强制校验位于 rootDir 前缀内（防目录穿越/符号链接前缀误伤）。
 * - put 使用同目录临时文件 + rename 原子落盘；get 不存在抛 code='NoSuchKey'。
 * - getSignedUrl 返回不含磁盘路径的 local:// 占位 URL；真实下载走受权接口 GET /api/mobile/v1/attachments/:id/content。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_KEY_LENGTH = 1024;
const SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

function encodeKeyPath(key) {
  return String(key).split('/').map((seg) => encodeURIComponent(seg)).join('/');
}

class LocalAttachmentStorage {
  constructor(options = {}) {
    const opts = options || {};
    const env = opts.env || process.env;
    const dir = opts.rootDir || opts.dir || opts.ATTACHMENT_LOCAL_DIR || (env && env.ATTACHMENT_LOCAL_DIR);
    const bucket = opts.bucket || (env && env.ATTACHMENT_LOCAL_BUCKET) || (env && env.COS_BUCKET) || 'local-private';
    const basePlaceholderUrl = opts.basePlaceholderUrl || 'local://private-object';
    if (typeof dir !== 'string' || dir.trim() === '') {
      throw new Error('本地附件存储必须显式配置 ATTACHMENT_LOCAL_DIR（拒绝静默回退 mock）');
    }
    this.provider = 'local';
    this.rootDir = path.resolve(dir.trim());
    this.baseDir = this.rootDir;
    this.bucket = String(bucket || 'local-private').slice(0, 64);
    this.basePlaceholderUrl = String(basePlaceholderUrl || 'local://private-object').replace(/\/+$/, '');
  }

  assertValidObjectKey(key) {
    if (typeof key !== 'string' || key.length === 0 || key.length > MAX_KEY_LENGTH) {
      throw new Error('非法对象键（长度为空或超限）');
    }
    if (key.startsWith('/') || key.startsWith('\\') || /^[A-Za-z]:/.test(key)) {
      throw new Error('非法对象键（禁止绝对路径或盘符）');
    }
    if (key.includes('\\') || key.includes('\0') || key.includes('..')) {
      throw new Error('非法对象键（禁止路径穿越）');
    }
    const segments = key.split('/');
    for (const seg of segments) {
      if (!seg || seg === '.' || seg === '..' || !SEGMENT_RE.test(seg)) {
        throw new Error('非法对象键（含非法路径段）');
      }
    }
    return true;
  }

  resolveSafePath(key) {
    this.assertValidObjectKey(key);
    const fullPath = path.resolve(this.rootDir, key);
    const prefix = this.rootDir.endsWith(path.sep) ? this.rootDir : this.rootDir + path.sep;
    if (!fullPath.startsWith(prefix) || fullPath === this.rootDir) {
      throw new Error('非法对象键（解析路径越出存储根目录）');
    }
    return fullPath;
  }

  async put({ bucket, key, body, contentType } = {}) { // eslint-disable-line no-unused-vars
    const fullPath = this.resolveSafePath(key);
    const buf = Buffer.isBuffer(body) ? Buffer.from(body) : Buffer.from(body || '');
    const parentDir = path.dirname(fullPath);
    await fs.promises.mkdir(parentDir, { recursive: true });

    const tmpName = `.tmp-${process.pid}-${crypto.randomUUID()}`;
    const tmpPath = path.join(parentDir, tmpName);
    try {
      await fs.promises.writeFile(tmpPath, buf, { flag: 'wx' });
      await fs.promises.rename(tmpPath, fullPath);
    } catch (err) {
      try { await fs.promises.unlink(tmpPath); } catch (_cleanupErr) { /* ignore */ }
      throw err;
    }

    return {
      key,
      etag: crypto.createHash('md5').update(buf).digest('hex'),
      sizeBytes: buf.length,
    };
  }

  async get({ bucket, key } = {}) { // eslint-disable-line no-unused-vars
    const fullPath = this.resolveSafePath(key);
    try {
      const buf = await fs.promises.readFile(fullPath);
      return Buffer.from(buf);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        const notFound = new Error('本地附件对象不存在');
        notFound.code = 'NoSuchKey';
        throw notFound;
      }
      throw err;
    }
  }

  async delete({ bucket, key } = {}) { // eslint-disable-line no-unused-vars
    const fullPath = this.resolveSafePath(key);
    try {
      await fs.promises.unlink(fullPath);
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
    }
    return {};
  }

  async getSignedUrl({ bucket, key, expiresInSeconds = 600 } = {}) { // eslint-disable-line no-unused-vars
    this.assertValidObjectKey(key);
    const ttl = Math.min(600, Math.max(1, Math.floor(Number(expiresInSeconds) || 600)));
    const expiresAt = Math.floor(Date.now() / 1000) + ttl;
    return `${this.basePlaceholderUrl}/${encodeKeyPath(key)}?Expires=${expiresAt}&driver=local`;
  }
}

function createLocalStorage(options = {}) {
  return new LocalAttachmentStorage(options);
}

module.exports = { LocalAttachmentStorage, createLocalStorage };
