#!/usr/bin/env node
/**
 * Desktop route integrity checker for HSE-DESKTOP-OVERALL-RUNNABLE-VERSION-01.
 *
 * Checks, without starting the app:
 *   1. every lazy route component referenced with the `#/` alias exists on disk;
 *   2. vue-router route names are unique across all route modules (duplicate
 *      names cause the last definition to silently overwrite the first);
 *   3. every route module default-exports a routes array.
 *
 * Usage: node tools/verify-desktop-route-integrity.mjs
 * Exit code 0 = clean, 1 = integrity problems found.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.cwd());
const routeDir = path.join(root, '安全看板vben', 'apps', 'web-naive', 'src', 'router', 'routes', 'modules');
const srcDir = path.join(root, '安全看板vben', 'apps', 'web-naive', 'src');

if (!fs.existsSync(routeDir)) {
  console.error(`ROUTE_DIR_MISSING ${routeDir}`);
  process.exit(1);
}

const files = fs.readdirSync(routeDir).filter((f) => f.endsWith('.ts')).sort();
const problems = [];
const nameOwners = new Map();
let routeCount = 0;
let componentCount = 0;

for (const file of files) {
  const abs = path.join(routeDir, file);
  const text = fs.readFileSync(abs, 'utf8');

  if (!/export\s+default\s+routes/.test(text)) {
    problems.push(`${file}: missing "export default routes"`);
  }

  const names = [...text.matchAll(/\bname\s*:\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
  for (const name of names) {
    routeCount += 1;
    if (nameOwners.has(name)) {
      problems.push(`${file}: duplicate route name "${name}" (already in ${nameOwners.get(name)})`);
    } else {
      nameOwners.set(name, file);
    }
  }

  const components = [...text.matchAll(/component\s*:\s*\(\)\s*=>\s*import\(\s*['"](#\/[^'"]+)['"]\s*\)/g)].map(
    (m) => m[1],
  );
  for (const alias of components) {
    componentCount += 1;
    const rel = alias.replace(/^#\//, '');
    const candidate = path.join(srcDir, rel);
    const candidates = [candidate, `${candidate}.vue`, `${candidate}.ts`, path.join(candidate, 'index.vue')];
    if (!candidates.some((p) => fs.existsSync(p))) {
      problems.push(`${file}: component not found -> ${alias}`);
    }
  }
}

console.log(
  JSON.stringify(
    {
      routeModules: files.length,
      routeNames: routeCount,
      lazyComponents: componentCount,
      problems,
    },
    null,
    2,
  ),
);
process.exit(problems.length ? 1 : 0);
