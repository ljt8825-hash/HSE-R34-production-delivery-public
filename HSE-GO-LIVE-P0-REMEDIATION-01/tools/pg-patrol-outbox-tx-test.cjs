/**
 * 隔离本地 PostgreSQL 真实事务验证（仅允许 test_ 数据库）：
 * - 巡查提交/附件/分配/完成：业务行与 pg_sync_outbox 同事务提交
 * - 幂等键重复提交不产生重复业务行/Outbox
 * - 模拟 Outbox 入队失败时业务写入整体回滚
 */
const path = require('path');
const serverRoot = path.join('C:', 'HSE-GO-LIVE-P0-REMEDIATION-01', 'worktrees', 'integration', 'server');
process.env.NODE_ENV = process.env.NODE_ENV || 'test';
const { pool } = require(path.join(serverRoot, 'config', 'db.js'));
const svc = require(path.join(serverRoot, 'services', 'mobileV1OpsService.js'));

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERT_FAILED: ' + msg);
}

async function main() {
  const dbName = (await pool.query('SELECT current_database() AS db')).rows[0].db;
  assert(/^test_/.test(dbName), '拒绝非 test_ 数据库: ' + dbName);
  const marker = 'P0TX' + Date.now();
  const employeeCode = marker + '-EMP';
  const username = marker + '_u';
  const emp = (await pool.query(
    'INSERT INTO public.employee (employee_code, name, is_deleted) VALUES ($1,$2,false) RETURNING id',
    [employeeCode, marker + '员工']
  )).rows[0];
  const employeeId = Number(emp.id);
  const user = (await pool.query(
    "INSERT INTO public.users (username, password_hash, real_name, role, department, employee_id, is_active) VALUES ($1,'x',$2,'admin','安环管理部',$3,true) RETURNING id",
    [username, marker + '管理员', employeeId]
  )).rows[0];
  const actor = { userId: Number(user.id), employeeId, role: 'admin', employeeName: marker + '管理员' };
  const outboxFor = async (recordId) => (await pool.query(
    "SELECT id, event_type, aggregate_type, aggregate_id, payload, status FROM public.pg_sync_outbox WHERE aggregate_type='patrol' AND aggregate_id=$1 ORDER BY id",
    [String(recordId)]
  )).rows;
  const summary = { db: dbName, marker, steps: {} };

  const cid = marker + '-submit';
  const r1 = await svc.submitPatrol(pool, actor, {
    client_request_id: cid, grid: '一号网格', description: '真实 PG 事务验证', is_violation: true,
    violation_desc: '测试问题', inspection_time: '2026-12-20', town: '安环管理部'
  });
  assert(r1.ok && r1.data && r1.data.record_id, 'submitPatrol ok');
  const recordId = r1.data.record_id;
  let ob = await outboxFor(recordId);
  assert(ob.length === 1, 'submit outbox count=1');
  assert(ob[0].event_type === 'upsert' || ob[0].event_type === 'UPSERT', 'submit outbox eventType');
  const submitPayload = typeof ob[0].payload === 'string' ? JSON.parse(ob[0].payload) : ob[0].payload;
  assert(submitPayload.mappingStatus === 'BLOCKED_BUSINESS_MAPPING', 'mappingStatus blocked');
  summary.steps.submitWithOutbox = { pass: true, recordId, outboxId: ob[0].id };

  const r1dup = await svc.submitPatrol(pool, actor, {
    client_request_id: cid, grid: '一号网格', description: '重复提交', is_violation: true
  });
  assert(r1dup.ok && r1dup.data.idempotent === true, 'duplicate idempotent');
  const gridRows = (await pool.query('SELECT id FROM public.grid_inspection_records WHERE client_request_id=$1', [cid])).rows;
  assert(gridRows.length === 1, 'single business row after duplicate');
  assert((await outboxFor(recordId)).length === 1, 'no duplicate outbox');
  summary.steps.idempotentSubmit = { pass: true, businessRows: gridRows.length, outboxRows: 1 };

  const r2 = await svc.attachPatrol(pool, actor, { record_id: recordId, photo_tokens: ['tok-a', 'tok-b'] });
  assert(r2.ok, 'attachPatrol ok');
  ob = await outboxFor(recordId);
  assert(ob.length === 2, 'attach outbox count=2');
  summary.steps.attachWithOutbox = { pass: true, outboxRows: ob.length };

  const r3 = await svc.createTask(pool, actor, { record_id: recordId, assignee_code: employeeCode, client_request_id: marker + '-task' });
  assert(r3.ok && r3.data.task_id, 'createTask ok');
  ob = await outboxFor(recordId);
  assert(ob.length === 3, 'assign outbox count=3');
  const assignedRow = (await pool.query('SELECT status FROM public.grid_inspection_records WHERE id=$1', [recordId])).rows[0];
  assert(assignedRow.status === 'assigned', 'record status assigned');
  summary.steps.assignWithOutbox = { pass: true, taskId: r3.data.task_id, outboxRows: ob.length };

  const r4 = await svc.completeTask(pool, actor, { record_id: recordId, note: '已完成', photo_tokens: ['tok-c'] });
  assert(r4.ok, 'completeTask ok');
  ob = await outboxFor(recordId);
  assert(ob.length === 4, 'complete outbox count=4');
  const completeRow = (await pool.query('SELECT status FROM public.grid_inspection_records WHERE id=$1', [recordId])).rows[0];
  assert(completeRow.status === 'done', 'record status done');
  summary.steps.completeWithOutbox = { pass: true, outboxRows: ob.length };

  // 模拟 Outbox 入队抛错：真实 PG 事务必须整体回滚，业务行不得残留
  const originalConnect = pool.connect.bind(pool);
  const faultyDb = {
    connect: async () => {
      const client = await originalConnect();
      return new Proxy(client, {
        get(target, prop) {
          if (prop === 'query') {
            return async (...args) => {
              const q = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].text) || '';
              if (/pg_sync_outbox/i.test(q)) throw new Error('SIMULATED_OUTBOX_ENQUEUE_FAILURE');
              return target.query(...args);
            };
          }
          const val = target[prop];
          return typeof val === 'function' ? val.bind(target) : val;
        }
      });
    }
  };
  const rollbackCid = marker + '-rollback';
  let rollbackThrew = false;
  try {
    await svc.submitPatrol(faultyDb, actor, { client_request_id: rollbackCid, grid: '回滚网格', description: '应回滚', is_violation: false });
  } catch (err) {
    rollbackThrew = /SIMULATED_OUTBOX_ENQUEUE_FAILURE/.test(String(err && err.message));
  }
  assert(rollbackThrew, 'rollback simulated error thrown');
  const leftover = (await pool.query('SELECT id FROM public.grid_inspection_records WHERE client_request_id=$1', [rollbackCid])).rows;
  assert(leftover.length === 0, 'business row rolled back');
  summary.steps.outboxFailureRollback = { pass: true, leftoverBusinessRows: leftover.length };

  summary.passed = true;
  console.log(JSON.stringify(summary, null, 2));
}

main().then(async () => {
  await pool.end();
  process.exit(0);
}).catch(async (err) => {
  console.error('FAILED:', err && err.stack ? err.stack : err);
  try { await pool.end(); } catch (_) {}
  process.exit(1);
});
