import { describe, expect, it } from 'vitest';

import { normalizeBusinessError, resolveResponseErrorMessage } from '../businessError';

function businessError(body: any, status = 200) {
  // 模拟 defaultResponseInterceptor 抛出的 AxiosResponse（无 message 字段）
  const response: any = { data: body, status };
  response.response = response;
  return response;
}

describe('normalizeBusinessError 业务错误归一化', () => {
  it('HTTP 2xx + code!==0 → Error 携带后端 message', () => {
    const error = normalizeBusinessError(
      businessError({ code: -4, message: '该检查记录已关联隐患，请勿重复创建', data: null }),
    );

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('该检查记录已关联隐患，请勿重复创建');
    expect(error.code).toBe(-4);
    expect(error.isBusinessError).toBe(true);
    expect(error.response.status).toBe(200);
  });

  it('后端仅返回 error 字段 → 同样取到真实原因', () => {
    const error = normalizeBusinessError(businessError({ code: -1, error: '整改措施尚未验证通过' }));
    expect(error.message).toBe('整改措施尚未验证通过');
  });

  it('业务失败但无 message → 使用明确兜底文案而非 undefined', () => {
    const error = normalizeBusinessError(businessError({ code: -1 }));
    expect(error.message).toBe('操作失败，请稍后重试');
  });

  it('真实 HTTP 4xx/5xx 错误保持原样，不改变既有链路', () => {
    const original = Object.assign(new Error('Request failed with status code 403'), {
      response: { status: 403, data: { code: 403, message: '无权限' } },
    });
    expect(normalizeBusinessError(original)).toBe(original);
  });

  it('网络错误（无 response）保持原样', () => {
    const network = new Error('Network Error');
    expect(normalizeBusinessError(network)).toBe(network);
  });

  it('成功响应 code=0 即使被传入也不改写', () => {
    const successBody = businessError({ code: 0, data: { id: 1 } });
    expect(normalizeBusinessError(successBody)).toBe(successBody);
  });
});

describe('resolveResponseErrorMessage 参数校验失败的真实原因', () => {
  it('优先返回 errors[0].message（字段级原因）', () => {
    const body = {
      code: 400,
      message: '请求参数校验失败',
      errors: [{ path: 'measure', message: '整改措施不能为空', code: 'too_small' }],
    };
    expect(resolveResponseErrorMessage(body)).toBe('整改措施不能为空');
  });

  it('无 errors 时回退到 message', () => {
    expect(resolveResponseErrorMessage({ code: -1, message: '该记录已关闭' })).toBe('该记录已关闭');
  });

  it('errors 与 message 都缺失时返回空串（由调用方兜底）', () => {
    expect(resolveResponseErrorMessage({ code: 400 })).toBe('');
    expect(resolveResponseErrorMessage(null)).toBe('');
  });
});
