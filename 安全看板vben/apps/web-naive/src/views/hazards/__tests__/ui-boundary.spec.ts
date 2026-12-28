/**
 * HSE-DESKTOP-HAZARD-WORKFLOW-UI-BOUNDARY-01 · 桌面前端操作边界测试
 *
 * 覆盖任务书 C.4：
 *  - 四种状态对应的操作可见性（discovered/processing/pending_review/closed）；
 *  - pending_review 不出现真实复查写入按钮；
 *  - closed 不出现整改和关闭按钮；
 *  - 请求失败不显示成功提示；
 *  - 服务端状态刷新后页面操作同步更新。
 *
 * 运行环境说明：本文件显式使用 node 环境（无组件渲染依赖）。@vue/test-utils 在
 * web-naive 依赖中不存在且本轮禁止新增依赖，故组件级行为以「可见性单一真相源
 * 纯函数（actions.ts）+ 页面/ API 层源码静态边界断言」组合验证：
 *  - 按钮渲染直接由 getHazardActionVisibility(row.status) 驱动（index.vue 模板
 *    v-if 与本测试消费同一函数——纯函数通过即操作可见性通过）；
 *  - 源码断言锁死"复查写入 / 直接关闭入口不得回归"。
 */

// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { getHazardActionVisibility } from '../actions';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const VIEWS_HAZARDS = resolve(HERE, '..');
const API_DIR = resolve(VIEWS_HAZARDS, '../../api/hse');

const INDEX_VUE = readFileSync(resolve(VIEWS_HAZARDS, 'index.vue'), 'utf8');
const HAZARD_TS = readFileSync(resolve(API_DIR, 'hazard.ts'), 'utf8');
const ACTIONS_TS = readFileSync(resolve(VIEWS_HAZARDS, 'actions.ts'), 'utf8');

/** 去掉注释后再做代码级断言（避免把说明性注释误判为代码引用） */
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/<!--[\s\S]*?-->/g, '');
}

describe('四状态操作可见性（getHazardActionVisibility——按钮渲染单一真相源）', () => {
  it('discovered：可进入整改操作；不得直接复查、不得直接关闭', () => {
    const v = getHazardActionVisibility('discovered');
    expect(v.canRectify).toBe(true);
    expect(v.canSubmitReview).toBe(false);
    expect(v.canReviewWrite).toBe(false);
    expect(v.canDirectClose).toBe(false);
  });

  it('processing：可提交复查；不得直接复查通过、不得直接关闭', () => {
    const v = getHazardActionVisibility('processing');
    expect(v.canRectify).toBe(false);
    expect(v.canSubmitReview).toBe(true);
    expect(v.canReviewWrite).toBe(false);
    expect(v.canDirectClose).toBe(false);
  });

  it('pending_review：仅查看——真实复查写入操作不可见', () => {
    const v = getHazardActionVisibility('pending_review');
    expect(v.canRectify).toBe(false);
    expect(v.canSubmitReview).toBe(false);
    expect(v.canReviewWrite).toBe(false);
    expect(v.canDirectClose).toBe(false);
  });

  it('closed：不允许再次整改、提交复查或关闭', () => {
    const v = getHazardActionVisibility('closed');
    expect(v.canRectify).toBe(false);
    expect(v.canSubmitReview).toBe(false);
    expect(v.canReviewWrite).toBe(false);
    expect(v.canDirectClose).toBe(false);
  });

  it('未知/空状态：全部操作不可见（fail-closed）', () => {
    for (const s of [undefined, null, '', 'unknown_status']) {
      const v = getHazardActionVisibility(s);
      expect(v.canRectify).toBe(false);
      expect(v.canSubmitReview).toBe(false);
      expect(v.canReviewWrite).toBe(false);
      expect(v.canDirectClose).toBe(false);
    }
  });
});

describe('真实复查写入与直接关闭入口不得回归（页面源码边界）', () => {
  const indexCode = stripComments(INDEX_VUE);

  it('pending_review 不出现真实复查写入按钮：页面代码无复查确认按钮与复查 Modal', () => {
    expect(indexCode).not.toContain('openReview');
    expect(indexCode).not.toContain('onConfirmReview');
    expect(indexCode).not.toContain('reviewModalVisible');
    expect(indexCode).not.toContain('复查确认');
  });

  it('closed 不出现整改和关闭按钮依赖：直接关闭入口整体移除', () => {
    expect(indexCode).not.toContain('openClose');
    expect(indexCode).not.toContain('onConfirmClose');
    expect(indexCode).not.toContain('closeModalVisible');
    expect(indexCode).not.toContain('确认关闭');
  });

  it('不得通过页面编辑表单修改隐患状态/复查字段（formModel 仅普通字段）', () => {
    // formModel 的响应式定义中不得出现 status/reviewerId/reviewResult/reviewDate
    const formModelBlock = INDEX_VUE.match(
      /const formModel = reactive[\s\S]*?\}\);/,
    )?.[0] ?? '';
    expect(formModelBlock).not.toMatch(/\bstatus\b/);
    expect(formModelBlock).not.toMatch(/reviewerId|reviewResult|reviewDate/);
  });

  it('不得通过普通编辑接口修改复查/整改字段：payload 从 formModel 派生且剔除 rectification', () => {
    // 普通编辑只提交 formModel 的副本，并显式删除整改结果字段 rectification；
    // formModel 本身无状态/复查字段（上一用例），锁死调用形态不被夹带敏感字段。
    const callMatch = INDEX_VUE.match(/const payload[\s\S]*?await updateHazard\([\s\S]*?\);/)?.[0] ?? '';
    expect(callMatch).toContain('...formModel');
    expect(callMatch).toContain('delete payload.rectification');
    expect(callMatch).not.toContain('status');
    expect(callMatch).not.toContain('reviewer');
  });

  it('FIX-09：复查/关闭 API 受权限控制导出（默认无权限不展示入口）', () => {
    const apiCode = stripComments(HAZARD_TS);
    // 产品决策：恢复受权限控制的复查/正式关闭入口，API 能力必须导出。
    expect(apiCode).toContain('export async function reviewHazard');
    expect(apiCode).toContain('export async function closeHazard');
    // 提交复查（合法流转入口）仍保留
    expect(apiCode).toContain('submitReviewHazard');
    expect(apiCode).toContain('rectifyHazard');
    // 入口可见性由“状态 + 专用权限码”双重控制（单一真相源）。
    const actionsCode = stripComments(ACTIONS_TS);
    expect(actionsCode).toContain("permissions.includes('hse:hazard:review')");
    expect(actionsCode).toContain("permissions.includes('hse:hazard:close')");
  });

  it('操作可见性单一真相源被页面引用（模板 v-if 与测试消费同一函数）', () => {
    expect(indexCode).toContain('getHazardActionVisibility');
    // R28：统一 PG 闭环入口：discovered 指派 / processing 整改 / pending_review 走受权限控制的复查
    expect(INDEX_VUE).toContain('openAssign(row)');
    expect(INDEX_VUE).toContain("row.status === 'processing' && canUpdateHazard");
    expect(INDEX_VUE).toMatch(/getHazardActionVisibility\(row\.status\)\.canReviewWrite/);
    expect(ACTIONS_TS).toContain('canReviewWrite: false');
    expect(ACTIONS_TS).toContain('canDirectClose: false');
  });
});

describe('请求失败不显示成功提示；失败后重新加载服务端真实状态', () => {
  it('写操作 catch 分支不得调用 message.success（失败不伪造成功）', () => {
    // 对页面每个写操作函数：以 "} catch" 为界，catch 之后不得出现 message.success
    //（request.ts 拦截器统一 message.error 展示后端错误）。
    const writeOps = INDEX_VUE.match(/async function (onConfirmAssign|onConfirmRectify|onReview)\([\s\S]*?\)\s*\{[\s\S]*?\n\}/g) ?? [];
    expect(writeOps.length).toBe(3);
    for (const fnSrc of writeOps) {
      const catchIdx = fnSrc.indexOf('} catch');
      expect(catchIdx, `函数内应有 catch：${fnSrc.slice(0, 60)}`).toBeGreaterThan(-1);
      const afterCatch = fnSrc.slice(catchIdx);
      expect(afterCatch).not.toContain('message.success');
    }
  });

  it('成功流转后调用 onRefresh 重新拉取服务端状态（页面刷新后以服务端真实状态为准）', () => {
    // onConfirmRectify / onSubmitReview 成功路径必须触发 onRefresh
    const assignFn = INDEX_VUE.match(/async function onConfirmAssign\(\)[\s\S]*?\n\}/)?.[0] ?? '';
    expect(assignFn).toContain('message.success');
    expect(assignFn).toContain('onRefresh()');
    const rectifyFn = INDEX_VUE.match(/async function onConfirmRectify\(\)[\s\S]*?\n\}/)?.[0] ?? '';
    expect(rectifyFn).toContain('message.success');
    expect(rectifyFn).toContain('onRefresh()');
    const reviewFn = INDEX_VUE.match(/async function onReview\(row[\s\S]*?\n\}/)?.[0] ?? '';
    expect(reviewFn).toContain('onRefresh()');
  });

  it('并发/失败防护：操作按钮由服务端状态驱动，失败后用户可刷新重载（onRefresh 存在且被使用）', () => {
    expect(INDEX_VUE).toContain('onRefresh');
    // 写操作 API 请求失败时异常向上传播（API 层不吞错误——rectifyHazard/submitReviewHazard
    // 直接 return requestClient.put，无 try/catch 吞错）
    const apiCode = stripComments(HAZARD_TS);
    const rectifyApi = apiCode.match(/export async function rectifyHazard[\s\S]*?\n\}/)?.[0] ?? '';
    const submitApi = apiCode.match(/export async function submitReviewHazard[\s\S]*?\n\}/)?.[0] ?? '';
    expect(rectifyApi).not.toContain('catch');
    expect(submitApi).not.toContain('catch');
  });
});

describe('技术约束（不新增依赖 / 只使用 Naive UI）', () => {
  it('页面与 API 层不得引入 ant-design-vue', () => {
    expect(INDEX_VUE).not.toContain('ant-design-vue');
    expect(HAZARD_TS).not.toContain('ant-design-vue');
  });
});