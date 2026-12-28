/**
 * HSE-DESKTOP-OVERALL-RUNNABLE-VERSION-01 · LINE A 桌面前端可见性回归
 *
 * 覆盖本轮三个可证明的渲染 / 操作缺陷：
 *  1. 安全总览「待闭环隐患」卡颜色拼写 ororange → orange（HseStatCard 颜色表无 ororange，
 *     传入后 colorVar 回落为非法 CSS 色值，图标颜色渲染失败）；
 *  2. 消防设施「设施总数」卡使用服务端全量统计 statTotal，而非当前页行数；
 *  3. 通知中心四个写操作失败时不得伪造成功（旧 catch 内「乐观更新」+ message.success）。
 *
 * 环境：node；不启动服务、不发网络请求。页面函数从 .vue 源码抽取真实函数体，
 * 经 TypeScript 转译后注入依赖执行，验证失败分支的真实行为（非纯字符串断言）。
 */
// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const ts = require('typescript') as typeof import('typescript');

// 兼容从仓库根目录（pnpm run test:unit）或 apps/web-naive 目录启动测试
const WEB_ROOT = process.cwd().endsWith('web-naive')
  ? process.cwd()
  : resolve(process.cwd(), 'apps/web-naive');
const ROOT = resolve(WEB_ROOT, 'src/views');
const SAFETY = readFileSync(resolve(ROOT, 'hse/safety-overview/index.vue'), 'utf8');
const FIRE = readFileSync(resolve(ROOT, 'site/fire-facility/index.vue'), 'utf8');
const NOTIFY = readFileSync(resolve(ROOT, 'hse/notifications/index.vue'), 'utf8');

/** 按花括号配对抽取源码中的 async function 函数体 */
function extractAsyncFunction(src: string, name: string): string {
  const start = src.indexOf(`async function ${name}(`);
  if (start < 0) throw new Error(`未找到函数 ${name}`);
  const brace = src.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`函数 ${name} 花括号未闭合`);
}

function compileAsyncFunction(name: string, src: string, deps: Record<string, unknown>) {
  const js = ts.transpileModule(extractAsyncFunction(src, name), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None },
  }).outputText;
  // eslint-disable-next-line no-new-func
  return new Function(...Object.keys(deps), `${js}\nreturn ${name};`)(
    ...Object.values(deps),
  ) as (...args: any[]) => Promise<void>;
}

describe('LINE A · 安全总览统计卡颜色', () => {
  it('待闭环隐患卡使用 HseStatCard 颜色表内真实存在的 orange', () => {
    const card = SAFETY.match(
      /\{\s*key: 'hazardOpen',[\s\S]*?\n\s*\},/,
    )?.[0];
    expect(card).toBeDefined();
    expect(card).toContain("color: 'orange'");
    expect(card).not.toContain('ororange');
    // HseStatCard.colorVar 映射表不存在 ororange：传入非法色值会回落成非法 CSS
    expect(SAFETY).not.toContain("'ororange'");
  });
});

describe('LINE A · 消防设施统计卡总数口径', () => {
  it('设施总数取服务端全量统计 statTotal，而非当前页行数 expiryStats.total', () => {
    // 抽取 statItems 的数组字面量并真实求值，注入不同的服务端总数与当前页行数
    const start = FIRE.indexOf('const statItems = computed(() => [');
    expect(start).toBeGreaterThan(-1);
    const open = FIRE.indexOf('[', start);
    let depth = 0;
    let end = -1;
    for (let i = open; i < FIRE.length; i += 1) {
      if (FIRE[i] === '[') depth += 1;
      else if (FIRE[i] === ']') {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    expect(end).toBeGreaterThan(open);
    const decl = FIRE.slice(open, end + 1);
    // eslint-disable-next-line no-new-func
    const build = new Function('statTotal', 'expiryStats', `return ${decl};`);
    const items = build({ value: 357 }, { value: { total: 20, normal: 15, expiring: 3, expired: 2 } });
    expect(items.find((i: any) => i.key === 'total')?.value).toBe(357);
    expect(items.find((i: any) => i.key === 'total')?.value).not.toBe(20);
  });

  it('服务端统计确实被加载并赋值（非死变量）', () => {
    expect(FIRE).toMatch(/statTotal\.value\s*=\s*s\.totalFireEquipment/);
    expect(FIRE).toMatch(/Promise\.all\(\[loadData\(\), loadStats\(\)/);
  });
});

describe('LINE A · 通知中心写操作失败不伪造成功', () => {
  function deps() {
    return {
      message: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
      unreadCount: { value: 3 },
      total: { value: 5 },
      data: { value: [{ id: 1, isRead: false }, { id: 2, isRead: true }] },
    };
  }

  it('标记单条已读失败：行状态与未读数保持不变，不提示成功', async () => {
    const d = deps();
    const row = { id: 1, isRead: false };
    const fn = compileAsyncFunction('handleMarkRead', NOTIFY, {
      ...d,
      markAsRead: vi.fn().mockRejectedValue(new Error('403')),
    });
    await fn(row, true);
    expect(row.isRead).toBe(false);
    expect(d.unreadCount.value).toBe(3);
    expect(d.message.success).not.toHaveBeenCalled();
  });

  it('全部已读失败：两条记录仍保留原状态与未读数，不提示成功', async () => {
    const d = deps();
    const fn = compileAsyncFunction('handleMarkAllRead', NOTIFY, {
      ...d,
      markAllAsRead: vi.fn().mockRejectedValue(new Error('network')),
    });
    await fn();
    expect(d.data.value.map((n: any) => n.isRead)).toEqual([false, true]);
    expect(d.unreadCount.value).toBe(3);
    expect(d.message.success).not.toHaveBeenCalled();
  });

  it('删除失败：行保留在列表中，总数与未读数不变，不提示成功', async () => {
    const d = deps();
    const fn = compileAsyncFunction('handleDelete', NOTIFY, {
      ...d,
      deleteNotification: vi.fn().mockRejectedValue(new Error('500')),
    });
    await fn({ id: 1, isRead: false });
    expect(d.data.value).toHaveLength(2);
    expect(d.total.value).toBe(5);
    expect(d.unreadCount.value).toBe(3);
    expect(d.message.success).not.toHaveBeenCalled();
  });

  it('清空失败：通知保留，不提示成功', async () => {
    const d = deps();
    const fn = compileAsyncFunction('handleClearAll', NOTIFY, {
      ...d,
      clearNotifications: vi.fn().mockRejectedValue(new Error('500')),
    });
    await fn();
    expect(d.data.value).toHaveLength(2);
    expect(d.total.value).toBe(5);
    expect(d.unreadCount.value).toBe(3);
    expect(d.message.success).not.toHaveBeenCalled();
  });

  it('成功路径仍按原语义更新并提示成功（未被过度修正）', async () => {
    const d = deps();
    const row = { id: 1, isRead: false };
    const fn = compileAsyncFunction('handleMarkRead', NOTIFY, {
      ...d,
      markAsRead: vi.fn().mockResolvedValue({}),
    });
    await fn(row, true);
    expect(row.isRead).toBe(true);
    expect(d.unreadCount.value).toBe(2);
    expect(d.message.success).toHaveBeenCalledWith('已标记为已读');
  });
});
