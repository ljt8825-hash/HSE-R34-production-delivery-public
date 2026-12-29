const bcrypt = require('F:/hse-sprint11/worktrees/wp-c-pc/server/node_modules/bcryptjs');
const psql = require('child_process');
const hMgr = '$2b$10$FHfBfgXiwcLubfEgGIhve.TrILXZkblNGpS6WCLe4mJtQmlfH3hlC';
// 重置 manager 为 admin123（与内置 admin 同一合成测试口令，仅隔离库）
const newHash = bcrypt.hashSync('admin123', 10);
const fs = require('fs');
const sql = `UPDATE users SET password_hash='${newHash}', is_active=true, is_deleted=false, is_locked=false, failed_attempts=0 WHERE username='sprint10_manager';`;
fs.writeFileSync('F:/hse-sprint11/evidence/wp-c-pc/_reset_manager.sql', sql);
console.log('hash len', newHash.length);
