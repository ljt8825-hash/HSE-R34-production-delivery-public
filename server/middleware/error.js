const { error } = require('./response');

// HSE-R11-WP-B：PG 连接失败/超时/连接池失效统一识别为 503，不得被当作空数据或 HTTP 200。
const DB_UNAVAILABLE_CODES = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EHOSTUNREACH', 'EPIPE', 'EAI_AGAIN',
  '57P01', '57P02', '57P03', // admin shutdown / crash shutdown / cannot connect now
  '08000', '08001', '08003', '08004', '08006', '08007', '08P01', // connection exceptions
  '53300', // too many connections
  '57014', // statement_timeout：查询超时
]);
const DB_UNAVAILABLE_MESSAGE_RE = /timeout exceeded when trying to connect|Connection terminated|Query read timeout|statement timeout|canceling statement due to statement timeout|connection error and is not queryable|Cannot use a pool after calling end|Client was closed|ECONNREFUSED/i;

function isDatabaseUnavailableError(err) {
  if (!err) return false;
  if (DB_UNAVAILABLE_CODES.has(String(err.code || ''))) return true;
  return DB_UNAVAILABLE_MESSAGE_RE.test(String(err.message || ''));
}

const errorHandler = (err, req, res, next) => {
  // 记录完整错误到服务端日志
  console.error('[ERROR]', err.message, err.stack);

  const isProduction = process.env.NODE_ENV === 'production';

  // PG 不可用：明确 503，不返回业务成功、空数据或内存数据
  if (isDatabaseUnavailableError(err)) {
    res.set('Retry-After', '1');
    return res.status(503).json(error(-503, '数据库服务暂不可用，请稍后重试', null));
  }

  // PostgreSQL 错误码特殊处理
  if (err.code === '42P01') {
    return res.status(500).json(error(-1, '数据库表不存在，请检查数据库初始化', null));
  } else if (err.code === '28P01') {
    return res.status(401).json(error(-2, '数据库连接权限不足（密码错误或用户不存在）', null));
  } else if (err.code === '53300') {
    return res.status(500).json(error(-3, '数据库连接数超限', null));
  } else if (err.code === '3D000') {
    return res.status(500).json(error(-6, '数据库不存在，请先创建', null));
  } else if (err.code === 'LIMIT_FILE_SIZE' || err.code === 'UNSUPPORTED_FILE_TYPE') {
    return res.status(400).json(error(-4, err.message || '文件上传失败', null));
  } else if (err.name === 'ValidationError') {
    return res.status(400).json(error(-5, err.message, null));
  } else {
    const statusCode = err.statusCode || 500;
    // 生产环境隐藏内部错误详情
    const message = isProduction
      ? '服务器内部错误'
      : (err.message || '服务器内部错误');
    res.status(statusCode).json(error(-1, message, isProduction ? null : { stack: err.stack }));
  }
};

// 兼容历史控制器：它们在 catch 中把 err.message 包成 HTTP 200 的 error(-1, ...)。
// 该中间件在响应出口识别 PG 不可用错误并统一升级为 503，防止 200 假失败掩盖数据库故障。
function dbUnavailableResponseGuard(req, res, next) {
  const rawJson = res.json.bind(res);
  res.json = (body) => {
    if (body && body.success === false && typeof body.message === 'string'
        && isDatabaseUnavailableError({ message: body.message })) {
      res.status(503);
      res.set('Retry-After', '1');
      return rawJson(error(-503, '数据库服务暂不可用，请稍后重试', null));
    }
    return rawJson(body);
  };
  next();
}

const notFound = (req, res, next) => {
  res.status(404).json(error(-100, `API路径不存在: ${req.originalUrl}`, null));
};

module.exports = {
  errorHandler,
  dbUnavailableResponseGuard,
  notFound,
  isDatabaseUnavailableError
};
