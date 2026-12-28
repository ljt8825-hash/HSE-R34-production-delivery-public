/**
 * HSE-DESKTOP-RISK-MAP-IMPLEMENTATION-01（F线 风险地图建设）隔离 dev 专用 Vite 配置
 *
 * 目的：把前端 /api 与 /uploads 代理指向【隔离 dev 后端 5886】
 *      （5886 使用 safety_dashboard_dev 测试库、SCHEDULER_ENABLED=false、WPS_GRID_SYNC=false、CORS_ALLOW_ALL=true），
 *      在不触碰 5173 / 5876 / 5882 / server/.env 的前提下完成风险地图浏览器 E2E。
 *
 * 与 apps/web-naive/vite.config.ts 的差异（仅三处，参照 vite.config.03b.ts 先例）：
 *  1. cacheDir 独立为 node_modules/.vite-fline（safe-delete 护栏会拦截共享 .vite/deps 的批量清理，
 *     且避免与运行中的 5173 dev server 共用缓存）；
 *  2. 端口固定 8086 + strictPort；
 *  3. 代理目标固定 5886（绝不指向生产 5876）。
 * 其余行为与主配置完全一致。E2E 结束后可删除本文件。
 */
import { defineConfig } from '@vben/vite-config';

const TARGET = 'http://127.0.0.1:5886';

export default defineConfig(async () => {
  return {
    application: {},
    vite: {
      cacheDir: 'node_modules/.vite-fline',
      server: {
        allowedHosts: true,
        port: 8086,
        strictPort: true,
        proxy: {
          '/api': {
            changeOrigin: true,
            target: TARGET,
            ws: true,
            configure: (proxy) => {
              proxy.on('proxyReq', (proxyReq) => {
                proxyReq.removeHeader('origin');
              });
            },
          },
          '/uploads': {
            changeOrigin: true,
            target: TARGET,
            configure: (proxy) => {
              proxy.on('proxyReq', (proxyReq) => {
                proxyReq.removeHeader('origin');
              });
            },
          },
        },
      },
    },
  };
});
