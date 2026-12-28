import { defineConfig } from '@vben/vite-config';

/**
 * G 线 SPECIAL-INSPECTION 专用 dev 配置（HSE-DESKTOP-SPECIAL-INSPECTION-IMPLEMENTATION-01）
 *
 * 与 vite.config.ts 唯一差异：cacheDir 独立为 node_modules/.vite-gline。
 * 原因：多工作线并行 dev 时共用默认 cacheDir（node_modules/.vite）会互相清空
 * 依赖预构建缓存，导致每次启动都全量冷编译（分钟级）。独立 cacheDir 后
 * G 线 dev 启动稳定复用自身缓存。代理目标由 VITE_PROXY_TARGET 环境变量注入
 * （本线固定指向 G 线隔离后端 127.0.0.1:5887，禁止指向生产 5876）。
 */
export default defineConfig(async () => {
  return {
    application: {},
    vite: {
      cacheDir: 'node_modules/.vite-gline',
      server: {
        allowedHosts: true,
        proxy: {
          '/api': {
            changeOrigin: true,
            target: process.env.VITE_PROXY_TARGET || 'http://127.0.0.1:5887',
            ws: true,
            configure: (proxy) => {
              proxy.on('proxyReq', (proxyReq) => {
                proxyReq.removeHeader('origin');
              });
            },
          },
          '/uploads': {
            changeOrigin: true,
            target: process.env.VITE_UPLOADS_PROXY_TARGET || 'http://127.0.0.1:5887',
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
