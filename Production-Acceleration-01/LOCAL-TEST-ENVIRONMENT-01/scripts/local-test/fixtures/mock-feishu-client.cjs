'use strict';
// 本机隔离测试专用飞书客户端桩：仅写本地 JSON，不发起任何网络请求，不接触真实飞书/腾讯云。
const fs = require('fs');
const path = require('path');
const BASE = process.env.LOCAL_FEISHU_STUB_DIR || path.join(__dirname, '..');
const STATE = path.join(BASE, 'mock-feishu-state.json');
const CONTROL = path.join(BASE, 'mock-feishu-control.json');
const CALLS = path.join(BASE, 'mock-feishu-calls.jsonl');
function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; } }
function writeJson(file, obj) { fs.writeFileSync(file, JSON.stringify(obj, null, 2)); }
function recordCall(entry) { fs.appendFileSync(CALLS, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n'); }
function control() { return readJson(CONTROL, { mode: 'ok' }); }
function maybeFail(op, args) {
  const c = control();
  if (c.mode === 'fail-all') {
    recordCall({ op, injectedFail: true });
    const err = new Error('LOCAL_STUB_INJECTED_TRANSIENT_FAILURE');
    err.code = 'LOCAL_STUB_TRANSIENT';
    err.retryable = true;
    throw err;
  }
  if (c.mode === 'fail-once') {
    const seen = Number(c.failOnceUsed || 0);
    if (seen === 0) {
      writeJson(CONTROL, { ...c, failOnceUsed: 1 });
      recordCall({ op, injectedFail: true });
      const err = new Error('LOCAL_STUB_INJECTED_ONCE_FAILURE');
      err.code = 'LOCAL_STUB_TRANSIENT';
      err.retryable = true;
      throw err;
    }
  }
}
const client = {
  async searchRecords({ fieldName, value }) {
    maybeFail('searchRecords', { fieldName, value });
    const st = readJson(STATE, { records: {}, seq: 0 });
    const items = Object.values(st.records).filter((r) => String(r.fields[fieldName]) === String(value)).map((r) => ({ record_id: r.record_id, fields: { ...r.fields } }));
    recordCall({ op: 'searchRecords', fieldName, value, matched: items.length });
    return { items };
  },
  async createRecord({ fields }) {
    maybeFail('createRecord', { fields });
    const st = readJson(STATE, { records: {}, seq: 0 });
    st.seq = Number(st.seq || 0) + 1;
    const id = `rec_local_${String(st.seq).padStart(4, '0')}`;
    st.records[id] = { record_id: id, fields: { ...fields } };
    writeJson(STATE, st);
    recordCall({ op: 'createRecord', recordId: id });
    return { recordId: id };
  },
  async updateRecord({ recordId, fields }) {
    maybeFail('updateRecord', { recordId, fields });
    const st = readJson(STATE, { records: {}, seq: 0 });
    if (!st.records[recordId]) {
      const err = new Error('LOCAL_STUB_RECORD_NOT_FOUND');
      err.httpStatus = 404;
      err.retryable = false;
      throw err;
    }
    st.records[recordId].fields = { ...st.records[recordId].fields, ...fields };
    writeJson(STATE, st);
    recordCall({ op: 'updateRecord', recordId });
    return { recordId, ok: true };
  },
};
module.exports = { feishuClient: client };
