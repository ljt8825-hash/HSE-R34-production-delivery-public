SELECT table_name, column_name, data_type, udt_name, character_maximum_length, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema='public'
  AND table_name IN ('hse_assessment_category_limit','hse_assessment_score','menus','employee')
ORDER BY table_name, ordinal_position;
