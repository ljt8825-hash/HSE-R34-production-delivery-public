/**
 * HSE-DESKTOP-HAZARD-UI-BROWSER-AND-EDIT-BOUNDARY-CLOSURE-01 · WP-04 前端边界测试
 *
 * 环境说明：@vue/test-utils 未加入本仓依赖，本轮禁止新增依赖。这里用 vue 自带
 * createApp + happy-dom 真实挂载一个按 getHazardActionVisibility 渲染按钮的组件，
 * 保证不是纯孤立函数测试；index.vue 的实际接线再用源码断言锁定。
 */
// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp, h, type App } from 'vue';
import { describe, expect, it } from 'vitest';

import { getHazardActionVisibility } from '../actions';

// 兼容从仓库根目录（pnpm run test:unit）或 apps/web-naive 目录启动测试
const WEB_ROOT = process.cwd().endsWith('web-naive')
  ? process.cwd()
  : resolve(process.cwd(), 'apps/web-naive');
const INDEX_VUE = readFileSync(resolve(WEB_ROOT, 'src/views/hazards/index.vue'), 'utf8');
const API_TS = readFileSync(resolve(WEB_ROOT, 'src/api/hse/hazard.ts'), 'utf8');

/** 真实挂载：按单一真相源渲染操作按钮（与 index.vue 模板使用同一函数） */
function mountActions(status: string | null | undefined) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const v = getHazardActionVisibility(status);
  let app: App;
  app = createApp({
    render() {
      return h('div', { class: 'actions' }, [
        h('button', { class: 'view' }, '查看'),
        v.canEdit
          ? h('button', { class: 'edit' }, '编辑')
          : h('button', { class: 'readonly', disabled: true }, '只读'),
        v.canRectify ? h('button', { class: 'rectify' }, '整改') : null,
        v.canSubmitReview ? h('button', { class: 'submit-review' }, '提交复查') : null,
        v.canDelete ? h('button', { class: 'delete' }, '删除') : null,
      ]);
    },
  });
  app.mount(host);
  return {
    host,
    unmount: () => {
      app.unmount();
      host.remove();
    },
    has: (cls: string) => host.querySelector(`button.${cls}`) !== null,
  };
}

describe('WP-04 前端：逐状态真实组件渲染', () => {
  it('1. discovered：查看 / 编辑 / 整改 / 删除可见，提交复查不可见', () => {
    const m = mountActions('discovered');
    expect(m.has('view')).toBe(true);
    expect(m.has('edit')).toBe(true);
    expect(m.has('rectify')).toBe(true);
    expect(m.has('delete')).toBe(true);
    expect(m.has('submit-review')).toBe(false);
    m.unmount();
  });

  it('2. processing：查看 / 编辑 / 提交复查可见，整改与删除不可见', () => {
    const m = mountActions('processing');
    expect(m.has('edit')).toBe(true);
    expect(m.has('submit-review')).toBe(true);
    expect(m.has('rectify')).toBe(false);
    expect(m.has('delete')).toBe(false);
    m.unmount();
  });

  it('3. pending_review：仅查看 + 只读标识', () => {
    const m = mountActions('pending_review');
    expect(m.has('view')).toBe(true);
    expect(m.has('readonly')).toBe(true);
    expect(m.has('edit')).toBe(false);
    expect(m.has('delete')).toBe(false);
    expect(m.has('rectify')).toBe(false);
    expect(m.has('submit-review')).toBe(false);
    m.unmount();
  });

  it('4. closed：仅查看 + 只读标识', () => {
    const m = mountActions('closed');
    expect(m.has('readonly')).toBe(true);
    expect(m.has('edit')).toBe(false);
    expect(m.has('delete')).toBe(false);
    m.unmount();
  });

  it('5. null / 空串 / 未知状态：保守只读', () => {
    for (const s of [null, undefined, '', 'weird_status']) {
      const m = mountActions(s);
      expect(m.has('view')).toBe(true);
      expect(m.has('readonly')).toBe(true);
      expect(m.has('edit')).toBe(false);
      expect(m.has('delete')).toBe(false);
      m.unmount();
    }
  });

  it('6. 普通编辑与整改字段编辑区分：payload 剔除 rectification', () => {
    expect(INDEX_VUE).toContain('delete payload.rectification');
    expect(INDEX_VUE).toMatch(/const payload[\s\S]*?\{\s*\.\.\.formModel\s*\}/);
    // 整改入口仍独立存在，且只提交整改字段
    expect(INDEX_VUE).toContain('rectifyHazard');
    expect(INDEX_VUE).toContain('rectifyForm.rectification');
  });

  it('7. 删除边界：列表删除按钮与弹窗均受 canDelete 控制', () => {
    const actionBlock = INDEX_VUE.slice(
      INDEX_VUE.indexOf('<template #action='),
      INDEX_VUE.indexOf('</HseDataGrid>'),
    );
    expect(actionBlock).toContain('getHazardActionVisibility(row.status).canEdit');
    expect(actionBlock).toContain('getHazardActionVisibility(row.status).canDelete');
    expect(actionBlock).toContain('只读');
  });

  it('8. 失败不得假成功：onSubmit / onDelete 仅在 await 成功后 message.success', () => {
    expect(INDEX_VUE).toMatch(/await updateHazard\([\s\S]*?\);\s*message\.success\('编辑成功'\)/);
    expect(INDEX_VUE).toMatch(/await deleteHazard\([\s\S]*?\);\s*message\.success\('删除成功'\)/);
    // 失败分支没有成功提示
    const onSubmit = INDEX_VUE.slice(INDEX_VUE.indexOf('async function onSubmit'), INDEX_VUE.indexOf('async function onDelete'));
    const onDelete = INDEX_VUE.slice(INDEX_VUE.indexOf('async function onDelete'), INDEX_VUE.indexOf('=== 员工远程检索'));
    expect(onSubmit).toMatch(/catch\s*\{[^}]*\}/);
    expect(onDelete).toMatch(/catch\s*\{[^}]*\}/);
    expect(onSubmit.slice(onSubmit.indexOf('catch'))).not.toContain('message.success');
    expect(onDelete.slice(onDelete.indexOf('catch'))).not.toContain('message.success');
  });

  it('9. 状态变化后服务端刷新：操作成功后统一调用 onRefresh', () => {
    const onSubmit = INDEX_VUE.slice(INDEX_VUE.indexOf('async function onSubmit'), INDEX_VUE.indexOf('async function onDelete'));
    const onDelete = INDEX_VUE.slice(INDEX_VUE.indexOf('async function onDelete'), INDEX_VUE.indexOf('=== 员工远程检索'));
    expect(onSubmit).toContain('onRefresh()');
    expect(onDelete).toContain('onRefresh()');
    expect(INDEX_VUE).toContain('await Promise.all([loadData(), loadStats()])');
    // FIX-09：复查 / 正式关闭 API 受权限控制导出（页面仅在 pending_review + 持码时展示）
    expect(API_TS).toMatch(/export async function (reviewHazard|closeHazard)/);
  });
});
