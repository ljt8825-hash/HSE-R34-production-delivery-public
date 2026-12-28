/**
 * 业务错误归一化（E 线：跨模块操作体验收口）
 *
 * 后端约定：HTTP 2xx + body.code !== 0 表示业务失败（如重复关联、状态不允许、权限外的业务校验）。
 * Vben 的 defaultResponseInterceptor 对这类响应会抛出 AxiosResponse 本身，
 * 该对象没有 message 字段，页面 `catch (e) { message.error(e.message || '操作失败') }`
 * 只能显示笼统兜底文案，丢失后端真实阻断原因。
 *
 * 本函数把这类异常转换为带 message 的 Error（保留 response/data/code），
 * 使各业务页面的失败提示能够直接展示服务端业务原因。
 * 非业务错误（真实 HTTP 4xx/5xx、网络错误、取消等）原样返回，不改变既有处理链路。
 */

function readBodyMessage(body: any): string {
  const raw = body?.message ?? body?.error;
  return typeof raw === 'string' && raw.trim() ? raw : '';
}

/**
 * 从后端错误响应中提取对用户最有价值的原因。
 *
 * 参数校验失败时（HTTP 400），后端统一 message 为“请求参数校验失败”，
 * 真正的字段原因在 errors[0].message（如“整改措施不能为空”）。
 * 此处优先返回字段级原因，避免用户只看到笼统的“校验失败”。
 */
export function resolveResponseErrorMessage(body: any): string {
  const firstIssue = Array.isArray(body?.errors) ? body.errors[0] : null;
  const issueMessage = firstIssue?.message;
  if (typeof issueMessage === 'string' && issueMessage.trim()) {
    // 后端 zod 文案已包含中文字段名（如“整改措施不能为空”），
    // 不再拼接技术字段路径（measure 等），避免向业务用户暴露英文键名。
    return issueMessage.trim();
  }
  return readBodyMessage(body);
}

export function normalizeBusinessError(error: any): any {
  const response = error?.response ?? error;
  const body = response?.data;
  const status = Number(response?.status);

  const isBusinessFailure =
    body &&
    typeof body === 'object' &&
    Number.isFinite(status) &&
    status >= 200 &&
    status < 300 &&
    Object.prototype.hasOwnProperty.call(body, 'code') &&
    body.code !== 0;

  if (!isBusinessFailure) {
    return error;
  }

  const normalized: any = new Error(
    resolveResponseErrorMessage(body) || '操作失败，请稍后重试',
  );
  normalized.code = body.code;
  normalized.response = response;
  normalized.data = body.data;
  normalized.isBusinessError = true;
  return normalized;
}
