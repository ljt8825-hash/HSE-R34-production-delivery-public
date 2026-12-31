-- HSE-LOCAL-TEST-ENVIRONMENT-04 / Task B
-- 历史 sys_operation_log.detail TEXT -> JSONB 转换边界夹具（本机隔离 test_* 库，合成数据）
-- 覆盖：普通文本、合法 JSON 对象、合法 JSON 数组、以 { 开头的非法文本、以 [ 开头的非法文本、
--       空字符串、NULL、纯空白、仅 {、仅 [、带首尾空白的合法 JSON。

BEGIN;

DROP TABLE IF EXISTS public.sys_operation_log;

CREATE TABLE public.sys_operation_log (
  id           BIGSERIAL    PRIMARY KEY,
  module       VARCHAR(32)  NOT NULL,
  action       VARCHAR(32)  NOT NULL,
  target_id    BIGINT,
  target_type  VARCHAR(32),
  operator     VARCHAR(32),
  ip           VARCHAR(64),
  detail       TEXT,
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO public.sys_operation_log (id, module, action, target_id, target_type, operator, ip, detail, created_at) VALUES
  (98001, 'audit', 'log', 98001, 'jsonb_boundary', 'legacy_op', '10.0.0.1', '普通历史文本：新增隐患并完成整改', TIMESTAMP '2025-01-01 08:00:00'),
  (98002, 'audit', 'log', 98002, 'jsonb_boundary', 'legacy_op', '10.0.0.2', '{"oldField":"保留JSON","nested":{"ok":true},"n":12}', TIMESTAMP '2025-01-02 09:00:00'),
  (98003, 'audit', 'log', 98003, 'jsonb_boundary', 'legacy_op', '10.0.0.3', '[{"id":1,"msg":"合法数组"},{"id":2,"msg":"保留"}]', TIMESTAMP '2025-01-03 10:00:00'),
  (98004, 'audit', 'log', 98004, 'jsonb_boundary', 'legacy_op', '10.0.0.4', '{不是合法JSON: 用户填写内容 含中文与冒号', TIMESTAMP '2025-01-04 11:00:00'),
  (98005, 'audit', 'log', 98005, 'jsonb_boundary', 'legacy_op', '10.0.0.5', '[2026-12-31 普通记录未闭合 开头为左方括号', TIMESTAMP '2025-01-05 12:00:00'),
  (98006, 'audit', 'log', 98006, 'jsonb_boundary', 'legacy_op', '10.0.0.6', '', TIMESTAMP '2025-01-06 13:00:00'),
  (98007, 'audit', 'log', 98007, 'jsonb_boundary', 'legacy_op', '10.0.0.7', NULL, TIMESTAMP '2025-01-07 14:00:00'),
  (98008, 'audit', 'log', 98008, 'jsonb_boundary', 'legacy_op', '10.0.0.8', '   ', TIMESTAMP '2025-01-08 15:00:00'),
  (98009, 'audit', 'log', 98009, 'jsonb_boundary', 'legacy_op', '10.0.0.9', '{', TIMESTAMP '2025-01-09 16:00:00'),
  (98010, 'audit', 'log', 98010, 'jsonb_boundary', 'legacy_op', '10.0.0.10', '[', TIMESTAMP '2025-01-10 17:00:00'),
  (98011, 'audit', 'log', 98011, 'jsonb_boundary', 'legacy_op', '10.0.0.11', '   {"trimmed":true}   ', TIMESTAMP '2025-01-11 18:00:00'),
  (98012, 'audit', 'log', 98012, 'jsonb_boundary', 'legacy_op', '10.0.0.12', '{bad json "quote":"unclosed}', TIMESTAMP '2025-01-12 19:00:00');

SELECT setval(pg_get_serial_sequence('public.sys_operation_log', 'id'), GREATEST((SELECT MAX(id) FROM public.sys_operation_log), 1), true);

COMMIT;
