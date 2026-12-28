/**
 * 业务数据异步状态（B 线：数据可用性闭环）
 *
 * 六态：idle / loading / success / empty / forbidden / unavailable（多数据源额外聚合为 partial）。
 * 目标：接口失败时不得把缺省值伪装成真实的 0 或空列表。
 *
 * 约定：
 * - 401 交给全局登录/刷新逻辑处理，本 composable 不渲染局部错误态（状态回到 idle）。
 * - 403 → forbidden；网络错误 / 超时 / 5xx / 业务错误 → unavailable。
 * - 请求成功但业务数据为空 → empty（真实空态）。
 * - 只有 success/empty 状态下读取到的数值 0 才是真实 0（isRealZero/displayMetric）。
 */
import { computed, reactive, ref } from 'vue';

export type AsyncStatus =
  | 'empty'
  | 'forbidden'
  | 'idle'
  | 'loading'
  | 'partial'
  | 'success'
  | 'unavailable';

export type AsyncFailureStatus = 'forbidden' | 'unavailable';

export interface AsyncFailureDetail {
  key: string;
  label: string;
  message: string;
  status: AsyncFailureStatus;
}

export interface AsyncStateOptions<T> {
  /** 业务空判定：仅用于 success 响应；默认 null/undefined 与空数组视为空 */
  isEmpty?: (data: T) => boolean;
  initialData?: null | T;
  /** 无权限提示 */
  forbiddenMessage?: string;
  /** 接口不可用提示 */
  unavailableMessage?: string;
}

export interface AsyncState<T = unknown> {
  status: AsyncStatus;
  data: null | T;
  error: null | string;
  loading: boolean;
  isForbidden: boolean;
  isUnavailable: boolean;
  isEmpty: boolean;
  isSuccess: boolean;
  load: (fetcher?: () => Promise<T>) => Promise<AsyncStatus>;
  retry: () => Promise<AsyncStatus>;
  reset: () => void;
}

export interface AsyncSourceDefinition<T = unknown> {
  fetcher: () => Promise<T>;
  label?: string;
  isEmpty?: (data: T) => boolean;
  forbiddenMessage?: string;
  unavailableMessage?: string;
}

export interface AsyncSourcesState<K extends string = string> {
  status: AsyncStatus;
  loading: boolean;
  failures: AsyncFailureDetail[];
  isPartial: boolean;
  isForbidden: boolean;
  isUnavailable: boolean;
  isSuccess: boolean;
  isAllEmpty: boolean;
  /** 以调用处 definitions 的键集合作为精确键类型，避免模板按已知源名访问时被推断为可能 undefined */
  sources: Record<K, AsyncState<any>>;
  loadAll: () => Promise<AsyncStatus>;
  reloadFailed: () => Promise<AsyncStatus>;
  reload: (key: string) => Promise<AsyncStatus>;
}

export interface AsyncErrorClassification {
  message: string;
  status: 'forbidden' | 'idle' | 'unavailable';
}

export interface AsyncMetricOptions {
  missing?: string;
  unavailable?: string;
}

export interface AsyncStatusMeta {
  canRetry: boolean;
  description: string;
  kind: AsyncStatus;
  title: string;
}

export function defaultIsEmpty(data: unknown): boolean {
  if (data === null || data === undefined) return true;
  if (Array.isArray(data)) return data.length === 0;
  return false;
}

function isCanceledError(error: any): boolean {
  return (
    error?.code === 'ERR_CANCELED' ||
    error?.name === 'CanceledError' ||
    error?.__CANCEL__ === true
  );
}

function extractBackendMessage(error: any): string {
  const responseData = error?.response?.data;
  if (responseData && typeof responseData === 'object') {
    const msg = responseData.error ?? responseData.message;
    if (typeof msg === 'string' && msg.trim()) return msg;
  }
  // 部分封装把业务错误信息放在 error.message（如未绑定员工身份）。
  const directMessage = error?.message;
  if (
    typeof directMessage === 'string' &&
    directMessage.trim() &&
    !/Network Error|timeout|Failed to fetch|Request failed with status code/i.test(
      directMessage,
    )
  ) {
    return directMessage;
  }
  return '';
}

/** 将请求异常归类为六态中的 forbidden / unavailable（401 与取消归为 idle，交由全局处理）。 */
export function classifyAsyncError(
  error: unknown,
  fallback?: { forbiddenMessage?: string; unavailableMessage?: string },
): AsyncErrorClassification {
  const err: any = error;
  if (isCanceledError(err)) {
    return { status: 'idle', message: '请求已取消' };
  }

  // 部分请求封装把 HTTP 状态放入 error.code（如 403），需与 response.status 一并识别。
  const rawCode = Number(err?.code);
  const codeStatus =
    Number.isFinite(rawCode) && rawCode >= 400 && rawCode < 600
      ? rawCode
      : undefined;
  const statusCode = Number(err?.response?.status ?? err?.status ?? codeStatus);
  const backendMessage = extractBackendMessage(err);
  const messageText = typeof err?.message === 'string' ? err.message : '';

  // 401 由全局 authenticateResponseInterceptor / 登录弹窗处理
  if (statusCode === 401) {
    return { status: 'idle', message: '登录状态已失效' };
  }
  if (statusCode === 403) {
    return {
      status: 'forbidden',
      message:
        backendMessage ||
        fallback?.forbiddenMessage ||
        '无权限访问该数据，请联系管理员开通权限',
    };
  }

  const isNetworkError =
    !err?.response &&
    (!Number.isFinite(statusCode) || statusCode === 0) &&
    (messageText.includes('Network Error') ||
      messageText.includes('timeout') ||
      messageText.includes('Failed to fetch') ||
      err?.code === 'ERR_NETWORK' ||
      err?.code === 'ECONNABORTED');

  if (isNetworkError) {
    return {
      status: 'unavailable',
      message:
        fallback?.unavailableMessage ||
        '网络异常或后端服务不可用，请稍后重试',
    };
  }

  if (statusCode >= 500) {
    return {
      status: 'unavailable',
      message:
        backendMessage ||
        fallback?.unavailableMessage ||
        '服务端异常，数据接口暂时不可用',
    };
  }

  return {
    status: 'unavailable',
    message:
      backendMessage ||
      fallback?.unavailableMessage ||
      (statusCode === 404
        ? '数据接口不存在或已下线'
        : '数据接口暂时不可用，请稍后重试'),
  };
}

/** 只有成功/空态请求返回的 0 才是真实 0；失败态一律不可用。 */
export function isRealZero(status: AsyncStatus, value: unknown): boolean {
  return (
    isMetricAvailable(status) &&
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value === 0
  );
}

export function isMetricAvailable(status: AsyncStatus): boolean {
  return status === 'success' || status === 'empty';
}

/**
 * 统计值展示：成功返回有限/有效 number → 原值，string → 原值；字段缺失/NaN/非可展示标量 → missing（默认 '-'）；
 * 失败/无权限 → unavailable（默认 '不可用'）。返回类型恒为 string | number，符合统计卡片 :value 契约。
 */
export function displayMetric(
  status: AsyncStatus,
  value: unknown,
  options: AsyncMetricOptions = {},
): string | number {
  const unavailable = options.unavailable ?? '不可用';
  const missing = options.missing ?? '-';
  if (!isMetricAvailable(status)) return unavailable;
  if (typeof value === 'number') return Number.isNaN(value) ? missing : value;
  if (typeof value === 'string') return value;
  return missing;
}

export function getAsyncStatusMeta(
  status: AsyncStatus,
  options: {
    emptyText?: string;
    error?: null | string;
    loadingText?: string;
    partialText?: string;
  } = {},
): AsyncStatusMeta {
  switch (status) {
    case 'empty': {
      return {
        kind: status,
        title: '暂无数据',
        description: options.emptyText || '当前条件下没有可展示的数据',
        canRetry: false,
      };
    }
    case 'forbidden': {
      return {
        kind: status,
        title: '无权限访问',
        description: options.error || '当前账号无权限查看该数据',
        canRetry: false,
      };
    }
    case 'loading': {
      return {
        kind: status,
        title: '加载中',
        description: options.loadingText || '正在获取数据…',
        canRetry: false,
      };
    }
    case 'partial': {
      return {
        kind: status,
        title: '部分数据源不可用',
        description: options.partialText || '部分模块加载失败，已完成加载的模块正常展示',
        canRetry: true,
      };
    }
    case 'unavailable': {
      return {
        kind: status,
        title: '数据接口不可用',
        description: options.error || '网络异常或服务端错误，请稍后重试',
        canRetry: true,
      };
    }
    default: {
      return {
        kind: status,
        title: '',
        description: '',
        canRetry: false,
      };
    }
  }
}

export function useAsyncState<T = unknown>(
  fetcher: () => Promise<T>,
  options: AsyncStateOptions<T> = {},
): AsyncState<T> {
  const status = ref<AsyncStatus>('idle');
  const data = ref<null | T>(options.initialData ?? null) as {
    value: null | T;
  };
  const error = ref<null | string>(null);

  let lastFetcher: () => Promise<T> = fetcher;
  let requestSeq = 0;

  const isEmptyCheck = options.isEmpty ?? defaultIsEmpty;

  async function load(nextFetcher?: () => Promise<T>): Promise<AsyncStatus> {
    if (nextFetcher) lastFetcher = nextFetcher;
    const seq = ++requestSeq;
    status.value = 'loading';
    error.value = null;

    try {
      const result = await lastFetcher();
      if (seq !== requestSeq) return status.value;
      data.value = result;
      status.value = isEmptyCheck(result) ? 'empty' : 'success';
    } catch (err) {
      if (seq !== requestSeq) return status.value;
      const classified = classifyAsyncError(err, options);
      // 401 / 主动取消：交给全局登录逻辑，不展示局部错误
      if (classified.status === 'idle') {
        status.value = 'idle';
        error.value = null;
        return status.value;
      }
      data.value = null;
      status.value = classified.status;
      error.value = classified.message;
    }
    return status.value;
  }

  function retry() {
    return load();
  }

  function reset() {
    requestSeq += 1;
    status.value = 'idle';
    data.value = options.initialData ?? null;
    error.value = null;
  }

  return reactive({
    status,
    data,
    error,
    loading: computed(() => status.value === 'loading'),
    isForbidden: computed(() => status.value === 'forbidden'),
    isUnavailable: computed(() => status.value === 'unavailable'),
    isEmpty: computed(() => status.value === 'empty'),
    isSuccess: computed(() => status.value === 'success'),
    load,
    retry,
    reset,
  }) as unknown as AsyncState<T>;
}

function aggregateStatus(list: AsyncStatus[]): AsyncStatus {
  if (list.length === 0) return 'idle';
  if (list.some((s) => s === 'loading')) return 'loading';
  if (list.every((s) => s === 'idle')) return 'idle';

  const available = list.filter((s) => s === 'success' || s === 'empty');
  if (available.length === list.length) {
    return list.every((s) => s === 'empty') ? 'empty' : 'success';
  }
  if (available.length > 0) return 'partial';
  if (list.every((s) => s === 'forbidden')) return 'forbidden';
  return 'unavailable';
}

/**
 * 多数据源：逐源记录 success/empty/forbidden/unavailable，任一源失败不阻断其他源。
 * 全部成功 → success/empty；部分成功 → partial；全部失败 → forbidden/unavailable。
 */
export function useAsyncSources<K extends string>(
  definitions: Record<K, AsyncSourceDefinition<any>>,
): AsyncSourcesState<K> {
  const sourceKeys = Object.keys(definitions) as K[];
  const sources: Record<string, AsyncState<any>> = {};
  for (const key of sourceKeys) {
    const def = definitions[key]!;
    sources[key] = useAsyncState(def.fetcher, {
      isEmpty: def.isEmpty,
      forbiddenMessage: def.forbiddenMessage,
      unavailableMessage: def.unavailableMessage,
    });
  }

  // 用 reactive 包裹，保证 sources 内部 ref 在模板中自动解包
  const state = reactive({
    sources,
    loadAll,
    reloadFailed,
    reload,
  });

  const status = computed<AsyncStatus>(() =>
    aggregateStatus(sourceKeys.map((key) => sources[key]!.status)),
  );

  const failures = computed<AsyncFailureDetail[]>(() =>
    sourceKeys
      .map((key) => {
        const source = sources[key]!;
        if (source.status !== 'forbidden' && source.status !== 'unavailable') {
          return null;
        }
        return {
          key,
          label: definitions[key]?.label || key,
          message: source.error || '',
          status: source.status,
        } as AsyncFailureDetail;
      })
      .filter((item): item is AsyncFailureDetail => item !== null),
  );

  async function loadAll(): Promise<AsyncStatus> {
    // 每个 source.load 内部已捕获异常，allSettled 再做一层兜底
    await Promise.allSettled(sourceKeys.map((key) => sources[key]!.load()));
    return status.value;
  }

  async function reload(key: string): Promise<AsyncStatus> {
    const source = sources[key];
    if (!source) return status.value;
    await source.load();
    return status.value;
  }

  async function reloadFailed(): Promise<AsyncStatus> {
    const targets = sourceKeys.filter((key) => {
      const s = sources[key]!.status;
      return s === 'forbidden' || s === 'unavailable' || s === 'idle';
    });
    await Promise.allSettled(targets.map((key) => sources[key]!.load()));
    return status.value;
  }

  return reactive({
    status,
    loading: computed(() => status.value === 'loading'),
    failures,
    isPartial: computed(() => status.value === 'partial'),
    isForbidden: computed(() => status.value === 'forbidden'),
    isUnavailable: computed(() => status.value === 'unavailable'),
    isSuccess: computed(() => status.value === 'success'),
    isAllEmpty: computed(() => status.value === 'empty'),
    sources: state.sources,
    loadAll,
    reloadFailed,
    reload,
  }) as unknown as AsyncSourcesState<K>;
}
