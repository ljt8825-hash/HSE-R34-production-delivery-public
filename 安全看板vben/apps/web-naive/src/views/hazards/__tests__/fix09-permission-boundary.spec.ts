/**
 * HSE-LEGACY-HAZARD-SAFE-CLOSURE-FIX-09 前端权限边界测试
 *
 * 验证复查/正式关闭入口按“状态 + 专用权限码”双重控制：
 *  - 默认（仅传 status）保持 fail-closed，不放开任何写入口；
 *  - 普通编辑权限 hse:hazard:update 不得打开复查/关闭；
 *  - 仅 pending_review + 对应专用权限码才展示入口；
 *  - closed 状态即便持全部权限也不得复查/关闭（不可回退、不可重复）。
 * 证据 JSON 落盘 docs/.../evidence/fix09-frontend-evidence.json。
 */
// @vitest-environment node
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { getHazardActionVisibility } from '../actions';

const REVIEW = 'hse:hazard:review';
const CLOSE = 'hse:hazard:close';
const RESULTS: Array<{ case: string; status: string; permissions: string[]; result: Record<string, boolean> }> = [];

function capture(caseName: string, status: string, permissions: string[]) {
  const v = getHazardActionVisibility(status, permissions);
  const result = {
    canView: v.canView,
    canEdit: v.canEdit,
    canRectify: v.canRectify,
    canSubmitReview: v.canSubmitReview,
    canReviewWrite: v.canReviewWrite,
    canDirectClose: v.canDirectClose,
  };
  RESULTS.push({ case: caseName, status, permissions, result });
  return v;
}

afterAll(() => {
  const dir = resolve(process.cwd(), '../../../docs/AI智能分析/HSE-LEGACY-HAZARD-SAFE-CLOSURE-FIX-09/evidence');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    resolve(dir, 'fix09-frontend-evidence.json'),
    JSON.stringify(
      {
        suite: 'HSE-LEGACY-HAZARD-SAFE-CLOSURE-FIX-09-FRONTEND',
        generatedAt: new Date().toISOString(),
        totalCases: RESULTS.length,
        cases: RESULTS,
      },
      null,
      2,
    ),
    'utf8',
  );
});

describe('FIX-09 复查/关闭入口的状态 + 权限双重门禁', () => {
  it('默认无权限（仅传 status）：四状态及异常状态全部 fail-closed', () => {
    for (const s of ['discovered', 'processing', 'pending_review', 'closed', 'unknown_status']) {
      const v = capture('default-no-permission', s, []);
      expect(v.canReviewWrite).toBe(false);
      expect(v.canDirectClose).toBe(false);
    }
  });

  it('普通编辑权限不得打开复查/关闭入口', () => {
    const v = capture('ordinary-edit-permission', 'pending_review', ['hse:hazard:update']);
    expect(v.canReviewWrite).toBe(false);
    expect(v.canDirectClose).toBe(false);
  });

  it('持 review 权限且 pending_review：仅复查入口可见', () => {
    const v = capture('review-permission-pending', 'pending_review', [REVIEW]);
    expect(v.canReviewWrite).toBe(true);
    expect(v.canDirectClose).toBe(false);
    for (const s of ['discovered', 'processing', 'closed']) {
      expect(capture('review-permission-other-status', s, [REVIEW]).canReviewWrite).toBe(false);
    }
  });

  it('持 close 权限且 pending_review：仅关闭入口可见', () => {
    const v = capture('close-permission-pending', 'pending_review', [CLOSE]);
    expect(v.canDirectClose).toBe(true);
    expect(v.canReviewWrite).toBe(false);
    for (const s of ['discovered', 'processing', 'closed']) {
      expect(capture('close-permission-other-status', s, [CLOSE]).canDirectClose).toBe(false);
    }
  });

  it('closed 状态即使持全部权限也不可复查/关闭（不可回退/重复）', () => {
    const v = capture('closed-with-all-permissions', 'closed', [REVIEW, CLOSE]);
    expect(v.canReviewWrite).toBe(false);
    expect(v.canDirectClose).toBe(false);
  });

  it('普通编辑边界保持：仅 discovered/processing 可编辑，pending_review/closed 只读', () => {
    expect(capture('edit-boundary', 'discovered', []).canEdit).toBe(true);
    expect(capture('edit-boundary', 'processing', []).canEdit).toBe(true);
    expect(capture('edit-boundary', 'pending_review', []).canEdit).toBe(false);
    expect(capture('edit-boundary', 'closed', []).canEdit).toBe(false);
  });

  it('authority 口径核对：角色码不得作为权限依据（accessCodes 只返回角色码）', () => {
    // /api/auth/codes（vben-compat.js:71-81）返回角色码；权限判断必须使用
    // /api/user/info 的 permissions。因此仅传角色码时必须 fail-closed。
    for (const role of ['system_admin', 'admin', 'safety_manager', 'hse_manager']) {
      const v = capture('role-code-is-not-permission', 'pending_review', [role]);
      expect(v.canReviewWrite).toBe(false);
      expect(v.canDirectClose).toBe(false);
    }
  });

  it('非授权角色码不打开复查/关闭入口（既有角色可见性不变）', () => {
    for (const role of ['manager', 'township_manager', 'supervisor', 'viewer', 'employee', 'grid_inspector']) {
      const v = capture('unauthorized-role-code', 'pending_review', [role]);
      expect(v.canReviewWrite).toBe(false);
      expect(v.canDirectClose).toBe(false);
    }
  });
});
