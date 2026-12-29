const fs = require('fs');
const NM = 'F:/hse-sprint12/worktrees/wp-g-miniprogram/server/node_modules';
const SERVER = 'F:/hse-sprint12/worktrees/wp-g-miniprogram/server';
const log = (m) => { fs.appendFileSync('F:/hse-sprint12/evidence/wp-g-miniprogram/_probe_boot.txt', new Date().toISOString() + ' ' + m + '\n'); };
process.on('unhandledRejection', (e) => log('UNHANDLED ' + (e && e.stack || e)));
process.on('uncaughtException', (e) => log('UNCAUGHT ' + (e && e.stack || e)));
require(path_join(NM, 'dotenv')).config({ path: SERVER + '/.env' });
function path_join(a, b) { return require('path').join(a, b); }
log('dotenv ok, PORT=' + process.env.PORT + ' DB=' + process.env.DB_NAME);
const steps = [
  '/config/db', '/middleware/requestLogger', '/middleware/auth',
  '/routes/auth', '/routes/wechatAuth', '/routes/mobileV1',
  '/routes/mobileV1Legacy', '/routes/mobileV1Attachments', '/routes/mobileV1Profile',
];
(async () => {
  for (const s of steps) {
    try { require(SERVER + s); log('require ok ' + s); }
    catch (e) { log('require FAIL ' + s + ' :: ' + e.message); process.exit(3); }
  }
  log('booting app.js');
  require(SERVER + '/app.js');
  log('app.js required');
  setTimeout(() => {
    const handles = process._getActiveHandles().map((h) => h.constructor.name);
    log('active handles: ' + JSON.stringify(handles));
    process.exit(0);
  }, 12000);
})();
