#!/usr/bin/env python3
"""HSE-R34 WP-B: static Compose interpolation/YAML parse with TEST_ONLY variables only.
Never connects to Docker/PostgreSQL or starts containers.
"""
import json, re, sys, os
from pathlib import Path
import yaml

ROOT = Path(sys.argv[1])
OUT = Path(sys.argv[2])
FILES = [
    "docker-compose.yml",
    "docker-compose.vben.yml",
    "docker-compose.production.yml",
    "deploy/docker-compose.production.yml",
]
TEST_ENV = {
    "POSTGRES_PASSWORD": "TEST_ONLY_POSTGRES_PASSWORD_R34_1234567890",
    "DB_PASSWORD": "TEST_ONLY_DB_PASSWORD_R34_1234567890",
    "JWT_SECRET": "TEST_ONLY_JWT_SECRET_R34_1234567890",
    "JWT_REFRESH_SECRET": "TEST_ONLY_JWT_REFRESH_SECRET_R34_1234567890",
    "POSTGRES_USER": "hse_r34_test_user",
    "DB_USER": "hse_r34_test_user",
    "DB_NAME": "hse_r34_isolated_test",
    "DB_HOST": "127.0.0.1",
    "DB_PORT": "55432",
}
CRED_KEYS = ("POSTGRES_PASSWORD", "DB_PASSWORD", "JWT_SECRET", "JWT_REFRESH_SECRET", "PGPASSWORD")
VAR_RE = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)(?:(:?[-?])([^}]*))?\}")

def interpolate(text, env):
    missing = []
    def repl(m):
        name, op, arg = m.group(1), m.group(2), m.group(3)
        if name in env and env[name] != "":
            return env[name]
        if op == ":-":
            return arg
        if op == ":?":
            missing.append({"variable": name, "message": arg})
            return "@@MISSING_REQUIRED@@"
        if op == "?":
            missing.append({"variable": name, "message": arg})
            return "@@MISSING_REQUIRED@@"
        return m.group(0)
    out = VAR_RE.sub(repl, text)
    return out, missing

def extract_creds(doc):
    result = []
    services = doc.get("services") if isinstance(doc, dict) else None
    if not isinstance(services, dict):
        return result
    for svc_name, svc in services.items():
        if not isinstance(svc, dict):
            continue
        env = svc.get("environment")
        pairs = []
        if isinstance(env, dict):
            pairs = [(str(k), str(v)) for k, v in env.items()]
        elif isinstance(env, list):
            for item in env:
                s = str(item)
                if "=" in s:
                    k, v = s.split("=", 1)
                    pairs.append((k, v))
        for k, v in pairs:
            if any(ck in k for ck in CRED_KEYS):
                result.append({
                    "service": svc_name,
                    "key": k,
                    "resolved_test_only": v.startswith("TEST_ONLY_") or v == "hse_r34_test_user",
                    "resolved_value_masked": "***" if v else "<empty>",
                })
        # env_file alone does not satisfy external credential injection; record it.
    return result

report = {"generatedAt": __import__("datetime").datetime.now().astimezone().isoformat(), "scope": "static interpolation + PyYAML parse only; no Docker/PostgreSQL connection", "files": [], "overallPass": True}
for rel in FILES:
    p = ROOT / rel
    item = {"file": rel, "exists": p.exists()}
    if not p.exists():
        item["status"] = "FAIL"
        report["overallPass"] = False
        report["files"].append(item)
        continue
    raw = p.read_text(encoding="utf-8")
    used = []
    for m in VAR_RE.finditer(raw):
        name, op, arg = m.group(1), m.group(2), m.group(3)
        used.append({"variable": name, "operator": op or "${VAR}", "required": op in (":?", "?")})
    unique_used = []
    seen = set()
    for u in used:
        key = (u["variable"], u["operator"])
        if key not in seen:
            seen.add(key)
            unique_used.append(u)
    required_vars = sorted({u["variable"] for u in used if u["required"]})
    credential_required = sorted([v for v in required_vars if any(ck in v for ck in CRED_KEYS)])
    # fail-closed simulation: remove each credential variable from test env, interpolation must record a missing required var
    fail_closed = {}
    for v in credential_required:
        env = dict(TEST_ENV)
        env.pop(v, None)
        _, miss = interpolate(raw, env)
        fail_closed[v] = any(mm["variable"] == v for mm in miss)
    interp, missing_with_test_env = interpolate(raw, TEST_ENV)
    parse_ok = False
    parse_error = None
    creds = []
    services_count = 0
    try:
        if "@@MISSING_REQUIRED@@" in interp:
            raise ValueError("unresolved required variable: " + str(missing_with_test_env))
        doc = yaml.safe_load(interp)
        parse_ok = True
        services_count = len(doc.get("services", {})) if isinstance(doc, dict) else 0
        creds = extract_creds(doc)
    except Exception as e:
        parse_error = str(e)
    literal_weak = any(re.search(r"\b(CHANGE_ME|REDACTED|postgres)\b", raw) and ("PASSWORD" in raw) for _ in [0]) if False else False
    # Check credential lines for literal weak/default values (not interpolation).
    weak_lines = []
    for i, line in enumerate(raw.splitlines(), 1):
        if any(ck in line for ck in CRED_KEYS) and ":" in line:
            val = line.split(":", 1)[1].strip().strip('"\'')
            if val and "${" not in val and (val in ("postgres", "password", "123456", "CHANGE_ME") or not val):
                weak_lines.append({"line": i, "reason": "literal or weak credential value without external interpolation"})
    all_cred_test = all(c["resolved_test_only"] for c in creds) if creds else False
    status = "PASS" if (parse_ok and parse_error is None and all(fail_closed.values()) and all_cred_test and not weak_lines) else "FAIL"
    if status != "PASS":
        report["overallPass"] = False
    item.update({
        "status": status,
        "referenced_vars": unique_used,
        "required_vars": required_vars,
        "credential_required_vars": credential_required,
        "fail_closed_when_missing": fail_closed,
        "yaml_parse_ok": parse_ok,
        "parse_error": parse_error,
        "services_count": services_count,
        "credentials": creds,
        "all_credentials_resolved_test_only": all_cred_test,
        "literal_weak_credential_lines": weak_lines,
    })
    report["files"].append(item)
OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({"overallPass": report["overallPass"], "results": [{"file": x["file"], "status": x.get("status"), "services": x.get("services_count"), "yaml_parse_ok": x.get("yaml_parse_ok"), "fail_closed": x.get("fail_closed_when_missing"), "cred_count": len(x.get("credentials", []))} for x in report["files"]]}, ensure_ascii=False, indent=2))
sys.exit(0 if report["overallPass"] else 1)