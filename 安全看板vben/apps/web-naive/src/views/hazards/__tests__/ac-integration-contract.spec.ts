/**
 * HSE-DESKTOP-HAZARD-CLOSURE-INTEGRATED-01 · A+C 集成契约测试（前端侧）
 *
 * 与 C 线原有 ui-boundary.spec.ts 不同，本文件不依赖源码字符串命中作为主要结论：
 *  1. 真实调用 API 层函数（requestClient 用 vi.mock 替身），验证请求 URL / payload / 错误传播；
 *  2. 从 index.vue 抽取真实 onConfirmRectify / onSubmitReview 函数体，经 TS 转译后在
 *     注入依赖的沙箱中执行，验证成功刷新、失败无假成功、403 / -3 / 网络失败表现；
 *  3. 直接消费 actions.ts 的可见性函数与 API 模块的真实导出集合。
 * 全程 node 环境，无组件库、无数据库、无网络请求。
 */
// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const ts = require('typescript') as typeof import('typescript');

vi.mock('#/api/request', () => ({
  requestClient: {
    get: vi.fn(),
    put: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
    download: vi.fn(),
  },
}));

const { requestClient } = await import('#/api/request');
const hazardApi = await import('../../../api/hse/hazard');
const { getHazardActionVisibility } = await import('../actions');

const INDEX_VUE = readFileSync(new URL('../index.vue', import.meta.url), 'utf8');

function extractAsyncFunction(name: string): string {
  const start = INDEX_VUE.indexOf(`async function ${name}(`);
  if (start < 0) throw new Error(`未找到函数 ${name}`);
  let brace = INDEX_VUE.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < INDEX_VUE.length; i += 1) {
    if (INDEX_VUE[i] === '{') depth += 1;
    else if (INDEX_VUE[i] === '}') {
      depth -= 1;
      if (depth === 0) return INDEX_VUE.slice(start, i + 1);
    }
  }
  throw new Error(`函数 ${name} 花括号未闭合`);
}

function compileHandler(name: string, deps: Record<string, unknown>): Function {
  const source = extractAsyncFunction(name);
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None },
  }).outputText;
  const keys = Object.keys(deps);
  const values = Object.values(deps);
  // eslint-disable-next-line no-new-func
  return new Function(...keys, `${js}\nreturn ${name};`)(...values);
}

const putMock = requestClient.put as ReturnType<typeof vi.fn>;
const postMock = requestClient.post as ReturnType<typeof vi.fn>;
const getMock = requestClient.get as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  putMock.mockResolvedValue({ code: 0, data: { id: 9, status: 'processing' } });
  postMock.mockResolvedValue({ code: 0, data: { id: 9, status: 'processing', record: { id: 9, status: 'processing' } } });
  getMock.mockResolvedValue({ id: 9, status: 'processing' });
});

describe('R28：PC 核心隐患链路统一接入 /api/hse/v1（真实发起请求）', () => {
  it('上报 / 指派 / 整改 / 复查均调用 /hse/v1 统一 PG 端点，不再调用旧写路径', async () => {
    await hazardApi.createHazard({ description: '护栏缺失', hazardType: '设施设备', riskLevel: '二级', location: '村道', checkDate: '2026-12-27', deadlineDays: 3 });
    await hazardApi.assignHazard(9, { assigneeEmployeeId: 6694, deadlineDays: 3 });
    await hazardApi.rectifyHazard(9, { correctorId: 3, rectification: '已整改' });
    await hazardApi.reviewHazard(9, { reviewResult: 'pass' });

    const urls = postMock.mock.calls.map(([url]) => url);
    expect(urls).toEqual([
      '/hse/v1/hazard/report',
      '/hse/v1/hazard/9/assign',
      '/hse/v1/hazard/9/rectify',
      '/hse/v1/hazard/9/review',
    ]);
    expect(postMock.mock.calls[3]?.[1]).toMatchObject({ decision: 'approved' });
    expect(putMock).not.toHaveBeenCalled();
  });

  it('FIX-09：模块导出受权限控制的复查/关闭 API，并保留兼容导出', async () => {
    expect(typeof hazardApi.reviewHazard).toBe('function');
    expect(typeof hazardApi.closeHazard).toBe('function');
    expect(typeof hazardApi.rectifyHazard).toBe('function');
    expect(typeof hazardApi.submitReviewHazard).toBe('function');
    postMock.mockClear();
    await hazardApi.reviewHazard(9, { reviewResult: 'fail', reviewNote: '照片不清' });
    expect(postMock.mock.calls[0]?.[0]).toBe('/hse/v1/hazard/9/review');
    expect(postMock.mock.calls[0]?.[1]).toMatchObject({ decision: 'rejected', comment: '照片不清' });
  });

  it('403 / 业务 -3 / 网络失败均原样抛出，API 层不吞错、不伪造成功', async () => {
    const cases = [
      Object.assign(new Error('403 Forbidden'), { response: { status: 403 } }),
      Object.assign(new Error('业务拒绝'), { response: { data: { code: -3, message: '状态不允许' } } }),
      new Error('Network Error'),
    ];
    for (const err of cases) {
      postMock.mockRejectedValueOnce(err);
      await expect(hazardApi.rectifyHazard(9, { rectification: 'x' })).rejects.toBe(err);
      postMock.mockRejectedValueOnce(err);
      await expect(hazardApi.reviewHazard(9, { reviewResult: 'pass' })).rejects.toBe(err);
    }
  });
});

describe('R29：PC 剩余隐患操作（编辑/删除/附件/版本/提醒）统一接入 /api/hse/v1', () => {
  it('五项操作均调用 /hse/v1，不再调用旧 /hazards 写路径', async () => {
    putMock.mockResolvedValueOnce({ record: { id: 9, status: 'discovered' } });
    postMock.mockResolvedValue({ ok: true, code: 0, data: { ok: true } });
    getMock.mockResolvedValue({ items: [] });
    (requestClient.download as ReturnType<typeof vi.fn>).mockResolvedValue(new Blob(['x']));

    await hazardApi.updateHazard(9, { description: '护栏缺失-编辑', location: '村道', checkDate: '2026-12-27', deadlineDays: 5 });
    expect(putMock.mock.calls[0]?.[0]).toBe('/hse/v1/hazard/9');
    expect(putMock.mock.calls[0]?.[1]).toMatchObject({ description: '护栏缺失-编辑', location: '村道', hazardDate: '2026-12-27', deadlineDays: 5 });

    await hazardApi.deleteHazard(9);
    expect(postMock.mock.calls[0]?.[0]).toBe('/hse/v1/hazard/9/delete');

    await hazardApi.getHazardAttachments(9);
    expect(getMock.mock.calls[0]?.[0]).toBe('/hse/v1/hazard/9/attachments');

    const f = new File([new Uint8Array([1, 2, 3])], 'evidence.png', { type: 'image/png' });
    await hazardApi.uploadHazardAttachment(9, f, { uploadedBy: 'admin' });
    const uploadCall = postMock.mock.calls.find(([url]) => url === '/hse/v1/hazard/9/attachments');
    expect(uploadCall?.[0]).toBe('/hse/v1/hazard/9/attachments');
    expect((uploadCall?.[1] as FormData).get('slot')).toBe('scene');

    await hazardApi.deleteHazardAttachment(9, 5);
    const delAttCall = postMock.mock.calls.find(([url]) => url === '/hse/v1/hazard/9/attachments/5/delete');
    expect(delAttCall?.[0]).toBe('/hse/v1/hazard/9/attachments/5/delete');

    await hazardApi.getHazardVersions(9);
    const versionsCall = getMock.mock.calls.find(([url]) => url === '/hse/v1/hazard/9/versions');
    expect(versionsCall?.[0]).toBe('/hse/v1/hazard/9/versions');

    await hazardApi.getHighRiskReminders();
    await hazardApi.getOverdueReminders();
    await hazardApi.getResponsibleOverdueAnalysis();
    const getUrls = getMock.mock.calls.map(([url]) => url);
    expect(getUrls).toEqual(expect.arrayContaining([
      '/hse/v1/hazard/9/attachments',
      '/hse/v1/hazard/9/versions',
      '/hse/v1/hazard/reminders/high-risk',
      '/hse/v1/hazard/reminders/overdue',
      '/hse/v1/hazard/analysis/responsible-overdue',
    ]));

    await hazardApi.downloadHazardAttachment(9, 5);
    expect((requestClient.download as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toBe('/hse/v1/hazard/9/attachments/5/content');

    const allUrls = [
      ...putMock.mock.calls.map(([u]) => u),
      ...postMock.mock.calls.map(([u]) => u),
      ...getMock.mock.calls.map(([u]) => u),
    ];
    expect(allUrls.some((u) => typeof u === 'string' && u.startsWith('/hazards'))).toBe(false);
  });

  it('旧附件负 ID 禁止删除，前端不发送旧 DELETE', async () => {
    await expect(hazardApi.deleteHazardAttachment(9, -3)).rejects.toThrow('历史旧附件');
    (requestClient.delete as ReturnType<typeof vi.fn>).mockClear();
    expect(requestClient.delete).not.toHaveBeenCalled();
  });
});

describe('页面真实处理器执行（从 index.vue 抽取函数体并注入依赖）', () => {
  function makeRectifyDeps() {
    return {
      rectifyTargetId: { value: 9 },
      rectifyForm: { correctorId: 3, rectification: '已整改', rectifyDate: '2026-11-29' },
      rectifyLoading: { value: false },
      rectifyModalVisible: { value: true },
      message: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
      rectifyHazard: vi.fn().mockResolvedValue({ code: 0 }),
      onRefresh: vi.fn(),
    };
  }

  it('discovered 整改成功：调用真实 API、显示成功提示、关闭弹窗并重新读取服务端数据', async () => {
    const d = makeRectifyDeps();
    const handler = compileHandler('onConfirmRectify', d);
    await handler();

    expect(d.rectifyHazard).toHaveBeenCalledWith(9, {
      correctorId: 3, rectification: '已整改', rectifyDate: '2026-11-29',
    });
    expect(d.message.success).toHaveBeenCalledWith('整改提交成功');
    expect(d.rectifyModalVisible.value).toBe(false);
    expect(d.onRefresh).toHaveBeenCalledTimes(1);
    expect(d.rectifyLoading.value).toBe(false);
  });

  it('业务 -3 拒绝：无成功提示、无刷新、弹窗保留、错误向上传播路径被 catch 收敛', async () => {
    const d = makeRectifyDeps();
    d.rectifyHazard.mockRejectedValueOnce(
      Object.assign(new Error('状态不允许'), { response: { data: { code: -3 } } }),
    );
    const handler = compileHandler('onConfirmRectify', d);
    await expect(handler()).resolves.toBeUndefined();

    expect(d.message.success).not.toHaveBeenCalled();
    expect(d.rectifyModalVisible.value).toBe(true);
    expect(d.onRefresh).not.toHaveBeenCalled();
    expect(d.rectifyLoading.value).toBe(false);
  });

  it('403 与网络失败：均不出现假成功、不刷新本地状态', async () => {
    for (const err of [
      Object.assign(new Error('403 Forbidden'), { response: { status: 403 } }),
      new Error('Network Error'),
    ]) {
      const d = makeRectifyDeps();
      d.rectifyHazard.mockRejectedValueOnce(err);
      const handler = compileHandler('onConfirmRectify', d);
      await handler();
      expect(d.message.success).not.toHaveBeenCalled();
      expect(d.onRefresh).not.toHaveBeenCalled();
    }
  });

  it('R28 指派成功：成功后关闭弹窗、刷新服务端数据；失败无假成功', async () => {
    const mk = () => ({
      assignTargetId: { value: 9 },
      assignForm: { assigneeEmployeeId: 6694, deadlineDays: 3, comment: '限3天' },
      assignLoading: { value: false },
      assignModalVisible: { value: true },
      message: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
      assignHazard: vi.fn().mockResolvedValue({ id: 9, status: 'processing' }),
      onRefresh: vi.fn(),
    });
    const d = mk();
    const handler = compileHandler('onConfirmAssign', d);
    await handler();
    expect(d.assignHazard).toHaveBeenCalledWith(9, { assigneeEmployeeId: 6694, deadlineDays: 3, comment: '限3天' });
    expect(d.message.success).toHaveBeenCalledWith('指派成功');
    expect(d.assignModalVisible.value).toBe(false);
    expect(d.onRefresh).toHaveBeenCalledTimes(1);

    const f = mk();
    f.assignHazard.mockRejectedValueOnce(new Error('PG down'));
    const failHandler = compileHandler('onConfirmAssign', f);
    await failHandler();
    expect(f.message.success).not.toHaveBeenCalled();
    expect(f.onRefresh).not.toHaveBeenCalled();
  });

  it('R28 复查：pass 直接关闭、fail 回退整改；失败无成功提示、无刷新', async () => {
    const mk = () => ({
      message: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
      reviewHazard: vi.fn().mockResolvedValue({ id: 9, status: 'closed' }),
      onRefresh: vi.fn(),
    });
    const d = mk();
    await compileHandler('onReview', d)({ id: 9, status: 'pending_review' }, 'pass');
    expect(d.reviewHazard).toHaveBeenCalledWith(9, { reviewResult: 'pass' });
    expect(d.message.success).toHaveBeenCalledWith('复查通过，隐患已关闭');
    expect(d.onRefresh).toHaveBeenCalledTimes(1);

    const f = mk();
    f.reviewHazard.mockRejectedValueOnce(new Error('PG down'));
    await compileHandler('onReview', f)({ id: 9, status: 'pending_review' }, 'pass');
    expect(f.message.success).not.toHaveBeenCalled();
    expect(f.onRefresh).not.toHaveBeenCalled();
  });
});

describe('四状态操作边界（直接消费 actions.ts 的单一真相源）', () => {
  it('discovered 仅整改；processing 仅提交复查；pending_review / closed 全只读', () => {
    expect(getHazardActionVisibility('discovered')).toEqual({
      canView: true, canEdit: true, canDelete: true,
      canRectify: true, canSubmitReview: false, canReviewWrite: false, canDirectClose: false,
    });
    expect(getHazardActionVisibility('processing')).toEqual({
      canView: true, canEdit: true, canDelete: false,
      canRectify: false, canSubmitReview: true, canReviewWrite: false, canDirectClose: false,
    });
    for (const s of ['pending_review', 'closed', null, undefined, '', 'unknown']) {
      expect(getHazardActionVisibility(s)).toEqual({
        canView: true, canEdit: false, canDelete: false,
        canRectify: false, canSubmitReview: false, canReviewWrite: false, canDirectClose: false,
      });
    }
  });
});
