/**
 * HSE-DESKTOP-HAZARD-WORKFLOW-UI-BOUNDARY-01 / FIX-09
 * 隐患操作可见性（按状态 + 权限码呈现操作——单一真相源，页面按钮与测试共用）。
 *
 * 统一状态边界：discovered → processing → pending_review → closed；
 * 复查不合格 pending_review → processing（由后端复查入口执行）。
 *
 * 安全限制（FIX-09 调整）：
 *  - getHazardActionVisibility(status) 在不传 permissions 时保持 A/C 线原有 fail-closed：
 *    canReviewWrite: false / canDirectClose: false（默认不展示任何复查写入或关闭按钮）；
 *  - 仅当显式传入的权限码包含 hse:hazard:review / hse:hazard:close 且状态为 pending_review 时，
 *    才展示对应入口；后端同路径另有 requirePermission 专用权限码双保险。
 *  - 整改提交 / 提交复查按现有安全准入展示（discovered / processing）。
 */
export type HazardActionVisibility = {
  canView: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canRectify: boolean;
  canSubmitReview: boolean;
  canReviewWrite: boolean;
  canDirectClose: boolean;
};

export function getHazardActionVisibility(
  status: string | null | undefined,
  permissions: readonly string[] = [],
): HazardActionVisibility {
  // HSE-DESKTOP-HAZARD-UI-BROWSER-AND-EDIT-BOUNDARY-CLOSURE-01：
  // 普通编辑、整改字段编辑、状态流转三类权限分离。
  //  - 普通编辑仅 discovered / processing；pending_review / closed / 异常状态只读；
  //  - 删除仅 discovered（收窄，不放宽；其余状态待业务裁决）；
  //  - 查看在所有状态均可用（含异常状态）。
  // 口径核对：权限判断只认 GET /api/user/info 返回的 permissions（权限码）。
  // GET /api/auth/codes 返回的是角色码，不得作为权限码使用。
  //  - 权限码 hse:hazard:review / hse:hazard:close（userinfo.permissions 口径）
  // 该集合与后端 ROLE_PERMISSIONS_MAP 一致：仅持有对应权限码的角色可见，
  // 不按角色名推断、不为显示而扩权。
  const canReview = permissions.includes('hse:hazard:review');
  const canClose = permissions.includes('hse:hazard:close');
  return {
    canView: true,
    canEdit: status === 'discovered' || status === 'processing',
    canDelete: status === 'discovered',
    canRectify: status === 'discovered',
    canSubmitReview: status === 'processing',
    // FIX-09：复查与关闭必须同时满足“状态 = pending_review”与“持有专用权限码”。
    canReviewWrite: canReview && status === 'pending_review',
    canDirectClose: canClose && status === 'pending_review',
  };
}
