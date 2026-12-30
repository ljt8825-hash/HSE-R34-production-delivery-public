'use strict';

/**
 * 本机隔离 Worker 运行测试专用 Mock 飞书客户端（绝不连接真实飞书/网络）。
 * 状态与调用次数持久化到 LOCAL_MOCK_FEISHU_STATE；故障注入控制文件 LOCAL_MOCK_FEISHU_CONTROL。
 */
const fs = require('fs');

function statePath() {
  if (!process.env.LOCAL_MOCK_FEISHU_STATE) {
    throw new Error('LOCAL_MOCK_FEISHU_STATE 未配置');
  }
  return process.env.LOCAL_MOCK_FEISHU_STATE;
}

function controlPath() {
  return process.env.LOCAL_MOCK_FEISHU_CONTROL || '';
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(statePath(), 'utf8'));
  } catch (_) {
    return { nextSeq: 1, records: [], calls: { searchRecords: 0, createRecord: 0, updateRecord: 0, failures: 0 } };
  }
}

function writeState(state) {
  fs.writeFileSync(statePath(), JSON.stringify(state, null, 2), 'utf8');
}

function readControl() {
  const p = controlPath();
  if (!p) return {};
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (_) {
    return {};
  }
}

function maybeInjectFailure(state) {
  const control = readControl();
  if (Number(control.failNext) > 0) {
    control.failNext = Number(control.failNext) - 1;
    fs.writeFileSync(controlPath(), JSON.stringify(control, null, 2), 'utf8');
    state.calls.failures += 1;
    writeState(state);
    throw new Error('MOCK_FEISHU_HTTP_500: simulated temporary provider failure');
  }
}

async function createFeishuClient() {
  return {
    async searchRecords({ fieldName, value }) {
      const state = readState();
      state.calls.searchRecords += 1;
      maybeInjectFailure(state);
      const items = state.records
        .filter((r) => r.fields && String(r.fields[fieldName]) === String(value))
        .map((r) => ({ record_id: r.record_id, fields: r.fields }));
      writeState(state);
      return { items };
    },
    async createRecord({ fields }) {
      const state = readState();
      state.calls.createRecord += 1;
      maybeInjectFailure(state);
      const recordId = `local_rec_${state.nextSeq}`;
      state.nextSeq += 1;
      state.records.push({ record_id: recordId, fields });
      writeState(state);
      return { recordId, record_id: recordId };
    },
    async updateRecord({ recordId, fields }) {
      const state = readState();
      state.calls.updateRecord += 1;
      maybeInjectFailure(state);
      const rec = state.records.find((r) => r.record_id === recordId);
      if (!rec) throw new Error(`MOCK_FEISHU_RECORD_NOT_FOUND: ${recordId}`);
      rec.fields = { ...rec.fields, ...fields };
      writeState(state);
      return { recordId, record_id: recordId };
    },
  };
}

module.exports = { createFeishuClient };
