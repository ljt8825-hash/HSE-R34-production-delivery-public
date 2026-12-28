#!/usr/bin/env node
/**
 * HSE CI audit gate.
 *
 * Usage: node scripts/ci/audit-gate.mjs --raw-exit <code> <audit-json-file>
 *
 * Exit codes:
 *   0 = audit executed, JSON valid, no Critical/High vulnerability
 *   1 = audit executed and found Critical/High vulnerability (blocking)
 *   2 = audit command failed (network/config), JSON missing/invalid, or
 *       raw exit code inconsistent with parsed report (blocking, never "clean")
 */
import fs from 'node:fs';
import process from 'node:process';

function parseArgs(argv) {
  let rawExit = 0;
  let file = '';
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--raw-exit') {
      rawExit = Number(argv[i + 1]);
      i += 1;
    } else if (!file) {
      file = arg;
    }
  }
  return { rawExit, file };
}

function countsFromReport(report) {
  const counts = { critical: 0, high: 0, moderate: 0, low: 0, recognized: false };
  const add = (sev) => {
    const s = String(sev || '').toLowerCase();
    if (s === 'critical') counts.critical += 1;
    if (s === 'high') counts.high += 1;
    if (s === 'moderate' || s === 'medium') counts.moderate += 1;
    if (s === 'low') counts.low += 1;
  };

  if (report && typeof report === 'object' && !Array.isArray(report)) {
    if (report.vulnerabilities && typeof report.vulnerabilities === 'object') {
      counts.recognized = true;
      for (const item of Object.values(report.vulnerabilities)) {
        add(item && typeof item === 'object' ? item.severity : item);
      }
    }
    if (report.metadata && typeof report.metadata === 'object' && report.metadata.vulnerabilities && typeof report.metadata.vulnerabilities === 'object') {
      const v = report.metadata.vulnerabilities;
      counts.critical = Math.max(counts.critical, Number(v.critical || 0));
      counts.high = Math.max(counts.high, Number(v.high || 0));
      counts.moderate = Math.max(counts.moderate, Number(v.moderate || v.medium || 0));
      counts.low = Math.max(counts.low, Number(v.low || 0));
      counts.recognized = true;
    }
    if (report.advisories && typeof report.advisories === 'object') {
      counts.recognized = true;
      for (const item of Object.values(report.advisories)) {
        add(item && typeof item === 'object' ? item.severity : null);
      }
    }
  }
  return counts;
}

const { rawExit, file } = parseArgs(process.argv.slice(2));
if (!file || !Number.isInteger(rawExit)) {
  console.error('AUDIT_GATE_ERROR: usage: audit-gate.mjs --raw-exit <code> <audit-json-file>');
  process.exit(2);
}
if (rawExit > 1) {
  console.error(`AUDIT_GATE_ERROR: audit command execution failed with exit ${rawExit}`);
  process.exit(2);
}

let report;
try {
  report = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (error) {
  console.error(`AUDIT_GATE_ERROR: audit JSON missing or invalid (${error.message})`);
  process.exit(2);
}

const counts = countsFromReport(report);
if (!counts.recognized) {
  console.error('AUDIT_GATE_ERROR: audit JSON does not contain a recognized vulnerabilities/advisories structure');
  process.exit(2);
}
console.log(`AUDIT_COUNTS critical=${counts.critical} high=${counts.high} moderate=${counts.moderate} low=${counts.low}`);

if (counts.critical > 0 || counts.high > 0) {
  console.error('::error::CRITICAL/HIGH vulnerabilities detected by audit gate');
  process.exit(1);
}
if (rawExit !== 0) {
  console.error(`AUDIT_GATE_ERROR: audit exited ${rawExit} but no Critical/High vulnerability was parsed`);
  process.exit(2);
}
console.log('OK: no Critical/High vulnerabilities');
process.exit(0);