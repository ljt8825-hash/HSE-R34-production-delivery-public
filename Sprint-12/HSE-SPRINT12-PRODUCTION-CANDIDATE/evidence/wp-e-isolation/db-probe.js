const { Pool } = require('pg');
const pool = new Pool({
  host: '127.0.0.1', port: 55432, user: 'postgres',
  database: 'test_hse_sprint12_iso', password: '[REDACTED_SYNTHETIC_TEST_VALUE]',
  connectionTimeoutMillis: 5000,
});
(async () => {
  const t0 = Date.now();
  try {
    const c = await pool.connect();
    const r = await c.query('SELECT now() as now, current_database() db');
    c.release();
    console.log('CONNECT_OK', Date.now() - t0, 'ms', r.rows[0]);
  } catch (e) {
    console.log('CONNECT_FAIL', Date.now() - t0, 'ms', e.message);
  } finally { await pool.end(); }
})();
