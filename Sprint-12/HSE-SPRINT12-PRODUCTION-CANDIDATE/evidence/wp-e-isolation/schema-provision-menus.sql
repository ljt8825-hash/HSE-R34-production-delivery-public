-- 隔离库补齐 menus.is_deleted（WP-B 迁移保证列；对齐 verify-after-apply 清单）
ALTER TABLE menus ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false;
SELECT column_name FROM information_schema.columns WHERE table_name='menus' AND column_name='is_deleted';
