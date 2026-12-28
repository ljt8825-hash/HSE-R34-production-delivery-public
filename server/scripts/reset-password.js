const { pool } = require('../config/db');
const bcrypt = require('bcryptjs');

async function resetPassword() {
  try {
    const result = await pool.query('SELECT id, username, password_hash FROM users WHERE username = $1', ['admin']);
    if (result.rows.length > 0) {
      console.log('当前密码哈希:', result.rows[0].password_hash);
      
      // R28：禁止仓库内置默认口令；必须显式通过环境变量提供新口令且不得打印明文
      const newPassword = process.env.HSE_ADMIN_PASSWORD;
      if (!newPassword || newPassword.length < 8) {
        console.error('请先设置 HSE_ADMIN_PASSWORD（至少 8 位），已拒绝使用默认口令');
        process.exit(2);
      }
      const hashedPassword = await bcrypt.hash(newPassword, 10);
      await pool.query('UPDATE users SET password_hash = $1 WHERE username = $2', [hashedPassword, 'admin']);
      console.log('管理员密码已按环境变量重置（不输出明文）');
    } else {
      console.log('用户不存在');
    }
  } catch (err) {
    console.error('重置失败:', err.message);
    process.exit(1);
  }
}

resetPassword();