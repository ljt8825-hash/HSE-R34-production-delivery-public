'use strict';
const { isDatabaseUnavailableError, dbUnavailableResponseGuard } = require('../middleware/error');

describe('R16 PG statement timeout guard', () => {
  test('canceling statement due to statement timeout is recognized as database unavailable', () => {
    expect(isDatabaseUnavailableError({ message: 'canceling statement due to statement timeout' })).toBe(true);
    expect(isDatabaseUnavailableError({ message: 'statement timeout' })).toBe(true);
    expect(isDatabaseUnavailableError({ code: '57014', message: 'canceling statement due to statement timeout' })).toBe(true);
  });

  test('dbUnavailableResponseGuard upgrades legacy HTTP 200 error(-1, statement timeout) to HTTP 503', () => {
    let statusCode = 200;
    let bodySent = null;
    const headers = {};
    const req = {};
    const res = {
      status(code) { statusCode = code; return this; },
      set(k, v) { headers[k] = v; return this; },
      json(body) { bodySent = body; return this; },
    };
    res.json = res.json.bind(res);
    dbUnavailableResponseGuard(req, res, () => {});
    res.json({ code: -1, success: false, message: 'canceling statement due to statement timeout', data: null });
    expect(statusCode).toBe(503);
    expect(headers['Retry-After']).toBe('1');
    expect(bodySent.success).toBe(false);
    expect(bodySent.code).toBe(-503);
  });

  test('normal business error is not upgraded', () => {
    let statusCode = 200;
    let bodySent = null;
    const req = {};
    const res = {
      status(code) { statusCode = code; return this; },
      set() { return this; },
      json(body) { bodySent = body; return this; },
    };
    res.json = res.json.bind(res);
    dbUnavailableResponseGuard(req, res, () => {});
    res.json({ code: -1, success: false, message: '隐患描述不能为空', data: null });
    expect(statusCode).toBe(200);
    expect(bodySent.code).toBe(-1);
  });
});