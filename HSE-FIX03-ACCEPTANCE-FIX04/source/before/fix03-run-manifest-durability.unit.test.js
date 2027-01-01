'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const safety = require('../scripts/lib/fix03-test-safety.cjs');
const runManifest = require('../scripts/lib/fix03-run-manifest.cjs');

const DB = safety.validateTargetConfig({ host: '127.0.0.1', port: 55433, user: 'postgres', database: 'test_hse_fix03_safety' });

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'fix03-durability-')); }
function rmrf(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
function makeManifest(tag) {
  const ident = safety.makeTestIdentities(tag, 1700000000000);
  return runManifest.createManifest({ runTag: tag, db: DB, appid: ident.appid, identities: ident });
}
function eio(stage) {
  const e = new Error(`INJECTED_${stage}_EIO`);
  e.code = 'EIO';
  return e;
}
function makeRecordingIo() {
  const calls = [];
  const io = {
    __wrapsRealFs: true,
    calls,
    openSync(p, flags, mode) { calls.push({ op: 'open', path: p, flags }); return fs.openSync(p, flags, mode); },
    writeFileSync(fd, data, enc) { calls.push({ op: 'write' }); return fs.writeFileSync(fd, data, enc); },
    fsyncSync(fd) { calls.push({ op: 'fsync' }); return fs.fsyncSync(fd); },
    closeSync(fd) { calls.push({ op: 'close' }); return fs.closeSync(fd); },
    renameSync(from, to) { calls.push({ op: 'rename', from, to }); return fs.renameSync(from, to); },
    existsSync(p) { return fs.existsSync(p); },
    unlinkSync(p) { calls.push({ op: 'unlink', path: p }); return fs.unlinkSync(p); },
  };
  return io;
}

describe('FIX03 WP-B durable manifest writes and schema validation', () => {
  let dir;
  beforeEach(() => { dir = tmpDir(); });
  afterEach(() => { rmrf(dir); });

  test('atomic write fsyncs temp file before rename and fsyncs directory after rename', () => {
    const tag = 'FIX03-DUR-OK-1';
    const file = path.join(dir, `${tag}.json`);
    const m = makeManifest(tag);
    const io = makeRecordingIo();
    expect(runManifest.writeManifestAtomic(file, m, { fs: io })).toBe(file);
    const ops = io.calls.map((c) => c.op);
    const firstFsync = ops.indexOf('fsync');
    const rename = ops.indexOf('rename');
    const secondFsync = ops.indexOf('fsync', firstFsync + 1);
    expect(firstFsync).toBeGreaterThan(ops.indexOf('write'));
    expect(rename).toBeGreaterThan(firstFsync);
    expect(secondFsync).toBeGreaterThan(rename);
    const dirOpen = io.calls.find((c, i) => c.op === 'open' && i > rename && c.path === dir && c.flags === 'r');
    expect(dirOpen).toBeTruthy();
    expect(fs.existsSync(file)).toBe(true);
    expect(runManifest.readManifest(file).runTag).toBe(tag);
    expect(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toHaveLength(0);
  });

  test('temp file write failure fails safely, keeps original manifest and removes temp file', () => {
    const tag = 'FIX03-DUR-WFAIL';
    const file = path.join(dir, `${tag}.json`);
    const original = makeManifest(tag);
    original.status = 'active';
    original.note = 'ORIGINAL';
    runManifest.writeManifestAtomic(file, original);
    const before = fs.readFileSync(file, 'utf8');
    const changed = makeManifest(tag);
    changed.note = 'SHOULD_NOT_PERSIST';
    const io = makeRecordingIo();
    io.writeFileSync = () => { throw eio('write'); };
    expect(() => runManifest.writeManifestAtomic(file, changed, { fs: io })).toThrow(expect.objectContaining({ code: 'MANIFEST_WRITE_FAILED' }));
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    expect(fs.readdirSync(dir)).toEqual([`${tag}.json`]);
  });

  test('temp file fsync failure fails safely, keeps original manifest and cleans temp file', () => {
    const tag = 'FIX03-DUR-FFAIL';
    const file = path.join(dir, `${tag}.json`);
    const original = makeManifest(tag);
    original.note = 'ORIGINAL';
    runManifest.writeManifestAtomic(file, original);
    const before = fs.readFileSync(file, 'utf8');
    const changed = makeManifest(tag);
    changed.note = 'SHOULD_NOT_PERSIST';
    const io = makeRecordingIo();
    io.fsyncSync = () => { throw eio('fsync_file'); };
    expect(() => runManifest.writeManifestAtomic(file, changed, { fs: io })).toThrow(expect.objectContaining({ code: 'MANIFEST_FSYNC_FILE_FAILED' }));
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    expect(fs.readdirSync(dir)).toEqual([`${tag}.json`]);
  });

  test('rename failure fails safely, keeps original manifest and removes temp file', () => {
    const tag = 'FIX03-DUR-RFAIL';
    const file = path.join(dir, `${tag}.json`);
    const original = makeManifest(tag);
    original.note = 'ORIGINAL';
    runManifest.writeManifestAtomic(file, original);
    const before = fs.readFileSync(file, 'utf8');
    const changed = makeManifest(tag);
    changed.note = 'SHOULD_NOT_PERSIST';
    const io = makeRecordingIo();
    io.renameSync = () => { throw eio('rename'); };
    expect(() => runManifest.writeManifestAtomic(file, changed, { fs: io })).toThrow(expect.objectContaining({ code: 'MANIFEST_RENAME_FAILED' }));
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    expect(fs.readdirSync(dir)).toEqual([`${tag}.json`]);
  });

  test('directory fsync failure is reported as failure, never silent success', () => {
    const tag = 'FIX03-DUR-DFAIL';
    const file = path.join(dir, `${tag}.json`);
    const changed = makeManifest(tag);
    const io = makeRecordingIo();
    let fsyncCalls = 0;
    io.fsyncSync = () => { fsyncCalls += 1; if (fsyncCalls === 2) throw eio('fsync_dir'); };
    expect(() => runManifest.writeManifestAtomic(file, changed, { fs: io })).toThrow(expect.objectContaining({ code: 'MANIFEST_FSYNC_DIR_FAILED' }));
    expect(fsyncCalls).toBe(2);
    // Rename already happened; failure is surfaced so callers never treat it as durable success.
    expect(fs.existsSync(file)).toBe(true);
    expect(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toHaveLength(0);
  });

  test('write rejects invalid manifest before touching disk', () => {
    const tag = 'FIX03-DUR-INVALID';
    const file = path.join(dir, `${tag}.json`);
    const m = makeManifest(tag);
    m.status = 'unknown_status';
    expect(() => runManifest.writeManifestAtomic(file, m)).toThrow(expect.objectContaining({ code: 'MANIFEST_SCHEMA_INVALID' }));
    expect(fs.existsSync(file)).toBe(false);
    expect(fs.readdirSync(dir)).toHaveLength(0);
  });

  test.each([
    ['truncated json', (tag) => `{"schemaVersion":"x","runTag":"${tag}",`, 'MANIFEST_JSON_INVALID'],
    ['missing records', (tag) => { const m = makeManifest(tag); delete m.records; return JSON.stringify(m); }, 'MANIFEST_SCHEMA_INVALID'],
    ['missing appid', (tag) => { const m = makeManifest(tag); delete m.appid; return JSON.stringify(m); }, 'MANIFEST_SCHEMA_INVALID'],
    ['invalid record id', (tag) => { const m = makeManifest(tag); m.records.hazard.push({ id: 'abc' }); return JSON.stringify(m); }, 'MANIFEST_SCHEMA_INVALID'],
    ['unsupported schema', (tag) => { const m = makeManifest(tag); m.schemaVersion = 'UNKNOWN-0'; return JSON.stringify(m); }, 'MANIFEST_SCHEMA_VERSION_UNSUPPORTED'],
    ['runTag file mismatch', (tag) => JSON.stringify(makeManifest(`${tag}-OTHER`)), 'MANIFEST_RUN_TAG_MISMATCH'],
  ])('readManifest fails closed on %s', (_name, makeRaw, code) => {
    const tag = 'FIX03-DUR-BAD';
    const file = path.join(dir, `${tag}.json`);
    fs.writeFileSync(file, makeRaw(tag), 'utf8');
    expect(() => runManifest.readManifest(file)).toThrow(expect.objectContaining({ code }));
  });

  test('legacy FIX02 schema manifest remains readable but new manifests use FIX03 schema', () => {
    const tag = 'FIX03-DUR-LEGACY';
    const file = path.join(dir, `${tag}.json`);
    const m = makeManifest(tag);
    expect(m.schemaVersion).toBe(runManifest.MANIFEST_SCHEMA_VERSION);
    m.schemaVersion = 'HSE-FIX03-ACCEPTANCE-FIX02-RUN-MANIFEST-1.0.0';
    runManifest.writeManifestAtomic(file, m);
    expect(runManifest.readManifest(file).schemaVersion).toBe('HSE-FIX03-ACCEPTANCE-FIX02-RUN-MANIFEST-1.0.0');
  });
});

describe('FIX03 WP-A recovery aggregate status and exit codes', () => {
  const { OVERALL_STATUS, RECOVERY_EXIT_CODES, summarizeRecoveryResults } = runManifest;
  const auto = { skipped: false, ok: true, manualReviewRequired: false, status: 'recovered' };
  const manual = { skipped: false, ok: false, manualReviewRequired: true, status: 'manual_review' };
  const failed = { skipped: false, ok: false, manualReviewRequired: false, status: 'active', error: 'boom' };
  const inputErr = { skipped: false, ok: false, manualReviewRequired: false, inputError: true, errorCode: 'MANIFEST_JSON_INVALID' };
  const skippedRecovered = { skipped: true, ok: true, manualReviewRequired: false, status: 'recovered', reason: 'status=recovered' };
  const skippedManual = { skipped: true, ok: false, manualReviewRequired: true, status: 'manual_review', reason: 'status=manual_review' };

  test('all automatic recoveries => allOk=true exit 0', () => {
    const r = summarizeRecoveryResults([auto, auto]);
    expect(r.overallStatus).toBe(OVERALL_STATUS.ALL_AUTO_SUCCESS);
    expect(r.allOk).toBe(true);
    expect(r.exitCode).toBe(0);
    expect(RECOVERY_EXIT_CODES[OVERALL_STATUS.ALL_AUTO_SUCCESS]).toBe(0);
  });

  test('manual review present => allOk=false and non-zero exit 3', () => {
    const r = summarizeRecoveryResults([manual]);
    expect(r.allOk).toBe(false);
    expect(r.overallStatus).toBe(OVERALL_STATUS.MANUAL_REVIEW_REQUIRED);
    expect(r.exitCode).toBe(RECOVERY_EXIT_CODES[OVERALL_STATUS.MANUAL_REVIEW_REQUIRED]);
    expect(r.exitCode).toBe(3);
    expect(r.manualReviewRequired).toBe(1);
    expect(r.failed).toBe(0);
  });

  test('partial success + partial manual => allOk=false, recovered counted, exit 3', () => {
    const r = summarizeRecoveryResults([auto, manual]);
    expect(r.allOk).toBe(false);
    expect(r.recovered).toBe(1);
    expect(r.manualReviewRequired).toBe(1);
    expect(r.failed).toBe(0);
    expect(r.exitCode).toBe(3);
  });

  test('previously recovered skipped task plus another manual-review task => still not allOk, recovered not reprocessed', () => {
    const r = summarizeRecoveryResults([skippedRecovered, manual]);
    expect(r.allOk).toBe(false);
    expect(r.recovered).toBe(0);
    expect(r.skipped).toBe(1);
    expect(r.manualReviewRequired).toBe(1);
    expect(r.exitCode).toBe(3);
  });

  test('skipped manual_review manifest remains unresolved => allOk=false exit 3', () => {
    const r = summarizeRecoveryResults([skippedManual]);
    expect(r.allOk).toBe(false);
    expect(r.manualReviewRequired).toBe(1);
    expect(r.exitCode).toBe(3);
  });

  test('recovery failure => exit 1; failure dominates manual-review-only exit', () => {
    const r1 = summarizeRecoveryResults([auto, failed]);
    expect(r1.allOk).toBe(false);
    expect(r1.failed).toBe(1);
    expect(r1.exitCode).toBe(1);
    expect(r1.overallStatus).toBe(OVERALL_STATUS.RECOVERY_FAILED);
    const r2 = summarizeRecoveryResults([manual, failed]);
    expect(r2.manualReviewRequired).toBe(1);
    expect(r2.failed).toBe(1);
    expect(r2.exitCode).toBe(1);
  });

  test('input / identity error => exit 2 dominates other statuses', () => {
    const r = summarizeRecoveryResults([inputErr, manual, failed]);
    expect(r.allOk).toBe(false);
    expect(r.inputErrors).toBe(1);
    expect(r.manualReviewRequired).toBe(1);
    expect(r.failed).toBe(1);
    expect(r.overallStatus).toBe(OVERALL_STATUS.INPUT_OR_IDENTITY_ERROR);
    expect(r.exitCode).toBe(2);
  });

  test('zero manifests is a truthful no-op success', () => {
    const r = summarizeRecoveryResults([]);
    expect(r.allOk).toBe(true);
    expect(r.exitCode).toBe(0);
    expect(r.scanned).toBe(0);
  });
});
