/**
 * Sprint-12 WP-G 隔离最小契约 harness（证据用途，不进入仓库）。
 * 只挂载小程序/微信认证相关路由，复用 worktree server 源码与隔离库 test_hse_sprint12_mp。
 * 完整 app.js 在本环境出现阻塞（见报告），本 harness 绕开无关业务路由，仅支撑契约级 HTTP 验证。
 */
const path = require('path');
const NM = 'F:/hse-sprint12/worktrees/wp-g-miniprogram/server/node_modules';
const SRV = 'F:/hse-sprint12/worktrees/wp-g-miniprogram/server';
require(path.join(NM, 'dotenv')).config({ path: path.join(SRV, '.env') });

const express = require(path.join(NM, 'express'));
const { authMiddleware } = require(path.join(SRV, 'middleware/auth'));
const { errorHandler, notFound } = require(path.join(SRV, 'middleware/error'));

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use('/api', authMiddleware);

app.use('/api/auth', require(path.join(SRV, 'routes/auth')));
app.use('/api/wechat-auth', require(path.join(SRV, 'routes/wechatAuth')));
app.use('/api/mobile/v1', require(path.join(SRV, 'routes/mobileV1')));

app.use('/api', notFound);
app.use(errorHandler);

const PORT = Number(process.env.PORT) || 15826;
app.listen(PORT, '127.0.0.1', () => {
  console.log('[harness] listening on http://127.0.0.1:' + PORT);
});
