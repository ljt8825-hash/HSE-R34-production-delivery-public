const fs=require('fs'), path=require('path');
const root='F:/hse-preproduction-fix07/worktrees/security-fix02';
const files=process.argv.slice(2);
for(const f of files){
  const p=path.join(root,'server',f);
  if(!fs.existsSync(p)){ console.log(`MISSING ${f}`); continue; }
  const t=fs.readFileSync(p,'utf8');
  const tables=new Set();
  for(const m of t.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE|TABLE(?:\s+IF\s+NOT\s+EXISTS)?)\s+(?:public\.)?([a-z_][a-z0-9_]*)/gi)){
    const x=m[1].toLowerCase();
    if(['select','where','set','values','lateral','only','current_database','information_schema','pg_catalog','jsonb','unnest','generate_series'].includes(x)) continue;
    if(/^(the|this|a|an|and|or|to|of|as|on|by|for|with|from|where|when|then|else|end|case|not|is|null|true|false|if|exists|table)$/.test(x)) continue;
    tables.add(x);
  }
  const outbox=[...t.matchAll(/enqueueOutbox(?:NextRevision)?\s*\(|\b(?:AGGREGATE_TYPES\.)([A-Z_]+)/g)].length;
  const tx=(t.match(/withPgTransaction|BEGIN\b|getClient|pool\.connect/g)||[]).length;
  const audit=(t.match(/sys_operation_log|hazard_versions|_versions|audit/i)||[]).length;
  console.log(JSON.stringify({file:f,bytes:t.length,tables:[...tables].sort(),outbox,tx,audit}));
}
