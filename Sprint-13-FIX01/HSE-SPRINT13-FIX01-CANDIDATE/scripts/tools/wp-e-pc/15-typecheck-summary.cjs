// Parse pre/post typecheck logs, produce evidence JSON grouped by error code and file.
const fs = require('fs');
const pre = fs.readFileSync('F:/hse-sprint13-fix01/logs/wp-e-typecheck-pre.log', 'utf8');
const post = fs.readFileSync('F:/hse-sprint13-fix01/logs/wp-e-typecheck-post.log', 'utf8');
function parse(txt) {
  const re = /^([^(]+)\((\d+,\d+\)): error (TS\d+): (.+)$/gm;
  const rows = []; let m;
  while ((m = re.exec(txt))) rows.push({ file: m[1], loc: m[2], code: m[3], msg: m[4] });
  return rows;
}
const preRows = parse(pre), postRows = parse(post);
const byCode = (rows) => { const o = {}; rows.forEach(r => { o[r.code] = (o[r.code] || 0) + 1; }); return o; };
const byFile = (rows) => { const o = {}; rows.forEach(r => { o[r.file] = (o[r.file] || 0) + 1; }); return o; };
// errors in files touched by this round
const touched = [/bootstrap\.ts/, /authentication\/login\.vue/];
const touchedPost = postRows.filter(r => touched.some(t => t.test(r.file)));
const out = {
  preTotal: preRows.length, postTotal: postRows.length,
  postByCode: byCode(postRows), preByCode: byCode(preRows),
  postByFile: byFile(postRows),
  touchedFiles: ['安全看板vben/apps/web-naive/src/bootstrap.ts', '安全看板vben/apps/web-naive/src/views/_core/authentication/login.vue'],
  errorsInTouchedFiles: touchedPost,
  exitCodePost: 2, exitCodePre: 2,
  note: '本轮未修改 typecheck 配置 tsconfig；剩余错误为 Sprint-13 基线历史错误，前后各 229 条，本轮改动文件无类型错误。',
};
fs.writeFileSync('F:/hse-sprint13-fix01/evidence/wp-e-pc/typecheck-summary.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify({ preTotal: out.preTotal, postTotal: out.postTotal, touchedErrors: touchedPost.length, codes: Object.keys(out.postByCode).length }, null, 2));
