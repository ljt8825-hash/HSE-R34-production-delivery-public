import { describe, expect, it } from 'vitest';

import {
  displayMetric,
  isRealZero,
  useAsyncSources,
  useAsyncState,
} from '../useAsyncState';

function httpError(status: number) {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    response: { status, data: {} },
  });
}

describe('useAsyncState 六态数据可用性', () => {
  it('成功空列表 → empty，不显示为有数据', async () => {
    const state = useAsyncState(async () => []);
    const status = await state.load();

    expect(status).toBe('empty');
    expect(state.status).toBe('empty');
    expect(state.isEmpty).toBe(true);
    expect(state.error).toBeNull();
  });

  it('成功返回真实 0 → success，0 正常显示', async () => {
    const state = useAsyncState(async () => ({ value: 0 }));
    await state.load();

    expect(state.status).toBe('success');
    expect(isRealZero(state.status, 0)).toBe(true);
    expect(displayMetric(state.status, 0)).toBe(0);
    expect(displayMetric(state.status, 12)).toBe(12);
  });

  it('成功但字段缺失 → "-"，不伪装为 0', async () => {
    const state = useAsyncState(async () => ({ value: undefined }));
    await state.load();

    expect(state.status).toBe('success');
    expect(displayMetric(state.status, undefined)).toBe('-');
  });

  it('403 → forbidden，并显示无权限而非 0', async () => {
    const state = useAsyncState(async () => {
      throw httpError(403);
    });
    await state.load();

    expect(state.status).toBe('forbidden');
    expect(state.isForbidden).toBe(true);
    expect(state.error).toContain('无权限');
    expect(displayMetric(state.status, 0)).toBe('不可用');
  });

  it('500 → unavailable', async () => {
    const state = useAsyncState(async () => {
      throw httpError(500);
    });
    await state.load();

    expect(state.status).toBe('unavailable');
    expect(state.isUnavailable).toBe(true);
    expect(displayMetric(state.status, 0)).toBe('不可用');
  });

  it('网络错误 → unavailable', async () => {
    const state = useAsyncState(async () => {
      throw Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' });
    });
    await state.load();

    expect(state.status).toBe('unavailable');
    expect(state.isUnavailable).toBe(true);
  });

  it('401 交给全局登录处理，不展示局部 forbidden/unavailable', async () => {
    const state = useAsyncState(async () => {
      throw httpError(401);
    });
    await state.load();

    expect(state.status).toBe('idle');
    expect(state.error).toBeNull();
  });
});

describe('useAsyncSources 多数据源聚合', () => {
  it('单源失败聚合为 partial，并逐源记录状态', async () => {
    const sources = useAsyncSources({
      overview: { fetcher: async () => ({ total: 0 }), label: '安全总览' },
      department: {
        fetcher: async () => {
          throw httpError(403);
        },
        label: '部门排名',
      },
      township: { fetcher: async () => ({ list: [] }), label: '乡镇排名' },
    });

    const status = await sources.loadAll();

    expect(status).toBe('partial');
    expect(sources.status).toBe('partial');
    expect(sources.sources.overview.status).toBe('success');
    expect(sources.sources.department.status).toBe('forbidden');
    expect(sources.sources.township.status).toBe('success');
    expect(sources.failures).toHaveLength(1);
    expect(sources.failures[0]?.key).toBe('department');
    expect(sources.failures[0]?.status).toBe('forbidden');
  });

  it('全部成功 → success；全部失败 → unavailable', async () => {
    const okSources = useAsyncSources({
      a: { fetcher: async () => ({ value: 0 }) },
      b: { fetcher: async () => ({ value: 1 }) },
    });
    expect(await okSources.loadAll()).toBe('success');

    const failedSources = useAsyncSources({
      a: {
        fetcher: async () => {
          throw httpError(500);
        },
      },
      b: {
        fetcher: async () => {
          throw Object.assign(new Error('timeout'), { code: 'ECONNABORTED' });
        },
      },
    });
    expect(await failedSources.loadAll()).toBe('unavailable');
    expect(failedSources.failures).toHaveLength(2);
  });

  it('部分空 + 部分成功聚合为 success（空不是失败）', async () => {
    const sources = useAsyncSources({
      emptyList: { fetcher: async () => [] },
      loaded: { fetcher: async () => ({ total: 3 }) },
    });
    await sources.loadAll();

    expect(sources.status).toBe('success');
    expect(sources.sources.emptyList.status).toBe('empty');
    expect(sources.sources.loaded.status).toBe('success');
  });

  it('reloadFailed 仅重试失败源，成功后整体恢复 success', async () => {
    let shouldFail = true;
    const sources = useAsyncSources({
      a: { fetcher: async () => ({ value: 1 }) },
      b: {
        fetcher: async () => {
          if (shouldFail) throw httpError(500);
          return { value: 2 };
        },
      },
    });
    await sources.loadAll();
    expect(sources.status).toBe('partial');

    shouldFail = false;
    await sources.reloadFailed();
    expect(sources.status).toBe('success');
    expect(sources.failures).toHaveLength(0);
  });

  it('displayMetric 返回 string | number：数值/字符串透传、缺失/NaN/非标量回退占位文案、失败态不可用', () => {
    expect(displayMetric('success', 0)).toBe(0);
    expect(displayMetric('success', 42.5)).toBe(42.5);
    expect(displayMetric('success', '98%')).toBe('98%');
    expect(displayMetric('success', null)).toBe('-');
    expect(displayMetric('success', undefined)).toBe('-');
    expect(displayMetric('success', Number.NaN)).toBe('-');
    expect(displayMetric('success', true)).toBe('-');
    expect(displayMetric('success', { n: 1 })).toBe('-');
    expect(displayMetric('success', undefined, { missing: '—' })).toBe('—');
    expect(displayMetric('forbidden', 12, { unavailable: '无权限' })).toBe('无权限');
    expect(displayMetric('unavailable', '12')).not.toBe('12');
  });
});
