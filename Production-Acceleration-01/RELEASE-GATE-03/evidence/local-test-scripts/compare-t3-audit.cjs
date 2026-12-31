const fs=require('fs');
const oldPath='F:/hse-production-acceleration-01/worktrees/candidate/server/db/audit/t3-schema-compat-audit.json';
const newPath='F:/hse-local-test/tmp/rg03-t3-audit-final-candidate.json';
const oldJ=JSON.parse(fs.readFileSync(oldPath,'utf8'));
const newJ=JSON.parse(fs.readFileSync(newPath,'utf8'));
const summary={old:oldJ.summary,new:newJ.summary,oldScope:oldJ.auditScope,newScope:newJ.auditScope};
const occKey=o=>`${o.file||o.sourceFile||''}::${o.table||''}::${o.kind||o.type||''}::${o.line||''}::${o.snippet||o.text||''}`;
const oldMap=new Map(); for(const o of oldJ.occurrences||[]) oldMap.set(JSON.stringify(o),o);
const newMap=new Map(); for(const o of newJ.occurrences||[]) newMap.set(JSON.stringify(o),o);
const added=[]; const removed=[]; for(const [k,o] of newMap) if(!oldMap.has(k)) added.push(o); for(const [k,o] of oldMap) if(!newMap.has(k)) removed.push(o);
const byFile={}; for(const o of added){const f=o.file||o.sourceFile||'(unknown)'; byFile[f]=(byFile[f]||0)+1;}
const removedByFile={}; for(const o of removed){const f=o.file||o.sourceFile||'(unknown)'; removedByFile[f]=(removedByFile[f]||0)+1;}
const out={summary, addedCount:added.length, removedCount:removed.length, addedByFile:byFile, removedByFile, sampleAdded:added.slice(0,10), sampleRemoved:removed.slice(0,5), oldKeyFindings:oldJ.keyFindings, newKeyFindings:newJ.keyFindings, oldMigrationGuarantees:oldJ.migrationGuarantees, newMigrationGuarantees:newJ.migrationGuarantees};
fs.writeFileSync('F:/hse-local-test/logs/release-gate-03/t3-audit-snapshot-diff.json', JSON.stringify(out,null,2));
console.log(JSON.stringify({old:oldJ.summary,new:newJ.summary,addedCount:added.length,removedCount:removed.length,addedByFile:byFile,removedByFile},null,2));
console.log('sampleAddedKeys', added.slice(0,2));
console.log('oldMigrationGuarantees', JSON.stringify(oldJ.migrationGuarantees));
console.log('newMigrationGuarantees', JSON.stringify(newJ.migrationGuarantees));
