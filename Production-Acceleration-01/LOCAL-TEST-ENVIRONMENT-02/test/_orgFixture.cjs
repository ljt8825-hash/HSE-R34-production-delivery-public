'use strict';

/**
 * R03-PG 测试专用组织夹具助手（HSE-LOCAL-TEST-ENVIRONMENT-02 / B1 统一组织模型）。
 *
 * 正式 employee 主表自 B1 起不包含 department 列：员工乡镇/部门统一来自
 * employee_assignment（当前主任职，dept_name 优先，其次 hse_org_unit.org_name）。
 * R03 历史集成用例仅需要“员工带一个可规范化的乡镇/部门文本”时，通过本助手同时写入
 * 正式 employee 与正式 employee_assignment，保持正式 NOT NULL 约束不被放宽。
 */

async function ensureOrgAndPosition(pool) {
  let org = (await pool.query(
    "SELECT id FROM public.hse_org_unit WHERE org_code = 'LOCAL-QA-ORG-01' AND is_deleted = false LIMIT 1",
  )).rows[0];
  if (!org) {
    org = (await pool.query(
      'SELECT id FROM public.hse_org_unit WHERE is_deleted = false ORDER BY id LIMIT 1',
    )).rows[0];
  }
  const pos = (await pool.query(
    'SELECT id FROM public.position WHERE is_deleted = false ORDER BY id LIMIT 1',
  )).rows[0];
  if (!org || !pos) {
    throw new Error('R03 测试夹具缺少基础 hse_org_unit 或 position（请确认已执行 local-test-bootstrap）');
  }
  return { orgId: Number(org.id), positionId: Number(pos.id) };
}

async function assignEmployeeDepartment(pool, employeeId, department, { primary = true } = {}) {
  const { orgId, positionId } = await ensureOrgAndPosition(pool);
  const r = await pool.query(
    `INSERT INTO public.employee_assignment
       (employee_id, org_unit_id, position_id, dept_name, is_primary, is_current, status, start_date, is_deleted)
     VALUES ($1, $2, $3, $4, $5, true, 'active', CURRENT_DATE, false)
     RETURNING id`,
    [Number(employeeId), orgId, positionId, department || null, primary],
  );
  return Number(r.rows[0].id);
}

async function insertEmployeeWithDepartment(pool, { employeeCode, name, department, createdEmployeeIds }) {
  const r = await pool.query(
    'INSERT INTO public.employee (employee_code, name) VALUES ($1, $2) RETURNING id',
    [employeeCode, name],
  );
  const id = Number(r.rows[0].id);
  if (Array.isArray(createdEmployeeIds)) createdEmployeeIds.push(id);
  await assignEmployeeDepartment(pool, id, department);
  return id;
}

async function updateEmployeeDepartment(pool, employeeId, department) {
  const cur = await pool.query(
    `SELECT org_unit_id FROM public.employee_assignment
      WHERE employee_id = $1 AND is_current = true AND COALESCE(is_deleted, false) = false
      ORDER BY id DESC LIMIT 1`,
    [Number(employeeId)],
  );
  const r = await pool.query(
    `UPDATE public.employee_assignment
        SET dept_name = $1,
            updated_at = CURRENT_TIMESTAMP
      WHERE employee_id = $2 AND is_current = true AND COALESCE(is_deleted, false) = false`,
    [department, Number(employeeId)],
  );
  // attachmentService 读取 COALESCE(dept_name, org_name)：负向夹具必须同时覆盖 org_name 回退，
  // 否则空白 dept_name 会回落为合法组织名导致 fail-closed 用例失真。
  if (cur.rows[0] && cur.rows[0].org_unit_id) {
    await pool.query(
      'UPDATE public.hse_org_unit SET org_name = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [department == null ? '' : department, cur.rows[0].org_unit_id],
    );
  }
  return r.rowCount;
}

async function deleteEmployeeAssignments(pool, ids) {
  if (!ids || !ids.length) return;
  await pool.query(
    'DELETE FROM public.employee_assignment WHERE employee_id = ANY($1::bigint[])',
    [ids.map(Number)],
  );
}

module.exports = {
  ensureOrgAndPosition,
  assignEmployeeDepartment,
  insertEmployeeWithDepartment,
  updateEmployeeDepartment,
  deleteEmployeeAssignments,
};
