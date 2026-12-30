INSERT INTO public.employee (employee_code, name, department) VALUES ('LOCAL-EMP-001','本地测试员工','本地测试部') RETURNING id;
INSERT INTO public.training_activity_records (record_no,batch_no,activity_kind,training_category,state_code,submitter_employee_id,submitter_dept,town,month,client_request_id,remark,version,sync_revision,record_status,review_status)
 SELECT 'LCL2026123000001','BLOCAL001','daily_training','安全培训','uploaded',id,'本地测试部','本地测试镇','2026-12','local-test-req-001','本地合成测试数据',1,1,'active','pending' FROM public.employee WHERE employee_code='LOCAL-EMP-001' RETURNING id,biz_uuid;
INSERT INTO public.pg_sync_outbox (aggregate_type,aggregate_id,sync_revision,event_type,payload,status,attempts)
 SELECT 'activity',id,1,'upsert','{"localTest":true}'::jsonb,'pending',0 FROM public.training_activity_records WHERE record_no='LCL2026123000001' RETURNING id,status;
