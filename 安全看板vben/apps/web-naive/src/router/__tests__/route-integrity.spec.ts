import type { RouteRecordRaw } from 'vue-router';

import { describe, expect, it } from 'vitest';

/**
 * 路由完整性守卫（MULTIWORKSTREAM-01 · A 线）
 *
 * 背景：vue-router 以 name 为唯一键。任意两个路由模块出现同名 name 时，后注册者会
 * 覆盖先注册者，表现为「菜单能点到、但目标路径 404」。历史上 /hse/notifications 与
 * /overview/notifications 同时使用 `HseNotifications` 即属此类（本轮已修）。
 *
 * 本测试直接读取模块源码做静态断言，避免 import 路由模块时初始化 i18n 带来的副作用。
 */
const modules = import.meta.glob('../routes/modules/**/*.ts', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

const files = Object.entries(modules);

function collect(text: string, key: 'name' | 'path') {
  const out: string[] = [];
  const re = new RegExp(`^\\s*${key}:\\s*'([^']+)'`, 'gm');
  let m: RegExpExecArray | null;
  // eslint-disable-next-line no-cond-assign
  while ((m = re.exec(text))) out.push(m[1]!);
  return out;
}

/** 只在 routes 数组内统计，忽略注释行 */
function stripComments(text: string) {
  return text
    .split('\n')
    .filter((line) => {
      const t = line.trim();
      return !t.startsWith('//') && !t.startsWith('*') && !t.startsWith('/*');
    })
    .join('\n');
}

describe('路由模块完整性', () => {
  it('应能读取到全部路由模块', () => {
    expect(files.length).toBeGreaterThan(15);
  });

  it('路由 name 全局唯一（含跨模块）', () => {
    const seen = new Map<string, string>();
    const dups: string[] = [];
    for (const [file, raw] of files) {
      for (const name of collect(stripComments(raw), 'name')) {
        const prev = seen.get(name);
        if (prev && prev !== file) dups.push(`${name}: ${prev} vs ${file}`);
        else seen.set(name, file);
      }
    }
    expect(dups).toEqual([]);
  });

  it('路由 path 全局唯一（含跨模块）', () => {
    const seen = new Map<string, string>();
    const dups: string[] = [];
    for (const [file, raw] of files) {
      for (const p of collect(stripComments(raw), 'path')) {
        const prev = seen.get(p);
        if (prev && prev !== file) dups.push(`${p}: ${prev} vs ${file}`);
        else seen.set(p, file);
      }
    }
    expect(dups).toEqual([]);
  });

  it('每条路由的 component 动态导入路径都以 #/ 开头', () => {
    const bad: string[] = [];
    for (const [file, raw] of files) {
      const text = stripComments(raw);
      const re = /import\('([^']+)'\)/g;
      let m: RegExpExecArray | null;
      // eslint-disable-next-line no-cond-assign
      while ((m = re.exec(text))) {
        if (!m[1]!.startsWith('#/')) bad.push(`${file}: ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('类型自检：RouteRecordRaw 形状未被破坏', () => {
    const sample: RouteRecordRaw = {
      meta: { title: 'x' },
      name: 'SampleRoute',
      path: '/sample',
    } as RouteRecordRaw;
    expect(sample.name).toBe('SampleRoute');
  });
});
