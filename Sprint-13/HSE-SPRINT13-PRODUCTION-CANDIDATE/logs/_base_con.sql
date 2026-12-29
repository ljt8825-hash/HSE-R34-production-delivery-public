SELECT relname AS tbl, conname, contype, pg_get_constraintdef(c.oid) AS def
FROM pg_constraint c JOIN pg_class rel ON rel.oid=c.conrelid JOIN pg_namespace n ON n.oid=rel.relnamespace
WHERE n.nspname='public' AND relname IN ('hse_assessment_category_limit','hse_assessment_score','menus','employee')
ORDER BY relname, conname;
