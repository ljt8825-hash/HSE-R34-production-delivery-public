'use strict';

/**
 * HSE 后端 PM2 进程守护模板（模板说明文件，仓库脚本不会自动启动或重载它）。
 *
 * 生产参考约定：
 * - 端口 5876 为生产端口（本机生产实例由计划任务 HSE-Backend 持有，切勿用 PM2 与其争抢 5876）；
 * - 仅在确认由 PM2 接管生产后，才在目标服务器使用 pm2 startOrReload /opt/hse/ecosystem.config.cjs --only hse-backend；
 * - instances 固定 1（避免内存任务/定时任务重复调度、Outbox/会话状态跨实例不一致）；
 * - 密钥绝不写死在此文件：通过 /etc/hse/backend.env 或 PM2 启动前 source 环境注入。
 *
 * 健康检查与切流：
 * - 存活检查：GET http://127.0.0.1:5876/api/health（或演练启动器 /healthz）期望 HTTP 200 且 status === 'ok'；
 * - 版本核对：响应 version / releaseId 必须等于目标发布版本，防止旧进程未退出被误判上线；
 * - 上线前可用 WP-E 的 scripts/deploy/healthcheck.cjs --expect-release <ver> 做自动门禁。
 */

module.exports = {
  apps: [
    {
      name: 'hse-backend',
      script: 'app.js',
      cwd: '/opt/hse/current/server',
      interpreter: '/usr/bin/node',
      instances: 1, // 固定单实例：避免 cron/Outbox/内存锁在多实例间重复执行
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '1G',
      kill_timeout: 10000, // 等待 server.close() + pool.end() 优雅退出，超时 PM2 才发 SIGKILL
      listen_timeout: 15000,
      min_uptime: 10000,
      max_restarts: 10,
      restart_delay: 3000,
      watch: false,
      time: true,
      merge_logs: true,
      out_file: '/opt/hse/shared/logs/pm2-out.log',
      error_file: '/opt/hse/shared/logs/pm2-error.log',
      env: {
        NODE_ENV: 'production',
        PORT: 5876, // 生产端口说明：仅作模板展示；本机演练/脚本严禁使用 5876
        // 不在此写死 DB_PASSWORD / JWT_SECRET 等密钥；由 EnvironmentFile / shell 环境注入：
        // DB_HOST=127.0.0.1, DB_PORT=5432, DB_NAME, DB_USER, DB_PASSWORD,
        // JWT_SECRET, JWT_REFRESH_SECRET, CORS_ORIGINS, UPLOAD_DIR=/opt/hse/shared/uploads
        UPLOAD_DIR: '/opt/hse/shared/uploads',
      },
    },
  ],
};
