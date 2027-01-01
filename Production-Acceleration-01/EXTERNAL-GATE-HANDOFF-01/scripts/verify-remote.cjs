const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const REPO = 'ljt8825-hash/HSE-R34-production-delivery-public';
const STAGE = 'F:/hse-local-test/deliverables/upload-staging/EXTERNAL-GATE-HANDOFF-01';
const PREFIX = 'Production-Acceleration-01/EXTERNAL-GATE-HANDOFF-01';
const ZIP_NAME = 'HSE-EXTERNAL-GATE-HANDOFF-01.zip';
const RES = JSON.parse(fs.readFileSync('F:/hse-local-test/deliverables/upload-result-external-gate-handoff-01.json', 'utf8'));
function ghApi(endpoint) {
  const out = execFileSync('gh', ['api', endpoint], { maxBuffer: 1024 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).toString('utf8');
  return JSON.parse(out);
}
function walk(dir, out = [], base = dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out, base);
    else out.push(path.relative(base, p).replace(/\\/g, '/'));
  }
  return out;
}
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
(async () => {
  const localFiles = walk(STAGE).sort();
  const localMap = new Map(localFiles.map(rel => {
    const p = path.join(STAGE, rel);
    const b = fs.readFileSync(p);
    return [rel, { path: p, size: b.length, sha256: sha256(b) }];
  }));
  const rec = ghApi(`repos/${REPO}/git/trees/${RES.new_tree}?recursive=1`);
  const remoteEntries = (rec.tree || []).filter(e => e.type === 'blob' && e.path.startsWith(PREFIX + '/'));
  const remoteFiles = remoteEntries.map(e => ({ rel: e.path.slice(PREFIX.length + 1), path: e.path, sha: e.sha, size: e.size })).sort((a, b) => a.rel.localeCompare(b.rel));
  const localSet = new Set(localFiles);
  const remoteSet = new Set(remoteFiles.map(f => f.rel));
  const missingRemote = [...localSet].filter(x => !remoteSet.has(x));
  const extraRemote = [...remoteSet].filter(x => !localSet.has(x));
  const rows = [];
  let mismatches = 0;
  for (const rf of remoteFiles) {
    const lf = localMap.get(rf.rel);
    if (!lf) {
      mismatches++;
      rows.push({ rel: rf.rel, localSize: null, remoteSize: rf.size, localSha256: null, remoteSha256: 'N/A', match: false });
      continue;
    }
    const blob = ghApi(`repos/${REPO}/git/blobs/${rf.sha}`);
    const content = Buffer.from(blob.content, blob.encoding === 'base64' ? 'base64' : 'utf8');
    const rsha = sha256(content);
    const match = (content.length === lf.size && rsha === lf.sha256);
    if (!match) mismatches++;
    rows.push({ rel: rf.rel, localSize: lf.size, remoteSize: content.length, localSha256: lf.sha256, remoteSha256: rsha, match });
  }
  const sumsRemote = rows.find(r => r.rel === 'SHA256SUMS');
  const sumLines = fs.readFileSync(path.join(STAGE, 'SHA256SUMS'), 'utf8').trim().split(/\r?\n/).filter(Boolean);
  let sumsBad = 0;
  for (const line of sumLines) {
    const m = line.match(/^([0-9a-f]{64})  (.+)$/);
    if (!m) { sumsBad++; continue; }
    const lf = localMap.get(m[2]);
    if (!lf || lf.sha256 !== m[1]) sumsBad++;
    const rem = rows.find(r => r.rel === m[2]);
    if (!rem || rem.remoteSha256 !== m[1]) sumsBad++;
  }
  const baseRec = ghApi(`repos/${REPO}/git/trees/${RES.base_tree}?recursive=1`);
  const filterOut = (tree) => new Map((tree.tree || []).filter(e => e.type === 'blob' && !e.path.startsWith(PREFIX + '/')).map(e => [e.path, e.sha]));
  const baseOut = filterOut(baseRec);
  const newOut = filterOut(rec);
  let outsideChanged = 0;
  for (const [p, s] of baseOut) if (newOut.get(p) !== s) outsideChanged++;
  for (const [p] of newOut) if (!baseOut.has(p)) outsideChanged++;
  const zipRow = rows.find(r => r.rel === ZIP_NAME);
  const summary = {
    repo: REPO, prefix: PREFIX, base_commit: RES.base_commit, base_tree: RES.base_tree, new_commit: RES.new_commit, new_tree: RES.new_tree,
    local_file_count: localFiles.length, remote_file_count: remoteFiles.length,
    missing_remote: missingRemote, extra_remote: extraRemote, checked: rows.length, mismatches,
    sha256sums_lines: sumLines.length, sha256sums_bad: sumsBad,
    outside_prefix_base_count: baseOut.size, outside_prefix_new_count: newOut.size, outside_prefix_changed_or_added: outsideChanged,
    zip_local_sha256: localMap.get(ZIP_NAME).sha256, zip_remote_sha256: zipRow ? zipRow.remoteSha256 : null, zip_match: zipRow ? zipRow.match : false,
    sha256sums_local_sha256: localMap.get('SHA256SUMS').sha256, sha256sums_remote_sha256: sumsRemote ? sumsRemote.remoteSha256 : null, sha256sums_match: sumsRemote ? sumsRemote.match : false,
    manual_commit_url: `https://github.com/${REPO}/commit/${RES.new_commit}`,
    verified_at: new Date().toISOString(),
    rows
  };
  const jsonOut = 'F:/hse-local-test/deliverables/remote-verify-external-gate-handoff-01.json';
  fs.writeFileSync(jsonOut, JSON.stringify(summary, null, 2));
  let md = `# HSE-EXTERNAL-GATE-HANDOFF-01 远端上传与逐文件 SHA256 回读核验报告\n\n`;
  md += `- 公开仓库：\`${REPO}\`\n- 目标目录：\`${PREFIX}/\`\n- 上传方式：GitHub Git Data API（create blob → create tree with base_tree → create commit → PATCH ref main，force=false）\n- 公开提交 URL：https://github.com/${REPO}/commit/${RES.new_commit}\n- 基线 commit：\`${RES.base_commit}\`（tree \`${RES.base_tree}\`）\n- 上传 commit：\`${RES.new_commit}\`（tree \`${RES.new_tree}\`）\n- 本地上传文件数：${localFiles.length}；远端回读文件数：${remoteFiles.length}\n- 缺失文件数：${missingRemote.length}；多余文件数：${extraRemote.length}；大小/内容 SHA256 不一致：${mismatches}\n- SHA256SUMS 行数：${sumLines.length}；校验失败行数：${sumsBad}\n- 目标目录前缀之外文件（base 与 new 对比）：base=${baseOut.size}、new=${newOut.size}，变化/新增=${outsideChanged}（0 表示未触碰其他工作线）\n- 原始 ZIP SHA256（本地）：\`${summary.zip_local_sha256}\`；（远端回读）：\`${summary.zip_remote_sha256}\`；一致：${summary.zip_match ? 'YES' : 'NO'}\n- SHA256SUMS SHA256（本地）：\`${summary.sha256sums_local_sha256}\`；（远端回读）：\`${summary.sha256sums_remote_sha256}\`；一致：${summary.sha256sums_match ? 'YES' : 'NO'}\n\n`;
  md += `## 逐文件核验表\n\n| 文件（相对目标目录） | 本地大小 | 远端大小 | 本地 SHA256 | 远端回读 SHA256 | 一致 |\n| --- | ---: | ---: | --- | --- | --- |\n`;
  for (const r of rows) md += `| ${r.rel} | ${r.localSize ?? ''} | ${r.remoteSize ?? ''} | \`${r.localSha256 ?? ''}\` | \`${r.remoteSha256 ?? ''}\` | ${r.match ? 'YES' : 'NO'} |\n`;
  md += `\n## 结论\n\n`;
  const ok = mismatches === 0 && missingRemote.length === 0 && extraRemote.length === 0 && sumsBad === 0 && outsideChanged === 0 && localFiles.length === remoteFiles.length;
  md += ok ? `- 回读结果：**PASS**，逐文件大小与 SHA256 全部一致，SHA256SUMS 全部校验通过，目标前缀之外无任何改动。\n` : `- 回读结果：**FAIL**；详见上方不一致计数。\n`;
  md += `- 本任务公开证据不包含真实密钥、Token、真实个人信息或生产数据；安全扫描记录见证据包 \`evidence/SECURITY_SCAN.json\`（本地合成测试密码、文档示例占位连接串及占位 IP 已在扫描报告中单独分类说明）。\n`;
  md += `- 本轮候选代码改动仅在独立交接分支/worktree，未推送 HSE 业务代码；未连接生产库、未读取/上传生产密钥。\n`;
  md += `- 证据上传成功不等于 ChatGPT 独立验收通过或生产准入；当前状态仍为 \`COMPLETED — WAITING FOR CHATGPT INDEPENDENT ACCEPTANCE\` / 技术 \`PASS_WITH_GAPS\` / 生产 \`PRODUCTION_NOT_READY\`；B-01~B-13 与 G-1~G-7 全部开放。\n`;
  fs.writeFileSync('F:/hse-local-test/deliverables/EXTERNAL-GATE-HANDOFF-01-REMOTE-READBACK-VERIFICATION.md', md);
  fs.writeFileSync('F:/hse-production-acceleration-01/deliveries/external-gate-handoff-01/REMOTE-READBACK-VERIFICATION.json', JSON.stringify(summary, null, 2));
  fs.writeFileSync('F:/hse-production-acceleration-01/deliveries/external-gate-handoff-01/REMOTE-READBACK-VERIFICATION.md', md);
  console.log(JSON.stringify({ ...summary, rows: undefined }, null, 2));
  if (!ok) process.exit(2);
})().catch(e => { console.error('VERIFY FAILED', e); process.exit(1); });
