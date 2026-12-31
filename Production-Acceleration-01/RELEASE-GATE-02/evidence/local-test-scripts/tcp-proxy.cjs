#!/usr/bin/env node
'use strict';

/**
 * HSE-RELEASE-GATE-02：本机 API readiness 数据库断连验证用最小 TCP 转发代理。
 * 仅监听 127.0.0.1 指定端口，转发到本机隔离测试 PostgreSQL（127.0.0.1:55437）。
 * 用于在 API 进程持续运行时模拟数据库网络中断与恢复；不连接生产、不修改数据库。
 */
const net = require('net');

function getArg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const listenPort = Number(getArg('--listen-port', '0'));
const targetPort = Number(getArg('--target-port', '55437'));
const targetHost = getArg('--target-host', '127.0.0.1');
if (!Number.isInteger(listenPort) || listenPort < 1024 || listenPort > 65535) {
  console.error('invalid listen port');
  process.exit(2);
}
const sockets = new Set();
const server = net.createServer((client) => {
  const upstream = net.connect({ host: targetHost, port: targetPort });
  sockets.add(client); sockets.add(upstream);
  const cleanup = () => { sockets.delete(client); sockets.delete(upstream); };
  client.on('error', () => { try { upstream.destroy(); } catch (_) {} cleanup(); });
  upstream.on('error', () => { try { client.destroy(); } catch (_) {} cleanup(); });
  client.on('close', () => { try { upstream.destroy(); } catch (_) {} cleanup(); });
  upstream.on('close', () => { try { client.destroy(); } catch (_) {} cleanup(); });
  client.pipe(upstream);
  upstream.pipe(client);
});
server.listen(listenPort, '127.0.0.1', () => {
  console.log(JSON.stringify({ tool: 'rg2-tcp-proxy', listening: '127.0.0.1', listenPort, targetHost, targetPort, pid: process.pid }));
});
process.on('SIGTERM', () => {
  for (const s of sockets) { try { s.destroy(); } catch (_) {} }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
});
server.on('error', (err) => { console.error(String(err.message || err)); process.exit(1); });
