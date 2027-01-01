# Task A 回执：personnel-insurance 时钟确定性修复（HSE-BUSINESS-INTEGRATION-FRONTEND-02）

## 边界与环境
- 隔离 worktree：`F:\hse-production-acceleration-01\worktrees\business-integration-frontend-02-task-a`
- 分支：`task/bif-02-personnel-insurance-clock-fix`
- 基线 HEAD：`917cd34771dc063c3ff6d00f5cd906252d3fd2ba`
- 系统日期：2027-01-01（Asia/Shanghai）；server/node_modules 为 Junction 复用，未安装依赖。
- 未连接生产库、未推送远端、未修改主集成 worktree `business-integration-frontend-02`（其 HEAD 仍为 917cd347，status 干净）。

## 失败复现（修复前）
命令：`NODE_ENV=test`，清空 `DB_NAME`/`ALLOW_INTEGRATION_TESTS`，`npx jest personnel-insurance.unit.test.js --runInBand --ci`
结果：**1 suite failed；5 failed / 158 passed / 163 total**。
失败用例全部位于「任务10：统一 active 判定与全写路径语义（提示词10）」：
1. 创建 DB：未来保单在已有 active 时不查冲突、成功写入（不误拦）
2. 创建内存：未来保单在已有 active 时不误拦、成功写入
3. 更新 DB：续保/改期为未来区间时不被另一张 active 误拦（excludeId 仅对 active 生效）
4. 更新内存：改期为未来区间时不撞已有 active（与 DB 一致）
5. 直接导入内存：同批第二张同 employee/type active 被拒，未来保单不被误拦

根因：这些写路径用例按业务日 2026-08-05 设计（未来保单起期 2027-01-01、止期 2028-01-01），
默认业务日取自 `getBusinessDayStr()` 的 `new Date()`；在 2027-01-01 系统日期下，起期 2027-01-01
被判定为「当天生效/当前有效」而非「未来」，从而触发当前有效冲突检查（before 日志中可见
`SELECT p.id FROM personnel_insurance p ... CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai'` 被调用），
用例期望的「不查冲突 / 放行」断言失败。属纯测试确定性（时钟未冻结）问题，非业务规则缺陷。

## 修复内容
仅修改 `server/__tests__/personnel-insurance.unit.test.js`（+13 行，无删除/弱化断言）：
- 在「任务10」describe 内 `beforeEach` 使用
  `jest.useFakeTimers({ now: new Date('2026-08-05T08:00:00Z'), doNotFake: [setTimeout, clearTimeout, setInterval, clearInterval, setImmediate, clearImmediate, requestAnimationFrame, cancelAnimationFrame, requestIdleCallback, cancelIdleCallback] })`
  冻结 Date 到业务日 2026-08-05（上海 16:00），保留真实定时器以不影响 supertest 异步请求；
- `afterEach` 调用 `jest.useRealTimers()` 恢复真实时钟，不影响同文件其他 describe；
- 未改动任何 service/route/SQL/业务规则，未删除、跳过或弱化断言。

## 回归结果
- 单文件：`1 suite passed；163/163 tests passed`（after-target.log）。
- server 全量：`npx jest --runInBand --ci`（NODE_ENV=test，DB_NAME/ALLOW_INTEGRATION_TESTS 已清空）
  **173/173 suites passed；2857/2857 tests passed；0 snapshots；198.284 s**（jest-full.log）。
  套件/测试总量与基线目标 173/2857 一致，无差异。

## 提交
- SHA：`cee850be8cf610e4eaafc32ff727c65ac932b993`
- Parent：`917cd34771dc063c3ff6d00f5cd906252d3fd2ba`
- Tree：`8d9ba05e480a527c53cf2d035b120ecd1b9d3744`
- 修改文件：仅 `server/__tests__/personnel-insurance.unit.test.js`（1 file changed, 13 insertions）。
- 测试运行期间被改写的 `docs/AI智能分析/HSE-LEGACY-HAZARD-SAFE-CLOSURE-FIX-09/evidence/fix09-unit-evidence.json`
  已在提交前 `git checkout --` 还原，未进入提交。

## 同类时钟依赖风险（仅记录，未修改无关模块）
1. `personnel-insurance.unit.test.js` 约 142 行：`new Date(Date.now() + 20*86400000)` 构造相对临期日期；
   约 930 行：`new Date(Date.now() + 30*86400000)` 构造相对未来日期。两者相对真实时钟自洽，
   短时间内不会失败，但随真实日期漂移（尤其 930 行止期硬编码 2027-12-31）存在远期失效风险。
2. `leaderDashboard.unit.test.js:127`：`expect(fallback.year).toBe(new Date().getFullYear())` 为同时钟比较，
   自洽但依赖真实年份。
3. 其余 `__tests__` 中的 `Date.now()`/`new Date()` 经核查主要为 ID 标记、TTL/心跳偏移、时间戳夹具；
   调用日期分类服务的其他单元测试均显式注入 businessDay，或 mock 了 `calcExpiryStatus`；
   `insurance-other-export.unit.test.js` 使用 2000/2999 极端日期，与时钟无关。
4. 默认 jest 配置仅收集 `*.unit.test.js`；连库的 integration/e2e 用例不在本次全量范围内。

## 日志路径
- 修复前：`F:\hse-production-acceleration-01\deliveries\business-integration-frontend-02\logs\task-a\personnel-insurance-before.log`
- 单文件修复后：`F:\hse-production-acceleration-01\deliveries\business-integration-frontend-02\logs\task-a\after-target.log`
- 全量回归：`F:\hse-production-acceleration-01\deliveries\business-integration-frontend-02\logs\task-a\jest-full.log`
