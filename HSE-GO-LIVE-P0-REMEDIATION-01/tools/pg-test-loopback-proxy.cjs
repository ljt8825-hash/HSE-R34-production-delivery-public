// 仅用于本地隔离集成测试的 loopback TCP 转发：127.0.0.1:55433 -> 127.0.0.1:5432
// 不改变 PostgreSQL 配置/数据目录，不连接任何非本机地址。
const net = require('net');
const LISTEN_PORT = 55433;
const TARGET_PORT = 5432;
const server = net.createServer((socket) => {
  const upstream = net.connect(TARGET_PORT, '127.0.0.1');
  socket.on('error', () => upstream.destroy());
  upstream.on('error', () => socket.destroy());
  socket.pipe(upstream);
  upstream.pipe(socket);
});
server.listen(LISTEN_PORT, '127.0.0.1', () => {
  console.log(`PG_TEST_LOOPBACK_PROXY_READY ${LISTEN_PORT}->${TARGET_PORT}`);
});
process.on('SIGTERM', () => server.close(() => process.exit(0)));
