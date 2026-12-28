/**
 * B线 检查管理业务建设 dev/E2E 专用 Vite 配置（HSE-DESKTOP-INSPECTION-MANAGEMENT-IMPLEMENTATION-01）
 *
 * 目的：多工作线并行时隔离 dev 端口与依赖预构建缓存：
 *   - 端口 8082（strictPort），/api 与 /uploads 代理指向隔离 dev 后端 5882（safety_dashboard_dev），
 *     绝不指向生产 5876。
 *   - 独立 cacheDir（node_modules/.vite-bline）：避免与运行中的 5173 及其他工作线共用
 *     node_modules/.vite/deps —— vite 清理共享 deps_temp 会触发 safe-delete 护栏
 *     （SAFE_DELETE_BULK_CONFIRM_REQUIRED）直接杀死 dev 进程（H5-GRID-UI-01 已知坑）。
 *
 * 除端口、缓存目录与代理目标外，其余行为与 apps/web-naive/vite.config.ts 一致。
 * 启动：pnpm vite --mode development --config vite.config.bline.ts
 */
import { defineConfig } from '@vben/vite-config';

const TARGET = process.env.VITE_PROXY_TARGET || 'http://127.0.0.1:5882';
const UPLOADS_TARGET = process.env.VITE_UPLOADS_PROXY_TARGET || TARGET;

export default defineConfig(async () => {
  return {
    application: {},
    vite: {
      // 独立缓存目录：绕开 safe-delete 护栏对共享 .vite/deps 的批量清理拦截
      cacheDir: 'node_modules/.vite-bline',
      server: {
        allowedHosts: true,
        port: 8082,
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
            target: UPLOADS_TARGET,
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
