#!/usr/bin/env node
'use strict';

/**
 * WP-E (HSE-R05) 健康检查告警钩子（可配 cron / 监控任务调用）。
 * - 健康：退出码 0；
 * - 异常（HTTP 非 200、status!=ok、DB down 或网络不可达）：高亮输出脱敏错误（不含响应体、环境变量、密钥），
 *   若配置 ALERT_WEBHOOK_URL 则 POST JSON 告警（http/https，超时 5s），退出码 1；
 * - 健康检查目标端口强制 assertSafePort（拒绝探测/告警 5876 或 <1024 端口）。
 */

const { httpRequestJson, parseArgs, makeError } = require('./release-lib.cjs');
const { checkOnce, assertSafeUrl } = require('./healthcheck.cjs');

function sanitizeDisplayUrl(rawUrl) {
  const u = new URL(rawUrl);
  return `${u.protocol}//${u.host}${u.pathname}`;
}

async function runAlertCheck(opts) {
  const url = opts.url;
  assertSafeUrl(url); // 抛错于任何请求之前
  const webhookUrl = opts.webhookUrl !== undefined ? opts.webhookUrl : process.env.ALERT_WEBHOOK_URL;

  const res = await checkOnce({ url, requestTimeoutMs: 5000 });
  if (res.ok) {
    return { ok: true, healthy: true, alerted: false, url: sanitizeDisplayUrl(url), version: res.body.version || null };
  }

  const payload = {
    source: 'hse-wpe-health-monitor',
    severity: 'critical',
    title: 'HSE 后端健康检查失败',
    url: sanitizeDisplayUrl(url),
    reason: String(res.reason || 'UNHEALTHY'),
    httpStatus: res.statusCode || 0,
    checkedAt: new Date().toISOString(),
  };

  const banner = '==========================================================';
  console.error(`\x1b[31m${banner}\x1b[0m`);
  console.error(`\x1b[31m[HSE CRITICAL ALERT] 健康检查失败: ${payload.url}\x1b[0m`);
  console.error(`\x1b[31m原因: ${payload.reason} | HTTP状态: ${payload.httpStatus} | 时间: ${payload.checkedAt}\x1b[0m`);
  console.error(`\x1b[31m${banner}\x1b[0m`);

  let webhookDelivered = false;
  let webhookError = null;
  if (webhookUrl) {
    try {
      if (!/^https?:\/\//i.test(webhookUrl)) throw makeError('BAD_WEBHOOK_URL', 'webhook URL 仅支持 http/https');
      const w = await httpRequestJson({
        url: webhookUrl,
        method: 'POST',
        body: payload,
        timeoutMs: 5000,
      });
      webhookDelivered = w.statusCode >= 200 && w.statusCode < 300;
      if (!webhookDelivered) webhookError = `HTTP_${w.statusCode}`;
    } catch (err) {
      webhookError = err.code || 'WEBHOOK_REQUEST_FAILED';
    }
    if (webhookError) console.error(`[ALERT] Webhook 投递未成功（${webhookError}），仍按告警退出码 1 返回`);
  }

  return {
    ok: false,
    healthy: false,
    alerted: true,
    url: payload.url,
    reason: payload.reason,
    httpStatus: payload.httpStatus,
    webhookConfigured: Boolean(webhookUrl),
    webhookDelivered,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2), { booleans: ['help'] });
  if (args.help) {
    console.log('Usage: ALERT_WEBHOOK_URL=<url> node alert-on-failure.cjs --url http://127.0.0.1:<port>/healthz');
    return;
  }
  const res = await runAlertCheck({ url: args.url, webhookUrl: args.webhookUrl });
  console.log(JSON.stringify(res, null, 2));
  if (!res.ok) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`[ALERT] 配置/门禁错误 (${err.code || 'ERROR'}): ${String(err.message).slice(0, 200)}`);
    console.log(JSON.stringify({ ok: false, healthy: false, code: err.code || 'ERROR' }));
    process.exitCode = 1;
  });
}

module.exports = { runAlertCheck };
