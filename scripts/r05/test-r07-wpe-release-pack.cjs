#!/usr/bin/env node
'use strict';

/**
 * HSE-R07 WP-E：生产发布包模板与最小权限脚本静态校验（只读，不部署、不连接数据库/网络）。
 *
 * 校验对象：
 *   - deploy/production-r07/env.production.template
 *   - deploy/production-r07/nginx.hse.r07.conf.example
 *   - deploy/production-r07/apply-r07-db-roles.sql 与 deploy/db-roles/r05_least_privilege.sql
 * 校验目标：
 *   1. R07 环境模板覆盖 R05 模板全部有效变量，且 fail-closed 默认值与生产边界正确（不写真实密钥/真实域名）；
 *   2. Nginx 模板具备 TLS/安全头/SPA 回退/前端配置 no-store/API 与附件受保护反代/健康检查；
 *   3. 最小权限脚本在迁移后可幂等重跑并自动覆盖 R04/061 新表与序列，审计/账本/黑名单保持 append-only，
 *      默认无 DELETE、无 superuser/login 交接风险。
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const EVIDENCE_DIR = process.env.R07_WPE_EVIDENCE_DIR || 'D:\\hse-r07-deliverables\\evidence';
if (/^g:/i.test(path.resolve(EVIDENCE_DIR))) throw new Error('安全门禁：证据目录不得写入 G 盘');
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
const RESULT_JSON = path.join(EVIDENCE_DIR, 'wpe-release-pack-test-result.json');

const ENV_TPL = path.join(ROOT, 'deploy/production-r07/env.production.template');
const NGINX_TPL = path.join(ROOT, 'deploy/production-r07/nginx.hse.r07.conf.example');
const APPLY_SQL = path.join(ROOT, 'deploy/production-r07/apply-r07-db-roles.sql');
const ROLES_SQL = path.join(ROOT, 'deploy/db-roles/r05_least_privilege.sql');
const R05_ENV = path.join(ROOT, 'deploy/config/production.env.example');

const results = [];
const startedAt = new Date().toISOString();
const startedMs = Date.now();

function check(id, name, ok, detail) {
  results.push({ id, name, pass: Boolean(ok), detail: detail === undefined ? null : detail });
  console.log(`${ok ? '[PASS]' : '[FAIL]'} ${id} ${name}${ok ? '' : ' :: ' + JSON.stringify(detail).slice(0, 700)}`);
}
function read(p) { return fs.readFileSync(p, 'utf8'); }
function parseEnv(text) {
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*#/.test(line) || /^\s*$/.test(line)) continue;
    const m = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/);
    if (m) map.set(m[1], m[2].trim());
  }
  return map;
}

function main() {
  try {
    for (const p of [ENV_TPL, NGINX_TPL, APPLY_SQL, ROLES_SQL, R05_ENV]) {
      if (!fs.existsSync(p)) throw new Error('缺少发布包文件: ' + p);
    }
    const envTplText = read(ENV_TPL);
    const envMap = parseEnv(envTplText);
    const r05Map = parseEnv(read(R05_ENV));

    // ---------- 1. 环境变量模板 ----------
    const missingFromR05 = [...r05Map.keys()].filter((k) => !envMap.has(k));
    check('ENV-01', 'R07 环境模板覆盖 R05 模板全部有效变量（含 R04/061 与写开关）', missingFromR05.length === 0 && envMap.size >= r05Map.size,
      { r05Count: r05Map.size, r07Count: envMap.size, missingFromR05 });

    const expectedDefaults = {
      NODE_ENV: 'production',
      PORT: '5876',
      DB_USER: 'hse_app_runtime',
      DB_DISABLE_MEMORY_FALLBACK: 'true',
      DB_ALLOW_TRUST_AUTH: 'false',
      CORS_ALLOW_ALL: 'false',
      HSE_ENFORCE_HTTPS: 'true',
      R04_ORG_MAPPING_TABLE: '',
      R04_TOWNSHIP_CROSSWALK_TABLE: '',
      HAZARD_MASTER_TABLE: '',
      HSE_WRITE_PATROL_ENABLED: 'false',
      HSE_HAZARD_WRITE_ENABLED: 'false',
      HSE_WRITE_THREE_VIOLATION_ENABLED: 'false',
      HSE_WRITE_TRAINING_REVIEW_ENABLED: 'false',
      FEISHU_SYNC_ENABLED: 'false',
      HSE_PROXY_ENABLED: 'false',
      HSE_PROXY_FALLBACK_TO_FEISHU: 'false',
    };
    const defaultMismatches = Object.entries(expectedDefaults).filter(([k, v]) => (envMap.get(k) || '') !== v);
    check('ENV-02', '默认值全部 fail-closed（写开关/隐患主表/权威映射为空/飞书关闭/DB 禁内存降级/HTTPS 强制）',
      defaultMismatches.length === 0, { mismatches: defaultMismatches });

    const secretKeys = ['DB_PASSWORD', 'JWT_SECRET', 'JWT_REFRESH_SECRET', 'COS_SECRET_ID', 'COS_SECRET_KEY', 'DB_NAME', 'CONFIRM_PROD_DB_NAME', 'CORS_ORIGINS'];
    const placeholderFailures = secretKeys.filter((k) => !/CHANGE_ME/.test(envMap.get(k) || ''));
    check('ENV-03', '敏感/环境相关变量全部为 CHANGE_ME 占位符（不写真实密钥/真实域名/真实库名）',
      placeholderFailures.length === 0 && envMap.get('JWT_SECRET') !== envMap.get('JWT_REFRESH_SECRET'),
      { placeholderFailures, jwtDistinct: envMap.get('JWT_SECRET') !== envMap.get('JWT_REFRESH_SECRET') });

    const realSecretPatterns = [
      /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /AKID[A-Za-z0-9]{10,}/, /sk-[A-Za-z0-9]{16,}/,
      /https:\/\/(?!CHANGE_ME)[a-z0-9.-]+\.(?:com|cn)\b/i, /\b[0-9a-f]{40,}\b/i,
    ];
    const realSecretHits = realSecretPatterns.filter((re) => re.test(envTplText)).map((re) => re.source);
    check('ENV-04', '模板整体不含真实私钥/COS 密钥/真实域名/长随机密钥字面量',
      realSecretHits.length === 0, { hits: realSecretHits });

    check('ENV-05', '附件方案同时给出 COS 私有桶占位与 local 持久目录备选，且 JWT 保管/生成要求写入注释',
      envMap.get('ATTACHMENT_STORAGE_DRIVER') === 'cos' &&
      /ATTACHMENT_LOCAL_DIR=CHANGE_ME/.test(envTplText) &&
      /openssl rand -base64 48/.test(envTplText) && /保管要求/.test(envTplText) &&
      /严禁提交 Git/.test(envTplText),
      { driver: envMap.get('ATTACHMENT_STORAGE_DRIVER'), hasLocalOption: /ATTACHMENT_LOCAL_DIR=CHANGE_ME/.test(envTplText) });

    // ---------- 2. Nginx 模板 ----------
    const nginx = read(NGINX_TPL);
    const nginxChecks = {
      tls443: /listen\s+443\s+ssl\s*;/.test(nginx),
      tlsVersions: /ssl_protocols\s+TLSv1\.2\s+TLSv1\.3\s*;/.test(nginx),
      hsts: /Strict-Transport-Security/.test(nginx),
      placeholderDomain: /server_name\s+CHANGE_ME_APPROVED_DOMAIN\.example\.com\s*;/.test(nginx) && /CHANGE_ME_DOMAIN\.crt/.test(nginx),
      spaFallback: /try_files\s+\$uri\s+\$uri\/\s+\/index\.html\s*;/.test(nginx),
      appConfigNoStore: /location\s*=\s*\/_app\.config\.js/.test(nginx) && /Cache-Control\s+"no-store"/.test(nginx),
      apiProxy: /location\s+\/api\/\s*\{[\s\S]*?proxy_pass\s+http:\/\/127\.0\.0\.1:5876\s*;/.test(nginx),
      uploadsProtected: /location\s+\/uploads\/\s*\{[\s\S]*?proxy_pass\s+http:\/\/127\.0\.0\.1:5876\s*;/.test(nginx),
      healthz: /location\s*=\s*\/healthz/.test(nginx),
      bodyLimit: /client_max_body_size\s+10m\s*;/.test(nginx),
      noWildcardCors: !/Access-Control-Allow-Origin\s+["']?\*/.test(nginx),
      noActiveHseApi: !/^\s*location\s+\/hse-api\//m.test(nginx),
      noRealDomain: !/njbkxxhpt\.cn/.test(nginx) && !/hse\.example\.com/.test(nginx),
      noSslInlineSecrets: !/-----BEGIN/.test(nginx),
    };
    const nginxFailed = Object.entries(nginxChecks).filter(([, v]) => !v).map(([k]) => k);
    check('NGINX-01', 'Nginx 模板满足 TLS/HSTS/SPA 回退/_app.config.js no-store/API 与受保护附件反代/健康检查/占位域名',
      nginxFailed.length === 0, { failures: nginxFailed });

    // ---------- 3. 最小权限角色脚本 ----------
    const applySql = read(APPLY_SQL);
    const rolesSql = read(ROLES_SQL);
    check('ROLE-01', 'apply-r07-db-roles.sql 以 psql 包装重跑 r05_least_privilege.sql，固定前缀 hse_ 与空删除白名单，ON_ERROR_STOP',
      /\\set ON_ERROR_STOP on/.test(applySql) &&
      /SET r05\.role_prefix = 'hse_'/.test(applySql) &&
      /SET r05\.allow_delete_tables = ''/.test(applySql) &&
      /\\ir \.\.\/db-roles\/r05_least_privilege\.sql/.test(applySql) &&
      fs.existsSync(path.join(path.dirname(APPLY_SQL), '../db-roles/r05_least_privilege.sql')),
      { hasIr: /\\ir \.\.\/db-roles\/r05_least_privilege\.sql/.test(applySql) });

    const roleChecks = {
      loopsAllTables: /FOR v_tbl IN SELECT tablename FROM pg_tables WHERE schemaname = 'public'/.test(rolesSql),
      loopsAllSequences: /FOR v_seq IN SELECT sequencename FROM pg_sequences WHERE schemaname = 'public'/.test(rolesSql),
      ledgerSelectOnly: /IF v_tbl\.tablename = 'schema_migrations' THEN\s+privs := 'SELECT';/.test(rolesSql),
      auditAppendOnly: ['r04_hazard_transition_audit', 'r04_biz_review_audit', 'r05_biz_review_audit', 'r05_migration_run_log', 'token_blacklist']
        .every((t) => rolesSql.includes(`'${t}'`)) && /privs := 'SELECT, INSERT';/.test(rolesSql),
      noDefaultDelete: /privs := 'SELECT, INSERT, UPDATE';/.test(rolesSql) && /delete_tables/.test(rolesSql),
      blocksDeleteOnAudit: /禁止给审计\/账本\/令牌黑名单表 % 配置运行 DELETE 白名单/.test(rolesSql),
      defaultRolePrefix: /coalesce\(nullif\(current_setting\('r05\.role_prefix', true\), ''\), 'r05_hse_'\)/.test(rolesSql),
      refusesLoginSuperuser: /rolcanlogin OR rolsuper OR rolcreaterole/.test(rolesSql) && /拒绝接管修改/.test(rolesSql),
      noPasswords: !/PASSWORD\s+'[^']+'/i.test(rolesSql) && !/password\s+CHANGE_ME/i.test(rolesSql),
    };
    const roleFailed = Object.entries(roleChecks).filter(([, v]) => !v).map(([k]) => k);
    check('ROLE-02', '最小权限矩阵遍历全部表/序列（自动覆盖 R04 基线四表与 061 新表），审计/账本/黑名单 append-only、默认无 DELETE、拒绝接管 LOGIN/SUPERUSER',
      roleFailed.length === 0, { failures: roleFailed });

    const passed = results.filter((r) => r.pass).length;
    const failed = results.length - passed;
    const summary = {
      ok: failed === 0,
      suite: 'test-r07-wpe-release-pack',
      branch: 'chore/r07-wpe-release-pack',
      passed, total: results.length, failed,
      startedAt, finishedAt: new Date().toISOString(), durationMs: Date.now() - startedMs,
      files: {
        envTemplate: path.relative(ROOT, ENV_TPL).replace(/\\/g, '/'),
        nginxTemplate: path.relative(ROOT, NGINX_TPL).replace(/\\/g, '/'),
        applySql: path.relative(ROOT, APPLY_SQL).replace(/\\/g, '/'),
        rolesSql: path.relative(ROOT, ROLES_SQL).replace(/\\/g, '/'),
      },
      results,
    };
    fs.writeFileSync(RESULT_JSON, JSON.stringify(summary, null, 2) + '\n', 'utf8');
    console.log(`\nSummary: ${passed}/${results.length} passed, ok=${summary.ok}, resultJson=${RESULT_JSON}`);
    process.exitCode = summary.ok ? 0 : 1;
  } catch (err) {
    const out = { ok: false, suite: 'test-r07-wpe-release-pack', error: String(err && err.stack ? err.stack : err), startedAt, results };
    fs.writeFileSync(RESULT_JSON, JSON.stringify(out, null, 2) + '\n', 'utf8');
    console.error('FATAL:', err && err.stack ? err.stack : err);
    process.exitCode = 2;
  }
}

main();
