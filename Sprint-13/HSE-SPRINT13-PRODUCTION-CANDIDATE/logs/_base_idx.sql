SELECT rel.relname AS tbl, idx.relname AS idx, ix.indisunique, ix.indisprimary, pg_get_indexdef(ix.indexrelid) AS def
FROM pg_index ix JOIN pg_class rel ON rel.oid=ix.indrelid JOIN pg_namespace n ON n.oid=rel.relnamespace
JOIN pg_class idx ON idx.oid=ix.indexrelid
WHERE n.nspname='public' AND rel.relname IN ('hse_assessment_category_limit','hse_assessment_score','menus','employee')
ORDER BY rel.relname, idx.relname;
