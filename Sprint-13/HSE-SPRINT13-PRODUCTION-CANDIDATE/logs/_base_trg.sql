SELECT rel.relname, tg.tgname, pg_get_triggerdef(tg.oid)
FROM pg_trigger tg JOIN pg_class rel ON rel.oid=tg.tgrelid JOIN pg_namespace n ON n.oid=rel.relnamespace
WHERE n.nspname='public' AND NOT tg.tgisinternal
ORDER BY rel.relname, tg.tgname;
