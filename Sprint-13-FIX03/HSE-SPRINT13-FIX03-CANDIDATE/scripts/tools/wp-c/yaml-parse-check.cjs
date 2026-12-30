const yaml = require("F:/hse-sprint13-fix03-gate/worktrees/wp-c/server/node_modules/js-yaml");
const fs = require("fs");
const path = require("path");
const wt = process.argv[2];
const baselineDir = process.argv[3];
const files = [
  "deploy/docker-compose.production.yml",
  ".github/workflows/ci-cd.yml",
  ".github/workflows/deploy.yml",
  ".github/workflows/ci.yml",
  ".github/workflows/ci-quality-gate.yml",
  ".github/workflows/docker-build.yml",
  ".github/workflows/security-scan.yml",
];
function parse(p) {
  try { yaml.load(fs.readFileSync(p, "utf8")); return { ok: true }; }
  catch (e) { return { ok: false, error: String(e.message || e).slice(0, 300) }; }
}
const result = { modified: {}, baseline: {} };
for (const f of files) {
  result.modified[f] = parse(path.join(wt, f));
  const b = path.join(baselineDir, path.basename(f));
  if (fs.existsSync(b)) result.baseline[f] = parse(b);
}
console.log(JSON.stringify(result, null, 2));
