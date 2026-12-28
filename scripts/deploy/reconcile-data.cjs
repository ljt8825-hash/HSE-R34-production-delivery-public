#!/usr/bin/env node
'use strict';

/**
 * R05 WP-C 历史数据迁移与对账工具（跨库双连接、严格 test_ 门禁、预检查、单事务复制、确定性校验和核验）。
 *
 * CLI：
 *   node scripts/deploy/reconcile-data.cjs --source-db test_src --target-db test_dst \
 *     (--config deploy/config/historical-migration-map.json | --pairs legacy_a:canon_a,legacy_b:canon_b) \
 *     --mode <dry-run|execute|verify> [--conflict-mode error|skip] [--strict] [--report out.json]
 *
 * 安全与口径：
 *   - 源库与目标库都强制过 db-safety 门禁（默认必须 test_），且禁止同名库自迁移/自比较。
 *   - 所有表名/列名经 ^[a-z_][a-z0-9_]*$ 白名单校验；constants 仅允许 string/number/boolean/null 且通过 $n 参数绑定，绝不拼入 SQL。
 *   - employee_id 等身份列只做显式列映射或常量映射；配置声明 requiresApprovedMapping 但未获批准时强制 BLOCKED_BUSINESS_MAPPING，
 *     本工具绝不提供姓名/昵称/手机号匹配逻辑。
 *   - execute 在目标库单一事务内完成所有可执行条目，任何失败整体 ROLLBACK；绝不执行 disabled 或 blocked 条目。
 *
 * 退出码策略（与 deploy/config/historical-migration-map.json globalRules.exitCodePolicy 一致）：
 *   dry-run：诊断完成默认 0（只读，绝不改目标行数）；--strict 下存在 enabled=true 且 classification=BLOCKED 的条目退出 2。
 *   execute：--strict 下存在 enabled 阻塞条目 -> 开事务前中止，退出 2；
 *            enabled 且期望执行的就绪条目 precheck 失败/表缺失 -> 开事务前中止，退出 1；
 *            事务内 SQL/约束失败 -> 整体 ROLLBACK，退出 1；成功 -> 0。
 *            非 strict 下 enabled=true 但配置 blockedBy/status 阻塞的条目跳过并列入 businessBlockedSkipped（绝不执行）。
 *   verify：任一核对条目行数、PK 集合差、SHA256 校验和不一致或表缺失 -> 1；全部一致 -> 0。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  assertSafeTargetDatabase,
  resolvePgEnv,
  requirePg,
  assertConnectedDatabase,
  assertIdentifier,
  quoteIdent,
  assertLiteralValue,
  parseCliArgs,
  writeJsonFile,
  redactSecrets,
} = require('./lib/db-safety.cjs');
const { canonicalValue, getPrimaryKeyColumns } = require('./lib/db-snapshot.cjs');

const ROOT = path.resolve(__dirname, '../..');
const DEFAULT_CONFIG = path.join(ROOT, 'deploy/config/historical-migration-map.json');

function keyOf(values) {
  return JSON.stringify(values.map(canonicalValue));
}

function normalizeColumnMap(rawCols) {
  if (rawCols === undefined || rawCols === null) return null; // 完全省略时才做同名交集自动映射
  const out = {};
  const seenTarget = new Set();
  if (Array.isArray(rawCols)) {
    for (const item of rawCols) {
      const from = assertIdentifier(item.source || item.from);
      const to = assertIdentifier(item.target || item.to);
      if (seenTarget.has(to)) throw new Error(`多个源列重复映射到目标列 ${to}`);
      seenTarget.add(to);
      out[from] = to;
    }
    return out;
  }
  if (typeof rawCols === 'object') {
    for (const [k, v] of Object.entries(rawCols)) {
      const from = assertIdentifier(k);
      const to = assertIdentifier(v);
      if (seenTarget.has(to)) throw new Error(`多个源列重复映射到目标列 ${to}`);
      seenTarget.add(to);
      out[from] = to;
    }
    return out;
  }
  throw new Error('columnMap/columns 必须为对象或数组');
}

function normalizePair(entry, globalOpts = {}) {
  const sourceTable = entry.sourceTable || entry.source;
  const targetTable = entry.targetTable || entry.target;
  assertIdentifier(sourceTable);
  assertIdentifier(targetTable);

  const columnMap = normalizeColumnMap(
    entry.columnMap !== undefined ? entry.columnMap : entry.columns
  );
  const constants = {};
  for (const [k, v] of Object.entries(entry.constants || {})) {
    assertIdentifier(k);
    constants[k] = assertLiteralValue(v, `constants.${k}`);
  }

  const enabled = entry.enabled === true;
  const configuredStatus = entry.status || (enabled ? 'READY_FOR_DRY_RUN' : 'DISABLED');
  const identityCfg = entry.identityMapping || {};
  const requiresIdentityMapping = Boolean(identityCfg.requiresApprovedMapping) || entry.requiresApprovedIdentityMapping === true;
  const identityApproved = identityCfg.approvedByBusiness === true
    && typeof identityCfg.approvedMappingTable === 'string'
    && /^[a-z_][a-z0-9_]*$/.test(identityCfg.approvedMappingTable);

  let businessBlockReason = null;
  if (entry.blockedBy) {
    businessBlockReason = entry.blockedBy;
  } else if (requiresIdentityMapping && !identityApproved) {
    businessBlockReason = 'BLOCKED_BUSINESS_MAPPING';
  } else if (enabled && configuredStatus !== 'READY_FOR_DRY_RUN') {
    businessBlockReason = configuredStatus;
  }

  const conflictMode = entry.conflictMode || globalOpts.conflictMode || 'error';
  if (!['skip', 'error'].includes(conflictMode)) {
    throw new Error(`非法 conflictMode: ${conflictMode}（仅支持 error|skip）`);
  }
  const batchRaw = Number(entry.batchSize || globalOpts.batchSize || 500);
  const batchSize = Number.isFinite(batchRaw) ? Math.max(1, Math.min(5000, Math.floor(batchRaw))) : 500;

  return {
    id: String(entry.id || `${sourceTable}_to_${targetTable}`),
    domain: entry.domain || null,
    enabled,
    configuredStatus,
    configuredBlockedBy: entry.blockedBy || null,
    requiresIdentityMapping,
    identityApproved,
    businessBlockReason,
    sourceTable,
    targetTable,
    columnMap,
    constants,
    conflictMode,
    batchSize,
    transformNotes: entry.transformNotes || [],
  };
}

function loadPairs(opts) {
  if (opts.pairs) {
    const raw = (Array.isArray(opts.pairs) ? opts.pairs : [opts.pairs])
      .flatMap((s) => String(s).split(',')).map((s) => s.trim()).filter(Boolean);
    if (raw.length === 0) throw new Error('--pairs 不能为空');
    return raw.map((spec, i) => {
      const parts = spec.split(':');
      if (parts.length !== 2) throw new Error(`--pairs 格式应为 srcTable:tgtTable，收到: ${spec}`);
      const [src, tgt] = parts.map((s) => s.trim());
      return normalizePair({
        id: opts.pairs.length > 1 || i > 0 ? `${src}_to_${tgt}_${i}` : `${src}_to_${tgt}`,
        enabled: true,
        status: 'READY_FOR_DRY_RUN',
        sourceTable: src,
        targetTable: tgt,
        constants: {},
        conflictMode: opts.conflictMode,
        batchSize: opts.batchSize,
      }, opts);
    });
  }
  const cfgPath = opts.config ? path.resolve(opts.config) : DEFAULT_CONFIG;
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  const list = cfg.mappings || cfg.pairs;
  if (!Array.isArray(list)) throw new Error(`配置文件缺少 mappings 数组: ${cfgPath}`);
  return list.map((e) => normalizePair(e, opts));
}

async function tableExists(client, tableName) {
  const r = await client.query('SELECT to_regclass($1) AS reg', [`public.${tableName}`]);
  return Boolean(r.rows[0] && r.rows[0].reg);
}

async function getColumnsMeta(client, tableName) {
  const r = await client.query(
    `SELECT column_name, data_type, is_nullable, column_default
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1
     ORDER BY ordinal_position`,
    [tableName]
  );
  return r.rows;
}

async function getUniqueConstraints(client, tableName) {
  const r = await client.query(
    `SELECT c.conname, c.contype, a.attname AS col, u.ord
     FROM pg_constraint c
     JOIN LATERAL unnest(c.conkey) WITH ORDINALITY u(attnum, ord) ON true
     JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = u.attnum
     WHERE c.conrelid = $1::regclass AND c.contype IN ('p', 'u')
     ORDER BY c.conname, u.ord`,
    [`public.${tableName}`]
  );
  const map = new Map();
  for (const row of r.rows) {
    if (!map.has(row.conname)) map.set(row.conname, { name: row.conname, type: row.contype === 'p' ? 'PRIMARY KEY' : 'UNIQUE', columns: [] });
    map.get(row.conname).columns.push(row.col);
  }
  return [...map.values()];
}

async function getForeignKeys(client, tableName) {
  const r = await client.query(
    `SELECT c.conname, rn.nspname AS ref_schema, rc.relname AS ref_table,
            la.attname AS local_col, fa.attname AS ref_col, lk.ord
     FROM pg_constraint c
     JOIN pg_class rc ON rc.oid = c.confrelid
     JOIN pg_namespace rn ON rn.oid = rc.relnamespace
     JOIN LATERAL unnest(c.conkey) WITH ORDINALITY lk(attnum, ord) ON true
     JOIN LATERAL unnest(c.confkey) WITH ORDINALITY fk(attnum, ord) ON fk.ord = lk.ord
     JOIN pg_attribute la ON la.attrelid = c.conrelid AND la.attnum = lk.attnum
     JOIN pg_attribute fa ON fa.attrelid = c.confrelid AND fa.attnum = fk.attnum
     WHERE c.conrelid = $1::regclass AND c.contype = 'f'
     ORDER BY c.conname, lk.ord`,
    [`public.${tableName}`]
  );
  const map = new Map();
  for (const row of r.rows) {
    if (!map.has(row.conname)) {
      map.set(row.conname, {
        constraint: row.conname,
        refSchema: row.ref_schema,
        refTable: row.ref_table,
        localColumns: [],
        refColumns: [],
      });
    }
    const fk = map.get(row.conname);
    fk.localColumns.push(row.local_col);
    fk.refColumns.push(row.ref_col);
  }
  return [...map.values()];
}

async function fetchTuplesGrouped(client, tableName, columns, whereNotNull = true) {
  if (columns.length === 0) return [];
  const qcols = columns.map(quoteIdent);
  const cond = whereNotNull ? `WHERE ${qcols.map((q) => `${q} IS NOT NULL`).join(' AND ')}` : '';
  const sql = `SELECT ${qcols.join(', ')}, count(*)::bigint AS __cnt FROM public.${quoteIdent(tableName)} ${cond} GROUP BY ${qcols.join(', ')}`;
  const r = await client.query(sql);
  return r.rows.map((row) => ({
    values: columns.map((c) => (row[c] === undefined ? null : row[c])),
    count: Number(row.__cnt),
  }));
}

async function filterTuplesExistingInTable(client, tableName, columns, tuples) {
  if (tuples.length === 0) return new Set();
  const found = new Set();
  const qcols = columns.map(quoteIdent).join(', ');
  const chunkSize = 400; // 复合键参数数 <= 400 * columns <= 10000
  for (let i = 0; i < tuples.length; i += chunkSize) {
    const chunk = tuples.slice(i, i + chunkSize);
    const params = [];
    const rowPlaceholders = chunk.map((tupleValues) => {
      const vals = Array.isArray(tupleValues) ? tupleValues : tupleValues.values;
      const ph = vals.map((v) => { params.push(v); return `$${params.length}`; });
      return `(${ph.join(', ')})`;
    });
    const cond = columns.length === 1
      ? `${qcols} IN (${rowPlaceholders.map((rp) => rp.slice(1, -1)).join(', ')})`
      : `(${qcols}) IN (${rowPlaceholders.join(', ')})`;
    const r = await client.query(`SELECT ${qcols} FROM ${quoteQualifiedTable(tableName)} WHERE ${cond}`, params);
    for (const row of r.rows) {
      found.add(keyOf(columns.map((c) => row[c])));
    }
  }
  return found;
}

function quoteQualifiedTable(tableName) {
  return `public.${quoteIdent(tableName)}`;
}

function buildEffectiveMap(pair, srcColsMeta, tgtColsMeta) {
  const srcNames = new Set(srcColsMeta.map((c) => c.column_name));
  const tgtNames = new Set(tgtColsMeta.map((c) => c.column_name));
  if (pair.columnMap !== null) {
    return { ...pair.columnMap };
  }
  // 仅当 columnMap 字段省略（null/undefined）时，按目标列顺序取源/目标同名交集
  const map = {};
  for (const tc of tgtColsMeta) {
    if (srcNames.has(tc.column_name) && tgtNames.has(tc.column_name)) map[tc.column_name] = tc.column_name;
  }
  return map;
}

async function inspectPair(srcClient, tgtClient, pair) {
  const base = {
    id: pair.id,
    domain: pair.domain,
    enabled: pair.enabled,
    configuredStatus: pair.configuredStatus,
    configuredBlockedBy: pair.configuredBlockedBy,
    businessBlockReason: pair.businessBlockReason,
    sourceTable: pair.sourceTable,
    targetTable: pair.targetTable,
    conflictMode: pair.conflictMode,
  };

  const [srcExists, tgtExists] = await Promise.all([
    tableExists(srcClient, pair.sourceTable),
    tableExists(tgtClient, pair.targetTable),
  ]);

  if (!srcExists) {
    const classification = pair.enabled ? 'BLOCKED' : 'DISABLED';
    return {
      ...base,
      pairStatus: 'SKIPPED_SOURCE_ABSENT',
      status: 'SKIPPED_SOURCE_ABSENT',
      classification,
      reasonCode: pair.businessBlockReason || 'SOURCE_TABLE_ABSENT',
      reason: `源表 public.${pair.sourceTable} 在 source-db 不存在`,
      wouldExecute: false,
      precheck: { passed: false, reasons: ['SOURCE_ABSENT'] },
      fkOrphans: [],
    };
  }
  if (!tgtExists) {
    return {
      ...base,
      pairStatus: 'BLOCKED',
      status: 'BLOCKED',
      classification: pair.enabled ? 'BLOCKED' : 'DISABLED',
      reasonCode: pair.businessBlockReason || 'TARGET_ABSENT',
      reason: `目标表 public.${pair.targetTable} 在 target-db 不存在`,
      wouldExecute: false,
      precheck: { passed: false, reasons: ['TARGET_ABSENT'] },
      fkOrphans: [],
    };
  }

  const [srcCols, tgtCols] = await Promise.all([
    getColumnsMeta(srcClient, pair.sourceTable),
    getColumnsMeta(tgtClient, pair.targetTable),
  ]);
  const map = buildEffectiveMap(pair, srcCols, tgtCols);
  const srcColSet = new Set(srcCols.map((c) => c.column_name));
  const tgtColSet = new Set(tgtCols.map((c) => c.column_name));

  const unknownSourceColumns = Object.keys(map).filter((k) => !srcColSet.has(k));
  const unknownTargetColumns = Object.values(map).filter((v) => !tgtColSet.has(v));
  const unknownConstantColumns = Object.keys(pair.constants).filter((k) => !tgtColSet.has(k));
  const mappedTargets = Object.values(map);
  const overlapTargetColumns = Object.keys(pair.constants).filter((k) => mappedTargets.includes(k));
  const mappedTargetSet = new Set(mappedTargets);
  const constantTargetSet = new Set(Object.keys(pair.constants));

  const unmappedRequiredColumns = tgtCols
    .filter((c) => c.is_nullable === 'NO' && c.column_default === null
      && !mappedTargetSet.has(c.column_name) && !constantTargetSet.has(c.column_name))
    .map((c) => c.column_name);

  const targetToSource = {};
  for (const [src, tgt] of Object.entries(map)) targetToSource[tgt] = src;

  const srcCountRes = await srcClient.query(`SELECT count(*)::bigint AS n FROM ${quoteQualifiedTable(pair.sourceTable)}`);
  // 同一 pg.Client 上的查询串行执行，避免并发 query 触发 node-pg 弃用告警
  const tgtCountRes = await tgtClient.query(`SELECT count(*)::bigint AS n FROM ${quoteQualifiedTable(pair.targetTable)}`);
  const uniqCons = await getUniqueConstraints(tgtClient, pair.targetTable);
  const fks = await getForeignKeys(tgtClient, pair.targetTable);
  const sourceRowCount = Number(srcCountRes.rows[0].n);
  const targetRowCountBefore = Number(tgtCountRes.rows[0].n);

  // 唯一性冲突预检（源侧重复键检测 + 与目标现有键真实 SQL 查询比对）
  const uniqueCheckResults = [];
  for (const u of uniqCons) {
    const allMapped = u.columns.every((c) => Boolean(targetToSource[c]));
    if (!allMapped || u.columns.length === 0) {
      uniqueCheckResults.push({ ...u, checked: false, note: '部分列由常量提供或未映射，跳过跨库键查询，由 INSERT 约束在事务内兜底' });
      continue;
    }
    const srcColsForU = u.columns.map((c) => targetToSource[c]);
    const srcTuples = await fetchTuplesGrouped(srcClient, pair.sourceTable, srcColsForU, false);
    const distinctKeys = new Set(srcTuples.map((t) => keyOf(t.values)));
    const sourceDuplicateKeyRows = srcTuples.reduce((s, t) => s + t.count, 0) - distinctKeys.size;

    // 分批检查目标库已存在键（按非 null 元组查询；NULL 键在 PG UNIQUE 下互不冲突，主键本就非空）
    const nonNullTuples = srcTuples.filter((t) => t.values.every((v) => v !== null));
    const distinctNonNullTuples = new Map();
    for (const t of nonNullTuples) {
      const k = keyOf(t.values);
      if (!distinctNonNullTuples.has(k)) distinctNonNullTuples.set(k, t.values);
    }
    const existingSet = await filterTuplesExistingInTable(
      tgtClient, pair.targetTable, u.columns, [...distinctNonNullTuples.values()]
    );
    uniqueCheckResults.push({
      ...u,
      checked: true,
      existingTargetConflictKeys: existingSet.size,
      conflictCount: existingSet.size,
      sourceDistinctKeys: distinctKeys.size,
      sourceDuplicateKeyRows: u.columns.length === 1 ? sourceDuplicateKeyRows : 0,
      sourceDuplicateKeyRowsNote: u.columns.length === 1 ? '源表内目标唯一键重复行数' : '复合键源内重复由目标唯一约束在事务内兜底',
    });
  }

  const pkCheck = uniqueCheckResults.find((u) => u.type === 'PRIMARY KEY') || null;
  const pkConflictCount = pkCheck && pkCheck.checked ? pkCheck.conflictCount : 0;
  const singleColSourceDupRows = uniqueCheckResults.reduce(
    (s, u) => s + (u.checked && u.sourceDuplicateKeyRows ? u.sourceDuplicateKeyRows : 0), 0
  );

  const reasons = [];
  if (unknownSourceColumns.length) reasons.push(`UNKNOWN_SOURCE_COLUMNS:${unknownSourceColumns.join(',')}`);
  if (unknownTargetColumns.length) reasons.push(`UNKNOWN_TARGET_COLUMNS:${unknownTargetColumns.join(',')}`);
  if (unknownConstantColumns.length) reasons.push(`UNKNOWN_CONSTANT_TARGET_COLUMNS:${unknownConstantColumns.join(',')}`);
  if (overlapTargetColumns.length) reasons.push(`OVERLAPPING_TARGET_AND_CONSTANT:${overlapTargetColumns.join(',')}`);
  if (unmappedRequiredColumns.length) reasons.push(`UNMAPPED_NOT_NULL_NO_DEFAULT:${unmappedRequiredColumns.join(',')}`);
  if (mappedTargets.length === 0 && Object.keys(pair.constants).length === 0) reasons.push('NO_TARGET_COLUMNS_MAPPED');

  if (pair.conflictMode === 'error') {
    if (pkConflictCount > 0) reasons.push(`PK_CONFLICT_WITH_TARGET:${pkConflictCount}`);
    for (const u of uniqueCheckResults) {
      if (u.checked && u.type === 'UNIQUE' && u.conflictCount > 0) reasons.push(`UNIQUE_CONFLICT_${u.name}:${u.conflictCount}`);
      if (u.checked && u.sourceDuplicateKeyRows > 0) reasons.push(`SOURCE_DUPLICATE_UNIQUE_KEY_${u.name}:${u.sourceDuplicateKeyRows}`);
    }
  }

  // 外键孤儿风险：基于目标表 pg_constraint FK 元数据构建真实 SQL 计数（同时对目标父表与源父表做精确行级统计）
  const fkOrphanResults = [];
  for (const fk of fks) {
    if (fk.refSchema !== 'public' && !/^[a-z_][a-z0-9_]*$/.test(fk.refSchema)) continue;
    const allLocalMapped = fk.localColumns.every((lc) => Boolean(targetToSource[lc]));
    const item = {
      constraint: fk.constraint,
      refTable: `${fk.refSchema}.${fk.refTable}`,
      localColumns: fk.localColumns,
      refColumns: fk.refColumns,
      selfReference: fk.refTable === pair.targetTable,
      checked: false,
      orphansVsTargetParent: null,
      orphansVsSourceParent: null,
      samples: [],
    };
    if (allLocalMapped && fk.refSchema === 'public') {
      const srcFkCols = fk.localColumns.map((lc) => targetToSource[lc]);
      // 源侧按外键列分组（非全空元组），得到每组行数 cnt（SQL 真实聚合）
      const srcGroups = (await fetchTuplesGrouped(srcClient, pair.sourceTable, srcFkCols, true))
        .filter((g) => g.values.every((v) => v !== null));
      const tupleVals = srcGroups.map((g) => g.values);
      const existingInTarget = await filterTuplesExistingInTable(tgtClient, fk.refTable, fk.refColumns, tupleVals);
      let missingRowsTarget = 0;
      for (const g of srcGroups) {
        if (!existingInTarget.has(keyOf(g.values))) {
          missingRowsTarget += g.count;
          if (item.samples.length < 5) item.samples.push(g.values.length === 1 ? g.values[0] : g.values);
        }
      }
      item.orphansVsTargetParent = missingRowsTarget;
      item.checked = true;

      if (await tableExists(srcClient, fk.refTable)) {
        const existingInSource = await filterTuplesExistingInTable(srcClient, fk.refTable, fk.refColumns, tupleVals);
        let missingRowsSource = 0;
        for (const g of srcGroups) {
          if (!existingInSource.has(keyOf(g.values))) missingRowsSource += g.count;
        }
        item.orphansVsSourceParent = missingRowsSource;
      }
    } else {
      item.note = fk.refSchema !== 'public' ? '非 public schema 引用仅记录元数据' : '部分 FK 列非源列映射，由目标 INSERT 约束在事务内兜底';
    }
    fkOrphanResults.push(item);
  }

  const precheckPassed = reasons.length === 0;
  let classification = 'DISABLED';
  let pairStatus = 'DISABLED';
  let reasonCode = null;
  if (!pair.enabled) {
    pairStatus = pair.businessBlockReason ? 'BLOCKED' : 'DISABLED';
    classification = 'DISABLED';
    reasonCode = pair.businessBlockReason || 'DISABLED_BY_CONFIG';
  } else if (pair.businessBlockReason) {
    pairStatus = 'BLOCKED';
    classification = 'BLOCKED';
    reasonCode = pair.businessBlockReason;
  } else if (pair.configuredStatus !== 'READY_FOR_DRY_RUN') {
    pairStatus = 'BLOCKED';
    classification = 'BLOCKED';
    reasonCode = pair.configuredStatus;
  } else if (!precheckPassed) {
    pairStatus = 'BLOCKED';
    classification = 'BLOCKED';
    reasonCode = 'PRECHECK_FAILED';
  } else {
    pairStatus = 'READY_FOR_DRY_RUN';
    classification = 'READY';
  }

  return {
    ...base,
    pairStatus,
    status: pairStatus,
    classification,
    reasonCode,
    reason: reasonCode === 'PRECHECK_FAILED'
      ? `PRECHECK_FAILED: ${reasons.join('; ')}`
      : (reasonCode || (precheckPassed ? '可执行（预检查全部通过）' : '预检查未通过')),
    wouldExecute: classification === 'READY',
    effectiveColumnMap: map,
    effectiveConstants: pair.constants,
    sourceRowCount,
    targetRowCountBefore,
    precheck: {
      passed: precheckPassed,
      reasons,
      unmappedRequiredColumns,
      unknownSourceColumns,
      unknownTargetColumns,
      unknownConstantColumns,
      overlapTargetColumns,
      pkConflictCount,
      sourceSingleColumnUniqueDuplicateRows: singleColSourceDupRows,
      uniqueConstraints: uniqueCheckResults,
      fkOrphanSummary: {
        totalOrphanRowsVsTargetParent: fkOrphanResults.reduce((s, f) => s + (f.orphansVsTargetParent || 0), 0),
        totalOrphanRowsVsSourceParent: fkOrphanResults.reduce((s, f) => s + (f.orphansVsSourceParent || 0), 0),
        checkedConstraints: fkOrphanResults.filter((f) => f.checked).length,
      },
    },
    fkOrphans: fkOrphanResults,
  };
}

async function copyPairInTransaction(tgtClient, pair, inspectInfo, runOpts) {
  const map = inspectInfo.effectiveColumnMap || {};
  const srcCols = Object.keys(map);
  const tgtMappedCols = Object.values(map);
  const constTargetCols = Object.keys(pair.constants);
  const allTargetCols = [...tgtMappedCols, ...constTargetCols];

  // 参数数上限保护（PG 上限 65535，留足余量单批不超过 10000 参数）
  const perRowParams = Math.max(1, allTargetCols.length);
  const chunkRows = Math.max(1, Math.min(pair.batchSize, Math.floor(10000 / perRowParams)));

  const tgtPkCols = getUniqueConstraintsFromInspection(inspectInfo);
  const pkSourceCols = tgtPkCols.map((tc) => sourceForTarget(map, tc));
  const orderSrcCols = tgtPkCols.length > 0 && pkSourceCols.every((c) => Boolean(c)) ? pkSourceCols : srcCols;
  const orderSql = orderSrcCols.length
    ? `ORDER BY ${orderSrcCols.map(quoteIdent).join(', ')} NULLS FIRST`
    : '';

  const selectSql = `SELECT ${srcCols.map(quoteIdent).join(', ')} FROM ${quoteQualifiedTable(pair.sourceTable)} ${orderSql} LIMIT $1 OFFSET $2`;

  const targetColSql = allTargetCols.map(quoteIdent).join(', ');
  const conflictClause = pair.conflictMode === 'skip' ? ' ON CONFLICT DO NOTHING' : '';

  let offset = 0;
  let batches = 0;
  let insertedRows = 0;
  while (offset < inspectInfo.sourceRowCount) {
    const sr = await srcClientQuery(runOpts.srcClient, selectSql, [chunkRows, offset]);
    if (sr.rows.length === 0) break;
    const params = [];
    const valuesSql = sr.rows.map((row) => {
      const ph = [];
      for (const sc of srcCols) { params.push(row[sc] === undefined ? null : row[sc]); ph.push(`$${params.length}`); }
      for (const cc of constTargetCols) { params.push(pair.constants[cc]); ph.push(`$${params.length}`); }
      return `(${ph.join(', ')})`;
    });
    const insertSql = `INSERT INTO ${quoteQualifiedTable(pair.targetTable)} (${targetColSql}) VALUES ${valuesSql.join(', ')}${conflictClause}`;
    const ir = await tgtClient.query(insertSql, params);
    insertedRows += ir.rowCount || 0;
    batches++;
    offset += sr.rows.length;
  }

  return {
    id: pair.id,
    sourceTable: pair.sourceTable,
    targetTable: pair.targetTable,
    sourceRowCount: inspectInfo.sourceRowCount,
    targetRowCountBefore: inspectInfo.targetRowCountBefore,
    insertedRows,
    skippedByConflict: pair.conflictMode === 'skip' ? inspectInfo.sourceRowCount - insertedRows : 0,
    conflictMode: pair.conflictMode,
    batches,
    mappedTargetColumns: allTargetCols,
  };
}

async function srcClientQuery(srcClient, sql, params) {
  return srcClient.query(sql, params);
}

async function verifyPair(srcClient, tgtClient, pair) {
  const [srcExists, tgtExists] = await Promise.all([
    tableExists(srcClient, pair.sourceTable),
    tableExists(tgtClient, pair.targetTable),
  ]);
  if (!srcExists || !tgtExists) {
    const mismatches = [];
    if (!srcExists) mismatches.push({ kind: 'SOURCE_TABLE_MISSING', table: pair.sourceTable });
    if (!tgtExists) mismatches.push({ kind: 'TARGET_TABLE_MISSING', table: pair.targetTable });
    return {
      id: pair.id, sourceTable: pair.sourceTable, targetTable: pair.targetTable,
      ok: false, mismatches, missingInTarget: null, extraInTarget: null, checksumMatch: false,
    };
  }

  const [srcColsMeta, tgtColsMeta] = await Promise.all([
    getColumnsMeta(srcClient, pair.sourceTable),
    getColumnsMeta(tgtClient, pair.targetTable),
  ]);
  const map = buildEffectiveMap(pair, srcColsMeta, tgtColsMeta);
  const srcPk = await getPrimaryKeyColumns(srcClient, pair.sourceTable);
  const tgtPk = await getPrimaryKeyColumns(tgtClient, pair.targetTable);
  const targetToSource = {};
  for (const [sc, tc] of Object.entries(map)) targetToSource[tc] = sc;
  const pkMapped = tgtPk.length > 0 && tgtPk.every((tc) => targetToSource[tc] !== undefined);
  const srcKeyCols = pkMapped ? tgtPk.map((tc) => targetToSource[tc]) : (srcPk.length ? srcPk : srcColsMeta.map((c) => c.column_name));

  // 源与目标投影都以「目标列名」组装，确保跨表改名后的逐字段一致性可比
  const mappedTargetCols = Object.values(map).sort(
    (a, b) => tgtColsMeta.findIndex((c) => c.column_name === a) - tgtColsMeta.findIndex((c) => c.column_name === b)
  );
  const srcSelectCols = Object.keys(map);
  const srcHash = crypto.createHash('sha256');
  const tgtHash = crypto.createHash('sha256');

  const fetchAllPages = async (client, table, selectCols, orderCols) => {
    const rows = [];
    const orderSql = orderCols.length ? `ORDER BY ${orderCols.map(quoteIdent).join(', ')} NULLS FIRST` : '';
    const selSql = selectCols.length ? selectCols.map(quoteIdent).join(', ') : '*';
    let offset = 0;
    for (;;) {
      const r = await client.query(`SELECT ${selSql} FROM ${quoteQualifiedTable(table)} ${orderSql} LIMIT $1 OFFSET $2`, [1000, offset]);
      if (r.rows.length === 0) break;
      rows.push(...r.rows);
      offset += r.rows.length;
      if (r.rows.length < 1000) break;
    }
    return rows;
  };

  const [srcRows, tgtRows] = await Promise.all([
    fetchAllPages(srcClient, pair.sourceTable, srcSelectCols, srcKeyCols),
    fetchAllPages(tgtClient, pair.targetTable, mappedTargetCols, tgtPk.length ? tgtPk : mappedTargetCols),
  ]);

  const srcKeySet = new Set();
  for (const row of srcRows) {
    const obj = {};
    for (const tc of mappedTargetCols) obj[tc] = canonicalValue(row[targetToSource[tc]]);
    srcHash.update(JSON.stringify(obj), 'utf8');
    srcHash.update('\n', 'utf8');
    if (pkMapped) srcKeySet.add(keyOf(tgtPk.map((tc) => row[targetToSource[tc]])));
  }

  const tgtKeySet = new Set();
  for (const row of tgtRows) {
    const obj = {};
    for (const tc of mappedTargetCols) obj[tc] = canonicalValue(row[tc]);
    tgtHash.update(JSON.stringify(obj), 'utf8');
    tgtHash.update('\n', 'utf8');
    if (pkMapped) tgtKeySet.add(keyOf(tgtPk.map((tc) => row[tc])));
  }

  const sourceChecksum = srcHash.digest('hex');
  const targetChecksum = tgtHash.digest('hex');
  const missingSamples = [];
  const extraSamples = [];
  let missingInTarget = null;
  let extraInTarget = null;
  if (pkMapped) {
    let m = 0;
    let e = 0;
    for (const k of srcKeySet) {
      if (!tgtKeySet.has(k)) { m++; if (missingSamples.length < 10) missingSamples.push(JSON.parse(k)); }
    }
    for (const k of tgtKeySet) {
      if (!srcKeySet.has(k)) { e++; if (extraSamples.length < 10) extraSamples.push(JSON.parse(k)); }
    }
    missingInTarget = m;
    extraInTarget = e;
  }

  const mismatches = [];
  if (srcRows.length !== tgtRows.length) {
    mismatches.push({ kind: 'ROW_COUNT_MISMATCH', source: srcRows.length, target: tgtRows.length });
  }
  if (missingInTarget !== null && missingInTarget > 0) mismatches.push({ kind: 'PK_MISSING_IN_TARGET', count: missingInTarget });
  if (extraInTarget !== null && extraInTarget > 0) mismatches.push({ kind: 'PK_EXTRA_IN_TARGET', count: extraInTarget });
  if (sourceChecksum !== targetChecksum) mismatches.push({ kind: 'CHECKSUM_MISMATCH', source: sourceChecksum, target: targetChecksum });

  return {
    id: pair.id,
    sourceTable: pair.sourceTable,
    targetTable: pair.targetTable,
    ok: mismatches.length === 0,
    sourceRowCount: srcRows.length,
    targetRowCount: tgtRows.length,
    rowCountsMatch: srcRows.length === tgtRows.length,
    pkColumns: pkMapped ? tgtPk : null,
    pkComparisonAvailable: pkMapped,
    missingInTarget,
    extraInTarget,
    missingSamples,
    extraSamples,
    sourceChecksum,
    targetChecksum,
    checksumMatch: sourceChecksum === targetChecksum,
    mappedColumnsCompared: mappedTargetCols.length,
    mismatches,
  };
}

function getUniqueConstraintsFromInspection(inspectInfo) {
  // 优先使用预检查已查询出的主键列（避免额外往返）；缺失时再查询
  const pk = (inspectInfo.precheck && inspectInfo.precheck.uniqueConstraints || [])
    .filter((u) => u.type === 'PRIMARY KEY')
    .flatMap((u) => u.columns);
  return pk;
}

function sourceForTarget(map, targetCol) {
  for (const [sc, tc] of Object.entries(map)) if (tc === targetCol) return sc;
  return undefined;
}

async function runReconcile(opts = {}, deps = {}) {
  const startedAll = Date.now();
  const mode = opts.mode || 'dry-run';
  if (!['dry-run', 'execute', 'verify'].includes(mode)) {
    throw new Error(`非法 mode: ${mode}（支持 dry-run|execute|verify）`);
  }
  const env = opts.env || process.env;
  const sourceDb = opts.sourceDb;
  const targetDb = opts.targetDb;
  const gateOpts = { allowProduction: opts.allowProduction === true, env };

  assertSafeTargetDatabase(sourceDb, gateOpts);
  assertSafeTargetDatabase(targetDb, gateOpts);
  if (sourceDb === targetDb) {
    const e = new Error('--source-db 与 --target-db 不得为同一数据库（禁止跨表自迁移/自比较）');
    e.code = 'RECONCILE_SAME_DB_FORBIDDEN';
    throw e;
  }

  const pairs = loadPairs(opts);
  const srcEnv = resolvePgEnv(env, { ...opts, host: opts.sourceHost || opts.host, database: sourceDb, ...gateOpts });
  const tgtEnv = resolvePgEnv(env, { ...opts, host: opts.targetHost || opts.host, database: targetDb, ...gateOpts });

  const Client = deps.Client || requirePg().Client;
  const makeClient = (pgEnv, appName) => new Client({
    host: pgEnv.host, port: pgEnv.port, database: pgEnv.database, user: pgEnv.user,
    ...(pgEnv.password ? { password: pgEnv.password } : {}),
    connectionTimeoutMillis: 10000,
    application_name: appName,
  });
  const srcClient = makeClient(srcEnv, 'r05-reconcile-src');
  const tgtClient = makeClient(tgtEnv, 'r05-reconcile-tgt');

  try {
    await srcClient.connect();
    await tgtClient.connect();
    await assertConnectedDatabase(srcClient, sourceDb, { env });
    await assertConnectedDatabase(tgtClient, targetDb, { env });

    if (mode === 'dry-run') {
      const results = [];
      await srcClient.query('BEGIN READ ONLY');
      await tgtClient.query('BEGIN READ ONLY');
      try {
        for (const pair of pairs) results.push(await inspectPair(srcClient, tgtClient, pair));
        await srcClient.query('ROLLBACK');
        await tgtClient.query('ROLLBACK');
      } catch (err) {
        await srcClient.query('ROLLBACK').catch(() => {});
        await tgtClient.query('ROLLBACK').catch(() => {});
        throw err;
      }
      const enabledBlocked = results.filter((r) => r.enabled && r.classification === 'BLOCKED');
      const strictBlocked = Boolean(opts.strict && enabledBlocked.length > 0);
      const exitCode = strictBlocked ? 2 : 0;
      const report = {
        ok: exitCode === 0,
        mode,
        strict: Boolean(opts.strict),
        sourceDb,
        targetDb,
        pairCount: results.length,
        enabledBlockedCount: enabledBlocked.length,
        skippedSourceAbsentCount: results.filter((r) => r.pairStatus === 'SKIPPED_SOURCE_ABSENT').length,
        allEnabledPairsReady: results.filter((r) => r.enabled).every((r) => r.classification === 'READY'),
        exitCode,
        exitCodeReason: strictBlocked ? 'STRICT_MODE_BLOCKED_ENABLED_PAIRS' : (opts.strict ? 'STRICT_NO_ENABLED_BLOCKED' : 'DRY_RUN_DIAGNOSTIC_COMPLETED'),
        mutationPerformed: false,
        pairs: results,
        durationMs: Date.now() - startedAll,
      };
      if (opts.report) writeJsonFile(opts.report, report);
      return report;
    }

    if (mode === 'execute') {
      const inspections = [];
      for (const pair of pairs) inspections.push(await inspectPair(srcClient, tgtClient, pair));

      const enabled = inspections.filter((r) => r.enabled);
      const enabledBlocked = enabled.filter((r) => r.classification === 'BLOCKED');
      const businessBlockedEnabled = enabled.filter((r) => r.businessBlockReason);
      const disabledPairs = inspections.filter((r) => !r.enabled);

      if (opts.strict && enabledBlocked.length > 0) {
        const report = {
          ok: false, mode, strict: true, sourceDb, targetDb, exitCode: 2,
          abortedBeforeTransaction: true, targetTouched: false, transactionRolledBack: false,
          reason: 'STRICT_MODE_BLOCKED_ENABLED_PAIRS（拒绝执行任何写操作）',
          enabledBlockedPairs: enabledBlocked.map((r) => ({ id: r.id, pairStatus: r.pairStatus, reasonCode: r.reasonCode, reason: r.reason })),
          pairs: inspections,
          durationMs: Date.now() - startedAll,
        };
        if (opts.report) writeJsonFile(opts.report, report);
        return report;
      }

      // 非 strict：业务/配置显式 blocked 的 enabled 条目跳过；但 enabled 且 status=READY_FOR_DRY_RUN 的就绪条目 precheck 失败必须退出 1
      const intendedReady = enabled.filter((r) => !r.businessBlockReason && r.configuredStatus === 'READY_FOR_DRY_RUN');
      const failedPrecheckReady = intendedReady.filter((r) => r.classification !== 'READY');
      if (failedPrecheckReady.length > 0) {
        const report = {
          ok: false, mode, strict: false, sourceDb, targetDb, exitCode: 1,
          abortedBeforeTransaction: true, targetTouched: false, transactionRolledBack: false,
          reason: 'ENABLED_READY_PAIR_PRECHECK_FAILED（未开启复制事务，目标行数未变）',
          precheckFailedPairs: failedPrecheckReady.map((r) => ({ id: r.id, pairStatus: r.pairStatus, reason: r.reason, unmappedRequiredColumns: r.precheck.unmappedRequiredColumns })),
          pairs: inspections,
          durationMs: Date.now() - startedAll,
        };
        if (opts.report) writeJsonFile(opts.report, report);
        return report;
      }

      const toExecute = intendedReady.filter((r) => r.classification === 'READY');
      const pairById = new Map(pairs.map((p) => [p.id, p]));
      const copied = [];
      let transactionExecuted = false;

      if (toExecute.length > 0) {
        transactionExecuted = true;
        await tgtClient.query('BEGIN');
        try {
          await tgtClient.query('SELECT pg_advisory_xact_lock($1)', [781005070]);
          for (const info of toExecute) {
            const pair = pairById.get(info.id);
            const c = await copyPairInTransaction(tgtClient, pair, info, { srcClient });
            copied.push(c);
          }
          await tgtClient.query('COMMIT');
        } catch (err) {
          await tgtClient.query('ROLLBACK').catch(() => {});
          // 回滚后重新读取各表行数，实证目标无残留
          for (const info of toExecute) {
            info.targetRowCountAfterRollback = Number((await tgtClient.query(
              `SELECT count(*)::bigint AS n FROM ${quoteQualifiedTable(info.targetTable)}`
            )).rows[0].n);
          }
          const report = {
            ok: false, mode, sourceDb, targetDb, exitCode: 1,
            transactionExecuted: true, transactionRolledBack: true, committedPairs: 0,
            errorCode: err.code || 'RECONCILE_EXEC_FAILED',
            error: redactSecrets(err.message, [srcEnv.password, tgtEnv.password]),
            rollbackTargetRowCounts: toExecute.map((i) => ({ table: i.targetTable, before: i.targetRowCountBefore, afterRollback: i.targetRowCountAfterRollback })),
            attemptedCopies: copied,
            pairs: inspections,
            durationMs: Date.now() - startedAll,
          };
          if (opts.report) writeJsonFile(opts.report, report);
          return report;
        }
      }

      // 提交后更新最终目标行数
      const finalRowCounts = {};
      for (const info of toExecute) {
        finalRowCounts[info.id] = Number((await tgtClient.query(
          `SELECT count(*)::bigint AS n FROM ${quoteQualifiedTable(info.targetTable)}`
        )).rows[0].n);
      }
      for (const c of copied) c.targetRowCountAfter = finalRowCounts[c.id];

      const report = {
        ok: true, mode, strict: Boolean(opts.strict), sourceDb, targetDb, exitCode: 0,
        transactionExecuted, transactionRolledBack: false,
        copiedPairsCount: copied.length,
        copiedRowsTotal: copied.reduce((s, c) => s + c.insertedRows, 0),
        copied,
        businessBlockedSkipped: businessBlockedEnabled.map((r) => ({ id: r.id, reasonCode: r.reasonCode, enabled: r.enabled })),
        disabledSkipped: disabledPairs.map((r) => r.id),
        pairs: inspections,
        durationMs: Date.now() - startedAll,
      };
      if (opts.report) writeJsonFile(opts.report, report);
      return report;
    }

    // verify
    const selectedPairs = opts.includeDisabled || opts.verifyAll ? pairs : pairs.filter((p) => p.enabled);
    const verifications = [];
    for (const pair of selectedPairs) verifications.push(await verifyPair(srcClient, tgtClient, pair));
    const failed = verifications.filter((v) => !v.ok);
    const allOk = failed.length === 0;
    const report = {
      ok: allOk,
      mode,
      sourceDb,
      targetDb,
      verifiedPairsCount: verifications.length,
      passedPairs: verifications.length - failed.length,
      failedPairs: failed.length,
      mismatches: verifications.flatMap((v) => (v.mismatches || []).map((m) => ({ id: v.id, sourceTable: v.sourceTable, targetTable: v.targetTable, ...m }))),
      pairs: verifications,
      exitCode: allOk ? 0 : 1,
      durationMs: Date.now() - startedAll,
    };
    if (opts.report) writeJsonFile(opts.report, report);
    return report;
  } catch (err) {
    err.message = redactSecrets(err.message, [srcEnv.password, tgtEnv.password]);
    throw err;
  } finally {
    await srcClient.end().catch(() => {});
    await tgtClient.end().catch(() => {});
  }
}

function main() {
  const a = parseCliArgs();
  return runReconcile({
    mode: a.mode || 'dry-run',
    config: a.config,
    pairs: a.pairs,
    sourceDb: a['source-db'],
    targetDb: a['target-db'],
    host: a.host || process.env.DB_HOST,
    port: a.port || process.env.DB_PORT,
    user: a.user || process.env.DB_USER,
    conflictMode: a['conflict-mode'] || 'error',
    batchSize: a['batch-size'],
    strict: Boolean(a.strict),
    includeDisabled: Boolean(a['include-disabled']),
    report: a.report,
    allowProduction: Boolean(a['allow-production']),
  }).then(
    (r) => { console.log(JSON.stringify(r, null, 2)); process.exitCode = r.exitCode || 0; },
    (err) => {
      console.log(JSON.stringify({
        ok: false,
        code: err.code || 'ERROR',
        error: redactSecrets(err.message || String(err), [process.env.DB_PASSWORD, process.env.PGPASSWORD]),
      }, null, 2));
      process.exitCode = 1;
    }
  );
}

if (require.main === module) main();

module.exports = { runReconcile, normalizePair, inspectPair, verifyPair };
