select id,description,status,reporter_id,handler_id from accidents where description='FIX03-E2E事故-1798548578027';
select id,accident_id,investigator,investigate_date,findings,conclusion,is_deleted from accident_investigations where accident_id=(select id from accidents where description='FIX03-E2E事故-1798548578027');
select id,module,action,target_id,description from sys_operation_log where module like '%accident%' or description like '%事故%' order by id desc limit 5;
select id,module,action,record_id from audit_record where module like '%accident%' order by id desc limit 5;