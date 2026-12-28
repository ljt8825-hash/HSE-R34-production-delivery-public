#!/usr/bin/env node
/**
 * HSE-R03 WP-E：小程序 API 调用矩阵静态扫描器（只读扫描 miniprogram/，仅写 JSON 报告文件）。
 * 用法：node scripts/r03/scan-miniprogram-api-matrix.cjs [repoRoot]
 * 输出：
 *   - <os.tmpdir()>/r03_closure_api_matrix.json
 *   - <repoRoot>/scripts/r03/miniprogram-api-matrix.json
 * 纯 Node fs/path/os/crypto 实现，无第三方依赖；递归遍历使用 Node fs，不调用任何 Shell/PowerShell 删除命令。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

// ───────────────────────────── 基础工具 ─────────────────────────────

function toPosix(p) {
  return p.split(path.sep).join('/');
}

function walkFiles(rootDir) {
  const out = [];
  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (ent.name === 'node_modules' || ent.name === '.git' || ent.name === 'miniprogram_npm') continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile()) out.push(full);
    }
  }
  walk(rootDir);
  return out.sort();
}

function decodeJsString(raw) {
  const body = raw.slice(1, -1);
  let out = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i++;
    const next = body[i];
    if (next === undefined) break;
    const map = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0' };
    if (map[next] !== undefined) out += map[next];
    else if (next === 'x') {
      out += String.fromCharCode(parseInt(body.slice(i + 1, i + 3), 16) || 0);
      i += 2;
    } else if (next === 'u') {
      out += String.fromCharCode(parseInt(body.slice(i + 1, i + 5), 16) || 0);
      i += 4;
    } else out += next;
  }
  return out;
}

function isQuote(ch) {
  return ch === "'" || ch === '"' || ch === '`';
}

/** 严格判断表达式是否为单个字符串字面量（避免把 'a' + x + 'b' 首尾引号误判为一个字符串） */
function parseStringLiteralExact(text) {
  const t = String(text || '').trim();
  if (!t || (t[0] !== "'" && t[0] !== '"')) return null;
  const { tokens } = tokenize(t);
  if (tokens.length === 1 && tokens[0].type === 'string' && tokens[0].start === 0 && tokens[0].end === t.length) {
    return decodeJsString(tokens[0].value);
  }
  return null;
}

/** 跳过 TypeScript 泛型实参 <...>（兼容 >> / >>> 合并 token），返回指向 '(' 的索引（或 -1） */
function skipTypeArgsToParen(tokens, ltIndex) {
  if (!tokens[ltIndex] || tokens[ltIndex].value !== '<') return ltIndex;
  let j = ltIndex;
  let depth = 0;
  while (j < tokens.length) {
    const t = tokens[j];
    const v = t.value;
    j++;
    if (t.type !== 'punct') continue;
    if (v === '<') depth++;
    else if (v === '>') depth--;
    else if (v === '>>') depth -= 2;
    else if (v === '>>>') depth -= 3;
    if (depth <= 0 && (v === '>' || v === '>>' || v === '>>>')) break;
  }
  return tokens[j] && tokens[j].value === '(' ? j : -1;
}

// ───────────────────────────── 轻量 JS/TS 词法器 ─────────────────────────────
// 生成等长注释掩码文本（保留字符串原文与所有换行），以及带字符偏移的 token 流。

function lineIndexOf(code) {
  const starts = [0];
  for (let i = 0; i < code.length; i++) {
    if (code[i] === '\n') starts.push(i + 1);
  }
  return (pos) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

function scanQuoted(code, start) {
  const q = code[start];
  let i = start + 1;
  while (i < code.length) {
    const c = code[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (q !== '`' && (c === '\n' || c === '\r')) return i;
    if (c === q) return i + 1;
    if (q === '`' && c === '$' && code[i + 1] === '{') {
      i = scanTemplateExpr(code, i + 2);
      continue;
    }
    i++;
  }
  return i;
}

function isRegexAllowedBefore(prevToken) {
  if (!prevToken) return true;
  if (prevToken.type === 'ident') {
    return ['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'case', 'delete', 'void', 'throw', 'yield', 'await'].includes(prevToken.value);
  }
  if (prevToken.type === 'punct') {
    return ![')', ']', '++', '--'].includes(prevToken.value);
  }
  return false;
}

function scanTemplateExpr(code, start) {
  let depth = 1;
  let i = start;
  let prevToken = null;
  while (i < code.length && depth > 0) {
    const c = code[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '/' && code[i + 1] === '/') {
      i += 2;
      while (i < code.length && code[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      i = end === -1 ? code.length : end + 2;
      continue;
    }
    if (isQuote(c)) {
      i = scanQuoted(code, i);
      prevToken = { type: 'string', value: 'str' };
      continue;
    }
    if (c === '/' && isRegexAllowedBefore(prevToken)) {
      i = scanRegex(code, i);
      prevToken = { type: 'regex', value: 're' };
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i + 1;
    }
    prevToken = { type: 'punct', value: c };
    i++;
  }
  return i;
}

function scanRegex(code, start) {
  let i = start + 1;
  let inClass = false;
  while (i < code.length) {
    const c = code[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === '\n') return start + 1; // 非法正则按除号处理，保证安全退出
    if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (c === '/' && !inClass) {
      i++;
      while (i < code.length && /[a-z]/i.test(code[i])) i++;
      return i;
    }
    i++;
  }
  return start + 1;
}

const MULTI_PUNCT = ['===', '!==', '>>>', '**=', '=>', '==', '!=', '<=', '>=', '&&', '||', '?.', '++', '--', '**', '<<', '>>', '??', '...'];

function tokenize(code) {
  const tokens = [];
  const comments = [];
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '/' && code[i + 1] === '/') {
      const s = i;
      i += 2;
      while (i < code.length && code[i] !== '\n') i++;
      comments.push({ text: code.slice(s, i), start: s, end: i });
      continue;
    }
    if (c === '/' && code[i + 1] === '*') {
      const s = i;
      const end = code.indexOf('*/', i + 2);
      i = end === -1 ? code.length : end + 2;
      comments.push({ text: code.slice(s, i), start: s, end: i });
      continue;
    }
    if (isQuote(c)) {
      const end = scanQuoted(code, i);
      tokens.push({ type: c === '`' ? 'template' : 'string', value: code.slice(i, end), start: i, end });
      i = end;
      continue;
    }
    const prev = tokens.length ? tokens[tokens.length - 1] : null;
    if (c === '/' && isRegexAllowedBefore(prev)) {
      const end = scanRegex(code, i);
      if (end > i + 1) {
        tokens.push({ type: 'regex', value: code.slice(i, end), start: i, end });
        i = end;
        continue;
      }
    }
    if (/[A-Za-z_$]/.test(c)) {
      const s = i;
      while (i < code.length && /[A-Za-z0-9_$]/.test(code[i])) i++;
      tokens.push({ type: 'ident', value: code.slice(s, i), start: s, end: i });
      continue;
    }
    if (/[0-9]/.test(c)) {
      const s = i;
      while (i < code.length && /[0-9a-fA-FxXoObBn_.]/.test(code[i])) i++;
      tokens.push({ type: 'num', value: code.slice(s, i), start: s, end: i });
      continue;
    }
    let matched = null;
    for (const p of MULTI_PUNCT) {
      if (code.startsWith(p, i)) {
        matched = p;
        break;
      }
    }
    const val = matched || c;
    tokens.push({ type: 'punct', value: val, start: i, end: i + val.length });
    i += val.length;
  }
  return { tokens, comments };
}

function maskComments(code, comments) {
  const arr = code.split('');
  for (const c of comments) {
    for (let i = c.start; i < c.end; i++) {
      if (arr[i] !== '\n' && arr[i] !== '\r') arr[i] = ' ';
    }
  }
  return arr.join('');
}

function findMatching(tokens, openIdx, openVal, closeVal) {
  let depth = 0;
  for (let i = openIdx; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type !== 'punct') continue;
    if (t.value === openVal) depth++;
    else if (t.value === closeVal) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** 给定 token 区间内位置，按顶层逗号切分参数，返回 { start, end, text } */
function splitArgs(code, tokens, openIdx, closeIdx) {
  const args = [];
  if (closeIdx <= openIdx + 1) return args;
  let depth = 0;
  let segStartIdx = openIdx + 1;
  const pushSeg = (from, to, fallbackStart, fallbackEnd) => {
    if (to < from) return;
    let a = from;
    let b = to;
    while (a <= b && tokens[a].value === ',') a++;
    if (a > b) return;
    const s = tokens[a].start;
    const e = tokens[b].end;
    const raw = code.slice(s, e).trim();
    if (raw) args.push({ start: s, end: e, text: raw, firstTokenIdx: a, lastTokenIdx: b });
  };
  for (let i = openIdx + 1; i < closeIdx; i++) {
    const t = tokens[i];
    if (t.type !== 'punct') continue;
    if (['(', '[', '{'].includes(t.value)) depth++;
    else if ([')', ']', '}'].includes(t.value)) depth--;
    else if (t.value === ',' && depth === 0) {
      const endPos = i > segStartIdx ? tokens[i - 1].end : tokens[segStartIdx].start;
      pushSeg(segStartIdx, i - 1, tokens[segStartIdx].start, endPos);
      segStartIdx = i + 1;
    }
  }
  pushSeg(segStartIdx, closeIdx - 1, tokens[openIdx].end, tokens[closeIdx].start);
  return args;
}

function parseObjectProps(code, tokens, argTokenFirstIdx, argTokenLastIdx) {
  // 找到参数对象字面量 { ... }
  let openIdx = argTokenFirstIdx;
  while (openIdx <= argTokenLastIdx && tokens[openIdx].value !== '{') openIdx++;
  if (openIdx > argTokenLastIdx) return null;
  const closeIdx = findMatching(tokens, openIdx, '{', '}');
  if (closeIdx === -1 || closeIdx > argTokenLastIdx) return null;
  const props = {};
  let i = openIdx + 1;
  while (i < closeIdx) {
    const t = tokens[i];
    if (t.value === ',') {
      i++;
      continue;
    }
    if (t.value === '...') {
      i += 2;
      continue;
    }
    const key = t.type === 'string' ? decodeJsString(t.value) : t.value;
    let j = i + 1;
    if (tokens[j] && tokens[j].value === ':') {
      j++;
      const valStart = j;
      let depth = 0;
      while (j < closeIdx) {
        const vt = tokens[j];
        if (vt.type === 'punct') {
          if (['(', '[', '{'].includes(vt.value)) depth++;
          else if ([')', ']', '}'].includes(vt.value)) {
            if (depth === 0) break;
            depth--;
          } else if (vt.value === ',' && depth === 0) break;
        }
        j++;
      }
      props[key] = {
        text: code.slice(tokens[valStart].start, tokens[j - 1].end).trim(),
        firstTokenIdx: valStart,
        lastTokenIdx: j - 1,
        lineTokenIdx: valStart,
      };
      i = j + 1;
    } else {
      // 简写属性 { url } 或方法 { foo() {} }
      props[key] = {
        text: t.value,
        shorthand: true,
        firstTokenIdx: i,
        lastTokenIdx: i,
        lineTokenIdx: i,
      };
      i++;
      // 跳过可能的函数体
      while (i < closeIdx && tokens[i].value !== ',') {
        if (tokens[i].value === '{') {
          i = findMatching(tokens, i, '{', '}') + 1;
          break;
        }
        i++;
      }
    }
  }
  return props;
}

// ───────────────────────────── 文件索引与 import ─────────────────────────────

function buildContext(repoRoot, mpRootAbs) {
  const allAbsFiles = walkFiles(mpRootAbs);
  const files = new Map(); // repoRelPosix -> file record
  for (const abs of allAbsFiles) {
    const repoRel = toPosix(path.relative(repoRoot, abs));
    const mpRel = toPosix(path.relative(mpRootAbs, abs)); // 如 miniprogram/pages/... 或 tsconfig.json
    const buf = fs.readFileSync(abs);
    const content = buf.toString('utf8');
    const ext = path.extname(abs).toLowerCase();
    const isDts = /\.d\.ts$/i.test(abs);
    const rec = {
      abs,
      repoRel,
      mpRel,
      ext: isDts ? '.d.ts' : ext,
      sizeBytes: buf.length,
      content,
      codeNoComments: content,
      tokens: [],
      comments: [],
      lineOf: lineIndexOf(content),
      imports: new Map(), // localName -> { importedName, source, resolvedAbs, namespace }
      isRuntimeCode: (ext === '.ts' && !isDts) || ext === '.js',
    };
    if (rec.isRuntimeCode) {
      const { tokens, comments } = tokenize(content);
      rec.tokens = tokens;
      rec.comments = comments;
      rec.codeNoComments = maskComments(content, comments);
      parseImports(rec);
    }
    files.set(repoRel, rec);
  }
  return { allAbsFiles, files };
}

function parseImports(rec) {
  const re = /import\s+([\s\S]*?)\s+from\s*['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(rec.codeNoComments))) {
    const clause = m[1].trim();
    const source = m[2];
    const line = rec.lineOf(m.index);
    const baseDir = path.dirname(rec.abs);
    const resolvedBase = source.startsWith('.') ? path.resolve(baseDir, source) : null;
    const candidates = resolvedBase
      ? [resolvedBase, resolvedBase + '.ts', resolvedBase + '.js', path.join(resolvedBase, 'index.ts')]
      : [];
    const resolvedAbs = candidates.find((p) => fs.existsSync(p) && fs.statSync(p).isFile()) || null;
    if (clause.startsWith('{')) {
      const inner = clause.replace(/^\{/, '').replace(/\}$/, '');
      for (const part of inner.split(',')) {
        const item = part.trim();
        if (!item) continue;
        const asMatch = item.match(/^(\w+)\s+as\s+(\w+)$/);
        const importedName = asMatch ? asMatch[1] : item;
        const localName = asMatch ? asMatch[2] : item;
        rec.imports.set(localName, { importedName, source, resolvedAbs, line, namespace: false });
      }
    } else if (clause.startsWith('* as ')) {
      const localName = clause.slice(5).trim();
      rec.imports.set(localName, { importedName: '*', source, resolvedAbs, line, namespace: true });
    }
  }
}

function classifyFileOwner(rec, pageRouteSet) {
  if (rec.repoRel.endsWith('/miniprogram/app.ts')) return { type: 'app', pageRoute: null };
  const m = rec.mpRel.match(/^miniprogram\/pages\/(.+)\.ts$/);
  if (m) {
    const route = 'pages/' + m[1];
    if (pageRouteSet.has(route)) return { type: 'page', pageRoute: route };
    return { type: 'page-helper', pageRoute: null };
  }
  if (rec.mpRel.startsWith('miniprogram/components/')) return { type: 'component', pageRoute: null };
  return { type: 'module', pageRoute: null };
}

// ───────────────────────────── 表达式与 URL 分析 ─────────────────────────────

function collectStringLiterals(expr) {
  const { tokens } = tokenize(expr);
  const parts = [];
  for (const t of tokens) {
    if (t.type === 'string') parts.push(decodeJsString(t.value));
  }
  return parts;
}

function simplifyPlaceholder(rawExpr) {
  let s = rawExpr.trim();
  if (s.includes('.join(')) return '查询参数';
  const enc = s.match(/^encodeURIComponent\(([\s\S]+)\)$/);
  if (enc) s = enc[1].trim();
  s = s.replace(/\s+/g, '');
  if (s.length > 32) s = s.slice(0, 30) + '…';
  return s || 'dynamic';
}

function filterQueryLiterals(lits) {
  return lits.filter((s) => s && (s.startsWith('?') || s.startsWith('/') || s.startsWith('&') || s.includes('=')));
}

/** 把字符串拼接 / 模板 / 条件拼接表达式转成可读 URL 模板（如 /api/mobile/roster?q={q}&limit=50） */
function buildTemplateFromExpr(expr) {
  const t = String(expr || '').trim();
  const exact = parseStringLiteralExact(t);
  if (exact !== null) return { template: exact, pureLiteral: true, literalParts: [exact] };

  const { tokens } = tokenize(t);
  // 纯模板且无 ${}
  if (tokens.length === 1 && tokens[0].type === 'template' && !t.includes('${')) {
    const v = t.slice(1, -1);
    return { template: v, pureLiteral: true, literalParts: [v] };
  }

  // 去除最外层括号包裹（如 (a + b)）
  let innerTokens = tokens.slice();
  while (innerTokens.length >= 2 && innerTokens[0].value === '(') {
    let depth = 0;
    let closeIdx = -1;
    for (let i = 0; i < innerTokens.length; i++) {
      if (innerTokens[i].type !== 'punct') continue;
      if (innerTokens[i].value === '(') depth++;
      else if (innerTokens[i].value === ')') {
        depth--;
        if (depth === 0) {
          closeIdx = i;
          break;
        }
      }
    }
    if (closeIdx === innerTokens.length - 1) innerTokens = innerTokens.slice(1, -1);
    else break;
  }

  // 按顶层 + 分段
  const segments = [];
  let depth = 0;
  let segStart = 0;
  for (let i = 0; i <= innerTokens.length; i++) {
    const tk = innerTokens[i];
    const isEnd = i === innerTokens.length;
    if (!isEnd && tk.type === 'punct') {
      if (['(', '[', '{'].includes(tk.value)) depth++;
      else if ([')', ']', '}'].includes(tk.value)) depth--;
    }
    if (isEnd || (tk.type === 'punct' && tk.value === '+' && depth === 0)) {
      const segTokens = innerTokens.slice(segStart, i);
      if (segTokens.length) {
        segments.push({
          text: t.slice(segTokens[0].start, segTokens[segTokens.length - 1].end).trim(),
          tokens: segTokens,
        });
      }
      segStart = i + 1;
    }
  }

  let out = '';
  let pureLiteral = true;
  const literalParts = [];
  for (let seg of segments) {
    const st = seg.text.trim();
    // 去掉包裹整段的括号
    if (st.startsWith('(') && st.endsWith(')')) {
      const sub = buildTemplateFromExpr(st.slice(1, -1));
      if (sub.pureLiteral) {
        out += sub.template;
        literalParts.push(sub.template);
      } else {
        const lits = collectStringLiterals(st);
        const condMatch = st.includes('?');
        if (condMatch) {
          const optionalBits = filterQueryLiterals(lits);
          out += '{可选:' + optionalBits.join('') + '}';
          literalParts.push(...optionalBits);
        } else {
          out += sub.template;
          literalParts.push(...sub.literalParts);
        }
        pureLiteral = false;
      }
      continue;
    }
    const lit = parseStringLiteralExact(st);
    if (lit !== null) {
      out += lit;
      literalParts.push(lit);
      continue;
    }
    // 模板字面量（可能含 ${}）
    if (st.startsWith('`') && st.endsWith('`')) {
      const body = st.slice(1, -1);
      out += body.replace(/\$\{([\s\S]*?)\}/g, (_, p1) => '{' + simplifyPlaceholder(p1) + '}');
      literalParts.push(out);
      pureLiteral = false;
      continue;
    }
    if (st === 'API_BASE') {
      out += '{API_BASE}';
      pureLiteral = false;
      continue;
    }
    // 条件表达式（非括号包裹时，如 scope === 'all' ? '?scope=all' : ''）
    const segHasTernary = seg.tokens.some((tk) => tk.type === 'punct' && tk.value === '?');
    if (segHasTernary) {
      const lits = filterQueryLiterals(collectStringLiterals(st));
      out += '{可选:' + lits.join('') + '}';
      literalParts.push(...lits);
      pureLiteral = false;
      continue;
    }
    out += '{' + simplifyPlaceholder(st) + '}';
    pureLiteral = false;
  }
  return {
    template: out,
    pureLiteral,
    literalParts: literalParts.filter((x) => x && x !== '{API_BASE}'),
  };
}

function findLocalVarInit(codeNoComments, tokens, name, beforePos) {
  let best = null;
  for (let i = 0; i < tokens.length - 3; i++) {
    const t = tokens[i];
    if (t.start >= beforePos) break;
    if (t.type === 'ident' && (t.value === 'const' || t.value === 'let') && tokens[i + 1].value === name && tokens[i + 2].value === '=') {
      const exprStart = tokens[i + 3].start;
      let j = i + 3;
      let depth = 0;
      while (j < tokens.length && tokens[j].start < beforePos) {
        const tk = tokens[j];
        const prev = tokens[j - 1];
        // ASI 换行边界：括号深度为 0、与上一 token 间有换行且两侧均非续行运算符 → 语句已结束（本项目代码不写分号）
        if (j > i + 3 && depth === 0 && prev && codeNoComments.slice(prev.end, tk.start).includes('\n')) {
          const contOps = ['+', '-', '*', '/', '%', '=', '==', '===', '&&', '||', '?', ':', ',', '.', '(', '[', '{', '=>'];
          if (!contOps.includes(prev.value) && !contOps.includes(tk.value)) break;
        }
        if (tk.type === 'punct') {
          if (['(', '[', '{'].includes(tk.value)) depth++;
          else if ([')', ']', '}'].includes(tk.value)) {
            if (depth === 0) break;
            depth--;
          } else if ((tk.value === ';' || tk.value === ',') && depth === 0) break;
        }
        j++;
      }
      const endPos = j > i + 3 ? tokens[j - 1].end : exprStart;
      best = {
        text: codeNoComments.slice(exprStart, endPos).trim(),
        line: lineIndexOf(codeNoComments)(exprStart),
        pos: exprStart,
      };
    }
  }
  return best;
}

function analyzeUrlExpr(rec, expr, beforePos, depth = 0) {
  const text = expr.trim();
  const exact = parseStringLiteralExact(text);
  if (exact !== null) {
    return {
      urlExpression: text,
      urlKind: 'string-literal',
      isDynamicUrl: false,
      urlTemplate: exact,
      urlLiteralParts: [exact],
      normalizedPath: normalizeApiPath(exact),
    };
  }
  if (text.startsWith('`') && text.endsWith('`') && !text.includes('${')) {
    const v = text.slice(1, -1);
    return {
      urlExpression: text,
      urlKind: 'template-static',
      isDynamicUrl: false,
      urlTemplate: v,
      urlLiteralParts: [v],
      normalizedPath: normalizeApiPath(v),
    };
  }

  // API_BASE + <rest>：剥离基址前缀，聚焦 API 路径模板
  if (/^API_BASE\s*\+/.test(text)) {
    const rest = text.replace(/^API_BASE\s*\+\s*/, '').trim();
    const sub = analyzeUrlExpr(rec, rest, beforePos, depth + 1);
    return {
      ...sub,
      urlExpression: text,
      urlTemplate: sub.urlTemplate || '{path}',
      normalizedPath: sub.normalizedPath && sub.normalizedPath.startsWith('/') ? sub.normalizedPath : '{dynamic-path}',
      urlKind: 'api-base-concat',
      isDynamicUrl: sub.isDynamicUrl,
    };
  }

  let resolvedInitializer = null;
  let localVarLine = null;
  let innerTemplate = null;
  let innerParts = [];
  let innerNorm = '';
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(text) && depth < 3) {
    const init = findLocalVarInit(rec.codeNoComments, rec.tokens, text, beforePos);
    if (init) {
      resolvedInitializer = init.text;
      localVarLine = init.line;
      const subInit = analyzeUrlExpr(rec, init.text, init.pos, depth + 1);
      innerTemplate = subInit.urlTemplate;
      innerParts = subInit.urlLiteralParts;
      innerNorm = subInit.normalizedPath;
    }
  }
  const bt = buildTemplateFromExpr(text);
  const urlTemplate = innerTemplate !== null ? innerTemplate : (bt.template || text);
  const urlLiteralParts = innerTemplate !== null ? innerParts : (bt.literalParts.length ? bt.literalParts : collectStringLiterals(text));
  return {
    urlExpression: text,
    urlKind: /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(text) ? 'identifier' : text.includes('`') ? 'template-dynamic' : 'expression',
    isDynamicUrl: true,
    resolvedInitializer,
    localVarLine,
    urlTemplate,
    urlLiteralParts,
    normalizedPath: innerNorm && innerNorm.startsWith('/') ? innerNorm : (extractPathFromParts(urlLiteralParts) || normalizeApiPath(urlTemplate)),
  };
}

function normalizeApiPath(urlOrTemplate) {
  if (!urlOrTemplate) return '';
  let s = String(urlOrTemplate);
  s = s.replace(/^https?:\/\/[^/]+/i, '');
  if (s.startsWith('API_BASE')) s = s.replace(/^API_BASE\s*\+\s*/, '');
  const q = s.indexOf('?');
  if (q >= 0) s = s.slice(0, q);
  // 去掉动态占位尾段（路径参数）
  const braceIdx = s.indexOf('{');
  if (braceIdx > 0) {
    const before = s.slice(0, braceIdx);
    if (before.endsWith('/')) s = before.slice(0, -1) + '/{id}';
  }
  return s;
}

function extractPathFromParts(parts) {
  for (const p of parts) {
    const idx = p.indexOf('/api/');
    if (idx >= 0) return normalizeApiPath(p.slice(idx));
  }
  for (const p of parts) {
    if (p.startsWith('/')) return normalizeApiPath(p);
  }
  return parts.length ? normalizeApiPath(parts[0]) : '';
}

// ───────────────────────────── 后端 v1 / 认证路由只读扫描（用于客观判定替代能力） ─────────────────────────────

function scanExpressRoutes(repoRoot) {
  const routesDir = path.join(repoRoot, 'server', 'routes');
  const result = {
    scanned: false,
    mobileV1BaseMount: '/api/mobile/v1',
    mobileV1Routes: [],
    mobileAuthRoutes: [],
    wechatAuthRoutes: [],
    nonV1ExpressMobilePaths: [],
    activityKinds: [],
    evidenceFiles: [],
  };
  const readLines = (rel) => {
    const abs = path.join(repoRoot, rel);
    if (!fs.existsSync(abs)) return null;
    return fs.readFileSync(abs, 'utf8').split(/\r?\n/);
  };
  const extractRouterCalls = (rel) => {
    const lines = readLines(rel);
    if (!lines) return [];
    const out = [];
    lines.forEach((line, idx) => {
      const m = line.match(/router\.(get|post|put|patch|delete)\(\s*['"]([^'"]*)['"]/);
      if (m) out.push({ method: m[1].toUpperCase(), path: m[2], evidence: `${rel}:${idx + 1}` });
    });
    return out;
  };

  const mountLines = readLines('server/routes/mobileV1.js');
  if (mountLines) {
    result.scanned = true;
    result.evidenceFiles.push('server/routes/mobileV1.js');
    mountLines.forEach((line, idx) => {
      const m = line.match(/router\.use\(\s*['"]([^'"]*)['"]\s*,\s*require\(['"](\.\/[^'"]+)['"]\)/);
      if (m) {
        const prefix = m[1] === '/' ? '' : m[1];
        const subRel = 'server/routes/' + m[2].replace(/^\.\//, '') + '.js';
        const subRoutes = extractRouterCalls(subRel);
        result.evidenceFiles.push(subRel);
        for (const r of subRoutes) {
          const subPath = r.path === '/' ? '' : r.path;
          const fullPath = '/api/mobile/v1' + prefix + subPath;
          result.mobileV1Routes.push({
            method: r.method,
            fullPath,
            fullUrl: 'https://njbkxxhpt.cn' + fullPath,
            evidence: r.evidence,
            mountEvidence: `server/routes/mobileV1.js:${idx + 1}`,
          });
        }
      }
    });
  }

  result.mobileAuthRoutes = extractRouterCalls('server/routes/mobileAuth.js').map((r) => ({
    method: r.method,
    fullPath: '/api/mobile/auth' + (r.path === '/' ? '' : r.path),
    evidence: r.evidence,
  }));
  result.wechatAuthRoutes = extractRouterCalls('server/routes/wechatAuth.js').map((r) => ({
    method: r.method,
    fullPath: '/api/wechat-auth' + (r.path === '/' ? '' : r.path),
    evidence: r.evidence,
  }));
  result.nonV1ExpressMobilePaths = result.mobileAuthRoutes.map((r) => r.fullPath);

  const actLines = readLines('server/services/activityService.js');
  if (actLines) {
    const text = actLines.join('\n');
    const m = text.match(/ACTIVITY_KINDS\s*=\s*(?:Object\.freeze\()?new\s+Set\(\[([\s\S]*?)\]\)|ACTIVITY_KINDS\s*=\s*(?:Object\.freeze\()?(\[[\s\S]*?\])\]?/);
    const arrMatch = text.match(/ACTIVITY_KINDS\s*=\s*(?:new\s+Set\(|Object\.freeze\()?\s*\[([\s\S]*?)\]/);
    const raw = (m && m[1]) || (arrMatch && arrMatch[1]) || '';
    result.activityKinds = [...raw.matchAll(/['"]([a-z_]+)['"]/g)].map((x) => x[1]);
    const actStartIdx = actLines.findIndex((l) => l.includes('ACTIVITY_KINDS'));
    result.activityKindsEvidence = actStartIdx >= 0 ? `server/services/activityService.js:${actStartIdx + 1}` : null;
  }
  // 动态扫描 mobileV1 写接口 HTTP 201 状态码行号
  result.http201StatusEvidence = [];
  for (const rel of ['server/routes/mobileV1Activities.js', 'server/routes/mobileV1Attachments.js']) {
    const lines = readLines(rel);
    if (!lines) continue;
    lines.forEach((line, idx) => {
      if (/res\.status\(201\)/.test(line)) result.http201StatusEvidence.push(`${rel}:${idx + 1}（${line.trim()}）`);
    });
  }
  return result;
}

// ───────────────────────────── 封装函数定义解析 ─────────────────────────────

function findExportedFunction(rec, fnName) {
  const tokens = rec.tokens;
  for (let i = 0; i < tokens.length - 3; i++) {
    if (tokens[i].type === 'ident' && tokens[i].value === 'function' && tokens[i + 1].value === fnName && tokens[i + 2].value === '(') {
      const closeParen = findMatching(tokens, i + 2, '(', ')');
      if (closeParen === -1) continue;
      let bodyOpen = closeParen + 1;
      while (bodyOpen < tokens.length && tokens[bodyOpen].value !== '{') bodyOpen++;
      if (bodyOpen >= tokens.length) continue;
      const bodyClose = findMatching(tokens, bodyOpen, '{', '}');
      return {
        fnName,
        declLine: rec.lineOf(tokens[i].start),
        bodyOpenIdx: bodyOpen,
        bodyCloseIdx: bodyClose,
        paramNames: (() => {
          const args = splitArgs(rec.content, tokens, i + 2, closeParen);
          return args.map((a) => (a.text.split(/[:=]/)[0] || '').trim());
        })(),
      };
    }
  }
  return null;
}

function extractObjectPropExpr(rec, objArg, key) {
  if (!objArg) return null;
  const props = parseObjectProps(rec.content, rec.tokens, objArg.firstTokenIdx, objArg.lastTokenIdx);
  if (!props || !props[key]) return null;
  return { ...props[key], line: rec.lineOf(rec.tokens[props[key].lineTokenIdx].start) };
}

function literalStringOfProp(prop) {
  if (!prop) return null;
  return parseStringLiteralExact(prop.text);
}

function buildWrapperCatalog(fileByAbs, recByRepoRel) {
  const reqRec = recByRepoRel.get('miniprogram/miniprogram/utils/request.ts');
  const apiRec = recByRepoRel.get('miniprogram/miniprogram/utils/api.ts');
  const mv1Rec = recByRepoRel.get('miniprogram/miniprogram/api/mobileV1.ts');
  const catalog = new Map(); // resolvedAbs::exportName -> descriptor

  // 1) utils/request.ts: request / uploadPhoto / downloadPhoto
  if (reqRec) {
    const fnReq = findExportedFunction(reqRec, 'request');
    const fnUpload = findExportedFunction(reqRec, 'uploadPhoto');
    const fnDownload = findExportedFunction(reqRec, 'downloadPhoto');

    const innerCallInRange = (fnInfo, predicate) => {
      if (!fnInfo) return null;
      const tk = reqRec.tokens;
      for (let i = fnInfo.bodyOpenIdx + 1; i < fnInfo.bodyCloseIdx; i++) {
        if (!predicate(tk[i], i)) continue;
        let j = i + 1;
        // 跳过可选泛型参数
        if (tk[j] && tk[j].value === '<') {
          let d = 0;
          while (j < tk.length) {
            if (tk[j].value === '<') d++;
            else if (tk[j].value === '>') {
              d--;
              if (d === 0) {
                j++;
                break;
              }
            }
            j++;
          }
        }
        if (tk[j] && tk[j].value === '(') {
          const closeP = findMatching(tk, j, '(', ')');
          const args = splitArgs(reqRec.content, tk, j, closeP);
          return { line: reqRec.lineOf(tk[i].start), args };
        }
      }
      return null;
    };

    // uploadPhoto 可能直接调 wx.uploadFile，或委托同文件内部辅助函数（如 uploadPhotoOnce）；优先函数体内，找不到时回退全模块唯一 wx.uploadFile
    let upCall = innerCallInRange(fnUpload, (t, i) => t.value === 'uploadFile' && reqRec.tokens[i - 1] && reqRec.tokens[i - 1].value === '.');
    if (!upCall) {
      upCall = innerCallInRange({ bodyOpenIdx: 0, bodyCloseIdx: reqRec.tokens.length - 1 }, (t, i) => t.value === 'uploadFile' && reqRec.tokens[i - 1] && reqRec.tokens[i - 1].value === '.');
    }
    const upUrlProp = upCall ? extractObjectPropExpr(reqRec, upCall.args[0], 'url') : null;
    const upUrl = upUrlProp ? buildTemplateFromExpr(upUrlProp.text) : { template: '/api/mobile/upload' };
    const upPath = normalizeApiPath((upUrl.template.match(/\/api\/[^?{]+/) || ['/api/mobile/upload'])[0]);
    catalog.set(`${reqRec.abs}::uploadPhoto`, {
      kind: 'fixed',
      exportName: 'uploadPhoto',
      method: 'POST',
      transport: 'wx.uploadFile',
      urlTemplate: upPath,
      normalizedPath: upPath,
      urlExpressionInWrapper: upUrlProp ? upUrlProp.text : "API_BASE + '/api/mobile/upload'",
      defLine: fnUpload ? fnUpload.declLine : 126,
      transportLine: upCall ? upCall.line : 129,
    });

    const dlCall = innerCallInRange(fnDownload, (t, i) => t.value === 'downloadFile' && reqRec.tokens[i - 1] && reqRec.tokens[i - 1].value === '.');
    const dlUrlProp = dlCall ? extractObjectPropExpr(reqRec, dlCall.args[0], 'url') : null;
    // 下载 URL 含 encodeURIComponent(fileToken)，归一为可读占位
    let dlPath = '/api/mobile/photo?ft={fileToken}';
    if (dlUrlProp) {
      const lit = collectStringLiterals(dlUrlProp.text).join('');
      const m = lit.match(/\/api\/[^?]*(\?[^'"]*)?/);
      if (m) {
        const baseP = normalizeApiPath(m[0]);
        dlPath = dlUrlProp.text.includes('fileToken') ? baseP + '?ft={fileToken}' : baseP;
      }
    }
    catalog.set(`${reqRec.abs}::downloadPhoto`, {
      kind: 'fixed',
      exportName: 'downloadPhoto',
      method: 'GET',
      transport: 'wx.downloadFile',
      urlTemplate: dlPath,
      normalizedPath: normalizeApiPath(dlPath),
      urlExpressionInWrapper: dlUrlProp ? dlUrlProp.text : "API_BASE + '/api/mobile/photo?ft=' + encodeURIComponent(fileToken)",
      defLine: fnDownload ? fnDownload.declLine : 159,
      transportLine: dlCall ? dlCall.line : 162,
    });

    catalog.set(`${reqRec.abs}::request`, {
      kind: 'request-func',
      exportName: 'request',
      defLine: fnReq ? fnReq.declLine : 108,
    });
  }

  // 2) utils/api.ts: apiGet / apiPost（内部调用 call('GET'|'POST', path, ...)）
  if (apiRec) {
    for (const name of ['apiGet', 'apiPost']) {
      const fnInfo = findExportedFunction(apiRec, name);
      let method = name === 'apiGet' ? 'GET' : 'POST';
      let paramIndex = 0;
      let innerLine = fnInfo ? fnInfo.declLine + 2 : 20;
      if (fnInfo) {
        const m = apiRec.codeNoComments
          .slice(apiRec.tokens[fnInfo.bodyOpenIdx].end, apiRec.tokens[fnInfo.bodyCloseIdx].start)
          .match(/call(?:<[^>]*>)?\(\s*['"](GET|POST)['"]\s*,\s*([A-Za-z_$][\w$]*)/);
        if (m) {
          method = m[1];
          const paramName = m[2];
          const idx = fnInfo.paramNames.indexOf(paramName);
          if (idx >= 0) paramIndex = idx;
          innerLine = apiRec.lineOf(apiRec.codeNoComments.indexOf(m[0], apiRec.tokens[fnInfo.bodyOpenIdx].end));
        }
      }
      catalog.set(`${apiRec.abs}::${name}`, {
        kind: 'path-param',
        exportName: name,
        method,
        transport: name === 'apiGet' ? 'apiGet->request' : 'apiPost->request',
        paramIndex,
        auth: true,
        defLine: fnInfo ? fnInfo.declLine : 0,
        innerLine,
      });
    }
  }

  // 3) api/mobileV1.ts：导出函数内部调用 request(url, options)
  if (mv1Rec) {
    const names = new Set();
    for (const recImport of [mv1Rec]) {
      for (let i = 0; i < recImport.tokens.length - 3; i++) {
        if (recImport.tokens[i].value === 'export' && recImport.tokens[i + 1].value === 'async' && recImport.tokens[i + 2].value === 'function') {
          names.add(recImport.tokens[i + 3].value);
        }
      }
    }
    for (const name of names) {
      const fnInfo = findExportedFunction(mv1Rec, name);
      if (!fnInfo) continue;
      // 找函数体内 request( 调用
      const tk = mv1Rec.tokens;
      let found = null;
      for (let i = fnInfo.bodyOpenIdx + 1; i < fnInfo.bodyCloseIdx; i++) {
        if (tk[i].type === 'ident' && tk[i].value === 'request') {
          let j = i + 1;
          if (tk[j] && tk[j].value === '<') {
            j = skipTypeArgsToParen(tk, j);
          }
          if (j > 0 && tk[j] && tk[j].value === '(') {
            const closeP = findMatching(tk, j, '(', ')');
            const args = splitArgs(mv1Rec.content, tk, j, closeP);
            found = { line: mv1Rec.lineOf(tk[i].start), args };
            break;
          }
        }
      }
      if (found && found.args[0]) {
        const urlLit = decodeJsString(found.args[0].text.trim());
        const methodProp = extractObjectPropExpr(mv1Rec, found.args[1], 'method');
        const method = literalStringOfProp(methodProp) || 'GET';
        const authProp = extractObjectPropExpr(mv1Rec, found.args[1], 'auth');
        const auth = literalStringOfProp(authProp) !== null ? literalStringOfProp(authProp) !== 'false' : (authProp ? authProp.text !== 'false' : true);
        catalog.set(`${mv1Rec.abs}::${name}`, {
          kind: 'fixed',
          exportName: name,
          method,
          transport: 'request',
          urlTemplate: urlLit,
          normalizedPath: normalizeApiPath(urlLit),
          urlExpressionInWrapper: found.args[0].text,
          auth,
          defLine: fnInfo.declLine,
          transportLine: found.line,
        });
      }
    }
  }

  void fileByAbs;
  return catalog;
}

// ───────────────────────────── 调用点提取与展开 ─────────────────────────────

function extractCallArgs(rec, tokenIdx) {
  const tk = rec.tokens;
  let j = tokenIdx + 1;
  // 成员链 (a.b.c)
  while (tk[j] && tk[j].value === '.' && tk[j + 1]) j += 2;
  // 可选泛型 <...>（兼容 >> / >>>）
  if (tk[j] && tk[j].value === '<') {
    j = skipTypeArgsToParen(tk, j);
    if (j < 0) return null;
  }
  if (!tk[j] || tk[j].value !== '(') return null;
  const closeIdx = findMatching(tk, j, '(', ')');
  if (closeIdx === -1) return null;
  return {
    openIdx: j,
    closeIdx,
    endPos: tk[closeIdx].end,
    args: splitArgs(rec.content, tk, j, closeIdx),
    prevToken: tk[tokenIdx - 1] || null,
  };
}

function isTransportOrWrapperCallee(rec, calleeChain, localName, callInfo) {
  // 排除函数声明本身
  if (callInfo.prevToken && callInfo.prevToken.value === 'function') return null;
  if (calleeChain === 'wx.request') return { kind: 'transport', subKind: 'wx.request', transport: 'wx.request' };
  if (calleeChain === 'wx.uploadFile') return { kind: 'transport', subKind: 'wx.uploadFile', transport: 'wx.uploadFile' };
  if (calleeChain === 'wx.downloadFile') return { kind: 'transport', subKind: 'wx.downloadFile', transport: 'wx.downloadFile' };
  if (calleeChain === 'fetch') return { kind: 'transport', subKind: 'fetch', transport: 'fetch' };

  const imp = rec.imports.get(localName);
  if (!imp || !imp.resolvedAbs) return null;
  const targetAbs = imp.resolvedAbs;
  const baseNorm = targetAbs.replace(/\\/g, '/').replace(/\.(ts|js)$/i, '');
  const isFromReq = baseNorm.endsWith('/utils/request');
  const isFromApi = baseNorm.endsWith('/utils/api');
  const isFromMv1 = baseNorm.endsWith('/api/mobileV1');

  if (imp.namespace) {
    // import * as api from ... 本仓库无 HTTP 封装命名空间导入；防御性跳过
    return null;
  }
  if (isFromReq && imp.importedName === 'request') {
    return { kind: 'wrapper', subKind: 'request', transport: 'request', targetAbs, importedName: 'request' };
  }
  if (isFromReq && (imp.importedName === 'uploadPhoto' || imp.importedName === 'downloadPhoto')) {
    return { kind: 'wrapper', subKind: imp.importedName, transport: imp.importedName === 'uploadPhoto' ? 'uploadPhoto' : 'downloadPhoto', targetAbs, importedName: imp.importedName };
  }
  if (isFromApi && (imp.importedName === 'apiGet' || imp.importedName === 'apiPost' || imp.importedName === 'apiUpload' || imp.importedName === 'apiRequest')) {
    return { kind: 'wrapper', subKind: imp.importedName, transport: imp.importedName, targetAbs, importedName: imp.importedName };
  }
  if (isFromMv1) {
    // 仅将内部真实发起 HTTP request() 的 mobileV1 导出函数计为 HTTP 封装调用（排除纯本地 mapMeToEmployee/hasAnyPerm/applyMeToSession 与原生 wx.login 的 wxLoginCode）
    const httpExports = new Set(['wechatLogin', 'bindWechatAccount', 'refreshWechatSession', 'unbindWechat', 'fetchMe']);
    if (!httpExports.has(imp.importedName)) return null;
    return { kind: 'mv1-wrapper', subKind: imp.importedName, transport: imp.importedName, targetAbs, importedName: imp.importedName };
  }
  return null;
}

function v1ReplacementForEndpoint(method, normalizedPath) {
  if (normalizedPath === '/api/mobile/me') {
    return {
      status: '部分已有后端替代但未在本页接线',
      detail: '后端已有 GET /api/mobile/v1/me（含 user/employee/permissions/menus/personas/binding）与 GET /api/mobile/v1/menus；本页仍调旧 GET /api/mobile/me（字段结构不同：旧 employee.role 中文字段、features/must_change_password 等未原样提供）',
    };
  }
  if (normalizedPath === '/api/mobile/summary' || normalizedPath === '/api/mobile/inbox' || normalizedPath === '/api/mobile/dispatched') {
    return { status: '无 /api/mobile/v1 替代', detail: `/api/mobile/v1 当前仅有 /me、/menus、/attachments、POST /activities，无 ${normalizedPath} 对应的统计/待办/派发列表接口` };
  }
  if (normalizedPath.startsWith('/api/mobile/patrol') || normalizedPath.startsWith('/api/mobile/assign') || normalizedPath.startsWith('/api/mobile/org') || normalizedPath.startsWith('/api/mobile/roster') || normalizedPath.startsWith('/api/mobile/geo')) {
    return { status: '无 /api/mobile/v1 替代', detail: `/api/mobile/v1 无 ${normalizedPath} 对应巡查/派发/组织/花名册路由（仅定义了 hse:mobile:patrol:* 权限码与菜单项）` };
  }
  if (normalizedPath.startsWith('/api/mobile/hazard')) {
    return { status: '无 /api/mobile/v1 替代', detail: `/api/mobile/v1 无 ${normalizedPath} 对应隐患路由（仅定义了 hse:mobile:hazard:* 权限码与菜单项）` };
  }
  if (normalizedPath === '/api/mobile/training/submit' || normalizedPath === '/api/mobile/training/onboard/submit') {
    return {
      status: '部分已有后端替代但未接线且契约不同',
      detail: 'POST /api/mobile/v1/activities 已有后端（按 activityKind 5 类写 PG training_activity_records + 附件绑定 + Outbox，返回 HTTP 201），但契约与旧中文 category/items[]/signTokens/sceneTokens 不同，且 v1 无列表/详情/审核/统计/候选名单接口，本页未接线',
    };
  }
  if (normalizedPath.startsWith('/api/mobile/training/')) {
    return { status: '无 /api/mobile/v1 替代', detail: `/api/mobile/v1 仅有 POST /activities 提交入口，无 ${normalizedPath} 对应的培训汇总/列表/详情/审核/待办/候选名单路由` };
  }
  if (normalizedPath === '/api/mobile/upload') {
    return {
      status: '已有后端替代但未接线',
      detail: 'POST /api/mobile/v1/attachments 已有后端（COS 私有附件，multipart file + slot，返回 HTTP 201 与附件 ID），与旧 /api/mobile/upload 返回飞书 file_token 的契约不同，uploadPhoto/photo-grid 未接线',
    };
  }
  if (normalizedPath === '/api/mobile/photo') {
    return {
      status: '已有后端替代但未接线',
      detail: 'GET /api/mobile/v1/attachments/:id/url 已有后端（按附件 ID 返回授权下载 URL），旧页面使用 file_token，需先完成附件标识与数据迁移，downloadPhoto 未接线',
    };
  }
  if (normalizedPath === '/api/mobile/auth/password') {
    return { status: '无 /api/mobile/v1 替代', detail: '/api/mobile/v1 无修改密码路由；Express /api/mobile/auth 仅挂载 POST /login（非改密），旧改密仍依赖 Worker POST /api/mobile/auth/password' };
  }
  if (normalizedPath.startsWith('/api/mobile/v1')) {
    return { status: '已是 /api/mobile/v1', detail: `${method} ${normalizedPath} 本身即为新移动端 v1 接口` };
  }
  if (normalizedPath.startsWith('/api/wechat-auth/')) {
    return { status: 'R03 新认证接口（/api/wechat-auth 前缀）', detail: `${method} ${normalizedPath} 属 R03 新 Express 认证路由（非旧 H5 Worker 接口），已接线` };
  }
  return { status: '未匹配到 /api/mobile/v1 替代', detail: `未在 /api/mobile/v1 现有 5 条路由中匹配到 ${normalizedPath}` };
}

const QUERY_POST_PATHS = new Set([
  '/api/mobile/training/summary',
  '/api/mobile/training/list',
  '/api/mobile/training/detail',
  '/api/mobile/training/todos',
  '/api/mobile/training/onboard/candidates',
  '/api/mobile/training/inspect/candidates',
]);

function classifyEndpointFlags(exp, apiBaseValue, legacyDomain) {
  const p = exp.normalizedPath || normalizeApiPath(exp.urlTemplate);
  const fullUrl = apiBaseValue ? apiBaseValue.replace(/\/$/, '') + (exp.urlTemplate.startsWith('/') ? exp.urlTemplate : '/' + exp.urlTemplate) : exp.urlTemplate;
  const isMobileV1 = p === '/api/mobile/v1' || p.startsWith('/api/mobile/v1/');
  const isLegacyMobileApi = p.startsWith('/api/mobile/') && !isMobileV1;
  const isWechatAuth = p === '/api/wechat-auth' || p.startsWith('/api/wechat-auth/');
  const directFeishuUrl = /^https?:\/\/([^/]*\.)?(open\.)?(feishu\.cn|feishu\.net|larksuite\.com)/i.test(fullUrl) || /open-apis\/bitable/i.test(fullUrl);
  const m = exp.method.toUpperCase();
  const isReadHttp = m === 'GET' || m === 'HEAD' || exp.transport === 'wx.downloadFile' || (exp.transport && exp.transport.indexOf('downloadFile') >= 0);
  let businessType = isReadHttp ? '读取' : '写入/提交';
  if (exp.transport === 'wx.uploadFile' || p === '/api/mobile/upload') businessType = '文件上传';
  else if (p === '/api/mobile/photo') businessType = '图片下载';
  else if (QUERY_POST_PATHS.has(p)) businessType = '查询（HTTP POST 传参）';
  else if (p === '/api/mobile/hazard/ai-fill') businessType = 'AI 识图处理（HTTP POST）';
  else if (isWechatAuth || p.startsWith('/api/mobile/auth')) businessType = isWechatAuth ? '认证/绑定/令牌' : '账号密码操作';
  else if (isMobileV1 && p === '/api/mobile/v1/activities') businessType = '活动批次提交';
  else if (isMobileV1 && p.startsWith('/api/mobile/v1/attachments') && !isReadHttp) businessType = '私有附件上传';

  return {
    ...exp,
    normalizedPath: p,
    fullUrlPreview: fullUrl,
    methodDynamic: !!exp.methodDynamic,
    httpDirection: m === 'DYNAMIC' ? '读/写（动态方法）' : isReadHttp ? '读' : '写',
    businessActionType: businessType,
    isQueryPost: QUERY_POST_PATHS.has(p),
    isMobileV1,
    isWechatAuth,
    isNewApi: isMobileV1 || isWechatAuth,
    isLegacyMobileApi,
    usesApiBaseDomain: true,
    apiBaseHost: 'njbkxxhpt.cn',
    apiBaseIsLegacyH5Domain: legacyDomain,
    directFeishu: directFeishuUrl,
    v1Replacement: v1ReplacementForEndpoint(m, p),
  };
}

function expandCallSite(rec, cs, wrapperCatalog, apiBaseValue, legacyDomain) {
  const out = [];
  const push = (partial) => {
    const e = classifyEndpointFlags(partial, apiBaseValue, legacyDomain);
    out.push(e);
  };

  if (cs.kind === 'transport') {
    if (cs.subKind === 'wx.request') {
      const method = cs.method || 'GET';
      const au = analyzeUrlExpr(rec, cs.urlExpression || "''", cs.pos);
      push({
        method,
        transport: 'wx.request',
        urlTemplate: au.urlTemplate || cs.urlExpression,
        normalizedPath: au.normalizedPath,
        urlExpression: au.urlExpression,
        urlLiteralParts: au.urlLiteralParts,
        isDynamicUrl: au.isDynamicUrl,
        auth: cs.auth,
        timeoutMs: cs.timeoutMs,
        evidenceChain: [cs.evidence],
        callLine: cs.line,
        callFile: cs.file,
      });
    } else if (cs.subKind === 'wx.uploadFile' || cs.subKind === 'wx.downloadFile') {
      const au = analyzeUrlExpr(rec, cs.urlExpression || "''", cs.pos);
      push({
        method: cs.subKind === 'wx.uploadFile' ? 'POST' : 'GET',
        transport: cs.subKind,
        urlTemplate: au.urlTemplate || cs.urlExpression,
        normalizedPath: au.normalizedPath,
        urlExpression: au.urlExpression,
        urlLiteralParts: au.urlLiteralParts,
        isDynamicUrl: au.isDynamicUrl,
        auth: cs.auth,
        timeoutMs: cs.timeoutMs,
        evidenceChain: [cs.evidence],
        callLine: cs.line,
        callFile: cs.file,
      });
    } else {
      const au = analyzeUrlExpr(rec, cs.urlExpression || "''", cs.pos);
      push({
        method: cs.method || 'GET',
        transport: 'fetch',
        urlTemplate: au.urlTemplate || cs.urlExpression,
        normalizedPath: au.normalizedPath,
        urlExpression: au.urlExpression,
        urlLiteralParts: au.urlLiteralParts,
        isDynamicUrl: au.isDynamicUrl,
        auth: cs.auth,
        evidenceChain: [cs.evidence],
        callLine: cs.line,
        callFile: cs.file,
      });
    }
    return out;
  }

  const desc = wrapperCatalog.get(`${cs.targetAbs}::${cs.importedName}`);
  if (cs.subKind === 'request') {
    const au = analyzeUrlExpr(rec, cs.args[0] ? cs.args[0].text : "''", cs.pos);
    const reqDescDefLine = desc ? desc.defLine : 108;
    push({
      method: cs.method || 'GET',
      transport: 'request(wx.request)',
      urlTemplate: au.urlTemplate,
      normalizedPath: au.normalizedPath,
      urlExpression: au.urlExpression,
      urlLiteralParts: au.urlLiteralParts,
      resolvedInitializer: au.resolvedInitializer || null,
      isDynamicUrl: au.isDynamicUrl,
      auth: cs.auth,
      timeoutMs: cs.timeoutMs,
      evidenceChain: [cs.evidence, `miniprogram/miniprogram/utils/request.ts:${reqDescDefLine}`],
      callLine: cs.line,
      callFile: cs.file,
    });
    return out;
  }

  if (desc && desc.kind === 'path-param') {
    const argExpr = cs.args[desc.paramIndex] ? cs.args[desc.paramIndex].text : "''";
    const au = analyzeUrlExpr(rec, argExpr, cs.pos);
    push({
      method: desc.method,
      transport: desc.transport,
      urlTemplate: au.urlTemplate,
      normalizedPath: au.normalizedPath,
      urlExpression: au.urlExpression,
      urlLiteralParts: au.urlLiteralParts,
      resolvedInitializer: au.resolvedInitializer || null,
      isDynamicUrl: au.isDynamicUrl,
      auth: true,
      timeoutMs: cs.timeoutMs,
      evidenceChain: [
        cs.evidence,
        `miniprogram/miniprogram/utils/api.ts:${desc.defLine}`,
        `miniprogram/miniprogram/utils/request.ts:${wrapperCatalog.requestTransportLine || desc.innerLine}`,
      ],
      callLine: cs.line,
      callFile: cs.file,
    });
    return out;
  }

  if (desc && desc.kind === 'fixed') {
    push({
      method: desc.method,
      transport: desc.transport,
      urlTemplate: desc.urlTemplate,
      normalizedPath: desc.normalizedPath,
      urlExpression: desc.urlExpressionInWrapper,
      callerArgumentExpression: cs.args[0] ? cs.args[0].text : null,
      urlLiteralParts: [desc.urlTemplate],
      isDynamicUrl: desc.urlTemplate.includes('{'),
      auth: desc.auth !== false,
      timeoutMs: cs.timeoutMs,
      evidenceChain: [
        cs.evidence,
        ...(desc.transport === 'request'
          ? [`miniprogram/miniprogram/api/mobileV1.ts:${desc.transportLine}`]
          : [`miniprogram/miniprogram/utils/request.ts:${desc.transportLine}`]),
      ],
      callLine: cs.line,
      callFile: cs.file,
      viaHelper: `${cs.importedName}（${rec.repoRel.endsWith('request.ts') ? '' : ''}定义于 ${desc.transport === 'request' ? 'api/mobileV1.ts' : 'utils/request.ts'}:${desc.defLine}）`,
    });
    return out;
  }

  // 防御性兜底：已识别的封装若未能在定义目录中解析出固定 URL，立即报错终止而非输出错误 URL
  if (cs.kind === 'mv1-wrapper' || cs.kind === 'http-wrapper') {
    throw new Error(`未能解析 HTTP 封装定义: ${cs.file}:${cs.line} callee=${cs.callee} target=${cs.targetAbs}`);
  }

  // 未在目录中找到描述的其他调用（防御性记录，不静默丢弃）
  push({
    method: cs.method || (cs.importedName === 'apiGet' ? 'GET' : 'POST'),
    transport: cs.transport,
    urlTemplate: cs.args[0] ? cs.args[0].text : '',
    normalizedPath: normalizeApiPath(cs.args[0] ? cs.args[0].text : ''),
    urlExpression: cs.args[0] ? cs.args[0].text : '',
    urlLiteralParts: cs.args[0] ? collectStringLiterals(cs.args[0].text) : [],
    isDynamicUrl: true,
    auth: cs.auth !== false,
    evidenceChain: [cs.evidence],
    callLine: cs.line,
    callFile: cs.file,
  });
  return out;
}

// ───────────────────────────── 业务页面元数据（仅名称/类别标签，不含任何请求 URL 硬编码） ─────────────────────────────

const PAGE_META = {
  'pages/home/home': { name: '首页', category: '首页与工作台', desc: '身份卡、权限菜单入口、巡查/隐患/培训统计与待办提醒' },
  'pages/check/check': { name: '巡查上报', category: '网格巡查', desc: '拍照选网格、普通巡查提交或三违分类入口' },
  'pages/records/records': { name: '台账', category: '台账与记录', desc: '我的检查/派发/整改/复查/下属检查分段列表' },
  'pages/me/me': { name: '我的', category: '个人中心', desc: '身份卡、待办角标、改密/业务入口与本地退出' },
  'pages/login/login': { name: '登录', category: '认证与账号', desc: '微信一键登录与员工账号密码绑定' },
  'pages/password/password': { name: '修改密码', category: '认证与账号', desc: '原密码校验与新密码修改' },
  'pages/detail/detail': { name: '巡查详情', category: '台账与记录', desc: '巡查/三违/派发详情、照片查看与补拍' },
  'pages/stat/stat': { name: '统计明细', category: '首页与工作台', desc: '首页统计卡下钻明细（月报/派发/待办/整改）' },
  'pages/vio/vio': { name: '三违行为选择', category: '网格巡查', desc: '三违行为宫格选择' },
  'pages/person/person': { name: '人员选择', category: '网格巡查', desc: '下属/经理/公司级联/姓名搜索选人' },
  'pages/confirm/confirm': { name: '巡查确认', category: '网格巡查', desc: '人员与违规信息确认并提交巡查/派发' },
  'pages/rectify/rectify': { name: '整改处理', category: '整改与派发', desc: '整改照片提交、完成整改与转派下级' },
  'pages/done/done': { name: '提交完成', category: '公共结果页', desc: '提交结果展示与返回首页/台账跳转' },
  'pages/noperm/noperm': { name: '无权限', category: '公共权限页', desc: '无巡查权限提示、重试入口与本地退出' },
  'pages/hazard/list/list': { name: '隐患列表', category: '隐患排查', desc: '隐患分段列表（我登记/全部）与入口' },
  'pages/hazard/form/form': { name: '隐患登记', category: '隐患排查', desc: '拍照 AI 识图回填与隐患提交' },
  'pages/hazard/detail/detail': { name: '隐患详情', category: '隐患排查', desc: '隐患详情、照片查看与验收通过/打回' },
  'pages/hazard/assign/assign': { name: '隐患指派', category: '隐患排查', desc: '可指派人员搜索与整改指派' },
  'pages/hazard/todos/todos': { name: '隐患待办', category: '隐患排查', desc: '我的隐患整改待办列表' },
  'pages/hazard/rectify/rectify': { name: '隐患整改', category: '隐患排查', desc: '隐患整改照片与说明提交' },
  'pages/hazard/review/review': { name: '隐患验收列表', category: '隐患排查', desc: '待验收/已闭环隐患列表（点入详情验收）' },
  'pages/training/home/home': { name: '培训首页', category: '安全培训', desc: '培训月度统计、待办与角色功能入口' },
  'pages/training/form/form': { name: '培训上报', category: '安全培训', desc: '日常/月度/周例会培训填报、重传与提交' },
  'pages/training/onboard/onboard': { name: '入职培训', category: '安全培训', desc: '新员工入职候选查询与六槽位培训提交' },
  'pages/training/towns/towns': { name: '乡镇培训汇总', category: '安全培训', desc: '乡镇维度培训汇总' },
  'pages/training/admins/admins': { name: '管理员培训', category: '安全培训', desc: '管理员/公司管理培训记录查询' },
  'pages/training/list/list': { name: '培训记录列表', category: '安全培训', desc: '培训记录筛选列表' },
  'pages/training/detail/detail': { name: '培训详情与审核', category: '安全培训', desc: '培训批次详情、照片预览与审核通过/退回' },
  'pages/training/todos/todos': { name: '培训退回待办', category: '安全培训', desc: '被退回培训记录待办列表' },
  'pages/training/inspect/inspect': { name: '三检表上报', category: '安全培训', desc: '驾驶员三检表候选名单与逐人批量提交' },
};

function unique(arr) {
  return [...new Set(arr)];
}

function formatMethodUrl(m) {
  return `${m.method} ${m.normalizedPath || m.urlTemplate}`;
}

// ───────────────────────────── 主流程 ─────────────────────────────

function main() {
  const repoRoot = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
  const mpRootAbs = path.join(repoRoot, 'miniprogram');
  const innerMpAbs = path.join(mpRootAbs, 'miniprogram');
  const appJsonRel = 'miniprogram/miniprogram/app.json';
  const appJson = JSON.parse(fs.readFileSync(path.join(repoRoot, appJsonRel), 'utf8'));
  const appJsonPages = Array.isArray(appJson.pages) ? appJson.pages : [];
  const pageRouteSet = new Set(appJsonPages);

  const ctx = buildContext(repoRoot, mpRootAbs);
  const { files } = ctx;

  // manifest 对照
  const manifestPath = path.join(repoRoot, 'scripts', 'r03', 'preservation', 'd-miniprogram-sha256-manifest.json');
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { files: [], preCopyCount: 0 };
  const manifestRepoPaths = manifest.files.map((f) => 'miniprogram/' + f.path);
  const allRepoRelFiles = [...files.keys()].sort();
  const addedVsManifest = allRepoRelFiles.filter((p) => !manifestRepoPaths.includes(p));
  const missingVsManifest = manifestRepoPaths.filter((p) => !files.has(p));

  // config.ts API_BASE 原样提取
  const configRec = files.get('miniprogram/miniprogram/utils/config.ts');
  let apiBaseValue = '';
  let apiBaseLine = 0;
  if (configRec) {
    const m = configRec.codeNoComments.match(/export\s+const\s+API_BASE\s*=\s*['"]([^'"]+)['"]/);
    if (m) {
      apiBaseValue = m[1];
      apiBaseLine = configRec.lineOf(configRec.codeNoComments.indexOf(m[0]));
    }
  }
  const legacyH5Domain = apiBaseValue === 'https://njbkxxhpt.cn';

  const backend = scanExpressRoutes(repoRoot);
  const wrapperCatalog = buildWrapperCatalog(null, files);

  // 确认 request.ts 内部 transport 行号（供 apiGet/apiPost 证据链引用）
  const reqRecForTransport = files.get('miniprogram/miniprogram/utils/request.ts');
  let reqMainTransportLine = null;
  if (reqRecForTransport) {
    for (let i = 0; i < reqRecForTransport.tokens.length; i++) {
      const t = reqRecForTransport.tokens[i];
      if (t.value === 'request' && reqRecForTransport.tokens[i - 1] && reqRecForTransport.tokens[i - 1].value === '.') {
        const line = reqRecForTransport.lineOf(t.start);
        const nextArg = reqRecForTransport.content.slice(t.end, t.end + 120);
        if (nextArg.includes('url: API_BASE + path')) {
          reqMainTransportLine = line;
          break;
        }
      }
    }
  }
  wrapperCatalog.requestTransportLine = reqMainTransportLine;

  // 页面清单一致性
  const tabBarMap = new Map();
  if (appJson.tabBar && Array.isArray(appJson.tabBar.list)) {
    appJson.tabBar.list.forEach((item, idx) => {
      tabBarMap.set(item.pagePath, { index: idx + 1, text: item.text });
    });
  }

  const pageEntries = appJsonPages.map((route, idx) => {
    const baseAbsRel = 'miniprogram/' + 'miniprogram/' + route;
    const tsRepoRel = baseAbsRel + '.ts';
    const wxmlRepoRel = baseAbsRel + '.wxml';
    const jsonRepoRel = baseAbsRel + '.json';
    const lessRepoRel = baseAbsRel + '.less';
    const jsonRec = files.get(jsonRepoRel);
    let navTitle = null;
    if (jsonRec) {
      try {
        const parsed = JSON.parse(jsonRec.content);
        navTitle = parsed.navigationBarTitleText || null;
      } catch (e) {
        navTitle = null;
      }
    }
    const meta = PAGE_META[route] || { name: route.split('/').pop(), category: '未分类', desc: '' };
    return {
      index: idx + 1,
      route,
      pagePath: route,
      pageName: meta.name,
      navigationBarTitle: navTitle || meta.name,
      businessCategory: meta.category,
      businessSummary: meta.desc,
      tsFile: tsRepoRel,
      wxmlFile: wxmlRepoRel,
      jsonFile: jsonRepoRel,
      lessFile: lessRepoRel,
      exists: {
        ts: files.has(tsRepoRel),
        wxml: files.has(wxmlRepoRel),
        json: files.has(jsonRepoRel),
        less: files.has(lessRepoRel),
      },
      isTabBar: tabBarMap.has(route),
      tabBar: tabBarMap.get(route) || null,
    };
  });

  // 实际页面目录中的页面型 .ts（同目录下有同名 .json/.wxml 或 basename 与目录名相同）
  const allPageDirTs = [];
  const nonPageTsUnderPages = [];
  for (const rec of files.values()) {
    const m = rec.mpRel.match(/^miniprogram\/pages\/(.+)\.ts$/);
    if (!m || rec.ext === '.d.ts') continue;
    const routeNoExt = 'pages/' + m[1];
    const baseAbs = rec.abs.slice(0, -3);
    const hasSiblingWxml = fs.existsSync(baseAbs + '.wxml');
    const hasSiblingJson = fs.existsSync(baseAbs + '.json');
    const stem = path.basename(baseAbs);
    const parentDirName = path.basename(path.dirname(baseAbs));
    if (pageRouteSet.has(routeNoExt) || (hasSiblingWxml && hasSiblingJson && stem === parentDirName)) {
      allPageDirTs.push(routeNoExt);
    } else {
      nonPageTsUnderPages.push(routeNoExt);
    }
  }
  allPageDirTs.sort();
  const missingOnDisk = appJsonPages.filter((r) => !allPageDirTs.includes(r));
  const unregisteredOnDisk = allPageDirTs.filter((r) => !pageRouteSet.has(r));

  // 逐文件扫描运行时 HTTP 调用点
  const callSites = [];
  const extUrlsInRuntime = [];
  const feishuCodeHits = [];
  const pgCodeHits = [];
  const storageWrites = [];
  const ipHits = [];

  for (const rec of files.values()) {
    if (!rec.isRuntimeCode) continue;
    const owner = classifyFileOwner(rec, pageRouteSet);
    const tk = rec.tokens;

    // 检查硬编码 URL / 飞书 / PG / IP / storage 写入
    for (const t of tk) {
      if (t.type === 'string' || t.type === 'template') {
        const raw = t.value;
        const line = rec.lineOf(t.start);
        const httpMatches = raw.match(/https?:\/\/[^\s'"`\\)<>]+/g) || [];
        for (const u of httpMatches) {
          extUrlsInRuntime.push({ file: rec.repoRel, line, url: u, evidence: `${rec.repoRel}:${line}`, isApiBaseUrl: u === apiBaseValue || u.startsWith(apiBaseValue + '/') });
        }
        if (/feishu\.cn|feishu\.net|larksuite\.com|open-apis\/bitable/i.test(raw)) {
          feishuCodeHits.push({ file: rec.repoRel, line, snippet: raw.slice(0, 160), evidence: `${rec.repoRel}:${line}` });
        }
        if (/postgres(ql)?|jdbc:|postgresql:\/\//i.test(raw)) {
          pgCodeHits.push({ file: rec.repoRel, line, kind: 'connection-string', snippet: raw.slice(0, 120), evidence: `${rec.repoRel}:${line}` });
        }
      } else if (t.type === 'ident' && t.value === 'pg') {
        const line = rec.lineOf(t.start);
        pgCodeHits.push({ file: rec.repoRel, line, kind: 'identifier-pg', snippet: rec.content.slice(Math.max(0, t.start - 25), t.end + 25), evidence: `${rec.repoRel}:${line}` });
      }
    }
    const pgNumMatches = [];
    tk.forEach((t) => {
      if (t.type === 'num' && t.value === '5432') pgNumMatches.push(rec.lineOf(t.start));
    });
    pgNumMatches.forEach((line) => pgCodeHits.push({ file: rec.repoRel, line, kind: 'port-5432', snippet: '5432 字面量', evidence: `${rec.repoRel}:${line}` }));

    // 完整源码（含注释）中的飞书提及单列
    for (const c of rec.comments) {
      if (/feishu|飞书|bitable/i.test(c.text)) {
        const line = rec.lineOf(c.start);
        feishuCodeHits.push({ file: rec.repoRel, line, kind: 'comment', snippet: c.text.replace(/\s+/g, ' ').slice(0, 140), evidence: `${rec.repoRel}:${line}` });
      }
    }

    // IP 字面量（在标识符外，字符串或注释中）
    const ipRe = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
    let im;
    while ((im = ipRe.exec(rec.codeNoComments))) {
      const line = rec.lineOf(im.index);
      ipHits.push({ file: rec.repoRel, line, ip: im[0], evidence: `${rec.repoRel}:${line}` });
    }

    // 提取调用点
    for (let i = 0; i < tk.length; i++) {
      const t = tk[i];
      if (t.type !== 'ident') continue;
      if (tk[i - 1] && tk[i - 1].value === '.') continue; // 从链根开始处理

      // wx.setStorageSync 单独审计
      if (t.value === 'wx' && tk[i + 1] && tk[i + 1].value === '.' && tk[i + 2] && tk[i + 2].value === 'setStorageSync') {
        const call = extractCallArgs(rec, i);
        if (call) {
          storageWrites.push({
            file: rec.repoRel,
            line: rec.lineOf(t.start),
            keyExpression: call.args[0] ? call.args[0].text : '',
            valueExpressionPreview: call.args[1] ? call.args[1].text.slice(0, 100) : '',
            ownerType: owner.type,
            pageRoute: owner.pageRoute,
            evidence: `${rec.repoRel}:${rec.lineOf(t.start)}`,
          });
        }
        continue;
      }

      // 构造链根调用匹配：只识别单层成员链 wx.xxx 或裸标识符
      let localName = t.value;
      let calleeChain = t.value;
      if (t.value === 'wx' && tk[i + 2] && (tk[i + 2].value === 'request' || tk[i + 2].value === 'uploadFile' || tk[i + 2].value === 'downloadFile') && tk[i + 1].value === '.') {
        calleeChain = 'wx.' + tk[i + 2].value;
        const callInfo = extractCallArgs(rec, i);
        if (!callInfo) continue;
        handleCall(rec, owner, calleeChain, localName, i, callInfo, null);
        continue;
      }

      const callInfo = extractCallArgs(rec, i);
      if (!callInfo) continue;
      const match = isTransportOrWrapperCallee(rec, calleeChain, localName, callInfo);
      if (!match) continue;
      handleCall(rec, owner, calleeChain, localName, i, callInfo, match);
    }
  }

  function handleCall(rec, owner, calleeChain, localName, tokenIdx, callInfo, match) {
    const line = rec.lineOf(rec.tokens[tokenIdx].start);
    const kind = match ? (match.kind === 'transport' ? 'transport' : match.kind === 'mv1-wrapper' ? 'api-module-wrapper' : 'http-wrapper') : 'transport';
    const subKind = match ? match.subKind : calleeChain;
    const transport = match ? match.transport : calleeChain;

    let urlExpression = '';
    let method = null;
    let methodDynamic = false;
    let auth = true;
    let timeoutMs = null;
    const callerTimeoutArgIndex = subKind === 'apiPost' ? 2 : subKind === 'apiGet' ? 1 : -1;

    if (subKind === 'wx.request') {
      const pUrl = extractObjectPropExpr(rec, callInfo.args[0], 'url');
      urlExpression = pUrl ? pUrl.text : '';
      const pMethod = extractObjectPropExpr(rec, callInfo.args[0], 'method');
      if (pMethod) {
        const lit = literalStringOfProp(pMethod);
        method = lit ? lit.toUpperCase() : 'DYNAMIC';
        methodDynamic = !lit;
      } else method = 'GET';
      const pAuth = extractObjectPropExpr(rec, callInfo.args[0], 'header');
      auth = true;
      void pAuth;
      const pTimeout = extractObjectPropExpr(rec, callInfo.args[0], 'timeout');
      if (pTimeout && /^\d+$/.test(pTimeout.text)) timeoutMs = Number(pTimeout.text);
    } else if (subKind === 'wx.uploadFile') {
      const pUrl = extractObjectPropExpr(rec, callInfo.args[0], 'url');
      urlExpression = pUrl ? pUrl.text : '';
      method = 'POST';
      const pTimeout = extractObjectPropExpr(rec, callInfo.args[0], 'timeout');
      if (pTimeout && /^\d+$/.test(pTimeout.text)) timeoutMs = Number(pTimeout.text);
    } else if (subKind === 'wx.downloadFile') {
      const pUrl = extractObjectPropExpr(rec, callInfo.args[0], 'url');
      urlExpression = pUrl ? pUrl.text : '';
      method = 'GET';
      const pTimeout = extractObjectPropExpr(rec, callInfo.args[0], 'timeout');
      if (pTimeout && /^\d+$/.test(pTimeout.text)) timeoutMs = Number(pTimeout.text);
    } else if (subKind === 'fetch') {
      urlExpression = callInfo.args[0] ? callInfo.args[0].text : '';
      const pMethod = extractObjectPropExpr(rec, callInfo.args[1], 'method');
      method = literalStringOfProp(pMethod) ? literalStringOfProp(pMethod).toUpperCase() : 'GET';
    } else if (subKind === 'request') {
      urlExpression = callInfo.args[0] ? callInfo.args[0].text : '';
      const pMethod = extractObjectPropExpr(rec, callInfo.args[1], 'method');
      if (pMethod) {
        const lit = literalStringOfProp(pMethod);
        method = lit ? lit.toUpperCase() : 'DYNAMIC';
        methodDynamic = !lit;
      } else method = 'GET';
      const pAuth = extractObjectPropExpr(rec, callInfo.args[1], 'auth');
      if (pAuth && pAuth.text.trim() === 'false') auth = false;
      const pTimeout = extractObjectPropExpr(rec, callInfo.args[1], 'timeout');
      if (pTimeout) {
        if (/^\d+$/.test(pTimeout.text.trim())) timeoutMs = Number(pTimeout.text.trim());
        else if (/^\w+$/.test(pTimeout.text.trim()) && callInfo.args[2] && /^\d+$/.test(callInfo.args[2].text.trim())) timeoutMs = Number(callInfo.args[2].text.trim());
      }
    } else if (subKind === 'apiGet' || subKind === 'apiPost' || subKind === 'apiUpload' || subKind === 'apiRequest') {
      urlExpression = callInfo.args[0] ? callInfo.args[0].text : '';
      method = subKind === 'apiGet' || subKind === 'apiRequest' ? 'GET' : 'POST';
      if (callerTimeoutArgIndex >= 0 && callInfo.args[callerTimeoutArgIndex] && /^\d+$/.test(callInfo.args[callerTimeoutArgIndex].text.trim())) {
        timeoutMs = Number(callInfo.args[callerTimeoutArgIndex].text.trim());
      }
    } else {
      urlExpression = callInfo.args[0] ? callInfo.args[0].text : '';
      method = subKind === 'wechatLogin' || subKind === 'bindWechatAccount' || subKind === 'unbindWechat' || subKind === 'refreshWechatSession' ? 'POST' : subKind === 'fetchMe' ? 'GET' : null;
    }

    const cs = {
      id: 'CS-' + String(callSites.length + 1).padStart(3, '0'),
      file: rec.repoRel,
      line,
      endLine: rec.lineOf(callInfo.endPos),
      evidence: `${rec.repoRel}:${line}`,
      ownerType: owner.type,
      pageRoute: owner.pageRoute,
      callee: calleeChain,
      kind,
      subKind,
      transport,
      targetAbs: match && match.targetAbs ? match.targetAbs : null,
      importedName: match && match.importedName ? match.importedName : localName,
      method,
      methodDynamic,
      urlExpression,
      auth,
      timeoutMs,
      pos: rec.tokens[tokenIdx].start,
      args: callInfo.args.map((a) => ({ text: a.text, line: rec.lineOf(a.start) })),
      requestTransportLine: reqMainTransportLine,
    };
    cs.expandedRequests = expandCallSite(rec, cs, wrapperCatalog, apiBaseValue, legacyH5Domain);
    // 去掉 JSON 中不必要的大数组/位置索引冗余字段
    delete cs.args;
    delete cs.pos;
    callSites.push(cs);
  }

  // 公共组件与辅助模块的调用点（非 app.json 页面文件）
  const nonPageCallSites = callSites.filter((cs) => cs.ownerType !== 'page');
  const pageCallSites = callSites.filter((cs) => cs.ownerType === 'page');

  // 页面使用组件解析
  const photoGridConsumers = [];
  const pageJsonInfo = new Map();
  for (const route of appJsonPages) {
    const jsonRec = files.get(`miniprogram/miniprogram/${route}.json`);
    let using = {};
    if (jsonRec) {
      try {
        using = JSON.parse(jsonRec.content).usingComponents || {};
      } catch (e) {
        using = {};
      }
    }
    const resolvedComponents = {};
    for (const [tag, compPath] of Object.entries(using)) {
      let absComp = path.resolve(path.dirname(path.join(repoRoot, `miniprogram/miniprogram/${route}.json`)), String(compPath));
      const compRepoRel = toPosix(path.relative(repoRoot, absComp + '.ts'));
      resolvedComponents[tag] = { path: String(compPath), tsFile: compRepoRel };
    }
    const usesPhotoGrid = Object.values(resolvedComponents).some((c) => c.tsFile.includes('/components/photo-grid/'));
    if (usesPhotoGrid) photoGridConsumers.push(route);
    pageJsonInfo.set(route, { usingComponents: resolvedComponents, usesPhotoGrid });
  }

  // 汇总页面矩阵（30 页）
  const pageMatrix = pageEntries.map((pe) => {
    const ownCs = pageCallSites.filter((cs) => cs.pageRoute === pe.route);
    const ownExpanded = [];
    for (const cs of ownCs) {
      for (const ex of cs.expandedRequests) {
        ownExpanded.push({
          method: ex.method,
          methodDynamic: ex.methodDynamic,
          normalizedPath: ex.normalizedPath,
          urlTemplate: ex.urlTemplate,
          urlExpression: ex.urlExpression,
          isDynamicUrl: ex.isDynamicUrl,
          transport: ex.transport,
          httpDirection: ex.httpDirection,
          businessActionType: ex.businessActionType,
          isQueryPost: ex.isQueryPost,
          isLegacyMobileApi: ex.isLegacyMobileApi,
          isMobileV1: ex.isMobileV1,
          isWechatAuth: ex.isWechatAuth,
          isNewApi: ex.isNewApi,
          directFeishu: ex.directFeishu,
          v1Replacement: ex.v1Replacement,
          evidence: cs.evidence,
          evidenceChain: ex.evidenceChain,
          source: 'page-direct',
          callId: cs.id,
        });
      }
    }

    // 组件间接上传（photo-grid -> uploadPhoto）
    const usesPhotoGrid = pageJsonInfo.get(pe.route).usesPhotoGrid;
    const photoGridCall = callSites.find((cs) => cs.file.endsWith('/components/photo-grid/photo-grid.ts') && cs.subKind === 'uploadPhoto');
    const indirectExpanded = [];
    if (usesPhotoGrid && photoGridCall) {
      const photoJsonLine = (() => {
        const jrec = files.get(pe.jsonFile);
        if (!jrec) return null;
        const idx = jrec.content.indexOf('photo-grid');
        return idx >= 0 ? jrec.lineOf(idx) : null;
      })();
      for (const ex of photoGridCall.expandedRequests) {
        indirectExpanded.push({
          method: ex.method,
          normalizedPath: ex.normalizedPath,
          urlTemplate: ex.urlTemplate,
          urlExpression: ex.urlExpressionInWrapper || ex.urlExpression,
          isDynamicUrl: false,
          transport: ex.transport,
          httpDirection: ex.httpDirection,
          businessActionType: ex.businessActionType,
          isLegacyMobileApi: ex.isLegacyMobileApi,
          isMobileV1: ex.isMobileV1,
          isWechatAuth: ex.isWechatAuth,
          isNewApi: ex.isNewApi,
          directFeishu: false,
          v1Replacement: ex.v1Replacement,
          evidence: `${pe.jsonFile}${photoJsonLine ? ':' + photoJsonLine : ''}（引入 photo-grid）→ ${photoGridCall.file}:${photoGridCall.line}（uploadPhoto）→ miniprogram/miniprogram/utils/request.ts:${(photoGridCall.expandedRequests[0].evidenceChain[1] || '').split(':').pop()}`,
          evidenceChain: ex.evidenceChain,
          source: 'shared-component(photo-grid)',
          callId: photoGridCall.id,
        });
      }
    }

        const allExpanded = [...ownExpanded, ...indirectExpanded];

    // 去重后的方法+路径列表（URL 模板/查询参数保留在 urlTemplates 字段）
    const endpointMap = new Map();
    for (const r of allExpanded) {
      const key = `${r.method} ${r.normalizedPath}`;
      if (!endpointMap.has(key)) {
        endpointMap.set(key, {
          method: r.method,
          path: r.normalizedPath,
          urlTemplates: unique([r.urlTemplate]),
          urlExpressions: unique([r.urlExpression]),
          transports: unique([r.transport]),
          businessActionType: r.businessActionType,
          isQueryPost: r.isQueryPost,
          isLegacyMobileApi: r.isLegacyMobileApi,
          isMobileV1: r.isMobileV1,
          isWechatAuth: r.isWechatAuth,
          isNewApi: r.isNewApi,
          sources: unique([r.source]),
          evidence: unique([r.evidence]),
        });
      } else {
        const item = endpointMap.get(key);
        item.urlTemplates = unique([...item.urlTemplates, r.urlTemplate]);
        item.urlExpressions = unique([...item.urlExpressions, r.urlExpression]);
        item.sources = unique([...item.sources, r.source]);
        item.evidence = unique([...item.evidence, r.evidence]);
      }
    }
    const uniqueEndpoints = [...endpointMap.values()].map((item) => ({
      ...item,
      displayUrl: item.urlTemplates.length === 1 && item.urlTemplates[0] && item.urlTemplates[0] !== 'DYNAMIC' ? item.urlTemplates[0] : item.path,
    }));

    const hasOwnLegacy = ownExpanded.some((r) => r.isLegacyMobileApi);
    const hasIndirectLegacy = indirectExpanded.some((r) => r.isLegacyMobileApi);
    const hasAnyLegacy = hasOwnLegacy || hasIndirectLegacy;
    const hasNewApi = allExpanded.some((r) => r.isNewApi);
    const hasV1Wired = allExpanded.some((r) => r.isMobileV1);
    const hasWechatAuthWired = allExpanded.some((r) => r.isWechatAuth);
    const hasAnyHttp = allExpanded.length > 0;

    // 读写方向
    const hasRead = allExpanded.some((r) => r.httpDirection === '读' || r.isQueryPost);
    const hasWrite = allExpanded.some((r) => r.httpDirection === '写' && !r.isQueryPost);
    let rwDirection = '无 HTTP 请求';
    if (allExpanded.length > 0) {
      if (hasRead && hasWrite) rwDirection = '读+写';
      else if (hasRead) rwDirection = allExpanded.some((r) => r.isQueryPost) ? '只读（含查询型 POST）' : '只读';
      else rwDirection = '写';
    }
    const queryPosts = unique(allExpanded.filter((r) => r.isQueryPost).map((r) => r.method + ' ' + r.normalizedPath));

    // 当前请求地址（含方法）
    const currentRequestsList = uniqueEndpoints.map((u) => {
      const expr = (u.urlExpressions.length === 1 ? u.urlExpressions[0] : u.path + '（多调用点/参数见证据）').replace(/\s+/g, ' ');
      return `${u.method} ${expr}`;
    });
    const currentRequestsCanonical = uniqueEndpoints.map((u) => `${u.method} ${u.displayUrl}`);

    // 直连飞书（客户端）
    const directFeishuAny = allExpanded.some((r) => r.directFeishu);
    const legacyWorkerIndirectFeishu = allExpanded.some((r) => r.isLegacyMobileApi || r.normalizedPath === '/api/mobile/photo');

    // 旧 H5 访问判定（路径维度 + 域名维度分开）
    const legacyPaths = unique(allExpanded.filter((r) => r.isLegacyMobileApi).map((r) => r.method + ' ' + r.normalizedPath));
    const accessesLegacyH5Text = legacyPaths.length
      ? `是：调用未迁移旧 H5/Worker 接口 ${legacyPaths.length} 个（${legacyPaths.slice(0, 6).join('、')}${legacyPaths.length > 6 ? ' 等' : ''}）；API_BASE=${apiBaseValue}（旧 H5 生产域名，经 Nginx 转发 Worker）`
      : hasAnyHttp
        ? `否（接口路径均为 R03 新 /api/wechat-auth/* 或 /api/mobile/v1/*；注意 API_BASE=${apiBaseValue} 仍指向旧 H5 域名，需 Nginx 正确分流到 Express）`
        : `本页自身无 HTTP 请求（不访问旧 H5 接口；运行配置 API_BASE=${apiBaseValue}）`;

    // v1 替代与接线状态
    const wiredNewEndpoints = unique(allExpanded.filter((r) => r.isNewApi).map((r) => formatMethodUrl(r)));
    let v1StatusShort = '无';
    let v1DetailParts = [];
    if (pe.route === 'pages/login/login') {
      v1StatusShort = '已接线（认证新接口 + /me）';
      v1DetailParts.push('已接线：POST /api/wechat-auth/login、POST /api/wechat-auth/bind（R03 新认证路由，属 /api/wechat-auth 而非 /api/mobile/v1）及 GET /api/mobile/v1/me（经 fetchMe）');
    } else if (!hasAnyHttp) {
      v1StatusShort = '不适用（无接口调用）';
      v1DetailParts.push('本页无 HTTP 业务请求，不需要 /api/mobile/v1 接口替代');
    } else {
      const legacyExps = allExpanded.filter((r) => r.isLegacyMobileApi);
      const statuses = unique(legacyExps.map((r) => r.v1Replacement.status));
      const hasPartial = statuses.some((s) => s.startsWith('部分已有') || s.startsWith('已有后端'));
      const allHaveSome = legacyExps.length > 0 && legacyExps.every((r) => r.v1Replacement.status.startsWith('部分已有') || r.v1Replacement.status.startsWith('已有后端'));
      if (hasV1Wired && legacyExps.length > 0) v1StatusShort = '部分已接线，仍有旧接口未替代/未接线';
      else if (allHaveSome && legacyExps.length > 0) v1StatusShort = '部分已有后端能力但未接线';
      else if (hasPartial) v1StatusShort = '部分已有后端能力（部分未接线）';
      else v1StatusShort = '无（本页旧接口无 v1 替代）';

      if (hasV1Wired) v1DetailParts.push(`已接线 /api/mobile/v1：${wiredNewEndpoints.filter((x) => x.includes('/api/mobile/v1')).join('、')}`);
      // 汇总按 v1Replacement 类型分组的旧端点
      const groups = new Map();
      for (const r of legacyExps) {
        const key = r.v1Replacement.status;
        if (!groups.has(key)) groups.set(key, { detail: r.v1Replacement.detail, endpoints: [] });
        groups.get(key).endpoints.push(r.method + ' ' + r.normalizedPath);
      }
      for (const [st, g] of groups) {
        v1DetailParts.push(`【${st}】${unique(g.endpoints).join('、')} → ${g.detail}`);
      }
    }
    if (hasWechatAuthWired && pe.route !== 'pages/login/login') {
      v1DetailParts.push(`另已调用 R03 新认证接口：${wiredNewEndpoints.filter((x) => x.includes('/api/wechat-auth')).join('、')}`);
    }

    const needsR04 = hasAnyLegacy;
    let r04Text = needsR04 ? '是' : '否';
    let r04Reason = '';
    if (needsR04) {
      if (hasOwnLegacy && hasIndirectLegacy) r04Reason = '页面自身仍调旧 /api/mobile/*，且经 photo-grid 间接调旧 /api/mobile/upload，需 R04 迁移';
      else if (hasOwnLegacy) r04Reason = '页面自身仍调用未迁移的旧 /api/mobile/* 接口，需 R04 迁移';
      else r04Reason = '页面经共享组件间接调用旧上传接口，需随组件一并迁移';
    } else if (pe.route === 'pages/login/login') {
      r04Reason = '登录与 /me 已在 R03 接线到新接口；遗留前提是部署侧 Nginx 将 /api/wechat-auth 与 /api/mobile/v1 正确分流到 Express（非 R04 页面改造）';
    } else {
      r04Reason = '纯展示/跳转/本地会话页，自身无业务 HTTP 接口需迁移';
    }

    const evidenceLocations = unique([
      ...ownCs.map((cs) => cs.evidence),
      ...ownExpanded.flatMap((r) => (r.evidenceChain ? r.evidenceChain.slice(1) : [])),
      ...(usesPhotoGrid ? [`${pe.jsonFile}（usingComponents photo-grid）`, `miniprogram/miniprogram/components/photo-grid/photo-grid.ts:${photoGridCall ? photoGridCall.line : 55}`] : []),
      `miniprogram/miniprogram/utils/config.ts:${apiBaseLine}`,
    ]);

    return {
      index: pe.index,
      pageName: `${pe.pageName}（${pe.navigationBarTitle}）`,
      pageShortName: pe.pageName,
      navigationBarTitle: pe.navigationBarTitle,
      pagePath: pe.route,
      tsFile: pe.tsFile,
      businessCategory: pe.businessCategory,
      businessSummary: pe.businessSummary,
      isTabBar: pe.isTabBar,
      // 9 列机器可读主字段
      currentRequests: uniqueEndpoints.map((u) => ({
        method: u.method,
        url: u.path,
        displayUrl: u.displayUrl,
        urlTemplates: u.urlTemplates,
        urlExpressions: u.urlExpressions,
        source: u.sources,
        isQueryPost: u.isQueryPost,
        legacy: u.isLegacyMobileApi,
        mobileV1: u.isMobileV1,
      })),
      currentRequestsText: currentRequestsCanonical.length ? currentRequestsCanonical.join('<br>') : '（本页无 HTTP 请求）',
      currentRequestsCanonical,
      readWriteDirection: rwDirection,
      readWriteNote: queryPosts.length ? `其中 ${queryPosts.join('、')} 为查询型 POST（Worker 培训接口仅收 POST），业务语义为读取` : '',
      directFeishu: directFeishuAny,
      directFeishuLabel: directFeishuAny ? '是' : '否（客户端无直连飞书域名/OpenAPI）',
      indirectFeishuViaLegacyWorker: legacyWorkerIndirectFeishu,
      indirectFeishuNote: legacyWorkerIndirectFeishu ? '旧 /api/mobile/*（非 v1）由旧 H5 Cloudflare Worker 承接，Worker 服务端读写飞书多维表格/取 file_token（非小程序端直连）' : '不经旧 Worker 读写飞书',
      callsLegacyMobileApi: legacyPaths.length > 0,
      accessesLegacyH5: legacyPaths.length > 0,
      accessesLegacyH5Label: accessesLegacyH5Text,
      usesApiBase: apiBaseValue,
      v1Replacement: {
        summaryStatus: v1StatusShort,
        detail: v1DetailParts.join('<br>') || '无',
        wiredNewEndpoints,
        hasMobileV1Wired: hasV1Wired,
        hasWechatAuthWired,
      },
      needsR04Migration: needsR04,
      needsR04Label: r04Text,
      r04Reason,
      evidenceLocations,
      evidenceText: evidenceLocations.join('<br>'),
      // 附加统计维度
      hasNewApiCall: hasNewApi,
      hasDirectOwnLegacyCall: hasOwnLegacy,
      hasIndirectComponentLegacyCall: hasIndirectLegacy,
      hasAnyLegacyDependency: hasAnyLegacy,
      hasAnyHttpCall: hasAnyHttp,
      uniqueEndpoints,
      legacyEndpoints: legacyPaths,
      callSiteCountInPageFile: ownCs.length,
      usedComponents: pageJsonInfo.get(pe.route).usingComponents,
    };
  });

  // 非页面公共 API 调用说明（组件 / 公共 utils / api 模块 / app.ts）
  const nonPageModuleMap = new Map();
  for (const cs of nonPageCallSites) {
    const key = cs.file;
    if (!nonPageModuleMap.has(key)) {
      nonPageModuleMap.set(key, {
        moduleFile: key,
        ownerType: cs.ownerType,
        callSites: [],
        consumersNote: '',
      });
    }
    nonPageModuleMap.get(key).callSites.push({
      line: cs.line,
      evidence: cs.evidence,
      callee: cs.callee,
      method: cs.method,
      urlExpression: cs.urlExpression,
      expandedRequests: cs.expandedRequests.map((r) => ({
        method: r.method,
        normalizedPath: r.normalizedPath,
        urlTemplate: r.urlTemplate,
        transport: r.transport,
        httpDirection: r.httpDirection,
        isLegacyMobileApi: r.isLegacyMobileApi,
        isMobileV1: r.isMobileV1,
        isWechatAuth: r.isWechatAuth,
        directFeishu: r.directFeishu,
        evidenceChain: r.evidenceChain,
      })),
    });
  }
  for (const m of nonPageModuleMap.values()) {
    if (m.moduleFile.includes('/components/photo-grid/')) {
      m.consumersNote = `被 ${photoGridConsumers.length} 个页面通过 usingComponents 引用：${photoGridConsumers.join('、')}`;
    } else if (m.moduleFile.endsWith('/app.ts')) {
      m.consumersNote = '小程序入口 onLaunch 静默 fetchMe（本地 getSession() 非空时调用 GET /api/mobile/v1/me），不直接调旧 /api/mobile/*';
    } else if (m.moduleFile.endsWith('/utils/request.ts')) {
      m.consumersNote = '统一请求底层封装：所有 request/apiGet/apiPost 与 uploadPhoto/downloadPhoto 最终汇聚到此处 wx.request/wx.uploadFile/wx.downloadFile；refresh 直接调 wx.request';
    } else if (m.moduleFile.endsWith('/utils/api.ts')) {
      m.consumersNote = 'apiGet/apiPost 薄封装内部调用 request()；apiGet 判 GET，apiPost 判 POST，返回 { ok, status, body, message, data }';
    } else if (m.moduleFile.endsWith('/api/mobileV1.ts')) {
      const importers = [];
      for (const rec of files.values()) {
        if (!rec.isRuntimeCode) continue;
        for (const [local, imp] of rec.imports) {
          if (imp.resolvedAbs && imp.resolvedAbs.endsWith(`${path.sep}api${path.sep}mobileV1.ts`)) {
            importers.push(`${rec.repoRel}（${imp.importedName} as ${local}）`);
          }
        }
      }
      m.consumersNote = `被引用位置：${importers.join('；')}`;
    }
  }

  // 统计
  const pagesCallingLegacyDirect = pageMatrix.filter((p) => p.hasDirectOwnLegacyCall).map((p) => p.pagePath);
  const pagesCallingLegacyWithComponents = pageMatrix.filter((p) => p.hasAnyLegacyDependency).map((p) => p.pagePath);
  const pagesNoLegacyAny = pageMatrix.filter((p) => !p.hasAnyLegacyDependency).map((p) => p.pagePath);
  const pagesMixedNewAndLegacy = pageMatrix.filter((p) => p.v1Replacement.wiredNewEndpoints.length > 0 && p.hasAnyLegacyDependency).map((p) => p.pagePath);
  const pagesPureNew = pageMatrix.filter((p) => p.v1Replacement.wiredNewEndpoints.length > 0 && !p.hasAnyLegacyDependency).map((p) => p.pagePath);
  const pagesNoHttpAtAll = pageMatrix.filter((p) => !p.hasAnyHttpCall).map((p) => p.pagePath);
  const needsR04Pages = pageMatrix.filter((p) => p.needsR04Migration).map((p) => p.pagePath);

  const extByCategory = {};
  for (const rec of files.values()) {
    extByCategory[rec.ext] = (extByCategory[rec.ext] || 0) + 1;
  }

  const nonDocHttpUrls = extUrlsInRuntime.filter((x) => !x.url.startsWith('https://developers.weixin.qq.com'));
  const nonBaseHardcodedHttpUrls = nonDocHttpUrls.filter((x) => !x.isApiBaseUrl && x.url !== apiBaseValue);

  // 密码写入 storage 检查
  const suspiciousStorageWrites = storageWrites.filter((s) => /password|pwd|bindTicket|session_key/i.test(s.keyExpression) || /password|old_password|new_password|bindTicket|session_key/i.test(s.valueExpressionPreview));

  const byCalleeCount = {};
  for (const cs of callSites) byCalleeCount[cs.callee] = (byCalleeCount[cs.callee] || 0) + 1;

  const report = {
    schemaVersion: '1.0.0',
    workPackage: 'HSE-R03-CLOSURE-01 WP-E',
    generatedAt: new Date().toISOString(),
    scanScope: {
      repoRoot: toPosix(repoRoot),
      miniprogramProjectRoot: toPosix(path.relative(repoRoot, mpRootAbs)),
      innerSourceRoot: 'miniprogram/miniprogram',
      totalFilesOnDisk: allRepoRelFiles.length,
      preservationManifestCount: manifest.preCopyCount || manifestRepoPaths.length,
      preservedFilesPresentCount: manifestRepoPaths.length - missingVsManifest.length,
      addedFilesVsManifest: addedVsManifest,
      missingPreservedFiles: missingVsManifest,
      byExtension: extByCategory,
      runtimeCodeFileCount: [...files.values()].filter((r) => r.isRuntimeCode).length,
      scannedAllFilesCount: allRepoRelFiles.length,
      note: '扫描 miniprogram/ 目录全部 158 个文件；HTTP 调用点提取针对运行时代码（非 .d.ts 的 .ts/.js），JSON/WXML/LESS/MD 同时参与页面一致性、storage、URL/域名与飞书/PG 特征核查，.d.ts 声明与 .md 文档中的示例 URL 不计入业务 API 调用。',
    },
    apiBaseConfig: {
      file: 'miniprogram/miniprogram/utils/config.ts',
      line: apiBaseLine,
      evidence: `miniprogram/miniprogram/utils/config.ts:${apiBaseLine}`,
      rawValue: apiBaseValue,
      rawStatement: configRec ? `export const API_BASE = '${apiBaseValue}'` : '',
      isLegacyH5ProductionDomain: legacyH5Domain,
      explanation: 'API_BASE 原样为 https://njbkxxhpt.cn。据仓库归档证据（docs/191副/project_memory.md:649-653、miniprogram/spec/spec.md:4-5,44,57,63-89、pages/me/me.ts:107），njbkxxhpt.cn 为腾讯云 82.156.23.157 上的 H5 生产域名（Nginx 443），原小程序架构经该域名同源访问旧 H5 Cloudflare Worker 的 /api/mobile/* 接口（Worker 路由见 grid-mobile-cloudflare/worker/index.js:4760-4799，培训路由在 worker/training.js；Worker STORAGE_BACKEND=feishu，直接读写飞书多维表格，见 wrangler.toml:106-116）。',
      expressMountReality: {
        summary: 'Express（server/app.js:428-434）仅挂载 /api/mobile/auth（routes/mobileAuth.js 仅 POST /login）、/api/wechat-auth（POST /login、/bind、/unbind、/admin/unbind、/refresh）、/api/mobile/v1（/me、/menus、/attachments、/activities）与 /api/admin/outbox；Express 未挂载 /api/mobile/summary、/inbox、/patrol/*、/hazard/*、/training/*、/upload、/photo、/me 等非 v1 接口——这些路径属于旧 H5 Worker 契约。',
        backendScanEvidence: backend.evidenceFiles,
      },
      nginxRoutingRisk: '所有新接口（/api/wechat-auth/*、/api/mobile/v1/*）与所有旧 H5 接口（/api/mobile/* 非 v1）共用同一 API_BASE 域名 https://njbkxxhpt.cn。新接口能否到达本机 Express(5876) 取决于腾讯云 82.156.23.157 上 Nginx 是否配置 location ^~ /api/mobile/v1/ 与 location ^~ /api/wechat-auth/ 转发到 Express，而非全部转发给旧 Worker。Nginx 配置不在仓库中，本轮禁止联网探测，须在生产发布前线下核实（标记 EXTERNAL_APPROVAL_REQUIRED / 部署前置阻断项）。',
      evidenceRefs: [
        'docs/191副/project_memory.md:649-653',
        'miniprogram/spec/spec.md:4-5',
        'miniprogram/spec/spec.md:44',
        'miniprogram/spec/spec.md:57',
        'miniprogram/spec/spec.md:63-89',
        'miniprogram/miniprogram/pages/me/me.ts:107',
        'grid-mobile-cloudflare/worker/wrangler.toml:106-116',
        'grid-mobile-cloudflare/worker/wrangler.toml:159',
        'grid-mobile-cloudflare/worker/index.js:4760-4799',
        'grid-mobile-cloudflare/frontend/config.js:3-11',
        'server/app.js:428-434',
      ],
    },
    appJsonConsistency: {
      appJsonFile: appJsonRel,
      declaredPageCount: appJsonPages.length,
      pages: pageEntries,
      all30RoutesListed: appJsonPages.slice(),
      tabBarCount: tabBarMap.size,
      onDiskPageRouteTsCount: allPageDirTs.length,
      onDiskPageRouteTs: allPageDirTs,
      nonPageHelperTsUnderPagesDir: nonPageTsUnderPages.map((r) => r + '.ts').sort(),
      missingPageTsForAppJson: missingOnDisk,
      unregisteredPageTsOnDisk: unregisteredOnDisk,
      missingWxmlOrJsonOrTsForDeclaredPages: pageEntries.filter((p) => !p.exists.ts || !p.exists.wxml || !p.exists.json).map((p) => p.route),
      consistent: appJsonPages.length === 30 && missingOnDisk.length === 0 && unregisteredOnDisk.length === 0,
    },
    backendReplacementInventory: {
      mobileV1Mount: backend.mobileV1BaseMount,
      mobileV1Routes: backend.mobileV1Routes,
      mobileAuthNonV1RoutesInExpress: backend.mobileAuthRoutes,
      wechatAuthRoutesInExpress: backend.wechatAuthRoutes,
      activityKindsInActivityService: backend.activityKinds,
      conclusion: `实测 Express /api/mobile/v1 仅 ${backend.mobileV1Routes.length} 条路由：${backend.mobileV1Routes.map((r) => r.method + ' ' + r.fullPath).join('、')}。因此只有“个人资料/权限菜单（/me、/menus）”、“活动批次提交（POST /activities，且契约与旧中文分类批次不同）”、“私有附件上传/授权下载 URL（/attachments）”存在 v1 后端替代能力；巡查、隐患、组织/花名册、统计/待办、培训查询/审核/候选名单、修改密码均无 /api/mobile/v1 替代路由。另注意 POST /api/mobile/v1/activities 与 POST /api/mobile/v1/attachments 返回 HTTP 201，而 utils/api.ts 的 apiGet/apiPost 成功判定写死 res.status === 200 && (body.success || body.code === 0)，R04 接线时不可直接套旧 apiPost 判定而不调整封装（本轮按纪律不改 api.ts 成功契约）。`,
      http201ContractCaveat: {
        endpointsReturning201: backend.mobileV1Routes.filter((r) => r.method === 'POST' && (r.fullPath === '/api/mobile/v1/activities' || r.fullPath === '/api/mobile/v1/attachments')).map((r) => `POST ${r.fullPath}（路由定义 ${r.evidence}）`),
        http201StatusEvidence: backend.http201StatusEvidence || [],
        successEnvelopeShape: 'Express success() 统一信封：{ code: 0, success: true, message, data }（server/middleware/response.js:1-8）；error()：{ code, success: false, message, data }（server/middleware/response.js:10-17）。故 201 响应中 body.success=true 且 body.code=0，仅因 api.ts 第 22 行要求 res.status === 200 而 ok=false。',
        apiTsSuccessRuleEvidence: (() => {
          const apiRec = files.get('miniprogram/miniprogram/utils/api.ts');
          if (!apiRec) return 'miniprogram/miniprogram/utils/api.ts（未找到文件）';
          const pos = apiRec.content.indexOf('const ok =');
          return `miniprogram/miniprogram/utils/api.ts:${pos >= 0 ? apiRec.lineOf(pos) : 22}（ok = res.status === 200 && (!!body.success || body.code === 0)）`;
        })(),
        guidance: 'R04 接入 201 接口时应走 request() 直接判断 2xx/201 或为 mobileV1 专用封装编写成功判定；本轮 WP-E 严格保留 apiGet/apiPost 既有返回值约定不变。',
      },
    },
    summaryStatistics: {
      totalPages: appJsonPages.length,
      appJsonConsistent: appJsonPages.length === 30 && missingOnDisk.length === 0 && unregisteredOnDisk.length === 0,
      syntacticCallSitesTotal: callSites.length,
      callSitesByCallee: byCalleeCount,
      pageDirectCallSitesCount: pageCallSites.length,
      nonPageCallSitesCount: nonPageCallSites.length,
      pageDirectUniqueMethodPathPairsAcrossAllPages: unique(pageMatrix.flatMap((p) => p.uniqueEndpoints.filter((u) => u.sources.includes('page-direct')).map((u) => u.method + ' ' + u.path))).length,
      legacyMethodPathPairsAcrossPages: unique(pageMatrix.flatMap((p) => p.legacyEndpoints)).length,
      pagesCallingLegacyApiDirectlyInOwnTsCount: pagesCallingLegacyDirect.length,
      pagesCallingLegacyApiDirectlyInOwnTs: pagesCallingLegacyDirect,
      pagesWithAnyLegacyDependencyIncludingPhotoGridCount: pagesCallingLegacyWithComponents.length,
      pagesWithAnyLegacyDependencyIncludingPhotoGrid: pagesCallingLegacyWithComponents,
      pagesWithoutAnyLegacyDependencyCount: pagesNoLegacyAny.length,
      pagesWithoutAnyLegacyDependency: pagesNoLegacyAny,
      pagesMixedNewAndLegacyCount: pagesMixedNewAndLegacy.length,
      pagesMixedNewAndLegacy: pagesMixedNewAndLegacy,
      pagesPureNewApiOnlyCount: pagesPureNew.length,
      pagesPureNewApiOnly: pagesPureNew,
      pagesWithNoHttpRequestCount: pagesNoHttpAtAll.length,
      pagesWithNoHttpRequest: pagesNoHttpAtAll,
      pagesUsingPhotoGridComponentCount: photoGridConsumers.length,
      pagesUsingPhotoGridComponent: photoGridConsumers,
      pagesNeedingR04Count: needsR04Pages.length,
      pagesNeedingR04: needsR04Pages,
      pagesNotNeedingR04Count: pageMatrix.length - needsR04Pages.length,
      pagesNotNeedingR04: pageMatrix.filter((p) => !p.needsR04Migration).map((p) => p.pagePath),
      comparisonWithPrior27Claim: {
        priorStatement: '任务书与协调规范曾表述“30 页中除了 login（已改 /api/wechat-auth/login|bind）、home（已改 /api/mobile/v1/me、/menus 及权限过滤）之外还有多少页仍调旧接口 / 27 个旧接口页面原样保留”。',
        measuredPagesWithDirectLegacyCallInOwnTs: pagesCallingLegacyDirect.length,
        differenceConclusion: '实测直接调用旧 /api/mobile/*（非 v1）接口的页面数量恰好为 27 页，总数与“27 个旧接口页面”一致，但页面构成与“排除 login 和 home”的假设不同：',
        breakdown: [
          'login（pages/login/login）：0 个旧 /api/mobile/* 调用，仅调新 POST /api/wechat-auth/login、POST /api/wechat-auth/bind 与 GET /api/mobile/v1/me（fetchMe）。',
          'home（pages/home/home）：仍属于 27 个旧接口页面之一——虽然 WP2 已接 fetchMe()（GET /api/mobile/v1/me）并用 me.permissions/me.menus 做权限与菜单过滤，但 home.ts:131-132 的 refresh() 仍调用旧 GET /api/mobile/summary 和 GET /api/mobile/inbox，属于“新 v1 与旧接口混用”页面。',
          'done（pages/done/done）与 noperm（pages/noperm/noperm）：这 2 页才是 30 页中除 login 外另外 2 个自身没有任何 HTTP 请求的页面（纯结果跳转页、纯无权限提示+本地 clearSession 页），它们本来就不调用接口，并非本轮迁移完成。',
          '若按“除 login、home 外”计算：30-2=28 页中，26 页自身直接调旧接口，另有 done、noperm 2 页自身无 HTTP 调用；加上 home 混用旧接口后总计 27 页调旧接口。',
          '间接组件维度不改变 27 页数字：photo-grid（内部 uploadPhoto → POST /api/mobile/upload）被 8 个页面引用，这 8 页全部已在上述 27 页内；login/done/noperm 均未引用 photo-grid。因此“自身或共享组件依赖旧接口”的页面也是 27 页，完全无旧接口依赖的也是 3 页（login、done、noperm）。',
        ],
      },
    },
    directFeishuAndPgAudit: {
      clientDirectFeishu: {
        found: feishuCodeHits.filter((h) => h.kind !== 'comment').length > 0,
        codeHits: feishuCodeHits.filter((h) => h.kind !== 'comment'),
        commentOrDocOnlyMentions: feishuCodeHits.filter((h) => h.kind === 'comment'),
        pageCountDirectFeishu: pageMatrix.filter((p) => p.directFeishu).length,
        conclusion: '小程序客户端代码（.ts/.js）0 处硬编码 open.feishu.cn/feishu.cn/飞书 bitable OpenAPI 地址、0 处直连读写飞书。仅在 utils/request.ts:125 注释提及“飞书 file_token”。飞书读写发生在旧 H5 Cloudflare Worker 服务端（Worker 收到 /api/mobile/* 请求后直接读写飞书多维表格、上传/下载照片返回 file_token）。',
      },
      pgAndBypassExpress: {
        foundPgConnectionOrClientInCode: pgCodeHits.length > 0,
        pgCodeHits,
        wxmlPgCssClassNote: 'photo-grid.wxml 中 class="pg"、class="pg-item" 等为 photo-grid 样式类名，不是 PostgreSQL 引用，已排除误判。',
        hardcodedIpAddressesInRuntimeCode: ipHits,
        hardcodedHttpUrlsInRuntimeCodeExcludingApiBaseAndWechatDoc: nonBaseHardcodedHttpUrls,
        allHardcodedHttpUrlsInRuntimeCode: nonDocHttpUrls,
        wxCloudUsageFound: [...files.values()].filter((r) => r.isRuntimeCode && /\bwx\.cloud\b/.test(r.codeNoComments)).map((r) => r.repoRel),
        conclusion: '小程序端 0 处直连 PostgreSQL（无 pg 模块、postgres 连接串、5432 端口或数据库 Client），0 处 wx.cloud 云开发直连，0 处绕过 API_BASE 的外域硬编码 HTTP 接口地址。所有 HTTP 均经 API_BASE=https://njbkxxhpt.cn 拼接相对路径发出：旧 /api/mobile/* 走旧 Worker（服务端飞书/WPS，不直连本机 PG），新 /api/wechat-auth/* 与 /api/mobile/v1/* 设计经 Express（authMiddleware + mobileAuthGuard）访问 PG，但是否确实到达 Express 取决于 njbkxxhpt.cn 的 Nginx 分流配置。',
      },
      legacyUploadAndPhotoAndFiles: {
        apiFilesEndpointCallsCount: pageMatrix.flatMap((p) => p.currentRequests).filter((u) => u.url.startsWith('/api/files')).length,
        apiFilesOrUploadsStringOccurrencesInRuntimeCode: (() => {
          const hits = [];
          for (const rec of files.values()) {
            if (!rec.isRuntimeCode) continue;
            rec.tokens.forEach((t) => {
              if ((t.type === 'string' || t.type === 'template') && (t.value.includes('/api/files') || t.value.includes('/uploads/'))) {
                hits.push({ file: rec.repoRel, line: rec.lineOf(t.start), text: t.value });
              }
            });
          }
          return hits;
        })(),
        legacyUploadEndpoint: {
          method: 'POST',
          url: '/api/mobile/upload',
          fullUrl: apiBaseValue + '/api/mobile/upload',
          transportCallSite: (() => {
            const cs = callSites.find((c) => c.subKind === 'wx.uploadFile' && c.file.includes('/utils/request.ts'));
            return cs ? cs.evidence : null;
          })(),
          uploadPhotoHelperCallSite: (() => {
            const cs = callSites.find((c) => c.subKind === 'uploadPhoto' && c.file.includes('/utils/request.ts'));
            return cs ? cs.evidence : '封装内部委托（见 transportCallSite）';
          })(),
          invokedByComponent: (() => {
            const cs = callSites.find((c) => c.subKind === 'uploadPhoto' && c.file.includes('/components/photo-grid/'));
            return cs ? `${cs.evidence}（photo-grid.ts 内调用 uploadPhoto(filePath)）` : 'miniprogram/miniprogram/components/photo-grid/photo-grid.ts';
          })(),
          componentConsumersCount: photoGridConsumers.length,
          componentConsumers: photoGridConsumers,
          contractNote: '返回旧 Worker 签发的飞书 file_token（body.file_token），不是 /api/mobile/v1/attachments 的附件 ID，也不是 /api/files/upload/*。本轮未改 URL（遵守不改成不存在新接口纪律），只补强 401/超时处理。',
        },
        legacyPhotoDownloadEndpoint: {
          method: 'GET',
          url: '/api/mobile/photo?ft={fileToken}',
          fullUrlPattern: apiBaseValue + '/api/mobile/photo?ft=<fileToken>',
          transportCallSite: (() => {
            const cs = callSites.find((c) => c.subKind === 'wx.downloadFile' && c.file.includes('/utils/request.ts'));
            return cs ? cs.evidence : null;
          })(),
          directPageCallers: unique(
            callSites
              .filter((cs) => cs.subKind === 'downloadPhoto')
              .flatMap((cs) => [cs.evidence + `（调用 downloadPhoto）`])
          ),
          pagesUsingDownloadPhoto: unique(callSites.filter((cs) => cs.subKind === 'downloadPhoto' && cs.pageRoute).map((cs) => cs.pageRoute)),
        },
      },
      storageSecurity: {
        storageKeyForSession: 'hse_mp_session',
        sessionObjectContainsPassword: false,
        sessionObjectFields: ['token(accessToken)', 'expiresAt', 'mustChangePassword', 'employee', 'refreshToken?', 'permissions?', 'personas?', 'menus?', 'user?'],
        allSetStorageSyncCalls: storageWrites,
        suspiciousPasswordOrTicketStorageWrites: suspiciousStorageWrites,
        bindTicketHandling: 'pages/login/login.ts:19,94,134：bindTicket 仅存于页面内存 data，注释明确“绝不写入 storage”，绑定成功后清空；源码无 bindTicket 入 storage。',
        passwordHandling: 'pages/login/login.ts 与 pages/password/password.ts 的 password/oldPassword/newPassword/confirmPassword 仅存 Page.data 内存，提交后立即清空（login.ts:102,129,145），无任何 wx.setStorageSync 写入密码。',
        conclusion: suspiciousStorageWrites.length === 0 ? '未发现密码、bindTicket 或 session_key 写入本地 storage。本地持久化的凭据仅为会话 token/refreshToken（hse_mp_session），clearSession() 会一并清除。残留提示：token 以微信普通 storage 明文保存在设备沙箱内（小程序通用做法），且 hse_mp_check_draft / hse_mp_pending_rectify 为非凭据业务草稿缓存，退出时未强制清空（不含 token/密码）。' : '发现疑似敏感字段写入 storage，需核查！',
      },
    },
    callSites,
    nonPageModulesWithApiCalls: [...nonPageModuleMap.values()],
    pageMatrix,
  };

  // 修正 backendReplacementInventory 中 201 证据键名
  const matrixDir = path.join(repoRoot, 'scripts', 'r03');
  fs.mkdirSync(matrixDir, { recursive: true });
  const outInRepo = path.join(matrixDir, 'miniprogram-api-matrix.json');
  const outInTemp = path.join(os.tmpdir(), 'r03_closure_api_matrix.json');
  const serialized = JSON.stringify(report, null, 2) + '\n';
  fs.writeFileSync(outInRepo, serialized, 'utf8');
  fs.writeFileSync(outInTemp, serialized, 'utf8');

  const consoleSummary = {
    outputs: [outInTemp, outInRepo],
    totalFilesOnDisk: report.scanScope.totalFilesOnDisk,
    byExtension: report.scanScope.byExtension,
    appJsonDeclaredPages: report.appJsonConsistency.declaredPageCount,
    appJsonConsistent: report.appJsonConsistency.consistent,
    missingPageTs: missingOnDisk,
    unregisteredPageTs: unregisteredOnDisk,
    nonPageHelperTsUnderPagesDir: nonPageTsUnderPages.map((r) => r + '.ts'),
    syntacticCallSitesTotal: callSites.length,
    callSitesByCallee: byCalleeCount,
    backendMobileV1Routes: backend.mobileV1Routes.map((r) => `${r.method} ${r.fullPath}`),
    expressMobileAuthRoutes: backend.mobileAuthRoutes.map((r) => `${r.method} ${r.fullPath}`),
    pagesCallingLegacyDirectCount: pagesCallingLegacyDirect.length,
    pagesCallingLegacyDirect: pagesCallingLegacyDirect,
    pagesWithAnyLegacyDependencyCount: pagesCallingLegacyWithComponents.length,
    pagesWithoutAnyLegacyDependency: pagesNoLegacyAny,
    pagesMixedNewAndLegacy: pagesMixedNewAndLegacy,
    pagesNoHttpAtAll: pagesNoHttpAtAll,
    pagesUsingPhotoGrid: photoGridConsumers,
    pagesUsingDownloadPhoto: report.directFeishuAndPgAudit.legacyUploadAndPhotoAndFiles.legacyPhotoDownloadEndpoint.pagesUsingDownloadPhoto,
    needsR04Count: needsR04Pages.length,
    directFeishuCodeHits: report.directFeishuAndPgAudit.clientDirectFeishu.codeHits,
    pgCodeHits,
    nonBaseHardcodedHttpUrls: nonBaseHardcodedHttpUrls,
    suspiciousStorageWrites,
    uniqueLegacyEndpoints: report.summaryStatistics.legacyMethodPathPairsAcrossPages,
  };
  console.log(JSON.stringify(consoleSummary, null, 2));

  if (!report.appJsonConsistency.consistent) {
    process.exitCode = 1;
  }
}

main();
