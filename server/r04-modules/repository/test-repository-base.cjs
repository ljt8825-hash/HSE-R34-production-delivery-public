/**
 * WP-A fail-closed 测试：pgRepositoryBase（注入式，零真库连接）
 * 运行: node server/r04-modules/repository/test-repository-base.cjs
 */
'use strict'
const assert = require('assert')
const base = require('./pgRepositoryBase')

let passed = 0, failed = 0
async function test(name, fn) {
  try { await fn(); console.log('PASS ' + name); passed++ }
  catch (e) { console.log('FAIL ' + name + ' :: ' + e.message); failed++ }
}

;(async () => {
  await test('A-01 classifyPgError: 42P01 → STORAGE_NOT_PROVISIONED(503)', async () => {
    const c = base.classifyPgError({ code: '42P01', message: 'relation "x" does not exist' })
    assert.strictEqual(c.code, 'STORAGE_NOT_PROVISIONED'); assert.strictEqual(c.httpStatus, 503)
  })
  await test('A-02 classifyPgError: ECONNREFUSED → CONNECTION_FAILED(503)', async () => {
    assert.strictEqual(base.classifyPgError({ code: 'ECONNREFUSED' }).code, 'CONNECTION_FAILED')
    assert.strictEqual(base.classifyPgError({ code: '28P01' }).code, 'CONNECTION_FAILED')
  })
  await test('A-03 classifyPgError: 23505 → DUPLICATE_KEY(409)', async () => {
    const c = base.classifyPgError({ code: '23505', message: 'duplicate key' })
    assert.strictEqual(c.code, 'DUPLICATE_KEY'); assert.strictEqual(c.httpStatus, 409)
  })
  await test('A-04 withTx(pool): 成功路径 BEGIN→COMMIT→release', async () => {
    const calls = []
    const client = { query: async (s) => { calls.push(s); return { rows: [] } }, release: () => calls.push('release') }
    const pool = { connect: async () => client }
    const r = await base.withTx(pool, async (c) => { await c.query('INSERT 1'); return 'ok' })
    assert.strictEqual(r, 'ok')
    assert.deepStrictEqual(calls, ['BEGIN', 'INSERT 1', 'COMMIT', 'release'])
  })
  await test('A-05 withTx(pool): fn 抛错 → ROLLBACK + release + 原错误保留', async () => {
    const calls = []
    const client = { query: async (s) => { calls.push(s); return { rows: [] } }, release: () => calls.push('release') }
    const pool = { connect: async () => client }
    let caught = null
    try { await base.withTx(pool, async () => { throw new Error('biz fail') }) } catch (e) { caught = e }
    assert.strictEqual(caught.message, 'biz fail')
    assert(calls.includes('ROLLBACK') && calls.includes('release'))
  })
  await test('A-06 withTx(pool): PG 5位错误码 → RepositoryError 受控转换', async () => {
    const client = { query: async (s) => { if (s !== 'BEGIN' && s !== 'COMMIT' && s !== 'ROLLBACK') { const e = new Error('relation "induction_records" does not exist'); e.code = '42P01'; throw e } return { rows: [] } }, release: () => {} }
    const pool = { connect: async () => client }
    let caught = null
    try { await base.withTx(pool, async (c) => { await c.query('SELECT 1') }) } catch (e) { caught = e }
    assert(caught instanceof base.RepositoryError)
    assert.strictEqual(caught.code, 'STORAGE_NOT_PROVISIONED'); assert.strictEqual(caught.httpStatus, 503)
  })
  await test('A-07 withTx(external client): 透传契约——不 COMMIT 不 release', async () => {
    const calls = []
    const client = { query: async (s) => { calls.push(s); return { rows: [] } }, release: () => calls.push('release') }
    await base.withTx(client, async (c) => { await c.query('SELECT 1') }, { useExternalClient: client })
    assert(!calls.includes('BEGIN') && !calls.includes('COMMIT') && !calls.includes('release'))
  })
  await test('A-08 queryOne: 表不存在 fail-closed（绝不返回空数组冒充正常）', async () => {
    const pool = { query: async () => { const e = new Error('relation does not exist'); e.code = '42P01'; throw e } }
    let caught = null
    try { await base.queryOne(pool, 'SELECT * FROM nothing') } catch (e) { caught = e }
    assert(caught instanceof base.RepositoryError && caught.code === 'STORAGE_NOT_PROVISIONED')
  })
  await test('A-09 迁移编号登记：035~038 均为 DRAFT_NOT_RUN 且挂门禁', async () => {
    assert.strictEqual(base.R04_MIGRATION_DRAFTS.length, 4)
    for (const d of base.R04_MIGRATION_DRAFTS) assert.strictEqual(d.status, 'DRAFT_NOT_RUN')
    assert.strictEqual(base.R04_MIGRATION_DRAFTS.find(d => d.version === '035').gate, 'C-05')
    assert.strictEqual(base.R04_MIGRATION_DRAFTS.find(d => d.version === '036').gate, 'C-07')
  })
  await test('A-10 编号冲突检查：与既有版本 001 无冲突；伪占 035 可检出', async () => {
    assert.deepStrictEqual(base.checkVersionConflicts(['001']), [])
    assert.deepStrictEqual(base.checkVersionConflicts(['001', '035']), [{ version: '035', conflict: true }])
  })
  await test('A-11 SQL 草案静态门禁：四份草案均标 DRAFT_NOT_RUN 且零 EXECUTE 语句', async () => {
    const fs = require('fs'), path = require('path')
    for (const d of base.R04_MIGRATION_DRAFTS) {
      const txt = fs.readFileSync(path.join(__dirname, 'sql-drafts', d.file), 'utf8')
      assert(/DRAFT_NOT_RUN/.test(txt), d.file + ' 缺 DRAFT_NOT_RUN 标记')
      assert(!/GRANT|INSERT INTO public\.users|DROP DATABASE/i.test(txt), d.file + ' 含越权语句')
    }
  })
  await test('A-12 ROLLBACK 失败时原错误优先（不吞错）', async () => {
    const client = { query: async (s) => { if (s === 'ROLLBACK') throw new Error('rollback fail'); return { rows: [] } }, release: () => {} }
    const pool = { connect: async () => client }
    let caught = null
    try { await base.withTx(pool, async () => { throw new Error('original biz error') }) } catch (e) { caught = e }
    assert.strictEqual(caught.message, 'original biz error')
  })

  console.log(`SUMMARY WP-A: total=${passed + failed} passed=${passed} failed=${failed}`)
  process.exit(failed > 0 ? 1 : 0)
})()
