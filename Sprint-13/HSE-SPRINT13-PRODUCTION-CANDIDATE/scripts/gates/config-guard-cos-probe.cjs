#!/usr/bin/env node
/**
 * Sprint-12 WP-F — 配置/秘密注入 与 COS 只读审计探针（纯代码级运行态，不调用真实云 API、不连生产库）
 *
 * A. 生产强制密钥校验（productionEnvGuard.validateProductionSecrets）：
 *    缺 JWT_SECRET / 缺 JWT_REFRESH_SECRET / 缺 DB_PASSWORD / 空串 / 占位符 / 弱默认 / 过短 /
 *    POSTGRES_PASSWORD 与 DB_PASSWORD 不一致 → 必须 ok=false 拒绝；合法合成密钥 → ok=true；
 *    错误信息只含变量名/原因码，不回显真实密钥值。
 * B. COS/附件存储（attachmentStorage）只读审计：
 *    无凭证 fail-closed；对象 Key 路径穿越拒绝；预签名 TTL 上限 600s；错误脱敏 [REDACTED]；
 *    生产环境禁止 mock 驱动；签名授权串不泄露 secretKey。
 *
 * 用法： node deploy/tests/sprint12/config-secret-cos-probe.cjs --out <evidence.json>
 */
'use strict';

const fs = require('fs');
const path = require('path');

const WORKTREE = path.resolve(__dirname, '..', '..', '..');
const { validateProductionSecrets } = require(path.join(WORKTREE, 'server', 'utils', 'productionEnvGuard.js'));
const { CosXmlStorage, createStorageFromEnv, signCosAuthorization } =
  require(path.join(WORKTREE, 'server', 'services', 'attachmentStorage.js'));

const SYNTH = {
  jwt: 'sprint12isolatedjwtsecret00000000000000000000000000000000',
  refresh: 'sprint12isolatedrefreshsecret000000000000000000000000',
  db: 'sprint12isolatedonlypass00000000000000',
};

function baseEnv(overrides) {
  return {
    JWT_SECRET: SYNTH.jwt,
    JWT_REFRESH_SECRET: SYNTH.refresh,
    DB_PASSWORD: SYNTH.db,
    POSTGRES_PASSWORD: SYNTH.db,
    ...overrides,
  };
}

function secretLeak(errors) {
  const all = errors.map((e) => `${e.key} ${e.code} ${e.message}`).join('\n');
  return Object.values(SYNTH).some((v) => all.includes(v));
}

const results = { secretGuard: [], cos: [], assertions: [] };

function assert(id, pass, detail) {
  results.assertions.push({ id, pass, detail });
}

// ---------- A. 秘密注入矩阵 ----------
const guardCases = [
  { id: 'missing-JWT_SECRET', env: baseEnv({ JWT_SECRET: undefined }), expectReject: true },
  { id: 'missing-JWT_REFRESH_SECRET', env: baseEnv({ JWT_REFRESH_SECRET: undefined }), expectReject: true },
  { id: 'missing-DB_PASSWORD', env: baseEnv({ DB_PASSWORD: undefined, POSTGRES_PASSWORD: undefined }), expectReject: true },
  { id: 'empty-DB_PASSWORD', env: baseEnv({ DB_PASSWORD: '', POSTGRES_PASSWORD: '' }), expectReject: true },
  { id: 'placeholder-JWT_SECRET', env: baseEnv({ JWT_SECRET: 'CHANGE_ME_replace_this' }), expectReject: true },
  { id: 'weak-default-DB_PASSWORD', env: baseEnv({ DB_PASSWORD: 'password', POSTGRES_PASSWORD: 'password' }), expectReject: true },
  { id: 'too-short-JWT_SECRET', env: baseEnv({ JWT_SECRET: 'abc123' }), expectReject: true },
  { id: 'password-mismatch', env: baseEnv({ POSTGRES_PASSWORD: 'other-pass-value-000000000000000000' }), expectReject: true },
  { id: 'valid-synthetic', env: baseEnv(), expectReject: false },
];

for (const c of guardCases) {
  const r = validateProductionSecrets(c.env);
  const leaked = secretLeak(r.errors);
  results.secretGuard.push({ id: c.id, ok: r.ok, errors: r.errors, secretLeak: leaked });
  assert(`guard-${c.id}`, r.ok !== c.expectReject, { expectReject: c.expectReject, actualOk: r.ok });
  if (c.expectReject) assert(`guard-${c.id}-no-secret-leak`, !leaked, { leaked });
}

async function main() {
  // ---------- B. COS 只读审计 ----------

  // B1. 无凭证 fail-closed
  let b1 = null;
  try { new CosXmlStorage({}).assertConfigured(); } catch (err) { b1 = err.message; }
  results.cos.push({ id: 'missing-credentials-reject', message: b1 });
  assert('cos-missing-credentials-reject', b1 !== null && b1.includes('COS 存储凭证未配置'), { message: b1 });

  // B2. 签名函数缺凭证 fail-closed
  let b2 = null;
  try { signCosAuthorization({ secretId: '', secretKey: '', method: 'GET', pathname: '/x' }); } catch (err) { b2 = err.message; }
  results.cos.push({ id: 'sign-missing-credentials-reject', message: b2 });
  assert('cos-sign-missing-credentials-reject', b2 !== null && b2.includes('COS 存储凭证未配置'), { message: b2 });

  // B3. 对象 Key 路径穿越拒绝（put 先做 Key 校验，坏 Key 在触网前抛错）
  const badKeys = ['hse/../x', '/x', 'a\\b', '../secret.png'];
  const traversal = [];
  const probeStore = new CosXmlStorage({ secretId: 'id', secretKey: 'key', bucket: 'b', region: 'ap-shanghai' });
  for (const k of badKeys) {
    let msg = null;
    try {
      await probeStore.put({ key: k, body: Buffer.from('x') });
    } catch (err) { msg = err.message; }
    traversal.push({ key: k, rejected: msg !== null, message: msg });
  }
  results.cos.push({ id: 'key-traversal-reject', cases: traversal });
  assert('cos-key-traversal-reject', traversal.every((t) => t.rejected && t.message.includes('非法对象键')), { cases: traversal });

  // B4. 预签名 TTL 上限 600s
  let b4 = null;
  try {
    const s = new CosXmlStorage({ secretId: 'test-id', secretKey: 'test-secret', bucket: 'b', region: 'ap-shanghai' });
    const url = await s.getSignedUrl({ key: 'hse/test/uuid.png', expiresInSeconds: 9999, method: 'GET', nowMs: 1700000000000 });
    const m = /q-key-time=([0-9]+)(?:%3B|;)([0-9]+)/.exec(url);
    const span = m ? Number(m[2]) - Number(m[1]) : null;
    b4 = { url, ttlSpanSeconds: span, clamped: span !== null && span <= 600 };
  } catch (err) { b4 = { error: err.message }; }
  results.cos.push({ id: 'presign-ttl-clamp-600', detail: b4 });
  assert('cos-presign-ttl-clamp-600', !!(b4 && b4.clamped), { detail: b4 });

  // B5. 错误脱敏 [REDACTED]
  const sRed = new CosXmlStorage({ secretId: 'raw-secret-id-123456', secretKey: 'raw-secret-key-abcdef', bucket: 'b', region: 'r' });
  const redacted = sRed._redact(`boom raw-secret-key-abcdef and raw-secret-id-123456 leaked`);
  results.cos.push({ id: 'redact-secrets', message: redacted });
  assert('cos-redact-secrets', redacted.includes('[REDACTED]') && !redacted.includes('raw-secret-key-abcdef') && !redacted.includes('raw-secret-id-123456'), { redacted });

  // B6. 生产环境禁止 mock 驱动
  let b6 = null;
  try { createStorageFromEnv({ NODE_ENV: 'production', ATTACHMENT_STORAGE_DRIVER: 'mock' }); } catch (err) { b6 = err.message; }
  results.cos.push({ id: 'production-mock-forbidden', message: b6 });
  assert('cos-production-mock-forbidden', b6 !== null && b6.includes('生产环境默认禁止启用 mock'), { message: b6 });

  // B7. 授权串不泄露 secretKey
  const auth = signCosAuthorization({ secretId: 'public-ak', secretKey: 'should-never-appear-secret', method: 'GET', pathname: '/k', expiresInSeconds: 600 });
 results.cos.push({ id: 'authorization-no-secretKey', authorization: auth.authorization, leaksSecretKey: auth.authorization.includes('should-never-appear-secret') });
  assert('cos-authorization-no-secretKey', !auth.authorization.includes('should-never-appear-secret'), { authorization: auth.authorization });

  const allPass = results.assertions.every((a) => a.pass);
  results.finishedAt = new Date().toISOString();
  results.allPass = allPass;

  const outIdx = process.argv.indexOf('--out');
  const outFile = outIdx >= 0 ? process.argv[outIdx + 1] : path.join(WORKTREE, '..', '..', 'evidence', 'wp-f-gates', 'app', 'config-secret-cos.json');
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  fs.writeFileSync(path.resolve(outFile), JSON.stringify(results, null, 2));
  console.log(JSON.stringify({ ok: allPass, assertions: results.assertions.map((a) => ({ id: a.id, pass: a.pass })), outFile }));
  if (!allPass) process.exit(1);
}

main().catch((err) => { console.error('[config-secret-cos-probe][fatal]', err.message || err); process.exit(1); });
