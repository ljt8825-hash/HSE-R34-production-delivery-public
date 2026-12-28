/* HSE-R23 WP-B：PG 身份源适配器边界单元测试（纯 Node，不连接数据库、不启用切换）
 * Run: node test/r23-pg-identity-source.test.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  IDENTITY_MODES, PG_IDENTITY_ERRORS, resolveIdentityMode,
  evaluatePgIdentityRows, createPgIdentitySource,
} from '../identity/pg-identity-source.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => cond ? (pass++, console.log('  ok  ' + name + (extra ? ' :: ' + extra : ''))) : (fail++, console.log('  NG  ' + name + (extra ? ' :: ' + extra : '')));

const approvedEnv = { HSE_IDENTITY_SOURCE: 'pg_primary', HSE_PG_IDENTITY_APPROVED: '1', HSE_PG_IDENTITY_DSN: 'postgres://readonly@127.0.0.1/isolation_test' };

console.log('\nA. 模式解析：默认飞书兼容，PG 切换需显式审批 + DSN');
{
  const d = resolveIdentityMode({});
  ok('默认 feishu_live_compat', d.mode === IDENTITY_MODES.FEISHU_LIVE_COMPAT && d.pgSwitchEnabled === false, d.reason);
  const a = resolveIdentityMode({ HSE_IDENTITY_SOURCE: 'pg_primary' });
  ok('请求 pg 但无审批 → 拒绝启用', a.pgSwitchEnabled === false && a.reason === 'PG_SWITCH_NOT_APPROVED', a.reason);
  const b = resolveIdentityMode({ HSE_IDENTITY_SOURCE: 'pg_primary', HSE_PG_IDENTITY_APPROVED: '1' });
  ok('有审批但无 DSN → 拒绝启用', b.pgSwitchEnabled === false && b.reason === 'PG_DSN_MISSING', b.reason);
  const c = resolveIdentityMode(approvedEnv);
  ok('审批 + DSN 同时具备 → 仅进入候选模式', c.mode === IDENTITY_MODES.PG_PRIMARY && c.pgSwitchEnabled === true, c.reason);
}

console.log('\nB. 未启用时直接抛 PG_IDENTITY_NOT_ENABLED，不读取、不回退');
{
  let called = 0;
  const src = createPgIdentitySource({ env: {}, query: async () => { called++; return []; } });
  let err = null;
  try { await src.resolveActor({ phone: '13800000000' }); } catch (e) { err = e; }
  ok('抛 NOT_ENABLED', err && err.code === PG_IDENTITY_ERRORS.NOT_ENABLED, err && err.code);
  ok('query 未被调用（无隐式回退）', called === 0, 'called=' + called);
}

console.log('\nC. 行求值：唯一/重复手机号/停用/离职/不匹配');
{
  const base = { employee_id: 11, user_id: 22, name: '张三', phone: '13800000000', department: '安环管理部', position: '专员', is_active: true, is_deleted: false };
  const u = evaluatePgIdentityRows([base], { phone: '13800000000' });
  ok('唯一有效行 → ok 且来源标 pg_primary', u.ok && u.actor.identitySource === 'pg_primary' && u.actor.employeeId === '11');
  const dup = evaluatePgIdentityRows([base, { ...base, employee_id: 12 }], { phone: '13800000000' });
  ok('重复手机号 → AMBIGUOUS_IDENTITY（fail-closed）', !dup.ok && dup.code === 'AMBIGUOUS_IDENTITY', dup.code);
  const inactive = evaluatePgIdentityRows([{ ...base, is_active: false }], { phone: '13800000000' });
  ok('停用 → IDENTITY_INACTIVE', !inactive.ok && inactive.code === 'IDENTITY_INACTIVE', inactive.code);
  const deleted = evaluatePgIdentityRows([{ ...base, is_deleted: true }], { phone: '13800000000' });
  ok('离职/软删 → IDENTITY_INACTIVE', !deleted.ok && deleted.code === 'IDENTITY_INACTIVE', deleted.code);
  const mismatch = evaluatePgIdentityRows([base], { phone: '13800000000', employeeId: '99' });
  ok('employeeId 不匹配 → fail-closed', !mismatch.ok && mismatch.code === 'IDENTITY_EMPLOYEE_MISMATCH', mismatch.code);
  const none = evaluatePgIdentityRows([], { phone: '13800000000' });
  ok('无记录 → IDENTITY_NOT_FOUND', !none.ok && none.code === 'IDENTITY_NOT_FOUND', none.code);
}

console.log('\nD. 查询失败 / 超时 / 非数组结果 → PG_IDENTITY_UNAVAILABLE（绝不回退飞书）');
{
  const baseRow = { employee_id: 11, user_id: 22, name: '张三', phone: '13800000000', department: '安环管理部', position: '专员', is_active: true, is_deleted: false };
  const srcFail = createPgIdentitySource({ env: approvedEnv, query: async () => { throw new Error('connection refused'); } });
  let e1 = null; try { await srcFail.resolveActor({ phone: '13800000000' }); } catch (e) { e1 = e; }
  ok('连接错误 → UNAVAILABLE', e1 && e1.code === PG_IDENTITY_ERRORS.UNAVAILABLE, e1 && e1.code);
  const srcBad = createPgIdentitySource({ env: approvedEnv, query: async () => ({ rows: [] }) });
  let e2 = null; try { await srcBad.resolveActor({ phone: '13800000000' }); } catch (e) { e2 = e; }
  ok('非数组结果 → UNAVAILABLE', e2 && e2.code === PG_IDENTITY_ERRORS.UNAVAILABLE, e2 && e2.code);
  const srcSlow = createPgIdentitySource({ env: approvedEnv, timeoutMs: 30, query: () => new Promise(() => {}) });
  let e3 = null; try { await srcSlow.resolveActor({ phone: '13800000000' }); } catch (e) { e3 = e; }
  ok('超时 → UNAVAILABLE', e3 && e3.code === PG_IDENTITY_ERRORS.UNAVAILABLE && /TIMEOUT/.test(e3.message), e3 && e3.code);
  let lastSql = '', lastArgs = null;
  const srcOk = createPgIdentitySource({ env: approvedEnv, query: async (sql, a) => { lastSql = sql; lastArgs = a; return [baseRow]; } });
  const r = await srcOk.resolveActor({ phone: '13800000000' });
  ok('正常返回 actor', r.ok && r.actor.name === '张三');
  ok('使用参数化查询（$1/$2，无字符串拼接）', /\$1/.test(lastSql) && lastArgs[0] === '13800000000' && lastArgs[1] === null);
  let e4 = null; try { await srcOk.resolveActor({}); } catch (e) { e4 = e; }
  ok('缺少手机号 → INVALID_INPUT（不查询）', e4 && e4.code === PG_IDENTITY_ERRORS.INVALID_INPUT, e4 && e4.code);
}

console.log('\nE. 静态边界：适配器未被 worker/index.js 引用（本批次未启用 PG 身份切换）');
{
  const idx = fs.readFileSync(path.join(HERE, '..', 'index.js'), 'utf8');
  ok('index.js 未 import pg-identity-source', !/pg-identity-source/.test(idx));
  ok('index.js 仍保留 R21 实时守卫 verifyLiveWriteIdentity', /function verifyLiveWriteIdentity\(/.test(idx));
  ok('index.js 实时读取花名册 loadRosterRawFresh 仍在', /function loadRosterRawFresh\(/.test(idx) || /loadRosterRawFresh\s*=/.test(idx));
}

console.log('\n══════════════════════════════');
console.log(fail ? `❌ PASS=${pass} FAIL=${fail}` : `✅ 全部 ${pass} 条通过`);
process.exit(fail ? 1 : 0);