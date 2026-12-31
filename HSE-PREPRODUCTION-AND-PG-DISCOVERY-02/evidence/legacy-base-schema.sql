--
-- PostgreSQL database dump
--

\restrict 1GoHO677RQelYQyir6xKZkadAwbwXtVXwPitznf9pd3PFdk3FekoxonTbZW75N5

-- Dumped from database version 17.10
-- Dumped by pg_dump version 17.10

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: local_test_meta; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA local_test_meta;


--
-- Name: pgcrypto; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;


--
-- Name: EXTENSION pgcrypto; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION pgcrypto IS 'cryptographic functions';


--
-- Name: prevent_adjustment_modify(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.prevent_adjustment_modify() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION '扣分调整记录表仅允许INSERT，禁止UPDATE和DELETE';
END;
$$;


--
-- Name: prevent_assessment_event_delete(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.prevent_assessment_event_delete() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION '考核事件日志表仅允许INSERT和UPDATE，禁止DELETE';
END;
$$;


--
-- Name: prevent_audit_log_modify(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.prevent_audit_log_modify() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION '审计日志表仅允许INSERT，禁止UPDATE和DELETE';
END;
$$;


--
-- Name: prevent_frozen_target_modify(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.prevent_frozen_target_modify() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    IF OLD.status = 'frozen' THEN
        RAISE EXCEPTION '已冻结的考核对象记录不可修改';
    END IF;
    RETURN NEW;
END;
$$;


--
-- Name: set_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;


--
-- Name: tg_attachment_storage_gc_tasks_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tg_attachment_storage_gc_tasks_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: bootstrap_ledger; Type: TABLE; Schema: local_test_meta; Owner: -
--

CREATE TABLE local_test_meta.bootstrap_ledger (
    file_path text NOT NULL,
    sha256 text NOT NULL,
    database_name text NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: accident_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accident_attachments (
    id bigint NOT NULL,
    accident_id bigint NOT NULL,
    filename character varying(255) NOT NULL,
    original_name character varying(255) NOT NULL,
    file_type character varying(64) DEFAULT 'document'::character varying NOT NULL,
    file_size bigint DEFAULT 0 NOT NULL,
    file_url character varying(512) NOT NULL,
    version character varying(32) DEFAULT '1.0'::character varying NOT NULL,
    uploaded_by character varying(64),
    is_latest boolean DEFAULT true NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: accident_attachments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.accident_attachments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: accident_attachments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.accident_attachments_id_seq OWNED BY public.accident_attachments.id;


--
-- Name: accident_investigations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accident_investigations (
    id bigint NOT NULL,
    accident_id bigint NOT NULL,
    investigator character varying(255) NOT NULL,
    investigate_date date NOT NULL,
    process_detail text,
    findings text,
    conclusion text,
    remark text,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: accident_investigations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.accident_investigations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: accident_investigations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.accident_investigations_id_seq OWNED BY public.accident_investigations.id;


--
-- Name: accident_persons; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accident_persons (
    id bigint NOT NULL,
    accident_id bigint NOT NULL,
    personnel_id bigint,
    name character varying(32) NOT NULL,
    id_card character varying(32),
    injury_level character varying(16),
    remark character varying(256),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE accident_persons; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.accident_persons IS '事故涉事人员多对多表';


--
-- Name: COLUMN accident_persons.accident_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accident_persons.accident_id IS '事故ID';


--
-- Name: COLUMN accident_persons.personnel_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accident_persons.personnel_id IS '人员ID';


--
-- Name: COLUMN accident_persons.name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accident_persons.name IS '涉事人员姓名';


--
-- Name: COLUMN accident_persons.injury_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accident_persons.injury_level IS '伤亡等级';


--
-- Name: accident_persons_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.accident_persons_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: accident_persons_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.accident_persons_id_seq OWNED BY public.accident_persons.id;


--
-- Name: accident_rectifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accident_rectifications (
    id bigint NOT NULL,
    accident_id bigint NOT NULL,
    measure text NOT NULL,
    responsible_team character varying(255),
    responsible_person character varying(128),
    deadline date,
    status character varying(32) DEFAULT '待整改'::character varying NOT NULL,
    remark text,
    verify_result text,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    implement_note text,
    submitted_at timestamp with time zone,
    verified_by character varying(64),
    verify_note text,
    verified_at timestamp with time zone
);


--
-- Name: accident_rectifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.accident_rectifications_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: accident_rectifications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.accident_rectifications_id_seq OWNED BY public.accident_rectifications.id;


--
-- Name: accident_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accident_versions (
    id bigint NOT NULL,
    accident_id bigint NOT NULL,
    version character varying(32) NOT NULL,
    change_type character varying(32) DEFAULT 'update'::character varying NOT NULL,
    change_summary text,
    changed_by character varying(64),
    snapshot jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: accident_versions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.accident_versions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: accident_versions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.accident_versions_id_seq OWNED BY public.accident_versions.id;


--
-- Name: accidents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accidents (
    id bigint NOT NULL,
    no integer,
    accident_date date NOT NULL,
    year integer,
    month integer,
    township character varying(32),
    location character varying(128),
    involved_vehicle character varying(16),
    vehicle_id bigint,
    involved_person character varying(32),
    personnel_id bigint,
    accident_type character varying(32),
    responsibility character varying(32),
    responsibility_level character varying(32),
    level character varying(16) DEFAULT '一般'::character varying,
    description text NOT NULL,
    cause_analysis text,
    loss_amount numeric(14,2) DEFAULT 0.00,
    compensation numeric(14,2) DEFAULT 0.00,
    status character varying(16) DEFAULT '处理中'::character varying,
    handler character varying(32),
    close_date date,
    remark character varying(512),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    handler_id integer,
    accident_no character varying(64),
    involved_person_role character varying(32),
    responsibility_team_id bigint,
    responsibility_team character varying(100),
    accident_category character varying(32),
    accident_nature character varying(100),
    accident_nature_level3 character varying(100),
    party_dept character varying(100),
    party_dept_id bigint,
    party_supervisor character varying(200),
    party_supervisor_id bigint,
    report_group boolean DEFAULT false,
    rectification_deadline_days integer DEFAULT 30,
    related_hazard_id bigint,
    related_emergency_id bigint,
    casualties integer DEFAULT 0,
    injuries integer DEFAULT 0,
    reporter_id integer,
    investigator character varying(64),
    investigation_process text
);


--
-- Name: TABLE accidents; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.accidents IS '事故记录表';


--
-- Name: COLUMN accidents.no; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.no IS '事故编号(年度内序号)';


--
-- Name: COLUMN accidents.accident_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.accident_date IS '事故日期';


--
-- Name: COLUMN accidents.year; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.year IS '事故年份';


--
-- Name: COLUMN accidents.month; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.month IS '事故月份';


--
-- Name: COLUMN accidents.township; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.township IS '所属乡镇';


--
-- Name: COLUMN accidents.location; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.location IS '事故地点';


--
-- Name: COLUMN accidents.involved_vehicle; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.involved_vehicle IS '涉及车辆车牌';


--
-- Name: COLUMN accidents.vehicle_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.vehicle_id IS '车辆ID';


--
-- Name: COLUMN accidents.involved_person; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.involved_person IS '涉事人员姓名';


--
-- Name: COLUMN accidents.personnel_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.personnel_id IS '人员ID';


--
-- Name: COLUMN accidents.accident_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.accident_type IS '事故类型: 生产安全/交通事故/突发疾病';


--
-- Name: COLUMN accidents.responsibility; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.responsibility IS '责任情形: 上班期间/上下班途中/非上班';


--
-- Name: COLUMN accidents.responsibility_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.responsibility_level IS '责任等级: 主要/同等/次要/无责/责任';


--
-- Name: COLUMN accidents.level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.level IS '事故等级: 轻伤/重伤/死亡/重大';


--
-- Name: COLUMN accidents.description; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.description IS '事故描述';


--
-- Name: COLUMN accidents.loss_amount; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.loss_amount IS '经济损失(元)';


--
-- Name: COLUMN accidents.compensation; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.compensation IS '赔偿金额(元)';


--
-- Name: COLUMN accidents.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.status IS '状态: 处理中/已结案';


--
-- Name: COLUMN accidents.handler_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.accidents.handler_id IS '处理人员关联员工ID（花名册为基石 / R1-P0-3）';


--
-- Name: accidents_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.accidents_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: accidents_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.accidents_id_seq OWNED BY public.accidents.id;


--
-- Name: assessment_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.assessment_records (
    id bigint NOT NULL,
    assessment_no character varying(64),
    assessment_title character varying(255) NOT NULL,
    assessment_type character varying(32) DEFAULT 'theory'::character varying,
    training_plan_id bigint,
    training_record_id bigint,
    assessment_date date,
    employee_id bigint,
    employee_name character varying(128),
    employee_no character varying(64),
    dept_id bigint,
    dept_name character varying(128),
    "position" character varying(128),
    score numeric(8,2),
    pass_score numeric(8,2) DEFAULT 60,
    is_pass boolean,
    grade character varying(16),
    assessor_id bigint,
    assessor_name character varying(128),
    retake_count integer DEFAULT 0,
    is_retake boolean DEFAULT false,
    status character varying(32) DEFAULT 'completed'::character varying,
    remark text,
    violation_deduct_score numeric(8,2) DEFAULT 0,
    hazard_bonus_score numeric(8,2) DEFAULT 0,
    risk_implementation_score numeric(8,2) DEFAULT 0,
    created_by_id bigint,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    is_deleted boolean DEFAULT false
);


--
-- Name: assessment_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.assessment_records_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: assessment_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.assessment_records_id_seq OWNED BY public.assessment_records.id;


--
-- Name: attachment_storage_gc_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attachment_storage_gc_tasks (
    id bigint NOT NULL,
    task_type character varying(32) DEFAULT 'compensate_delete'::character varying NOT NULL,
    bucket character varying(64) NOT NULL,
    object_key character varying(255) NOT NULL,
    attachment_id bigint,
    reason character varying(64) DEFAULT 'unknown'::character varying NOT NULL,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_retry_at timestamp with time zone DEFAULT now() NOT NULL,
    locked_at timestamp with time zone,
    locked_by character varying(64),
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT attachment_storage_gc_tasks_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT attachment_storage_gc_tasks_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'processing'::character varying, 'done'::character varying, 'dead'::character varying])::text[]))),
    CONSTRAINT attachment_storage_gc_tasks_task_type_check CHECK (((task_type)::text = ANY ((ARRAY['compensate_upload'::character varying, 'compensate_delete'::character varying, 'gc_delete_failed'::character varying])::text[])))
);


--
-- Name: attachment_storage_gc_tasks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.attachment_storage_gc_tasks_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: attachment_storage_gc_tasks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.attachment_storage_gc_tasks_id_seq OWNED BY public.attachment_storage_gc_tasks.id;


--
-- Name: audit_record; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_record (
    id bigint NOT NULL,
    operation_log_id bigint,
    user_id integer NOT NULL,
    username character varying(100) DEFAULT ''::character varying NOT NULL,
    module character varying(100) DEFAULT 'system'::character varying NOT NULL,
    table_name character varying(128) NOT NULL,
    record_id character varying(64),
    action character varying(50) NOT NULL,
    old_value jsonb,
    new_value jsonb,
    changed_fields text[],
    ip_address character varying(50),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: TABLE audit_record; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.audit_record IS '审计记录表 - 数据变化追踪';


--
-- Name: COLUMN audit_record.operation_log_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.audit_record.operation_log_id IS '关联操作日志ID';


--
-- Name: COLUMN audit_record.user_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.audit_record.user_id IS '操作人ID';


--
-- Name: COLUMN audit_record.username; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.audit_record.username IS '操作人用户名';


--
-- Name: COLUMN audit_record.module; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.audit_record.module IS '业务模块';


--
-- Name: COLUMN audit_record.table_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.audit_record.table_name IS '数据表名';


--
-- Name: COLUMN audit_record.record_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.audit_record.record_id IS '记录ID';


--
-- Name: COLUMN audit_record.action; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.audit_record.action IS '操作: create/update/delete';


--
-- Name: COLUMN audit_record.old_value; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.audit_record.old_value IS '变更前数据（JSON）';


--
-- Name: COLUMN audit_record.new_value; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.audit_record.new_value IS '变更后数据（JSON）';


--
-- Name: COLUMN audit_record.changed_fields; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.audit_record.changed_fields IS '变更字段列表';


--
-- Name: COLUMN audit_record.ip_address; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.audit_record.ip_address IS '客户端IP';


--
-- Name: audit_record_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.audit_record_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: audit_record_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.audit_record_id_seq OWNED BY public.audit_record.id;


--
-- Name: biz_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.biz_attachments (
    id bigint NOT NULL,
    biz_type character varying(32),
    biz_id bigint,
    slot character varying(32),
    sort_no integer DEFAULT 0 NOT NULL,
    storage_provider character varying(16) DEFAULT 'cos'::character varying NOT NULL,
    bucket character varying(64) NOT NULL,
    object_key character varying(255) NOT NULL,
    original_name character varying(255),
    mime_type character varying(64) NOT NULL,
    size_bytes bigint NOT NULL,
    sha256 character(64) NOT NULL,
    width integer,
    height integer,
    status character varying(16) DEFAULT 'staging'::character varying NOT NULL,
    uploader_user_id integer NOT NULL,
    uploader_employee_id bigint,
    legacy_feishu_file_token character varying(64),
    legacy_source_base character varying(32),
    migration_batch_id character varying(40),
    bound_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT biz_attachments_biz_type_check CHECK (((biz_type IS NULL) OR ((biz_type)::text = ANY ((ARRAY['patrol'::character varying, 'hazard'::character varying, 'training_activity'::character varying, 'employee_induction'::character varying])::text[])))),
    CONSTRAINT biz_attachments_mime_type_check CHECK (((mime_type)::text = ANY ((ARRAY['image/jpeg'::character varying, 'image/png'::character varying])::text[]))),
    CONSTRAINT biz_attachments_size_bytes_check CHECK ((size_bytes > 0)),
    CONSTRAINT biz_attachments_status_check CHECK (((status)::text = ANY ((ARRAY['staging'::character varying, 'bound'::character varying, 'orphan'::character varying, 'deleted'::character varying])::text[])))
);


--
-- Name: biz_attachments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.biz_attachments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: biz_attachments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.biz_attachments_id_seq OWNED BY public.biz_attachments.id;


--
-- Name: certificates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.certificates (
    id bigint NOT NULL,
    cert_no character varying(128),
    cert_type character varying(64),
    cert_name character varying(255),
    employee_id bigint,
    employee_name character varying(128),
    employee_no character varying(64),
    dept_id bigint,
    dept_name character varying(128),
    "position" character varying(128),
    issuing_authority character varying(255),
    issue_date date,
    valid_from date,
    valid_to date,
    validity_years integer,
    review_date date,
    status character varying(32) DEFAULT 'valid'::character varying,
    is_permanent boolean DEFAULT false,
    has_attachment boolean DEFAULT false,
    remark text,
    created_by_id bigint,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    is_deleted boolean DEFAULT false
);


--
-- Name: certificates_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.certificates_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: certificates_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.certificates_id_seq OWNED BY public.certificates.id;


--
-- Name: department; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.department (
    id bigint NOT NULL,
    dept_code character varying(50) NOT NULL,
    name character varying(100) NOT NULL,
    short_name character varying(50),
    parent_id bigint,
    level smallint NOT NULL,
    path character varying(500) DEFAULT '/'::character varying NOT NULL,
    township character varying(100),
    manager_id bigint,
    safety_manager_id bigint,
    headcount integer DEFAULT 0 NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    description text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    is_deprecated boolean DEFAULT false,
    CONSTRAINT department_level_check CHECK (((level >= 1) AND (level <= 5)))
);


--
-- Name: TABLE department; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.department IS '组织模型 - 五级树形（集团/区域/企业/项目/班组）';


--
-- Name: COLUMN department.dept_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.department.dept_code IS '部门编码（业务唯一）';


--
-- Name: COLUMN department.level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.department.level IS '层级: 1=集团 2=区域公司 3=企业 4=项目 5=班组';


--
-- Name: COLUMN department.path; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.department.path IS '层级路径 /1/5/12/，便于祖先/后代查询';


--
-- Name: COLUMN department.township; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.department.township IS '所属乡镇（环卫项目特有）';


--
-- Name: COLUMN department.is_deprecated; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.department.is_deprecated IS '是否已废弃（V2.1新组织模型启用后标记为true）';


--
-- Name: department_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.department_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: department_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.department_id_seq OWNED BY public.department.id;


--
-- Name: departments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.departments (
    id bigint NOT NULL,
    name character varying(64) NOT NULL,
    short_name character varying(32),
    parent_id bigint,
    township character varying(32),
    sort_order integer DEFAULT 0,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE departments; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.departments IS '部门表';


--
-- Name: COLUMN departments.id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.departments.id IS '主键';


--
-- Name: COLUMN departments.name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.departments.name IS '部门名称';


--
-- Name: COLUMN departments.short_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.departments.short_name IS '简称';


--
-- Name: COLUMN departments.parent_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.departments.parent_id IS '上级部门ID';


--
-- Name: COLUMN departments.township; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.departments.township IS '所属乡镇';


--
-- Name: COLUMN departments.sort_order; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.departments.sort_order IS '排序';


--
-- Name: COLUMN departments.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.departments.is_deleted IS '软删除';


--
-- Name: departments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.departments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: departments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.departments_id_seq OWNED BY public.departments.id;


--
-- Name: document_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_categories (
    id bigint NOT NULL,
    parent_id bigint,
    code character varying(64) NOT NULL,
    name character varying(128) NOT NULL,
    description character varying(512),
    icon character varying(64),
    sort_order integer DEFAULT 0 NOT NULL,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    created_by character varying(64),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_by character varying(64),
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE document_categories; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.document_categories IS 'V2-文件分类表（环卫安全资料分类）';


--
-- Name: COLUMN document_categories.code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_categories.code IS '分类编码（唯一）';


--
-- Name: COLUMN document_categories.sort_order; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_categories.sort_order IS '排序序号';


--
-- Name: document_categories_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.document_categories_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: document_categories_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.document_categories_id_seq OWNED BY public.document_categories.id;


--
-- Name: document_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_files (
    id bigint NOT NULL,
    file_uuid character varying(36) NOT NULL,
    original_name character varying(256) NOT NULL,
    storage_name character varying(128) NOT NULL,
    file_path character varying(512) NOT NULL,
    file_url character varying(512),
    file_size bigint NOT NULL,
    file_type character varying(32) NOT NULL,
    mime_type character varying(128) NOT NULL,
    category_id bigint,
    summary text,
    content_text text,
    analysis_status character varying(16) DEFAULT 'pending'::character varying NOT NULL,
    completeness_score numeric(5,2),
    risk_level character varying(16),
    source_type character varying(32) DEFAULT 'upload'::character varying NOT NULL,
    source_id character varying(64),
    review_status character varying(16) DEFAULT 'pending'::character varying NOT NULL,
    ai_summary text,
    ai_score numeric(5,2),
    review_user character varying(64),
    review_time timestamp without time zone,
    valid_start_date date,
    valid_end_date date,
    remind_days integer DEFAULT 30,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    uploaded_by character varying(64) NOT NULL,
    uploaded_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL
);


--
-- Name: TABLE document_files; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.document_files IS 'V2-文件主表（含来源/审核/AI/有效期字段）';


--
-- Name: COLUMN document_files.analysis_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_files.analysis_status IS '分析状态: pending/analyzing/completed/failed';


--
-- Name: COLUMN document_files.source_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_files.source_type IS '来源类型: upload/import/system/sync';


--
-- Name: COLUMN document_files.review_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_files.review_status IS '审核状态: pending/approved/rejected';


--
-- Name: COLUMN document_files.ai_summary; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_files.ai_summary IS 'AI生成的文件摘要';


--
-- Name: COLUMN document_files.ai_score; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_files.ai_score IS 'AI评分(0-100)';


--
-- Name: COLUMN document_files.valid_start_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_files.valid_start_date IS '有效期开始日期';


--
-- Name: COLUMN document_files.valid_end_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_files.valid_end_date IS '有效期结束日期';


--
-- Name: COLUMN document_files.remind_days; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_files.remind_days IS '到期前提醒天数(默认30)';


--
-- Name: document_files_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.document_files_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: document_files_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.document_files_id_seq OWNED BY public.document_files.id;


--
-- Name: document_standard_relation; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_standard_relation (
    id bigint NOT NULL,
    file_id bigint NOT NULL,
    clause_code character varying(64) NOT NULL,
    clause_name character varying(256),
    match_type character varying(16) DEFAULT 'auto'::character varying NOT NULL,
    match_confidence numeric(5,2),
    status character varying(16) DEFAULT 'valid'::character varying NOT NULL,
    verified_by character varying(64),
    verified_at timestamp without time zone,
    remark character varying(512),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    clause_id bigint,
    match_reason text,
    confirmed_by bigint,
    confirmed_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now(),
    created_by bigint,
    CONSTRAINT document_standard_relation_match_type_check CHECK (((match_type)::text = ANY ((ARRAY['auto'::character varying, 'manual'::character varying])::text[]))),
    CONSTRAINT document_standard_relation_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'valid'::character varying, 'invalid'::character varying])::text[])))
);


--
-- Name: TABLE document_standard_relation; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.document_standard_relation IS 'V2-资料标准关联表（Sprint1仅建表预留，clause_code关联）';


--
-- Name: COLUMN document_standard_relation.clause_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_standard_relation.clause_code IS '标准条款编码（与Sprint4的safety_standard_clauses.code关联，无外键）';


--
-- Name: COLUMN document_standard_relation.clause_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_standard_relation.clause_id IS '关联 safety_standard_clauses.id（与 clause_code 冗余，便于精确查询）';


--
-- Name: COLUMN document_standard_relation.match_reason; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_standard_relation.match_reason IS '匹配命中说明（如命中的关键词列表）';


--
-- Name: COLUMN document_standard_relation.confirmed_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_standard_relation.confirmed_by IS '确认人ID';


--
-- Name: COLUMN document_standard_relation.confirmed_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_standard_relation.confirmed_at IS '确认时间';


--
-- Name: COLUMN document_standard_relation.updated_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_standard_relation.updated_at IS '更新时间';


--
-- Name: COLUMN document_standard_relation.created_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_standard_relation.created_by IS '创建人ID';


--
-- Name: document_standard_relation_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.document_standard_relation_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: document_standard_relation_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.document_standard_relation_id_seq OWNED BY public.document_standard_relation.id;


--
-- Name: document_tag_relation; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_tag_relation (
    id bigint NOT NULL,
    file_id bigint NOT NULL,
    tag_id bigint NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: TABLE document_tag_relation; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.document_tag_relation IS 'V2-文件标签关联表';


--
-- Name: document_tag_relation_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.document_tag_relation_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: document_tag_relation_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.document_tag_relation_id_seq OWNED BY public.document_tag_relation.id;


--
-- Name: document_tags; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_tags (
    id bigint NOT NULL,
    name character varying(64) NOT NULL,
    color character varying(16),
    type character varying(16) DEFAULT 'manual'::character varying NOT NULL,
    usage_count integer DEFAULT 0 NOT NULL,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    created_by character varying(64),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE document_tags; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.document_tags IS 'V2-文件标签表（人工+AI标签）';


--
-- Name: COLUMN document_tags.type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.document_tags.type IS '标签类型: manual(人工)/auto(AI)';


--
-- Name: document_tags_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.document_tags_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: document_tags_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.document_tags_id_seq OWNED BY public.document_tags.id;


--
-- Name: document_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_versions (
    id bigint NOT NULL,
    file_id bigint NOT NULL,
    version_number character varying(32) NOT NULL,
    version_description character varying(512),
    storage_name character varying(128) NOT NULL,
    file_path character varying(512) NOT NULL,
    file_size bigint NOT NULL,
    is_latest boolean DEFAULT true NOT NULL,
    status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    created_by character varying(64) NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE document_versions; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.document_versions IS 'V2-文件版本表（Sprint1仅建表预留，不开发页面）';


--
-- Name: document_versions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.document_versions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: document_versions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.document_versions_id_seq OWNED BY public.document_versions.id;


--
-- Name: emergency_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.emergency_attachments (
    id bigint NOT NULL,
    biz_type character varying(32) NOT NULL,
    biz_id bigint NOT NULL,
    filename character varying(255) NOT NULL,
    original_name character varying(255) NOT NULL,
    file_type character varying(64) DEFAULT 'document'::character varying NOT NULL,
    file_size bigint DEFAULT 0 NOT NULL,
    file_url character varying(512) NOT NULL,
    uploaded_by character varying(64),
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: emergency_attachments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.emergency_attachments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: emergency_attachments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.emergency_attachments_id_seq OWNED BY public.emergency_attachments.id;


--
-- Name: emergency_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.emergency_events (
    id bigint NOT NULL,
    title character varying(255) NOT NULL,
    event_type character varying(64),
    event_level character varying(32),
    happen_time timestamp with time zone,
    location character varying(255),
    reporter character varying(64),
    status character varying(32) DEFAULT 'reporting'::character varying,
    response_process text,
    handling_measures text,
    result text,
    related_plan_id bigint,
    related_drill_id bigint,
    remark text,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: emergency_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.emergency_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: emergency_events_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.emergency_events_id_seq OWNED BY public.emergency_events.id;


--
-- Name: emergency_materials; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.emergency_materials (
    id bigint NOT NULL,
    name character varying(255) NOT NULL,
    category character varying(64),
    spec character varying(255),
    quantity integer DEFAULT 0 NOT NULL,
    location character varying(255),
    responsible_person character varying(64),
    expire_date date,
    remark text,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: emergency_materials_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.emergency_materials_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: emergency_materials_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.emergency_materials_id_seq OWNED BY public.emergency_materials.id;


--
-- Name: emergency_plan_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.emergency_plan_attachments (
    id bigint NOT NULL,
    plan_id bigint NOT NULL,
    filename character varying(255) NOT NULL,
    original_name character varying(255) NOT NULL,
    file_type character varying(64) DEFAULT 'document'::character varying NOT NULL,
    file_size bigint DEFAULT 0 NOT NULL,
    file_url character varying(512) NOT NULL,
    version character varying(32) DEFAULT '1.0'::character varying NOT NULL,
    uploaded_by character varying(64),
    is_latest boolean DEFAULT true NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: emergency_plan_attachments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.emergency_plan_attachments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: emergency_plan_attachments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.emergency_plan_attachments_id_seq OWNED BY public.emergency_plan_attachments.id;


--
-- Name: emergency_plan_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.emergency_plan_versions (
    id bigint NOT NULL,
    plan_id bigint NOT NULL,
    version character varying(32) NOT NULL,
    change_type character varying(32) DEFAULT 'update'::character varying NOT NULL,
    change_summary text,
    changed_by character varying(64),
    snapshot jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: emergency_plan_versions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.emergency_plan_versions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: emergency_plan_versions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.emergency_plan_versions_id_seq OWNED BY public.emergency_plan_versions.id;


--
-- Name: emergency_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.emergency_plans (
    id integer NOT NULL,
    name character varying(200) NOT NULL,
    type character varying(50) DEFAULT '综合预案'::character varying NOT NULL,
    level character varying(20) DEFAULT '一般'::character varying NOT NULL,
    location character varying(200),
    description text,
    responsible_dept character varying(100),
    responsible_person character varying(50),
    contact_phone character varying(20),
    plan_content text,
    attachment_url character varying(500),
    status character varying(20) DEFAULT '草稿'::character varying NOT NULL,
    effective_date date,
    expiry_date date,
    last_drill_date date,
    remark text,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    responsible_person_id integer
);


--
-- Name: TABLE emergency_plans; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.emergency_plans IS '应急预案表';


--
-- Name: COLUMN emergency_plans.responsible_person_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.emergency_plans.responsible_person_id IS '预案责任人关联员工ID（花名册为基石 / R1-P0-3）';


--
-- Name: emergency_plans_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.emergency_plans_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: emergency_plans_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.emergency_plans_id_seq OWNED BY public.emergency_plans.id;


--
-- Name: emergency_supplies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.emergency_supplies (
    id integer NOT NULL,
    name character varying(200) NOT NULL,
    category character varying(50) DEFAULT '消防器材'::character varying,
    spec character varying(100),
    quantity numeric(10,2) DEFAULT 0,
    unit character varying(20) DEFAULT '件'::character varying,
    storage_location character varying(200),
    responsible_person character varying(50),
    last_check_date date,
    expiry_date date,
    status character varying(20) DEFAULT '正常'::character varying,
    remark text,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE emergency_supplies; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.emergency_supplies IS '应急物资表';


--
-- Name: emergency_supplies_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.emergency_supplies_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: emergency_supplies_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.emergency_supplies_id_seq OWNED BY public.emergency_supplies.id;


--
-- Name: emergency_team_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.emergency_team_members (
    id bigint NOT NULL,
    team_id bigint NOT NULL,
    employee_id bigint,
    employee_name character varying(64) NOT NULL,
    role character varying(64),
    phone character varying(32),
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: emergency_team_members_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.emergency_team_members_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: emergency_team_members_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.emergency_team_members_id_seq OWNED BY public.emergency_team_members.id;


--
-- Name: emergency_teams; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.emergency_teams (
    id bigint NOT NULL,
    name character varying(255) NOT NULL,
    type character varying(64),
    department character varying(255),
    leader_id bigint,
    leader_name character varying(64),
    contact_phone character varying(32),
    description text,
    member_ids bigint[] DEFAULT '{}'::bigint[],
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: emergency_teams_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.emergency_teams_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: emergency_teams_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.emergency_teams_id_seq OWNED BY public.emergency_teams.id;


--
-- Name: employee; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee (
    id bigint NOT NULL,
    employee_code character varying(50),
    id_card character varying(128),
    name character varying(100) NOT NULL,
    gender character varying(10),
    birth_date date,
    phone character varying(64),
    person_category character varying(20),
    person_type character varying(20),
    is_public_welfare boolean DEFAULT false NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    id_card_hash character varying(64),
    phone_hash character varying(64),
    id_address character varying(256),
    employment_relation character varying(50),
    leave_date date
);


--
-- Name: TABLE employee; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.employee IS '员工主表（唯一人员表）';


--
-- Name: COLUMN employee.id_card; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee.id_card IS '身份证号（AES-256-GCM 加密存储，随机IV，密文不可比较）';


--
-- Name: COLUMN employee.phone; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee.phone IS '手机号（AES-256-GCM 加密存储）';


--
-- Name: COLUMN employee.person_category; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee.person_category IS '人员分类: 适龄人员/超龄人员';


--
-- Name: COLUMN employee.person_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee.person_type IS '人员类型: 生产人员/管理人员/技术人员/辅助人员（不含驾驶员）';


--
-- Name: COLUMN employee.id_card_hash; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee.id_card_hash IS '身份证号 HMAC-SHA256 哈希值（确定性，用于唯一性校验；与加密列id_card配合使用）';


--
-- Name: COLUMN employee.phone_hash; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee.phone_hash IS '手机号 HMAC-SHA256 哈希值（确定性，用于唯一性校验）';


--
-- Name: COLUMN employee.id_address; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee.id_address IS '身份证地址';


--
-- Name: COLUMN employee.employment_relation; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee.employment_relation IS '用工关系：正式员工/辞职/死亡/劳务派遣等（NULL=未登记）；与服务端花名册口径一致';


--
-- Name: COLUMN employee.leave_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee.leave_date IS '离职日期（NULL=在职或未登记）';


--
-- Name: employee_assignment; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_assignment (
    id bigint NOT NULL,
    employee_id bigint NOT NULL,
    org_unit_id bigint NOT NULL,
    operation_unit_id bigint,
    position_id bigint NOT NULL,
    supervisor_id bigint,
    is_primary boolean DEFAULT true NOT NULL,
    is_current boolean DEFAULT true NOT NULL,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    start_date date DEFAULT CURRENT_DATE NOT NULL,
    end_date date,
    remark character varying(256),
    created_by character varying(64),
    updated_by character varying(64),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    dept_name character varying(128)
);


--
-- Name: TABLE employee_assignment; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.employee_assignment IS 'Sprint5.6 统一员工任职关系表（组织+作业单元+岗位+上级）';


--
-- Name: COLUMN employee_assignment.employee_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_assignment.employee_id IS '员工ID（关联employee.id）';


--
-- Name: COLUMN employee_assignment.org_unit_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_assignment.org_unit_id IS '管理组织ID（关联hse_org_unit.id，必有）';


--
-- Name: COLUMN employee_assignment.operation_unit_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_assignment.operation_unit_id IS '生产作业单元ID（关联hse_operation_unit.id，管理人员可为NULL）';


--
-- Name: COLUMN employee_assignment.position_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_assignment.position_id IS '岗位ID（关联position.id，必有）';


--
-- Name: COLUMN employee_assignment.supervisor_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_assignment.supervisor_id IS '直接上级员工ID（关联employee.id）';


--
-- Name: COLUMN employee_assignment.is_primary; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_assignment.is_primary IS '是否主岗（同一时间只能一个主岗）';


--
-- Name: COLUMN employee_assignment.is_current; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_assignment.is_current IS '是否当前有效关系';


--
-- Name: COLUMN employee_assignment.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_assignment.status IS '状态: active/inactive';


--
-- Name: COLUMN employee_assignment.start_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_assignment.start_date IS '关系开始日期';


--
-- Name: COLUMN employee_assignment.end_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_assignment.end_date IS '关系结束日期（调岗/离职时设置）';


--
-- Name: COLUMN employee_assignment.remark; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_assignment.remark IS '备注（如"内部调岗"）';


--
-- Name: COLUMN employee_assignment.created_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_assignment.created_by IS '创建人';


--
-- Name: COLUMN employee_assignment.updated_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_assignment.updated_by IS '更新人';


--
-- Name: COLUMN employee_assignment.dept_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_assignment.dept_name IS '花名册原始所属部门文本';


--
-- Name: employee_assignment_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_assignment_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_assignment_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_assignment_id_seq OWNED BY public.employee_assignment.id;


--
-- Name: employee_certificate; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_certificate (
    id bigint NOT NULL,
    employee_id bigint NOT NULL,
    cert_code character varying(64),
    cert_name character varying(128) NOT NULL,
    cert_category character varying(32) NOT NULL,
    cert_type character varying(64),
    issuer character varying(128),
    issue_date date,
    start_date date,
    expire_date date,
    status character varying(20) DEFAULT 'valid'::character varying NOT NULL,
    cert_no character varying(64),
    verification_no character varying(128),
    is_special_operation boolean DEFAULT false NOT NULL,
    is_safety_critical boolean DEFAULT false NOT NULL,
    attachment_ids jsonb,
    verification_status character varying(20),
    verification_date date,
    verification_remark text,
    remark text,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE employee_certificate; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.employee_certificate IS 'HSE人员证件统一管理表（Sprint5.1 v61）';


--
-- Name: COLUMN employee_certificate.employee_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.employee_id IS '员工ID（关联employee.id，逻辑关联）';


--
-- Name: COLUMN employee_certificate.cert_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.cert_code IS '证件业务编号（如CERT-2026-0001）';


--
-- Name: COLUMN employee_certificate.cert_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.cert_name IS '证件名称';


--
-- Name: COLUMN employee_certificate.cert_category; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.cert_category IS '证件分类：special_operation/safety_qualification/health/special_equipment/driver_license/professional/other';


--
-- Name: COLUMN employee_certificate.cert_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.cert_type IS '证件类型细项（如电工/焊工/叉车）';


--
-- Name: COLUMN employee_certificate.issuer; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.issuer IS '发证机关';


--
-- Name: COLUMN employee_certificate.issue_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.issue_date IS '发证日期';


--
-- Name: COLUMN employee_certificate.start_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.start_date IS '有效期开始日期';


--
-- Name: COLUMN employee_certificate.expire_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.expire_date IS '有效期结束日期（NULL表示长期有效）';


--
-- Name: COLUMN employee_certificate.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.status IS '状态：valid/expired/revoked/pending_review/invalid';


--
-- Name: COLUMN employee_certificate.cert_no; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.cert_no IS '证件号码（证件本身的编号）';


--
-- Name: COLUMN employee_certificate.verification_no; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.verification_no IS '查验编号';


--
-- Name: COLUMN employee_certificate.is_special_operation; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.is_special_operation IS '是否特种作业证件';


--
-- Name: COLUMN employee_certificate.is_safety_critical; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.is_safety_critical IS '是否安全关键岗位必备';


--
-- Name: COLUMN employee_certificate.attachment_ids; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.attachment_ids IS '证件附件文件ID列表（JSONB，引用document_files.id）';


--
-- Name: COLUMN employee_certificate.verification_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.verification_status IS '查验状态：unverified/verified/failed/expired_verify';


--
-- Name: COLUMN employee_certificate.verification_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.verification_date IS '最近查验日期';


--
-- Name: COLUMN employee_certificate.verification_remark; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.verification_remark IS '查验备注';


--
-- Name: COLUMN employee_certificate.created_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.created_by IS '创建人ID（req.user.id）';


--
-- Name: COLUMN employee_certificate.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_certificate.is_deleted IS '软删除标识';


--
-- Name: employee_certificate_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_certificate_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_certificate_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_certificate_id_seq OWNED BY public.employee_certificate.id;


--
-- Name: employee_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_history (
    id bigint NOT NULL,
    employee_id bigint NOT NULL,
    event_type character varying(20) NOT NULL,
    event_date date NOT NULL,
    before_dept_id bigint,
    before_position_id bigint,
    before_status character varying(20),
    after_dept_id bigint,
    after_position_id bigint,
    after_status character varying(20),
    approver_id bigint,
    approve_date date,
    approval_no character varying(100),
    remark text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    operator_id bigint
);


--
-- Name: TABLE employee_history; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.employee_history IS '人事变动记录（员工全生命周期）';


--
-- Name: COLUMN employee_history.event_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_history.event_type IS '事件类型: 入职/调岗/待岗/复岗/离职/退休/返聘/状态变更';


--
-- Name: COLUMN employee_history.operator_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_history.operator_id IS '操作人ID（来自 req.user.id，记录谁执行了此次人事变动）';


--
-- Name: employee_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_history_id_seq OWNED BY public.employee_history.id;


--
-- Name: employee_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_id_seq OWNED BY public.employee.id;


--
-- Name: employee_import_batch; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_import_batch (
    id bigint NOT NULL,
    batch_no character varying(64) NOT NULL,
    file_name character varying(256),
    file_size bigint,
    total_count integer DEFAULT 0,
    success_count integer DEFAULT 0,
    failed_count integer DEFAULT 0,
    pending_count integer DEFAULT 0,
    rule_version character varying(20),
    import_type character varying(32) DEFAULT 'employee'::character varying,
    status character varying(20) DEFAULT 'pending'::character varying,
    error_message text,
    started_at timestamp without time zone,
    completed_at timestamp without time zone,
    created_by bigint,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    is_deleted boolean DEFAULT false,
    skipped_count integer DEFAULT 0,
    uploaded_by character varying(64),
    uploaded_at timestamp without time zone,
    operator character varying(64),
    import_source character varying(32) DEFAULT 'web'::character varying,
    client_ip character varying(64)
);


--
-- Name: TABLE employee_import_batch; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.employee_import_batch IS '员工花名册导入批次表';


--
-- Name: COLUMN employee_import_batch.batch_no; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_batch.batch_no IS '批次号（业务唯一）';


--
-- Name: COLUMN employee_import_batch.file_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_batch.file_name IS '文件名';


--
-- Name: COLUMN employee_import_batch.file_size; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_batch.file_size IS '文件大小（字节）';


--
-- Name: COLUMN employee_import_batch.total_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_batch.total_count IS '总记录数';


--
-- Name: COLUMN employee_import_batch.success_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_batch.success_count IS '成功数';


--
-- Name: COLUMN employee_import_batch.failed_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_batch.failed_count IS '失败数';


--
-- Name: COLUMN employee_import_batch.pending_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_batch.pending_count IS '待确认数';


--
-- Name: COLUMN employee_import_batch.rule_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_batch.rule_version IS '使用的映射规则版本';


--
-- Name: COLUMN employee_import_batch.import_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_batch.import_type IS '导入类型: employee=员工, org=组织';


--
-- Name: COLUMN employee_import_batch.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_batch.status IS '状态: uploaded/parsing/validating/matching/pending_review/reviewing/importing/completed/failed';


--
-- Name: COLUMN employee_import_batch.error_message; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_batch.error_message IS '错误信息';


--
-- Name: COLUMN employee_import_batch.started_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_batch.started_at IS '开始时间';


--
-- Name: COLUMN employee_import_batch.completed_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_batch.completed_at IS '完成时间';


--
-- Name: COLUMN employee_import_batch.operator; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_batch.operator IS '操作人（审计）';


--
-- Name: COLUMN employee_import_batch.import_source; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_batch.import_source IS '导入来源: web/api/batch';


--
-- Name: COLUMN employee_import_batch.client_ip; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_batch.client_ip IS '客户端IP（审计）';


--
-- Name: employee_import_batch_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_import_batch_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_import_batch_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_import_batch_id_seq OWNED BY public.employee_import_batch.id;


--
-- Name: employee_import_mapping_rule; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_import_mapping_rule (
    id bigint NOT NULL,
    source_value character varying(128) NOT NULL,
    source_type character varying(32) NOT NULL,
    target_type character varying(32) NOT NULL,
    target_id bigint,
    target_name character varying(128),
    condition_dept character varying(128),
    rule_version character varying(20) NOT NULL,
    match_priority integer DEFAULT 0,
    remark character varying(256),
    status character varying(20) DEFAULT 'active'::character varying,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    created_by bigint,
    updated_by bigint,
    is_deleted boolean DEFAULT false
);


--
-- Name: TABLE employee_import_mapping_rule; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.employee_import_mapping_rule IS '员工导入组织映射规则表（Excel部门→组织/作业单元）';


--
-- Name: COLUMN employee_import_mapping_rule.source_value; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_mapping_rule.source_value IS 'Excel原始值';


--
-- Name: COLUMN employee_import_mapping_rule.source_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_mapping_rule.source_type IS '来源类型: excel_department/excel_position';


--
-- Name: COLUMN employee_import_mapping_rule.target_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_mapping_rule.target_type IS '目标类型: org_unit/operation_unit';


--
-- Name: COLUMN employee_import_mapping_rule.target_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_mapping_rule.target_id IS '目标记录ID';


--
-- Name: COLUMN employee_import_mapping_rule.target_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_mapping_rule.target_name IS '目标名称（冗余，便于查看）';


--
-- Name: COLUMN employee_import_mapping_rule.condition_dept; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_mapping_rule.condition_dept IS '条件部门（用于复杂匹配）';


--
-- Name: COLUMN employee_import_mapping_rule.rule_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_mapping_rule.rule_version IS '规则版本';


--
-- Name: COLUMN employee_import_mapping_rule.match_priority; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_mapping_rule.match_priority IS '匹配优先级（数值越大越优先）';


--
-- Name: employee_import_mapping_rule_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_import_mapping_rule_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_import_mapping_rule_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_import_mapping_rule_id_seq OWNED BY public.employee_import_mapping_rule.id;


--
-- Name: employee_import_mapping_rule_version; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_import_mapping_rule_version (
    id bigint NOT NULL,
    version character varying(20) NOT NULL,
    version_desc character varying(256),
    effective_date date NOT NULL,
    expire_date date,
    status character varying(20) DEFAULT 'active'::character varying,
    created_by character varying(64),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    is_deleted boolean DEFAULT false
);


--
-- Name: TABLE employee_import_mapping_rule_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.employee_import_mapping_rule_version IS '员工导入映射规则版本管理表';


--
-- Name: COLUMN employee_import_mapping_rule_version.version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_mapping_rule_version.version IS '版本号（如 v1.0）';


--
-- Name: COLUMN employee_import_mapping_rule_version.version_desc; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_mapping_rule_version.version_desc IS '版本描述';


--
-- Name: COLUMN employee_import_mapping_rule_version.effective_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_mapping_rule_version.effective_date IS '生效日期';


--
-- Name: COLUMN employee_import_mapping_rule_version.expire_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_mapping_rule_version.expire_date IS '失效日期';


--
-- Name: COLUMN employee_import_mapping_rule_version.created_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_mapping_rule_version.created_by IS '创建人';


--
-- Name: employee_import_mapping_rule_version_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_import_mapping_rule_version_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_import_mapping_rule_version_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_import_mapping_rule_version_id_seq OWNED BY public.employee_import_mapping_rule_version.id;


--
-- Name: employee_import_pending; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_import_pending (
    id bigint NOT NULL,
    batch_id bigint NOT NULL,
    row_index integer,
    row_data jsonb,
    issue_type character varying(32),
    issue_detail character varying(256),
    field_name character varying(64),
    field_value character varying(256),
    suggested_value character varying(256),
    status character varying(20) DEFAULT 'pending'::character varying,
    resolved_at timestamp without time zone,
    resolved_by bigint,
    resolution_note character varying(256),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    is_deleted boolean DEFAULT false,
    row_num integer,
    employee_no character varying(64),
    employee_name character varying(64),
    id_card_hash character varying(64),
    phone_hash character varying(64),
    raw_dept character varying(128),
    raw_position character varying(128),
    raw_team character varying(128),
    hire_date date,
    is_driver boolean,
    license_type character varying(32),
    pending_type character varying(32),
    pending_desc character varying(256),
    resolution character varying(32),
    target_org_id bigint,
    target_unit_id bigint,
    target_pos_id bigint,
    rule_version character varying(20)
);


--
-- Name: TABLE employee_import_pending; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.employee_import_pending IS '员工导入待确认记录表（异常数据临时存储）';


--
-- Name: COLUMN employee_import_pending.batch_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.batch_id IS '关联批次ID';


--
-- Name: COLUMN employee_import_pending.row_index; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.row_index IS '行号（Excel行号）';


--
-- Name: COLUMN employee_import_pending.row_data; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.row_data IS '行原始数据（JSON）';


--
-- Name: COLUMN employee_import_pending.issue_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.issue_type IS '问题类型: org_not_found=组织未匹配, position_not_found=岗位未匹配, position_ambiguous=岗位歧义, new_position=新增岗位, team_unconfirmed=班组未确认, data_error=数据错误';


--
-- Name: COLUMN employee_import_pending.issue_detail; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.issue_detail IS '问题详情';


--
-- Name: COLUMN employee_import_pending.field_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.field_name IS '问题字段名';


--
-- Name: COLUMN employee_import_pending.field_value; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.field_value IS '问题字段值';


--
-- Name: COLUMN employee_import_pending.suggested_value; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.suggested_value IS '建议值';


--
-- Name: COLUMN employee_import_pending.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.status IS '状态: pending/approved/rejected/imported';


--
-- Name: COLUMN employee_import_pending.resolved_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.resolved_at IS '解决时间';


--
-- Name: COLUMN employee_import_pending.resolved_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.resolved_by IS '处理人';


--
-- Name: COLUMN employee_import_pending.resolution_note; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.resolution_note IS '解决备注';


--
-- Name: COLUMN employee_import_pending.row_num; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.row_num IS 'Excel行号';


--
-- Name: COLUMN employee_import_pending.employee_no; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.employee_no IS '原始员工编号';


--
-- Name: COLUMN employee_import_pending.employee_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.employee_name IS '原始姓名';


--
-- Name: COLUMN employee_import_pending.id_card_hash; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.id_card_hash IS '身份证号哈希（用于匹配）';


--
-- Name: COLUMN employee_import_pending.phone_hash; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.phone_hash IS '手机号哈希（用于匹配）';


--
-- Name: COLUMN employee_import_pending.raw_dept; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.raw_dept IS '原始所属部门';


--
-- Name: COLUMN employee_import_pending.raw_position; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.raw_position IS '原始职位';


--
-- Name: COLUMN employee_import_pending.raw_team; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.raw_team IS '原始班组';


--
-- Name: COLUMN employee_import_pending.pending_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.pending_type IS '异常类型: unknown_dept/unknown_position/duplicate_employee/id_card_conflict/missing_field';


--
-- Name: COLUMN employee_import_pending.pending_desc; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.pending_desc IS '异常描述';


--
-- Name: COLUMN employee_import_pending.resolution; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.resolution IS '处理方式: confirm/skip/add_rule';


--
-- Name: COLUMN employee_import_pending.target_org_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.target_org_id IS '审核后指定的组织ID';


--
-- Name: COLUMN employee_import_pending.target_unit_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.target_unit_id IS '审核后指定的作业单元ID';


--
-- Name: COLUMN employee_import_pending.target_pos_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.target_pos_id IS '审核后指定的岗位ID';


--
-- Name: COLUMN employee_import_pending.rule_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_import_pending.rule_version IS '使用的导入规则版本';


--
-- Name: employee_import_pending_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_import_pending_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_import_pending_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_import_pending_id_seq OWNED BY public.employee_import_pending.id;


--
-- Name: employee_induction_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_induction_records (
    employee_id bigint NOT NULL,
    employee_code_snapshot character varying(50),
    employee_name_snapshot character varying(100),
    dept_snapshot character varying(100),
    town character varying(100),
    team_snapshot character varying(100),
    job_snapshot character varying(100),
    completion_state character varying(20) DEFAULT 'completed'::character varying NOT NULL,
    completion_method character varying(32) NOT NULL,
    completion_method_label character varying(50),
    completed_date date NOT NULL,
    source_activity_id bigint,
    manual_operator_user_id integer,
    manual_operator_name character varying(100),
    manual_at timestamp with time zone,
    remark character varying(200),
    record_status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    sync_revision bigint DEFAULT 1 NOT NULL,
    migration_batch_id character varying(40),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT employee_induction_records_completion_method_check CHECK (((completion_method)::text = ANY ((ARRAY['review_approved'::character varying, 'manual'::character varying, 'migrated'::character varying])::text[]))),
    CONSTRAINT employee_induction_records_completion_state_check CHECK (((completion_state)::text = 'completed'::text)),
    CONSTRAINT employee_induction_records_record_status_check CHECK (((record_status)::text = ANY ((ARRAY['active'::character varying, 'voided'::character varying])::text[]))),
    CONSTRAINT employee_induction_records_sync_revision_check CHECK ((sync_revision >= 1))
);


--
-- Name: employee_induction_training; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_induction_training (
    id bigint NOT NULL,
    employee_id bigint NOT NULL,
    position_id bigint NOT NULL,
    induction_start_date date NOT NULL,
    induction_end_date date,
    company_level_status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    company_level_date date,
    company_level_trainer character varying(64),
    company_level_hours numeric(5,2) DEFAULT 0,
    company_level_result character varying(20),
    department_level_status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    department_level_date date,
    department_level_trainer character varying(64),
    department_level_hours numeric(5,2) DEFAULT 0,
    department_level_result character varying(20),
    team_level_status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    team_level_date date,
    team_level_trainer character varying(64),
    team_level_hours numeric(5,2) DEFAULT 0,
    team_level_result character varying(20),
    total_hours numeric(5,2) DEFAULT 0,
    overall_status character varying(20) DEFAULT 'in_progress'::character varying NOT NULL,
    overall_result character varying(20),
    qualified_date date,
    expiry_date date,
    remark text,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE employee_induction_training; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.employee_induction_training IS 'HSE新员工入职培训表（Sprint5.3 v63）';


--
-- Name: COLUMN employee_induction_training.employee_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.employee_id IS '员工ID（关联employee.id）';


--
-- Name: COLUMN employee_induction_training.position_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.position_id IS '入职岗位ID（关联position.id）';


--
-- Name: COLUMN employee_induction_training.induction_start_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.induction_start_date IS '入职培训开始日期';


--
-- Name: COLUMN employee_induction_training.induction_end_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.induction_end_date IS '入职培训结束日期';


--
-- Name: COLUMN employee_induction_training.company_level_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.company_level_status IS '公司级培训状态：pending/in_progress/completed/exempted';


--
-- Name: COLUMN employee_induction_training.company_level_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.company_level_date IS '公司级培训日期';


--
-- Name: COLUMN employee_induction_training.company_level_trainer; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.company_level_trainer IS '公司级培训讲师';


--
-- Name: COLUMN employee_induction_training.company_level_hours; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.company_level_hours IS '公司级培训学时';


--
-- Name: COLUMN employee_induction_training.company_level_result; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.company_level_result IS '公司级考核结果：passed/failed';


--
-- Name: COLUMN employee_induction_training.department_level_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.department_level_status IS '部门级培训状态：pending/in_progress/completed/exempted';


--
-- Name: COLUMN employee_induction_training.department_level_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.department_level_date IS '部门级培训日期';


--
-- Name: COLUMN employee_induction_training.department_level_trainer; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.department_level_trainer IS '部门级培训讲师';


--
-- Name: COLUMN employee_induction_training.department_level_hours; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.department_level_hours IS '部门级培训学时';


--
-- Name: COLUMN employee_induction_training.department_level_result; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.department_level_result IS '部门级考核结果：passed/failed';


--
-- Name: COLUMN employee_induction_training.team_level_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.team_level_status IS '班组级培训状态：pending/in_progress/completed/exempted';


--
-- Name: COLUMN employee_induction_training.team_level_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.team_level_date IS '班组级培训日期';


--
-- Name: COLUMN employee_induction_training.team_level_trainer; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.team_level_trainer IS '班组级培训讲师';


--
-- Name: COLUMN employee_induction_training.team_level_hours; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.team_level_hours IS '班组级培训学时';


--
-- Name: COLUMN employee_induction_training.team_level_result; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.team_level_result IS '班组级考核结果：passed/failed';


--
-- Name: COLUMN employee_induction_training.total_hours; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.total_hours IS '总学时';


--
-- Name: COLUMN employee_induction_training.overall_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.overall_status IS '整体状态：in_progress/completed/expired';


--
-- Name: COLUMN employee_induction_training.overall_result; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.overall_result IS '整体考核结果：passed/failed';


--
-- Name: COLUMN employee_induction_training.qualified_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.qualified_date IS '合格日期';


--
-- Name: COLUMN employee_induction_training.expiry_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.expiry_date IS '过期日期（需重新培训）';


--
-- Name: COLUMN employee_induction_training.created_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.created_by IS '创建人ID';


--
-- Name: COLUMN employee_induction_training.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_induction_training.is_deleted IS '软删除标识';


--
-- Name: employee_induction_training_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_induction_training_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_induction_training_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_induction_training_id_seq OWNED BY public.employee_induction_training.id;


--
-- Name: employee_position_mapping_rule; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_position_mapping_rule (
    id bigint NOT NULL,
    source_position character varying(128) NOT NULL,
    target_position_id bigint NOT NULL,
    target_position_name character varying(128),
    target_position_alias character varying(128),
    condition_dept character varying(128),
    grid_level character varying(16),
    grid_role character varying(32),
    rule_version character varying(20) NOT NULL,
    effective_date date DEFAULT CURRENT_DATE,
    expire_date date,
    match_priority integer DEFAULT 0,
    remark character varying(256),
    status character varying(20) DEFAULT 'active'::character varying,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    created_by bigint,
    updated_by bigint,
    is_deleted boolean DEFAULT false
);


--
-- Name: TABLE employee_position_mapping_rule; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.employee_position_mapping_rule IS '员工导入岗位映射规则表（Excel职位→标准岗位，含司机细分）';


--
-- Name: COLUMN employee_position_mapping_rule.source_position; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_position_mapping_rule.source_position IS 'Excel原始职位名';


--
-- Name: COLUMN employee_position_mapping_rule.target_position_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_position_mapping_rule.target_position_id IS '目标标准岗位ID（关联position.id）';


--
-- Name: COLUMN employee_position_mapping_rule.target_position_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_position_mapping_rule.target_position_name IS '目标岗位名称（冗余）';


--
-- Name: COLUMN employee_position_mapping_rule.target_position_alias; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_position_mapping_rule.target_position_alias IS '岗位别名（兼容花名册展示）';


--
-- Name: COLUMN employee_position_mapping_rule.condition_dept; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_position_mapping_rule.condition_dept IS '条件：所属部门（司机细分用: 车队/*片区）';


--
-- Name: COLUMN employee_position_mapping_rule.grid_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_position_mapping_rule.grid_level IS '推导的网格层级（grid1/grid2/grid3/grid4）';


--
-- Name: COLUMN employee_position_mapping_rule.grid_role; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_position_mapping_rule.grid_role IS '推导的网格角色';


--
-- Name: COLUMN employee_position_mapping_rule.rule_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_position_mapping_rule.rule_version IS '规则版本';


--
-- Name: COLUMN employee_position_mapping_rule.effective_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_position_mapping_rule.effective_date IS '生效日期';


--
-- Name: COLUMN employee_position_mapping_rule.expire_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_position_mapping_rule.expire_date IS '失效日期';


--
-- Name: COLUMN employee_position_mapping_rule.match_priority; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_position_mapping_rule.match_priority IS '匹配优先级';


--
-- Name: employee_position_mapping_rule_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_position_mapping_rule_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_position_mapping_rule_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_position_mapping_rule_id_seq OWNED BY public.employee_position_mapping_rule.id;


--
-- Name: employee_safety_profile; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_safety_profile (
    id bigint NOT NULL,
    employee_id bigint NOT NULL,
    risk_level character varying(20) DEFAULT 'unknown'::character varying NOT NULL,
    risk_score numeric(5,2),
    risk_factors jsonb,
    accident_count integer DEFAULT 0 NOT NULL,
    accident_responsible_count integer DEFAULT 0 NOT NULL,
    violation_count integer DEFAULT 0 NOT NULL,
    serious_violation_count integer DEFAULT 0 NOT NULL,
    training_count integer DEFAULT 0 NOT NULL,
    training_hours numeric(8,2) DEFAULT 0 NOT NULL,
    last_training_date date,
    hazard_involved_count integer DEFAULT 0 NOT NULL,
    rectification_count integer DEFAULT 0 NOT NULL,
    rectification_overdue_count integer DEFAULT 0 NOT NULL,
    last_accident_date date,
    last_violation_date date,
    last_assessment_date date,
    assessment_method character varying(32),
    safety_qualification character varying(20),
    special_operation_qualified boolean,
    health_status character varying(20),
    last_health_exam_date date,
    next_health_exam_date date,
    restricted_work_types jsonb,
    ai_risk_analysis text,
    ai_suggestion text,
    ai_analysis_date timestamp without time zone,
    ai_analysis_version character varying(32),
    remark text,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE employee_safety_profile; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.employee_safety_profile IS 'HSE一人一档风险画像表（Sprint5.1 v61）';


--
-- Name: COLUMN employee_safety_profile.employee_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.employee_id IS '员工ID（关联employee.id，逻辑关联，一人一档唯一）';


--
-- Name: COLUMN employee_safety_profile.risk_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.risk_level IS '风险等级：low/medium/high/critical/unknown（应用层规则计算，AI不参与）';


--
-- Name: COLUMN employee_safety_profile.risk_score; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.risk_score IS '风险评分（0-100，应用层规则计算）';


--
-- Name: COLUMN employee_safety_profile.risk_factors; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.risk_factors IS '风险因素列表（JSONB结构化）';


--
-- Name: COLUMN employee_safety_profile.accident_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.accident_count IS '参与事故次数（累计）';


--
-- Name: COLUMN employee_safety_profile.accident_responsible_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.accident_responsible_count IS '责任事故次数';


--
-- Name: COLUMN employee_safety_profile.violation_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.violation_count IS '违章违规次数（累计）';


--
-- Name: COLUMN employee_safety_profile.serious_violation_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.serious_violation_count IS '严重违章次数';


--
-- Name: COLUMN employee_safety_profile.training_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.training_count IS '培训完成次数（累计）';


--
-- Name: COLUMN employee_safety_profile.training_hours; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.training_hours IS '培训总学时（小时）';


--
-- Name: COLUMN employee_safety_profile.last_training_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.last_training_date IS '最近培训日期';


--
-- Name: COLUMN employee_safety_profile.hazard_involved_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.hazard_involved_count IS '参与隐患数（发现人/责任人/复查人累计）';


--
-- Name: COLUMN employee_safety_profile.rectification_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.rectification_count IS '参与整改任务数（责任人累计）';


--
-- Name: COLUMN employee_safety_profile.rectification_overdue_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.rectification_overdue_count IS '整改超期次数';


--
-- Name: COLUMN employee_safety_profile.last_accident_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.last_accident_date IS '最近事故日期';


--
-- Name: COLUMN employee_safety_profile.last_violation_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.last_violation_date IS '最近违章日期';


--
-- Name: COLUMN employee_safety_profile.last_assessment_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.last_assessment_date IS '最近风险评估日期';


--
-- Name: COLUMN employee_safety_profile.assessment_method; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.assessment_method IS '评估方式：manual/auto_calculated/hybrid';


--
-- Name: COLUMN employee_safety_profile.safety_qualification; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.safety_qualification IS '安全资质状态：qualified/unqualified/pending/expired';


--
-- Name: COLUMN employee_safety_profile.special_operation_qualified; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.special_operation_qualified IS '是否具备特种作业资质（基于employee_certificate推导）';


--
-- Name: COLUMN employee_safety_profile.health_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.health_status IS '职业健康状态：fit/unfit/restricted/pending_exam';


--
-- Name: COLUMN employee_safety_profile.last_health_exam_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.last_health_exam_date IS '最近职业健康体检日期';


--
-- Name: COLUMN employee_safety_profile.next_health_exam_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.next_health_exam_date IS '下次职业健康体检日期';


--
-- Name: COLUMN employee_safety_profile.restricted_work_types; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.restricted_work_types IS '限制作业类型（JSONB）';


--
-- Name: COLUMN employee_safety_profile.ai_risk_analysis; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.ai_risk_analysis IS 'AI风险分析（仅供参考，不作为定级依据）';


--
-- Name: COLUMN employee_safety_profile.ai_suggestion; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.ai_suggestion IS 'AI建议（培训建议/调岗建议，仅供参考）';


--
-- Name: COLUMN employee_safety_profile.ai_analysis_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.ai_analysis_date IS 'AI分析生成时间';


--
-- Name: COLUMN employee_safety_profile.ai_analysis_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.ai_analysis_version IS 'AI分析版本';


--
-- Name: COLUMN employee_safety_profile.created_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.created_by IS '创建人ID';


--
-- Name: COLUMN employee_safety_profile.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_safety_profile.is_deleted IS '软删除标识';


--
-- Name: employee_safety_profile_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_safety_profile_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_safety_profile_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_safety_profile_id_seq OWNED BY public.employee_safety_profile.id;


--
-- Name: employee_training_status; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_training_status (
    id bigint NOT NULL,
    employee_id bigint NOT NULL,
    position_id bigint NOT NULL,
    total_requirements integer DEFAULT 0 NOT NULL,
    completed_count integer DEFAULT 0 NOT NULL,
    pending_count integer DEFAULT 0 NOT NULL,
    expired_count integer DEFAULT 0 NOT NULL,
    compliance_rate numeric(5,2) DEFAULT 0,
    compliance_status character varying(20) DEFAULT 'unknown'::character varying NOT NULL,
    last_training_date date,
    next_due_date date,
    pending_trainings jsonb,
    expired_trainings jsonb,
    last_analyzed_at timestamp without time zone,
    analyzed_by bigint,
    remark text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE employee_training_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.employee_training_status IS 'HSE员工培训状态统计表（Sprint5.3 v63）';


--
-- Name: COLUMN employee_training_status.employee_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_training_status.employee_id IS '员工ID（关联employee.id）';


--
-- Name: COLUMN employee_training_status.position_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_training_status.position_id IS '岗位ID（关联position.id）';


--
-- Name: COLUMN employee_training_status.total_requirements; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_training_status.total_requirements IS '该岗位培训要求总数';


--
-- Name: COLUMN employee_training_status.completed_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_training_status.completed_count IS '已完成培训数';


--
-- Name: COLUMN employee_training_status.pending_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_training_status.pending_count IS '待完成培训数';


--
-- Name: COLUMN employee_training_status.expired_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_training_status.expired_count IS '过期培训数';


--
-- Name: COLUMN employee_training_status.compliance_rate; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_training_status.compliance_rate IS '合规率（%）';


--
-- Name: COLUMN employee_training_status.compliance_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_training_status.compliance_status IS '合规状态：compliant/partial/non_compliant/unknown';


--
-- Name: COLUMN employee_training_status.last_training_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_training_status.last_training_date IS '最近培训日期';


--
-- Name: COLUMN employee_training_status.next_due_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_training_status.next_due_date IS '下次到期日期';


--
-- Name: COLUMN employee_training_status.pending_trainings; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_training_status.pending_trainings IS '待完成培训清单（JSONB）';


--
-- Name: COLUMN employee_training_status.expired_trainings; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_training_status.expired_trainings IS '过期培训清单（JSONB）';


--
-- Name: COLUMN employee_training_status.last_analyzed_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_training_status.last_analyzed_at IS '最近分析时间';


--
-- Name: COLUMN employee_training_status.analyzed_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_training_status.analyzed_by IS '分析执行人ID';


--
-- Name: COLUMN employee_training_status.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.employee_training_status.is_deleted IS '软删除标识';


--
-- Name: employee_training_status_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.employee_training_status_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: employee_training_status_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.employee_training_status_id_seq OWNED BY public.employee_training_status.id;


--
-- Name: external_record_map; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.external_record_map (
    id bigint NOT NULL,
    biz_type character varying(32) NOT NULL,
    pg_table character varying(64) NOT NULL,
    pg_id bigint NOT NULL,
    feishu_app_token character varying(32) NOT NULL,
    feishu_table_id character varying(32) NOT NULL,
    feishu_record_id character varying(32),
    last_synced_sync_revision bigint DEFAULT 0 NOT NULL,
    sync_hash character varying(64),
    sync_status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    attachment_sync_state jsonb DEFAULT '{}'::jsonb NOT NULL,
    migration_batch_id character varying(40),
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT external_record_map_biz_type_check CHECK (((biz_type)::text = ANY ((ARRAY['patrol'::character varying, 'activity'::character varying, 'hazard'::character varying, 'induction_ledger'::character varying])::text[]))),
    CONSTRAINT external_record_map_pg_table_check CHECK (((pg_table)::text = ANY ((ARRAY['grid_inspection_records'::character varying, 'training_activity_records'::character varying, 'hazards'::character varying, 'employee_induction_records'::character varying])::text[]))),
    CONSTRAINT external_record_map_sync_status_check CHECK (((sync_status)::text = ANY ((ARRAY['synced'::character varying, 'pending'::character varying, 'error'::character varying, 'manual_review'::character varying])::text[])))
);


--
-- Name: external_record_map_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.external_record_map_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: external_record_map_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.external_record_map_id_seq OWNED BY public.external_record_map.id;


--
-- Name: field_mapping_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.field_mapping_config (
    id integer NOT NULL,
    module_type character varying(50) NOT NULL,
    table_name character varying(200) NOT NULL,
    file_pattern character varying(500),
    sheet_name character varying(200) DEFAULT ''::character varying,
    header_row integer DEFAULT 0,
    column_mapping jsonb DEFAULT '{}'::jsonb NOT NULL,
    conflict_keys text[] DEFAULT '{}'::text[],
    data_cleaning_rules jsonb DEFAULT '{}'::jsonb,
    is_active boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: TABLE field_mapping_config; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.field_mapping_config IS '字段映射配置表';


--
-- Name: COLUMN field_mapping_config.module_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.field_mapping_config.module_type IS '模块类型';


--
-- Name: COLUMN field_mapping_config.table_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.field_mapping_config.table_name IS '目标表名';


--
-- Name: COLUMN field_mapping_config.file_pattern; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.field_mapping_config.file_pattern IS '文件名匹配正则';


--
-- Name: COLUMN field_mapping_config.column_mapping; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.field_mapping_config.column_mapping IS 'Excel列名→数据库字段映射';


--
-- Name: COLUMN field_mapping_config.conflict_keys; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.field_mapping_config.conflict_keys IS '冲突检测键';


--
-- Name: COLUMN field_mapping_config.data_cleaning_rules; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.field_mapping_config.data_cleaning_rules IS '数据清洗规则';


--
-- Name: field_mapping_config_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.field_mapping_config_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: field_mapping_config_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.field_mapping_config_id_seq OWNED BY public.field_mapping_config.id;


--
-- Name: file_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.file_records (
    id integer NOT NULL,
    filename character varying(255) NOT NULL,
    original_name character varying(255) NOT NULL,
    filepath text NOT NULL,
    file_type character varying(50),
    size bigint DEFAULT 0 NOT NULL,
    mime_type character varying(128),
    user_id character varying(64),
    uploaded_by character varying(64),
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    module_type character varying(50),
    data_period date,
    file_hash character(64),
    status character varying(20) DEFAULT 'uploaded'::character varying,
    import_job_id uuid,
    metadata jsonb DEFAULT '{}'::jsonb
);


--
-- Name: TABLE file_records; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.file_records IS '文件上传与导入记录表';


--
-- Name: file_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.file_records_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: file_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.file_records_id_seq OWNED BY public.file_records.id;


--
-- Name: grid_areas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.grid_areas (
    id bigint NOT NULL,
    grid_code character varying(32) NOT NULL,
    grid_level character varying(32) NOT NULL,
    name character varying(32) NOT NULL,
    personnel_id bigint,
    "position" character varying(64),
    area character varying(128),
    township character varying(32),
    patrol_frequency character varying(32),
    phone character varying(32),
    completion_rate numeric(5,2) DEFAULT 100.00,
    risk_level character varying(16) DEFAULT '一般'::character varying,
    remarks character varying(512),
    status character varying(16) DEFAULT '在岗'::character varying,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE grid_areas; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.grid_areas IS '网格管理人员表';


--
-- Name: COLUMN grid_areas.grid_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.grid_areas.grid_code IS '网格编号 g000';


--
-- Name: COLUMN grid_areas.grid_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.grid_areas.grid_level IS '总网格长/一级/二级/三级';


--
-- Name: COLUMN grid_areas.name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.grid_areas.name IS '网格长姓名';


--
-- Name: COLUMN grid_areas.area; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.grid_areas.area IS '网格区域';


--
-- Name: COLUMN grid_areas.patrol_frequency; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.grid_areas.patrol_frequency IS '巡查频次';


--
-- Name: COLUMN grid_areas.completion_rate; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.grid_areas.completion_rate IS '完成率%';


--
-- Name: COLUMN grid_areas.risk_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.grid_areas.risk_level IS '风险等级';


--
-- Name: COLUMN grid_areas.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.grid_areas.status IS '在岗/离岗';


--
-- Name: grid_areas_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.grid_areas_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: grid_areas_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.grid_areas_id_seq OWNED BY public.grid_areas.id;


--
-- Name: grid_inspection_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.grid_inspection_records (
    id bigint NOT NULL,
    area_team character varying(100),
    upload_time character varying(64),
    inspection_date date,
    personnel_name character varying(100),
    grid_level character varying(50),
    "position" character varying(100),
    violator_name character varying(100),
    violator_gender character varying(10),
    violator_age character varying(20),
    vehicle_type character varying(100),
    report_status character varying(50),
    image_content character varying(255),
    violation_behavior text,
    violation_type_result character varying(255),
    need_rectification character varying(50),
    rectifier character varying(100),
    rectified_photo character varying(255),
    schematic character varying(255),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    client_request_id character varying(64),
    submitter_user_id integer,
    submitter_employee_id bigint,
    submitter_name character varying(100),
    town character varying(64),
    department character varying(100),
    status character varying(24) DEFAULT 'submitted'::character varying NOT NULL,
    hazard_id bigint,
    photos jsonb DEFAULT '[]'::jsonb NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    deleted_at timestamp with time zone,
    sync_revision bigint DEFAULT 1 NOT NULL,
    grid_id integer,
    marker character varying(255),
    nickname character varying(128),
    signup_today character varying(32),
    is_resubmit character varying(32),
    serial_no character varying(64),
    inspector_employee_id bigint,
    source_channel text,
    client_token text,
    submission_fingerprint text,
    attribution_status text,
    attachment_resolution_status text
);


--
-- Name: grid_inspection_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.grid_inspection_records_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: grid_inspection_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.grid_inspection_records_id_seq OWNED BY public.grid_inspection_records.id;


--
-- Name: grid_patrol_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.grid_patrol_logs (
    id bigint NOT NULL,
    grid_id bigint NOT NULL,
    grid_code character varying(32) NOT NULL,
    patrol_date date NOT NULL,
    patrol_time timestamp without time zone,
    patrol_user character varying(32) NOT NULL,
    check_items text,
    problems_found text,
    images character varying(1024),
    result character varying(16) DEFAULT '正常'::character varying,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE grid_patrol_logs; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.grid_patrol_logs IS '网格巡查日志表';


--
-- Name: COLUMN grid_patrol_logs.grid_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.grid_patrol_logs.grid_id IS '网格ID';


--
-- Name: COLUMN grid_patrol_logs.patrol_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.grid_patrol_logs.patrol_date IS '巡查日期';


--
-- Name: COLUMN grid_patrol_logs.patrol_time; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.grid_patrol_logs.patrol_time IS '巡查时间';


--
-- Name: COLUMN grid_patrol_logs.patrol_user; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.grid_patrol_logs.patrol_user IS '巡查人';


--
-- Name: COLUMN grid_patrol_logs.check_items; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.grid_patrol_logs.check_items IS '检查项JSON';


--
-- Name: COLUMN grid_patrol_logs.problems_found; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.grid_patrol_logs.problems_found IS '发现问题';


--
-- Name: COLUMN grid_patrol_logs.images; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.grid_patrol_logs.images IS '图片URL,逗号分隔';


--
-- Name: COLUMN grid_patrol_logs.result; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.grid_patrol_logs.result IS '正常/异常';


--
-- Name: grid_patrol_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.grid_patrol_logs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: grid_patrol_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.grid_patrol_logs_id_seq OWNED BY public.grid_patrol_logs.id;


--
-- Name: hazard_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hazard_attachments (
    id bigint NOT NULL,
    hazard_id bigint NOT NULL,
    filename character varying(255) NOT NULL,
    original_name character varying(255) NOT NULL,
    file_type character varying(64) DEFAULT 'document'::character varying NOT NULL,
    file_size bigint DEFAULT 0 NOT NULL,
    file_url character varying(512) NOT NULL,
    version character varying(32) DEFAULT '1.0'::character varying NOT NULL,
    uploaded_by character varying(64),
    is_latest boolean DEFAULT true NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: hazard_attachments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hazard_attachments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hazard_attachments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hazard_attachments_id_seq OWNED BY public.hazard_attachments.id;


--
-- Name: hazard_record; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hazard_record (
    id bigint NOT NULL,
    hazard_code character varying(64) NOT NULL,
    task_id bigint NOT NULL,
    record_id bigint,
    employee_id bigint NOT NULL,
    department_id bigint,
    position_id bigint,
    hazard_level character varying(20) DEFAULT 'medium'::character varying NOT NULL,
    hazard_category character varying(32) NOT NULL,
    hazard_type character varying(64),
    description text NOT NULL,
    location character varying(128),
    photos jsonb,
    evidence jsonb,
    root_cause text,
    ai_root_cause_analysis text,
    ai_suggestion text,
    ai_confidence numeric(5,2),
    responsible_id bigint NOT NULL,
    corrective_actions jsonb,
    deadline_date date NOT NULL,
    actual_completion_date date,
    status character varying(20) DEFAULT 'open'::character varying NOT NULL,
    review_status character varying(20) DEFAULT 'pending'::character varying,
    review_comment text,
    reviewer_id bigint,
    review_date date,
    is_closed boolean DEFAULT false NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    source_type character varying(32),
    source_id bigint,
    confirmed_by bigint,
    confirmed_at timestamp without time zone,
    ai_suggestions text,
    ai_risk_hint text,
    report_date timestamp without time zone,
    reported_by bigint,
    hazard_title character varying(256),
    hazard_description text
);


--
-- Name: TABLE hazard_record; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hazard_record IS 'HSE隐患记录表（Sprint5.4 v64）';


--
-- Name: COLUMN hazard_record.hazard_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.hazard_code IS '隐患编号（唯一）';


--
-- Name: COLUMN hazard_record.task_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.task_id IS '关联检查任务ID';


--
-- Name: COLUMN hazard_record.record_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.record_id IS '关联检查记录ID';


--
-- Name: COLUMN hazard_record.employee_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.employee_id IS '发现人ID（关联employee.id）';


--
-- Name: COLUMN hazard_record.department_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.department_id IS '所属部门';


--
-- Name: COLUMN hazard_record.position_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.position_id IS '发现人岗位';


--
-- Name: COLUMN hazard_record.hazard_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.hazard_level IS '隐患等级：critical/high/medium/low';


--
-- Name: COLUMN hazard_record.hazard_category; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.hazard_category IS '隐患分类：safety/health/environment/fire/equipment/process/behavior';


--
-- Name: COLUMN hazard_record.hazard_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.hazard_type IS '隐患类型';


--
-- Name: COLUMN hazard_record.description; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.description IS '隐患描述';


--
-- Name: COLUMN hazard_record.location; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.location IS '隐患位置';


--
-- Name: COLUMN hazard_record.photos; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.photos IS '隐患照片（JSONB）';


--
-- Name: COLUMN hazard_record.evidence; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.evidence IS '证据材料（JSONB）';


--
-- Name: COLUMN hazard_record.root_cause; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.root_cause IS '根本原因';


--
-- Name: COLUMN hazard_record.ai_root_cause_analysis; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.ai_root_cause_analysis IS 'AI根因分析（仅参考）';


--
-- Name: COLUMN hazard_record.ai_suggestion; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.ai_suggestion IS 'AI整改建议（仅参考）';


--
-- Name: COLUMN hazard_record.ai_confidence; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.ai_confidence IS 'AI置信度';


--
-- Name: COLUMN hazard_record.responsible_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.responsible_id IS '整改责任人ID（关联employee.id）';


--
-- Name: COLUMN hazard_record.corrective_actions; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.corrective_actions IS '整改措施（JSONB）';


--
-- Name: COLUMN hazard_record.deadline_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.deadline_date IS '整改期限';


--
-- Name: COLUMN hazard_record.actual_completion_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.actual_completion_date IS '实际完成日期';


--
-- Name: COLUMN hazard_record.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.status IS '隐患状态：open/in_progress/pending_review/closed/rejected';


--
-- Name: COLUMN hazard_record.review_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.review_status IS '复查状态：pending/passed/failed';


--
-- Name: COLUMN hazard_record.review_comment; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.review_comment IS '复查意见';


--
-- Name: COLUMN hazard_record.reviewer_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.reviewer_id IS '复查人ID';


--
-- Name: COLUMN hazard_record.review_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.review_date IS '复查日期';


--
-- Name: COLUMN hazard_record.is_closed; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.is_closed IS '是否已关闭';


--
-- Name: COLUMN hazard_record.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.is_deleted IS '软删除标识';


--
-- Name: COLUMN hazard_record.source_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.source_type IS '来源类型：inspection/report/audit/external/other';


--
-- Name: COLUMN hazard_record.source_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.source_id IS '来源记录ID';


--
-- Name: COLUMN hazard_record.confirmed_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.confirmed_by IS '确认人ID（关联employee.id）';


--
-- Name: COLUMN hazard_record.confirmed_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazard_record.confirmed_at IS '确认时间';


--
-- Name: hazard_record_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hazard_record_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hazard_record_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hazard_record_id_seq OWNED BY public.hazard_record.id;


--
-- Name: hazard_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hazard_versions (
    id bigint NOT NULL,
    hazard_id bigint NOT NULL,
    version character varying(32) NOT NULL,
    change_type character varying(32) DEFAULT 'update'::character varying NOT NULL,
    change_summary text,
    changed_by character varying(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: hazard_versions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hazard_versions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hazard_versions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hazard_versions_id_seq OWNED BY public.hazard_versions.id;


--
-- Name: hazards; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hazards (
    id bigint NOT NULL,
    no integer,
    hazard_date date,
    township character varying(32),
    category character varying(32),
    level character varying(16) DEFAULT '一般'::character varying,
    description text NOT NULL,
    location character varying(128),
    measure text,
    deadline date,
    checker character varying(128),
    responsible_dept character varying(64),
    fixer character varying(64),
    fix_date date,
    status character varying(16) DEFAULT '未完成'::character varying,
    verify_user character varying(32),
    verify_date date,
    remark character varying(512),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    checker_id integer,
    fixer_id integer,
    client_request_id character varying(64),
    source character varying(24),
    submitter_user_id integer,
    submitter_employee_id bigint,
    submitter_name character varying(100),
    submitter_dept character varying(100),
    assigned_to_employee_id bigint,
    assigned_by_employee_id bigint,
    assign_note character varying(500),
    assigned_at timestamp with time zone,
    rectify_note text,
    rectify_photos jsonb DEFAULT '[]'::jsonb NOT NULL,
    rectified_at timestamp with time zone,
    review_note character varying(500),
    review_result character varying(24),
    reviewer_employee_id bigint,
    reviewed_at timestamp with time zone,
    patrol_record_id bigint,
    ai_fill jsonb DEFAULT '{}'::jsonb NOT NULL,
    deleted_at timestamp with time zone,
    related_risk_id bigint,
    risk_level character varying(32),
    sync_revision bigint DEFAULT 1 NOT NULL,
    finder_id bigint,
    responsible_id bigint,
    corrector_id bigint,
    hazard_type character varying(64),
    grid_id bigint,
    rectification text,
    reviewer_id bigint,
    rectify_date date,
    review_date date,
    deadline_days integer DEFAULT 30,
    responsible_dept_id bigint,
    hazard_source character varying(64),
    hazard_category character varying(64),
    hazard_level character varying(32),
    post_name character varying(128),
    area character varying(128),
    related_risk_ids jsonb DEFAULT '[]'::jsonb,
    deadline_date date,
    actual_rectify_date date,
    hazard_record_id bigint,
    inspection_record_id bigint
);


--
-- Name: TABLE hazards; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hazards IS '隐患排查治理表';


--
-- Name: COLUMN hazards.no; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.no IS '隐患编号';


--
-- Name: COLUMN hazards.hazard_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.hazard_date IS '排查日期';


--
-- Name: COLUMN hazards.township; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.township IS '所属乡镇';


--
-- Name: COLUMN hazards.category; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.category IS '隐患类别';


--
-- Name: COLUMN hazards.level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.level IS '等级: 一般/较大/重大';


--
-- Name: COLUMN hazards.description; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.description IS '隐患描述';


--
-- Name: COLUMN hazards.location; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.location IS '隐患位置';


--
-- Name: COLUMN hazards.measure; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.measure IS '整改措施';


--
-- Name: COLUMN hazards.deadline; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.deadline IS '整改期限';


--
-- Name: COLUMN hazards.checker; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.checker IS '排查人';


--
-- Name: COLUMN hazards.fixer; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.fixer IS '整改负责人';


--
-- Name: COLUMN hazards.fix_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.fix_date IS '整改完成日期';


--
-- Name: COLUMN hazards.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.status IS '状态: 未完成/整改中/已完成/已逾期';


--
-- Name: COLUMN hazards.verify_user; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.verify_user IS '复核人';


--
-- Name: COLUMN hazards.checker_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.checker_id IS '检查人员关联员工ID（花名册为基石 / R1-P0-3）';


--
-- Name: COLUMN hazards.fixer_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.fixer_id IS '整改人员关联员工ID（花名册为基石 / R1-P0-3）';


--
-- Name: COLUMN hazards.hazard_record_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.hazard_record_id IS 'W4：来源检查隐患 hazard_record.id（正式隐患溯源）';


--
-- Name: COLUMN hazards.inspection_record_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hazards.inspection_record_id IS 'W4：来源检查记录 inspection_record.id';


--
-- Name: hazards_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hazards_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hazards_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hazards_id_seq OWNED BY public.hazards.id;


--
-- Name: hse_assessment_audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_assessment_audit_log (
    id bigint NOT NULL,
    module character varying(30) DEFAULT 'assessment'::character varying NOT NULL,
    operation_type character varying(30) NOT NULL,
    target_type character varying(30) NOT NULL,
    target_id bigint,
    target_desc character varying(200),
    operator_id bigint NOT NULL,
    operator_name character varying(50) NOT NULL,
    operator_role character varying(30),
    operation_detail jsonb,
    operation_reason text,
    ip_address character varying(50),
    user_agent character varying(200),
    operation_time timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_assessment_audit_log; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_assessment_audit_log IS '月度考核审计日志表（仅INSERT，禁止UPDATE/DELETE）';


--
-- Name: hse_assessment_audit_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_assessment_audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_assessment_audit_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_assessment_audit_log_id_seq OWNED BY public.hse_assessment_audit_log.id;


--
-- Name: hse_assessment_cycle; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_assessment_cycle (
    id bigint NOT NULL,
    cycle_code character varying(50) NOT NULL,
    cycle_name character varying(100) NOT NULL,
    cycle_type character varying(20) DEFAULT 'monthly'::character varying NOT NULL,
    assessment_year integer NOT NULL,
    assessment_month integer NOT NULL,
    start_time timestamp with time zone NOT NULL,
    end_time timestamp with time zone NOT NULL,
    status character varying(20) DEFAULT 'not_started'::character varying NOT NULL,
    target_count integer DEFAULT 0,
    scored_count integer DEFAULT 0,
    reviewed_count integer DEFAULT 0,
    frozen_count integer DEFAULT 0,
    created_by bigint,
    created_by_name character varying(50),
    frozen_by bigint,
    frozen_by_name character varying(50),
    frozen_at timestamp with time zone,
    remark text,
    is_deleted boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_assessment_cycle; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_assessment_cycle IS '月度考核周期表';


--
-- Name: COLUMN hse_assessment_cycle.cycle_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_cycle.cycle_code IS '周期编码：HSE-CYCLE-{YYYYMM}';


--
-- Name: COLUMN hse_assessment_cycle.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_cycle.status IS '状态：not_started/in_progress/pending_review/reviewed/frozen';


--
-- Name: hse_assessment_cycle_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_assessment_cycle_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_assessment_cycle_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_assessment_cycle_id_seq OWNED BY public.hse_assessment_cycle.id;


--
-- Name: hse_assessment_deduction; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_assessment_deduction (
    id bigint NOT NULL,
    score_id bigint NOT NULL,
    target_id bigint NOT NULL,
    cycle_id bigint NOT NULL,
    metric_id bigint NOT NULL,
    metric_code character varying(50) NOT NULL,
    deduction_item character varying(100) NOT NULL,
    deduction_type character varying(30) NOT NULL,
    deduction_source character varying(30) NOT NULL,
    source_table character varying(50),
    source_id bigint,
    source_detail jsonb,
    suggested_score numeric(6,2) NOT NULL,
    confirmed_score numeric(6,2),
    current_version integer DEFAULT 1,
    review_status character varying(20) DEFAULT 'pending'::character varying,
    review_id bigint,
    violation_level character varying(20),
    violation_date date,
    violator_id bigint,
    violator_name character varying(50),
    is_transmission boolean DEFAULT false,
    remark text,
    is_deleted boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_assessment_deduction; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_assessment_deduction IS '月度考核扣分明细表';


--
-- Name: COLUMN hse_assessment_deduction.deduction_source; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_deduction.deduction_source IS '扣分来源：auto/import/manual';


--
-- Name: hse_assessment_deduction_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_assessment_deduction_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_assessment_deduction_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_assessment_deduction_id_seq OWNED BY public.hse_assessment_deduction.id;


--
-- Name: hse_assessment_event_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_assessment_event_log (
    id bigint NOT NULL,
    event_type character varying(50) NOT NULL,
    event_key character varying(200) NOT NULL,
    payload jsonb,
    status character varying(20) DEFAULT 'pending'::character varying,
    error_message text,
    related_cycle_id bigint,
    processed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    retry_count integer DEFAULT 0 NOT NULL,
    next_retry_at timestamp with time zone,
    last_retry_at timestamp with time zone,
    claimed_at timestamp with time zone
);


--
-- Name: TABLE hse_assessment_event_log; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_assessment_event_log IS '考核联动事件处理记录表（幂等去重，禁止删除），事件成功处理后经 UPDATE 置为 success';


--
-- Name: COLUMN hse_assessment_event_log.event_key; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_event_log.event_key IS '事件唯一键，如 VIOLATION_CREATED:123，保证同一业务事件只消费一次';


--
-- Name: COLUMN hse_assessment_event_log.claimed_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_event_log.claimed_at IS 'FIX01 WP-B：事件被 Worker 原子领取（置 processing）的时间；processing 残留据此 stale 收敛。';


--
-- Name: hse_assessment_event_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_assessment_event_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_assessment_event_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_assessment_event_log_id_seq OWNED BY public.hse_assessment_event_log.id;


--
-- Name: hse_assessment_metric; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_assessment_metric (
    id bigint NOT NULL,
    metric_code character varying(50) NOT NULL,
    metric_name character varying(100) NOT NULL,
    category character varying(30) NOT NULL,
    target_post character varying(50) DEFAULT 'all'::character varying NOT NULL,
    base_score numeric(5,2) NOT NULL,
    metric_type character varying(20) NOT NULL,
    data_source character varying(100),
    calc_formula text,
    rule_config jsonb,
    weight_manager numeric(5,2),
    weight_admin numeric(5,2),
    sort_order integer DEFAULT 0,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    remark text,
    is_deleted boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_assessment_metric; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_assessment_metric IS '月度考核指标表';


--
-- Name: COLUMN hse_assessment_metric.metric_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_metric.metric_code IS '指标编码：HSE-KPI-{分类}-{序号}';


--
-- Name: COLUMN hse_assessment_metric.metric_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_metric.metric_type IS '类型：positive/negative/pass_fail/veto';


--
-- Name: hse_assessment_metric_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_assessment_metric_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_assessment_metric_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_assessment_metric_id_seq OWNED BY public.hse_assessment_metric.id;


--
-- Name: hse_assessment_metric_rule; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_assessment_metric_rule (
    id bigint NOT NULL,
    rule_name character varying(100) NOT NULL,
    metric_code character varying(50) NOT NULL,
    object_type character varying(20) DEFAULT 'all'::character varying NOT NULL,
    object_value character varying(100),
    valid_from date DEFAULT CURRENT_DATE NOT NULL,
    valid_to date,
    scale_factor numeric(4,2) DEFAULT 1.00 NOT NULL,
    priority integer DEFAULT 0 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    remark text,
    created_by bigint,
    created_by_name character varying(50),
    updated_by bigint,
    updated_by_name character varying(50),
    is_deleted boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_assessment_metric_rule; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_assessment_metric_rule IS '月度考核扣分规则表（规则层：批量权重/豁免）';


--
-- Name: COLUMN hse_assessment_metric_rule.object_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_metric_rule.object_type IS '对象维度：all/employee/grid_level/township/department';


--
-- Name: COLUMN hse_assessment_metric_rule.scale_factor; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_metric_rule.scale_factor IS '扣分力度：0=豁免 / <1 减轻 / 1 默认 / >1 加重';


--
-- Name: COLUMN hse_assessment_metric_rule.priority; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_metric_rule.priority IS '同对象维度内优先级，值大者优先（只取最高一条生效）';


--
-- Name: COLUMN hse_assessment_metric_rule.active; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_metric_rule.active IS '结构性开关：FALSE 即停用保留记录';


--
-- Name: hse_assessment_metric_rule_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_assessment_metric_rule_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_assessment_metric_rule_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_assessment_metric_rule_id_seq OWNED BY public.hse_assessment_metric_rule.id;


--
-- Name: hse_assessment_plan; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_assessment_plan (
    id bigint NOT NULL,
    module_code character varying(50) NOT NULL,
    version_no character varying(20) NOT NULL,
    name character varying(100) NOT NULL,
    period_start date NOT NULL,
    period_end date NOT NULL,
    freq_type character varying(20) NOT NULL,
    stat_day character varying(20) NOT NULL,
    status character varying(20) DEFAULT 'draft'::character varying NOT NULL,
    created_by integer,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now(),
    CONSTRAINT hse_assessment_plan_freq_type_check CHECK (((freq_type)::text = ANY ((ARRAY['half-month'::character varying, 'month'::character varying, 'quarter'::character varying])::text[]))),
    CONSTRAINT hse_assessment_plan_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'draft'::character varying, 'expired'::character varying])::text[])))
);


--
-- Name: hse_assessment_plan_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_assessment_plan_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_assessment_plan_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_assessment_plan_id_seq OWNED BY public.hse_assessment_plan.id;


--
-- Name: hse_assessment_plan_item; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_assessment_plan_item (
    id bigint NOT NULL,
    plan_id bigint NOT NULL,
    item_name character varying(50) NOT NULL,
    weight numeric(5,1) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    CONSTRAINT hse_assessment_plan_item_weight_check CHECK (((weight > (0)::numeric) AND (weight <= (100)::numeric)))
);


--
-- Name: hse_assessment_plan_item_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_assessment_plan_item_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_assessment_plan_item_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_assessment_plan_item_id_seq OWNED BY public.hse_assessment_plan_item.id;


--
-- Name: hse_assessment_rule; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_assessment_rule (
    id bigint NOT NULL,
    rule_code character varying(50) NOT NULL,
    rule_name character varying(200) NOT NULL,
    category character varying(100) NOT NULL,
    metric_code character varying(50),
    indicator_name character varying(200),
    item_name character varying(300),
    source_table character varying(50),
    trigger_type character varying(20) DEFAULT 'auto'::character varying NOT NULL,
    deduct_type character varying(20) DEFAULT 'fixed'::character varying NOT NULL,
    deduct_score numeric(6,2) DEFAULT 0,
    max_deduct numeric(6,2),
    deduct_config jsonb,
    transmission_config jsonb,
    condition_mode character varying(20) DEFAULT 'simple'::character varying NOT NULL,
    condition_expr jsonb,
    scope_config jsonb,
    cycle_type character varying(20) DEFAULT 'monthly'::character varying NOT NULL,
    priority integer DEFAULT 10 NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    valid_from date DEFAULT CURRENT_DATE NOT NULL,
    valid_to date,
    status character varying(20) DEFAULT 'enabled'::character varying NOT NULL,
    remark text,
    created_by bigint,
    created_by_name character varying(50),
    is_deleted boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_assessment_rule; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_assessment_rule IS '考核扣分规则库主表（一期：固定/累计/明细/阶梯四种扣分方式）';


--
-- Name: COLUMN hse_assessment_rule.deduct_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_rule.deduct_type IS '扣分方式：fixed 固定 / cumulative 累计（次数×单次）/ detail 明细查表（hse_rule_detail）/ tiered 阶梯（deduct_config.tiers）';


--
-- Name: COLUMN hse_assessment_rule.condition_mode; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_rule.condition_mode IS '条件模式：simple 条件行 hse_rule_condition / advanced 条件 JSON 树 condition_expr';


--
-- Name: COLUMN hse_assessment_rule.priority; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_rule.priority IS '命中优先级，值大者优先；否决规则优先级另行固定在 100（见 veto 表）';


--
-- Name: COLUMN hse_assessment_rule.version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_rule.version IS '行内版本号，每次配置更新 +1，扣分结果表存规则快照（rule_snapshot）';


--
-- Name: hse_assessment_rule_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_assessment_rule_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_assessment_rule_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_assessment_rule_id_seq OWNED BY public.hse_assessment_rule.id;


--
-- Name: hse_assessment_score; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_assessment_score (
    id bigint NOT NULL,
    target_id bigint NOT NULL,
    cycle_id bigint NOT NULL,
    metric_id bigint,
    metric_code character varying(50) NOT NULL,
    raw_value numeric(10,2),
    raw_value_desc character varying(200),
    deduction_total numeric(6,2) DEFAULT 0,
    original_score numeric(6,2),
    final_score numeric(6,2),
    is_auto boolean DEFAULT true,
    is_manual boolean DEFAULT false,
    manual_input numeric(6,2),
    data_sources jsonb,
    review_status character varying(20) DEFAULT 'pending'::character varying,
    calc_time timestamp with time zone,
    calc_duration integer,
    remark text,
    is_deleted boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_assessment_score; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_assessment_score IS '月度考核评分记录表';


--
-- Name: hse_assessment_score_detail; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_assessment_score_detail (
    id bigint NOT NULL,
    cycle_id bigint NOT NULL,
    target_id bigint NOT NULL,
    employee_id bigint,
    employee_name character varying(50),
    rule_id bigint NOT NULL,
    rule_code character varying(50) NOT NULL,
    rule_version integer NOT NULL,
    detail_id bigint,
    rule_snapshot jsonb,
    source_table character varying(50),
    source_id character varying(50),
    event_payload jsonb,
    deduct_score numeric(6,2) NOT NULL,
    is_transmission boolean DEFAULT false,
    transmission_from bigint,
    review_status character varying(20) DEFAULT 'pending'::character varying,
    confirmed_score numeric(6,2),
    occur_date date,
    is_deleted boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_assessment_score_detail; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_assessment_score_detail IS '扣分规则引擎结果表（每条规则命中一行，含版本快照 rule_snapshot，审计可查历史口径）';


--
-- Name: hse_assessment_score_detail_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_assessment_score_detail_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_assessment_score_detail_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_assessment_score_detail_id_seq OWNED BY public.hse_assessment_score_detail.id;


--
-- Name: hse_assessment_score_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_assessment_score_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_assessment_score_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_assessment_score_id_seq OWNED BY public.hse_assessment_score.id;


--
-- Name: hse_assessment_target; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_assessment_target (
    id bigint NOT NULL,
    cycle_id bigint NOT NULL,
    employee_id bigint NOT NULL,
    employee_code character varying(50),
    employee_name character varying(50) NOT NULL,
    "position" character varying(50) NOT NULL,
    township character varying(50),
    department character varying(50),
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    score_auto numeric(6,2),
    score_manual numeric(6,2),
    score_bonus numeric(6,2),
    score_total numeric(6,2),
    grade character varying(5),
    rank_township integer,
    rank_all integer,
    is_rejected boolean DEFAULT false,
    reject_type character varying(50),
    reject_reason text,
    review_status character varying(20) DEFAULT 'pending'::character varying,
    review_progress integer DEFAULT 0,
    score_version integer DEFAULT 1,
    appeal_status character varying(20) DEFAULT 'none'::character varying,
    reviewed_by bigint,
    reviewed_at timestamp with time zone,
    submitted_at timestamp with time zone,
    is_deleted boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_assessment_target; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_assessment_target IS '月度考核对象表（仅乡镇经理+管理员）';


--
-- Name: COLUMN hse_assessment_target."position"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_target."position" IS '岗位：乡镇作业中心经理/管理员';


--
-- Name: COLUMN hse_assessment_target.review_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_target.review_status IS '审核状态：pending/approved/rejected';


--
-- Name: hse_assessment_target_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_assessment_target_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_assessment_target_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_assessment_target_id_seq OWNED BY public.hse_assessment_target.id;


--
-- Name: hse_assessment_veto_rule; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_assessment_veto_rule (
    id bigint NOT NULL,
    rule_code character varying(50) NOT NULL,
    rule_name character varying(200) NOT NULL,
    category character varying(100) DEFAULT '否决项'::character varying NOT NULL,
    event_type character varying(50),
    trigger_config jsonb,
    result_expr character varying(100) DEFAULT 'score=0'::character varying NOT NULL,
    priority integer DEFAULT 100 NOT NULL,
    valid_from date DEFAULT CURRENT_DATE NOT NULL,
    valid_to date,
    status character varying(20) DEFAULT 'enabled'::character varying NOT NULL,
    remark text,
    created_by bigint,
    created_by_name character varying(50),
    is_deleted boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_assessment_veto_rule; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_assessment_veto_rule IS '考核否决规则表（独立于扣分规则，优先级固定 100，执行顺序最先；命中即总分 0）';


--
-- Name: COLUMN hse_assessment_veto_rule.result_expr; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_assessment_veto_rule.result_expr IS '否决结果：默认 score=0（本月考核分数为 0）';


--
-- Name: hse_assessment_veto_rule_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_assessment_veto_rule_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_assessment_veto_rule_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_assessment_veto_rule_id_seq OWNED BY public.hse_assessment_veto_rule.id;


--
-- Name: hse_batch_import_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_batch_import_items (
    id bigint NOT NULL,
    task_id bigint NOT NULL,
    seq_no integer NOT NULL,
    original_name character varying(256) NOT NULL,
    storage_name character varying(128),
    file_path character varying(512),
    file_size bigint DEFAULT 0,
    file_type character varying(32),
    mime_type character varying(128),
    file_hash character varying(64),
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    precheck_status character varying(20) DEFAULT 'pending'::character varying,
    precheck_message text,
    target_table character varying(64),
    target_id bigint,
    error_code character varying(32),
    error_message text,
    retry_count integer DEFAULT 0 NOT NULL,
    max_retry integer DEFAULT 3 NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    prechecked_at timestamp without time zone,
    started_at timestamp without time zone,
    completed_at timestamp without time zone,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE hse_batch_import_items; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_batch_import_items IS 'HSE 批量导入明细表';


--
-- Name: COLUMN hse_batch_import_items.task_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_items.task_id IS '关联任务 ID';


--
-- Name: COLUMN hse_batch_import_items.seq_no; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_items.seq_no IS '文件序号';


--
-- Name: COLUMN hse_batch_import_items.file_hash; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_items.file_hash IS '文件 SHA-256，用于重复检测';


--
-- Name: COLUMN hse_batch_import_items.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_items.status IS '明细状态: pending/prechecking/prechecked/invalid/duplicate/processing/success/failed/skipped/retrying';


--
-- Name: COLUMN hse_batch_import_items.precheck_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_items.precheck_status IS '预检查状态: pending/passed/failed';


--
-- Name: COLUMN hse_batch_import_items.precheck_message; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_items.precheck_message IS '预检查说明';


--
-- Name: COLUMN hse_batch_import_items.target_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_items.target_id IS '落库目标记录 ID（仅逻辑关联，不加外键）';


--
-- Name: COLUMN hse_batch_import_items.error_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_items.error_code IS '错误码: DUP_FILE/INVALID_TYPE/INVALID_SIGNATURE/OVERSIZE/BIZ_ERROR/PARSE_ERROR/DB_ERROR/UNKNOWN';


--
-- Name: hse_batch_import_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_batch_import_items_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_batch_import_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_batch_import_items_id_seq OWNED BY public.hse_batch_import_items.id;


--
-- Name: hse_batch_import_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_batch_import_tasks (
    id bigint NOT NULL,
    task_no character varying(32) NOT NULL,
    import_type character varying(32) NOT NULL,
    import_version character varying(20) DEFAULT 'v1.0'::character varying,
    enterprise_id bigint,
    department_id bigint,
    business_scope jsonb DEFAULT '{}'::jsonb,
    total_count integer DEFAULT 0 NOT NULL,
    success_count integer DEFAULT 0 NOT NULL,
    fail_count integer DEFAULT 0 NOT NULL,
    pending_count integer DEFAULT 0 NOT NULL,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    precheck_result jsonb DEFAULT '{}'::jsonb,
    progress integer DEFAULT 0 NOT NULL,
    file_storage_dir character varying(512),
    result_summary jsonb DEFAULT '{}'::jsonb,
    error_message text,
    created_by character varying(64) NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    prechecked_at timestamp without time zone,
    confirmed_at timestamp without time zone,
    started_at timestamp without time zone,
    completed_at timestamp without time zone,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    module character varying(32) DEFAULT NULL::character varying
);


--
-- Name: TABLE hse_batch_import_tasks; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_batch_import_tasks IS 'HSE 批量导入任务主表';


--
-- Name: COLUMN hse_batch_import_tasks.task_no; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_tasks.task_no IS '任务编号，业务可读';


--
-- Name: COLUMN hse_batch_import_tasks.import_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_tasks.import_type IS '导入类型: document/standard_clause/safety_record';


--
-- Name: COLUMN hse_batch_import_tasks.import_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_tasks.import_version IS '导入模板版本: v1.0';


--
-- Name: COLUMN hse_batch_import_tasks.enterprise_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_tasks.enterprise_id IS '企业ID，支持集团-区域-企业数据隔离';


--
-- Name: COLUMN hse_batch_import_tasks.department_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_tasks.department_id IS '部门ID，支持部门数据隔离';


--
-- Name: COLUMN hse_batch_import_tasks.business_scope; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_tasks.business_scope IS '业务范围: {categoryId, enterpriseId, department, ...}';


--
-- Name: COLUMN hse_batch_import_tasks.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_tasks.status IS '任务状态: pending/prechecking/prechecked/confirmed/processing/completed/failed/cancelled';


--
-- Name: COLUMN hse_batch_import_tasks.precheck_result; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_tasks.precheck_result IS '预检查结果: {validCount, invalidCount, dupCount, items: [...]}';


--
-- Name: COLUMN hse_batch_import_tasks.progress; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_tasks.progress IS '进度百分比 0-100';


--
-- Name: COLUMN hse_batch_import_tasks.file_storage_dir; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_tasks.file_storage_dir IS '本次导入文件的临时存储目录';


--
-- Name: COLUMN hse_batch_import_tasks.result_summary; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_tasks.result_summary IS '结果汇总: {byErrorType: {...}, byCategory: {...}}';


--
-- Name: COLUMN hse_batch_import_tasks.error_message; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_tasks.error_message IS '任务级错误信息';


--
-- Name: COLUMN hse_batch_import_tasks.created_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_tasks.created_by IS '创建人';


--
-- Name: COLUMN hse_batch_import_tasks.module; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_batch_import_tasks.module IS '业务模块编码：objectives/standards/risk/hazards/site/personnel/training/emergency/insurance/overview/system';


--
-- Name: hse_batch_import_tasks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_batch_import_tasks_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_batch_import_tasks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_batch_import_tasks_id_seq OWNED BY public.hse_batch_import_tasks.id;


--
-- Name: hse_bonus_rule; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_bonus_rule (
    id bigint NOT NULL,
    rule_code character varying(50) NOT NULL,
    rule_name character varying(200) NOT NULL,
    category character varying(100) DEFAULT '加分项'::character varying NOT NULL,
    bonus_type character varying(20) DEFAULT 'fixed'::character varying NOT NULL,
    bonus_score numeric(6,2) NOT NULL,
    tier_config jsonb,
    max_bonus numeric(6,2),
    max_count integer,
    distribution character varying(50),
    valid_from date DEFAULT CURRENT_DATE NOT NULL,
    valid_to date,
    status character varying(20) DEFAULT 'enabled'::character varying NOT NULL,
    remark text,
    created_by bigint,
    created_by_name character varying(50),
    is_deleted boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_bonus_rule; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_bonus_rule IS '考核加分规则表（独立于扣分规则，执行顺序在扣分之后，受 max_bonus/max_count 上限约束）';


--
-- Name: hse_bonus_rule_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_bonus_rule_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_bonus_rule_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_bonus_rule_id_seq OWNED BY public.hse_bonus_rule.id;


--
-- Name: hse_business_help; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_business_help (
    id bigint NOT NULL,
    menu_code character varying(64) NOT NULL,
    title character varying(256) NOT NULL,
    content text,
    field_description text,
    calculate_rule text,
    generate_rule text,
    relation_rule text,
    permission_rule text,
    version character varying(32) DEFAULT '1.0'::character varying,
    status character varying(20) DEFAULT 'active'::character varying,
    sort_order integer DEFAULT 0,
    remark character varying(512),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    created_by bigint,
    updated_by bigint,
    is_deleted boolean DEFAULT false
);


--
-- Name: TABLE hse_business_help; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_business_help IS 'HSE业务知识库 - 菜单帮助说明表';


--
-- Name: COLUMN hse_business_help.menu_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_business_help.menu_code IS '菜单编码（关联menu-codes.json）';


--
-- Name: COLUMN hse_business_help.title; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_business_help.title IS '帮助标题';


--
-- Name: COLUMN hse_business_help.content; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_business_help.content IS '帮助内容（Markdown/HTML）';


--
-- Name: COLUMN hse_business_help.field_description; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_business_help.field_description IS '字段说明';


--
-- Name: COLUMN hse_business_help.calculate_rule; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_business_help.calculate_rule IS '计算规则说明';


--
-- Name: COLUMN hse_business_help.generate_rule; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_business_help.generate_rule IS '生成规则说明';


--
-- Name: COLUMN hse_business_help.relation_rule; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_business_help.relation_rule IS '关联规则说明';


--
-- Name: COLUMN hse_business_help.permission_rule; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_business_help.permission_rule IS '权限规则说明';


--
-- Name: COLUMN hse_business_help.version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_business_help.version IS '版本号';


--
-- Name: COLUMN hse_business_help.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_business_help.status IS '状态: active/inactive';


--
-- Name: COLUMN hse_business_help.sort_order; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_business_help.sort_order IS '排序号';


--
-- Name: hse_business_help_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_business_help_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_business_help_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_business_help_id_seq OWNED BY public.hse_business_help.id;


--
-- Name: hse_control_measures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_control_measures (
    id bigint NOT NULL,
    measure_code character varying(64) NOT NULL,
    risk_factor_id bigint NOT NULL,
    type character varying(32) NOT NULL,
    name character varying(255) NOT NULL,
    content text,
    responsible_person_id bigint,
    responsible_person_name character varying(64),
    department_id bigint,
    frequency character varying(32),
    is_active boolean DEFAULT true,
    effectiveness_score numeric(4,2),
    created_by bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    inspection_plan_id bigint
);


--
-- Name: TABLE hse_control_measures; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_control_measures IS '控制措施表';


--
-- Name: hse_control_measures_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_control_measures_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_control_measures_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_control_measures_id_seq OWNED BY public.hse_control_measures.id;


--
-- Name: hse_deduction_adjustment; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_deduction_adjustment (
    id bigint NOT NULL,
    deduction_id bigint NOT NULL,
    target_id bigint NOT NULL,
    version_no integer NOT NULL,
    old_score numeric(6,2),
    new_score numeric(6,2) NOT NULL,
    operation_type character varying(30) NOT NULL,
    adjustment_reason text NOT NULL,
    adjusted_by bigint NOT NULL,
    adjusted_by_name character varying(50) NOT NULL,
    adjusted_at timestamp with time zone DEFAULT now() NOT NULL,
    reviewed_by bigint,
    reviewed_by_name character varying(50),
    reviewed_at timestamp with time zone,
    related_event_id bigint,
    related_event_type character varying(30),
    is_current boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_deduction_adjustment; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_deduction_adjustment IS '扣分调整记录表（仅INSERT，禁止UPDATE/DELETE）';


--
-- Name: hse_deduction_adjustment_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_deduction_adjustment_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_deduction_adjustment_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_deduction_adjustment_id_seq OWNED BY public.hse_deduction_adjustment.id;


--
-- Name: hse_driver_inspection_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_driver_inspection_records (
    id bigint NOT NULL,
    employee_id bigint NOT NULL,
    employee_name character varying(64),
    vehicle_no character varying(32),
    inspection_date date NOT NULL,
    inspection_type character varying(64) NOT NULL,
    inspection_items text,
    result character varying(32) NOT NULL,
    problems_found character varying(512),
    rectification_status character varying(32) DEFAULT '未整改'::character varying,
    rectification_desc text,
    inspector_name character varying(64),
    remark text,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: hse_driver_inspection_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_driver_inspection_records_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_driver_inspection_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_driver_inspection_records_id_seq OWNED BY public.hse_driver_inspection_records.id;


--
-- Name: hse_employee_org; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_employee_org (
    id bigint NOT NULL,
    employee_id bigint NOT NULL,
    group_id bigint,
    region_id bigint,
    enterprise_id bigint,
    project_id bigint,
    team_id bigint,
    org_path character varying(500),
    position_id bigint,
    supervisor_id bigint,
    start_date date NOT NULL,
    end_date date,
    status character varying(20) DEFAULT '在职'::character varying NOT NULL,
    is_current boolean DEFAULT true NOT NULL,
    change_reason character varying(200),
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    is_deprecated boolean DEFAULT false
);


--
-- Name: TABLE hse_employee_org; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_employee_org IS '人员组织关系（支持调岗流程，is_current标识当前记录）';


--
-- Name: COLUMN hse_employee_org.org_path; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_employee_org.org_path IS '组织路径快照: /集团名/区域名/企业名/项目名/班组名（历史记录不可变）';


--
-- Name: COLUMN hse_employee_org.is_current; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_employee_org.is_current IS '是否当前记录（一个员工同时只有一条 is_current=true）';


--
-- Name: COLUMN hse_employee_org.is_deprecated; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_employee_org.is_deprecated IS '是否已废弃（V2.1新关系模型启用后标记为true）';


--
-- Name: hse_employee_org_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_employee_org_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_employee_org_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_employee_org_id_seq OWNED BY public.hse_employee_org.id;


--
-- Name: hse_employee_relation; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_employee_relation (
    id bigint NOT NULL,
    employee_id bigint NOT NULL,
    org_unit_id bigint NOT NULL,
    operation_unit_id bigint,
    position_id bigint,
    supervisor_id bigint,
    is_current boolean DEFAULT true NOT NULL,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    start_date date,
    end_date date,
    is_primary boolean DEFAULT true NOT NULL,
    remark character varying(256),
    created_by character varying(64),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE hse_employee_relation; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_employee_relation IS 'HSE V2.1 人员-组织-作业单元关系表';


--
-- Name: COLUMN hse_employee_relation.employee_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_employee_relation.employee_id IS '员工ID（关联employee.id）';


--
-- Name: COLUMN hse_employee_relation.org_unit_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_employee_relation.org_unit_id IS '管理组织ID（关联hse_org_unit.id）';


--
-- Name: COLUMN hse_employee_relation.operation_unit_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_employee_relation.operation_unit_id IS '作业单元ID（关联hse_operation_unit.id，可为NULL）';


--
-- Name: COLUMN hse_employee_relation.position_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_employee_relation.position_id IS '岗位ID（关联position.id）';


--
-- Name: COLUMN hse_employee_relation.supervisor_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_employee_relation.supervisor_id IS '直接上级ID（关联employee.id）';


--
-- Name: COLUMN hse_employee_relation.is_current; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_employee_relation.is_current IS '是否当前有效关系';


--
-- Name: COLUMN hse_employee_relation.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_employee_relation.status IS '状态: active/leave/transfer/pending';


--
-- Name: COLUMN hse_employee_relation.start_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_employee_relation.start_date IS '关系开始日期';


--
-- Name: COLUMN hse_employee_relation.end_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_employee_relation.end_date IS '关系结束日期';


--
-- Name: COLUMN hse_employee_relation.is_primary; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_employee_relation.is_primary IS '是否主岗（支持一人多岗）';


--
-- Name: COLUMN hse_employee_relation.remark; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_employee_relation.remark IS '备注';


--
-- Name: COLUMN hse_employee_relation.created_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_employee_relation.created_by IS '创建人';


--
-- Name: hse_employee_relation_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_employee_relation_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_employee_relation_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_employee_relation_id_seq OWNED BY public.hse_employee_relation.id;


--
-- Name: hse_employee_risk_snapshot; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_employee_risk_snapshot (
    id bigint NOT NULL,
    employee_id bigint NOT NULL,
    snapshot_date date NOT NULL,
    total_score numeric(5,1),
    risk_level character varying(20),
    dimension_scores jsonb,
    dimension_details jsonb,
    calculated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    is_deleted boolean DEFAULT false
);


--
-- Name: TABLE hse_employee_risk_snapshot; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_employee_risk_snapshot IS '员工风险评分快照';


--
-- Name: hse_employee_risk_snapshot_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_employee_risk_snapshot_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_employee_risk_snapshot_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_employee_risk_snapshot_id_seq OWNED BY public.hse_employee_risk_snapshot.id;


--
-- Name: hse_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_events (
    id bigint NOT NULL,
    event_code character varying(64) NOT NULL,
    event_type character varying(32) NOT NULL,
    source_table character varying(64) NOT NULL,
    source_id bigint NOT NULL,
    title character varying(255) NOT NULL,
    severity character varying(16) DEFAULT 'minor'::character varying NOT NULL,
    status character varying(32) DEFAULT 'open'::character varying NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    department_id bigint,
    personnel_id bigint,
    vehicle_id bigint,
    risk_source_id bigint,
    parent_event_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    business_area character varying(64),
    risk_level_snapshot character varying(16),
    task_id bigint,
    auto_generated boolean DEFAULT false
);


--
-- Name: TABLE hse_events; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_events IS '统一安全事件表 - HSE数据中心核心';


--
-- Name: COLUMN hse_events.event_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_events.event_code IS '事件编号 SE-YYYYMMDD-NNNNN';


--
-- Name: COLUMN hse_events.event_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_events.event_type IS '事件类型 hazard/accident/violation/patrol_alert/iot_alert/training_anomaly/risk_anomaly';


--
-- Name: COLUMN hse_events.source_table; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_events.source_table IS '源业务表名';


--
-- Name: COLUMN hse_events.source_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_events.source_id IS '源业务表记录ID';


--
-- Name: COLUMN hse_events.severity; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_events.severity IS '严重等级 critical/major/minor/info';


--
-- Name: COLUMN hse_events.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_events.status IS '事件状态 open/processing/resolved/closed';


--
-- Name: hse_inspection_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_inspection_plans (
    id bigint NOT NULL,
    plan_code character varying(64) NOT NULL,
    plan_name character varying(255) NOT NULL,
    risk_source_id bigint,
    department_id bigint,
    cycle_type character varying(32) DEFAULT 'monthly'::character varying NOT NULL,
    start_date date NOT NULL,
    end_date date,
    status character varying(32) DEFAULT 'active'::character varying NOT NULL,
    created_by bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE hse_inspection_plans; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_inspection_plans IS '检查计划表';


--
-- Name: COLUMN hse_inspection_plans.cycle_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_inspection_plans.cycle_type IS '周期类型 daily/weekly/monthly/quarterly/annual';


--
-- Name: hse_risk_factors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_risk_factors (
    id bigint NOT NULL,
    factor_code character varying(64) NOT NULL,
    risk_source_id bigint NOT NULL,
    name character varying(255) NOT NULL,
    category character varying(64),
    description text,
    possibility character varying(16),
    severity_level character varying(16),
    exposure character varying(16),
    risk_value numeric(6,2),
    risk_level character varying(16),
    is_controlled boolean DEFAULT false,
    created_by bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    risk_object_id bigint
);


--
-- Name: TABLE hse_risk_factors; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_risk_factors IS '危险因素表';


--
-- Name: hse_risk_objects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_risk_objects (
    id bigint NOT NULL,
    object_name character varying(255) NOT NULL,
    object_type character varying(64) NOT NULL,
    department_id bigint,
    location character varying(255),
    description text,
    risk_level character varying(16),
    is_active boolean DEFAULT true,
    created_by bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE hse_risk_objects; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_risk_objects IS '风险对象表';


--
-- Name: COLUMN hse_risk_objects.object_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_risk_objects.object_type IS '对象类型 facility/equipment/process/area/person';


--
-- Name: risk_sources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.risk_sources (
    id bigint NOT NULL,
    source_id character varying(32),
    name character varying(128) NOT NULL,
    type character varying(64),
    category character varying(64),
    location character varying(256),
    accident_type character varying(64),
    level character varying(16) DEFAULT '四级'::character varying,
    measures text,
    emergency text,
    lat double precision,
    lng double precision,
    area character varying(128),
    sheet character varying(128),
    polygon jsonb DEFAULT '[]'::jsonb,
    status character varying(16) DEFAULT '正常'::character varying,
    is_deleted boolean DEFAULT false NOT NULL,
    data_period date,
    source_file_id integer,
    import_job_id uuid,
    row_hash character(64),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    assessment_date date,
    review_cycle integer DEFAULT 12,
    last_hazard_check_date date,
    hazard_count integer DEFAULT 0,
    responsible_dept character varying(128),
    responsible_person character varying(64),
    responsible_person_id bigint,
    job_name character varying(128),
    job_type character varying(64),
    post_name character varying(128),
    assessment_method character varying(64),
    assessment_score numeric(10,2),
    control_measures jsonb DEFAULT '{}'::jsonb,
    responsible_dept_id bigint
);


--
-- Name: TABLE risk_sources; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.risk_sources IS '风险源管控表（替代前端内存存储）';


--
-- Name: COLUMN risk_sources.source_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.risk_sources.source_id IS '前端ID 如 R001';


--
-- Name: COLUMN risk_sources.name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.risk_sources.name IS '风险源名称';


--
-- Name: COLUMN risk_sources.type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.risk_sources.type IS '风险类型';


--
-- Name: COLUMN risk_sources.category; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.risk_sources.category IS '分类';


--
-- Name: COLUMN risk_sources.location; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.risk_sources.location IS '位置描述';


--
-- Name: COLUMN risk_sources.accident_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.risk_sources.accident_type IS '事故类型';


--
-- Name: COLUMN risk_sources.level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.risk_sources.level IS '风险等级: 一级/二级/三级/四级';


--
-- Name: COLUMN risk_sources.measures; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.risk_sources.measures IS '管控措施';


--
-- Name: COLUMN risk_sources.emergency; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.risk_sources.emergency IS '应急措施';


--
-- Name: COLUMN risk_sources.lat; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.risk_sources.lat IS '纬度';


--
-- Name: COLUMN risk_sources.lng; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.risk_sources.lng IS '经度';


--
-- Name: COLUMN risk_sources.area; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.risk_sources.area IS '所属区域';


--
-- Name: COLUMN risk_sources.sheet; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.risk_sources.sheet IS '所属表';


--
-- Name: COLUMN risk_sources.polygon; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.risk_sources.polygon IS '多边形坐标';


--
-- Name: COLUMN risk_sources.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.risk_sources.status IS '状态';


--
-- Name: hse_event_chain_view; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.hse_event_chain_view AS
 WITH RECURSIVE event_chain AS (
         SELECT e.id AS event_id,
            e.event_code,
            e.event_type,
            e.title,
            e.severity,
            e.status,
            e.occurred_at,
            e.source_table,
            e.source_id,
            e.risk_source_id,
            e.parent_event_id,
            e.department_id,
            e.created_at,
            0 AS depth,
            ARRAY[e.id] AS path,
            jsonb_build_object('type', e.event_type, 'code', e.event_code, 'title', e.title, 'severity', e.severity, 'status', e.status, 'occurred_at', e.occurred_at, 'source_table', e.source_table, 'source_id', e.source_id) AS node_data
           FROM public.hse_events e
          WHERE (e.is_deleted = false)
        UNION ALL
         SELECT e.id AS event_id,
            e.event_code,
            e.event_type,
            e.title,
            e.severity,
            e.status,
            e.occurred_at,
            e.source_table,
            e.source_id,
            e.risk_source_id,
            e.parent_event_id,
            e.department_id,
            e.created_at,
            (ec_1.depth + 1) AS depth,
            (ec_1.path || e.id) AS path,
            jsonb_build_object('type', e.event_type, 'code', e.event_code, 'title', e.title, 'severity', e.severity, 'status', e.status, 'occurred_at', e.occurred_at, 'source_table', e.source_table, 'source_id', e.source_id) AS node_data
           FROM (public.hse_events e
             JOIN event_chain ec_1 ON ((e.parent_event_id = ec_1.event_id)))
          WHERE ((e.is_deleted = false) AND (e.id <> ALL (ec_1.path)))
        )
 SELECT ec.event_id,
    ec.event_code,
    ec.event_type,
    ec.title,
    ec.severity,
    ec.status,
    ec.occurred_at,
    ec.source_table,
    ec.source_id,
    ec.risk_source_id,
    ec.parent_event_id,
    ec.department_id,
    ec.depth,
    ec.path,
    ec.node_data,
    rf.factor_code,
    rf.name AS risk_factor_name,
    rf.risk_level AS factor_risk_level,
    cm.measure_code,
    cm.name AS measure_name,
    cm.type AS measure_type,
    ip.plan_code,
    ip.plan_name,
    ip.cycle_type,
    ro.object_name,
    ro.object_type,
    r.source_id AS risk_source_code,
    r.name AS risk_source_name,
    r.level AS risk_source_level,
    d.name AS department_name
   FROM ((((((event_chain ec
     LEFT JOIN public.hse_risk_factors rf ON ((ec.risk_source_id = rf.risk_source_id)))
     LEFT JOIN public.hse_control_measures cm ON ((rf.id = cm.risk_factor_id)))
     LEFT JOIN public.hse_inspection_plans ip ON (((cm.inspection_plan_id = ip.id) OR (ec.source_id = ip.id))))
     LEFT JOIN public.hse_risk_objects ro ON ((rf.risk_object_id = ro.id)))
     LEFT JOIN public.risk_sources r ON ((ec.risk_source_id = r.id)))
     LEFT JOIN public.departments d ON ((ec.department_id = d.id)))
  ORDER BY ec.depth, ec.occurred_at;


--
-- Name: VIEW hse_event_chain_view; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.hse_event_chain_view IS 'HSE闭环查询视图 - 风险→措施→检查→隐患→整改→复查';


--
-- Name: hse_event_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_event_links (
    id bigint NOT NULL,
    from_event_id bigint NOT NULL,
    to_event_id bigint NOT NULL,
    link_type character varying(32) NOT NULL,
    description text,
    created_by bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_event_links; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_event_links IS '事件关联关系表';


--
-- Name: COLUMN hse_event_links.link_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_event_links.link_type IS '关联类型 triggered_by/led_to/caused_by/related_to/derived_from';


--
-- Name: hse_event_links_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_event_links_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_event_links_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_event_links_id_seq OWNED BY public.hse_event_links.id;


--
-- Name: hse_event_timeline; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_event_timeline (
    id bigint NOT NULL,
    event_id bigint NOT NULL,
    action character varying(64) NOT NULL,
    actor_id bigint,
    actor_name character varying(64),
    from_status character varying(32),
    to_status character varying(32),
    comment text,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_event_timeline; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_event_timeline IS '事件处置时间线';


--
-- Name: hse_event_timeline_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_event_timeline_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_event_timeline_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_event_timeline_id_seq OWNED BY public.hse_event_timeline.id;


--
-- Name: hse_events_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_events_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_events_id_seq OWNED BY public.hse_events.id;


--
-- Name: hse_responsibility_area; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_responsibility_area (
    id bigint NOT NULL,
    area_name character varying(128) NOT NULL,
    area_code character varying(64) NOT NULL,
    area_type character varying(32) DEFAULT 'township'::character varying,
    org_unit_id bigint,
    parent_id bigint,
    boundary_desc character varying(512),
    area_order integer DEFAULT 0,
    status character varying(20) DEFAULT 'active'::character varying,
    remark character varying(256),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    created_by bigint,
    updated_by bigint,
    is_deleted boolean DEFAULT false
);


--
-- Name: TABLE hse_responsibility_area; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_responsibility_area IS 'HSE 责任区域表（网格责任区域管理）';


--
-- Name: COLUMN hse_responsibility_area.area_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility_area.area_name IS '区域名称';


--
-- Name: COLUMN hse_responsibility_area.area_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility_area.area_code IS '区域编码';


--
-- Name: COLUMN hse_responsibility_area.area_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility_area.area_type IS '区域类型: township=乡镇, area=片区, team=班组, station=转运站';


--
-- Name: COLUMN hse_responsibility_area.org_unit_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility_area.org_unit_id IS '所属管理组织ID';


--
-- Name: COLUMN hse_responsibility_area.parent_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility_area.parent_id IS '上级区域ID';


--
-- Name: COLUMN hse_responsibility_area.boundary_desc; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility_area.boundary_desc IS '边界描述';


--
-- Name: COLUMN hse_responsibility_area.area_order; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility_area.area_order IS '排序号';


--
-- Name: hse_grid_area; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.hse_grid_area AS
 SELECT id,
    area_name,
    area_code,
    area_type,
    org_unit_id,
    parent_id,
    boundary_desc,
    area_order,
    status,
    remark,
    created_at,
    updated_at,
    is_deleted
   FROM public.hse_responsibility_area
  WHERE (is_deleted = false);


--
-- Name: hse_grid_inspection_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_grid_inspection_records (
    id bigint NOT NULL,
    record_no character varying(64),
    inspector_name character varying(64),
    inspector_id bigint,
    dept_name character varying(128),
    grid_name character varying(128),
    inspection_date date,
    location character varying(255),
    inspection_type character varying(32),
    problem_count integer DEFAULT 0,
    status character varying(32) DEFAULT '待处理'::character varying,
    remark text,
    is_deleted boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: hse_grid_inspection_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_grid_inspection_records_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_grid_inspection_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_grid_inspection_records_id_seq OWNED BY public.hse_grid_inspection_records.id;


--
-- Name: hse_responsibility; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_responsibility (
    id bigint NOT NULL,
    employee_id bigint NOT NULL,
    responsibility_type character varying(32) NOT NULL,
    grid_level character varying(16),
    grid_role character varying(32),
    standard_position character varying(64),
    position_alias character varying(128),
    responsible_org character varying(128),
    responsible_org_id bigint,
    responsible_area character varying(255),
    area_id bigint,
    parent_id bigint,
    inspection_frequency character varying(32),
    start_date date,
    end_date date,
    status character varying(32) DEFAULT 'active'::character varying,
    source character varying(32) DEFAULT 'auto'::character varying,
    remark text,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    created_by bigint,
    updated_by bigint,
    is_deleted boolean DEFAULT false
);


--
-- Name: TABLE hse_responsibility; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_responsibility IS 'HSE 统一责任记录表（网格责任+生产管理责任）';


--
-- Name: COLUMN hse_responsibility.employee_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility.employee_id IS '员工ID（关联employee.id）';


--
-- Name: COLUMN hse_responsibility.responsibility_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility.responsibility_type IS '责任类型: grid_leader=网格长, production_manager=生产管理责任人';


--
-- Name: COLUMN hse_responsibility.grid_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility.grid_level IS '网格层级: grid1/grid2/grid3/grid4（仅grid_leader类型有值）';


--
-- Name: COLUMN hse_responsibility.grid_role; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility.grid_role IS '网格角色（仅grid_leader类型有值）';


--
-- Name: COLUMN hse_responsibility.standard_position; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility.standard_position IS '标准岗位名称';


--
-- Name: COLUMN hse_responsibility.position_alias; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility.position_alias IS '岗位别名（兼容花名册）';


--
-- Name: COLUMN hse_responsibility.responsible_org; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility.responsible_org IS '责任组织名称';


--
-- Name: COLUMN hse_responsibility.responsible_org_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility.responsible_org_id IS '责任组织ID（关联hse_org_unit.id）';


--
-- Name: COLUMN hse_responsibility.responsible_area; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility.responsible_area IS '责任区域描述';


--
-- Name: COLUMN hse_responsibility.area_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility.area_id IS '责任区域ID（关联hse_responsibility_area.id，可选）';


--
-- Name: COLUMN hse_responsibility.parent_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility.parent_id IS '上级责任记录ID（用于层级关联）';


--
-- Name: COLUMN hse_responsibility.inspection_frequency; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility.inspection_frequency IS '巡查频次（仅grid_leader类型有值）';


--
-- Name: COLUMN hse_responsibility.start_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility.start_date IS '责任开始日期';


--
-- Name: COLUMN hse_responsibility.end_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility.end_date IS '责任结束日期';


--
-- Name: COLUMN hse_responsibility.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility.status IS '状态: active/inactive';


--
-- Name: COLUMN hse_responsibility.source; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility.source IS '来源: auto=自动生成, manual=人工配置, import=导入生成';


--
-- Name: hse_grid_responsibility; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.hse_grid_responsibility AS
 SELECT id,
    employee_id,
    grid_level,
    grid_role,
    standard_position,
    position_alias,
    responsible_org,
    responsible_org_id,
    responsible_area,
    area_id,
    parent_id,
    inspection_frequency,
    start_date,
    end_date,
    status,
    remark,
    is_deleted,
    created_at,
    updated_at,
    created_by,
    updated_by
   FROM public.hse_responsibility
  WHERE (((responsibility_type)::text = 'grid_leader'::text) AND (is_deleted = false));


--
-- Name: VIEW hse_grid_responsibility; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.hse_grid_responsibility IS '历史兼容视图：网格长责任记录（从hse_responsibility过滤grid_leader类型）';


--
-- Name: hse_import_batch; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_import_batch (
    id integer NOT NULL,
    batch_no character varying(64) NOT NULL,
    file_name character varying(255),
    import_type character varying(32) DEFAULT 'roster'::character varying,
    total_count integer DEFAULT 0,
    org_matched_count integer DEFAULT 0,
    org_unmatched_count integer DEFAULT 0,
    position_matched_count integer DEFAULT 0,
    position_unmatched_count integer DEFAULT 0,
    position_ambiguous_count integer DEFAULT 0,
    position_new_count integer DEFAULT 0,
    team_uncertain_count integer DEFAULT 0,
    pending_count integer DEFAULT 0,
    approved_count integer DEFAULT 0,
    rejected_count integer DEFAULT 0,
    status character varying(32) DEFAULT 'parsed'::character varying,
    created_by integer,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    is_deleted boolean DEFAULT false
);


--
-- Name: hse_import_batch_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_import_batch_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_import_batch_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_import_batch_id_seq OWNED BY public.hse_import_batch.id;


--
-- Name: hse_import_mapping_rule; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_import_mapping_rule (
    id integer NOT NULL,
    mapping_type character varying(32) NOT NULL,
    raw_value character varying(255) NOT NULL,
    org_unit_id integer,
    org_name character varying(255),
    position_id integer,
    position_name character varying(255),
    operation_unit_id integer,
    operation_unit_name character varying(255),
    sort_order integer DEFAULT 0,
    status character varying(32) DEFAULT 'active'::character varying,
    remark text,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    is_deleted boolean DEFAULT false
);


--
-- Name: hse_import_mapping_rule_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_import_mapping_rule_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_import_mapping_rule_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_import_mapping_rule_id_seq OWNED BY public.hse_import_mapping_rule.id;


--
-- Name: hse_import_pending; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_import_pending (
    id integer NOT NULL,
    batch_no character varying(64) NOT NULL,
    row_index integer,
    employee_code character varying(64),
    name character varying(100),
    id_card character varying(32),
    gender character varying(8),
    birth_date date,
    phone character varying(32),
    raw_dept character varying(255),
    raw_team character varying(255),
    raw_position character varying(255),
    hire_date date,
    is_driver boolean DEFAULT false,
    license_type character varying(32),
    org_unit_id integer,
    org_name character varying(255),
    org_match_via character varying(32),
    operation_unit_id integer,
    operation_unit_name character varying(255),
    position_id integer,
    position_name character varying(255),
    position_match_via character varying(32),
    position_alias character varying(255),
    responsibility_type character varying(32),
    grid_level character varying(32),
    grid_role character varying(64),
    inspection_frequency character varying(64),
    responsible_org character varying(255),
    responsible_org_id integer,
    has_exception boolean DEFAULT false,
    exception_types jsonb,
    exception_detail jsonb,
    status character varying(32) DEFAULT 'pending'::character varying,
    source character varying(32) DEFAULT 'roster_import'::character varying,
    approved_by integer,
    approved_at timestamp without time zone,
    reject_reason text,
    remark text,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    is_deleted boolean DEFAULT false
);


--
-- Name: hse_import_pending_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_import_pending_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_import_pending_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_import_pending_id_seq OWNED BY public.hse_import_pending.id;


--
-- Name: hse_inspection_executions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_inspection_executions (
    id bigint NOT NULL,
    task_id bigint NOT NULL,
    executed_at timestamp with time zone DEFAULT now() NOT NULL,
    executor_id bigint,
    executor_name character varying(128),
    items jsonb,
    findings jsonb,
    photos jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_inspection_executions; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_inspection_executions IS '检查任务执行记录表';


--
-- Name: hse_inspection_executions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_inspection_executions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_inspection_executions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_inspection_executions_id_seq OWNED BY public.hse_inspection_executions.id;


--
-- Name: hse_inspection_plans_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_inspection_plans_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_inspection_plans_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_inspection_plans_id_seq OWNED BY public.hse_inspection_plans.id;


--
-- Name: hse_inspection_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_inspection_tasks (
    id bigint NOT NULL,
    plan_id bigint NOT NULL,
    task_code character varying(64) NOT NULL,
    executor_id bigint,
    executor_name character varying(128),
    department_id bigint,
    scheduled_date date NOT NULL,
    completed_date date,
    status character varying(32) DEFAULT 'pending'::character varying NOT NULL,
    result character varying(64),
    findings_count integer DEFAULT 0,
    remark text,
    created_by bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE hse_inspection_tasks; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_inspection_tasks IS '检查任务表';


--
-- Name: COLUMN hse_inspection_tasks.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_inspection_tasks.status IS '状态 pending/in_progress/completed/canceled';


--
-- Name: COLUMN hse_inspection_tasks.result; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_inspection_tasks.result IS '检查结果 passed/failed/partial';


--
-- Name: hse_inspection_tasks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_inspection_tasks_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_inspection_tasks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_inspection_tasks_id_seq OWNED BY public.hse_inspection_tasks.id;


--
-- Name: hse_objectives_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_objectives_attachments (
    id bigint NOT NULL,
    biz_type character varying(50) NOT NULL,
    biz_id bigint NOT NULL,
    file_name character varying(255),
    file_path character varying(500),
    file_size bigint,
    file_type character varying(50),
    uploaded_by bigint,
    uploaded_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    is_deleted boolean DEFAULT false
);


--
-- Name: hse_objectives_attachments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_objectives_attachments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_objectives_attachments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_objectives_attachments_id_seq OWNED BY public.hse_objectives_attachments.id;


--
-- Name: hse_operation_unit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_operation_unit (
    id bigint NOT NULL,
    org_unit_id bigint NOT NULL,
    unit_name character varying(128) NOT NULL,
    unit_type character varying(32) NOT NULL,
    unit_code character varying(64) NOT NULL,
    headcount integer DEFAULT 0,
    location character varying(256),
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    description character varying(256),
    supervisor_id bigint,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE hse_operation_unit; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_operation_unit IS 'HSE V2.1 生产作业单元表（保洁组/车组/转运站等）';


--
-- Name: COLUMN hse_operation_unit.org_unit_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_operation_unit.org_unit_id IS '所属管理组织ID（关联hse_org_unit.id）';


--
-- Name: COLUMN hse_operation_unit.unit_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_operation_unit.unit_name IS '作业单元名称';


--
-- Name: COLUMN hse_operation_unit.unit_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_operation_unit.unit_type IS '单元类型: cleaning_team/collection_team/transfer_station/vehicle_team/greening_team/maintenance_team';


--
-- Name: COLUMN hse_operation_unit.unit_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_operation_unit.unit_code IS '单元编码（唯一，业务可读）';


--
-- Name: COLUMN hse_operation_unit.headcount; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_operation_unit.headcount IS '人员数量（冗余统计）';


--
-- Name: COLUMN hse_operation_unit.location; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_operation_unit.location IS '位置/区域描述';


--
-- Name: COLUMN hse_operation_unit.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_operation_unit.status IS '状态: active/inactive';


--
-- Name: COLUMN hse_operation_unit.description; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_operation_unit.description IS '描述';


--
-- Name: COLUMN hse_operation_unit.supervisor_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_operation_unit.supervisor_id IS '组长/负责人ID（关联employee.id）';


--
-- Name: hse_operation_unit_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_operation_unit_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_operation_unit_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_operation_unit_id_seq OWNED BY public.hse_operation_unit.id;


--
-- Name: hse_org_unit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_org_unit (
    id bigint NOT NULL,
    parent_id bigint,
    org_name character varying(128) NOT NULL,
    org_type character varying(32) NOT NULL,
    org_code character varying(64) NOT NULL,
    org_path character varying(512),
    level integer,
    sort_order integer DEFAULT 0,
    headcount integer DEFAULT 0,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    description character varying(256),
    manager_id bigint,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE hse_org_unit; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_org_unit IS 'HSE V2.1 管理组织单元表（公司/部门/中心/乡镇四级）';


--
-- Name: COLUMN hse_org_unit.parent_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_org_unit.parent_id IS '父组织ID，根节点为NULL';


--
-- Name: COLUMN hse_org_unit.org_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_org_unit.org_name IS '组织名称';


--
-- Name: COLUMN hse_org_unit.org_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_org_unit.org_type IS '组织类型: company/department/center/town_center';


--
-- Name: COLUMN hse_org_unit.org_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_org_unit.org_code IS '组织编码（唯一，业务可读）';


--
-- Name: COLUMN hse_org_unit.org_path; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_org_unit.org_path IS '组织路径，如 /宁津项目公司/环卫作业中心/长官镇作业中心';


--
-- Name: COLUMN hse_org_unit.level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_org_unit.level IS '层级: 1-公司, 2-部门/中心, 3-乡镇';


--
-- Name: COLUMN hse_org_unit.sort_order; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_org_unit.sort_order IS '排序号';


--
-- Name: COLUMN hse_org_unit.headcount; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_org_unit.headcount IS '编制人数（冗余统计）';


--
-- Name: COLUMN hse_org_unit.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_org_unit.status IS '状态: active/inactive';


--
-- Name: COLUMN hse_org_unit.description; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_org_unit.description IS '描述';


--
-- Name: COLUMN hse_org_unit.manager_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_org_unit.manager_id IS '负责人ID（关联employee.id）';


--
-- Name: hse_org_unit_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_org_unit_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_org_unit_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_org_unit_id_seq OWNED BY public.hse_org_unit.id;


--
-- Name: hse_position_alias; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_position_alias (
    id bigint NOT NULL,
    position_id bigint NOT NULL,
    position_name character varying(64) NOT NULL,
    alias_name character varying(128) NOT NULL,
    alias_source character varying(32) DEFAULT 'roster'::character varying,
    status character varying(20) DEFAULT 'active'::character varying,
    sort_order integer DEFAULT 0,
    remark character varying(256),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    created_by bigint,
    updated_by bigint,
    is_deleted boolean DEFAULT false
);


--
-- Name: TABLE hse_position_alias; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_position_alias IS 'HSE 岗位别名映射表（花名册导入兼容）';


--
-- Name: COLUMN hse_position_alias.position_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_position_alias.position_id IS '标准岗位ID（关联position.id）';


--
-- Name: COLUMN hse_position_alias.position_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_position_alias.position_name IS '标准岗位名称';


--
-- Name: COLUMN hse_position_alias.alias_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_position_alias.alias_name IS '岗位别名（花名册中的原始名称）';


--
-- Name: COLUMN hse_position_alias.alias_source; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_position_alias.alias_source IS '别名来源: roster=花名册, colloquial=口语';


--
-- Name: COLUMN hse_position_alias.sort_order; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_position_alias.sort_order IS '排序号';


--
-- Name: COLUMN hse_position_alias.remark; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_position_alias.remark IS '备注';


--
-- Name: hse_position_alias_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_position_alias_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_position_alias_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_position_alias_id_seq OWNED BY public.hse_position_alias.id;


--
-- Name: hse_responsibility_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_responsibility_config (
    id bigint NOT NULL,
    position_id bigint NOT NULL,
    position_name character varying(64) NOT NULL,
    default_responsibility_type character varying(32) NOT NULL,
    default_grid_level character varying(16),
    default_grid_role character varying(32),
    default_inspection_frequency character varying(32),
    is_configurable boolean DEFAULT true,
    sort_order integer DEFAULT 0,
    status character varying(20) DEFAULT 'active'::character varying,
    remark character varying(256),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    created_by bigint,
    updated_by bigint,
    is_deleted boolean DEFAULT false
);


--
-- Name: TABLE hse_responsibility_config; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_responsibility_config IS 'HSE 岗位责任配置表（导入时自动推导责任类型）';


--
-- Name: COLUMN hse_responsibility_config.position_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility_config.position_id IS '标准岗位ID';


--
-- Name: COLUMN hse_responsibility_config.position_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility_config.position_name IS '标准岗位名称';


--
-- Name: COLUMN hse_responsibility_config.default_responsibility_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility_config.default_responsibility_type IS '默认责任类型: grid_leader=网格长, production_manager=生产管理责任人, none=非责任人';


--
-- Name: COLUMN hse_responsibility_config.default_grid_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility_config.default_grid_level IS '默认网格层级: grid1/grid2/grid3/grid4（仅grid_leader）';


--
-- Name: COLUMN hse_responsibility_config.default_grid_role; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility_config.default_grid_role IS '默认网格角色（仅grid_leader）';


--
-- Name: COLUMN hse_responsibility_config.default_inspection_frequency; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility_config.default_inspection_frequency IS '默认巡查频次（仅grid_leader）';


--
-- Name: COLUMN hse_responsibility_config.is_configurable; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility_config.is_configurable IS '是否允许人工配置覆盖默认值';


--
-- Name: COLUMN hse_responsibility_config.sort_order; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility_config.sort_order IS '排序号';


--
-- Name: hse_position_responsibility_config; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.hse_position_responsibility_config AS
 SELECT id,
    position_id,
    position_name,
    default_responsibility_type,
    default_grid_level,
    default_grid_role,
    default_inspection_frequency,
    is_configurable,
    sort_order,
    status,
    remark,
    created_at,
    updated_at,
    is_deleted
   FROM public.hse_responsibility_config
  WHERE (is_deleted = false);


--
-- Name: hse_rectification_evaluation; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_rectification_evaluation (
    id bigint NOT NULL,
    task_id bigint NOT NULL,
    warning_id bigint,
    before_risk_level character varying(20),
    before_risk_score numeric(10,2),
    after_risk_level character varying(20),
    after_risk_score numeric(10,2),
    risk_delta numeric(10,2),
    level_improved boolean DEFAULT false NOT NULL,
    timeliness_score integer,
    effectiveness_score integer,
    repeat_rate numeric(5,2),
    effect_score numeric(5,2),
    evaluation_note text,
    evaluator bigint,
    evaluator_name character varying(64),
    evaluation_time timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE hse_rectification_evaluation; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_rectification_evaluation IS 'Sprint7-C 整改效果评价表 - 记录整改前后风险对比和效果评分';


--
-- Name: COLUMN hse_rectification_evaluation.before_risk_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_rectification_evaluation.before_risk_level IS '整改前风险等级: critical/major/minor/info';


--
-- Name: COLUMN hse_rectification_evaluation.after_risk_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_rectification_evaluation.after_risk_level IS '整改后风险等级: critical/major/minor/info';


--
-- Name: COLUMN hse_rectification_evaluation.timeliness_score; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_rectification_evaluation.timeliness_score IS '及时性评分(0-100): 按时完成100分，逾期按天数递减';


--
-- Name: COLUMN hse_rectification_evaluation.effectiveness_score; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_rectification_evaluation.effectiveness_score IS '有效性评分(0-100): 风险等级改善100分，分数下降按比例';


--
-- Name: COLUMN hse_rectification_evaluation.repeat_rate; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_rectification_evaluation.repeat_rate IS '重复发生率(%): 同一对象30天内再次产生预警的比例';


--
-- Name: COLUMN hse_rectification_evaluation.effect_score; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_rectification_evaluation.effect_score IS '综合效果评分(0-100): 及时性40%+有效性40%+重复发生率20%';


--
-- Name: hse_rectification_evaluation_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_rectification_evaluation_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_rectification_evaluation_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_rectification_evaluation_id_seq OWNED BY public.hse_rectification_evaluation.id;


--
-- Name: hse_rectifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_rectifications (
    id bigint NOT NULL,
    rect_code character varying(64) NOT NULL,
    hazard_id bigint NOT NULL,
    event_id bigint,
    measure text NOT NULL,
    plan_type character varying(32),
    responsible_person_id bigint,
    responsible_person_name character varying(64),
    department_id bigint,
    deadline timestamp with time zone,
    started_at timestamp with time zone,
    completed_at timestamp with time zone,
    status character varying(32) DEFAULT 'pending'::character varying,
    is_overdue boolean DEFAULT false,
    created_by bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    inspection_plan_id bigint,
    task_id bigint
);


--
-- Name: TABLE hse_rectifications; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_rectifications IS '整改记录表';


--
-- Name: hse_rectifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_rectifications_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_rectifications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_rectifications_id_seq OWNED BY public.hse_rectifications.id;


--
-- Name: hse_report_templates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_report_templates (
    id bigint NOT NULL,
    template_name character varying(128) NOT NULL,
    report_type character varying(20) NOT NULL,
    content_config jsonb NOT NULL,
    status character varying(20) DEFAULT 'active'::character varying,
    created_by bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    template_category character varying(30) DEFAULT 'statistical'::character varying,
    ai_enabled boolean DEFAULT false,
    prompt_template text,
    data_sources jsonb DEFAULT '[]'::jsonb,
    section_config jsonb DEFAULT '[]'::jsonb,
    CONSTRAINT hse_report_templates_report_type_check CHECK (((report_type)::text = ANY ((ARRAY['daily'::character varying, 'weekly'::character varying, 'monthly'::character varying, 'yearly'::character varying])::text[]))),
    CONSTRAINT hse_report_templates_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'inactive'::character varying])::text[]))),
    CONSTRAINT hse_report_templates_template_category_check CHECK (((template_category)::text = ANY ((ARRAY['statistical'::character varying, 'monthly_report'::character varying, 'group_report'::character varying, 'self_assessment'::character varying])::text[])))
);


--
-- Name: COLUMN hse_report_templates.template_category; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_report_templates.template_category IS '模板分类：statistical(统计)/monthly_report(月报)/group_report(汇报)/self_assessment(自评)';


--
-- Name: hse_report_templates_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_report_templates_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_report_templates_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_report_templates_id_seq OWNED BY public.hse_report_templates.id;


--
-- Name: hse_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_reports (
    id bigint NOT NULL,
    report_name character varying(256) NOT NULL,
    report_type character varying(20) NOT NULL,
    report_period character varying(20) NOT NULL,
    report_date date NOT NULL,
    report_data jsonb NOT NULL,
    report_html text,
    generated_by bigint,
    status character varying(20) DEFAULT 'generated'::character varying,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    template_id bigint,
    template_category character varying(30),
    report_scope jsonb DEFAULT '{}'::jsonb,
    generation_status character varying(20) DEFAULT 'completed'::character varying,
    ai_status character varying(20) DEFAULT 'none'::character varying,
    ai_summary text,
    ai_suggestions jsonb,
    confirm_status character varying(20) DEFAULT 'unconfirmed'::character varying,
    confirmed_by bigint,
    confirmed_at timestamp with time zone,
    source_data_ref jsonb DEFAULT '{}'::jsonb,
    error_message text,
    version integer DEFAULT 1,
    parent_report_id bigint,
    report_status character varying(20) DEFAULT 'active'::character varying,
    CONSTRAINT hse_reports_ai_status_check CHECK (((ai_status)::text = ANY ((ARRAY['none'::character varying, 'pending'::character varying, 'processing'::character varying, 'completed'::character varying, 'failed'::character varying])::text[]))),
    CONSTRAINT hse_reports_confirm_status_check CHECK (((confirm_status)::text = ANY ((ARRAY['unconfirmed'::character varying, 'confirmed'::character varying, 'rejected'::character varying])::text[]))),
    CONSTRAINT hse_reports_generation_status_check CHECK (((generation_status)::text = ANY ((ARRAY['pending'::character varying, 'collecting'::character varying, 'ai_generating'::character varying, 'completed'::character varying, 'failed'::character varying])::text[]))),
    CONSTRAINT hse_reports_report_status_check CHECK (((report_status)::text = ANY ((ARRAY['active'::character varying, 'archived'::character varying, 'deleted'::character varying])::text[]))),
    CONSTRAINT hse_reports_report_type_check CHECK (((report_type)::text = ANY ((ARRAY['daily'::character varying, 'weekly'::character varying, 'monthly'::character varying, 'yearly'::character varying])::text[]))),
    CONSTRAINT hse_reports_status_check CHECK (((status)::text = ANY ((ARRAY['generated'::character varying, 'exported'::character varying, 'archived'::character varying])::text[]))),
    CONSTRAINT hse_reports_template_category_check CHECK (((template_category)::text = ANY ((ARRAY['statistical'::character varying, 'monthly_report'::character varying, 'group_report'::character varying, 'self_assessment'::character varying])::text[])))
);


--
-- Name: COLUMN hse_reports.template_category; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_reports.template_category IS '报告分类：statistical(统计)/monthly_report(月报)/group_report(汇报)/self_assessment(自评)';


--
-- Name: hse_reports_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_reports_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_reports_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_reports_id_seq OWNED BY public.hse_reports.id;


--
-- Name: hse_responsibility_area_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_responsibility_area_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_responsibility_area_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_responsibility_area_id_seq OWNED BY public.hse_responsibility_area.id;


--
-- Name: hse_responsibility_assessment; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_responsibility_assessment (
    id bigint NOT NULL,
    employee_id bigint,
    employee_no character varying(50),
    employee_name character varying(100) NOT NULL,
    "position" character varying(100),
    department character varying(100),
    township character varying(100),
    org_unit_id bigint,
    period_year integer,
    period_quarter integer,
    assessment_period character varying(50),
    score_total numeric(8,2),
    grade character varying(20),
    responsibility_items text,
    evidence_refs text,
    status character varying(32) DEFAULT 'pending'::character varying,
    assessed_by bigint,
    assessed_at timestamp without time zone,
    remark character varying(500),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    created_by bigint,
    updated_by bigint,
    is_deleted boolean DEFAULT false
);


--
-- Name: hse_responsibility_assessment_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_responsibility_assessment_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_responsibility_assessment_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_responsibility_assessment_id_seq OWNED BY public.hse_responsibility_assessment.id;


--
-- Name: hse_responsibility_chain; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_responsibility_chain (
    id bigint NOT NULL,
    subordinate_id bigint NOT NULL,
    subordinate_name character varying(50) NOT NULL,
    subordinate_post character varying(50),
    manager_id bigint NOT NULL,
    manager_name character varying(50) NOT NULL,
    manager_post character varying(50),
    township character varying(50),
    relation_type character varying(20) DEFAULT 'direct_line'::character varying NOT NULL,
    chain_level integer DEFAULT 1,
    effective_date date NOT NULL,
    expire_date date,
    is_active boolean DEFAULT true,
    is_deleted boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_responsibility_chain; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_responsibility_chain IS '责任传导关系表（仅1级传导）';


--
-- Name: COLUMN hse_responsibility_chain.chain_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_responsibility_chain.chain_level IS '传导层级（固定1）';


--
-- Name: hse_responsibility_chain_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_responsibility_chain_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_responsibility_chain_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_responsibility_chain_id_seq OWNED BY public.hse_responsibility_chain.id;


--
-- Name: hse_responsibility_config_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_responsibility_config_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_responsibility_config_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_responsibility_config_id_seq OWNED BY public.hse_responsibility_config.id;


--
-- Name: hse_responsibility_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_responsibility_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_responsibility_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_responsibility_id_seq OWNED BY public.hse_responsibility.id;


--
-- Name: hse_responsibility_unmatched; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_responsibility_unmatched (
    id bigint NOT NULL,
    batch_no character varying(64),
    employee_code character varying(50),
    name character varying(100),
    id_card character varying(200),
    source_target_value character varying(10),
    source_signed boolean,
    reason character varying(100),
    imported_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: hse_responsibility_unmatched_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_responsibility_unmatched_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_responsibility_unmatched_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_responsibility_unmatched_id_seq OWNED BY public.hse_responsibility_unmatched.id;


--
-- Name: hse_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_reviews (
    id bigint NOT NULL,
    review_code character varying(64) NOT NULL,
    rectification_id bigint NOT NULL,
    hazard_id bigint,
    reviewer_id bigint,
    reviewer_name character varying(64),
    review_date timestamp with time zone NOT NULL,
    result character varying(32) NOT NULL,
    score numeric(4,2),
    comment text,
    is_recurred boolean DEFAULT false,
    new_hazard_id bigint,
    created_by bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    risk_source_id bigint,
    task_id bigint
);


--
-- Name: TABLE hse_reviews; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_reviews IS '复查记录表';


--
-- Name: hse_reviews_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_reviews_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_reviews_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_reviews_id_seq OWNED BY public.hse_reviews.id;


--
-- Name: hse_risk_factors_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_risk_factors_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_risk_factors_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_risk_factors_id_seq OWNED BY public.hse_risk_factors.id;


--
-- Name: hse_risk_objects_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_risk_objects_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_risk_objects_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_risk_objects_id_seq OWNED BY public.hse_risk_objects.id;


--
-- Name: hse_risk_score_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_risk_score_config (
    id bigint NOT NULL,
    risk_dimension character varying(50) NOT NULL,
    risk_indicator character varying(100) NOT NULL,
    indicator_code character varying(50) NOT NULL,
    weight numeric(5,2) DEFAULT 1.00,
    score_rule jsonb,
    max_score integer DEFAULT 100,
    description character varying(500),
    status character varying(20) DEFAULT 'active'::character varying,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    is_deleted boolean DEFAULT false
);


--
-- Name: TABLE hse_risk_score_config; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_risk_score_config IS '风险评分配置表';


--
-- Name: hse_risk_score_config_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_risk_score_config_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_risk_score_config_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_risk_score_config_id_seq OWNED BY public.hse_risk_score_config.id;


--
-- Name: hse_rule_condition; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_rule_condition (
    id bigint NOT NULL,
    rule_id bigint NOT NULL,
    logic character varying(5) DEFAULT 'and'::character varying NOT NULL,
    field character varying(100) NOT NULL,
    operator character varying(20) DEFAULT 'eq'::character varying NOT NULL,
    value character varying(200),
    sort_order integer DEFAULT 0,
    is_active boolean DEFAULT true,
    is_deleted boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_rule_condition; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_rule_condition IS '扣分规则条件表（simple 模式，多行用 logic 连接；advanced 复杂条件存主表 condition_expr）';


--
-- Name: hse_rule_condition_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_rule_condition_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_rule_condition_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_rule_condition_id_seq OWNED BY public.hse_rule_condition.id;


--
-- Name: hse_rule_detail; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_rule_detail (
    id bigint NOT NULL,
    rule_id bigint NOT NULL,
    detail_code character varying(50),
    detail_name character varying(200) NOT NULL,
    deduct_score numeric(6,2) NOT NULL,
    unit character varying(20) DEFAULT '次'::character varying,
    max_deduct numeric(6,2),
    sort_order integer DEFAULT 0,
    is_active boolean DEFAULT true,
    is_deleted boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_rule_detail; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_rule_detail IS '扣分规则明细表：多子项规则的子项级扣分（新增子项加一行即可，零代码）';


--
-- Name: COLUMN hse_rule_detail.deduct_score; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_rule_detail.deduct_score IS '子项扣分值（如号牌污损 1 分、消防器材丢失 5 分、标识牌损坏 0.5 分）';


--
-- Name: hse_rule_detail_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_rule_detail_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_rule_detail_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_rule_detail_id_seq OWNED BY public.hse_rule_detail.id;


--
-- Name: hse_safety_budget; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_safety_budget (
    id bigint NOT NULL,
    budget_code character varying(64),
    budget_year integer NOT NULL,
    category character varying(50),
    department character varying(100),
    project_name character varying(200),
    item_name character varying(200),
    budget_amount numeric(14,2) DEFAULT 0,
    spent_amount numeric(14,2) DEFAULT 0,
    org_unit_id bigint,
    responsible_person character varying(100),
    responsible_employee_id bigint,
    start_date date,
    end_date date,
    status character varying(32) DEFAULT 'active'::character varying,
    description text,
    remark character varying(500),
    measure_item text,
    budget_subject character varying(32),
    purpose text,
    plan_time date,
    location character varying(200),
    spec character varying(200),
    plan_quantity numeric(12,2) DEFAULT 0,
    plan_unit_price numeric(14,4) DEFAULT 0,
    plan_total numeric(14,2) DEFAULT 0,
    actual_quantity numeric(12,2) DEFAULT 0,
    actual_unit_price numeric(14,4) DEFAULT 0,
    use_status character varying(32),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    created_by bigint,
    updated_by bigint,
    is_deleted boolean DEFAULT false
);


--
-- Name: hse_safety_budget_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_safety_budget_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_safety_budget_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_safety_budget_id_seq OWNED BY public.hse_safety_budget.id;


--
-- Name: hse_safety_committee; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_safety_committee (
    id bigint NOT NULL,
    member_type character varying(32) NOT NULL,
    employee_id bigint,
    employee_no character varying(50),
    employee_name character varying(100) NOT NULL,
    "position" character varying(100),
    department character varying(100),
    township character varying(100),
    org_unit_id bigint,
    title_in_committee character varying(100),
    duty_desc text,
    start_date date,
    end_date date,
    status character varying(32) DEFAULT 'active'::character varying,
    contact_phone character varying(32),
    contact_email character varying(100),
    sort_order integer DEFAULT 0,
    remark character varying(500),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    created_by bigint,
    updated_by bigint,
    is_deleted boolean DEFAULT false
);


--
-- Name: hse_safety_committee_activity; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_safety_committee_activity (
    id integer NOT NULL,
    activity_name character varying(255) NOT NULL,
    activity_type character varying(64),
    activity_date date,
    host_department character varying(128),
    participants integer DEFAULT 0 NOT NULL,
    location character varying(255),
    summary text,
    pdf_file character varying(255) DEFAULT ''::character varying,
    original_name character varying(255) DEFAULT ''::character varying,
    remark text,
    sort_order integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    is_deleted boolean DEFAULT false
);


--
-- Name: hse_safety_committee_activity_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_safety_committee_activity_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_safety_committee_activity_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_safety_committee_activity_id_seq OWNED BY public.hse_safety_committee_activity.id;


--
-- Name: hse_safety_committee_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_safety_committee_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_safety_committee_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_safety_committee_id_seq OWNED BY public.hse_safety_committee.id;


--
-- Name: hse_safety_culture_monthly; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_safety_culture_monthly (
    id bigint NOT NULL,
    year_month character(7) NOT NULL,
    org_name character varying(128),
    activity_type character varying(64),
    activity_count integer DEFAULT 0,
    participant_count integer DEFAULT 0,
    score numeric(8,2) DEFAULT 0,
    remark text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: hse_safety_culture_monthly_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_safety_culture_monthly_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_safety_culture_monthly_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_safety_culture_monthly_id_seq OWNED BY public.hse_safety_culture_monthly.id;


--
-- Name: hse_sanwei_score_monthly; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_sanwei_score_monthly (
    id bigint NOT NULL,
    year_month character(7) NOT NULL,
    org_name character varying(128),
    employee_id bigint,
    employee_name character varying(64),
    violation_count integer DEFAULT 0,
    deduct_score numeric(8,2) DEFAULT 0,
    remark text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    photo_defect integer DEFAULT 0 NOT NULL,
    info_defect integer DEFAULT 0 NOT NULL,
    not_assessed boolean DEFAULT false NOT NULL
);


--
-- Name: hse_sanwei_score_monthly_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_sanwei_score_monthly_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_sanwei_score_monthly_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_sanwei_score_monthly_id_seq OWNED BY public.hse_sanwei_score_monthly.id;


--
-- Name: hse_statistics_daily; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_statistics_daily (
    id bigint NOT NULL,
    stat_date date NOT NULL,
    event_count integer DEFAULT 0,
    hazard_count integer DEFAULT 0,
    accident_count integer DEFAULT 0,
    violation_count integer DEFAULT 0,
    patrol_alert_count integer DEFAULT 0,
    iot_alert_count integer DEFAULT 0,
    task_total integer DEFAULT 0,
    task_completed integer DEFAULT 0,
    task_overdue integer DEFAULT 0,
    task_pending integer DEFAULT 0,
    rectification_total integer DEFAULT 0,
    rectification_done integer DEFAULT 0,
    review_total integer DEFAULT 0,
    review_passed integer DEFAULT 0,
    high_risk_count integer DEFAULT 0,
    medium_risk_count integer DEFAULT 0,
    low_risk_count integer DEFAULT 0,
    training_rate numeric(5,2) DEFAULT 0,
    completion_rate numeric(5,2) DEFAULT 0,
    rectification_rate numeric(5,2) DEFAULT 0,
    department_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_statistics_daily; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_statistics_daily IS '每日安全统计表';


--
-- Name: COLUMN hse_statistics_daily.event_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_daily.event_count IS '总事件数';


--
-- Name: COLUMN hse_statistics_daily.hazard_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_daily.hazard_count IS '隐患数';


--
-- Name: COLUMN hse_statistics_daily.accident_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_daily.accident_count IS '事故数';


--
-- Name: COLUMN hse_statistics_daily.task_total; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_daily.task_total IS '任务总数';


--
-- Name: COLUMN hse_statistics_daily.task_completed; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_daily.task_completed IS '已完成任务数';


--
-- Name: COLUMN hse_statistics_daily.task_overdue; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_daily.task_overdue IS '逾期任务数';


--
-- Name: COLUMN hse_statistics_daily.high_risk_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_daily.high_risk_count IS '高风险数';


--
-- Name: COLUMN hse_statistics_daily.training_rate; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_daily.training_rate IS '培训完成率';


--
-- Name: COLUMN hse_statistics_daily.completion_rate; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_daily.completion_rate IS '任务完成率';


--
-- Name: COLUMN hse_statistics_daily.rectification_rate; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_daily.rectification_rate IS '整改完成率';


--
-- Name: hse_statistics_daily_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_statistics_daily_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_statistics_daily_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_statistics_daily_id_seq OWNED BY public.hse_statistics_daily.id;


--
-- Name: hse_statistics_dept; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_statistics_dept (
    id bigint NOT NULL,
    department_id bigint NOT NULL,
    department_name character varying(128),
    stat_date date NOT NULL,
    stat_period character varying(10) NOT NULL,
    event_count integer DEFAULT 0,
    hazard_count integer DEFAULT 0,
    accident_count integer DEFAULT 0,
    task_total integer DEFAULT 0,
    task_completed integer DEFAULT 0,
    task_overdue integer DEFAULT 0,
    completion_rate numeric(5,2) DEFAULT 0,
    rectification_rate numeric(5,2) DEFAULT 0,
    high_risk_count integer DEFAULT 0,
    ranking integer DEFAULT 0,
    score numeric(10,2) DEFAULT 0,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_statistics_dept; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_statistics_dept IS '部门安全统计表';


--
-- Name: COLUMN hse_statistics_dept.stat_period; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_dept.stat_period IS '统计周期 daily/monthly/yearly';


--
-- Name: COLUMN hse_statistics_dept.ranking; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_dept.ranking IS '排名';


--
-- Name: COLUMN hse_statistics_dept.score; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_dept.score IS '安全评分';


--
-- Name: hse_statistics_dept_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_statistics_dept_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_statistics_dept_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_statistics_dept_id_seq OWNED BY public.hse_statistics_dept.id;


--
-- Name: hse_statistics_monthly; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_statistics_monthly (
    id bigint NOT NULL,
    stat_month character varying(7) NOT NULL,
    stat_year integer NOT NULL,
    stat_month_num integer NOT NULL,
    event_count integer DEFAULT 0,
    hazard_count integer DEFAULT 0,
    accident_count integer DEFAULT 0,
    violation_count integer DEFAULT 0,
    patrol_alert_count integer DEFAULT 0,
    iot_alert_count integer DEFAULT 0,
    task_total integer DEFAULT 0,
    task_completed integer DEFAULT 0,
    task_overdue integer DEFAULT 0,
    task_pending integer DEFAULT 0,
    rectification_total integer DEFAULT 0,
    rectification_done integer DEFAULT 0,
    review_total integer DEFAULT 0,
    review_passed integer DEFAULT 0,
    high_risk_count integer DEFAULT 0,
    medium_risk_count integer DEFAULT 0,
    low_risk_count integer DEFAULT 0,
    training_rate numeric(5,2) DEFAULT 0,
    completion_rate numeric(5,2) DEFAULT 0,
    rectification_rate numeric(5,2) DEFAULT 0,
    avg_response_time numeric(10,2) DEFAULT 0,
    avg_rectify_time numeric(10,2) DEFAULT 0,
    department_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_statistics_monthly; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_statistics_monthly IS '每月安全统计表';


--
-- Name: COLUMN hse_statistics_monthly.avg_response_time; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_monthly.avg_response_time IS '平均响应时间(小时)';


--
-- Name: COLUMN hse_statistics_monthly.avg_rectify_time; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_monthly.avg_rectify_time IS '平均整改时间(小时)';


--
-- Name: hse_statistics_monthly_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_statistics_monthly_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_statistics_monthly_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_statistics_monthly_id_seq OWNED BY public.hse_statistics_monthly.id;


--
-- Name: hse_statistics_person; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_statistics_person (
    id bigint NOT NULL,
    person_id bigint,
    person_name character varying(128) NOT NULL,
    department_id bigint,
    stat_date date NOT NULL,
    stat_period character varying(10) NOT NULL,
    task_total integer DEFAULT 0,
    task_completed integer DEFAULT 0,
    task_overdue integer DEFAULT 0,
    completion_rate numeric(5,2) DEFAULT 0,
    avg_completion_time numeric(10,2) DEFAULT 0,
    hazard_discovered integer DEFAULT 0,
    rectification_done integer DEFAULT 0,
    ranking integer DEFAULT 0,
    score numeric(10,2) DEFAULT 0,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_statistics_person; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_statistics_person IS '责任人安全统计表';


--
-- Name: hse_statistics_person_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_statistics_person_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_statistics_person_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_statistics_person_id_seq OWNED BY public.hse_statistics_person.id;


--
-- Name: hse_statistics_yearly; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_statistics_yearly (
    id bigint NOT NULL,
    stat_year integer NOT NULL,
    event_count integer DEFAULT 0,
    hazard_count integer DEFAULT 0,
    accident_count integer DEFAULT 0,
    violation_count integer DEFAULT 0,
    patrol_alert_count integer DEFAULT 0,
    iot_alert_count integer DEFAULT 0,
    task_total integer DEFAULT 0,
    task_completed integer DEFAULT 0,
    task_overdue integer DEFAULT 0,
    task_pending integer DEFAULT 0,
    rectification_total integer DEFAULT 0,
    rectification_done integer DEFAULT 0,
    review_total integer DEFAULT 0,
    review_passed integer DEFAULT 0,
    high_risk_count integer DEFAULT 0,
    medium_risk_count integer DEFAULT 0,
    low_risk_count integer DEFAULT 0,
    training_rate numeric(5,2) DEFAULT 0,
    completion_rate numeric(5,2) DEFAULT 0,
    rectification_rate numeric(5,2) DEFAULT 0,
    avg_response_time numeric(10,2) DEFAULT 0,
    avg_rectify_time numeric(10,2) DEFAULT 0,
    accident_rate_trend numeric(5,2) DEFAULT 0,
    hazard_rate_trend numeric(5,2) DEFAULT 0,
    department_id bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_statistics_yearly; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_statistics_yearly IS '每年安全统计表';


--
-- Name: COLUMN hse_statistics_yearly.accident_rate_trend; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_yearly.accident_rate_trend IS '事故率同比变化(%)';


--
-- Name: COLUMN hse_statistics_yearly.hazard_rate_trend; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_statistics_yearly.hazard_rate_trend IS '隐患率同比变化(%)';


--
-- Name: hse_statistics_yearly_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_statistics_yearly_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_statistics_yearly_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_statistics_yearly_id_seq OWNED BY public.hse_statistics_yearly.id;


--
-- Name: hse_target_contract_indicators; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_target_contract_indicators (
    id bigint NOT NULL,
    contract_id bigint NOT NULL,
    indicator_key character varying(64) NOT NULL,
    indicator_name character varying(100) NOT NULL,
    category character varying(50),
    target_value numeric(14,4),
    target_unit character varying(20),
    period_year integer NOT NULL,
    responsible_org_unit_id bigint,
    responsible_org_name character varying(100),
    description text,
    confirm_status character varying(32) DEFAULT 'unconfigured'::character varying,
    sort_order integer DEFAULT 0,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    created_by bigint,
    updated_by bigint,
    is_deleted boolean DEFAULT false
);


--
-- Name: hse_target_contract_indicators_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_target_contract_indicators_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_target_contract_indicators_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_target_contract_indicators_id_seq OWNED BY public.hse_target_contract_indicators.id;


--
-- Name: hse_target_contracts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_target_contracts (
    id bigint NOT NULL,
    contract_no character varying(64),
    title character varying(200) NOT NULL,
    contract_type character varying(32),
    status character varying(32) DEFAULT 'draft'::character varying,
    version character varying(32) DEFAULT '1.0'::character varying,
    signer_org character varying(200),
    signer_person_name character varying(100),
    signer_employee_id bigint,
    signee_org character varying(200),
    signee_person_name character varying(100),
    signee_employee_id bigint,
    sign_date date,
    effective_date date,
    expiry_date date,
    review_cycle_months integer DEFAULT 12,
    org_unit_id bigint,
    department character varying(100),
    township character varying(100),
    content_summary text,
    is_archived boolean DEFAULT false,
    archived_at timestamp without time zone,
    remark character varying(500),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    created_by bigint,
    updated_by bigint,
    is_deleted boolean DEFAULT false,
    period_year integer
);


--
-- Name: hse_target_contracts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_target_contracts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_target_contracts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_target_contracts_id_seq OWNED BY public.hse_target_contracts.id;


--
-- Name: hse_task_reminders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_task_reminders (
    id bigint NOT NULL,
    task_id bigint NOT NULL,
    reminder_type character varying(32) NOT NULL,
    sent_at timestamp with time zone DEFAULT now() NOT NULL,
    channel character varying(32),
    recipients jsonb,
    content text,
    status character varying(32) DEFAULT 'sent'::character varying,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE hse_task_reminders; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_task_reminders IS '任务提醒记录表';


--
-- Name: COLUMN hse_task_reminders.reminder_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_task_reminders.reminder_type IS '提醒类型 approaching/overdue/escalation';


--
-- Name: COLUMN hse_task_reminders.channel; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_task_reminders.channel IS '发送渠道 system/email/sms/dingtalk';


--
-- Name: hse_task_reminders_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_task_reminders_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_task_reminders_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_task_reminders_id_seq OWNED BY public.hse_task_reminders.id;


--
-- Name: hse_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_tasks (
    id bigint NOT NULL,
    task_code character varying(64) NOT NULL,
    task_type character varying(32) NOT NULL,
    source_event_id bigint,
    source_table character varying(64),
    source_id bigint,
    title character varying(255) NOT NULL,
    description text,
    responsible_person_id bigint,
    responsible_person character varying(128),
    department_id bigint,
    priority character varying(16) DEFAULT 'normal'::character varying,
    deadline date,
    status character varying(32) DEFAULT 'pending'::character varying NOT NULL,
    completed_at timestamp with time zone,
    overdue_days integer DEFAULT 0,
    is_overdue boolean DEFAULT false,
    reminder_sent boolean DEFAULT false,
    escalation_level integer DEFAULT 0,
    created_by bigint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE hse_tasks; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_tasks IS 'HSE统一任务中心表';


--
-- Name: COLUMN hse_tasks.task_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_tasks.task_type IS '任务类型 rectification/training/review/inspection';


--
-- Name: COLUMN hse_tasks.priority; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_tasks.priority IS '优先级 low/normal/high/urgent';


--
-- Name: COLUMN hse_tasks.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_tasks.status IS '状态 pending/in_progress/completed/canceled/overdue';


--
-- Name: COLUMN hse_tasks.escalation_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_tasks.escalation_level IS '升级级别 0-未升级 1-一级升级 2-二级升级';


--
-- Name: hse_tasks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_tasks_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_tasks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_tasks_id_seq OWNED BY public.hse_tasks.id;


--
-- Name: hse_todo_sources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_todo_sources (
    source_code character varying(64) NOT NULL,
    module character varying(64) NOT NULL,
    sub_board character varying(64),
    title character varying(128) NOT NULL,
    cadence text[] DEFAULT '{daily}'::text[] NOT NULL,
    detail_api character varying(128) NOT NULL,
    export_columns jsonb DEFAULT '[]'::jsonb NOT NULL,
    link character varying(255),
    enabled boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: hse_training_ledger_monthly; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_training_ledger_monthly (
    id integer NOT NULL,
    trainer_id integer,
    trainer_name text NOT NULL,
    month character(7) NOT NULL,
    expected_count integer DEFAULT 0 NOT NULL,
    actual_count integer DEFAULT 0 NOT NULL,
    missing_count integer DEFAULT 0 NOT NULL,
    incomplete_count integer DEFAULT 0 NOT NULL,
    source text DEFAULT 'excel-import'::text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: hse_training_ledger_monthly_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_training_ledger_monthly_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_training_ledger_monthly_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_training_ledger_monthly_id_seq OWNED BY public.hse_training_ledger_monthly.id;


--
-- Name: hse_untrained_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_untrained_log (
    id integer NOT NULL,
    trainer_id integer NOT NULL,
    trainer_name text,
    month character(7) NOT NULL,
    employee_id integer,
    name text NOT NULL,
    dept_name text,
    status text NOT NULL,
    record_type text DEFAULT 'signin-import'::text,
    session_ref text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT hse_untrained_log_status_check CHECK ((status = ANY (ARRAY['inpost'::text, 'departed'::text])))
);


--
-- Name: hse_untrained_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_untrained_log_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_untrained_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_untrained_log_id_seq OWNED BY public.hse_untrained_log.id;


--
-- Name: hse_warning_record; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_warning_record (
    id bigint NOT NULL,
    warning_code character varying(64) NOT NULL,
    rule_id bigint,
    rule_name character varying(128),
    rule_version character varying(20),
    source_type character varying(32) NOT NULL,
    warning_level character varying(20) NOT NULL,
    target_type character varying(20) DEFAULT 'employee'::character varying NOT NULL,
    target_id bigint,
    target_name character varying(128),
    org_id bigint,
    org_name character varying(128),
    risk_reason text,
    risk_data jsonb,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    rectification_task_id bigint,
    handled_by bigint,
    handled_at timestamp without time zone,
    closed_by bigint,
    closed_at timestamp without time zone,
    close_remark text,
    is_escalated boolean DEFAULT false NOT NULL,
    escalated_at timestamp without time zone,
    original_level character varying(20),
    escalation_notified boolean DEFAULT false NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE hse_warning_record; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_warning_record IS 'Sprint7 预警记录表';


--
-- Name: COLUMN hse_warning_record.source_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_warning_record.source_type IS '预警来源: employee_risk/driver_risk/accident/assessment/management';


--
-- Name: COLUMN hse_warning_record.warning_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_warning_record.warning_level IS '预警等级: critical/major/minor/info';


--
-- Name: COLUMN hse_warning_record.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_warning_record.status IS '状态: pending-待处理/processing-处理中/resolved-已解决/closed-已关闭/ignored-已忽略';


--
-- Name: hse_warning_record_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_warning_record_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_warning_record_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_warning_record_id_seq OWNED BY public.hse_warning_record.id;


--
-- Name: hse_warning_rule; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_warning_rule (
    id bigint NOT NULL,
    rule_code character varying(64) NOT NULL,
    rule_name character varying(128) NOT NULL,
    source_type character varying(32) NOT NULL,
    warning_level character varying(20) NOT NULL,
    target_type character varying(20) DEFAULT 'employee'::character varying NOT NULL,
    condition_config jsonb DEFAULT '{}'::jsonb NOT NULL,
    action_config jsonb DEFAULT '{}'::jsonb NOT NULL,
    description text,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    version character varying(20) DEFAULT 'v1.0'::character varying NOT NULL,
    parent_version_id bigint,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE hse_warning_rule; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_warning_rule IS 'Sprint7 预警规则表 - 版本化管理';


--
-- Name: COLUMN hse_warning_rule.rule_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_warning_rule.rule_code IS '规则编号，唯一标识';


--
-- Name: COLUMN hse_warning_rule.source_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_warning_rule.source_type IS '预警来源: employee_risk-员工风险/driver_risk-驾驶风险/accident-事故/assessment-考核/management-管理履职';


--
-- Name: COLUMN hse_warning_rule.warning_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_warning_rule.warning_level IS '预警等级: critical-重大/major-较大/minor-一般/info-提示';


--
-- Name: COLUMN hse_warning_rule.condition_config; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_warning_rule.condition_config IS '触发条件JSON，如 {"threshold": 80, "operator": ">=", "field": "total_score"}';


--
-- Name: COLUMN hse_warning_rule.action_config; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_warning_rule.action_config IS '处置动作JSON，如 {"auto_dispatch": true, "deadline_days": 7}';


--
-- Name: hse_warning_rule_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_warning_rule_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_warning_rule_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_warning_rule_id_seq OWNED BY public.hse_warning_rule.id;


--
-- Name: hse_warning_rule_version; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_warning_rule_version (
    id bigint NOT NULL,
    rule_id bigint NOT NULL,
    version character varying(20) NOT NULL,
    snapshot jsonb NOT NULL,
    change_log text,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE hse_warning_rule_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_warning_rule_version IS 'Sprint7 预警规则版本管理表';


--
-- Name: hse_warning_rule_version_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_warning_rule_version_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_warning_rule_version_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_warning_rule_version_id_seq OWNED BY public.hse_warning_rule_version.id;


--
-- Name: hse_warning_scheduler; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_warning_scheduler (
    id bigint NOT NULL,
    task_name character varying(128) NOT NULL,
    scan_type character varying(32) NOT NULL,
    cron_expression character varying(64) NOT NULL,
    description text,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    last_execute_time timestamp without time zone,
    next_execute_time timestamp without time zone,
    last_result jsonb,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE hse_warning_scheduler; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_warning_scheduler IS 'Sprint7-C 预警调度管理表 - 动态配置自动扫描任务';


--
-- Name: COLUMN hse_warning_scheduler.scan_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_warning_scheduler.scan_type IS '扫描类型: employee_risk-员工风险/driver_risk-驾驶风险/accident-事故/assessment-考核/management-管理/all-全部';


--
-- Name: COLUMN hse_warning_scheduler.cron_expression; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_warning_scheduler.cron_expression IS 'cron表达式，5字段格式，如 0 2 * * * 表示每日凌晨2点';


--
-- Name: COLUMN hse_warning_scheduler.last_result; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_warning_scheduler.last_result IS '上次执行结果JSON，如 {"totalGenerated": 15, "scannedRules": 10}';


--
-- Name: hse_warning_scheduler_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_warning_scheduler_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_warning_scheduler_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_warning_scheduler_id_seq OWNED BY public.hse_warning_scheduler.id;


--
-- Name: hse_warning_task; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.hse_warning_task (
    id bigint NOT NULL,
    task_code character varying(64) NOT NULL,
    warning_id bigint,
    warning_code character varying(64),
    task_title character varying(200) NOT NULL,
    description text,
    responsible_id bigint NOT NULL,
    responsible_name character varying(64),
    org_id bigint,
    org_name character varying(128),
    deadline_date date NOT NULL,
    actual_completion_date date,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    progress integer DEFAULT 0,
    priority character varying(20) DEFAULT 'normal'::character varying,
    process_note text,
    process_attachment jsonb,
    processed_at timestamp without time zone,
    review_by bigint,
    review_name character varying(64),
    review_note text,
    review_attachment jsonb,
    reviewed_at timestamp without time zone,
    review_result character varying(20),
    closed_at timestamp without time zone,
    closed_by bigint,
    close_note text,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE hse_warning_task; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.hse_warning_task IS 'Sprint7 预警整改任务表 - 闭环工作流';


--
-- Name: COLUMN hse_warning_task.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_warning_task.status IS '状态: pending-待下发/dispatched-已下发/processing-处理中/pending_review-待复核/closed-已关闭/rejected-已驳回';


--
-- Name: COLUMN hse_warning_task.priority; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_warning_task.priority IS '优先级: low-低/normal-正常/high-高/urgent-紧急';


--
-- Name: COLUMN hse_warning_task.review_result; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.hse_warning_task.review_result IS '复核结果: approved-通过/rejected-驳回';


--
-- Name: hse_warning_task_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.hse_warning_task_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: hse_warning_task_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.hse_warning_task_id_seq OWNED BY public.hse_warning_task.id;


--
-- Name: import_batch; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.import_batch (
    id bigint NOT NULL,
    batch_no character varying(64) NOT NULL,
    module_name character varying(64) NOT NULL,
    module_code character varying(64) NOT NULL,
    file_name character varying(256) NOT NULL,
    file_path character varying(512),
    file_size bigint DEFAULT 0,
    total_count integer DEFAULT 0,
    success_count integer DEFAULT 0,
    error_count integer DEFAULT 0,
    status character varying(32) DEFAULT 'pending'::character varying,
    started_at timestamp without time zone,
    finished_at timestamp without time zone,
    operator_id bigint,
    operator_name character varying(128),
    remark character varying(512),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    is_deleted boolean DEFAULT false
);


--
-- Name: TABLE import_batch; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.import_batch IS '统一导入批次表';


--
-- Name: COLUMN import_batch.batch_no; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_batch.batch_no IS '批次号';


--
-- Name: COLUMN import_batch.module_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_batch.module_name IS '模块名称';


--
-- Name: COLUMN import_batch.module_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_batch.module_code IS '模块编码';


--
-- Name: COLUMN import_batch.file_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_batch.file_name IS '文件名';


--
-- Name: COLUMN import_batch.file_path; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_batch.file_path IS '文件存储路径';


--
-- Name: COLUMN import_batch.file_size; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_batch.file_size IS '文件大小（字节）';


--
-- Name: COLUMN import_batch.total_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_batch.total_count IS '总记录数';


--
-- Name: COLUMN import_batch.success_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_batch.success_count IS '成功数';


--
-- Name: COLUMN import_batch.error_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_batch.error_count IS '错误数';


--
-- Name: COLUMN import_batch.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_batch.status IS '状态: pending/processing/completed/failed';


--
-- Name: COLUMN import_batch.started_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_batch.started_at IS '开始时间';


--
-- Name: COLUMN import_batch.finished_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_batch.finished_at IS '结束时间';


--
-- Name: COLUMN import_batch.operator_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_batch.operator_id IS '操作人ID';


--
-- Name: COLUMN import_batch.operator_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_batch.operator_name IS '操作人姓名';


--
-- Name: import_batch_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.import_batch_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: import_batch_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.import_batch_id_seq OWNED BY public.import_batch.id;


--
-- Name: import_error_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.import_error_log (
    id bigint NOT NULL,
    batch_id bigint NOT NULL,
    row_number integer DEFAULT 0,
    field_name character varying(128),
    field_value text,
    error_code character varying(64),
    error_message character varying(512) NOT NULL,
    raw_data jsonb,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    is_deleted boolean DEFAULT false
);


--
-- Name: TABLE import_error_log; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.import_error_log IS '导入错误日志表';


--
-- Name: COLUMN import_error_log.batch_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_error_log.batch_id IS '批次ID（关联import_batch.id）';


--
-- Name: COLUMN import_error_log.row_number; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_error_log.row_number IS '行号';


--
-- Name: COLUMN import_error_log.field_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_error_log.field_name IS '字段名';


--
-- Name: COLUMN import_error_log.field_value; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_error_log.field_value IS '字段值';


--
-- Name: COLUMN import_error_log.error_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_error_log.error_code IS '错误码';


--
-- Name: COLUMN import_error_log.error_message; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_error_log.error_message IS '错误信息';


--
-- Name: COLUMN import_error_log.raw_data; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_error_log.raw_data IS '原始行数据（JSON）';


--
-- Name: import_error_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.import_error_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: import_error_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.import_error_log_id_seq OWNED BY public.import_error_log.id;


--
-- Name: import_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.import_logs (
    id integer NOT NULL,
    file_record_id integer,
    job_id uuid DEFAULT gen_random_uuid() NOT NULL,
    module_type character varying(50) NOT NULL,
    data_period date NOT NULL,
    target_table character varying(200) NOT NULL,
    total_rows integer DEFAULT 0,
    inserted_rows integer DEFAULT 0,
    updated_rows integer DEFAULT 0,
    skipped_rows integer DEFAULT 0,
    error_count integer DEFAULT 0,
    status character varying(20) DEFAULT 'pending'::character varying,
    started_at timestamp without time zone,
    finished_at timestamp without time zone,
    operator character varying(100) DEFAULT ''::character varying,
    error_details jsonb DEFAULT '[]'::jsonb,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: TABLE import_logs; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.import_logs IS '数据导入日志表（增强版）';


--
-- Name: COLUMN import_logs.job_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_logs.job_id IS '导入任务UUID';


--
-- Name: COLUMN import_logs.module_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_logs.module_type IS '模块类型';


--
-- Name: COLUMN import_logs.data_period; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_logs.data_period IS '数据期间';


--
-- Name: COLUMN import_logs.target_table; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_logs.target_table IS '目标表名';


--
-- Name: COLUMN import_logs.error_details; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.import_logs.error_details IS '错误详情JSON';


--
-- Name: import_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.import_logs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: import_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.import_logs_id_seq OWNED BY public.import_logs.id;


--
-- Name: inspection_checklist_item; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inspection_checklist_item (
    id bigint NOT NULL,
    template_id bigint NOT NULL,
    item_code character varying(64),
    item_name character varying(128) NOT NULL,
    item_category character varying(64),
    description text,
    standard_requirement text,
    inspection_method text,
    sort_order integer DEFAULT 0,
    is_required boolean DEFAULT true NOT NULL,
    remark text,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE inspection_checklist_item; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.inspection_checklist_item IS 'HSE检查项模板表（Sprint5.4 v65）';


--
-- Name: COLUMN inspection_checklist_item.template_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_item.template_id IS '关联检查清单模板ID';


--
-- Name: COLUMN inspection_checklist_item.item_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_item.item_code IS '检查项编号';


--
-- Name: COLUMN inspection_checklist_item.item_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_item.item_name IS '检查项名称';


--
-- Name: COLUMN inspection_checklist_item.item_category; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_item.item_category IS '检查项分类';


--
-- Name: COLUMN inspection_checklist_item.description; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_item.description IS '检查项描述';


--
-- Name: COLUMN inspection_checklist_item.standard_requirement; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_item.standard_requirement IS '标准要求';


--
-- Name: COLUMN inspection_checklist_item.inspection_method; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_item.inspection_method IS '检查方法';


--
-- Name: COLUMN inspection_checklist_item.sort_order; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_item.sort_order IS '排序序号';


--
-- Name: COLUMN inspection_checklist_item.is_required; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_item.is_required IS '是否必检';


--
-- Name: COLUMN inspection_checklist_item.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_item.is_deleted IS '软删除标识';


--
-- Name: inspection_checklist_item_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.inspection_checklist_item_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: inspection_checklist_item_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.inspection_checklist_item_id_seq OWNED BY public.inspection_checklist_item.id;


--
-- Name: inspection_checklist_template; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inspection_checklist_template (
    id bigint NOT NULL,
    template_name character varying(128) NOT NULL,
    template_code character varying(64) NOT NULL,
    template_category character varying(32),
    description text,
    version character varying(16) DEFAULT '1.0'::character varying NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    applicable_scope text,
    remark text,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE inspection_checklist_template; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.inspection_checklist_template IS 'HSE检查清单模板表（Sprint5.4 v65）';


--
-- Name: COLUMN inspection_checklist_template.template_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_template.template_name IS '模板名称';


--
-- Name: COLUMN inspection_checklist_template.template_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_template.template_code IS '模板编号（唯一）';


--
-- Name: COLUMN inspection_checklist_template.template_category; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_template.template_category IS '模板分类：safety/health/environment/fire/equipment/quality';


--
-- Name: COLUMN inspection_checklist_template.description; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_template.description IS '模板描述';


--
-- Name: COLUMN inspection_checklist_template.version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_template.version IS '模板版本';


--
-- Name: COLUMN inspection_checklist_template.is_active; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_template.is_active IS '是否启用';


--
-- Name: COLUMN inspection_checklist_template.applicable_scope; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_template.applicable_scope IS '适用范围';


--
-- Name: COLUMN inspection_checklist_template.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_checklist_template.is_deleted IS '软删除标识';


--
-- Name: inspection_checklist_template_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.inspection_checklist_template_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: inspection_checklist_template_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.inspection_checklist_template_id_seq OWNED BY public.inspection_checklist_template.id;


--
-- Name: inspection_plan; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inspection_plan (
    id bigint NOT NULL,
    plan_name character varying(128) NOT NULL,
    plan_code character varying(64) NOT NULL,
    plan_type character varying(32) DEFAULT 'routine'::character varying NOT NULL,
    plan_category character varying(32),
    description text,
    scope_description text,
    inspection_items jsonb,
    frequency character varying(32) DEFAULT 'monthly'::character varying NOT NULL,
    frequency_interval integer DEFAULT 1,
    start_date date NOT NULL,
    end_date date,
    next_inspection_date date,
    responsible_id bigint NOT NULL,
    assignee_ids bigint[],
    department_id bigint,
    position_id bigint,
    is_active boolean DEFAULT true NOT NULL,
    approval_required boolean DEFAULT false NOT NULL,
    approval_level integer DEFAULT 1,
    ai_analysis_enabled boolean DEFAULT false NOT NULL,
    ai_last_analysis_date timestamp without time zone,
    ai_last_suggestion text,
    remark text,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    template_id bigint
);


--
-- Name: TABLE inspection_plan; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.inspection_plan IS 'HSE检查计划表（Sprint5.4 v64）';


--
-- Name: COLUMN inspection_plan.plan_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.plan_name IS '计划名称';


--
-- Name: COLUMN inspection_plan.plan_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.plan_code IS '计划编号（唯一）';


--
-- Name: COLUMN inspection_plan.plan_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.plan_type IS '计划类型：routine/periodic/special/audit/external/emergency';


--
-- Name: COLUMN inspection_plan.plan_category; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.plan_category IS '计划分类：safety/health/environment/fire/equipment/quality';


--
-- Name: COLUMN inspection_plan.description; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.description IS '计划描述';


--
-- Name: COLUMN inspection_plan.scope_description; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.scope_description IS '检查范围描述';


--
-- Name: COLUMN inspection_plan.inspection_items; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.inspection_items IS '检查项清单（JSONB）';


--
-- Name: COLUMN inspection_plan.frequency; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.frequency IS '检查频率：daily/weekly/monthly/quarterly/yearly/once';


--
-- Name: COLUMN inspection_plan.frequency_interval; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.frequency_interval IS '频率间隔（如每2周）';


--
-- Name: COLUMN inspection_plan.start_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.start_date IS '开始日期';


--
-- Name: COLUMN inspection_plan.end_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.end_date IS '结束日期';


--
-- Name: COLUMN inspection_plan.next_inspection_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.next_inspection_date IS '下次检查日期';


--
-- Name: COLUMN inspection_plan.responsible_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.responsible_id IS '责任人ID（关联employee.id）';


--
-- Name: COLUMN inspection_plan.assignee_ids; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.assignee_ids IS '执行人员ID列表';


--
-- Name: COLUMN inspection_plan.department_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.department_id IS '所属部门';


--
-- Name: COLUMN inspection_plan.position_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.position_id IS '适用岗位';


--
-- Name: COLUMN inspection_plan.is_active; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.is_active IS '是否启用';


--
-- Name: COLUMN inspection_plan.approval_required; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.approval_required IS '是否需要审批';


--
-- Name: COLUMN inspection_plan.approval_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.approval_level IS '审批级别';


--
-- Name: COLUMN inspection_plan.ai_analysis_enabled; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.ai_analysis_enabled IS '是否启用AI分析';


--
-- Name: COLUMN inspection_plan.ai_last_analysis_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.ai_last_analysis_date IS '上次AI分析日期';


--
-- Name: COLUMN inspection_plan.ai_last_suggestion; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.ai_last_suggestion IS 'AI建议（仅参考）';


--
-- Name: COLUMN inspection_plan.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.is_deleted IS '软删除标识';


--
-- Name: COLUMN inspection_plan.template_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_plan.template_id IS '关联检查清单模板ID';


--
-- Name: inspection_plan_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.inspection_plan_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: inspection_plan_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.inspection_plan_id_seq OWNED BY public.inspection_plan.id;


--
-- Name: inspection_record; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inspection_record (
    id bigint NOT NULL,
    task_id bigint NOT NULL,
    plan_id bigint,
    employee_id bigint NOT NULL,
    position_id bigint,
    inspection_time timestamp without time zone NOT NULL,
    inspection_location character varying(128),
    item_name character varying(128) NOT NULL,
    item_category character varying(64),
    item_code character varying(64),
    result character varying(20) DEFAULT 'pass'::character varying NOT NULL,
    comment text,
    photos jsonb,
    attachments jsonb,
    ai_analysis text,
    ai_suggestion text,
    ai_confidence numeric(5,2),
    is_hazard_detected boolean DEFAULT false NOT NULL,
    hazard_record_id bigint,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE inspection_record; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.inspection_record IS 'HSE检查记录表（Sprint5.4 v64）';


--
-- Name: COLUMN inspection_record.task_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.task_id IS '关联检查任务ID';


--
-- Name: COLUMN inspection_record.plan_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.plan_id IS '关联检查计划ID';


--
-- Name: COLUMN inspection_record.employee_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.employee_id IS '检查人员ID（关联employee.id）';


--
-- Name: COLUMN inspection_record.position_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.position_id IS '检查人员岗位ID';


--
-- Name: COLUMN inspection_record.inspection_time; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.inspection_time IS '检查时间';


--
-- Name: COLUMN inspection_record.inspection_location; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.inspection_location IS '检查地点';


--
-- Name: COLUMN inspection_record.item_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.item_name IS '检查项名称';


--
-- Name: COLUMN inspection_record.item_category; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.item_category IS '检查项分类';


--
-- Name: COLUMN inspection_record.item_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.item_code IS '检查项编号';


--
-- Name: COLUMN inspection_record.result; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.result IS '检查结果：pass/fail/pending/not_applicable';


--
-- Name: COLUMN inspection_record.comment; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.comment IS '备注说明';


--
-- Name: COLUMN inspection_record.photos; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.photos IS '现场照片列表（JSONB）';


--
-- Name: COLUMN inspection_record.attachments; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.attachments IS '附件列表（JSONB）';


--
-- Name: COLUMN inspection_record.ai_analysis; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.ai_analysis IS 'AI分析结果（仅参考）';


--
-- Name: COLUMN inspection_record.ai_suggestion; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.ai_suggestion IS 'AI建议（仅参考）';


--
-- Name: COLUMN inspection_record.ai_confidence; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.ai_confidence IS 'AI置信度';


--
-- Name: COLUMN inspection_record.is_hazard_detected; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.is_hazard_detected IS '是否发现隐患';


--
-- Name: COLUMN inspection_record.hazard_record_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.hazard_record_id IS '关联隐患记录ID';


--
-- Name: COLUMN inspection_record.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_record.is_deleted IS '软删除标识';


--
-- Name: inspection_record_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.inspection_record_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: inspection_record_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.inspection_record_id_seq OWNED BY public.inspection_record.id;


--
-- Name: inspection_task; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inspection_task (
    id bigint NOT NULL,
    plan_id bigint NOT NULL,
    task_name character varying(128) NOT NULL,
    task_code character varying(64) NOT NULL,
    assignee_id bigint NOT NULL,
    inspectors bigint[],
    scheduled_date date NOT NULL,
    due_date date,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    priority character varying(20) DEFAULT 'normal'::character varying NOT NULL,
    progress integer DEFAULT 0 NOT NULL,
    inspection_items jsonb,
    actual_start_time timestamp without time zone,
    actual_end_time timestamp without time zone,
    result_summary text,
    completed_items_count integer DEFAULT 0,
    total_items_count integer DEFAULT 0,
    hazards_found_count integer DEFAULT 0,
    supervisor_id bigint,
    approval_status character varying(20) DEFAULT 'pending'::character varying,
    approval_comment text,
    approval_time timestamp without time zone,
    approved_by bigint,
    is_deleted boolean DEFAULT false NOT NULL,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE inspection_task; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.inspection_task IS 'HSE检查任务表（Sprint5.4 v64）';


--
-- Name: COLUMN inspection_task.plan_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.plan_id IS '关联检查计划ID';


--
-- Name: COLUMN inspection_task.task_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.task_name IS '任务名称';


--
-- Name: COLUMN inspection_task.task_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.task_code IS '任务编号（唯一）';


--
-- Name: COLUMN inspection_task.assignee_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.assignee_id IS '执行人ID（关联employee.id）';


--
-- Name: COLUMN inspection_task.inspectors; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.inspectors IS '检查人员ID列表';


--
-- Name: COLUMN inspection_task.scheduled_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.scheduled_date IS '计划执行日期';


--
-- Name: COLUMN inspection_task.due_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.due_date IS '截止日期';


--
-- Name: COLUMN inspection_task.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.status IS '任务状态：pending/in_progress/completed/cancelled/overdue';


--
-- Name: COLUMN inspection_task.priority; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.priority IS '优先级：low/normal/high/urgent';


--
-- Name: COLUMN inspection_task.progress; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.progress IS '进度（0-100）';


--
-- Name: COLUMN inspection_task.inspection_items; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.inspection_items IS '检查项列表（JSONB）';


--
-- Name: COLUMN inspection_task.actual_start_time; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.actual_start_time IS '实际开始时间';


--
-- Name: COLUMN inspection_task.actual_end_time; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.actual_end_time IS '实际结束时间';


--
-- Name: COLUMN inspection_task.result_summary; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.result_summary IS '结果摘要';


--
-- Name: COLUMN inspection_task.completed_items_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.completed_items_count IS '已完成检查项数';


--
-- Name: COLUMN inspection_task.total_items_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.total_items_count IS '总检查项数';


--
-- Name: COLUMN inspection_task.hazards_found_count; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.hazards_found_count IS '发现问题数';


--
-- Name: COLUMN inspection_task.supervisor_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.supervisor_id IS '监督人ID';


--
-- Name: COLUMN inspection_task.approval_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.approval_status IS '审批状态：pending/approved/rejected';


--
-- Name: COLUMN inspection_task.approval_comment; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.approval_comment IS '审批意见';


--
-- Name: COLUMN inspection_task.approval_time; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.approval_time IS '审批时间';


--
-- Name: COLUMN inspection_task.approved_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.approved_by IS '审批人ID';


--
-- Name: COLUMN inspection_task.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.inspection_task.is_deleted IS '软删除标识';


--
-- Name: inspection_task_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.inspection_task_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: inspection_task_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.inspection_task_id_seq OWNED BY public.inspection_task.id;


--
-- Name: insurance_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.insurance_history (
    id bigint NOT NULL,
    vehicle_id bigint NOT NULL,
    plate character varying(16) NOT NULL,
    insurance_type character varying(32),
    start_date date NOT NULL,
    end_date date NOT NULL,
    premium numeric(12,2) DEFAULT 0.00,
    is_current boolean DEFAULT false NOT NULL,
    policy_no character varying(64),
    insurer character varying(64),
    remark character varying(512),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE insurance_history; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.insurance_history IS '车辆保险历史表';


--
-- Name: COLUMN insurance_history.vehicle_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.insurance_history.vehicle_id IS '车辆ID';


--
-- Name: COLUMN insurance_history.plate; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.insurance_history.plate IS '车牌号(冗余便于查询)';


--
-- Name: COLUMN insurance_history.insurance_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.insurance_history.insurance_type IS '保险类型';


--
-- Name: COLUMN insurance_history.start_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.insurance_history.start_date IS '保险起期';


--
-- Name: COLUMN insurance_history.end_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.insurance_history.end_date IS '保险止期';


--
-- Name: COLUMN insurance_history.premium; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.insurance_history.premium IS '保费';


--
-- Name: COLUMN insurance_history.is_current; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.insurance_history.is_current IS '是否当前有效';


--
-- Name: COLUMN insurance_history.policy_no; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.insurance_history.policy_no IS '保单号';


--
-- Name: COLUMN insurance_history.insurer; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.insurance_history.insurer IS '承保公司';


--
-- Name: insurance_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.insurance_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: insurance_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.insurance_history_id_seq OWNED BY public.insurance_history.id;


--
-- Name: legacy_migration_batches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.legacy_migration_batches (
    batch_id character varying(64) NOT NULL,
    source_file text NOT NULL,
    source_sha256 character(64) NOT NULL,
    dry_run boolean DEFAULT false NOT NULL,
    status character varying(24) DEFAULT 'running'::character varying NOT NULL,
    total_lines integer DEFAULT 0 NOT NULL,
    processed_lines integer DEFAULT 0 NOT NULL,
    staged_count integer DEFAULT 0 NOT NULL,
    orphan_count integer DEFAULT 0 NOT NULL,
    failed_count integer DEFAULT 0 NOT NULL,
    checkpoint_line integer DEFAULT 0 NOT NULL,
    last_error text,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    CONSTRAINT legacy_migration_batches_status_check CHECK (((status)::text = ANY (ARRAY[('running'::character varying)::text, ('completed'::character varying)::text, ('completed_with_errors'::character varying)::text, ('failed'::character varying)::text])))
);


--
-- Name: legacy_migration_failures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.legacy_migration_failures (
    id bigint NOT NULL,
    batch_id character varying(64) NOT NULL,
    line_no integer NOT NULL,
    entity character varying(32),
    legacy_id character varying(128),
    error_code character varying(64) NOT NULL,
    error_message text NOT NULL,
    raw_sha256 character(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: legacy_migration_failures_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.legacy_migration_failures_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: legacy_migration_failures_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.legacy_migration_failures_id_seq OWNED BY public.legacy_migration_failures.id;


--
-- Name: legacy_migration_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.legacy_migration_records (
    id bigint NOT NULL,
    batch_id character varying(64) NOT NULL,
    source character varying(32) NOT NULL,
    entity character varying(32) NOT NULL,
    legacy_id character varying(128) NOT NULL,
    legacy_parent_id character varying(128),
    normalized jsonb NOT NULL,
    payload_sha256 character(64) NOT NULL,
    target_table character varying(64),
    target_pg_id bigint,
    status character varying(16) DEFAULT 'staged'::character varying NOT NULL,
    first_seen_line integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT legacy_migration_records_status_check CHECK (((status)::text = ANY ((ARRAY['staged'::character varying, 'mapped'::character varying, 'orphan'::character varying])::text[])))
);


--
-- Name: legacy_migration_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.legacy_migration_records_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: legacy_migration_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.legacy_migration_records_id_seq OWNED BY public.legacy_migration_records.id;


--
-- Name: license_demerit_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.license_demerit_records (
    id bigint NOT NULL,
    employee_id bigint,
    employee_name character varying(64),
    license_no character varying(64),
    license_type character varying(32),
    demerit_points integer DEFAULT 0,
    demerit_reason text,
    demerit_date date,
    vehicle_no character varying(32),
    status character varying(32) DEFAULT 'active'::character varying,
    is_deleted boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: license_demerit_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.license_demerit_records_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: license_demerit_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.license_demerit_records_id_seq OWNED BY public.license_demerit_records.id;


--
-- Name: login_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.login_attempts (
    id integer NOT NULL,
    username character varying(50) NOT NULL,
    ip_address character varying(45),
    success boolean DEFAULT false NOT NULL,
    attempt_time timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: TABLE login_attempts; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.login_attempts IS '登录失败尝试记录（用于账户锁定）';


--
-- Name: login_attempts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.login_attempts_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: login_attempts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.login_attempts_id_seq OWNED BY public.login_attempts.id;


--
-- Name: meeting_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.meeting_records (
    id bigint NOT NULL,
    meeting_code character varying(50) NOT NULL,
    meeting_name character varying(100) NOT NULL,
    meeting_date date NOT NULL,
    meeting_type character varying(50) DEFAULT '安全会议'::character varying,
    organizer character varying(50),
    employee_id bigint NOT NULL,
    employee_code character varying(50),
    employee_name character varying(50) NOT NULL,
    "position" character varying(50),
    attendance_status character varying(20) DEFAULT 'attend'::character varying NOT NULL,
    sign_time timestamp with time zone,
    remark text,
    is_deleted boolean DEFAULT false,
    created_by bigint,
    created_by_name character varying(50),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE meeting_records; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.meeting_records IS '安全会议出席记录（RESP-004 缺席×2，缺签兜底由每日扫描判定）';


--
-- Name: COLUMN meeting_records.attendance_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.meeting_records.attendance_status IS '出席状态：attend/absent/not_required';


--
-- Name: meeting_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.meeting_records_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: meeting_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.meeting_records_id_seq OWNED BY public.meeting_records.id;


--
-- Name: menus; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.menus (
    id bigint NOT NULL,
    parent_id bigint,
    name character varying(100) NOT NULL,
    path character varying(255),
    component character varying(255),
    icon character varying(100),
    permission character varying(100),
    type character varying(20) DEFAULT 'menu'::character varying NOT NULL,
    sort_order integer DEFAULT 0,
    is_active boolean DEFAULT true NOT NULL,
    hidden boolean DEFAULT false NOT NULL,
    keep_alive boolean DEFAULT false NOT NULL,
    redirect character varying(255),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE menus; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.menus IS '菜单表';


--
-- Name: COLUMN menus.id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menus.id IS '主键';


--
-- Name: COLUMN menus.parent_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menus.parent_id IS '父菜单ID（0或NULL表示一级菜单）';


--
-- Name: COLUMN menus.name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menus.name IS '菜单名称';


--
-- Name: COLUMN menus.path; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menus.path IS '路由路径';


--
-- Name: COLUMN menus.component; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menus.component IS '前端组件路径';


--
-- Name: COLUMN menus.icon; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menus.icon IS '图标名称';


--
-- Name: COLUMN menus.permission; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menus.permission IS '权限标识（如 dashboard:view）';


--
-- Name: COLUMN menus.type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menus.type IS '类型：menu（菜单）/ button（按钮）/ api（接口）';


--
-- Name: COLUMN menus.sort_order; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menus.sort_order IS '排序序号';


--
-- Name: COLUMN menus.is_active; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menus.is_active IS '是否启用';


--
-- Name: COLUMN menus.hidden; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menus.hidden IS '是否在侧边栏隐藏';


--
-- Name: COLUMN menus.keep_alive; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menus.keep_alive IS '是否缓存';


--
-- Name: COLUMN menus.redirect; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.menus.redirect IS '重定向路径';


--
-- Name: menus_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.menus_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: menus_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.menus_id_seq OWNED BY public.menus.id;


--
-- Name: migration_010_created_objects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.migration_010_created_objects (
    object_type character varying(16) NOT NULL,
    object_name character varying(160) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    definition_fingerprint text,
    CONSTRAINT migration_010_created_objects_object_type_check CHECK (((object_type)::text = ANY ((ARRAY['column'::character varying, 'index'::character varying, 'table'::character varying])::text[])))
);


--
-- Name: migration_backup_registry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.migration_backup_registry (
    id integer NOT NULL,
    migration_name character varying(200) NOT NULL,
    backup_file character varying(500) NOT NULL,
    checksum character varying(64),
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: migration_backup_registry_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.migration_backup_registry_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: migration_backup_registry_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.migration_backup_registry_id_seq OWNED BY public.migration_backup_registry.id;


--
-- Name: migration_baseline; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.migration_baseline (
    id integer NOT NULL,
    migration_name character varying(200) NOT NULL,
    table_name character varying(200) NOT NULL,
    row_count integer,
    baseline_at timestamp with time zone DEFAULT now()
);


--
-- Name: migration_baseline_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.migration_baseline_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: migration_baseline_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.migration_baseline_id_seq OWNED BY public.migration_baseline.id;


--
-- Name: mobile_dispatch_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mobile_dispatch_tasks (
    id bigint NOT NULL,
    record_type character varying(16) NOT NULL,
    record_id bigint NOT NULL,
    title character varying(200),
    description text,
    assigner_employee_id bigint NOT NULL,
    assigner_name character varying(100),
    assignee_employee_id bigint NOT NULL,
    assignee_name character varying(100),
    town character varying(64),
    status character varying(16) DEFAULT 'pending'::character varying NOT NULL,
    note character varying(500),
    complete_note character varying(500),
    due_date date,
    client_request_id character varying(64),
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT mobile_dispatch_tasks_record_type_check CHECK (((record_type)::text = ANY ((ARRAY['patrol'::character varying, 'hazard'::character varying])::text[]))),
    CONSTRAINT mobile_dispatch_tasks_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'done'::character varying])::text[])))
);


--
-- Name: mobile_dispatch_tasks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.mobile_dispatch_tasks_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: mobile_dispatch_tasks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.mobile_dispatch_tasks_id_seq OWNED BY public.mobile_dispatch_tasks.id;


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    title character varying(200) NOT NULL,
    content text,
    type character varying(30) DEFAULT 'system'::character varying NOT NULL,
    biz_type character varying(50),
    biz_id character varying(100),
    is_read boolean DEFAULT false NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    read_at timestamp without time zone
);


--
-- Name: TABLE notifications; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.notifications IS '站内消息通知表';


--
-- Name: COLUMN notifications.type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.notifications.type IS '消息类型：system系统 workflow工作流 alert告警';


--
-- Name: COLUMN notifications.biz_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.notifications.biz_type IS '业务类型：workflow_instance workflow_task等';


--
-- Name: COLUMN notifications.biz_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.notifications.biz_id IS '业务ID，如流程实例ID、任务ID';


--
-- Name: notifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.notifications_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: notifications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.notifications_id_seq OWNED BY public.notifications.id;


--
-- Name: over_age_personnel; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.over_age_personnel (
    id bigint NOT NULL,
    personnel_id bigint,
    name character varying(32) NOT NULL,
    id_card character varying(32),
    gender character varying(8),
    birth_date date,
    age integer NOT NULL,
    dept character varying(64),
    "position" character varying(64),
    hire_date date,
    person_type character varying(32),
    control_type character varying(32),
    is_to_optimize boolean DEFAULT false NOT NULL,
    actual_insurance character varying(64),
    has_injury boolean DEFAULT false,
    has_employer boolean DEFAULT false,
    compliance character varying(32),
    expire_date date,
    optimize_status character varying(16) DEFAULT '待处理'::character varying,
    optimize_date date,
    optimize_remark character varying(512),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE over_age_personnel; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.over_age_personnel IS '超龄人员管控表';


--
-- Name: COLUMN over_age_personnel.personnel_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.over_age_personnel.personnel_id IS '关联 personnel.id';


--
-- Name: COLUMN over_age_personnel.name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.over_age_personnel.name IS '姓名';


--
-- Name: COLUMN over_age_personnel.id_card; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.over_age_personnel.id_card IS '身份证号';


--
-- Name: COLUMN over_age_personnel.age; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.over_age_personnel.age IS '当前年龄';


--
-- Name: COLUMN over_age_personnel.person_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.over_age_personnel.person_type IS '生产人员/管理人员';


--
-- Name: COLUMN over_age_personnel.control_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.over_age_personnel.control_type IS '管控类型: 年龄临界预警/3个月内到达70周岁';


--
-- Name: COLUMN over_age_personnel.is_to_optimize; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.over_age_personnel.is_to_optimize IS '是否列入待优化';


--
-- Name: COLUMN over_age_personnel.optimize_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.over_age_personnel.optimize_status IS '优化状态: 待处理/已优化/暂缓';


--
-- Name: over_age_personnel_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.over_age_personnel_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: over_age_personnel_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.over_age_personnel_id_seq OWNED BY public.over_age_personnel.id;


--
-- Name: personnel; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.personnel (
    id bigint NOT NULL,
    name character varying(32) NOT NULL,
    employee_code character varying(32),
    id_card character varying(32),
    gender character varying(8),
    birth_date date,
    age integer,
    dept character varying(64),
    dept_id bigint,
    "position" character varying(64),
    hire_date date,
    leave_date date,
    person_category character varying(32),
    person_type character varying(32),
    is_public_welfare boolean DEFAULT false NOT NULL,
    phone character varying(32),
    status character varying(16) DEFAULT '在职'::character varying,
    remark character varying(512),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE personnel; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.personnel IS '人员基础信息表';


--
-- Name: COLUMN personnel.name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel.name IS '姓名';


--
-- Name: COLUMN personnel.employee_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel.employee_code IS '工号';


--
-- Name: COLUMN personnel.id_card; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel.id_card IS '身份证号';


--
-- Name: COLUMN personnel.gender; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel.gender IS '性别';


--
-- Name: COLUMN personnel.birth_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel.birth_date IS '出生日期';


--
-- Name: COLUMN personnel.age; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel.age IS '年龄';


--
-- Name: COLUMN personnel.dept; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel.dept IS '部门/班组';


--
-- Name: COLUMN personnel.dept_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel.dept_id IS '部门ID';


--
-- Name: COLUMN personnel."position"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel."position" IS '岗位';


--
-- Name: COLUMN personnel.hire_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel.hire_date IS '入职日期';


--
-- Name: COLUMN personnel.leave_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel.leave_date IS '离职日期';


--
-- Name: COLUMN personnel.person_category; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel.person_category IS '人员分类: 适龄人员/超龄人员';


--
-- Name: COLUMN personnel.person_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel.person_type IS '人员类型: 生产人员/管理人员';


--
-- Name: COLUMN personnel.is_public_welfare; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel.is_public_welfare IS '是否公益岗';


--
-- Name: COLUMN personnel.phone; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel.phone IS '联系电话';


--
-- Name: COLUMN personnel.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel.status IS '状态: 在职/离职';


--
-- Name: personnel_assessment_summary; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.personnel_assessment_summary (
    id bigint NOT NULL,
    summary_no character varying(64),
    period_type character varying(32) DEFAULT 'quarterly'::character varying,
    period_year integer,
    period_label character varying(32),
    employee_id bigint,
    employee_name character varying(128),
    employee_no character varying(64),
    dept_id bigint,
    dept_name character varying(128),
    "position" character varying(128),
    total_training_hours numeric(8,2) DEFAULT 0,
    avg_assessment_score numeric(8,2) DEFAULT 0,
    training_score numeric(8,2) DEFAULT 0,
    assessment_score_value numeric(8,2) DEFAULT 0,
    violation_score numeric(8,2) DEFAULT 0,
    hazard_score numeric(8,2) DEFAULT 0,
    risk_score numeric(8,2) DEFAULT 0,
    total_score numeric(8,2) DEFAULT 0,
    grade character varying(16),
    training_records_count integer DEFAULT 0,
    assessment_records_count integer DEFAULT 0,
    violation_count integer DEFAULT 0,
    hazard_rectify_count integer DEFAULT 0,
    risk_impl_count integer DEFAULT 0,
    data_sources jsonb DEFAULT '{}'::jsonb,
    calculation_details jsonb DEFAULT '{}'::jsonb,
    status character varying(32) DEFAULT 'draft'::character varying,
    approved_by_id bigint,
    approved_at timestamp with time zone,
    remark text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    is_deleted boolean DEFAULT false
);


--
-- Name: personnel_assessment_summary_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.personnel_assessment_summary_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: personnel_assessment_summary_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.personnel_assessment_summary_id_seq OWNED BY public.personnel_assessment_summary.id;


--
-- Name: personnel_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.personnel_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: personnel_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.personnel_id_seq OWNED BY public.personnel.id;


--
-- Name: personnel_insurance; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.personnel_insurance (
    id bigint NOT NULL,
    employee_id bigint,
    personnel_id bigint,
    person_name character varying(32),
    department character varying(100),
    "position" character varying(100),
    insurance_type character varying(32),
    coverage_amount numeric(12,2) DEFAULT 0.00,
    premium numeric(12,2) DEFAULT 0.00,
    start_date date,
    expire_date date,
    is_current boolean DEFAULT true NOT NULL,
    policy_no character varying(64),
    remark character varying(512),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE personnel_insurance; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.personnel_insurance IS '人员参保记录表';


--
-- Name: COLUMN personnel_insurance.employee_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel_insurance.employee_id IS '人员主数据稳定ID（employee.id，关联主键）';


--
-- Name: COLUMN personnel_insurance.personnel_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel_insurance.personnel_id IS '兼容期保留旧列（曾写入 employee.id）；新建记录不再使用';


--
-- Name: COLUMN personnel_insurance.person_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel_insurance.person_name IS '姓名(快照，服务端从花名册解析)';


--
-- Name: COLUMN personnel_insurance.department; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel_insurance.department IS '部门(快照，服务端从花名册解析)';


--
-- Name: COLUMN personnel_insurance."position"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel_insurance."position" IS '岗位(快照，服务端从花名册解析)';


--
-- Name: COLUMN personnel_insurance.insurance_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel_insurance.insurance_type IS '险种: 工伤险/雇主责任险';


--
-- Name: COLUMN personnel_insurance.coverage_amount; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel_insurance.coverage_amount IS '保额(万)';


--
-- Name: COLUMN personnel_insurance.premium; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel_insurance.premium IS '年保费(元)';


--
-- Name: COLUMN personnel_insurance.start_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel_insurance.start_date IS '保险起期';


--
-- Name: COLUMN personnel_insurance.expire_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel_insurance.expire_date IS '保险止期';


--
-- Name: COLUMN personnel_insurance.is_current; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel_insurance.is_current IS '是否当前有效';


--
-- Name: COLUMN personnel_insurance.policy_no; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.personnel_insurance.policy_no IS '保单号';


--
-- Name: personnel_insurance_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.personnel_insurance_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: personnel_insurance_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.personnel_insurance_id_seq OWNED BY public.personnel_insurance.id;


--
-- Name: pg_sync_outbox; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pg_sync_outbox (
    id bigint NOT NULL,
    aggregate_type character varying(32) NOT NULL,
    aggregate_id bigint NOT NULL,
    sync_revision bigint NOT NULL,
    event_type character varying(16) DEFAULT 'upsert'::character varying NOT NULL,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    reclaim_count integer DEFAULT 0 NOT NULL,
    next_retry_at timestamp with time zone DEFAULT now() NOT NULL,
    locked_at timestamp with time zone,
    locked_by character varying(64),
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone,
    CONSTRAINT pg_sync_outbox_aggregate_type_check CHECK (((aggregate_type)::text = ANY ((ARRAY['patrol'::character varying, 'activity'::character varying, 'hazard'::character varying, 'induction_ledger'::character varying])::text[]))),
    CONSTRAINT pg_sync_outbox_event_type_check CHECK (((event_type)::text = ANY ((ARRAY['upsert'::character varying, 'void'::character varying])::text[]))),
    CONSTRAINT pg_sync_outbox_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'processing'::character varying, 'retry_wait'::character varying, 'done'::character varying, 'dead'::character varying])::text[]))),
    CONSTRAINT pg_sync_outbox_sync_revision_check CHECK ((sync_revision >= 1))
);


--
-- Name: pg_sync_outbox_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.pg_sync_outbox_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: pg_sync_outbox_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.pg_sync_outbox_id_seq OWNED BY public.pg_sync_outbox.id;


--
-- Name: position; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."position" (
    id bigint NOT NULL,
    position_code character varying(50) NOT NULL,
    name character varying(100) NOT NULL,
    dept_id bigint,
    job_category character varying(50),
    is_special_post boolean DEFAULT false NOT NULL,
    is_safety_critical boolean DEFAULT false NOT NULL,
    safety_duties text,
    sort_order integer DEFAULT 0 NOT NULL,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    risk_level character varying(20) DEFAULT 'medium'::character varying,
    org_type character varying(32),
    responsibility_type character varying(32)
);


--
-- Name: TABLE "position"; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public."position" IS '岗位模型';


--
-- Name: COLUMN "position".position_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public."position".position_code IS '岗位编码（唯一）';


--
-- Name: COLUMN "position".job_category; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public."position".job_category IS '岗位类别: 管理/技术/生产/辅助';


--
-- Name: COLUMN "position".is_special_post; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public."position".is_special_post IS '是否特种作业岗位（电工/焊工/叉车等）';


--
-- Name: COLUMN "position".is_safety_critical; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public."position".is_safety_critical IS '是否安全关键岗';


--
-- Name: COLUMN "position".is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public."position".is_deleted IS '软删除标记';


--
-- Name: COLUMN "position".risk_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public."position".risk_level IS '风险等级: low/medium/high/critical';


--
-- Name: COLUMN "position".org_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public."position".org_type IS '归属组织类型: company/department/center/town_center';


--
-- Name: COLUMN "position".responsibility_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public."position".responsibility_type IS '默认责任类型（冗余，从hse_responsibility_config同步）';


--
-- Name: position_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.position_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: position_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.position_id_seq OWNED BY public."position".id;


--
-- Name: position_safety_profile; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.position_safety_profile (
    id bigint NOT NULL,
    position_id bigint NOT NULL,
    risk_level character varying(20) DEFAULT 'unknown'::character varying NOT NULL,
    risk_score numeric(5,2),
    risk_factors jsonb,
    required_cert_categories text[],
    required_special_operation boolean DEFAULT false NOT NULL,
    required_safety_critical boolean DEFAULT false NOT NULL,
    safety_hazards jsonb,
    safety_procedures text,
    emergency_response text,
    ppe_requirements jsonb,
    work_permit_required boolean DEFAULT false NOT NULL,
    inspection_frequency character varying(32),
    last_risk_assessment_date date,
    assessment_method character varying(32),
    ai_risk_analysis text,
    ai_suggestion text,
    ai_analysis_date timestamp without time zone,
    ai_analysis_version character varying(32),
    remark text,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE position_safety_profile; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.position_safety_profile IS 'HSE岗位安全画像表（Sprint5.2 v62）';


--
-- Name: COLUMN position_safety_profile.position_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.position_id IS '岗位ID（关联position.id）';


--
-- Name: COLUMN position_safety_profile.risk_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.risk_level IS '岗位风险等级：low/medium/high/critical/unknown（应用层规则计算，AI不参与）';


--
-- Name: COLUMN position_safety_profile.risk_score; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.risk_score IS '岗位风险评分（0-100，应用层规则计算）';


--
-- Name: COLUMN position_safety_profile.risk_factors; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.risk_factors IS '岗位风险因素列表（JSONB结构化）';


--
-- Name: COLUMN position_safety_profile.required_cert_categories; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.required_cert_categories IS '必备证件分类列表（TEXT[]，引用employee_certificate.cert_category）';


--
-- Name: COLUMN position_safety_profile.required_special_operation; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.required_special_operation IS '是否要求特种作业资质';


--
-- Name: COLUMN position_safety_profile.required_safety_critical; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.required_safety_critical IS '是否为安全关键岗位';


--
-- Name: COLUMN position_safety_profile.safety_hazards; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.safety_hazards IS '岗位安全危害因素（JSONB，如：高处坠落、触电、机械伤害等）';


--
-- Name: COLUMN position_safety_profile.safety_procedures; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.safety_procedures IS '岗位安全操作规程';


--
-- Name: COLUMN position_safety_profile.emergency_response; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.emergency_response IS '岗位应急预案';


--
-- Name: COLUMN position_safety_profile.ppe_requirements; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.ppe_requirements IS '个人防护装备要求（JSONB）';


--
-- Name: COLUMN position_safety_profile.work_permit_required; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.work_permit_required IS '是否需要作业许可证';


--
-- Name: COLUMN position_safety_profile.inspection_frequency; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.inspection_frequency IS '巡检频率：daily/weekly/monthly/quarterly/yearly';


--
-- Name: COLUMN position_safety_profile.last_risk_assessment_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.last_risk_assessment_date IS '最近风险评估日期';


--
-- Name: COLUMN position_safety_profile.assessment_method; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.assessment_method IS '评估方式：manual/auto_calculated/hybrid';


--
-- Name: COLUMN position_safety_profile.ai_risk_analysis; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.ai_risk_analysis IS 'AI风险分析（仅供参考，不作为定级依据）';


--
-- Name: COLUMN position_safety_profile.ai_suggestion; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.ai_suggestion IS 'AI建议（培训建议/防护建议，仅供参考）';


--
-- Name: COLUMN position_safety_profile.ai_analysis_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.ai_analysis_date IS 'AI分析生成时间';


--
-- Name: COLUMN position_safety_profile.ai_analysis_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.ai_analysis_version IS 'AI分析版本';


--
-- Name: COLUMN position_safety_profile.created_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.created_by IS '创建人ID';


--
-- Name: COLUMN position_safety_profile.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_safety_profile.is_deleted IS '软删除标识';


--
-- Name: position_safety_profile_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.position_safety_profile_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: position_safety_profile_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.position_safety_profile_id_seq OWNED BY public.position_safety_profile.id;


--
-- Name: position_training_requirement; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.position_training_requirement (
    id bigint NOT NULL,
    position_id bigint NOT NULL,
    training_type character varying(64) NOT NULL,
    training_category character varying(32) NOT NULL,
    required_hours numeric(5,2) DEFAULT 0 NOT NULL,
    frequency character varying(32) DEFAULT 'yearly'::character varying NOT NULL,
    frequency_interval integer DEFAULT 1 NOT NULL,
    required_certificate_category character varying(32),
    is_mandatory boolean DEFAULT true NOT NULL,
    is_onboarding_required boolean DEFAULT false NOT NULL,
    is_refresher_required boolean DEFAULT false NOT NULL,
    refresher_interval_days integer DEFAULT 365 NOT NULL,
    training_content text,
    assessment_required boolean DEFAULT true NOT NULL,
    passing_score integer DEFAULT 80 NOT NULL,
    validity_days integer,
    materials_required jsonb,
    ai_training_suggestion text,
    ai_analysis_date timestamp without time zone,
    ai_analysis_version character varying(32),
    remark text,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE position_training_requirement; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.position_training_requirement IS 'HSE岗位培训要求表（Sprint5.2 v62）';


--
-- Name: COLUMN position_training_requirement.position_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.position_id IS '岗位ID（关联position.id）';


--
-- Name: COLUMN position_training_requirement.training_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.training_type IS '培训类型名称（如：安全操作规程培训、消防知识培训）';


--
-- Name: COLUMN position_training_requirement.training_category; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.training_category IS '培训分类：safety/skill/special_operation/fire/health/emergency/other';


--
-- Name: COLUMN position_training_requirement.required_hours; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.required_hours IS '培训学时要求';


--
-- Name: COLUMN position_training_requirement.frequency; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.frequency IS '培训频率：daily/weekly/monthly/quarterly/yearly/once';


--
-- Name: COLUMN position_training_requirement.frequency_interval; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.frequency_interval IS '频率间隔（如频率为monthly，间隔为3表示每3个月一次）';


--
-- Name: COLUMN position_training_requirement.required_certificate_category; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.required_certificate_category IS '培训合格后颁发的证件分类（引用employee_certificate.cert_category）';


--
-- Name: COLUMN position_training_requirement.is_mandatory; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.is_mandatory IS '是否强制性培训';


--
-- Name: COLUMN position_training_requirement.is_onboarding_required; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.is_onboarding_required IS '是否为新员工入职必训';


--
-- Name: COLUMN position_training_requirement.is_refresher_required; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.is_refresher_required IS '是否需要复训';


--
-- Name: COLUMN position_training_requirement.refresher_interval_days; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.refresher_interval_days IS '复训间隔天数';


--
-- Name: COLUMN position_training_requirement.training_content; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.training_content IS '培训内容大纲';


--
-- Name: COLUMN position_training_requirement.assessment_required; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.assessment_required IS '是否需要考核';


--
-- Name: COLUMN position_training_requirement.passing_score; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.passing_score IS '考核及格分数';


--
-- Name: COLUMN position_training_requirement.validity_days; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.validity_days IS '培训合格有效期（天），NULL表示长期有效';


--
-- Name: COLUMN position_training_requirement.materials_required; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.materials_required IS '培训所需材料清单（JSONB）';


--
-- Name: COLUMN position_training_requirement.ai_training_suggestion; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.ai_training_suggestion IS 'AI培训建议（仅供参考，不作为最终要求）';


--
-- Name: COLUMN position_training_requirement.ai_analysis_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.ai_analysis_date IS 'AI分析生成时间';


--
-- Name: COLUMN position_training_requirement.ai_analysis_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.ai_analysis_version IS 'AI分析版本';


--
-- Name: COLUMN position_training_requirement.created_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.created_by IS '创建人ID';


--
-- Name: COLUMN position_training_requirement.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.position_training_requirement.is_deleted IS '软删除标识';


--
-- Name: position_training_requirement_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.position_training_requirement_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: position_training_requirement_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.position_training_requirement_id_seq OWNED BY public.position_training_requirement.id;


--
-- Name: rectification_action; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rectification_action (
    id bigint NOT NULL,
    task_id bigint NOT NULL,
    action_code character varying(64),
    action_description text NOT NULL,
    action_type character varying(32),
    responsible_id bigint,
    resource_required text,
    estimated_cost numeric(12,2),
    planned_start_date date,
    planned_end_date date,
    actual_start_date date,
    actual_end_date date,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    completion_note text,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE rectification_action; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.rectification_action IS 'HSE隐患整改措施表（Sprint5.5 v66）';


--
-- Name: COLUMN rectification_action.task_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_action.task_id IS '关联整改任务ID（rectification_task.id）';


--
-- Name: COLUMN rectification_action.action_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_action.action_code IS '措施编号';


--
-- Name: COLUMN rectification_action.action_description; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_action.action_description IS '措施描述';


--
-- Name: COLUMN rectification_action.action_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_action.action_type IS '措施类型：engineering/administrative/personal/emergency';


--
-- Name: COLUMN rectification_action.responsible_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_action.responsible_id IS '措施责任人ID（关联employee.id）';


--
-- Name: COLUMN rectification_action.resource_required; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_action.resource_required IS '所需资源';


--
-- Name: COLUMN rectification_action.estimated_cost; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_action.estimated_cost IS '预估费用';


--
-- Name: COLUMN rectification_action.planned_start_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_action.planned_start_date IS '计划开始日期';


--
-- Name: COLUMN rectification_action.planned_end_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_action.planned_end_date IS '计划结束日期';


--
-- Name: COLUMN rectification_action.actual_start_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_action.actual_start_date IS '实际开始日期';


--
-- Name: COLUMN rectification_action.actual_end_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_action.actual_end_date IS '实际结束日期';


--
-- Name: COLUMN rectification_action.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_action.status IS '措施状态：pending/in_progress/completed/cancelled';


--
-- Name: COLUMN rectification_action.completion_note; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_action.completion_note IS '完成说明';


--
-- Name: COLUMN rectification_action.created_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_action.created_by IS '创建人ID（关联employee.id）';


--
-- Name: COLUMN rectification_action.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_action.is_deleted IS '软删除标识';


--
-- Name: rectification_action_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.rectification_action_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: rectification_action_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.rectification_action_id_seq OWNED BY public.rectification_action.id;


--
-- Name: rectification_task; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rectification_task (
    id bigint NOT NULL,
    task_code character varying(64) NOT NULL,
    hazard_id bigint NOT NULL,
    task_title character varying(128) NOT NULL,
    description text,
    responsible_id bigint NOT NULL,
    department_id bigint,
    deadline_date date NOT NULL,
    actual_completion_date date,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    progress integer DEFAULT 0,
    priority character varying(20) DEFAULT 'normal'::character varying,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE rectification_task; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.rectification_task IS 'HSE隐患整改任务表（Sprint5.5 v66）';


--
-- Name: COLUMN rectification_task.task_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_task.task_code IS '任务编号（唯一）';


--
-- Name: COLUMN rectification_task.hazard_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_task.hazard_id IS '关联隐患ID（hazard_record.id）';


--
-- Name: COLUMN rectification_task.task_title; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_task.task_title IS '任务标题';


--
-- Name: COLUMN rectification_task.description; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_task.description IS '任务描述';


--
-- Name: COLUMN rectification_task.responsible_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_task.responsible_id IS '责任人ID（关联employee.id）';


--
-- Name: COLUMN rectification_task.department_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_task.department_id IS '责任部门ID';


--
-- Name: COLUMN rectification_task.deadline_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_task.deadline_date IS '整改期限';


--
-- Name: COLUMN rectification_task.actual_completion_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_task.actual_completion_date IS '实际完成日期';


--
-- Name: COLUMN rectification_task.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_task.status IS '任务状态：pending/processing/completed/cancelled';


--
-- Name: COLUMN rectification_task.progress; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_task.progress IS '进度百分比（0-100）';


--
-- Name: COLUMN rectification_task.priority; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_task.priority IS '优先级：low/normal/high/urgent';


--
-- Name: COLUMN rectification_task.created_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_task.created_by IS '创建人ID（关联employee.id）';


--
-- Name: COLUMN rectification_task.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.rectification_task.is_deleted IS '软删除标识';


--
-- Name: rectification_task_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.rectification_task_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: rectification_task_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.rectification_task_id_seq OWNED BY public.rectification_task.id;


--
-- Name: regulation_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.regulation_attachments (
    id bigint NOT NULL,
    regulation_id bigint NOT NULL,
    filename character varying(255) NOT NULL,
    original_name character varying(255) NOT NULL,
    file_type character varying(64) DEFAULT 'document'::character varying NOT NULL,
    file_size bigint DEFAULT 0 NOT NULL,
    file_url character varying(512) NOT NULL,
    version character varying(32) DEFAULT '1.0'::character varying NOT NULL,
    uploaded_by character varying(64),
    is_latest boolean DEFAULT true NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: regulation_attachments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.regulation_attachments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: regulation_attachments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.regulation_attachments_id_seq OWNED BY public.regulation_attachments.id;


--
-- Name: regulation_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.regulation_versions (
    id bigint NOT NULL,
    regulation_id bigint NOT NULL,
    version character varying(32) NOT NULL,
    change_type character varying(32) DEFAULT 'update'::character varying NOT NULL,
    change_summary text,
    changed_by character varying(64),
    snapshot jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: regulation_versions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.regulation_versions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: regulation_versions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.regulation_versions_id_seq OWNED BY public.regulation_versions.id;


--
-- Name: regulations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.regulations (
    id bigint NOT NULL,
    name character varying(256) NOT NULL,
    category character varying(64),
    version character varying(32),
    status character varying(16) DEFAULT '有效'::character varying,
    effective_date date,
    department character varying(128),
    remark text,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    issue_date date,
    validity_period integer,
    issuer character varying(255),
    document_no character varying(128),
    summary text,
    content text,
    title character varying(255),
    type character varying(32)
);


--
-- Name: regulations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.regulations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: regulations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.regulations_id_seq OWNED BY public.regulations.id;


--
-- Name: review_record; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.review_record (
    id bigint NOT NULL,
    review_code character varying(64) NOT NULL,
    hazard_id bigint NOT NULL,
    task_id bigint,
    reviewer_id bigint NOT NULL,
    review_date timestamp without time zone NOT NULL,
    review_result character varying(20) NOT NULL,
    review_score numeric(4,2),
    review_note text,
    recurrence_hazard_id bigint,
    is_final boolean DEFAULT false,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE review_record; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.review_record IS 'HSE隐患复查记录表（Sprint5.5 v66）';


--
-- Name: COLUMN review_record.review_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.review_record.review_code IS '复查编号（唯一）';


--
-- Name: COLUMN review_record.hazard_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.review_record.hazard_id IS '关联隐患ID（hazard_record.id）';


--
-- Name: COLUMN review_record.task_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.review_record.task_id IS '关联整改任务ID（rectification_task.id）';


--
-- Name: COLUMN review_record.reviewer_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.review_record.reviewer_id IS '复查人ID（关联employee.id）';


--
-- Name: COLUMN review_record.review_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.review_record.review_date IS '复查日期';


--
-- Name: COLUMN review_record.review_result; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.review_record.review_result IS '复查结果：pass/fail/partial';


--
-- Name: COLUMN review_record.review_score; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.review_record.review_score IS '复查评分（0-100）';


--
-- Name: COLUMN review_record.review_note; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.review_record.review_note IS '复查备注';


--
-- Name: COLUMN review_record.recurrence_hazard_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.review_record.recurrence_hazard_id IS '复发隐患ID';


--
-- Name: COLUMN review_record.is_final; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.review_record.is_final IS '是否最终复查';


--
-- Name: COLUMN review_record.created_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.review_record.created_by IS '创建人ID（关联employee.id）';


--
-- Name: COLUMN review_record.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.review_record.is_deleted IS '软删除标识';


--
-- Name: review_record_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.review_record_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: review_record_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.review_record_id_seq OWNED BY public.review_record.id;


--
-- Name: risk_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.risk_attachments (
    id bigint NOT NULL,
    risk_id bigint NOT NULL,
    filename character varying(255) NOT NULL,
    original_name character varying(255) NOT NULL,
    file_type character varying(64) DEFAULT 'document'::character varying NOT NULL,
    file_size bigint DEFAULT 0 NOT NULL,
    file_url character varying(512) NOT NULL,
    version character varying(32) DEFAULT '1.0'::character varying NOT NULL,
    uploaded_by character varying(64),
    is_latest boolean DEFAULT true NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: risk_attachments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.risk_attachments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: risk_attachments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.risk_attachments_id_seq OWNED BY public.risk_attachments.id;


--
-- Name: risk_hazard_links; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.risk_hazard_links (
    id bigint NOT NULL,
    risk_id bigint NOT NULL,
    hazard_id bigint NOT NULL,
    link_type character varying(32) DEFAULT 'manual'::character varying NOT NULL,
    created_by character varying(64),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: risk_hazard_links_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.risk_hazard_links_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: risk_hazard_links_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.risk_hazard_links_id_seq OWNED BY public.risk_hazard_links.id;


--
-- Name: risk_level_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.risk_level_config (
    id integer NOT NULL,
    level_code character varying(32) NOT NULL,
    level_name character varying(64) NOT NULL,
    min_score numeric(5,2) DEFAULT 0,
    max_score numeric(5,2) DEFAULT 100,
    color character varying(32),
    description text,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: risk_level_config_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.risk_level_config_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: risk_level_config_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.risk_level_config_id_seq OWNED BY public.risk_level_config.id;


--
-- Name: risk_level_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.risk_level_records (
    id bigint NOT NULL,
    employee_id bigint NOT NULL,
    employee_code character varying(64),
    employee_name character varying(128),
    position_id bigint,
    position_name character varying(128),
    risk_level character varying(32),
    risk_level_code character varying(32),
    risk_score numeric(5,2) DEFAULT 0,
    previous_risk_level character varying(32),
    previous_risk_score numeric(5,2),
    level_change character varying(32),
    change_reason text,
    valid_from timestamp with time zone DEFAULT now() NOT NULL,
    valid_to timestamp with time zone,
    is_active boolean DEFAULT true NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: risk_level_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.risk_level_records_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: risk_level_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.risk_level_records_id_seq OWNED BY public.risk_level_records.id;


--
-- Name: risk_score_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.risk_score_history (
    id bigint NOT NULL,
    employee_id bigint,
    employee_name character varying(128),
    dept_name character varying(128),
    position_name character varying(128),
    risk_score numeric(5,2) DEFAULT 0,
    risk_level character varying(32),
    score_detail jsonb DEFAULT '{}'::jsonb,
    snapshot_date date,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: risk_score_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.risk_score_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: risk_score_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.risk_score_history_id_seq OWNED BY public.risk_score_history.id;


--
-- Name: risk_score_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.risk_score_records (
    id bigint NOT NULL,
    employee_id bigint NOT NULL,
    employee_code character varying(64),
    employee_name character varying(128),
    position_id bigint,
    position_name character varying(128),
    risk_category character varying(32),
    management_level character varying(32),
    violation_score numeric(5,2) DEFAULT 0,
    driver_compliance_score numeric(5,2) DEFAULT 0,
    training_compliance_score numeric(5,2) DEFAULT 0,
    incident_score numeric(5,2) DEFAULT 0,
    management_execution_score numeric(5,2) DEFAULT 0,
    base_total_score numeric(5,2) DEFAULT 0,
    special_weighted_score numeric(5,2) DEFAULT 0,
    final_score numeric(5,2) DEFAULT 0,
    risk_level character varying(32),
    risk_level_code character varying(32),
    special_rules_triggered text[],
    special_weightings text[],
    calculated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: risk_score_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.risk_score_records_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: risk_score_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.risk_score_records_id_seq OWNED BY public.risk_score_records.id;


--
-- Name: risk_sources_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.risk_sources_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: risk_sources_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.risk_sources_id_seq OWNED BY public.risk_sources.id;


--
-- Name: risk_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.risk_versions (
    id bigint NOT NULL,
    risk_id bigint NOT NULL,
    version character varying(32) NOT NULL,
    change_type character varying(32) DEFAULT 'update'::character varying NOT NULL,
    change_summary text,
    changed_by character varying(64),
    snapshot jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: risk_versions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.risk_versions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: risk_versions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.risk_versions_id_seq OWNED BY public.risk_versions.id;


--
-- Name: role_menu; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.role_menu (
    id bigint NOT NULL,
    role_id bigint NOT NULL,
    menu_id bigint NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: TABLE role_menu; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.role_menu IS '角色-菜单关联表';


--
-- Name: COLUMN role_menu.role_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.role_menu.role_id IS '角色ID';


--
-- Name: COLUMN role_menu.menu_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.role_menu.menu_id IS '菜单/权限点ID';


--
-- Name: role_menu_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.role_menu_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: role_menu_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.role_menu_id_seq OWNED BY public.role_menu.id;


--
-- Name: roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.roles (
    id bigint NOT NULL,
    code character varying(50) NOT NULL,
    name character varying(100) NOT NULL,
    description character varying(500),
    sort_order integer DEFAULT 0,
    is_active boolean DEFAULT true NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: TABLE roles; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.roles IS '角色表';


--
-- Name: COLUMN roles.id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.roles.id IS '主键';


--
-- Name: COLUMN roles.code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.roles.code IS '角色编码（唯一标识，如 admin/manager/viewer）';


--
-- Name: COLUMN roles.name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.roles.name IS '角色名称';


--
-- Name: COLUMN roles.description; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.roles.description IS '角色描述';


--
-- Name: COLUMN roles.sort_order; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.roles.sort_order IS '排序序号';


--
-- Name: COLUMN roles.is_active; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.roles.is_active IS '是否启用';


--
-- Name: roles_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.roles_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: roles_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.roles_id_seq OWNED BY public.roles.id;


--
-- Name: safety_goals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.safety_goals (
    id bigint NOT NULL,
    title character varying(200) NOT NULL,
    year integer NOT NULL,
    type character varying(32) DEFAULT 'custom'::character varying,
    target_value numeric(12,2) DEFAULT 0,
    current_value numeric(12,2) DEFAULT 0,
    unit character varying(20) DEFAULT '%'::character varying,
    department character varying(100),
    responsible_person character varying(100),
    responsible_person_id bigint,
    status character varying(32) DEFAULT 'on_track'::character varying,
    deadline date,
    description text,
    progress integer DEFAULT 0,
    remark character varying(500),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    created_by bigint,
    updated_by bigint,
    is_deleted boolean DEFAULT false
);


--
-- Name: safety_goals_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.safety_goals_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: safety_goals_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.safety_goals_id_seq OWNED BY public.safety_goals.id;


--
-- Name: safety_responsibility_forms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.safety_responsibility_forms (
    id bigint NOT NULL,
    form_code character varying(50) NOT NULL,
    form_type character varying(50) DEFAULT '安全生产责任书'::character varying NOT NULL,
    year integer NOT NULL,
    employee_id bigint NOT NULL,
    employee_code character varying(50),
    employee_name character varying(50) NOT NULL,
    "position" character varying(50),
    township character varying(50),
    department character varying(50),
    sign_status character varying(20) DEFAULT 'unsigned'::character varying NOT NULL,
    sign_date date,
    remark text,
    is_deleted boolean DEFAULT false,
    created_by bigint,
    created_by_name character varying(50),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE safety_responsibility_forms; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.safety_responsibility_forms IS '安全/目标责任书（RESP-002 缺签即扣）';


--
-- Name: COLUMN safety_responsibility_forms.sign_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.safety_responsibility_forms.sign_status IS '签署状态：unsigned/signed';


--
-- Name: safety_responsibility_forms_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.safety_responsibility_forms_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: safety_responsibility_forms_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.safety_responsibility_forms_id_seq OWNED BY public.safety_responsibility_forms.id;


--
-- Name: safety_standard_clauses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.safety_standard_clauses (
    id bigint NOT NULL,
    code character varying(64) NOT NULL,
    parent_id bigint,
    level smallint DEFAULT 1 NOT NULL,
    element_name character varying(128),
    clause_title character varying(256),
    clause_content text,
    check_method text,
    score_weight numeric(5,2) DEFAULT 0,
    required_doc_types jsonb DEFAULT '[]'::jsonb,
    keywords jsonb DEFAULT '[]'::jsonb,
    sort_order integer DEFAULT 0,
    status character varying(20) DEFAULT 'active'::character varying,
    created_by bigint,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    is_deleted boolean DEFAULT false,
    CONSTRAINT safety_standard_clauses_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'inactive'::character varying])::text[])))
);


--
-- Name: TABLE safety_standard_clauses; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.safety_standard_clauses IS '安全生产标准条款主表（三级层级）';


--
-- Name: COLUMN safety_standard_clauses.code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.safety_standard_clauses.code IS '条款编码（业务唯一键，如 5.1.1）';


--
-- Name: COLUMN safety_standard_clauses.level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.safety_standard_clauses.level IS '层级：1=一级要素，2=二级要素，3=具体条款';


--
-- Name: COLUMN safety_standard_clauses.score_weight; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.safety_standard_clauses.score_weight IS '分值权重（辅助指标）';


--
-- Name: COLUMN safety_standard_clauses.keywords; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.safety_standard_clauses.keywords IS '匹配关键词（用于自动关联资料）';


--
-- Name: safety_standard_clauses_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.safety_standard_clauses_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: safety_standard_clauses_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.safety_standard_clauses_id_seq OWNED BY public.safety_standard_clauses.id;


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    version character varying(64) NOT NULL,
    name character varying(255) NOT NULL,
    sha256 character(64) NOT NULL,
    execution_ms integer DEFAULT 0 NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: standard_evaluation_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.standard_evaluation_items (
    id bigint NOT NULL,
    task_id bigint NOT NULL,
    clause_id bigint NOT NULL,
    evaluation_round integer DEFAULT 0 NOT NULL,
    clause_code character varying(64) NOT NULL,
    clause_title character varying(256),
    clause_content text,
    score_weight numeric(5,2),
    ai_verdict character varying(20) DEFAULT 'unknown'::character varying,
    compliance_status character varying(20) DEFAULT 'pending'::character varying,
    matched_file_ids jsonb DEFAULT '[]'::jsonb,
    matched_file_summary jsonb DEFAULT '[]'::jsonb,
    ai_check_result jsonb,
    ai_evidence text,
    ai_suggestion text,
    ai_confidence numeric(5,2),
    manual_remark text,
    checked_by bigint,
    checked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    is_deleted boolean DEFAULT false,
    ai_findings jsonb DEFAULT '[]'::jsonb,
    ai_missing_items jsonb DEFAULT '[]'::jsonb,
    ai_evidence_files jsonb DEFAULT '[]'::jsonb,
    ai_processed_at timestamp with time zone,
    ai_error text,
    CONSTRAINT standard_evaluation_items_ai_verdict_check CHECK (((ai_verdict)::text = ANY ((ARRAY['unknown'::character varying, 'compliant'::character varying, 'partial'::character varying, 'non_compliant'::character varying, 'missing'::character varying])::text[]))),
    CONSTRAINT standard_evaluation_items_compliance_status_check CHECK (((compliance_status)::text = ANY ((ARRAY['pending'::character varying, 'compliant'::character varying, 'partial'::character varying, 'non_compliant'::character varying, 'missing'::character varying])::text[])))
);


--
-- Name: TABLE standard_evaluation_items; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.standard_evaluation_items IS '标准化评价明细表（每条条款的评价结果）';


--
-- Name: COLUMN standard_evaluation_items.evaluation_round; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_items.evaluation_round IS '评价轮次（保留历史，禁止覆盖）';


--
-- Name: COLUMN standard_evaluation_items.ai_verdict; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_items.ai_verdict IS 'AI建议状态（仅辅助，不作为最终结论）';


--
-- Name: COLUMN standard_evaluation_items.compliance_status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_items.compliance_status IS '最终合规状态（人工确认后设置）';


--
-- Name: COLUMN standard_evaluation_items.ai_evidence; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_items.ai_evidence IS 'AI证据链摘要';


--
-- Name: COLUMN standard_evaluation_items.ai_suggestion; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_items.ai_suggestion IS 'AI整改建议';


--
-- Name: COLUMN standard_evaluation_items.checked_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_items.checked_by IS '人工确认人';


--
-- Name: COLUMN standard_evaluation_items.ai_findings; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_items.ai_findings IS 'AI发现的问题点列表';


--
-- Name: COLUMN standard_evaluation_items.ai_missing_items; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_items.ai_missing_items IS 'AI识别的缺项/缺失资料列表';


--
-- Name: COLUMN standard_evaluation_items.ai_evidence_files; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_items.ai_evidence_files IS 'AI引用的证据文件ID列表';


--
-- Name: COLUMN standard_evaluation_items.ai_processed_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_items.ai_processed_at IS 'AI处理时间';


--
-- Name: COLUMN standard_evaluation_items.ai_error; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_items.ai_error IS 'AI评价错误信息（单条）';


--
-- Name: standard_evaluation_items_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.standard_evaluation_items_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: standard_evaluation_items_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.standard_evaluation_items_id_seq OWNED BY public.standard_evaluation_items.id;


--
-- Name: standard_evaluation_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.standard_evaluation_tasks (
    id bigint NOT NULL,
    task_name character varying(256) NOT NULL,
    evaluation_scope jsonb DEFAULT '{}'::jsonb,
    evaluation_period character varying(20),
    current_round integer DEFAULT 0,
    total_clauses integer DEFAULT 0,
    task_status character varying(20) DEFAULT 'draft'::character varying,
    ai_enabled boolean DEFAULT true,
    ai_status character varying(20) DEFAULT 'none'::character varying,
    ai_overall_score numeric(5,2),
    ai_overall_level character varying(20),
    final_overall_score numeric(5,2),
    final_overall_level character varying(20),
    level_confirmed_by bigint,
    level_confirmed_at timestamp with time zone,
    error_message text,
    created_by bigint,
    created_at timestamp with time zone DEFAULT now(),
    started_at timestamp with time zone,
    completed_at timestamp with time zone,
    is_deleted boolean DEFAULT false,
    ai_started_at timestamp with time zone,
    ai_completed_at timestamp with time zone,
    ai_total_items integer DEFAULT 0,
    ai_completed_items integer DEFAULT 0,
    ai_failed_items integer DEFAULT 0,
    ai_error_message text,
    ai_summary text,
    prompt_version character varying(32) DEFAULT 'v1.0'::character varying,
    CONSTRAINT standard_evaluation_tasks_ai_status_check CHECK (((ai_status)::text = ANY ((ARRAY['none'::character varying, 'pending'::character varying, 'processing'::character varying, 'completed'::character varying, 'failed'::character varying])::text[]))),
    CONSTRAINT standard_evaluation_tasks_task_status_check CHECK (((task_status)::text = ANY ((ARRAY['draft'::character varying, 'in_progress'::character varying, 'completed'::character varying, 'failed'::character varying, 'archived'::character varying])::text[])))
);


--
-- Name: TABLE standard_evaluation_tasks; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.standard_evaluation_tasks IS '标准化评价任务表';


--
-- Name: COLUMN standard_evaluation_tasks.evaluation_scope; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_tasks.evaluation_scope IS '评价范围：{"all":true} 或 {"elementCodes":["1","2"]}';


--
-- Name: COLUMN standard_evaluation_tasks.current_round; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_tasks.current_round IS '当前评价轮次（每次重新评价+1）';


--
-- Name: COLUMN standard_evaluation_tasks.ai_overall_score; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_tasks.ai_overall_score IS 'AI建议得分（辅助指标）';


--
-- Name: COLUMN standard_evaluation_tasks.ai_overall_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_tasks.ai_overall_level IS 'AI建议等级（辅助）';


--
-- Name: COLUMN standard_evaluation_tasks.final_overall_score; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_tasks.final_overall_score IS '最终得分（人工确认后）';


--
-- Name: COLUMN standard_evaluation_tasks.final_overall_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_tasks.final_overall_level IS '最终等级（人工确认后）';


--
-- Name: COLUMN standard_evaluation_tasks.level_confirmed_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_tasks.level_confirmed_by IS '等级确认人';


--
-- Name: COLUMN standard_evaluation_tasks.ai_started_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_tasks.ai_started_at IS 'AI评价开始时间';


--
-- Name: COLUMN standard_evaluation_tasks.ai_completed_at; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_tasks.ai_completed_at IS 'AI评价完成时间';


--
-- Name: COLUMN standard_evaluation_tasks.ai_total_items; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_tasks.ai_total_items IS 'AI评价总条款数';


--
-- Name: COLUMN standard_evaluation_tasks.ai_completed_items; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_tasks.ai_completed_items IS 'AI评价已完成条数';


--
-- Name: COLUMN standard_evaluation_tasks.ai_failed_items; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_tasks.ai_failed_items IS 'AI评价失败条数';


--
-- Name: COLUMN standard_evaluation_tasks.ai_error_message; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_tasks.ai_error_message IS 'AI评价错误信息';


--
-- Name: COLUMN standard_evaluation_tasks.ai_summary; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_tasks.ai_summary IS 'AI总体评价摘要（仅辅助，不作为最终结论）';


--
-- Name: COLUMN standard_evaluation_tasks.prompt_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.standard_evaluation_tasks.prompt_version IS 'AI评价使用的Prompt版本';


--
-- Name: standard_evaluation_tasks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.standard_evaluation_tasks_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: standard_evaluation_tasks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.standard_evaluation_tasks_id_seq OWNED BY public.standard_evaluation_tasks.id;


--
-- Name: sys_operation_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sys_operation_log (
    id bigint NOT NULL,
    user_id integer DEFAULT 0 NOT NULL,
    username character varying(100) DEFAULT ''::character varying NOT NULL,
    action character varying(50) DEFAULT ''::character varying NOT NULL,
    module character varying(100) DEFAULT 'system'::character varying NOT NULL,
    description text,
    ip_address character varying(50),
    user_agent character varying(500),
    status_code integer DEFAULT 200,
    detail jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    target_id bigint,
    target_type character varying(32),
    operator character varying(64),
    ip character varying(64)
);


--
-- Name: TABLE sys_operation_log; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.sys_operation_log IS '系统操作审计日志表（统一规范结构；旧列保留兼容历史数据）';


--
-- Name: COLUMN sys_operation_log.user_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.sys_operation_log.user_id IS '操作人ID（系统任务为0）';


--
-- Name: COLUMN sys_operation_log.username; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.sys_operation_log.username IS '操作人用户名';


--
-- Name: COLUMN sys_operation_log.action; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.sys_operation_log.action IS '操作类型';


--
-- Name: COLUMN sys_operation_log.module; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.sys_operation_log.module IS '业务模块';


--
-- Name: COLUMN sys_operation_log.description; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.sys_operation_log.description IS '操作描述';


--
-- Name: COLUMN sys_operation_log.detail; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.sys_operation_log.detail IS '操作详情(JSONB)';


--
-- Name: sys_operation_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.sys_operation_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: sys_operation_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.sys_operation_log_id_seq OWNED BY public.sys_operation_log.id;


--
-- Name: token_blacklist; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.token_blacklist (
    id integer NOT NULL,
    token_jti character varying(255) NOT NULL,
    user_id integer NOT NULL,
    expires_at timestamp without time zone NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: TABLE token_blacklist; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.token_blacklist IS 'JWT Token 黑名单（被撤销的 Token）';


--
-- Name: token_blacklist_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.token_blacklist_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: token_blacklist_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.token_blacklist_id_seq OWNED BY public.token_blacklist.id;


--
-- Name: training_activity_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.training_activity_records (
    id bigint NOT NULL,
    biz_uuid uuid DEFAULT gen_random_uuid() NOT NULL,
    record_no character varying(24) NOT NULL,
    batch_no character varying(32) NOT NULL,
    activity_kind character varying(32) NOT NULL,
    training_category character varying(32),
    state_code character varying(24) NOT NULL,
    no_reason character varying(100),
    submitter_user_id integer,
    submitter_employee_id bigint NOT NULL,
    submitter_name character varying(100),
    submitter_dept character varying(100) NOT NULL,
    submitter_role_label character varying(32),
    town character varying(64) NOT NULL,
    month character(7) NOT NULL,
    train_date date,
    week_start date,
    week_end date,
    subject_employee_id bigint,
    subject_code_snapshot character varying(50),
    subject_name_snapshot character varying(100),
    hire_date_snapshot date,
    review_status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    record_status character varying(16) DEFAULT 'active'::character varying NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    origin_activity_id bigint,
    reviewer_employee_id bigint,
    reviewer_name character varying(100),
    reviewed_at timestamp with time zone,
    reject_reason character varying(200),
    review_note character varying(200),
    client_request_id character varying(64) NOT NULL,
    remark character varying(200),
    sync_revision bigint DEFAULT 1 NOT NULL,
    migration_batch_id character varying(40),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT training_activity_records_activity_kind_check CHECK (((activity_kind)::text = ANY ((ARRAY['daily_training'::character varying, 'monthly_training'::character varying, 'weekly_meeting'::character varying, 'driver_three_check'::character varying, 'onboarding'::character varying])::text[]))),
    CONSTRAINT training_activity_records_check CHECK (((((state_code)::text = 'not_held'::text) AND (no_reason IS NOT NULL) AND ((char_length(btrim((no_reason)::text)) >= 1) AND (char_length(btrim((no_reason)::text)) <= 100))) OR ((state_code)::text <> 'not_held'::text))),
    CONSTRAINT training_activity_records_check1 CHECK ((((week_start IS NULL) AND (week_end IS NULL)) OR ((week_start IS NOT NULL) AND (week_end IS NOT NULL) AND ((week_end - week_start) = 6)))),
    CONSTRAINT training_activity_records_month_check CHECK ((month ~ '^\d{4}-(0[1-9]|1[0-2])$'::text)),
    CONSTRAINT training_activity_records_record_status_check CHECK (((record_status)::text = ANY ((ARRAY['active'::character varying, 'voided'::character varying])::text[]))),
    CONSTRAINT training_activity_records_review_status_check CHECK (((review_status)::text = ANY ((ARRAY['pending'::character varying, 'approved'::character varying, 'rejected'::character varying])::text[]))),
    CONSTRAINT training_activity_records_state_code_check CHECK (((state_code)::text = ANY ((ARRAY['uploaded'::character varying, 'not_held'::character varying])::text[]))),
    CONSTRAINT training_activity_records_sync_revision_check CHECK ((sync_revision >= 1)),
    CONSTRAINT training_activity_records_version_check CHECK ((version >= 1))
);


--
-- Name: training_activity_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.training_activity_records_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: training_activity_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.training_activity_records_id_seq OWNED BY public.training_activity_records.id;


--
-- Name: training_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.training_attachments (
    id bigint NOT NULL,
    record_id bigint NOT NULL,
    module_type character varying(32) DEFAULT 'training_record'::character varying,
    filename character varying(255) NOT NULL,
    original_name character varying(255) NOT NULL,
    file_type character varying(64) DEFAULT 'document'::character varying NOT NULL,
    file_size bigint DEFAULT 0 NOT NULL,
    file_url character varying(512),
    version character varying(32) DEFAULT '1.0'::character varying NOT NULL,
    uploaded_by character varying(128),
    is_latest boolean DEFAULT true NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: training_attachments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.training_attachments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: training_attachments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.training_attachments_id_seq OWNED BY public.training_attachments.id;


--
-- Name: training_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.training_plans (
    id bigint NOT NULL,
    plan_no character varying(64),
    title character varying(255) DEFAULT ''::character varying NOT NULL,
    plan_name character varying(255),
    plan_type character varying(64) DEFAULT 'annual'::character varying,
    training_type character varying(64),
    target_audience character varying(255),
    target_dept_id bigint,
    target_dept character varying(128),
    target_position character varying(128),
    target_employee_ids jsonb DEFAULT '[]'::jsonb,
    trainer_name character varying(128),
    trainer_id bigint,
    trainer character varying(128),
    planned_attendees integer DEFAULT 0,
    actual_attendees integer DEFAULT 0,
    start_date date,
    end_date date,
    plan_start_date date,
    plan_end_date date,
    location character varying(255),
    duration_hours numeric(8,2) DEFAULT 4,
    plan_hours numeric(8,2),
    content text,
    description text,
    objective text,
    syllabus text,
    assessment_method character varying(64),
    approval_by_id bigint,
    approved_by character varying(128),
    approval_date date,
    created_by_id bigint,
    created_by character varying(128),
    exam_required boolean DEFAULT false,
    pass_score integer DEFAULT 60,
    status character varying(32) DEFAULT 'draft'::character varying,
    training_time character varying(255),
    responsible_dept character varying(255),
    month character(7),
    remark text,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: training_plans_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.training_plans_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: training_plans_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.training_plans_id_seq OWNED BY public.training_plans.id;


--
-- Name: training_record; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.training_record (
    id bigint NOT NULL,
    employee_id bigint NOT NULL,
    position_id bigint,
    training_requirement_id bigint,
    training_type character varying(64) NOT NULL,
    training_category character varying(32) NOT NULL,
    training_name character varying(128) NOT NULL,
    training_source character varying(32) DEFAULT 'planned'::character varying NOT NULL,
    training_provider character varying(128),
    trainer character varying(64),
    training_location character varying(128),
    start_date date NOT NULL,
    end_date date,
    actual_hours numeric(5,2) DEFAULT 0 NOT NULL,
    status character varying(20) DEFAULT 'completed'::character varying NOT NULL,
    assessment_result character varying(20),
    assessment_score numeric(5,2),
    passing_score integer,
    certificate_issued boolean DEFAULT false NOT NULL,
    certificate_no character varying(64),
    certificate_valid_from date,
    certificate_valid_until date,
    cost numeric(10,2),
    remark text,
    attachments jsonb,
    created_by bigint,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE training_record; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.training_record IS 'HSE员工培训台账表（Sprint5.3 v63）';


--
-- Name: COLUMN training_record.employee_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.employee_id IS '员工ID（关联employee.id）';


--
-- Name: COLUMN training_record.position_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.position_id IS '岗位ID（培训时所在岗位，关联position.id）';


--
-- Name: COLUMN training_record.training_requirement_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.training_requirement_id IS '岗位培训要求ID（关联position_training_requirement.id）';


--
-- Name: COLUMN training_record.training_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.training_type IS '培训类型名称';


--
-- Name: COLUMN training_record.training_category; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.training_category IS '培训分类：safety/skill/special_operation/fire/health/emergency/other';


--
-- Name: COLUMN training_record.training_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.training_name IS '培训项目名称';


--
-- Name: COLUMN training_record.training_source; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.training_source IS '培训来源：planned/temporary/external/onboarding/self_study';


--
-- Name: COLUMN training_record.training_provider; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.training_provider IS '培训机构';


--
-- Name: COLUMN training_record.trainer; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.trainer IS '培训讲师';


--
-- Name: COLUMN training_record.training_location; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.training_location IS '培训地点';


--
-- Name: COLUMN training_record.start_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.start_date IS '培训开始日期';


--
-- Name: COLUMN training_record.end_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.end_date IS '培训结束日期';


--
-- Name: COLUMN training_record.actual_hours; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.actual_hours IS '实际培训学时';


--
-- Name: COLUMN training_record.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.status IS '培训状态：scheduled/in_progress/completed/cancelled/failed';


--
-- Name: COLUMN training_record.assessment_result; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.assessment_result IS '考核结果：passed/failed/exempted/pending';


--
-- Name: COLUMN training_record.assessment_score; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.assessment_score IS '考核成绩';


--
-- Name: COLUMN training_record.passing_score; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.passing_score IS '及格分数';


--
-- Name: COLUMN training_record.certificate_issued; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.certificate_issued IS '是否颁发证书';


--
-- Name: COLUMN training_record.certificate_no; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.certificate_no IS '证书编号';


--
-- Name: COLUMN training_record.certificate_valid_from; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.certificate_valid_from IS '证书生效日期';


--
-- Name: COLUMN training_record.certificate_valid_until; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.certificate_valid_until IS '证书失效日期';


--
-- Name: COLUMN training_record.cost; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.cost IS '培训费用';


--
-- Name: COLUMN training_record.attachments; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.attachments IS '附件列表（JSONB）';


--
-- Name: COLUMN training_record.created_by; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.created_by IS '创建人ID';


--
-- Name: COLUMN training_record.is_deleted; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_record.is_deleted IS '软删除标识';


--
-- Name: training_record_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.training_record_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: training_record_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.training_record_id_seq OWNED BY public.training_record.id;


--
-- Name: training_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.training_records (
    id bigint NOT NULL,
    personnel_id bigint,
    name character varying(32) NOT NULL,
    id_card character varying(32),
    dept character varying(64),
    "position" character varying(64),
    grid_level character varying(32),
    frequency character varying(32),
    training_type character varying(32) DEFAULT 'HSE'::character varying,
    training_date date,
    duration_minutes integer DEFAULT 0,
    content character varying(512),
    result character varying(16) DEFAULT '合格'::character varying,
    score numeric(5,2),
    trainer character varying(32),
    remark character varying(512),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    employee_id bigint,
    trainer_id bigint,
    training_plan_id bigint,
    dept_id bigint,
    dept_name character varying(128),
    training_title character varying(255),
    record_no character varying(64),
    start_time time without time zone,
    end_time time without time zone,
    hours_planned numeric(8,2),
    hours_actual numeric(8,2),
    trainer_name character varying(128),
    employee_name character varying(128),
    employee_no character varying(64),
    has_checkin boolean DEFAULT false,
    checkin_time timestamp with time zone,
    assessment_result character varying(32),
    assessment_score numeric(8,2),
    certificate_no character varying(64),
    created_by_id bigint,
    status character varying(32) DEFAULT '待培训'::character varying,
    personnel_type character varying(64),
    validity character varying(64),
    is_pinned boolean DEFAULT false
);


--
-- Name: TABLE training_records; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.training_records IS '培训记录表';


--
-- Name: COLUMN training_records.personnel_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_records.personnel_id IS '人员ID';


--
-- Name: COLUMN training_records.name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_records.name IS '参训人姓名';


--
-- Name: COLUMN training_records.grid_level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_records.grid_level IS '网格层级';


--
-- Name: COLUMN training_records.frequency; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_records.frequency IS '培训频次: 1天1次/2天1次/3天1次';


--
-- Name: COLUMN training_records.training_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_records.training_type IS '培训类型';


--
-- Name: COLUMN training_records.training_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_records.training_date IS '培训日期';


--
-- Name: COLUMN training_records.duration_minutes; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_records.duration_minutes IS '培训时长(分钟)';


--
-- Name: COLUMN training_records.content; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_records.content IS '培训内容';


--
-- Name: COLUMN training_records.result; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_records.result IS '结果: 合格/不合格/缺勤';


--
-- Name: COLUMN training_records.score; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_records.score IS '考核分数';


--
-- Name: COLUMN training_records.trainer; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_records.trainer IS '培训人';


--
-- Name: training_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.training_records_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: training_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.training_records_id_seq OWNED BY public.training_records.id;


--
-- Name: training_requirements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.training_requirements (
    id bigint NOT NULL,
    position_id bigint NOT NULL,
    position_name character varying(128) NOT NULL,
    training_name character varying(255) NOT NULL,
    training_cycle character varying(32) NOT NULL,
    is_required boolean DEFAULT true NOT NULL,
    duration_minutes integer DEFAULT 60 NOT NULL,
    remark text,
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: training_requirements_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.training_requirements_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: training_requirements_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.training_requirements_id_seq OWNED BY public.training_requirements.id;


--
-- Name: training_roster; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.training_roster (
    id bigint NOT NULL,
    name character varying(32) NOT NULL,
    level character varying(32),
    group_name character varying(64),
    "position" character varying(64),
    frequency character varying(32),
    personnel_id bigint,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE training_roster; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.training_roster IS '培训花名册表';


--
-- Name: COLUMN training_roster.name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_roster.name IS '姓名';


--
-- Name: COLUMN training_roster.level; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_roster.level IS '网格层级';


--
-- Name: COLUMN training_roster.group_name; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_roster.group_name IS '所属组/部门';


--
-- Name: COLUMN training_roster.personnel_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.training_roster.personnel_id IS '关联 personnel.id';


--
-- Name: training_roster_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.training_roster_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: training_roster_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.training_roster_id_seq OWNED BY public.training_roster.id;


--
-- Name: training_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.training_versions (
    id bigint NOT NULL,
    record_id bigint NOT NULL,
    module_type character varying(32) DEFAULT 'training_plan'::character varying,
    version character varying(32) NOT NULL,
    change_type character varying(32) DEFAULT 'update'::character varying NOT NULL,
    change_summary text,
    changed_by character varying(128),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: training_versions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.training_versions_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: training_versions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.training_versions_id_seq OWNED BY public.training_versions.id;


--
-- Name: transfer_station_check; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.transfer_station_check (
    id bigint NOT NULL,
    station_code character varying(64),
    station_name character varying(200),
    area_team character varying(100),
    check_date date,
    patrol_person character varying(100),
    check_result character varying(50),
    sign_missing integer DEFAULT 0 NOT NULL,
    sign_damaged integer DEFAULT 0 NOT NULL,
    sign_faded integer DEFAULT 0 NOT NULL,
    sign_fallen integer DEFAULT 0 NOT NULL,
    fire_check_status character varying(50),
    fire_unchecked integer DEFAULT 0 NOT NULL,
    fire_expired_not_reported integer DEFAULT 0 NOT NULL,
    fire_lost integer DEFAULT 0 NOT NULL,
    remark text,
    created_by bigint,
    created_by_name character varying(50),
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE transfer_station_check; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.transfer_station_check IS '转运站管理台账（规则库 TRANSFER001/TRANSFER002/FIRE001 来源表）';


--
-- Name: COLUMN transfer_station_check.sign_missing; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.transfer_station_check.sign_missing IS '标识牌缺少（TRANSFER002-LI01）';


--
-- Name: COLUMN transfer_station_check.sign_damaged; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.transfer_station_check.sign_damaged IS '标识牌损坏（TRANSFER002-LI02）';


--
-- Name: COLUMN transfer_station_check.sign_faded; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.transfer_station_check.sign_faded IS '标识牌褪色（TRANSFER002-LI03）';


--
-- Name: COLUMN transfer_station_check.sign_fallen; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.transfer_station_check.sign_fallen IS '标识牌脱落（TRANSFER002-LI04）';


--
-- Name: COLUMN transfer_station_check.fire_unchecked; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.transfer_station_check.fire_unchecked IS '未点检（FIRE001-LI01）';


--
-- Name: COLUMN transfer_station_check.fire_expired_not_reported; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.transfer_station_check.fire_expired_not_reported IS '消防器材失效未上报（FIRE001-LI02）';


--
-- Name: COLUMN transfer_station_check.fire_lost; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.transfer_station_check.fire_lost IS '消防器材丢失（FIRE001-LI03）';


--
-- Name: transfer_station_check_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.transfer_station_check_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: transfer_station_check_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.transfer_station_check_id_seq OWNED BY public.transfer_station_check.id;


--
-- Name: user_role; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_role (
    id bigint NOT NULL,
    user_id integer NOT NULL,
    role_id bigint NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: TABLE user_role; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.user_role IS '用户-角色关联表';


--
-- Name: COLUMN user_role.user_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.user_role.user_id IS '用户ID';


--
-- Name: COLUMN user_role.role_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.user_role.role_id IS '角色ID';


--
-- Name: user_role_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.user_role_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: user_role_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.user_role_id_seq OWNED BY public.user_role.id;


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id integer NOT NULL,
    username character varying(50) NOT NULL,
    password_hash character varying(255) NOT NULL,
    real_name character varying(100),
    role character varying(20) DEFAULT 'viewer'::character varying NOT NULL,
    department character varying(100),
    phone character varying(20),
    email character varying(100),
    avatar text,
    is_active boolean DEFAULT true NOT NULL,
    last_login_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL,
    is_locked boolean DEFAULT false NOT NULL,
    failed_attempts integer DEFAULT 0 NOT NULL,
    employee_id bigint,
    employee_no character varying(64),
    must_change_password boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE users; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.users IS '系统用户表';


--
-- Name: COLUMN users.role; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.users.role IS '角色：admin / manager / viewer';


--
-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: users_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.users_id_seq OWNED BY public.users.id;


--
-- Name: v_employee_current; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_employee_current AS
 SELECT DISTINCT ON (e.id) e.id AS employee_id,
    e.employee_code,
    e.name,
    e.gender,
    e.birth_date,
    e.phone,
    e.person_category,
    e.person_type,
        CASE
            WHEN (e.birth_date IS NOT NULL) THEN (EXTRACT(year FROM age((e.birth_date)::timestamp with time zone)))::integer
            ELSE NULL::integer
        END AS age,
    a.id AS assignment_id,
    a.org_unit_id,
    ou.org_name,
    ou.org_type,
    ou.org_code,
    ou.org_path,
    a.operation_unit_id,
    opu.unit_name,
    opu.unit_type,
    opu.unit_code,
    a.position_id,
    p.name AS position_name,
    p.position_code,
    p.job_category AS position_type,
    p.risk_level,
    p.is_safety_critical,
    a.supervisor_id,
    sup.name AS supervisor_name,
    a.status AS assignment_status,
    a.is_current,
    a.is_primary,
    a.start_date,
    a.end_date,
    a.remark,
    a.created_at AS assigned_at,
    e.is_deleted AS employee_deleted
   FROM (((((public.employee e
     LEFT JOIN public.employee_assignment a ON (((a.employee_id = e.id) AND (a.is_current = true) AND (a.is_primary = true) AND (a.is_deleted = false))))
     LEFT JOIN public.hse_org_unit ou ON (((ou.id = a.org_unit_id) AND (ou.is_deleted = false))))
     LEFT JOIN public.hse_operation_unit opu ON (((opu.id = a.operation_unit_id) AND (opu.is_deleted = false))))
     LEFT JOIN public."position" p ON (((p.id = a.position_id) AND (p.is_deleted = false))))
     LEFT JOIN public.employee sup ON (((sup.id = a.supervisor_id) AND (sup.is_deleted = false))))
  WHERE (e.is_deleted = false)
  ORDER BY e.id, a.start_date DESC NULLS LAST;


--
-- Name: VIEW v_employee_current; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.v_employee_current IS '当前员工全景视图（Sprint5.6，基于 employee_assignment，每位员工一行）';


--
-- Name: v_employee_org_full; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_employee_org_full AS
 SELECT e.id AS employee_id,
    e.employee_code,
    e.name,
    e.gender,
    e.birth_date,
    e.phone,
    e.person_category,
    e.person_type,
    (EXTRACT(year FROM age((e.birth_date)::timestamp with time zone)))::integer AS age,
    ea.id AS relation_id,
    ea.org_unit_id,
    ou.org_name,
    ou.org_type,
    ou.org_code,
    ou.org_path,
    ea.operation_unit_id,
    opu.unit_name,
    opu.unit_type,
    opu.unit_code,
    ea.position_id,
    p.name AS position_name,
    p.position_code,
    p.risk_level,
    p.is_safety_critical,
    p.job_category,
    ea.supervisor_id,
    sup.name AS supervisor_name,
    ea.status AS relation_status,
    ea.start_date,
    ea.end_date,
    ea.is_current,
    ea.is_primary,
    ea.created_at,
    e.is_deleted
   FROM (((((public.employee e
     LEFT JOIN public.employee_assignment ea ON (((ea.employee_id = e.id) AND (ea.is_current = true) AND (ea.is_deleted = false) AND (ea.is_primary = true))))
     LEFT JOIN public.hse_org_unit ou ON (((ou.id = ea.org_unit_id) AND (ou.is_deleted = false))))
     LEFT JOIN public.hse_operation_unit opu ON (((opu.id = ea.operation_unit_id) AND (opu.is_deleted = false))))
     LEFT JOIN public."position" p ON (((p.id = ea.position_id) AND (p.is_deleted = false))))
     LEFT JOIN public.employee sup ON (((sup.id = ea.supervisor_id) AND (sup.is_deleted = false))));


--
-- Name: violation_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.violation_records (
    id bigint NOT NULL,
    no character varying(64),
    violation_type character varying(64) DEFAULT ''::character varying,
    violation_level character varying(32) DEFAULT ''::character varying,
    risk_level character varying(32) DEFAULT '中'::character varying,
    description text DEFAULT ''::text,
    location character varying(255),
    violation_date date,
    occur_time time without time zone,
    violator_name character varying(64),
    violator_id bigint,
    inspector_name character varying(64),
    inspector_id bigint,
    handler_name character varying(64),
    handler_id bigint,
    punisher_name character varying(64),
    punisher_id bigint,
    punishment_type character varying(64),
    punishment_amount numeric(10,2),
    rectification text,
    rectification_time timestamp with time zone,
    review_result character varying(32),
    review_time timestamp with time zone,
    need_retraining boolean DEFAULT false,
    training_plan_id bigint,
    status character varying(32) DEFAULT '待处理'::character varying,
    remark text,
    area_team character varying(128),
    upload_time timestamp with time zone,
    grid_level character varying(64),
    "position" character varying(64),
    violator_gender character varying(16),
    violator_age integer,
    vehicle_type_or_cleaner character varying(128),
    report_status character varying(32),
    image_content text,
    violation_behavior character varying(255),
    violation_type_result character varying(64),
    need_rectification character varying(16),
    rectification_executor character varying(64),
    rectification_photos text,
    schematic_diagram text,
    nickname character varying(64),
    mark character varying(64),
    is_supplementary character varying(16),
    violator_id_card character varying(32),
    check_source character varying(20),
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    source_type character varying(32)
);


--
-- Name: v_employee_risk_profile; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_employee_risk_profile AS
 SELECT e.id AS employee_id,
    e.employee_code,
    e.name,
    e.gender,
    o.id AS org_unit_id,
    o.org_name,
    ou.id AS operation_unit_id,
    ou.unit_name,
    ou.unit_type,
    p.id AS position_id,
    p.name AS position_name,
    r.responsibility_type,
    r.grid_level,
    r.grid_role,
    r.inspection_frequency,
    COALESCE(v_stats.cnt_12m, (0)::bigint) AS violation_count_12m,
    v_stats.types AS violation_types,
    COALESCE(ts.compliance_rate, (0)::numeric) AS training_compliance_rate,
    COALESCE(ts.pending_count, 0) AS training_pending_count,
    COALESCE(ts.expired_count, 0) AS training_expired_count,
    COALESCE(a_stats.accident_count, (0)::bigint) AS accident_count,
    COALESCE(a_stats.responsible_count, (0)::bigint) AS accident_responsible_count,
    COALESCE(h_stats.responsible_count, (0)::bigint) AS hazard_responsible_count,
    COALESCE(h_stats.open_count, (0)::bigint) AS hazard_open_count,
    ga.completion_rate AS patrol_completion_rate
   FROM ((((((((((public.employee e
     JOIN public.employee_assignment er ON (((er.employee_id = e.id) AND (er.is_current = true) AND (er.is_primary = true) AND (er.is_deleted = false))))
     LEFT JOIN public.hse_org_unit o ON (((o.id = er.org_unit_id) AND (o.is_deleted = false))))
     LEFT JOIN public.hse_operation_unit ou ON (((ou.id = er.operation_unit_id) AND (ou.is_deleted = false))))
     LEFT JOIN public."position" p ON (((p.id = er.position_id) AND (p.is_deleted = false))))
     LEFT JOIN public.hse_responsibility r ON (((r.employee_id = e.id) AND (r.is_deleted = false) AND ((r.status)::text = 'active'::text))))
     LEFT JOIN LATERAL ( SELECT count(*) AS cnt_12m,
            array_agg(DISTINCT v.violation_type) FILTER (WHERE (((v.violation_type)::text <> ''::text) AND (v.violation_type IS NOT NULL))) AS types
           FROM public.violation_records v
          WHERE ((v.violator_id = e.id) AND (COALESCE(v.is_deleted, false) = false) AND (v.violation_date >= (CURRENT_DATE - '1 year'::interval)))) v_stats ON (true))
     LEFT JOIN LATERAL ( SELECT ts_1.compliance_rate,
            ts_1.pending_count,
            ts_1.expired_count
           FROM public.employee_training_status ts_1
          WHERE ((ts_1.employee_id = e.id) AND (ts_1.is_deleted = false))
         LIMIT 1) ts ON (true))
     LEFT JOIN LATERAL ( SELECT count(*) AS accident_count,
            count(*) FILTER (WHERE ((a.responsibility_level)::text = '责任'::text)) AS responsible_count
           FROM public.accidents a
          WHERE ((a.is_deleted = false) AND (a.personnel_id = e.id))) a_stats ON (true))
     LEFT JOIN LATERAL ( SELECT count(*) AS responsible_count,
            count(*) FILTER (WHERE ((hr.status)::text = 'open'::text)) AS open_count
           FROM public.hazard_record hr
          WHERE ((hr.is_deleted = false) AND ((hr.responsible_id = e.id) OR (hr.employee_id = e.id)))) h_stats ON (true))
     LEFT JOIN LATERAL ( SELECT ga_1.completion_rate
           FROM public.grid_areas ga_1
          WHERE ((ga_1.personnel_id = e.id) AND (ga_1.is_deleted = false))
         LIMIT 1) ga ON (true))
  WHERE (e.is_deleted = false);


--
-- Name: VIEW v_employee_risk_profile; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.v_employee_risk_profile IS '员工风险画像聚合视图';


--
-- Name: v_employee_with_age; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_employee_with_age AS
 SELECT id,
    employee_code,
    id_card,
    name,
    gender,
    birth_date,
    phone,
    person_category,
    person_type,
    is_public_welfare,
        CASE
            WHEN (birth_date IS NOT NULL) THEN (EXTRACT(year FROM age((birth_date)::timestamp with time zone)))::integer
            ELSE NULL::integer
        END AS age,
    created_at,
    updated_at,
    is_deleted
   FROM public.employee
  WHERE (is_deleted = false);


--
-- Name: VIEW v_employee_with_age; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.v_employee_with_age IS '员工视图（通过 birth_date 计算年龄）';


--
-- Name: v_hazard_pending; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_hazard_pending AS
 SELECT id,
    no,
    hazard_date,
    township,
    level,
    description,
    status,
    deadline,
    fixer
   FROM public.hazards
  WHERE ((is_deleted = false) AND ((status)::text = ANY ((ARRAY['未完成'::character varying, '整改中'::character varying, '已逾期'::character varying])::text[])));


--
-- Name: VIEW v_hazard_pending; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.v_hazard_pending IS '隐患未完成视图';


--
-- Name: v_hse_monthly_report_summary; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_hse_monthly_report_summary AS
 SELECT stat_month,
    sum(event_count) AS total_events,
    sum(hazard_count) AS total_hazards,
    sum(accident_count) AS total_accidents,
    sum(task_total) AS total_tasks,
    sum(task_completed) AS completed_tasks,
    sum(task_overdue) AS overdue_tasks,
    avg(completion_rate) AS avg_completion_rate,
    avg(rectification_rate) AS avg_rectification_rate,
    sum(high_risk_count) AS total_high_risks,
    sum(medium_risk_count) AS total_medium_risks,
    sum(low_risk_count) AS total_low_risks
   FROM public.hse_statistics_monthly
  GROUP BY stat_month
  ORDER BY stat_month DESC;


--
-- Name: v_hse_yearly_report_summary; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_hse_yearly_report_summary AS
 SELECT stat_year,
    sum(event_count) AS total_events,
    sum(hazard_count) AS total_hazards,
    sum(accident_count) AS total_accidents,
    sum(task_total) AS total_tasks,
    sum(task_completed) AS completed_tasks,
    sum(task_overdue) AS overdue_tasks,
    avg(completion_rate) AS avg_completion_rate,
    avg(rectification_rate) AS avg_rectification_rate,
    sum(high_risk_count) AS total_high_risks,
    sum(medium_risk_count) AS total_medium_risks,
    sum(low_risk_count) AS total_low_risks
   FROM public.hse_statistics_yearly
  GROUP BY stat_year
  ORDER BY stat_year DESC;


--
-- Name: v_personnel_insurance_anomaly; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_personnel_insurance_anomaly AS
 SELECT oap.id,
    oap.name,
    oap.id_card,
    oap.dept,
    oap."position",
    oap.age,
    p.person_category,
    oap.compliance,
    oap.actual_insurance,
    oap.has_injury,
    oap.has_employer,
    oap.expire_date
   FROM (public.over_age_personnel oap
     LEFT JOIN public.personnel p ON ((p.id = oap.personnel_id)))
  WHERE ((oap.is_deleted = false) AND ((oap.compliance)::text = ANY ((ARRAY['danger'::character varying, 'warning'::character varying])::text[])));


--
-- Name: VIEW v_personnel_insurance_anomaly; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.v_personnel_insurance_anomaly IS '人员参保异常视图（基于超龄人员管控表）';


--
-- Name: vehicles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicles (
    id bigint NOT NULL,
    plate character varying(16) NOT NULL,
    vin character varying(32),
    engine_no character varying(32),
    reg_date date,
    model character varying(128),
    owner character varying(128),
    insurance_type character varying(32),
    insurance_start date,
    insurance_end date,
    premium numeric(12,2) DEFAULT 0.00,
    vehicle_type character varying(32),
    status character varying(16) DEFAULT '在用'::character varying,
    remark character varying(512),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_deleted boolean DEFAULT false NOT NULL
);


--
-- Name: TABLE vehicles; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.vehicles IS '车辆基础信息表';


--
-- Name: COLUMN vehicles.plate; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicles.plate IS '车牌号';


--
-- Name: COLUMN vehicles.vin; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicles.vin IS '车架号';


--
-- Name: COLUMN vehicles.engine_no; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicles.engine_no IS '发动机号';


--
-- Name: COLUMN vehicles.reg_date; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicles.reg_date IS '注册日期';


--
-- Name: COLUMN vehicles.model; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicles.model IS '车型';


--
-- Name: COLUMN vehicles.owner; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicles.owner IS '车辆所有人/所属公司';


--
-- Name: COLUMN vehicles.insurance_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicles.insurance_type IS '保险类型: 交强险/商业险/交强险+商业险';


--
-- Name: COLUMN vehicles.insurance_start; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicles.insurance_start IS '当前保险起期';


--
-- Name: COLUMN vehicles.insurance_end; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicles.insurance_end IS '当前保险止期';


--
-- Name: COLUMN vehicles.premium; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicles.premium IS '当前保费';


--
-- Name: COLUMN vehicles.vehicle_type; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicles.vehicle_type IS '车辆类型(垃圾车/吸污车/载货汽车等)';


--
-- Name: COLUMN vehicles.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicles.status IS '状态: 在用/停用/报废';


--
-- Name: v_vehicle_insurance_expiring; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_vehicle_insurance_expiring AS
 SELECT id,
    plate,
    vin,
    model,
    owner,
    insurance_type,
    insurance_start,
    insurance_end,
    premium,
    (insurance_end - CURRENT_DATE) AS days_to_expire
   FROM public.vehicles v
  WHERE ((is_deleted = false) AND (insurance_end IS NOT NULL) AND ((insurance_end - CURRENT_DATE) <= 60));


--
-- Name: VIEW v_vehicle_insurance_expiring; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.v_vehicle_insurance_expiring IS '车辆保险即将到期视图（60天内）';


--
-- Name: vehicle_check_record; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_check_record (
    id bigint NOT NULL,
    plate character varying(20),
    vin character varying(50),
    driver character varying(100),
    department character varying(100),
    check_date date,
    inspection_type character varying(50),
    status character varying(50),
    record_quality character varying(50),
    abnormal_plate integer DEFAULT 0 NOT NULL,
    abnormal_turn_light integer DEFAULT 0 NOT NULL,
    abnormal_gps integer DEFAULT 0 NOT NULL,
    abnormal_parking integer DEFAULT 0 NOT NULL,
    abnormal_camera integer DEFAULT 0 NOT NULL,
    fire_check_status character varying(50),
    fire_unchecked integer DEFAULT 0 NOT NULL,
    fire_expired_not_reported integer DEFAULT 0 NOT NULL,
    fire_lost integer DEFAULT 0 NOT NULL,
    remark text,
    created_by bigint,
    created_by_name character varying(50),
    is_deleted boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: TABLE vehicle_check_record; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.vehicle_check_record IS '车辆三检台账（规则库 CAR001/CAR002/CAR003/FIRE001 来源表）';


--
-- Name: COLUMN vehicle_check_record.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicle_check_record.status IS '检查状态（CAR001 判定：未完成）';


--
-- Name: COLUMN vehicle_check_record.record_quality; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicle_check_record.record_quality IS '记录规范（CAR002 判定：不合格）';


--
-- Name: COLUMN vehicle_check_record.abnormal_plate; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicle_check_record.abnormal_plate IS '号牌污损（CAR003-LI01）';


--
-- Name: COLUMN vehicle_check_record.abnormal_turn_light; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicle_check_record.abnormal_turn_light IS '转向灯异常（CAR003-LI02）';


--
-- Name: COLUMN vehicle_check_record.abnormal_gps; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicle_check_record.abnormal_gps IS 'GPS离线（CAR003-LI03）';


--
-- Name: COLUMN vehicle_check_record.abnormal_parking; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicle_check_record.abnormal_parking IS '未固定停车（CAR003-LI04）';


--
-- Name: COLUMN vehicle_check_record.abnormal_camera; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicle_check_record.abnormal_camera IS '摄像头异常（CAR003-LI05）';


--
-- Name: COLUMN vehicle_check_record.fire_unchecked; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicle_check_record.fire_unchecked IS '未点检（FIRE001-LI01）';


--
-- Name: COLUMN vehicle_check_record.fire_expired_not_reported; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicle_check_record.fire_expired_not_reported IS '消防器材失效未上报（FIRE001-LI02）';


--
-- Name: COLUMN vehicle_check_record.fire_lost; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.vehicle_check_record.fire_lost IS '消防器材丢失（FIRE001-LI03）';


--
-- Name: vehicle_check_record_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.vehicle_check_record_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: vehicle_check_record_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.vehicle_check_record_id_seq OWNED BY public.vehicle_check_record.id;


--
-- Name: vehicle_inspection_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vehicle_inspection_records (
    id bigint NOT NULL,
    vehicle_id bigint,
    vehicle_no character varying(32),
    inspection_date date,
    inspection_type character varying(32),
    result character varying(32),
    inspector_name character varying(64),
    issues text,
    remark text,
    is_deleted boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: vehicle_inspection_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.vehicle_inspection_records_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: vehicle_inspection_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.vehicle_inspection_records_id_seq OWNED BY public.vehicle_inspection_records.id;


--
-- Name: vehicles_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.vehicles_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: vehicles_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.vehicles_id_seq OWNED BY public.vehicles.id;


--
-- Name: violation_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.violation_records_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: violation_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.violation_records_id_seq OWNED BY public.violation_records.id;


--
-- Name: wechat_user_bindings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wechat_user_bindings (
    id bigint NOT NULL,
    appid character varying(32) NOT NULL,
    openid character varying(64) NOT NULL,
    unionid character varying(64),
    user_id integer NOT NULL,
    employee_id bigint NOT NULL,
    bind_status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    bind_method character varying(24) DEFAULT 'password'::character varying NOT NULL,
    bound_at timestamp with time zone DEFAULT now() NOT NULL,
    unbound_at timestamp with time zone,
    unbound_by integer,
    unbind_reason text,
    session_invalid_before timestamp with time zone,
    last_login_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT wechat_user_bindings_bind_method_check CHECK (((bind_method)::text = ANY ((ARRAY['password'::character varying, 'phone_verify'::character varying, 'admin_manual'::character varying])::text[]))),
    CONSTRAINT wechat_user_bindings_bind_status_check CHECK (((bind_status)::text = ANY ((ARRAY['active'::character varying, 'unbound'::character varying])::text[])))
);


--
-- Name: wechat_user_bindings_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.wechat_user_bindings_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: wechat_user_bindings_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.wechat_user_bindings_id_seq OWNED BY public.wechat_user_bindings.id;


--
-- Name: workflow_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workflow_history (
    id bigint NOT NULL,
    instance_id bigint NOT NULL,
    node_name character varying(100) NOT NULL,
    action character varying(50) NOT NULL,
    operator_id bigint,
    operator_name character varying(100),
    comment text,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: workflow_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.workflow_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: workflow_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.workflow_history_id_seq OWNED BY public.workflow_history.id;


--
-- Name: workflow_instances; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workflow_instances (
    id bigint NOT NULL,
    workflow_id bigint NOT NULL,
    workflow_code character varying(50) NOT NULL,
    workflow_name character varying(100) NOT NULL,
    business_key character varying(100),
    status character varying(20) DEFAULT 'running'::character varying NOT NULL,
    current_node character varying(50),
    initiator_id bigint NOT NULL,
    initiator_name character varying(100) NOT NULL,
    form_data jsonb,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    completed_at timestamp without time zone
);


--
-- Name: workflow_instances_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.workflow_instances_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: workflow_instances_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.workflow_instances_id_seq OWNED BY public.workflow_instances.id;


--
-- Name: workflow_tasks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workflow_tasks (
    id bigint NOT NULL,
    instance_id bigint NOT NULL,
    task_code character varying(50) NOT NULL,
    task_name character varying(100) NOT NULL,
    assignee_id bigint NOT NULL,
    assignee_name character varying(100) NOT NULL,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    priority character varying(10) DEFAULT 'normal'::character varying,
    comment text,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    completed_at timestamp without time zone
);


--
-- Name: workflow_tasks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.workflow_tasks_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: workflow_tasks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.workflow_tasks_id_seq OWNED BY public.workflow_tasks.id;


--
-- Name: workflows; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.workflows (
    id bigint NOT NULL,
    code character varying(50) NOT NULL,
    name character varying(100) NOT NULL,
    description character varying(500),
    definition jsonb,
    sort_order integer DEFAULT 0,
    is_active boolean DEFAULT true NOT NULL,
    created_by character varying(100),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: workflows_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.workflows_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: workflows_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.workflows_id_seq OWNED BY public.workflows.id;


--
-- Name: accident_attachments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accident_attachments ALTER COLUMN id SET DEFAULT nextval('public.accident_attachments_id_seq'::regclass);


--
-- Name: accident_investigations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accident_investigations ALTER COLUMN id SET DEFAULT nextval('public.accident_investigations_id_seq'::regclass);


--
-- Name: accident_persons id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accident_persons ALTER COLUMN id SET DEFAULT nextval('public.accident_persons_id_seq'::regclass);


--
-- Name: accident_rectifications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accident_rectifications ALTER COLUMN id SET DEFAULT nextval('public.accident_rectifications_id_seq'::regclass);


--
-- Name: accident_versions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accident_versions ALTER COLUMN id SET DEFAULT nextval('public.accident_versions_id_seq'::regclass);


--
-- Name: accidents id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accidents ALTER COLUMN id SET DEFAULT nextval('public.accidents_id_seq'::regclass);


--
-- Name: assessment_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assessment_records ALTER COLUMN id SET DEFAULT nextval('public.assessment_records_id_seq'::regclass);


--
-- Name: attachment_storage_gc_tasks id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attachment_storage_gc_tasks ALTER COLUMN id SET DEFAULT nextval('public.attachment_storage_gc_tasks_id_seq'::regclass);


--
-- Name: audit_record id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_record ALTER COLUMN id SET DEFAULT nextval('public.audit_record_id_seq'::regclass);


--
-- Name: biz_attachments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_attachments ALTER COLUMN id SET DEFAULT nextval('public.biz_attachments_id_seq'::regclass);


--
-- Name: certificates id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.certificates ALTER COLUMN id SET DEFAULT nextval('public.certificates_id_seq'::regclass);


--
-- Name: department id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.department ALTER COLUMN id SET DEFAULT nextval('public.department_id_seq'::regclass);


--
-- Name: departments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.departments ALTER COLUMN id SET DEFAULT nextval('public.departments_id_seq'::regclass);


--
-- Name: document_categories id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_categories ALTER COLUMN id SET DEFAULT nextval('public.document_categories_id_seq'::regclass);


--
-- Name: document_files id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_files ALTER COLUMN id SET DEFAULT nextval('public.document_files_id_seq'::regclass);


--
-- Name: document_standard_relation id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_standard_relation ALTER COLUMN id SET DEFAULT nextval('public.document_standard_relation_id_seq'::regclass);


--
-- Name: document_tag_relation id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_tag_relation ALTER COLUMN id SET DEFAULT nextval('public.document_tag_relation_id_seq'::regclass);


--
-- Name: document_tags id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_tags ALTER COLUMN id SET DEFAULT nextval('public.document_tags_id_seq'::regclass);


--
-- Name: document_versions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_versions ALTER COLUMN id SET DEFAULT nextval('public.document_versions_id_seq'::regclass);


--
-- Name: emergency_attachments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_attachments ALTER COLUMN id SET DEFAULT nextval('public.emergency_attachments_id_seq'::regclass);


--
-- Name: emergency_events id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_events ALTER COLUMN id SET DEFAULT nextval('public.emergency_events_id_seq'::regclass);


--
-- Name: emergency_materials id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_materials ALTER COLUMN id SET DEFAULT nextval('public.emergency_materials_id_seq'::regclass);


--
-- Name: emergency_plan_attachments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_plan_attachments ALTER COLUMN id SET DEFAULT nextval('public.emergency_plan_attachments_id_seq'::regclass);


--
-- Name: emergency_plan_versions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_plan_versions ALTER COLUMN id SET DEFAULT nextval('public.emergency_plan_versions_id_seq'::regclass);


--
-- Name: emergency_plans id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_plans ALTER COLUMN id SET DEFAULT nextval('public.emergency_plans_id_seq'::regclass);


--
-- Name: emergency_supplies id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_supplies ALTER COLUMN id SET DEFAULT nextval('public.emergency_supplies_id_seq'::regclass);


--
-- Name: emergency_team_members id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_team_members ALTER COLUMN id SET DEFAULT nextval('public.emergency_team_members_id_seq'::regclass);


--
-- Name: emergency_teams id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_teams ALTER COLUMN id SET DEFAULT nextval('public.emergency_teams_id_seq'::regclass);


--
-- Name: employee id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee ALTER COLUMN id SET DEFAULT nextval('public.employee_id_seq'::regclass);


--
-- Name: employee_assignment id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_assignment ALTER COLUMN id SET DEFAULT nextval('public.employee_assignment_id_seq'::regclass);


--
-- Name: employee_certificate id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_certificate ALTER COLUMN id SET DEFAULT nextval('public.employee_certificate_id_seq'::regclass);


--
-- Name: employee_history id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_history ALTER COLUMN id SET DEFAULT nextval('public.employee_history_id_seq'::regclass);


--
-- Name: employee_import_batch id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_import_batch ALTER COLUMN id SET DEFAULT nextval('public.employee_import_batch_id_seq'::regclass);


--
-- Name: employee_import_mapping_rule id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_import_mapping_rule ALTER COLUMN id SET DEFAULT nextval('public.employee_import_mapping_rule_id_seq'::regclass);


--
-- Name: employee_import_mapping_rule_version id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_import_mapping_rule_version ALTER COLUMN id SET DEFAULT nextval('public.employee_import_mapping_rule_version_id_seq'::regclass);


--
-- Name: employee_import_pending id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_import_pending ALTER COLUMN id SET DEFAULT nextval('public.employee_import_pending_id_seq'::regclass);


--
-- Name: employee_induction_training id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_induction_training ALTER COLUMN id SET DEFAULT nextval('public.employee_induction_training_id_seq'::regclass);


--
-- Name: employee_position_mapping_rule id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_position_mapping_rule ALTER COLUMN id SET DEFAULT nextval('public.employee_position_mapping_rule_id_seq'::regclass);


--
-- Name: employee_safety_profile id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_safety_profile ALTER COLUMN id SET DEFAULT nextval('public.employee_safety_profile_id_seq'::regclass);


--
-- Name: employee_training_status id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_training_status ALTER COLUMN id SET DEFAULT nextval('public.employee_training_status_id_seq'::regclass);


--
-- Name: external_record_map id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_record_map ALTER COLUMN id SET DEFAULT nextval('public.external_record_map_id_seq'::regclass);


--
-- Name: field_mapping_config id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.field_mapping_config ALTER COLUMN id SET DEFAULT nextval('public.field_mapping_config_id_seq'::regclass);


--
-- Name: file_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_records ALTER COLUMN id SET DEFAULT nextval('public.file_records_id_seq'::regclass);


--
-- Name: grid_areas id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grid_areas ALTER COLUMN id SET DEFAULT nextval('public.grid_areas_id_seq'::regclass);


--
-- Name: grid_inspection_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grid_inspection_records ALTER COLUMN id SET DEFAULT nextval('public.grid_inspection_records_id_seq'::regclass);


--
-- Name: grid_patrol_logs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grid_patrol_logs ALTER COLUMN id SET DEFAULT nextval('public.grid_patrol_logs_id_seq'::regclass);


--
-- Name: hazard_attachments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hazard_attachments ALTER COLUMN id SET DEFAULT nextval('public.hazard_attachments_id_seq'::regclass);


--
-- Name: hazard_record id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hazard_record ALTER COLUMN id SET DEFAULT nextval('public.hazard_record_id_seq'::regclass);


--
-- Name: hazard_versions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hazard_versions ALTER COLUMN id SET DEFAULT nextval('public.hazard_versions_id_seq'::regclass);


--
-- Name: hazards id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hazards ALTER COLUMN id SET DEFAULT nextval('public.hazards_id_seq'::regclass);


--
-- Name: hse_assessment_audit_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_audit_log ALTER COLUMN id SET DEFAULT nextval('public.hse_assessment_audit_log_id_seq'::regclass);


--
-- Name: hse_assessment_cycle id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_cycle ALTER COLUMN id SET DEFAULT nextval('public.hse_assessment_cycle_id_seq'::regclass);


--
-- Name: hse_assessment_deduction id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_deduction ALTER COLUMN id SET DEFAULT nextval('public.hse_assessment_deduction_id_seq'::regclass);


--
-- Name: hse_assessment_event_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_event_log ALTER COLUMN id SET DEFAULT nextval('public.hse_assessment_event_log_id_seq'::regclass);


--
-- Name: hse_assessment_metric id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_metric ALTER COLUMN id SET DEFAULT nextval('public.hse_assessment_metric_id_seq'::regclass);


--
-- Name: hse_assessment_metric_rule id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_metric_rule ALTER COLUMN id SET DEFAULT nextval('public.hse_assessment_metric_rule_id_seq'::regclass);


--
-- Name: hse_assessment_plan id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_plan ALTER COLUMN id SET DEFAULT nextval('public.hse_assessment_plan_id_seq'::regclass);


--
-- Name: hse_assessment_plan_item id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_plan_item ALTER COLUMN id SET DEFAULT nextval('public.hse_assessment_plan_item_id_seq'::regclass);


--
-- Name: hse_assessment_rule id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_rule ALTER COLUMN id SET DEFAULT nextval('public.hse_assessment_rule_id_seq'::regclass);


--
-- Name: hse_assessment_score id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_score ALTER COLUMN id SET DEFAULT nextval('public.hse_assessment_score_id_seq'::regclass);


--
-- Name: hse_assessment_score_detail id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_score_detail ALTER COLUMN id SET DEFAULT nextval('public.hse_assessment_score_detail_id_seq'::regclass);


--
-- Name: hse_assessment_target id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_target ALTER COLUMN id SET DEFAULT nextval('public.hse_assessment_target_id_seq'::regclass);


--
-- Name: hse_assessment_veto_rule id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_veto_rule ALTER COLUMN id SET DEFAULT nextval('public.hse_assessment_veto_rule_id_seq'::regclass);


--
-- Name: hse_batch_import_items id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_batch_import_items ALTER COLUMN id SET DEFAULT nextval('public.hse_batch_import_items_id_seq'::regclass);


--
-- Name: hse_batch_import_tasks id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_batch_import_tasks ALTER COLUMN id SET DEFAULT nextval('public.hse_batch_import_tasks_id_seq'::regclass);


--
-- Name: hse_bonus_rule id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_bonus_rule ALTER COLUMN id SET DEFAULT nextval('public.hse_bonus_rule_id_seq'::regclass);


--
-- Name: hse_business_help id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_business_help ALTER COLUMN id SET DEFAULT nextval('public.hse_business_help_id_seq'::regclass);


--
-- Name: hse_control_measures id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_control_measures ALTER COLUMN id SET DEFAULT nextval('public.hse_control_measures_id_seq'::regclass);


--
-- Name: hse_deduction_adjustment id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_deduction_adjustment ALTER COLUMN id SET DEFAULT nextval('public.hse_deduction_adjustment_id_seq'::regclass);


--
-- Name: hse_driver_inspection_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_driver_inspection_records ALTER COLUMN id SET DEFAULT nextval('public.hse_driver_inspection_records_id_seq'::regclass);


--
-- Name: hse_employee_org id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_employee_org ALTER COLUMN id SET DEFAULT nextval('public.hse_employee_org_id_seq'::regclass);


--
-- Name: hse_employee_relation id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_employee_relation ALTER COLUMN id SET DEFAULT nextval('public.hse_employee_relation_id_seq'::regclass);


--
-- Name: hse_employee_risk_snapshot id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_employee_risk_snapshot ALTER COLUMN id SET DEFAULT nextval('public.hse_employee_risk_snapshot_id_seq'::regclass);


--
-- Name: hse_event_links id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_event_links ALTER COLUMN id SET DEFAULT nextval('public.hse_event_links_id_seq'::regclass);


--
-- Name: hse_event_timeline id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_event_timeline ALTER COLUMN id SET DEFAULT nextval('public.hse_event_timeline_id_seq'::regclass);


--
-- Name: hse_events id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_events ALTER COLUMN id SET DEFAULT nextval('public.hse_events_id_seq'::regclass);


--
-- Name: hse_grid_inspection_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_grid_inspection_records ALTER COLUMN id SET DEFAULT nextval('public.hse_grid_inspection_records_id_seq'::regclass);


--
-- Name: hse_import_batch id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_import_batch ALTER COLUMN id SET DEFAULT nextval('public.hse_import_batch_id_seq'::regclass);


--
-- Name: hse_import_mapping_rule id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_import_mapping_rule ALTER COLUMN id SET DEFAULT nextval('public.hse_import_mapping_rule_id_seq'::regclass);


--
-- Name: hse_import_pending id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_import_pending ALTER COLUMN id SET DEFAULT nextval('public.hse_import_pending_id_seq'::regclass);


--
-- Name: hse_inspection_executions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_inspection_executions ALTER COLUMN id SET DEFAULT nextval('public.hse_inspection_executions_id_seq'::regclass);


--
-- Name: hse_inspection_plans id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_inspection_plans ALTER COLUMN id SET DEFAULT nextval('public.hse_inspection_plans_id_seq'::regclass);


--
-- Name: hse_inspection_tasks id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_inspection_tasks ALTER COLUMN id SET DEFAULT nextval('public.hse_inspection_tasks_id_seq'::regclass);


--
-- Name: hse_objectives_attachments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_objectives_attachments ALTER COLUMN id SET DEFAULT nextval('public.hse_objectives_attachments_id_seq'::regclass);


--
-- Name: hse_operation_unit id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_operation_unit ALTER COLUMN id SET DEFAULT nextval('public.hse_operation_unit_id_seq'::regclass);


--
-- Name: hse_org_unit id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_org_unit ALTER COLUMN id SET DEFAULT nextval('public.hse_org_unit_id_seq'::regclass);


--
-- Name: hse_position_alias id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_position_alias ALTER COLUMN id SET DEFAULT nextval('public.hse_position_alias_id_seq'::regclass);


--
-- Name: hse_rectification_evaluation id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_rectification_evaluation ALTER COLUMN id SET DEFAULT nextval('public.hse_rectification_evaluation_id_seq'::regclass);


--
-- Name: hse_rectifications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_rectifications ALTER COLUMN id SET DEFAULT nextval('public.hse_rectifications_id_seq'::regclass);


--
-- Name: hse_report_templates id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_report_templates ALTER COLUMN id SET DEFAULT nextval('public.hse_report_templates_id_seq'::regclass);


--
-- Name: hse_reports id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_reports ALTER COLUMN id SET DEFAULT nextval('public.hse_reports_id_seq'::regclass);


--
-- Name: hse_responsibility id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_responsibility ALTER COLUMN id SET DEFAULT nextval('public.hse_responsibility_id_seq'::regclass);


--
-- Name: hse_responsibility_area id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_responsibility_area ALTER COLUMN id SET DEFAULT nextval('public.hse_responsibility_area_id_seq'::regclass);


--
-- Name: hse_responsibility_assessment id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_responsibility_assessment ALTER COLUMN id SET DEFAULT nextval('public.hse_responsibility_assessment_id_seq'::regclass);


--
-- Name: hse_responsibility_chain id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_responsibility_chain ALTER COLUMN id SET DEFAULT nextval('public.hse_responsibility_chain_id_seq'::regclass);


--
-- Name: hse_responsibility_config id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_responsibility_config ALTER COLUMN id SET DEFAULT nextval('public.hse_responsibility_config_id_seq'::regclass);


--
-- Name: hse_responsibility_unmatched id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_responsibility_unmatched ALTER COLUMN id SET DEFAULT nextval('public.hse_responsibility_unmatched_id_seq'::regclass);


--
-- Name: hse_reviews id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_reviews ALTER COLUMN id SET DEFAULT nextval('public.hse_reviews_id_seq'::regclass);


--
-- Name: hse_risk_factors id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_risk_factors ALTER COLUMN id SET DEFAULT nextval('public.hse_risk_factors_id_seq'::regclass);


--
-- Name: hse_risk_objects id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_risk_objects ALTER COLUMN id SET DEFAULT nextval('public.hse_risk_objects_id_seq'::regclass);


--
-- Name: hse_risk_score_config id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_risk_score_config ALTER COLUMN id SET DEFAULT nextval('public.hse_risk_score_config_id_seq'::regclass);


--
-- Name: hse_rule_condition id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_rule_condition ALTER COLUMN id SET DEFAULT nextval('public.hse_rule_condition_id_seq'::regclass);


--
-- Name: hse_rule_detail id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_rule_detail ALTER COLUMN id SET DEFAULT nextval('public.hse_rule_detail_id_seq'::regclass);


--
-- Name: hse_safety_budget id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_safety_budget ALTER COLUMN id SET DEFAULT nextval('public.hse_safety_budget_id_seq'::regclass);


--
-- Name: hse_safety_committee id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_safety_committee ALTER COLUMN id SET DEFAULT nextval('public.hse_safety_committee_id_seq'::regclass);


--
-- Name: hse_safety_committee_activity id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_safety_committee_activity ALTER COLUMN id SET DEFAULT nextval('public.hse_safety_committee_activity_id_seq'::regclass);


--
-- Name: hse_safety_culture_monthly id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_safety_culture_monthly ALTER COLUMN id SET DEFAULT nextval('public.hse_safety_culture_monthly_id_seq'::regclass);


--
-- Name: hse_sanwei_score_monthly id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_sanwei_score_monthly ALTER COLUMN id SET DEFAULT nextval('public.hse_sanwei_score_monthly_id_seq'::regclass);


--
-- Name: hse_statistics_daily id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_statistics_daily ALTER COLUMN id SET DEFAULT nextval('public.hse_statistics_daily_id_seq'::regclass);


--
-- Name: hse_statistics_dept id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_statistics_dept ALTER COLUMN id SET DEFAULT nextval('public.hse_statistics_dept_id_seq'::regclass);


--
-- Name: hse_statistics_monthly id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_statistics_monthly ALTER COLUMN id SET DEFAULT nextval('public.hse_statistics_monthly_id_seq'::regclass);


--
-- Name: hse_statistics_person id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_statistics_person ALTER COLUMN id SET DEFAULT nextval('public.hse_statistics_person_id_seq'::regclass);


--
-- Name: hse_statistics_yearly id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_statistics_yearly ALTER COLUMN id SET DEFAULT nextval('public.hse_statistics_yearly_id_seq'::regclass);


--
-- Name: hse_target_contract_indicators id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_target_contract_indicators ALTER COLUMN id SET DEFAULT nextval('public.hse_target_contract_indicators_id_seq'::regclass);


--
-- Name: hse_target_contracts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_target_contracts ALTER COLUMN id SET DEFAULT nextval('public.hse_target_contracts_id_seq'::regclass);


--
-- Name: hse_task_reminders id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_task_reminders ALTER COLUMN id SET DEFAULT nextval('public.hse_task_reminders_id_seq'::regclass);


--
-- Name: hse_tasks id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_tasks ALTER COLUMN id SET DEFAULT nextval('public.hse_tasks_id_seq'::regclass);


--
-- Name: hse_training_ledger_monthly id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_training_ledger_monthly ALTER COLUMN id SET DEFAULT nextval('public.hse_training_ledger_monthly_id_seq'::regclass);


--
-- Name: hse_untrained_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_untrained_log ALTER COLUMN id SET DEFAULT nextval('public.hse_untrained_log_id_seq'::regclass);


--
-- Name: hse_warning_record id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_warning_record ALTER COLUMN id SET DEFAULT nextval('public.hse_warning_record_id_seq'::regclass);


--
-- Name: hse_warning_rule id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_warning_rule ALTER COLUMN id SET DEFAULT nextval('public.hse_warning_rule_id_seq'::regclass);


--
-- Name: hse_warning_rule_version id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_warning_rule_version ALTER COLUMN id SET DEFAULT nextval('public.hse_warning_rule_version_id_seq'::regclass);


--
-- Name: hse_warning_scheduler id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_warning_scheduler ALTER COLUMN id SET DEFAULT nextval('public.hse_warning_scheduler_id_seq'::regclass);


--
-- Name: hse_warning_task id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_warning_task ALTER COLUMN id SET DEFAULT nextval('public.hse_warning_task_id_seq'::regclass);


--
-- Name: import_batch id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.import_batch ALTER COLUMN id SET DEFAULT nextval('public.import_batch_id_seq'::regclass);


--
-- Name: import_error_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.import_error_log ALTER COLUMN id SET DEFAULT nextval('public.import_error_log_id_seq'::regclass);


--
-- Name: import_logs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.import_logs ALTER COLUMN id SET DEFAULT nextval('public.import_logs_id_seq'::regclass);


--
-- Name: inspection_checklist_item id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inspection_checklist_item ALTER COLUMN id SET DEFAULT nextval('public.inspection_checklist_item_id_seq'::regclass);


--
-- Name: inspection_checklist_template id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inspection_checklist_template ALTER COLUMN id SET DEFAULT nextval('public.inspection_checklist_template_id_seq'::regclass);


--
-- Name: inspection_plan id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inspection_plan ALTER COLUMN id SET DEFAULT nextval('public.inspection_plan_id_seq'::regclass);


--
-- Name: inspection_record id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inspection_record ALTER COLUMN id SET DEFAULT nextval('public.inspection_record_id_seq'::regclass);


--
-- Name: inspection_task id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inspection_task ALTER COLUMN id SET DEFAULT nextval('public.inspection_task_id_seq'::regclass);


--
-- Name: insurance_history id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.insurance_history ALTER COLUMN id SET DEFAULT nextval('public.insurance_history_id_seq'::regclass);


--
-- Name: legacy_migration_failures id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legacy_migration_failures ALTER COLUMN id SET DEFAULT nextval('public.legacy_migration_failures_id_seq'::regclass);


--
-- Name: legacy_migration_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legacy_migration_records ALTER COLUMN id SET DEFAULT nextval('public.legacy_migration_records_id_seq'::regclass);


--
-- Name: license_demerit_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.license_demerit_records ALTER COLUMN id SET DEFAULT nextval('public.license_demerit_records_id_seq'::regclass);


--
-- Name: login_attempts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_attempts ALTER COLUMN id SET DEFAULT nextval('public.login_attempts_id_seq'::regclass);


--
-- Name: meeting_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meeting_records ALTER COLUMN id SET DEFAULT nextval('public.meeting_records_id_seq'::regclass);


--
-- Name: menus id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menus ALTER COLUMN id SET DEFAULT nextval('public.menus_id_seq'::regclass);


--
-- Name: migration_backup_registry id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.migration_backup_registry ALTER COLUMN id SET DEFAULT nextval('public.migration_backup_registry_id_seq'::regclass);


--
-- Name: migration_baseline id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.migration_baseline ALTER COLUMN id SET DEFAULT nextval('public.migration_baseline_id_seq'::regclass);


--
-- Name: mobile_dispatch_tasks id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mobile_dispatch_tasks ALTER COLUMN id SET DEFAULT nextval('public.mobile_dispatch_tasks_id_seq'::regclass);


--
-- Name: notifications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications ALTER COLUMN id SET DEFAULT nextval('public.notifications_id_seq'::regclass);


--
-- Name: over_age_personnel id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.over_age_personnel ALTER COLUMN id SET DEFAULT nextval('public.over_age_personnel_id_seq'::regclass);


--
-- Name: personnel id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personnel ALTER COLUMN id SET DEFAULT nextval('public.personnel_id_seq'::regclass);


--
-- Name: personnel_assessment_summary id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personnel_assessment_summary ALTER COLUMN id SET DEFAULT nextval('public.personnel_assessment_summary_id_seq'::regclass);


--
-- Name: personnel_insurance id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personnel_insurance ALTER COLUMN id SET DEFAULT nextval('public.personnel_insurance_id_seq'::regclass);


--
-- Name: pg_sync_outbox id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pg_sync_outbox ALTER COLUMN id SET DEFAULT nextval('public.pg_sync_outbox_id_seq'::regclass);


--
-- Name: position id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."position" ALTER COLUMN id SET DEFAULT nextval('public.position_id_seq'::regclass);


--
-- Name: position_safety_profile id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.position_safety_profile ALTER COLUMN id SET DEFAULT nextval('public.position_safety_profile_id_seq'::regclass);


--
-- Name: position_training_requirement id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.position_training_requirement ALTER COLUMN id SET DEFAULT nextval('public.position_training_requirement_id_seq'::regclass);


--
-- Name: rectification_action id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rectification_action ALTER COLUMN id SET DEFAULT nextval('public.rectification_action_id_seq'::regclass);


--
-- Name: rectification_task id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rectification_task ALTER COLUMN id SET DEFAULT nextval('public.rectification_task_id_seq'::regclass);


--
-- Name: regulation_attachments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.regulation_attachments ALTER COLUMN id SET DEFAULT nextval('public.regulation_attachments_id_seq'::regclass);


--
-- Name: regulation_versions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.regulation_versions ALTER COLUMN id SET DEFAULT nextval('public.regulation_versions_id_seq'::regclass);


--
-- Name: regulations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.regulations ALTER COLUMN id SET DEFAULT nextval('public.regulations_id_seq'::regclass);


--
-- Name: review_record id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_record ALTER COLUMN id SET DEFAULT nextval('public.review_record_id_seq'::regclass);


--
-- Name: risk_attachments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_attachments ALTER COLUMN id SET DEFAULT nextval('public.risk_attachments_id_seq'::regclass);


--
-- Name: risk_hazard_links id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_hazard_links ALTER COLUMN id SET DEFAULT nextval('public.risk_hazard_links_id_seq'::regclass);


--
-- Name: risk_level_config id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_level_config ALTER COLUMN id SET DEFAULT nextval('public.risk_level_config_id_seq'::regclass);


--
-- Name: risk_level_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_level_records ALTER COLUMN id SET DEFAULT nextval('public.risk_level_records_id_seq'::regclass);


--
-- Name: risk_score_history id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_score_history ALTER COLUMN id SET DEFAULT nextval('public.risk_score_history_id_seq'::regclass);


--
-- Name: risk_score_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_score_records ALTER COLUMN id SET DEFAULT nextval('public.risk_score_records_id_seq'::regclass);


--
-- Name: risk_sources id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_sources ALTER COLUMN id SET DEFAULT nextval('public.risk_sources_id_seq'::regclass);


--
-- Name: risk_versions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_versions ALTER COLUMN id SET DEFAULT nextval('public.risk_versions_id_seq'::regclass);


--
-- Name: role_menu id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_menu ALTER COLUMN id SET DEFAULT nextval('public.role_menu_id_seq'::regclass);


--
-- Name: roles id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roles ALTER COLUMN id SET DEFAULT nextval('public.roles_id_seq'::regclass);


--
-- Name: safety_goals id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.safety_goals ALTER COLUMN id SET DEFAULT nextval('public.safety_goals_id_seq'::regclass);


--
-- Name: safety_responsibility_forms id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.safety_responsibility_forms ALTER COLUMN id SET DEFAULT nextval('public.safety_responsibility_forms_id_seq'::regclass);


--
-- Name: safety_standard_clauses id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.safety_standard_clauses ALTER COLUMN id SET DEFAULT nextval('public.safety_standard_clauses_id_seq'::regclass);


--
-- Name: standard_evaluation_items id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.standard_evaluation_items ALTER COLUMN id SET DEFAULT nextval('public.standard_evaluation_items_id_seq'::regclass);


--
-- Name: standard_evaluation_tasks id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.standard_evaluation_tasks ALTER COLUMN id SET DEFAULT nextval('public.standard_evaluation_tasks_id_seq'::regclass);


--
-- Name: sys_operation_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sys_operation_log ALTER COLUMN id SET DEFAULT nextval('public.sys_operation_log_id_seq'::regclass);


--
-- Name: token_blacklist id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.token_blacklist ALTER COLUMN id SET DEFAULT nextval('public.token_blacklist_id_seq'::regclass);


--
-- Name: training_activity_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_activity_records ALTER COLUMN id SET DEFAULT nextval('public.training_activity_records_id_seq'::regclass);


--
-- Name: training_attachments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_attachments ALTER COLUMN id SET DEFAULT nextval('public.training_attachments_id_seq'::regclass);


--
-- Name: training_plans id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_plans ALTER COLUMN id SET DEFAULT nextval('public.training_plans_id_seq'::regclass);


--
-- Name: training_record id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_record ALTER COLUMN id SET DEFAULT nextval('public.training_record_id_seq'::regclass);


--
-- Name: training_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_records ALTER COLUMN id SET DEFAULT nextval('public.training_records_id_seq'::regclass);


--
-- Name: training_requirements id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_requirements ALTER COLUMN id SET DEFAULT nextval('public.training_requirements_id_seq'::regclass);


--
-- Name: training_roster id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_roster ALTER COLUMN id SET DEFAULT nextval('public.training_roster_id_seq'::regclass);


--
-- Name: training_versions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_versions ALTER COLUMN id SET DEFAULT nextval('public.training_versions_id_seq'::regclass);


--
-- Name: transfer_station_check id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transfer_station_check ALTER COLUMN id SET DEFAULT nextval('public.transfer_station_check_id_seq'::regclass);


--
-- Name: user_role id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_role ALTER COLUMN id SET DEFAULT nextval('public.user_role_id_seq'::regclass);


--
-- Name: users id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);


--
-- Name: vehicle_check_record id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_check_record ALTER COLUMN id SET DEFAULT nextval('public.vehicle_check_record_id_seq'::regclass);


--
-- Name: vehicle_inspection_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_inspection_records ALTER COLUMN id SET DEFAULT nextval('public.vehicle_inspection_records_id_seq'::regclass);


--
-- Name: vehicles id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicles ALTER COLUMN id SET DEFAULT nextval('public.vehicles_id_seq'::regclass);


--
-- Name: violation_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.violation_records ALTER COLUMN id SET DEFAULT nextval('public.violation_records_id_seq'::regclass);


--
-- Name: wechat_user_bindings id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wechat_user_bindings ALTER COLUMN id SET DEFAULT nextval('public.wechat_user_bindings_id_seq'::regclass);


--
-- Name: workflow_history id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_history ALTER COLUMN id SET DEFAULT nextval('public.workflow_history_id_seq'::regclass);


--
-- Name: workflow_instances id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_instances ALTER COLUMN id SET DEFAULT nextval('public.workflow_instances_id_seq'::regclass);


--
-- Name: workflow_tasks id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_tasks ALTER COLUMN id SET DEFAULT nextval('public.workflow_tasks_id_seq'::regclass);


--
-- Name: workflows id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflows ALTER COLUMN id SET DEFAULT nextval('public.workflows_id_seq'::regclass);


--
-- Name: bootstrap_ledger bootstrap_ledger_pkey; Type: CONSTRAINT; Schema: local_test_meta; Owner: -
--

ALTER TABLE ONLY local_test_meta.bootstrap_ledger
    ADD CONSTRAINT bootstrap_ledger_pkey PRIMARY KEY (file_path);


--
-- Name: accident_attachments accident_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accident_attachments
    ADD CONSTRAINT accident_attachments_pkey PRIMARY KEY (id);


--
-- Name: accident_investigations accident_investigations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accident_investigations
    ADD CONSTRAINT accident_investigations_pkey PRIMARY KEY (id);


--
-- Name: accident_persons accident_persons_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accident_persons
    ADD CONSTRAINT accident_persons_pkey PRIMARY KEY (id);


--
-- Name: accident_rectifications accident_rectifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accident_rectifications
    ADD CONSTRAINT accident_rectifications_pkey PRIMARY KEY (id);


--
-- Name: accident_versions accident_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accident_versions
    ADD CONSTRAINT accident_versions_pkey PRIMARY KEY (id);


--
-- Name: accidents accidents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accidents
    ADD CONSTRAINT accidents_pkey PRIMARY KEY (id);


--
-- Name: assessment_records assessment_records_assessment_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assessment_records
    ADD CONSTRAINT assessment_records_assessment_no_key UNIQUE (assessment_no);


--
-- Name: assessment_records assessment_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assessment_records
    ADD CONSTRAINT assessment_records_pkey PRIMARY KEY (id);


--
-- Name: attachment_storage_gc_tasks attachment_storage_gc_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attachment_storage_gc_tasks
    ADD CONSTRAINT attachment_storage_gc_tasks_pkey PRIMARY KEY (id);


--
-- Name: audit_record audit_record_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_record
    ADD CONSTRAINT audit_record_pkey PRIMARY KEY (id);


--
-- Name: biz_attachments biz_attachments_object_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_attachments
    ADD CONSTRAINT biz_attachments_object_key_key UNIQUE (object_key);


--
-- Name: biz_attachments biz_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_attachments
    ADD CONSTRAINT biz_attachments_pkey PRIMARY KEY (id);


--
-- Name: certificates certificates_cert_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.certificates
    ADD CONSTRAINT certificates_cert_no_key UNIQUE (cert_no);


--
-- Name: certificates certificates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.certificates
    ADD CONSTRAINT certificates_pkey PRIMARY KEY (id);


--
-- Name: department department_dept_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.department
    ADD CONSTRAINT department_dept_code_key UNIQUE (dept_code);


--
-- Name: department department_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.department
    ADD CONSTRAINT department_pkey PRIMARY KEY (id);


--
-- Name: departments departments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.departments
    ADD CONSTRAINT departments_pkey PRIMARY KEY (id);


--
-- Name: document_categories document_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_categories
    ADD CONSTRAINT document_categories_pkey PRIMARY KEY (id);


--
-- Name: document_files document_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_files
    ADD CONSTRAINT document_files_pkey PRIMARY KEY (id);


--
-- Name: document_standard_relation document_standard_relation_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_standard_relation
    ADD CONSTRAINT document_standard_relation_pkey PRIMARY KEY (id);


--
-- Name: document_tag_relation document_tag_relation_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_tag_relation
    ADD CONSTRAINT document_tag_relation_pkey PRIMARY KEY (id);


--
-- Name: document_tags document_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_tags
    ADD CONSTRAINT document_tags_pkey PRIMARY KEY (id);


--
-- Name: document_versions document_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_versions
    ADD CONSTRAINT document_versions_pkey PRIMARY KEY (id);


--
-- Name: emergency_attachments emergency_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_attachments
    ADD CONSTRAINT emergency_attachments_pkey PRIMARY KEY (id);


--
-- Name: emergency_events emergency_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_events
    ADD CONSTRAINT emergency_events_pkey PRIMARY KEY (id);


--
-- Name: emergency_materials emergency_materials_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_materials
    ADD CONSTRAINT emergency_materials_pkey PRIMARY KEY (id);


--
-- Name: emergency_plan_attachments emergency_plan_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_plan_attachments
    ADD CONSTRAINT emergency_plan_attachments_pkey PRIMARY KEY (id);


--
-- Name: emergency_plan_versions emergency_plan_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_plan_versions
    ADD CONSTRAINT emergency_plan_versions_pkey PRIMARY KEY (id);


--
-- Name: emergency_plans emergency_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_plans
    ADD CONSTRAINT emergency_plans_pkey PRIMARY KEY (id);


--
-- Name: emergency_supplies emergency_supplies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_supplies
    ADD CONSTRAINT emergency_supplies_pkey PRIMARY KEY (id);


--
-- Name: emergency_team_members emergency_team_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_team_members
    ADD CONSTRAINT emergency_team_members_pkey PRIMARY KEY (id);


--
-- Name: emergency_teams emergency_teams_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_teams
    ADD CONSTRAINT emergency_teams_pkey PRIMARY KEY (id);


--
-- Name: employee_assignment employee_assignment_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_assignment
    ADD CONSTRAINT employee_assignment_pkey PRIMARY KEY (id);


--
-- Name: employee_certificate employee_certificate_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_certificate
    ADD CONSTRAINT employee_certificate_pkey PRIMARY KEY (id);


--
-- Name: employee_history employee_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_history
    ADD CONSTRAINT employee_history_pkey PRIMARY KEY (id);


--
-- Name: employee_import_batch employee_import_batch_batch_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_import_batch
    ADD CONSTRAINT employee_import_batch_batch_no_key UNIQUE (batch_no);


--
-- Name: employee_import_batch employee_import_batch_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_import_batch
    ADD CONSTRAINT employee_import_batch_pkey PRIMARY KEY (id);


--
-- Name: employee_import_mapping_rule employee_import_mapping_rule_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_import_mapping_rule
    ADD CONSTRAINT employee_import_mapping_rule_pkey PRIMARY KEY (id);


--
-- Name: employee_import_mapping_rule_version employee_import_mapping_rule_version_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_import_mapping_rule_version
    ADD CONSTRAINT employee_import_mapping_rule_version_pkey PRIMARY KEY (id);


--
-- Name: employee_import_mapping_rule_version employee_import_mapping_rule_version_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_import_mapping_rule_version
    ADD CONSTRAINT employee_import_mapping_rule_version_version_key UNIQUE (version);


--
-- Name: employee_import_pending employee_import_pending_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_import_pending
    ADD CONSTRAINT employee_import_pending_pkey PRIMARY KEY (id);


--
-- Name: employee_induction_records employee_induction_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_induction_records
    ADD CONSTRAINT employee_induction_records_pkey PRIMARY KEY (employee_id);


--
-- Name: employee_induction_training employee_induction_training_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_induction_training
    ADD CONSTRAINT employee_induction_training_pkey PRIMARY KEY (id);


--
-- Name: employee employee_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee
    ADD CONSTRAINT employee_pkey PRIMARY KEY (id);


--
-- Name: employee_position_mapping_rule employee_position_mapping_rule_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_position_mapping_rule
    ADD CONSTRAINT employee_position_mapping_rule_pkey PRIMARY KEY (id);


--
-- Name: employee_safety_profile employee_safety_profile_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_safety_profile
    ADD CONSTRAINT employee_safety_profile_pkey PRIMARY KEY (id);


--
-- Name: employee_training_status employee_training_status_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_training_status
    ADD CONSTRAINT employee_training_status_pkey PRIMARY KEY (id);


--
-- Name: external_record_map external_record_map_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_record_map
    ADD CONSTRAINT external_record_map_pkey PRIMARY KEY (id);


--
-- Name: field_mapping_config field_mapping_config_module_type_table_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.field_mapping_config
    ADD CONSTRAINT field_mapping_config_module_type_table_name_key UNIQUE (module_type, table_name);


--
-- Name: field_mapping_config field_mapping_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.field_mapping_config
    ADD CONSTRAINT field_mapping_config_pkey PRIMARY KEY (id);


--
-- Name: file_records file_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.file_records
    ADD CONSTRAINT file_records_pkey PRIMARY KEY (id);


--
-- Name: grid_areas grid_areas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grid_areas
    ADD CONSTRAINT grid_areas_pkey PRIMARY KEY (id);


--
-- Name: grid_inspection_records grid_inspection_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grid_inspection_records
    ADD CONSTRAINT grid_inspection_records_pkey PRIMARY KEY (id);


--
-- Name: grid_patrol_logs grid_patrol_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grid_patrol_logs
    ADD CONSTRAINT grid_patrol_logs_pkey PRIMARY KEY (id);


--
-- Name: hazard_attachments hazard_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hazard_attachments
    ADD CONSTRAINT hazard_attachments_pkey PRIMARY KEY (id);


--
-- Name: hazard_record hazard_record_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hazard_record
    ADD CONSTRAINT hazard_record_pkey PRIMARY KEY (id);


--
-- Name: hazard_versions hazard_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hazard_versions
    ADD CONSTRAINT hazard_versions_pkey PRIMARY KEY (id);


--
-- Name: hazards hazards_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hazards
    ADD CONSTRAINT hazards_pkey PRIMARY KEY (id);


--
-- Name: hse_assessment_audit_log hse_assessment_audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_audit_log
    ADD CONSTRAINT hse_assessment_audit_log_pkey PRIMARY KEY (id);


--
-- Name: hse_assessment_cycle hse_assessment_cycle_cycle_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_cycle
    ADD CONSTRAINT hse_assessment_cycle_cycle_code_key UNIQUE (cycle_code);


--
-- Name: hse_assessment_cycle hse_assessment_cycle_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_cycle
    ADD CONSTRAINT hse_assessment_cycle_pkey PRIMARY KEY (id);


--
-- Name: hse_assessment_deduction hse_assessment_deduction_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_deduction
    ADD CONSTRAINT hse_assessment_deduction_pkey PRIMARY KEY (id);


--
-- Name: hse_assessment_event_log hse_assessment_event_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_event_log
    ADD CONSTRAINT hse_assessment_event_log_pkey PRIMARY KEY (id);


--
-- Name: hse_assessment_metric hse_assessment_metric_metric_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_metric
    ADD CONSTRAINT hse_assessment_metric_metric_code_key UNIQUE (metric_code);


--
-- Name: hse_assessment_metric hse_assessment_metric_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_metric
    ADD CONSTRAINT hse_assessment_metric_pkey PRIMARY KEY (id);


--
-- Name: hse_assessment_metric_rule hse_assessment_metric_rule_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_metric_rule
    ADD CONSTRAINT hse_assessment_metric_rule_pkey PRIMARY KEY (id);


--
-- Name: hse_assessment_plan_item hse_assessment_plan_item_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_plan_item
    ADD CONSTRAINT hse_assessment_plan_item_pkey PRIMARY KEY (id);


--
-- Name: hse_assessment_plan hse_assessment_plan_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_plan
    ADD CONSTRAINT hse_assessment_plan_pkey PRIMARY KEY (id);


--
-- Name: hse_assessment_rule hse_assessment_rule_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_rule
    ADD CONSTRAINT hse_assessment_rule_pkey PRIMARY KEY (id);


--
-- Name: hse_assessment_score_detail hse_assessment_score_detail_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_score_detail
    ADD CONSTRAINT hse_assessment_score_detail_pkey PRIMARY KEY (id);


--
-- Name: hse_assessment_score hse_assessment_score_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_score
    ADD CONSTRAINT hse_assessment_score_pkey PRIMARY KEY (id);


--
-- Name: hse_assessment_target hse_assessment_target_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_target
    ADD CONSTRAINT hse_assessment_target_pkey PRIMARY KEY (id);


--
-- Name: hse_assessment_veto_rule hse_assessment_veto_rule_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_veto_rule
    ADD CONSTRAINT hse_assessment_veto_rule_pkey PRIMARY KEY (id);


--
-- Name: hse_batch_import_items hse_batch_import_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_batch_import_items
    ADD CONSTRAINT hse_batch_import_items_pkey PRIMARY KEY (id);


--
-- Name: hse_batch_import_tasks hse_batch_import_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_batch_import_tasks
    ADD CONSTRAINT hse_batch_import_tasks_pkey PRIMARY KEY (id);


--
-- Name: hse_bonus_rule hse_bonus_rule_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_bonus_rule
    ADD CONSTRAINT hse_bonus_rule_pkey PRIMARY KEY (id);


--
-- Name: hse_business_help hse_business_help_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_business_help
    ADD CONSTRAINT hse_business_help_pkey PRIMARY KEY (id);


--
-- Name: hse_control_measures hse_control_measures_measure_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_control_measures
    ADD CONSTRAINT hse_control_measures_measure_code_key UNIQUE (measure_code);


--
-- Name: hse_control_measures hse_control_measures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_control_measures
    ADD CONSTRAINT hse_control_measures_pkey PRIMARY KEY (id);


--
-- Name: hse_deduction_adjustment hse_deduction_adjustment_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_deduction_adjustment
    ADD CONSTRAINT hse_deduction_adjustment_pkey PRIMARY KEY (id);


--
-- Name: hse_driver_inspection_records hse_driver_inspection_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_driver_inspection_records
    ADD CONSTRAINT hse_driver_inspection_records_pkey PRIMARY KEY (id);


--
-- Name: hse_employee_org hse_employee_org_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_employee_org
    ADD CONSTRAINT hse_employee_org_pkey PRIMARY KEY (id);


--
-- Name: hse_employee_relation hse_employee_relation_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_employee_relation
    ADD CONSTRAINT hse_employee_relation_pkey PRIMARY KEY (id);


--
-- Name: hse_employee_risk_snapshot hse_employee_risk_snapshot_employee_id_snapshot_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_employee_risk_snapshot
    ADD CONSTRAINT hse_employee_risk_snapshot_employee_id_snapshot_date_key UNIQUE (employee_id, snapshot_date);


--
-- Name: hse_employee_risk_snapshot hse_employee_risk_snapshot_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_employee_risk_snapshot
    ADD CONSTRAINT hse_employee_risk_snapshot_pkey PRIMARY KEY (id);


--
-- Name: hse_event_links hse_event_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_event_links
    ADD CONSTRAINT hse_event_links_pkey PRIMARY KEY (id);


--
-- Name: hse_event_timeline hse_event_timeline_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_event_timeline
    ADD CONSTRAINT hse_event_timeline_pkey PRIMARY KEY (id);


--
-- Name: hse_events hse_events_event_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_events
    ADD CONSTRAINT hse_events_event_code_key UNIQUE (event_code);


--
-- Name: hse_events hse_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_events
    ADD CONSTRAINT hse_events_pkey PRIMARY KEY (id);


--
-- Name: hse_grid_inspection_records hse_grid_inspection_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_grid_inspection_records
    ADD CONSTRAINT hse_grid_inspection_records_pkey PRIMARY KEY (id);


--
-- Name: hse_import_batch hse_import_batch_batch_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_import_batch
    ADD CONSTRAINT hse_import_batch_batch_no_key UNIQUE (batch_no);


--
-- Name: hse_import_batch hse_import_batch_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_import_batch
    ADD CONSTRAINT hse_import_batch_pkey PRIMARY KEY (id);


--
-- Name: hse_import_mapping_rule hse_import_mapping_rule_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_import_mapping_rule
    ADD CONSTRAINT hse_import_mapping_rule_pkey PRIMARY KEY (id);


--
-- Name: hse_import_pending hse_import_pending_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_import_pending
    ADD CONSTRAINT hse_import_pending_pkey PRIMARY KEY (id);


--
-- Name: hse_inspection_executions hse_inspection_executions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_inspection_executions
    ADD CONSTRAINT hse_inspection_executions_pkey PRIMARY KEY (id);


--
-- Name: hse_inspection_plans hse_inspection_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_inspection_plans
    ADD CONSTRAINT hse_inspection_plans_pkey PRIMARY KEY (id);


--
-- Name: hse_inspection_plans hse_inspection_plans_plan_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_inspection_plans
    ADD CONSTRAINT hse_inspection_plans_plan_code_key UNIQUE (plan_code);


--
-- Name: hse_inspection_tasks hse_inspection_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_inspection_tasks
    ADD CONSTRAINT hse_inspection_tasks_pkey PRIMARY KEY (id);


--
-- Name: hse_inspection_tasks hse_inspection_tasks_task_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_inspection_tasks
    ADD CONSTRAINT hse_inspection_tasks_task_code_key UNIQUE (task_code);


--
-- Name: hse_objectives_attachments hse_objectives_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_objectives_attachments
    ADD CONSTRAINT hse_objectives_attachments_pkey PRIMARY KEY (id);


--
-- Name: hse_operation_unit hse_operation_unit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_operation_unit
    ADD CONSTRAINT hse_operation_unit_pkey PRIMARY KEY (id);


--
-- Name: hse_org_unit hse_org_unit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_org_unit
    ADD CONSTRAINT hse_org_unit_pkey PRIMARY KEY (id);


--
-- Name: hse_position_alias hse_position_alias_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_position_alias
    ADD CONSTRAINT hse_position_alias_pkey PRIMARY KEY (id);


--
-- Name: hse_rectification_evaluation hse_rectification_evaluation_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_rectification_evaluation
    ADD CONSTRAINT hse_rectification_evaluation_pkey PRIMARY KEY (id);


--
-- Name: hse_rectifications hse_rectifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_rectifications
    ADD CONSTRAINT hse_rectifications_pkey PRIMARY KEY (id);


--
-- Name: hse_rectifications hse_rectifications_rect_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_rectifications
    ADD CONSTRAINT hse_rectifications_rect_code_key UNIQUE (rect_code);


--
-- Name: hse_report_templates hse_report_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_report_templates
    ADD CONSTRAINT hse_report_templates_pkey PRIMARY KEY (id);


--
-- Name: hse_reports hse_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_reports
    ADD CONSTRAINT hse_reports_pkey PRIMARY KEY (id);


--
-- Name: hse_responsibility_area hse_responsibility_area_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_responsibility_area
    ADD CONSTRAINT hse_responsibility_area_pkey PRIMARY KEY (id);


--
-- Name: hse_responsibility_assessment hse_responsibility_assessment_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_responsibility_assessment
    ADD CONSTRAINT hse_responsibility_assessment_pkey PRIMARY KEY (id);


--
-- Name: hse_responsibility_chain hse_responsibility_chain_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_responsibility_chain
    ADD CONSTRAINT hse_responsibility_chain_pkey PRIMARY KEY (id);


--
-- Name: hse_responsibility_config hse_responsibility_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_responsibility_config
    ADD CONSTRAINT hse_responsibility_config_pkey PRIMARY KEY (id);


--
-- Name: hse_responsibility hse_responsibility_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_responsibility
    ADD CONSTRAINT hse_responsibility_pkey PRIMARY KEY (id);


--
-- Name: hse_responsibility_unmatched hse_responsibility_unmatched_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_responsibility_unmatched
    ADD CONSTRAINT hse_responsibility_unmatched_pkey PRIMARY KEY (id);


--
-- Name: hse_reviews hse_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_reviews
    ADD CONSTRAINT hse_reviews_pkey PRIMARY KEY (id);


--
-- Name: hse_reviews hse_reviews_review_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_reviews
    ADD CONSTRAINT hse_reviews_review_code_key UNIQUE (review_code);


--
-- Name: hse_risk_factors hse_risk_factors_factor_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_risk_factors
    ADD CONSTRAINT hse_risk_factors_factor_code_key UNIQUE (factor_code);


--
-- Name: hse_risk_factors hse_risk_factors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_risk_factors
    ADD CONSTRAINT hse_risk_factors_pkey PRIMARY KEY (id);


--
-- Name: hse_risk_objects hse_risk_objects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_risk_objects
    ADD CONSTRAINT hse_risk_objects_pkey PRIMARY KEY (id);


--
-- Name: hse_risk_score_config hse_risk_score_config_indicator_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_risk_score_config
    ADD CONSTRAINT hse_risk_score_config_indicator_code_key UNIQUE (indicator_code);


--
-- Name: hse_risk_score_config hse_risk_score_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_risk_score_config
    ADD CONSTRAINT hse_risk_score_config_pkey PRIMARY KEY (id);


--
-- Name: hse_rule_condition hse_rule_condition_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_rule_condition
    ADD CONSTRAINT hse_rule_condition_pkey PRIMARY KEY (id);


--
-- Name: hse_rule_detail hse_rule_detail_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_rule_detail
    ADD CONSTRAINT hse_rule_detail_pkey PRIMARY KEY (id);


--
-- Name: hse_safety_budget hse_safety_budget_budget_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_safety_budget
    ADD CONSTRAINT hse_safety_budget_budget_code_key UNIQUE (budget_code);


--
-- Name: hse_safety_budget hse_safety_budget_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_safety_budget
    ADD CONSTRAINT hse_safety_budget_pkey PRIMARY KEY (id);


--
-- Name: hse_safety_committee_activity hse_safety_committee_activity_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_safety_committee_activity
    ADD CONSTRAINT hse_safety_committee_activity_pkey PRIMARY KEY (id);


--
-- Name: hse_safety_committee hse_safety_committee_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_safety_committee
    ADD CONSTRAINT hse_safety_committee_pkey PRIMARY KEY (id);


--
-- Name: hse_safety_culture_monthly hse_safety_culture_monthly_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_safety_culture_monthly
    ADD CONSTRAINT hse_safety_culture_monthly_pkey PRIMARY KEY (id);


--
-- Name: hse_sanwei_score_monthly hse_sanwei_score_monthly_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_sanwei_score_monthly
    ADD CONSTRAINT hse_sanwei_score_monthly_pkey PRIMARY KEY (id);


--
-- Name: hse_sanwei_score_monthly hse_sanwei_score_monthly_year_month_employee_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_sanwei_score_monthly
    ADD CONSTRAINT hse_sanwei_score_monthly_year_month_employee_id_key UNIQUE (year_month, employee_id);


--
-- Name: hse_statistics_daily hse_statistics_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_statistics_daily
    ADD CONSTRAINT hse_statistics_daily_pkey PRIMARY KEY (id);


--
-- Name: hse_statistics_daily hse_statistics_daily_stat_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_statistics_daily
    ADD CONSTRAINT hse_statistics_daily_stat_date_key UNIQUE (stat_date);


--
-- Name: hse_statistics_dept hse_statistics_dept_department_id_stat_date_stat_period_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_statistics_dept
    ADD CONSTRAINT hse_statistics_dept_department_id_stat_date_stat_period_key UNIQUE (department_id, stat_date, stat_period);


--
-- Name: hse_statistics_dept hse_statistics_dept_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_statistics_dept
    ADD CONSTRAINT hse_statistics_dept_pkey PRIMARY KEY (id);


--
-- Name: hse_statistics_monthly hse_statistics_monthly_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_statistics_monthly
    ADD CONSTRAINT hse_statistics_monthly_pkey PRIMARY KEY (id);


--
-- Name: hse_statistics_monthly hse_statistics_monthly_stat_month_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_statistics_monthly
    ADD CONSTRAINT hse_statistics_monthly_stat_month_key UNIQUE (stat_month);


--
-- Name: hse_statistics_person hse_statistics_person_person_id_stat_date_stat_period_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_statistics_person
    ADD CONSTRAINT hse_statistics_person_person_id_stat_date_stat_period_key UNIQUE (person_id, stat_date, stat_period);


--
-- Name: hse_statistics_person hse_statistics_person_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_statistics_person
    ADD CONSTRAINT hse_statistics_person_pkey PRIMARY KEY (id);


--
-- Name: hse_statistics_yearly hse_statistics_yearly_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_statistics_yearly
    ADD CONSTRAINT hse_statistics_yearly_pkey PRIMARY KEY (id);


--
-- Name: hse_statistics_yearly hse_statistics_yearly_stat_year_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_statistics_yearly
    ADD CONSTRAINT hse_statistics_yearly_stat_year_key UNIQUE (stat_year);


--
-- Name: hse_target_contract_indicators hse_target_contract_indicators_contract_id_indicator_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_target_contract_indicators
    ADD CONSTRAINT hse_target_contract_indicators_contract_id_indicator_key_key UNIQUE (contract_id, indicator_key);


--
-- Name: hse_target_contract_indicators hse_target_contract_indicators_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_target_contract_indicators
    ADD CONSTRAINT hse_target_contract_indicators_pkey PRIMARY KEY (id);


--
-- Name: hse_target_contracts hse_target_contracts_contract_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_target_contracts
    ADD CONSTRAINT hse_target_contracts_contract_no_key UNIQUE (contract_no);


--
-- Name: hse_target_contracts hse_target_contracts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_target_contracts
    ADD CONSTRAINT hse_target_contracts_pkey PRIMARY KEY (id);


--
-- Name: hse_task_reminders hse_task_reminders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_task_reminders
    ADD CONSTRAINT hse_task_reminders_pkey PRIMARY KEY (id);


--
-- Name: hse_tasks hse_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_tasks
    ADD CONSTRAINT hse_tasks_pkey PRIMARY KEY (id);


--
-- Name: hse_tasks hse_tasks_task_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_tasks
    ADD CONSTRAINT hse_tasks_task_code_key UNIQUE (task_code);


--
-- Name: hse_todo_sources hse_todo_sources_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_todo_sources
    ADD CONSTRAINT hse_todo_sources_pkey PRIMARY KEY (source_code);


--
-- Name: hse_training_ledger_monthly hse_training_ledger_monthly_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_training_ledger_monthly
    ADD CONSTRAINT hse_training_ledger_monthly_pkey PRIMARY KEY (id);


--
-- Name: hse_training_ledger_monthly hse_training_ledger_monthly_trainer_id_month_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_training_ledger_monthly
    ADD CONSTRAINT hse_training_ledger_monthly_trainer_id_month_key UNIQUE (trainer_id, month);


--
-- Name: hse_untrained_log hse_untrained_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_untrained_log
    ADD CONSTRAINT hse_untrained_log_pkey PRIMARY KEY (id);


--
-- Name: hse_untrained_log hse_untrained_log_trainer_id_month_name_status_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_untrained_log
    ADD CONSTRAINT hse_untrained_log_trainer_id_month_name_status_key UNIQUE (trainer_id, month, name, status);


--
-- Name: hse_warning_record hse_warning_record_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_warning_record
    ADD CONSTRAINT hse_warning_record_pkey PRIMARY KEY (id);


--
-- Name: hse_warning_record hse_warning_record_warning_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_warning_record
    ADD CONSTRAINT hse_warning_record_warning_code_key UNIQUE (warning_code);


--
-- Name: hse_warning_rule hse_warning_rule_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_warning_rule
    ADD CONSTRAINT hse_warning_rule_pkey PRIMARY KEY (id);


--
-- Name: hse_warning_rule hse_warning_rule_rule_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_warning_rule
    ADD CONSTRAINT hse_warning_rule_rule_code_key UNIQUE (rule_code);


--
-- Name: hse_warning_rule_version hse_warning_rule_version_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_warning_rule_version
    ADD CONSTRAINT hse_warning_rule_version_pkey PRIMARY KEY (id);


--
-- Name: hse_warning_scheduler hse_warning_scheduler_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_warning_scheduler
    ADD CONSTRAINT hse_warning_scheduler_pkey PRIMARY KEY (id);


--
-- Name: hse_warning_task hse_warning_task_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_warning_task
    ADD CONSTRAINT hse_warning_task_pkey PRIMARY KEY (id);


--
-- Name: hse_warning_task hse_warning_task_task_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_warning_task
    ADD CONSTRAINT hse_warning_task_task_code_key UNIQUE (task_code);


--
-- Name: import_batch import_batch_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.import_batch
    ADD CONSTRAINT import_batch_pkey PRIMARY KEY (id);


--
-- Name: import_error_log import_error_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.import_error_log
    ADD CONSTRAINT import_error_log_pkey PRIMARY KEY (id);


--
-- Name: import_logs import_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.import_logs
    ADD CONSTRAINT import_logs_pkey PRIMARY KEY (id);


--
-- Name: inspection_checklist_item inspection_checklist_item_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inspection_checklist_item
    ADD CONSTRAINT inspection_checklist_item_pkey PRIMARY KEY (id);


--
-- Name: inspection_checklist_template inspection_checklist_template_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inspection_checklist_template
    ADD CONSTRAINT inspection_checklist_template_pkey PRIMARY KEY (id);


--
-- Name: inspection_plan inspection_plan_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inspection_plan
    ADD CONSTRAINT inspection_plan_pkey PRIMARY KEY (id);


--
-- Name: inspection_record inspection_record_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inspection_record
    ADD CONSTRAINT inspection_record_pkey PRIMARY KEY (id);


--
-- Name: inspection_task inspection_task_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inspection_task
    ADD CONSTRAINT inspection_task_pkey PRIMARY KEY (id);


--
-- Name: insurance_history insurance_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.insurance_history
    ADD CONSTRAINT insurance_history_pkey PRIMARY KEY (id);


--
-- Name: legacy_migration_batches legacy_migration_batches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legacy_migration_batches
    ADD CONSTRAINT legacy_migration_batches_pkey PRIMARY KEY (batch_id);


--
-- Name: legacy_migration_failures legacy_migration_failures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legacy_migration_failures
    ADD CONSTRAINT legacy_migration_failures_pkey PRIMARY KEY (id);


--
-- Name: legacy_migration_records legacy_migration_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legacy_migration_records
    ADD CONSTRAINT legacy_migration_records_pkey PRIMARY KEY (id);


--
-- Name: license_demerit_records license_demerit_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.license_demerit_records
    ADD CONSTRAINT license_demerit_records_pkey PRIMARY KEY (id);


--
-- Name: login_attempts login_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.login_attempts
    ADD CONSTRAINT login_attempts_pkey PRIMARY KEY (id);


--
-- Name: meeting_records meeting_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.meeting_records
    ADD CONSTRAINT meeting_records_pkey PRIMARY KEY (id);


--
-- Name: menus menus_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.menus
    ADD CONSTRAINT menus_pkey PRIMARY KEY (id);


--
-- Name: migration_010_created_objects migration_010_created_objects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.migration_010_created_objects
    ADD CONSTRAINT migration_010_created_objects_pkey PRIMARY KEY (object_type, object_name);


--
-- Name: migration_backup_registry migration_backup_registry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.migration_backup_registry
    ADD CONSTRAINT migration_backup_registry_pkey PRIMARY KEY (id);


--
-- Name: migration_baseline migration_baseline_migration_name_table_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.migration_baseline
    ADD CONSTRAINT migration_baseline_migration_name_table_name_key UNIQUE (migration_name, table_name);


--
-- Name: migration_baseline migration_baseline_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.migration_baseline
    ADD CONSTRAINT migration_baseline_pkey PRIMARY KEY (id);


--
-- Name: mobile_dispatch_tasks mobile_dispatch_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mobile_dispatch_tasks
    ADD CONSTRAINT mobile_dispatch_tasks_pkey PRIMARY KEY (id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: over_age_personnel over_age_personnel_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.over_age_personnel
    ADD CONSTRAINT over_age_personnel_pkey PRIMARY KEY (id);


--
-- Name: personnel_assessment_summary personnel_assessment_summary_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personnel_assessment_summary
    ADD CONSTRAINT personnel_assessment_summary_pkey PRIMARY KEY (id);


--
-- Name: personnel_assessment_summary personnel_assessment_summary_summary_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personnel_assessment_summary
    ADD CONSTRAINT personnel_assessment_summary_summary_no_key UNIQUE (summary_no);


--
-- Name: personnel_insurance personnel_insurance_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personnel_insurance
    ADD CONSTRAINT personnel_insurance_pkey PRIMARY KEY (id);


--
-- Name: personnel personnel_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.personnel
    ADD CONSTRAINT personnel_pkey PRIMARY KEY (id);


--
-- Name: pg_sync_outbox pg_sync_outbox_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pg_sync_outbox
    ADD CONSTRAINT pg_sync_outbox_pkey PRIMARY KEY (id);


--
-- Name: position position_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."position"
    ADD CONSTRAINT position_pkey PRIMARY KEY (id);


--
-- Name: position position_position_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."position"
    ADD CONSTRAINT position_position_code_key UNIQUE (position_code);


--
-- Name: position_safety_profile position_safety_profile_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.position_safety_profile
    ADD CONSTRAINT position_safety_profile_pkey PRIMARY KEY (id);


--
-- Name: position_training_requirement position_training_requirement_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.position_training_requirement
    ADD CONSTRAINT position_training_requirement_pkey PRIMARY KEY (id);


--
-- Name: rectification_action rectification_action_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rectification_action
    ADD CONSTRAINT rectification_action_pkey PRIMARY KEY (id);


--
-- Name: rectification_task rectification_task_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rectification_task
    ADD CONSTRAINT rectification_task_pkey PRIMARY KEY (id);


--
-- Name: regulation_attachments regulation_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.regulation_attachments
    ADD CONSTRAINT regulation_attachments_pkey PRIMARY KEY (id);


--
-- Name: regulation_versions regulation_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.regulation_versions
    ADD CONSTRAINT regulation_versions_pkey PRIMARY KEY (id);


--
-- Name: regulations regulations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.regulations
    ADD CONSTRAINT regulations_pkey PRIMARY KEY (id);


--
-- Name: review_record review_record_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.review_record
    ADD CONSTRAINT review_record_pkey PRIMARY KEY (id);


--
-- Name: risk_attachments risk_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_attachments
    ADD CONSTRAINT risk_attachments_pkey PRIMARY KEY (id);


--
-- Name: risk_hazard_links risk_hazard_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_hazard_links
    ADD CONSTRAINT risk_hazard_links_pkey PRIMARY KEY (id);


--
-- Name: risk_level_config risk_level_config_level_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_level_config
    ADD CONSTRAINT risk_level_config_level_code_key UNIQUE (level_code);


--
-- Name: risk_level_config risk_level_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_level_config
    ADD CONSTRAINT risk_level_config_pkey PRIMARY KEY (id);


--
-- Name: risk_level_records risk_level_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_level_records
    ADD CONSTRAINT risk_level_records_pkey PRIMARY KEY (id);


--
-- Name: risk_score_history risk_score_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_score_history
    ADD CONSTRAINT risk_score_history_pkey PRIMARY KEY (id);


--
-- Name: risk_score_records risk_score_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_score_records
    ADD CONSTRAINT risk_score_records_pkey PRIMARY KEY (id);


--
-- Name: risk_sources risk_sources_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_sources
    ADD CONSTRAINT risk_sources_pkey PRIMARY KEY (id);


--
-- Name: risk_versions risk_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.risk_versions
    ADD CONSTRAINT risk_versions_pkey PRIMARY KEY (id);


--
-- Name: role_menu role_menu_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_menu
    ADD CONSTRAINT role_menu_pkey PRIMARY KEY (id);


--
-- Name: role_menu role_menu_role_id_menu_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_menu
    ADD CONSTRAINT role_menu_role_id_menu_id_key UNIQUE (role_id, menu_id);


--
-- Name: roles roles_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_code_key UNIQUE (code);


--
-- Name: roles roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_pkey PRIMARY KEY (id);


--
-- Name: safety_goals safety_goals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.safety_goals
    ADD CONSTRAINT safety_goals_pkey PRIMARY KEY (id);


--
-- Name: safety_responsibility_forms safety_responsibility_forms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.safety_responsibility_forms
    ADD CONSTRAINT safety_responsibility_forms_pkey PRIMARY KEY (id);


--
-- Name: safety_standard_clauses safety_standard_clauses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.safety_standard_clauses
    ADD CONSTRAINT safety_standard_clauses_pkey PRIMARY KEY (id);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);


--
-- Name: standard_evaluation_items standard_evaluation_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.standard_evaluation_items
    ADD CONSTRAINT standard_evaluation_items_pkey PRIMARY KEY (id);


--
-- Name: standard_evaluation_tasks standard_evaluation_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.standard_evaluation_tasks
    ADD CONSTRAINT standard_evaluation_tasks_pkey PRIMARY KEY (id);


--
-- Name: sys_operation_log sys_operation_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sys_operation_log
    ADD CONSTRAINT sys_operation_log_pkey PRIMARY KEY (id);


--
-- Name: token_blacklist token_blacklist_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.token_blacklist
    ADD CONSTRAINT token_blacklist_pkey PRIMARY KEY (id);


--
-- Name: token_blacklist token_blacklist_token_jti_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.token_blacklist
    ADD CONSTRAINT token_blacklist_token_jti_key UNIQUE (token_jti);


--
-- Name: training_activity_records training_activity_records_biz_uuid_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_activity_records
    ADD CONSTRAINT training_activity_records_biz_uuid_key UNIQUE (biz_uuid);


--
-- Name: training_activity_records training_activity_records_client_request_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_activity_records
    ADD CONSTRAINT training_activity_records_client_request_id_key UNIQUE (client_request_id);


--
-- Name: training_activity_records training_activity_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_activity_records
    ADD CONSTRAINT training_activity_records_pkey PRIMARY KEY (id);


--
-- Name: training_activity_records training_activity_records_record_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_activity_records
    ADD CONSTRAINT training_activity_records_record_no_key UNIQUE (record_no);


--
-- Name: training_attachments training_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_attachments
    ADD CONSTRAINT training_attachments_pkey PRIMARY KEY (id);


--
-- Name: training_plans training_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_plans
    ADD CONSTRAINT training_plans_pkey PRIMARY KEY (id);


--
-- Name: training_plans training_plans_plan_no_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_plans
    ADD CONSTRAINT training_plans_plan_no_key UNIQUE (plan_no);


--
-- Name: training_record training_record_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_record
    ADD CONSTRAINT training_record_pkey PRIMARY KEY (id);


--
-- Name: training_records training_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_records
    ADD CONSTRAINT training_records_pkey PRIMARY KEY (id);


--
-- Name: training_requirements training_requirements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_requirements
    ADD CONSTRAINT training_requirements_pkey PRIMARY KEY (id);


--
-- Name: training_roster training_roster_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_roster
    ADD CONSTRAINT training_roster_pkey PRIMARY KEY (id);


--
-- Name: training_versions training_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_versions
    ADD CONSTRAINT training_versions_pkey PRIMARY KEY (id);


--
-- Name: transfer_station_check transfer_station_check_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transfer_station_check
    ADD CONSTRAINT transfer_station_check_pkey PRIMARY KEY (id);


--
-- Name: hse_assessment_event_log uq_assessment_event; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_event_log
    ADD CONSTRAINT uq_assessment_event UNIQUE (event_type, event_key);


--
-- Name: external_record_map uq_external_map_pg_target; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.external_record_map
    ADD CONSTRAINT uq_external_map_pg_target UNIQUE (biz_type, pg_table, pg_id, feishu_app_token, feishu_table_id);


--
-- Name: legacy_migration_failures uq_legacy_migration_failure_batch_line; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legacy_migration_failures
    ADD CONSTRAINT uq_legacy_migration_failure_batch_line UNIQUE (batch_id, line_no);


--
-- Name: legacy_migration_records uq_legacy_migration_source_entity_id; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legacy_migration_records
    ADD CONSTRAINT uq_legacy_migration_source_entity_id UNIQUE (source, entity, legacy_id);


--
-- Name: wechat_user_bindings uq_wx_binding_app_openid; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wechat_user_bindings
    ADD CONSTRAINT uq_wx_binding_app_openid UNIQUE (appid, openid);


--
-- Name: user_role user_role_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_role
    ADD CONSTRAINT user_role_pkey PRIMARY KEY (id);


--
-- Name: user_role user_role_user_id_role_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_role
    ADD CONSTRAINT user_role_user_id_role_id_key UNIQUE (user_id, role_id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: users users_username_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_username_key UNIQUE (username);


--
-- Name: vehicle_check_record vehicle_check_record_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_check_record
    ADD CONSTRAINT vehicle_check_record_pkey PRIMARY KEY (id);


--
-- Name: vehicle_inspection_records vehicle_inspection_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicle_inspection_records
    ADD CONSTRAINT vehicle_inspection_records_pkey PRIMARY KEY (id);


--
-- Name: vehicles vehicles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vehicles
    ADD CONSTRAINT vehicles_pkey PRIMARY KEY (id);


--
-- Name: violation_records violation_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.violation_records
    ADD CONSTRAINT violation_records_pkey PRIMARY KEY (id);


--
-- Name: wechat_user_bindings wechat_user_bindings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wechat_user_bindings
    ADD CONSTRAINT wechat_user_bindings_pkey PRIMARY KEY (id);


--
-- Name: workflow_history workflow_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_history
    ADD CONSTRAINT workflow_history_pkey PRIMARY KEY (id);


--
-- Name: workflow_instances workflow_instances_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_instances
    ADD CONSTRAINT workflow_instances_pkey PRIMARY KEY (id);


--
-- Name: workflow_tasks workflow_tasks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_tasks
    ADD CONSTRAINT workflow_tasks_pkey PRIMARY KEY (id);


--
-- Name: workflows workflows_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflows
    ADD CONSTRAINT workflows_code_key UNIQUE (code);


--
-- Name: workflows workflows_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflows
    ADD CONSTRAINT workflows_pkey PRIMARY KEY (id);


--
-- Name: idx_acc_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_acc_date ON public.accidents USING btree (accident_date);


--
-- Name: idx_acc_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_acc_level ON public.accidents USING btree (level);


--
-- Name: idx_acc_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_acc_month ON public.accidents USING btree (month);


--
-- Name: idx_acc_person; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_acc_person ON public.accidents USING btree (personnel_id);


--
-- Name: idx_acc_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_acc_status ON public.accidents USING btree (status);


--
-- Name: idx_acc_township; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_acc_township ON public.accidents USING btree (township);


--
-- Name: idx_acc_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_acc_type ON public.accidents USING btree (accident_type);


--
-- Name: idx_acc_vehicle; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_acc_vehicle ON public.accidents USING btree (vehicle_id);


--
-- Name: idx_acc_year; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_acc_year ON public.accidents USING btree (year);


--
-- Name: idx_accident_attachments_accident; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_accident_attachments_accident ON public.accident_attachments USING btree (accident_id);


--
-- Name: idx_accident_attachments_latest; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_accident_attachments_latest ON public.accident_attachments USING btree (accident_id, is_latest) WHERE (is_deleted = false);


--
-- Name: idx_accident_investigations_accident; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_accident_investigations_accident ON public.accident_investigations USING btree (accident_id);


--
-- Name: idx_accident_rectifications_accident; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_accident_rectifications_accident ON public.accident_rectifications USING btree (accident_id) WHERE (is_deleted = false);


--
-- Name: idx_accident_versions_accident; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_accident_versions_accident ON public.accident_versions USING btree (accident_id);


--
-- Name: idx_accidents_handler_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_accidents_handler_id ON public.accidents USING btree (handler_id);


--
-- Name: idx_accidents_reporter_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_accidents_reporter_id ON public.accidents USING btree (reporter_id);


--
-- Name: idx_adjustment_current; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_adjustment_current ON public.hse_deduction_adjustment USING btree (deduction_id) WHERE (is_current = true);


--
-- Name: idx_adjustment_deduction; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_adjustment_deduction ON public.hse_deduction_adjustment USING btree (deduction_id);


--
-- Name: idx_adjustment_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_adjustment_target ON public.hse_deduction_adjustment USING btree (target_id);


--
-- Name: idx_adjustment_version; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_adjustment_version ON public.hse_deduction_adjustment USING btree (deduction_id, version_no);


--
-- Name: idx_adjustment_version_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_adjustment_version_unique ON public.hse_deduction_adjustment USING btree (deduction_id, version_no);


--
-- Name: idx_ap_accident; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ap_accident ON public.accident_persons USING btree (accident_id);


--
-- Name: idx_ap_person; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ap_person ON public.accident_persons USING btree (personnel_id);


--
-- Name: idx_assessment_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_assessment_date ON public.assessment_records USING btree (assessment_date);


--
-- Name: idx_assessment_dept; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_assessment_dept ON public.assessment_records USING btree (dept_id);


--
-- Name: idx_assessment_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_assessment_emp ON public.assessment_records USING btree (employee_id);


--
-- Name: idx_assessment_event_claim; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_assessment_event_claim ON public.hse_assessment_event_log USING btree (status, claimed_at);


--
-- Name: idx_assessment_event_cycle; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_assessment_event_cycle ON public.hse_assessment_event_log USING btree (related_cycle_id);


--
-- Name: idx_assessment_event_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_assessment_event_status ON public.hse_assessment_event_log USING btree (status);


--
-- Name: idx_assessment_event_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_assessment_event_time ON public.hse_assessment_event_log USING btree (processed_at);


--
-- Name: idx_assessment_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_assessment_type ON public.assessment_records USING btree (assessment_type);


--
-- Name: idx_attachment_storage_gc_tasks_attachment_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attachment_storage_gc_tasks_attachment_id ON public.attachment_storage_gc_tasks USING btree (attachment_id) WHERE (attachment_id IS NOT NULL);


--
-- Name: idx_attachment_storage_gc_tasks_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attachment_storage_gc_tasks_due ON public.attachment_storage_gc_tasks USING btree (status, next_retry_at, id);


--
-- Name: idx_attachment_storage_gc_tasks_lease; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attachment_storage_gc_tasks_lease ON public.attachment_storage_gc_tasks USING btree (status, locked_at) WHERE ((status)::text = 'processing'::text);


--
-- Name: idx_attachments_biz; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attachments_biz ON public.emergency_attachments USING btree (biz_type, biz_id);


--
-- Name: idx_audit_operator; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_operator ON public.hse_assessment_audit_log USING btree (operator_id);


--
-- Name: idx_audit_record_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_record_created ON public.audit_record USING btree (created_at DESC);


--
-- Name: idx_audit_record_module; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_record_module ON public.audit_record USING btree (module);


--
-- Name: idx_audit_record_record; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_record_record ON public.audit_record USING btree (record_id);


--
-- Name: idx_audit_record_table; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_record_table ON public.audit_record USING btree (table_name);


--
-- Name: idx_audit_record_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_record_user ON public.audit_record USING btree (user_id);


--
-- Name: idx_audit_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_target ON public.hse_assessment_audit_log USING btree (target_type, target_id);


--
-- Name: idx_audit_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_time ON public.hse_assessment_audit_log USING btree (operation_time);


--
-- Name: idx_audit_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_type ON public.hse_assessment_audit_log USING btree (operation_type);


--
-- Name: idx_batch_import_items_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_batch_import_items_hash ON public.hse_batch_import_items USING btree (file_hash);


--
-- Name: idx_batch_import_items_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_batch_import_items_status ON public.hse_batch_import_items USING btree (status);


--
-- Name: idx_batch_import_items_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_batch_import_items_target ON public.hse_batch_import_items USING btree (target_table, target_id);


--
-- Name: idx_batch_import_items_task; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_batch_import_items_task ON public.hse_batch_import_items USING btree (task_id);


--
-- Name: idx_batch_import_tasks_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_batch_import_tasks_created ON public.hse_batch_import_tasks USING btree (created_at DESC);


--
-- Name: idx_batch_import_tasks_creator; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_batch_import_tasks_creator ON public.hse_batch_import_tasks USING btree (created_by);


--
-- Name: idx_batch_import_tasks_department; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_batch_import_tasks_department ON public.hse_batch_import_tasks USING btree (department_id);


--
-- Name: idx_batch_import_tasks_enterprise; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_batch_import_tasks_enterprise ON public.hse_batch_import_tasks USING btree (enterprise_id);


--
-- Name: idx_batch_import_tasks_scope; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_batch_import_tasks_scope ON public.hse_batch_import_tasks USING btree (enterprise_id, department_id, status);


--
-- Name: idx_batch_import_tasks_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_batch_import_tasks_status ON public.hse_batch_import_tasks USING btree (status);


--
-- Name: idx_batch_import_tasks_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_batch_import_tasks_type ON public.hse_batch_import_tasks USING btree (import_type);


--
-- Name: idx_biz_attachments_biz; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_biz_attachments_biz ON public.biz_attachments USING btree (biz_type, biz_id) WHERE ((status)::text = 'bound'::text);


--
-- Name: idx_biz_attachments_orphan_scan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_biz_attachments_orphan_scan ON public.biz_attachments USING btree (status, created_at) WHERE ((status)::text = 'staging'::text);


--
-- Name: idx_biz_attachments_uploader; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_biz_attachments_uploader ON public.biz_attachments USING btree (uploader_user_id, status);


--
-- Name: idx_bonus_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bonus_status ON public.hse_bonus_rule USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_cert_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cert_emp ON public.certificates USING btree (employee_id);


--
-- Name: idx_cert_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cert_status ON public.certificates USING btree (status);


--
-- Name: idx_cert_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cert_type ON public.certificates USING btree (cert_type);


--
-- Name: idx_cert_valid; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cert_valid ON public.certificates USING btree (valid_to);


--
-- Name: idx_chain_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_chain_active ON public.hse_responsibility_chain USING btree (is_active) WHERE (is_deleted = false);


--
-- Name: idx_chain_manager; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_chain_manager ON public.hse_responsibility_chain USING btree (manager_id);


--
-- Name: idx_chain_subordinate; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_chain_subordinate ON public.hse_responsibility_chain USING btree (subordinate_id);


--
-- Name: idx_chain_township; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_chain_township ON public.hse_responsibility_chain USING btree (township);


--
-- Name: idx_chain_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_chain_unique ON public.hse_responsibility_chain USING btree (subordinate_id) WHERE ((is_active = true) AND (is_deleted = false));


--
-- Name: idx_checklist_item_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_checklist_item_category ON public.inspection_checklist_item USING btree (item_category) WHERE ((item_category IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_checklist_item_created_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_checklist_item_created_by ON public.inspection_checklist_item USING btree (created_by) WHERE ((created_by IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_checklist_item_sort_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_checklist_item_sort_order ON public.inspection_checklist_item USING btree (template_id, sort_order) WHERE (is_deleted = false);


--
-- Name: idx_checklist_item_template; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_checklist_item_template ON public.inspection_checklist_item USING btree (template_id) WHERE (is_deleted = false);


--
-- Name: idx_checklist_template_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_checklist_template_active ON public.inspection_checklist_template USING btree (is_active) WHERE ((is_active = true) AND (is_deleted = false));


--
-- Name: idx_checklist_template_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_checklist_template_category ON public.inspection_checklist_template USING btree (template_category) WHERE ((template_category IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_checklist_template_created_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_checklist_template_created_by ON public.inspection_checklist_template USING btree (created_by) WHERE ((created_by IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_condition_rule; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_condition_rule ON public.hse_rule_condition USING btree (rule_id) WHERE (is_deleted = false);


--
-- Name: idx_cycle_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cycle_code ON public.hse_assessment_cycle USING btree (cycle_code);


--
-- Name: idx_cycle_code_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_cycle_code_active ON public.hse_assessment_cycle USING btree (cycle_code) WHERE (is_deleted = false);


--
-- Name: idx_cycle_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cycle_status ON public.hse_assessment_cycle USING btree (status);


--
-- Name: idx_cycle_year_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cycle_year_month ON public.hse_assessment_cycle USING btree (assessment_year, assessment_month);


--
-- Name: idx_deduction_cycle; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_deduction_cycle ON public.hse_assessment_deduction USING btree (cycle_id);


--
-- Name: idx_deduction_metric; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_deduction_metric ON public.hse_assessment_deduction USING btree (metric_id);


--
-- Name: idx_deduction_score; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_deduction_score ON public.hse_assessment_deduction USING btree (score_id);


--
-- Name: idx_deduction_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_deduction_source ON public.hse_assessment_deduction USING btree (source_table, source_id);


--
-- Name: idx_deduction_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_deduction_status ON public.hse_assessment_deduction USING btree (review_status);


--
-- Name: idx_deduction_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_deduction_target ON public.hse_assessment_deduction USING btree (target_id);


--
-- Name: idx_deduction_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_deduction_type ON public.hse_assessment_deduction USING btree (deduction_type);


--
-- Name: idx_department_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_department_level ON public.department USING btree (level) WHERE (is_deleted = false);


--
-- Name: idx_department_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_department_parent ON public.department USING btree (parent_id) WHERE (is_deleted = false);


--
-- Name: idx_department_path; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_department_path ON public.department USING btree (path) WHERE (is_deleted = false);


--
-- Name: idx_department_township; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_department_township ON public.department USING btree (township) WHERE ((township IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_dept_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dept_parent ON public.departments USING btree (parent_id);


--
-- Name: idx_dept_township; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dept_township ON public.departments USING btree (township);


--
-- Name: idx_detail_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_detail_active ON public.hse_rule_detail USING btree (rule_id, is_active) WHERE (is_deleted = false);


--
-- Name: idx_detail_rule; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_detail_rule ON public.hse_rule_detail USING btree (rule_id) WHERE (is_deleted = false);


--
-- Name: idx_doc_category_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_category_parent ON public.document_categories USING btree (parent_id);


--
-- Name: idx_doc_category_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_category_status ON public.document_categories USING btree (status);


--
-- Name: idx_doc_file_analysis; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_file_analysis ON public.document_files USING btree (analysis_status);


--
-- Name: idx_doc_file_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_file_category ON public.document_files USING btree (category_id);


--
-- Name: idx_doc_file_review; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_file_review ON public.document_files USING btree (review_status);


--
-- Name: idx_doc_file_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_file_source ON public.document_files USING btree (source_type, source_id);


--
-- Name: idx_doc_file_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_file_type ON public.document_files USING btree (file_type);


--
-- Name: idx_doc_file_uploaded; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_file_uploaded ON public.document_files USING btree (uploaded_by);


--
-- Name: idx_doc_file_valid_end; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_file_valid_end ON public.document_files USING btree (valid_end_date);


--
-- Name: idx_doc_std_rel_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_std_rel_code ON public.document_standard_relation USING btree (clause_code);


--
-- Name: idx_doc_std_rel_file; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_std_rel_file ON public.document_standard_relation USING btree (file_id);


--
-- Name: idx_doc_tag_rel_file; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_tag_rel_file ON public.document_tag_relation USING btree (file_id);


--
-- Name: idx_doc_tag_rel_tag; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_tag_rel_tag ON public.document_tag_relation USING btree (tag_id);


--
-- Name: idx_doc_tag_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_tag_type ON public.document_tags USING btree (type);


--
-- Name: idx_doc_ver_file; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_ver_file ON public.document_versions USING btree (file_id);


--
-- Name: idx_doc_ver_latest; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_ver_latest ON public.document_versions USING btree (file_id, is_latest) WHERE (is_deleted = false);


--
-- Name: idx_driver_inspection_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_driver_inspection_employee ON public.hse_driver_inspection_records USING btree (employee_id);


--
-- Name: idx_dsr_clause_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dsr_clause_id ON public.document_standard_relation USING btree (clause_id) WHERE (is_deleted = false);


--
-- Name: idx_dsr_match_type_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dsr_match_type_status ON public.document_standard_relation USING btree (match_type, status) WHERE (is_deleted = false);


--
-- Name: idx_dsr_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_dsr_status ON public.document_standard_relation USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_eib_batch_no; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eib_batch_no ON public.employee_import_batch USING btree (batch_no) WHERE (is_deleted = false);


--
-- Name: idx_eib_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eib_created ON public.employee_import_batch USING btree (created_at) WHERE (is_deleted = false);


--
-- Name: idx_eib_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eib_status ON public.employee_import_batch USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_eimr_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eimr_source ON public.employee_import_mapping_rule USING btree (source_value) WHERE (is_deleted = false);


--
-- Name: idx_eimr_source_ver; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eimr_source_ver ON public.employee_import_mapping_rule USING btree (source_value, rule_version) WHERE (is_deleted = false);


--
-- Name: idx_eimr_target_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eimr_target_type ON public.employee_import_mapping_rule USING btree (target_type) WHERE (is_deleted = false);


--
-- Name: idx_eimr_version; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eimr_version ON public.employee_import_mapping_rule USING btree (rule_version) WHERE (is_deleted = false);


--
-- Name: idx_eip_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eip_batch ON public.employee_import_pending USING btree (batch_id) WHERE (is_deleted = false);


--
-- Name: idx_eip_batch_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eip_batch_status ON public.employee_import_pending USING btree (batch_id, status) WHERE (is_deleted = false);


--
-- Name: idx_eip_issue; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eip_issue ON public.employee_import_pending USING btree (issue_type) WHERE (is_deleted = false);


--
-- Name: idx_eip_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eip_status ON public.employee_import_pending USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_eir_source_activity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eir_source_activity ON public.employee_induction_records USING btree (source_activity_id);


--
-- Name: idx_eir_town; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eir_town ON public.employee_induction_records USING btree (town);


--
-- Name: idx_emergency_plans_deleted; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emergency_plans_deleted ON public.emergency_plans USING btree (is_deleted);


--
-- Name: idx_emergency_plans_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emergency_plans_level ON public.emergency_plans USING btree (level);


--
-- Name: idx_emergency_plans_resp_person_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emergency_plans_resp_person_id ON public.emergency_plans USING btree (responsible_person_id);


--
-- Name: idx_emergency_plans_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emergency_plans_status ON public.emergency_plans USING btree (status);


--
-- Name: idx_emergency_plans_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emergency_plans_type ON public.emergency_plans USING btree (type);


--
-- Name: idx_emergency_supplies_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emergency_supplies_category ON public.emergency_supplies USING btree (category);


--
-- Name: idx_emergency_supplies_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emergency_supplies_status ON public.emergency_supplies USING btree (status);


--
-- Name: idx_emp_assign_current; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_assign_current ON public.employee_assignment USING btree (employee_id, is_current) WHERE (is_deleted = false);


--
-- Name: idx_emp_assign_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_assign_employee ON public.employee_assignment USING btree (employee_id) WHERE (is_deleted = false);


--
-- Name: idx_emp_assign_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_assign_org ON public.employee_assignment USING btree (org_unit_id, is_current) WHERE (is_deleted = false);


--
-- Name: idx_emp_assign_position; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_assign_position ON public.employee_assignment USING btree (position_id, is_current) WHERE (is_deleted = false);


--
-- Name: idx_emp_assign_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_assign_status ON public.employee_assignment USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_emp_assign_supervisor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_assign_supervisor ON public.employee_assignment USING btree (supervisor_id) WHERE ((is_deleted = false) AND (supervisor_id IS NOT NULL));


--
-- Name: idx_emp_assign_unit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_assign_unit ON public.employee_assignment USING btree (operation_unit_id, is_current) WHERE ((is_deleted = false) AND (operation_unit_id IS NOT NULL));


--
-- Name: idx_emp_cert_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_cert_category ON public.employee_certificate USING btree (cert_category) WHERE (is_deleted = false);


--
-- Name: idx_emp_cert_created_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_cert_created_by ON public.employee_certificate USING btree (created_by) WHERE ((created_by IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_emp_cert_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_cert_employee ON public.employee_certificate USING btree (employee_id) WHERE (is_deleted = false);


--
-- Name: idx_emp_cert_expire; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_cert_expire ON public.employee_certificate USING btree (expire_date) WHERE ((expire_date IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_emp_cert_special; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_cert_special ON public.employee_certificate USING btree (is_special_operation) WHERE ((is_special_operation = true) AND (is_deleted = false));


--
-- Name: idx_emp_cert_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_cert_status ON public.employee_certificate USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_emp_cert_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_cert_type ON public.employee_certificate USING btree (cert_type) WHERE ((cert_type IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_emp_history_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_history_date ON public.employee_history USING btree (event_date) WHERE (is_deleted = false);


--
-- Name: idx_emp_history_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_history_employee ON public.employee_history USING btree (employee_id) WHERE (is_deleted = false);


--
-- Name: idx_emp_history_operator; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_history_operator ON public.employee_history USING btree (operator_id) WHERE (is_deleted = false);


--
-- Name: idx_emp_history_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_history_type ON public.employee_history USING btree (event_type) WHERE (is_deleted = false);


--
-- Name: idx_emp_org_current; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_org_current ON public.hse_employee_org USING btree (employee_id, is_current) WHERE ((is_current = true) AND (is_deleted = false));


--
-- Name: idx_emp_org_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_org_employee ON public.hse_employee_org USING btree (employee_id) WHERE (is_deleted = false);


--
-- Name: idx_emp_org_enterprise; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_org_enterprise ON public.hse_employee_org USING btree (enterprise_id) WHERE ((enterprise_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_emp_org_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_org_project ON public.hse_employee_org USING btree (project_id) WHERE ((project_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_emp_org_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_org_status ON public.hse_employee_org USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_emp_org_team; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_org_team ON public.hse_employee_org USING btree (team_id) WHERE ((team_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_emp_safety_accident; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_safety_accident ON public.employee_safety_profile USING btree (accident_count) WHERE ((accident_count > 0) AND (is_deleted = false));


--
-- Name: idx_emp_safety_assessment; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_safety_assessment ON public.employee_safety_profile USING btree (last_assessment_date) WHERE ((last_assessment_date IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_emp_safety_created_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_safety_created_by ON public.employee_safety_profile USING btree (created_by) WHERE ((created_by IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_emp_safety_health; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_safety_health ON public.employee_safety_profile USING btree (health_status) WHERE ((health_status IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_emp_safety_next_exam; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_safety_next_exam ON public.employee_safety_profile USING btree (next_health_exam_date) WHERE ((next_health_exam_date IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_emp_safety_qualification; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_safety_qualification ON public.employee_safety_profile USING btree (safety_qualification) WHERE ((safety_qualification IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_emp_safety_risk_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_safety_risk_level ON public.employee_safety_profile USING btree (risk_level) WHERE (is_deleted = false);


--
-- Name: idx_emp_safety_risk_score; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_safety_risk_score ON public.employee_safety_profile USING btree (risk_score DESC NULLS LAST) WHERE (is_deleted = false);


--
-- Name: idx_emp_safety_violation; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emp_safety_violation ON public.employee_safety_profile USING btree (violation_count) WHERE ((violation_count > 0) AND (is_deleted = false));


--
-- Name: idx_employee_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employee_category ON public.employee USING btree (person_category) WHERE ((person_category IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_employee_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employee_name ON public.employee USING btree (name) WHERE (is_deleted = false);


--
-- Name: idx_employee_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_employee_type ON public.employee USING btree (person_type) WHERE ((person_type IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_epmr_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_epmr_source ON public.employee_position_mapping_rule USING btree (source_position) WHERE (is_deleted = false);


--
-- Name: idx_epmr_source_ver; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_epmr_source_ver ON public.employee_position_mapping_rule USING btree (source_position, rule_version) WHERE (is_deleted = false);


--
-- Name: idx_epmr_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_epmr_target ON public.employee_position_mapping_rule USING btree (target_position_id) WHERE (is_deleted = false);


--
-- Name: idx_epmr_version; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_epmr_version ON public.employee_position_mapping_rule USING btree (rule_version) WHERE (is_deleted = false);


--
-- Name: idx_eval_item_ai_verdict; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eval_item_ai_verdict ON public.standard_evaluation_items USING btree (ai_verdict) WHERE (is_deleted = false);


--
-- Name: idx_eval_item_clause; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eval_item_clause ON public.standard_evaluation_items USING btree (clause_id) WHERE (is_deleted = false);


--
-- Name: idx_eval_item_compliance; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eval_item_compliance ON public.standard_evaluation_items USING btree (compliance_status) WHERE (is_deleted = false);


--
-- Name: idx_eval_item_round; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eval_item_round ON public.standard_evaluation_items USING btree (evaluation_round);


--
-- Name: idx_eval_item_task; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eval_item_task ON public.standard_evaluation_items USING btree (task_id) WHERE (is_deleted = false);


--
-- Name: idx_eval_item_task_ai_verdict; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eval_item_task_ai_verdict ON public.standard_evaluation_items USING btree (task_id, ai_verdict) WHERE (is_deleted = false);


--
-- Name: idx_eval_task_ai_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eval_task_ai_status ON public.standard_evaluation_tasks USING btree (ai_status) WHERE (is_deleted = false);


--
-- Name: idx_eval_task_created_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eval_task_created_by ON public.standard_evaluation_tasks USING btree (created_by) WHERE (is_deleted = false);


--
-- Name: idx_eval_task_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eval_task_period ON public.standard_evaluation_tasks USING btree (evaluation_period) WHERE (is_deleted = false);


--
-- Name: idx_eval_task_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_eval_task_status ON public.standard_evaluation_tasks USING btree (task_status) WHERE (is_deleted = false);


--
-- Name: idx_events_happen; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_events_happen ON public.emergency_events USING btree (happen_time);


--
-- Name: idx_events_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_events_status ON public.emergency_events USING btree (status);


--
-- Name: idx_events_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_events_type ON public.emergency_events USING btree (event_type);


--
-- Name: idx_external_record_map_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_external_record_map_batch ON public.external_record_map USING btree (migration_batch_id);


--
-- Name: idx_external_record_map_pg; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_external_record_map_pg ON public.external_record_map USING btree (pg_table, pg_id);


--
-- Name: idx_file_records_data_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_file_records_data_period ON public.file_records USING btree (data_period);


--
-- Name: idx_file_records_file_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_file_records_file_hash ON public.file_records USING btree (file_hash);


--
-- Name: idx_file_records_import_job_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_file_records_import_job_id ON public.file_records USING btree (import_job_id);


--
-- Name: idx_file_records_module_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_file_records_module_type ON public.file_records USING btree (module_type);


--
-- Name: idx_file_records_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_file_records_status ON public.file_records USING btree (status);


--
-- Name: idx_fmc_is_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_fmc_is_active ON public.field_mapping_config USING btree (is_active);


--
-- Name: idx_fmc_module_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_fmc_module_type ON public.field_mapping_config USING btree (module_type);


--
-- Name: idx_gir_grid_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_gir_grid_id ON public.grid_inspection_records USING btree (grid_id);


--
-- Name: idx_gir_submitter; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_gir_submitter ON public.grid_inspection_records USING btree (submitter_employee_id);


--
-- Name: idx_gir_town; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_gir_town ON public.grid_inspection_records USING btree (town);


--
-- Name: idx_grid_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_grid_level ON public.grid_areas USING btree (grid_level);


--
-- Name: idx_grid_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_grid_name ON public.grid_areas USING btree (name);


--
-- Name: idx_grid_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_grid_status ON public.grid_areas USING btree (status);


--
-- Name: idx_grid_township; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_grid_township ON public.grid_areas USING btree (township);


--
-- Name: idx_haz_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_haz_date ON public.hazards USING btree (hazard_date);


--
-- Name: idx_haz_deadline; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_haz_deadline ON public.hazards USING btree (deadline);


--
-- Name: idx_haz_deleted; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_haz_deleted ON public.hazards USING btree (is_deleted);


--
-- Name: idx_haz_fixdate; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_haz_fixdate ON public.hazards USING btree (fix_date);


--
-- Name: idx_haz_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_haz_level ON public.hazards USING btree (level);


--
-- Name: idx_haz_no; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_haz_no ON public.hazards USING btree (no);


--
-- Name: idx_haz_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_haz_status ON public.hazards USING btree (status);


--
-- Name: idx_haz_township; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_haz_township ON public.hazards USING btree (township);


--
-- Name: idx_hazard_attachments_hazard; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_attachments_hazard ON public.hazard_attachments USING btree (hazard_id);


--
-- Name: idx_hazard_record_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_record_category ON public.hazard_record USING btree (hazard_category) WHERE (is_deleted = false);


--
-- Name: idx_hazard_record_closed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_record_closed ON public.hazard_record USING btree (is_closed) WHERE ((is_closed = false) AND (is_deleted = false));


--
-- Name: idx_hazard_record_confirmed_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_record_confirmed_by ON public.hazard_record USING btree (confirmed_by) WHERE ((confirmed_by IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_hazard_record_deadline; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_record_deadline ON public.hazard_record USING btree (deadline_date) WHERE ((deadline_date IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_hazard_record_department; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_record_department ON public.hazard_record USING btree (department_id) WHERE ((department_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_hazard_record_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_record_employee ON public.hazard_record USING btree (employee_id) WHERE (is_deleted = false);


--
-- Name: idx_hazard_record_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_record_level ON public.hazard_record USING btree (hazard_level) WHERE (is_deleted = false);


--
-- Name: idx_hazard_record_position; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_record_position ON public.hazard_record USING btree (position_id) WHERE ((position_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_hazard_record_record; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_record_record ON public.hazard_record USING btree (record_id) WHERE ((record_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_hazard_record_responsible; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_record_responsible ON public.hazard_record USING btree (responsible_id) WHERE (is_deleted = false);


--
-- Name: idx_hazard_record_review_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_record_review_status ON public.hazard_record USING btree (review_status) WHERE ((review_status IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_hazard_record_source_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_record_source_id ON public.hazard_record USING btree (source_id) WHERE ((source_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_hazard_record_source_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_record_source_type ON public.hazard_record USING btree (source_type) WHERE ((source_type IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_hazard_record_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_record_status ON public.hazard_record USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_hazard_record_task; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_record_task ON public.hazard_record USING btree (task_id) WHERE (is_deleted = false);


--
-- Name: idx_hazard_versions_hazard; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazard_versions_hazard ON public.hazard_versions USING btree (hazard_id);


--
-- Name: idx_hazards_assignee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazards_assignee ON public.hazards USING btree (assigned_to_employee_id);


--
-- Name: idx_hazards_checker_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazards_checker_id ON public.hazards USING btree (checker_id);


--
-- Name: idx_hazards_fixer_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazards_fixer_id ON public.hazards USING btree (fixer_id);


--
-- Name: idx_hazards_grid_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazards_grid_id ON public.hazards USING btree (grid_id);


--
-- Name: idx_hazards_hazard_record_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazards_hazard_record_id ON public.hazards USING btree (hazard_record_id) WHERE ((hazard_record_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_hazards_hazard_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazards_hazard_type ON public.hazards USING btree (hazard_type);


--
-- Name: idx_hazards_inspection_record_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazards_inspection_record_id ON public.hazards USING btree (inspection_record_id) WHERE ((inspection_record_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_hazards_responsible_dept_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazards_responsible_dept_id ON public.hazards USING btree (responsible_dept_id) WHERE (is_deleted = false);


--
-- Name: idx_hazards_responsible_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazards_responsible_id ON public.hazards USING btree (responsible_id);


--
-- Name: idx_hazards_risk_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazards_risk_level ON public.hazards USING btree (risk_level);


--
-- Name: idx_hazards_submitter; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazards_submitter ON public.hazards USING btree (submitter_employee_id);


--
-- Name: idx_hazards_township; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hazards_township ON public.hazards USING btree (township);


--
-- Name: idx_hse_control_measures_factor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_control_measures_factor ON public.hse_control_measures USING btree (risk_factor_id);


--
-- Name: idx_hse_control_measures_plan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_control_measures_plan ON public.hse_control_measures USING btree (inspection_plan_id);


--
-- Name: idx_hse_emp_rel_current; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_emp_rel_current ON public.hse_employee_relation USING btree (employee_id, is_current) WHERE ((is_deleted = false) AND (is_current = true));


--
-- Name: idx_hse_emp_rel_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_emp_rel_employee ON public.hse_employee_relation USING btree (employee_id) WHERE (is_deleted = false);


--
-- Name: idx_hse_emp_rel_op; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_emp_rel_op ON public.hse_employee_relation USING btree (operation_unit_id) WHERE (is_deleted = false);


--
-- Name: idx_hse_emp_rel_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_emp_rel_org ON public.hse_employee_relation USING btree (org_unit_id) WHERE (is_deleted = false);


--
-- Name: idx_hse_emp_rel_org_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_emp_rel_org_status ON public.hse_employee_relation USING btree (org_unit_id, status) WHERE (is_deleted = false);


--
-- Name: idx_hse_emp_rel_position; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_emp_rel_position ON public.hse_employee_relation USING btree (position_id) WHERE (is_deleted = false);


--
-- Name: idx_hse_emp_rel_supervisor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_emp_rel_supervisor ON public.hse_employee_relation USING btree (supervisor_id) WHERE (is_deleted = false);


--
-- Name: idx_hse_event_links_from; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_event_links_from ON public.hse_event_links USING btree (from_event_id);


--
-- Name: idx_hse_event_links_to; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_event_links_to ON public.hse_event_links USING btree (to_event_id);


--
-- Name: idx_hse_event_timeline_event; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_event_timeline_event ON public.hse_event_timeline USING btree (event_id);


--
-- Name: idx_hse_events_dept; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_events_dept ON public.hse_events USING btree (department_id);


--
-- Name: idx_hse_events_occurred; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_events_occurred ON public.hse_events USING btree (occurred_at);


--
-- Name: idx_hse_events_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_events_parent ON public.hse_events USING btree (parent_event_id) WHERE (parent_event_id IS NOT NULL);


--
-- Name: idx_hse_events_person; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_events_person ON public.hse_events USING btree (personnel_id);


--
-- Name: idx_hse_events_severity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_events_severity ON public.hse_events USING btree (severity);


--
-- Name: idx_hse_events_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_events_status ON public.hse_events USING btree (status);


--
-- Name: idx_hse_events_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_events_type ON public.hse_events USING btree (event_type);


--
-- Name: idx_hse_events_vehicle; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_events_vehicle ON public.hse_events USING btree (vehicle_id);


--
-- Name: idx_hse_help_menu_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_help_menu_code ON public.hse_business_help USING btree (menu_code) WHERE (is_deleted = false);


--
-- Name: idx_hse_help_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_help_status ON public.hse_business_help USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_hse_import_batch_no; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_import_batch_no ON public.hse_import_batch USING btree (batch_no);


--
-- Name: idx_hse_import_batch_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_import_batch_status ON public.hse_import_batch USING btree (status);


--
-- Name: idx_hse_import_batch_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_import_batch_type ON public.hse_import_batch USING btree (import_type);


--
-- Name: idx_hse_import_mapping_raw; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_import_mapping_raw ON public.hse_import_mapping_rule USING btree (raw_value);


--
-- Name: idx_hse_import_mapping_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_import_mapping_type ON public.hse_import_mapping_rule USING btree (mapping_type);


--
-- Name: idx_hse_import_mapping_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_hse_import_mapping_unique ON public.hse_import_mapping_rule USING btree (mapping_type, raw_value) WHERE (NOT is_deleted);


--
-- Name: idx_hse_import_pending_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_import_pending_batch ON public.hse_import_pending USING btree (batch_no);


--
-- Name: idx_hse_import_pending_exception; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_import_pending_exception ON public.hse_import_pending USING btree (has_exception);


--
-- Name: idx_hse_import_pending_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_import_pending_name ON public.hse_import_pending USING btree (name);


--
-- Name: idx_hse_import_pending_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_import_pending_status ON public.hse_import_pending USING btree (status);


--
-- Name: idx_hse_inspection_executions_task; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_inspection_executions_task ON public.hse_inspection_executions USING btree (task_id);


--
-- Name: idx_hse_inspection_plans_dept; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_inspection_plans_dept ON public.hse_inspection_plans USING btree (department_id);


--
-- Name: idx_hse_inspection_plans_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_inspection_plans_source ON public.hse_inspection_plans USING btree (risk_source_id);


--
-- Name: idx_hse_inspection_plans_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_inspection_plans_status ON public.hse_inspection_plans USING btree (status);


--
-- Name: idx_hse_inspection_tasks_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_inspection_tasks_date ON public.hse_inspection_tasks USING btree (scheduled_date);


--
-- Name: idx_hse_inspection_tasks_dept; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_inspection_tasks_dept ON public.hse_inspection_tasks USING btree (department_id);


--
-- Name: idx_hse_inspection_tasks_executor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_inspection_tasks_executor ON public.hse_inspection_tasks USING btree (executor_id);


--
-- Name: idx_hse_inspection_tasks_plan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_inspection_tasks_plan ON public.hse_inspection_tasks USING btree (plan_id);


--
-- Name: idx_hse_inspection_tasks_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_inspection_tasks_status ON public.hse_inspection_tasks USING btree (status);


--
-- Name: idx_hse_op_unit_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_op_unit_org ON public.hse_operation_unit USING btree (org_unit_id) WHERE (is_deleted = false);


--
-- Name: idx_hse_op_unit_org_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_op_unit_org_type ON public.hse_operation_unit USING btree (org_unit_id, unit_type) WHERE (is_deleted = false);


--
-- Name: idx_hse_op_unit_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_op_unit_status ON public.hse_operation_unit USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_hse_op_unit_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_op_unit_type ON public.hse_operation_unit USING btree (unit_type) WHERE (is_deleted = false);


--
-- Name: idx_hse_org_unit_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_org_unit_parent ON public.hse_org_unit USING btree (parent_id) WHERE (is_deleted = false);


--
-- Name: idx_hse_org_unit_path; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_org_unit_path ON public.hse_org_unit USING btree (org_path) WHERE (is_deleted = false);


--
-- Name: idx_hse_org_unit_sort; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_org_unit_sort ON public.hse_org_unit USING btree (sort_order) WHERE (is_deleted = false);


--
-- Name: idx_hse_org_unit_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_org_unit_status ON public.hse_org_unit USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_hse_org_unit_tree; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_org_unit_tree ON public.hse_org_unit USING btree (parent_id, org_type, sort_order) WHERE (is_deleted = false);


--
-- Name: idx_hse_org_unit_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_org_unit_type ON public.hse_org_unit USING btree (org_type) WHERE (is_deleted = false);


--
-- Name: idx_hse_pos_alias_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_pos_alias_name ON public.hse_position_alias USING btree (alias_name) WHERE (is_deleted = false);


--
-- Name: idx_hse_pos_alias_position; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_pos_alias_position ON public.hse_position_alias USING btree (position_id) WHERE (is_deleted = false);


--
-- Name: idx_hse_rectifications_hazard; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_rectifications_hazard ON public.hse_rectifications USING btree (hazard_id);


--
-- Name: idx_hse_rectifications_plan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_rectifications_plan ON public.hse_rectifications USING btree (inspection_plan_id);


--
-- Name: idx_hse_rectifications_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_rectifications_status ON public.hse_rectifications USING btree (status);


--
-- Name: idx_hse_report_templates_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_report_templates_status ON public.hse_report_templates USING btree (status);


--
-- Name: idx_hse_report_templates_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_report_templates_type ON public.hse_report_templates USING btree (report_type);


--
-- Name: idx_hse_reports_confirm_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_reports_confirm_status ON public.hse_reports USING btree (confirm_status);


--
-- Name: idx_hse_reports_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_reports_date ON public.hse_reports USING btree (report_date);


--
-- Name: idx_hse_reports_generation_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_reports_generation_status ON public.hse_reports USING btree (generation_status);


--
-- Name: idx_hse_reports_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_reports_period ON public.hse_reports USING btree (report_period);


--
-- Name: idx_hse_reports_report_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_reports_report_status ON public.hse_reports USING btree (report_status);


--
-- Name: idx_hse_reports_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_reports_status ON public.hse_reports USING btree (status);


--
-- Name: idx_hse_reports_template_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_reports_template_category ON public.hse_reports USING btree (template_category);


--
-- Name: idx_hse_reports_template_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_reports_template_id ON public.hse_reports USING btree (template_id);


--
-- Name: idx_hse_reports_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_reports_type ON public.hse_reports USING btree (report_type);


--
-- Name: idx_hse_resp_area_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_resp_area_code ON public.hse_responsibility_area USING btree (area_code) WHERE (is_deleted = false);


--
-- Name: idx_hse_resp_area_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_resp_area_org ON public.hse_responsibility_area USING btree (org_unit_id) WHERE (is_deleted = false);


--
-- Name: idx_hse_resp_area_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_resp_area_parent ON public.hse_responsibility_area USING btree (parent_id) WHERE (is_deleted = false);


--
-- Name: idx_hse_resp_config_position; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_resp_config_position ON public.hse_responsibility_config USING btree (position_id) WHERE (is_deleted = false);


--
-- Name: idx_hse_resp_config_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_resp_config_type ON public.hse_responsibility_config USING btree (default_responsibility_type) WHERE (is_deleted = false);


--
-- Name: idx_hse_resp_emp_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_resp_emp_active ON public.hse_responsibility USING btree (employee_id, status, is_deleted) WHERE (is_deleted = false);


--
-- Name: idx_hse_resp_employee_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_resp_employee_id ON public.hse_responsibility USING btree (employee_id) WHERE (is_deleted = false);


--
-- Name: idx_hse_resp_grid_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_resp_grid_level ON public.hse_responsibility USING btree (grid_level) WHERE (is_deleted = false);


--
-- Name: idx_hse_resp_org_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_resp_org_active ON public.hse_responsibility USING btree (responsible_org_id, status, is_deleted) WHERE (is_deleted = false);


--
-- Name: idx_hse_resp_org_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_resp_org_id ON public.hse_responsibility USING btree (responsible_org_id) WHERE (is_deleted = false);


--
-- Name: idx_hse_resp_parent_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_resp_parent_id ON public.hse_responsibility USING btree (parent_id) WHERE (is_deleted = false);


--
-- Name: idx_hse_resp_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_resp_status ON public.hse_responsibility USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_hse_resp_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_resp_type ON public.hse_responsibility USING btree (responsibility_type) WHERE (is_deleted = false);


--
-- Name: idx_hse_resp_type_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_resp_type_active ON public.hse_responsibility USING btree (responsibility_type, status, is_deleted) WHERE (is_deleted = false);


--
-- Name: idx_hse_reviews_rect; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_reviews_rect ON public.hse_reviews USING btree (rectification_id);


--
-- Name: idx_hse_reviews_risk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_reviews_risk ON public.hse_reviews USING btree (risk_source_id);


--
-- Name: idx_hse_risk_factors_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_risk_factors_level ON public.hse_risk_factors USING btree (risk_level);


--
-- Name: idx_hse_risk_factors_object; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_risk_factors_object ON public.hse_risk_factors USING btree (risk_object_id);


--
-- Name: idx_hse_risk_factors_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_risk_factors_source ON public.hse_risk_factors USING btree (risk_source_id);


--
-- Name: idx_hse_risk_objects_dept; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_risk_objects_dept ON public.hse_risk_objects USING btree (department_id);


--
-- Name: idx_hse_risk_objects_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_risk_objects_type ON public.hse_risk_objects USING btree (object_type);


--
-- Name: idx_hse_stats_daily_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_stats_daily_date ON public.hse_statistics_daily USING btree (stat_date);


--
-- Name: idx_hse_stats_daily_dept; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_stats_daily_dept ON public.hse_statistics_daily USING btree (department_id);


--
-- Name: idx_hse_stats_dept_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_stats_dept_date ON public.hse_statistics_dept USING btree (stat_date);


--
-- Name: idx_hse_stats_dept_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_stats_dept_period ON public.hse_statistics_dept USING btree (stat_period);


--
-- Name: idx_hse_stats_monthly_dept; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_stats_monthly_dept ON public.hse_statistics_monthly USING btree (department_id);


--
-- Name: idx_hse_stats_monthly_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_stats_monthly_month ON public.hse_statistics_monthly USING btree (stat_month);


--
-- Name: idx_hse_stats_monthly_year; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_stats_monthly_year ON public.hse_statistics_monthly USING btree (stat_year);


--
-- Name: idx_hse_stats_person_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_stats_person_date ON public.hse_statistics_person USING btree (stat_date);


--
-- Name: idx_hse_stats_person_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_stats_person_name ON public.hse_statistics_person USING btree (person_name);


--
-- Name: idx_hse_stats_yearly_dept; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_stats_yearly_dept ON public.hse_statistics_yearly USING btree (department_id);


--
-- Name: idx_hse_stats_yearly_year; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_stats_yearly_year ON public.hse_statistics_yearly USING btree (stat_year);


--
-- Name: idx_hse_task_reminders_task; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_task_reminders_task ON public.hse_task_reminders USING btree (task_id);


--
-- Name: idx_hse_task_reminders_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_task_reminders_type ON public.hse_task_reminders USING btree (reminder_type);


--
-- Name: idx_hse_tasks_deadline; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_tasks_deadline ON public.hse_tasks USING btree (deadline);


--
-- Name: idx_hse_tasks_dept; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_tasks_dept ON public.hse_tasks USING btree (department_id);


--
-- Name: idx_hse_tasks_overdue; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_tasks_overdue ON public.hse_tasks USING btree (is_overdue);


--
-- Name: idx_hse_tasks_responsible; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_tasks_responsible ON public.hse_tasks USING btree (responsible_person_id);


--
-- Name: idx_hse_tasks_source_event; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_tasks_source_event ON public.hse_tasks USING btree (source_event_id);


--
-- Name: idx_hse_tasks_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_tasks_status ON public.hse_tasks USING btree (status);


--
-- Name: idx_hse_tasks_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_tasks_type ON public.hse_tasks USING btree (task_type);


--
-- Name: idx_hse_training_ledger_monthly_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hse_training_ledger_monthly_month ON public.hse_training_ledger_monthly USING btree (month);


--
-- Name: idx_imp_batch_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_imp_batch_created ON public.employee_import_batch USING btree (created_at) WHERE (is_deleted = false);


--
-- Name: idx_imp_batch_operator; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_imp_batch_operator ON public.employee_import_batch USING btree (operator) WHERE ((is_deleted = false) AND (operator IS NOT NULL));


--
-- Name: idx_imp_batch_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_imp_batch_status ON public.employee_import_batch USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_imp_map_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_imp_map_active ON public.employee_import_mapping_rule USING btree (source_value, status, match_priority DESC) WHERE (is_deleted = false);


--
-- Name: idx_imp_map_cond; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_imp_map_cond ON public.employee_import_mapping_rule USING btree (source_value, condition_dept) WHERE ((is_deleted = false) AND (condition_dept IS NOT NULL));


--
-- Name: idx_imp_map_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_imp_map_source ON public.employee_import_mapping_rule USING btree (source_value, source_type) WHERE (is_deleted = false);


--
-- Name: idx_imp_map_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_imp_map_target ON public.employee_import_mapping_rule USING btree (target_type, target_id) WHERE (is_deleted = false);


--
-- Name: idx_imp_map_version; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_imp_map_version ON public.employee_import_mapping_rule USING btree (rule_version) WHERE (is_deleted = false);


--
-- Name: idx_imp_pending_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_imp_pending_batch ON public.employee_import_pending USING btree (batch_id) WHERE (is_deleted = false);


--
-- Name: idx_imp_pending_batch_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_imp_pending_batch_status ON public.employee_import_pending USING btree (batch_id, status) WHERE (is_deleted = false);


--
-- Name: idx_imp_pending_emp_no; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_imp_pending_emp_no ON public.employee_import_pending USING btree (employee_no) WHERE ((is_deleted = false) AND (employee_no IS NOT NULL));


--
-- Name: idx_imp_pending_idhash; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_imp_pending_idhash ON public.employee_import_pending USING btree (id_card_hash) WHERE ((is_deleted = false) AND (id_card_hash IS NOT NULL));


--
-- Name: idx_imp_pending_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_imp_pending_status ON public.employee_import_pending USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_imp_pending_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_imp_pending_type ON public.employee_import_pending USING btree (pending_type) WHERE (is_deleted = false);


--
-- Name: idx_imp_ver_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_imp_ver_date ON public.employee_import_mapping_rule_version USING btree (effective_date, expire_date) WHERE (is_deleted = false);


--
-- Name: idx_imp_ver_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_imp_ver_status ON public.employee_import_mapping_rule_version USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_import_batch_module; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_import_batch_module ON public.import_batch USING btree (module_code) WHERE (is_deleted = false);


--
-- Name: idx_import_batch_operator; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_import_batch_operator ON public.import_batch USING btree (operator_id) WHERE (is_deleted = false);


--
-- Name: idx_import_batch_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_import_batch_status ON public.import_batch USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_import_error_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_import_error_batch ON public.import_error_log USING btree (batch_id) WHERE (is_deleted = false);


--
-- Name: idx_import_error_row; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_import_error_row ON public.import_error_log USING btree (row_number) WHERE (is_deleted = false);


--
-- Name: idx_import_logs_data_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_import_logs_data_period ON public.import_logs USING btree (data_period);


--
-- Name: idx_import_logs_file_record_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_import_logs_file_record_id ON public.import_logs USING btree (file_record_id);


--
-- Name: idx_import_logs_job_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_import_logs_job_id ON public.import_logs USING btree (job_id);


--
-- Name: idx_import_logs_module_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_import_logs_module_type ON public.import_logs USING btree (module_type);


--
-- Name: idx_import_logs_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_import_logs_status ON public.import_logs USING btree (status);


--
-- Name: idx_induction_created_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_induction_created_by ON public.employee_induction_training USING btree (created_by) WHERE ((created_by IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_induction_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_induction_employee ON public.employee_induction_training USING btree (employee_id) WHERE (is_deleted = false);


--
-- Name: idx_induction_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_induction_expiry ON public.employee_induction_training USING btree (expiry_date) WHERE ((expiry_date IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_induction_overall_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_induction_overall_status ON public.employee_induction_training USING btree (overall_status) WHERE (is_deleted = false);


--
-- Name: idx_induction_position; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_induction_position ON public.employee_induction_training USING btree (position_id) WHERE (is_deleted = false);


--
-- Name: idx_induction_result; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_induction_result ON public.employee_induction_training USING btree (overall_result) WHERE ((overall_result IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_induction_start_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_induction_start_date ON public.employee_induction_training USING btree (induction_start_date) WHERE (is_deleted = false);


--
-- Name: idx_inshist_current; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inshist_current ON public.insurance_history USING btree (is_current);


--
-- Name: idx_inshist_end; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inshist_end ON public.insurance_history USING btree (end_date);


--
-- Name: idx_inshist_plate; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inshist_plate ON public.insurance_history USING btree (plate);


--
-- Name: idx_inshist_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inshist_start ON public.insurance_history USING btree (start_date);


--
-- Name: idx_inshist_vehicle; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inshist_vehicle ON public.insurance_history USING btree (vehicle_id);


--
-- Name: idx_inspection_plan_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_plan_active ON public.inspection_plan USING btree (is_active) WHERE ((is_active = true) AND (is_deleted = false));


--
-- Name: idx_inspection_plan_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_plan_category ON public.inspection_plan USING btree (plan_category) WHERE ((plan_category IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_inspection_plan_department; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_plan_department ON public.inspection_plan USING btree (department_id) WHERE ((department_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_inspection_plan_next_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_plan_next_date ON public.inspection_plan USING btree (next_inspection_date) WHERE ((next_inspection_date IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_inspection_plan_position; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_plan_position ON public.inspection_plan USING btree (position_id) WHERE ((position_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_inspection_plan_responsible; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_plan_responsible ON public.inspection_plan USING btree (responsible_id) WHERE (is_deleted = false);


--
-- Name: idx_inspection_plan_start_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_plan_start_date ON public.inspection_plan USING btree (start_date) WHERE (is_deleted = false);


--
-- Name: idx_inspection_plan_template; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_plan_template ON public.inspection_plan USING btree (template_id) WHERE ((template_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_inspection_plan_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_plan_type ON public.inspection_plan USING btree (plan_type) WHERE (is_deleted = false);


--
-- Name: idx_inspection_record_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_record_employee ON public.inspection_record USING btree (employee_id) WHERE (is_deleted = false);


--
-- Name: idx_inspection_record_hazard; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_record_hazard ON public.inspection_record USING btree (is_hazard_detected) WHERE ((is_hazard_detected = true) AND (is_deleted = false));


--
-- Name: idx_inspection_record_hazard_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_record_hazard_id ON public.inspection_record USING btree (hazard_record_id) WHERE ((hazard_record_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_inspection_record_plan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_record_plan ON public.inspection_record USING btree (plan_id) WHERE ((plan_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_inspection_record_position; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_record_position ON public.inspection_record USING btree (position_id) WHERE ((position_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_inspection_record_result; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_record_result ON public.inspection_record USING btree (result) WHERE (is_deleted = false);


--
-- Name: idx_inspection_record_task; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_record_task ON public.inspection_record USING btree (task_id) WHERE (is_deleted = false);


--
-- Name: idx_inspection_record_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_record_time ON public.inspection_record USING btree (inspection_time) WHERE (is_deleted = false);


--
-- Name: idx_inspection_task_approval_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_task_approval_status ON public.inspection_task USING btree (approval_status) WHERE ((approval_status IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_inspection_task_assignee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_task_assignee ON public.inspection_task USING btree (assignee_id) WHERE (is_deleted = false);


--
-- Name: idx_inspection_task_due_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_task_due_date ON public.inspection_task USING btree (due_date) WHERE ((due_date IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_inspection_task_plan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_task_plan ON public.inspection_task USING btree (plan_id) WHERE (is_deleted = false);


--
-- Name: idx_inspection_task_priority; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_task_priority ON public.inspection_task USING btree (priority) WHERE (is_deleted = false);


--
-- Name: idx_inspection_task_scheduled_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_task_scheduled_date ON public.inspection_task USING btree (scheduled_date) WHERE (is_deleted = false);


--
-- Name: idx_inspection_task_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_task_status ON public.inspection_task USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_inspection_task_supervisor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inspection_task_supervisor ON public.inspection_task USING btree (supervisor_id) WHERE ((supervisor_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_legacy_migration_failures_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_legacy_migration_failures_code ON public.legacy_migration_failures USING btree (error_code);


--
-- Name: idx_legacy_migration_records_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_legacy_migration_records_batch ON public.legacy_migration_records USING btree (batch_id);


--
-- Name: idx_legacy_migration_records_entity_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_legacy_migration_records_entity_status ON public.legacy_migration_records USING btree (source, entity, status);


--
-- Name: idx_legacy_migration_records_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_legacy_migration_records_parent ON public.legacy_migration_records USING btree (source, legacy_parent_id) WHERE (legacy_parent_id IS NOT NULL);


--
-- Name: idx_login_attempts_username; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_login_attempts_username ON public.login_attempts USING btree (username, attempt_time);


--
-- Name: idx_materials_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_materials_category ON public.emergency_materials USING btree (category);


--
-- Name: idx_materials_expire; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_materials_expire ON public.emergency_materials USING btree (expire_date);


--
-- Name: idx_meet_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_meet_code ON public.meeting_records USING btree (meeting_code);


--
-- Name: idx_meet_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_meet_date ON public.meeting_records USING btree (meeting_date);


--
-- Name: idx_meet_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_meet_employee ON public.meeting_records USING btree (employee_id);


--
-- Name: idx_meet_meeting_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_meet_meeting_emp ON public.meeting_records USING btree (meeting_code, employee_id);


--
-- Name: idx_meet_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_meet_status ON public.meeting_records USING btree (attendance_status);


--
-- Name: idx_menus_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menus_active ON public.menus USING btree (is_active);


--
-- Name: idx_menus_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menus_parent ON public.menus USING btree (parent_id);


--
-- Name: idx_menus_permission; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menus_permission ON public.menus USING btree (permission);


--
-- Name: idx_menus_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_menus_type ON public.menus USING btree (type);


--
-- Name: idx_metric_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_metric_category ON public.hse_assessment_metric USING btree (category);


--
-- Name: idx_metric_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_metric_code ON public.hse_assessment_metric USING btree (metric_code) WHERE (is_deleted = false);


--
-- Name: idx_metric_rule_valid_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_metric_rule_valid_time ON public.hse_assessment_metric_rule USING btree (valid_from, valid_to) WHERE (is_deleted = false);


--
-- Name: idx_metric_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_metric_status ON public.hse_assessment_metric USING btree (status);


--
-- Name: idx_mobile_dispatch_assignee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mobile_dispatch_assignee ON public.mobile_dispatch_tasks USING btree (assignee_employee_id, status);


--
-- Name: idx_mobile_dispatch_assigner; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mobile_dispatch_assigner ON public.mobile_dispatch_tasks USING btree (assigner_employee_id, status);


--
-- Name: idx_mobile_dispatch_record; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_mobile_dispatch_record ON public.mobile_dispatch_tasks USING btree (record_type, record_id);


--
-- Name: idx_notifications_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_created_at ON public.notifications USING btree (created_at DESC);


--
-- Name: idx_notifications_is_read; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_is_read ON public.notifications USING btree (is_read);


--
-- Name: idx_notifications_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_user_id ON public.notifications USING btree (user_id);


--
-- Name: idx_oap_age; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_oap_age ON public.over_age_personnel USING btree (age);


--
-- Name: idx_oap_control; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_oap_control ON public.over_age_personnel USING btree (control_type);


--
-- Name: idx_oap_dept; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_oap_dept ON public.over_age_personnel USING btree (dept);


--
-- Name: idx_oap_expire; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_oap_expire ON public.over_age_personnel USING btree (expire_date);


--
-- Name: idx_oap_idcard; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_oap_idcard ON public.over_age_personnel USING btree (id_card);


--
-- Name: idx_oap_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_oap_name ON public.over_age_personnel USING btree (name);


--
-- Name: idx_oap_optimize; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_oap_optimize ON public.over_age_personnel USING btree (optimize_status);


--
-- Name: idx_oap_person; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_oap_person ON public.over_age_personnel USING btree (personnel_id);


--
-- Name: idx_operation_log_action; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_operation_log_action ON public.sys_operation_log USING btree (action);


--
-- Name: idx_operation_log_created_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_operation_log_created_at ON public.sys_operation_log USING btree (created_at DESC);


--
-- Name: idx_operation_log_module; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_operation_log_module ON public.sys_operation_log USING btree (module);


--
-- Name: idx_operation_log_user_action; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_operation_log_user_action ON public.sys_operation_log USING btree (user_id, action);


--
-- Name: idx_operation_log_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_operation_log_user_id ON public.sys_operation_log USING btree (user_id);


--
-- Name: idx_pas_dept; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pas_dept ON public.personnel_assessment_summary USING btree (dept_id);


--
-- Name: idx_pas_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pas_emp ON public.personnel_assessment_summary USING btree (employee_id);


--
-- Name: idx_pas_grade; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pas_grade ON public.personnel_assessment_summary USING btree (grade);


--
-- Name: idx_pas_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pas_period ON public.personnel_assessment_summary USING btree (period_year, period_type);


--
-- Name: idx_patrol_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_patrol_date ON public.grid_patrol_logs USING btree (patrol_date);


--
-- Name: idx_patrol_grid; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_patrol_grid ON public.grid_patrol_logs USING btree (grid_id);


--
-- Name: idx_patrol_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_patrol_user ON public.grid_patrol_logs USING btree (patrol_user);


--
-- Name: idx_person_age; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_person_age ON public.personnel USING btree (age);


--
-- Name: idx_person_birth; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_person_birth ON public.personnel USING btree (birth_date);


--
-- Name: idx_person_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_person_category ON public.personnel USING btree (person_category);


--
-- Name: idx_person_deleted; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_person_deleted ON public.personnel USING btree (is_deleted);


--
-- Name: idx_person_dept; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_person_dept ON public.personnel USING btree (dept);


--
-- Name: idx_person_empcode; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_person_empcode ON public.personnel USING btree (employee_code);


--
-- Name: idx_person_hire; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_person_hire ON public.personnel USING btree (hire_date);


--
-- Name: idx_person_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_person_name ON public.personnel USING btree (name);


--
-- Name: idx_person_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_person_status ON public.personnel USING btree (status);


--
-- Name: idx_personnel_insurance_emp_type_current; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_personnel_insurance_emp_type_current ON public.personnel_insurance USING btree (employee_id, insurance_type) WHERE (is_deleted = false);


--
-- Name: idx_personnel_insurance_employee_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_personnel_insurance_employee_id ON public.personnel_insurance USING btree (employee_id) WHERE (is_deleted = false);


--
-- Name: idx_personnel_insurance_personnel_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_personnel_insurance_personnel_id ON public.personnel_insurance USING btree (personnel_id) WHERE (is_deleted = false);


--
-- Name: idx_pg_sync_outbox_agg_rev; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pg_sync_outbox_agg_rev ON public.pg_sync_outbox USING btree (aggregate_type, aggregate_id, sync_revision DESC);


--
-- Name: idx_pg_sync_outbox_lease; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pg_sync_outbox_lease ON public.pg_sync_outbox USING btree (status, locked_at) WHERE ((status)::text = 'processing'::text);


--
-- Name: idx_pg_sync_outbox_status_retry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pg_sync_outbox_status_retry ON public.pg_sync_outbox USING btree (status, next_retry_at);


--
-- Name: idx_pi_current; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pi_current ON public.personnel_insurance USING btree (is_current);


--
-- Name: idx_pi_expire; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pi_expire ON public.personnel_insurance USING btree (expire_date);


--
-- Name: idx_pi_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pi_name ON public.personnel_insurance USING btree (person_name);


--
-- Name: idx_pi_person; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pi_person ON public.personnel_insurance USING btree (personnel_id);


--
-- Name: idx_pi_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pi_type ON public.personnel_insurance USING btree (insurance_type);


--
-- Name: idx_plan_attachments_latest; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plan_attachments_latest ON public.emergency_plan_attachments USING btree (plan_id, is_latest) WHERE (is_deleted = false);


--
-- Name: idx_plan_attachments_plan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plan_attachments_plan ON public.emergency_plan_attachments USING btree (plan_id);


--
-- Name: idx_plan_item_plan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plan_item_plan ON public.hse_assessment_plan_item USING btree (plan_id);


--
-- Name: idx_plan_module; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plan_module ON public.hse_assessment_plan USING btree (module_code, status);


--
-- Name: idx_plan_versions_plan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plan_versions_plan ON public.emergency_plan_versions USING btree (plan_id);


--
-- Name: idx_pos_map_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_map_active ON public.employee_position_mapping_rule USING btree (source_position, status, effective_date, expire_date) WHERE (is_deleted = false);


--
-- Name: idx_pos_map_cond; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_map_cond ON public.employee_position_mapping_rule USING btree (source_position, condition_dept) WHERE ((is_deleted = false) AND (condition_dept IS NOT NULL));


--
-- Name: idx_pos_map_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_map_source ON public.employee_position_mapping_rule USING btree (source_position) WHERE (is_deleted = false);


--
-- Name: idx_pos_map_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_map_target ON public.employee_position_mapping_rule USING btree (target_position_id) WHERE (is_deleted = false);


--
-- Name: idx_pos_map_version; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_map_version ON public.employee_position_mapping_rule USING btree (rule_version) WHERE (is_deleted = false);


--
-- Name: idx_pos_safety_created_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_safety_created_by ON public.position_safety_profile USING btree (created_by) WHERE ((created_by IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_pos_safety_last_assessment; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_safety_last_assessment ON public.position_safety_profile USING btree (last_risk_assessment_date) WHERE ((last_risk_assessment_date IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_pos_safety_risk_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_safety_risk_level ON public.position_safety_profile USING btree (risk_level) WHERE (is_deleted = false);


--
-- Name: idx_pos_safety_risk_score; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_safety_risk_score ON public.position_safety_profile USING btree (risk_score DESC NULLS LAST) WHERE (is_deleted = false);


--
-- Name: idx_pos_safety_safety_critical; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_safety_safety_critical ON public.position_safety_profile USING btree (required_safety_critical) WHERE ((required_safety_critical = true) AND (is_deleted = false));


--
-- Name: idx_pos_safety_special_operation; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_safety_special_operation ON public.position_safety_profile USING btree (required_special_operation) WHERE ((required_special_operation = true) AND (is_deleted = false));


--
-- Name: idx_pos_safety_work_permit; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_safety_work_permit ON public.position_safety_profile USING btree (work_permit_required) WHERE ((work_permit_required = true) AND (is_deleted = false));


--
-- Name: idx_pos_training_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_training_category ON public.position_training_requirement USING btree (training_category) WHERE (is_deleted = false);


--
-- Name: idx_pos_training_cert_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_training_cert_category ON public.position_training_requirement USING btree (required_certificate_category) WHERE ((required_certificate_category IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_pos_training_created_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_training_created_by ON public.position_training_requirement USING btree (created_by) WHERE ((created_by IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_pos_training_mandatory; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_training_mandatory ON public.position_training_requirement USING btree (is_mandatory) WHERE ((is_mandatory = true) AND (is_deleted = false));


--
-- Name: idx_pos_training_onboarding; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_training_onboarding ON public.position_training_requirement USING btree (is_onboarding_required) WHERE ((is_onboarding_required = true) AND (is_deleted = false));


--
-- Name: idx_pos_training_position; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_training_position ON public.position_training_requirement USING btree (position_id) WHERE (is_deleted = false);


--
-- Name: idx_pos_training_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pos_training_type ON public.position_training_requirement USING btree (training_type) WHERE (is_deleted = false);


--
-- Name: idx_position_dept; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_position_dept ON public."position" USING btree (dept_id) WHERE (is_deleted = false);


--
-- Name: idx_rect_eval_score; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rect_eval_score ON public.hse_rectification_evaluation USING btree (effect_score DESC) WHERE (is_deleted = false);


--
-- Name: idx_rect_eval_task; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rect_eval_task ON public.hse_rectification_evaluation USING btree (task_id) WHERE (is_deleted = false);


--
-- Name: idx_rect_eval_warning; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rect_eval_warning ON public.hse_rectification_evaluation USING btree (warning_id) WHERE (is_deleted = false);


--
-- Name: idx_rectification_action_action_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rectification_action_action_code ON public.rectification_action USING btree (action_code) WHERE ((action_code IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_rectification_action_responsible; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rectification_action_responsible ON public.rectification_action USING btree (responsible_id) WHERE ((responsible_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_rectification_action_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rectification_action_status ON public.rectification_action USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_rectification_action_task; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rectification_action_task ON public.rectification_action USING btree (task_id) WHERE (is_deleted = false);


--
-- Name: idx_rectification_task_deadline; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rectification_task_deadline ON public.rectification_task USING btree (deadline_date) WHERE (is_deleted = false);


--
-- Name: idx_rectification_task_department; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rectification_task_department ON public.rectification_task USING btree (department_id) WHERE ((department_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_rectification_task_hazard; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rectification_task_hazard ON public.rectification_task USING btree (hazard_id) WHERE (is_deleted = false);


--
-- Name: idx_rectification_task_responsible; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rectification_task_responsible ON public.rectification_task USING btree (responsible_id) WHERE (is_deleted = false);


--
-- Name: idx_rectification_task_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rectification_task_status ON public.rectification_task USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_reg_attachments_latest; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reg_attachments_latest ON public.regulation_attachments USING btree (regulation_id, is_latest) WHERE (is_deleted = false);


--
-- Name: idx_reg_attachments_reg; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reg_attachments_reg ON public.regulation_attachments USING btree (regulation_id);


--
-- Name: idx_reg_attachments_version; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reg_attachments_version ON public.regulation_attachments USING btree (regulation_id, version);


--
-- Name: idx_reg_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reg_category ON public.regulations USING btree (category);


--
-- Name: idx_reg_deleted; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reg_deleted ON public.regulations USING btree (is_deleted);


--
-- Name: idx_reg_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reg_name ON public.regulations USING btree (name);


--
-- Name: idx_reg_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reg_status ON public.regulations USING btree (status);


--
-- Name: idx_reg_versions_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reg_versions_created ON public.regulation_versions USING btree (created_at);


--
-- Name: idx_reg_versions_reg; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_reg_versions_reg ON public.regulation_versions USING btree (regulation_id);


--
-- Name: idx_respform_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_respform_employee ON public.safety_responsibility_forms USING btree (employee_id);


--
-- Name: idx_respform_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_respform_status ON public.safety_responsibility_forms USING btree (sign_status);


--
-- Name: idx_respform_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_respform_type ON public.safety_responsibility_forms USING btree (form_type);


--
-- Name: idx_respform_year; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_respform_year ON public.safety_responsibility_forms USING btree (year);


--
-- Name: idx_review_record_hazard; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_review_record_hazard ON public.review_record USING btree (hazard_id) WHERE (is_deleted = false);


--
-- Name: idx_review_record_result; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_review_record_result ON public.review_record USING btree (review_result) WHERE (is_deleted = false);


--
-- Name: idx_review_record_reviewer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_review_record_reviewer ON public.review_record USING btree (reviewer_id) WHERE (is_deleted = false);


--
-- Name: idx_review_record_task; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_review_record_task ON public.review_record USING btree (task_id) WHERE ((task_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_rhl_hazard; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rhl_hazard ON public.risk_hazard_links USING btree (hazard_id);


--
-- Name: idx_rhl_risk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rhl_risk ON public.risk_hazard_links USING btree (risk_id);


--
-- Name: idx_rhl_uniq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_rhl_uniq ON public.risk_hazard_links USING btree (risk_id, hazard_id);


--
-- Name: idx_risk_area; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_risk_area ON public.risk_sources USING btree (area);


--
-- Name: idx_risk_attachments_latest; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_risk_attachments_latest ON public.risk_attachments USING btree (risk_id, is_latest) WHERE (is_deleted = false);


--
-- Name: idx_risk_attachments_risk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_risk_attachments_risk ON public.risk_attachments USING btree (risk_id);


--
-- Name: idx_risk_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_risk_category ON public.risk_sources USING btree (category);


--
-- Name: idx_risk_data_period; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_risk_data_period ON public.risk_sources USING btree (data_period);


--
-- Name: idx_risk_import_job_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_risk_import_job_id ON public.risk_sources USING btree (import_job_id);


--
-- Name: idx_risk_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_risk_level ON public.risk_sources USING btree (level);


--
-- Name: idx_risk_level_employee_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_risk_level_employee_id ON public.risk_level_records USING btree (employee_id);


--
-- Name: idx_risk_level_valid_from; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_risk_level_valid_from ON public.risk_level_records USING btree (valid_from);


--
-- Name: idx_risk_row_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_risk_row_hash ON public.risk_sources USING btree (row_hash);


--
-- Name: idx_risk_score_calculated_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_risk_score_calculated_at ON public.risk_score_records USING btree (calculated_at);


--
-- Name: idx_risk_score_employee_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_risk_score_employee_id ON public.risk_score_records USING btree (employee_id);


--
-- Name: idx_risk_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_risk_status ON public.risk_sources USING btree (status);


--
-- Name: idx_risk_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_risk_type ON public.risk_sources USING btree (type);


--
-- Name: idx_risk_versions_risk; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_risk_versions_risk ON public.risk_versions USING btree (risk_id);


--
-- Name: idx_roles_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_roles_active ON public.roles USING btree (is_active);


--
-- Name: idx_roles_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_roles_code ON public.roles USING btree (code);


--
-- Name: idx_roster_group; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_roster_group ON public.training_roster USING btree (group_name);


--
-- Name: idx_roster_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_roster_level ON public.training_roster USING btree (level);


--
-- Name: idx_rule_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rule_category ON public.hse_assessment_rule USING btree (category) WHERE (is_deleted = false);


--
-- Name: idx_rule_metric; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rule_metric ON public.hse_assessment_rule USING btree (metric_code) WHERE (is_deleted = false);


--
-- Name: idx_rule_metric_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rule_metric_active ON public.hse_assessment_metric_rule USING btree (metric_code, active) WHERE (is_deleted = false);


--
-- Name: idx_rule_object_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rule_object_type ON public.hse_assessment_metric_rule USING btree (object_type, object_value) WHERE (is_deleted = false);


--
-- Name: idx_rule_priority; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rule_priority ON public.hse_assessment_metric_rule USING btree (priority DESC);


--
-- Name: idx_rule_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rule_source ON public.hse_assessment_rule USING btree (source_table) WHERE (is_deleted = false);


--
-- Name: idx_rule_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rule_status ON public.hse_assessment_rule USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_rule_valid_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rule_valid_time ON public.hse_assessment_rule USING btree (valid_from, valid_to) WHERE (is_deleted = false);


--
-- Name: idx_safety_standard_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_safety_standard_level ON public.safety_standard_clauses USING btree (level);


--
-- Name: idx_safety_standard_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_safety_standard_parent ON public.safety_standard_clauses USING btree (parent_id);


--
-- Name: idx_safety_standard_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_safety_standard_status ON public.safety_standard_clauses USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_score_cycle; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_score_cycle ON public.hse_assessment_score USING btree (cycle_id);


--
-- Name: idx_score_detail_cycle_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_score_detail_cycle_target ON public.hse_assessment_score_detail USING btree (cycle_id, target_id) WHERE (is_deleted = false);


--
-- Name: idx_score_detail_idem; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_score_detail_idem ON public.hse_assessment_score_detail USING btree (target_id, rule_id, source_table, source_id) WHERE (is_deleted = false);


--
-- Name: idx_score_detail_rule; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_score_detail_rule ON public.hse_assessment_score_detail USING btree (rule_id) WHERE (is_deleted = false);


--
-- Name: idx_score_detail_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_score_detail_source ON public.hse_assessment_score_detail USING btree (source_table, source_id) WHERE (is_deleted = false);


--
-- Name: idx_score_detail_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_score_detail_status ON public.hse_assessment_score_detail USING btree (review_status) WHERE (is_deleted = false);


--
-- Name: idx_score_metric; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_score_metric ON public.hse_assessment_score USING btree (metric_id);


--
-- Name: idx_score_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_score_status ON public.hse_assessment_score USING btree (review_status);


--
-- Name: idx_score_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_score_target ON public.hse_assessment_score USING btree (target_id);


--
-- Name: idx_score_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_score_unique ON public.hse_assessment_score USING btree (target_id, metric_id) WHERE (is_deleted = false);


--
-- Name: idx_tar_batch_no; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tar_batch_no ON public.training_activity_records USING btree (batch_no);


--
-- Name: idx_tar_kind_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tar_kind_month ON public.training_activity_records USING btree (activity_kind, month);


--
-- Name: idx_tar_review_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tar_review_status ON public.training_activity_records USING btree (review_status, record_status);


--
-- Name: idx_tar_submitter; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tar_submitter ON public.training_activity_records USING btree (submitter_employee_id, created_at DESC);


--
-- Name: idx_tar_town_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tar_town_month ON public.training_activity_records USING btree (town, month);


--
-- Name: idx_target_cycle; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_target_cycle ON public.hse_assessment_target USING btree (cycle_id);


--
-- Name: idx_target_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_target_employee ON public.hse_assessment_target USING btree (employee_id);


--
-- Name: idx_target_position; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_target_position ON public.hse_assessment_target USING btree ("position");


--
-- Name: idx_target_score; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_target_score ON public.hse_assessment_target USING btree (score_total DESC);


--
-- Name: idx_target_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_target_status ON public.hse_assessment_target USING btree (status);


--
-- Name: idx_target_township; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_target_township ON public.hse_assessment_target USING btree (township);


--
-- Name: idx_team_members_team; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_team_members_team ON public.emergency_team_members USING btree (team_id);


--
-- Name: idx_todo_sources_cadence; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_todo_sources_cadence ON public.hse_todo_sources USING gin (cadence);


--
-- Name: idx_todo_sources_enabled; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_todo_sources_enabled ON public.hse_todo_sources USING btree (enabled) WHERE (enabled = true);


--
-- Name: idx_token_blacklist_jti; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_token_blacklist_jti ON public.token_blacklist USING btree (token_jti);


--
-- Name: idx_tr_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tr_date ON public.training_records USING btree (training_date);


--
-- Name: idx_tr_dept; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tr_dept ON public.training_records USING btree (dept);


--
-- Name: idx_tr_gridlevel; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tr_gridlevel ON public.training_records USING btree (grid_level);


--
-- Name: idx_tr_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tr_name ON public.training_records USING btree (name);


--
-- Name: idx_tr_person; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tr_person ON public.training_records USING btree (personnel_id);


--
-- Name: idx_training_attachments_record; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_attachments_record ON public.training_attachments USING btree (record_id);


--
-- Name: idx_training_plans_plan_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_plans_plan_type ON public.training_plans USING btree (plan_type);


--
-- Name: idx_training_plans_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_plans_status ON public.training_plans USING btree (status);


--
-- Name: idx_training_record_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_record_category ON public.training_record USING btree (training_category) WHERE (is_deleted = false);


--
-- Name: idx_training_record_certificate; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_record_certificate ON public.training_record USING btree (certificate_issued) WHERE ((certificate_issued = true) AND (is_deleted = false));


--
-- Name: idx_training_record_created_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_record_created_by ON public.training_record USING btree (created_by) WHERE ((created_by IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_training_record_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_record_employee ON public.training_record USING btree (employee_id) WHERE (is_deleted = false);


--
-- Name: idx_training_record_position; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_record_position ON public.training_record USING btree (position_id) WHERE ((position_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_training_record_requirement; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_record_requirement ON public.training_record USING btree (training_requirement_id) WHERE ((training_requirement_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_training_record_result; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_record_result ON public.training_record USING btree (assessment_result) WHERE ((assessment_result IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_training_record_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_record_source ON public.training_record USING btree (training_source) WHERE (is_deleted = false);


--
-- Name: idx_training_record_start_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_record_start_date ON public.training_record USING btree (start_date) WHERE (is_deleted = false);


--
-- Name: idx_training_record_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_record_status ON public.training_record USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_training_record_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_record_type ON public.training_record USING btree (training_type) WHERE (is_deleted = false);


--
-- Name: idx_training_records_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_records_date ON public.training_records USING btree (training_date);


--
-- Name: idx_training_records_dept; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_records_dept ON public.training_records USING btree (dept_id);


--
-- Name: idx_training_records_dept_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_records_dept_id ON public.training_records USING btree (dept_id);


--
-- Name: idx_training_records_emp; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_records_emp ON public.training_records USING btree (employee_id);


--
-- Name: idx_training_records_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_records_employee ON public.training_records USING btree (employee_id);


--
-- Name: idx_training_records_plan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_records_plan ON public.training_records USING btree (training_plan_id);


--
-- Name: idx_training_requirements_position; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_requirements_position ON public.training_requirements USING btree (position_id);


--
-- Name: idx_training_status_compliance_rate; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_status_compliance_rate ON public.employee_training_status USING btree (compliance_rate DESC) WHERE (is_deleted = false);


--
-- Name: idx_training_status_compliance_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_status_compliance_status ON public.employee_training_status USING btree (compliance_status) WHERE (is_deleted = false);


--
-- Name: idx_training_status_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_status_employee ON public.employee_training_status USING btree (employee_id) WHERE (is_deleted = false);


--
-- Name: idx_training_status_last_analyzed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_status_last_analyzed ON public.employee_training_status USING btree (last_analyzed_at) WHERE ((last_analyzed_at IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_training_status_next_due; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_status_next_due ON public.employee_training_status USING btree (next_due_date) WHERE ((next_due_date IS NOT NULL) AND (is_deleted = false));


--
-- Name: idx_training_status_position; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_status_position ON public.employee_training_status USING btree (position_id) WHERE (is_deleted = false);


--
-- Name: idx_training_versions_record; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_training_versions_record ON public.training_versions USING btree (record_id);


--
-- Name: idx_untrained_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_untrained_month ON public.hse_untrained_log USING btree (month);


--
-- Name: idx_untrained_trainer_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_untrained_trainer_month ON public.hse_untrained_log USING btree (trainer_id, month);


--
-- Name: idx_users_role; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_users_role ON public.users USING btree (role);


--
-- Name: idx_users_username; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_users_username ON public.users USING btree (username);


--
-- Name: idx_vehicle_deleted; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_deleted ON public.vehicles USING btree (is_deleted);


--
-- Name: idx_vehicle_ins_end; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_ins_end ON public.vehicles USING btree (insurance_end);


--
-- Name: idx_vehicle_ins_start; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_ins_start ON public.vehicles USING btree (insurance_start);


--
-- Name: idx_vehicle_owner; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_owner ON public.vehicles USING btree (owner);


--
-- Name: idx_vehicle_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_status ON public.vehicles USING btree (status);


--
-- Name: idx_vehicle_vin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicle_vin ON public.vehicles USING btree (vin);


--
-- Name: idx_vehicles_plate_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_vehicles_plate_active ON public.vehicles USING btree (plate) WHERE (is_deleted = false);


--
-- Name: idx_vehicles_vin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vehicles_vin ON public.vehicles USING btree (vin) WHERE ((is_deleted = false) AND (vin IS NOT NULL) AND ((vin)::text <> ''::text));


--
-- Name: idx_veto_event; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_veto_event ON public.hse_assessment_veto_rule USING btree (event_type) WHERE (is_deleted = false);


--
-- Name: idx_veto_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_veto_status ON public.hse_assessment_veto_rule USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_violation_records_is_deleted; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_violation_records_is_deleted ON public.violation_records USING btree (is_deleted);


--
-- Name: idx_violation_records_source_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_violation_records_source_type ON public.violation_records USING btree (source_type) WHERE (source_type IS NOT NULL);


--
-- Name: idx_violation_records_violation_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_violation_records_violation_date ON public.violation_records USING btree (violation_date);


--
-- Name: idx_violation_records_violator_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_violation_records_violator_id ON public.violation_records USING btree (violator_id);


--
-- Name: idx_warning_record_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_record_created ON public.hse_warning_record USING btree (created_at DESC);


--
-- Name: idx_warning_record_level; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_record_level ON public.hse_warning_record USING btree (warning_level) WHERE (is_deleted = false);


--
-- Name: idx_warning_record_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_record_org ON public.hse_warning_record USING btree (org_id) WHERE (is_deleted = false);


--
-- Name: idx_warning_record_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_record_source ON public.hse_warning_record USING btree (source_type) WHERE (is_deleted = false);


--
-- Name: idx_warning_record_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_record_status ON public.hse_warning_record USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_warning_record_target; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_record_target ON public.hse_warning_record USING btree (target_id, target_type) WHERE (is_deleted = false);


--
-- Name: idx_warning_rule_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_rule_source ON public.hse_warning_rule USING btree (source_type) WHERE (is_deleted = false);


--
-- Name: idx_warning_rule_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_rule_status ON public.hse_warning_rule USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_warning_rule_version_rule; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_rule_version_rule ON public.hse_warning_rule_version USING btree (rule_id) WHERE (is_deleted = false);


--
-- Name: idx_warning_scheduler_scan_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_scheduler_scan_type ON public.hse_warning_scheduler USING btree (scan_type) WHERE (is_deleted = false);


--
-- Name: idx_warning_scheduler_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_scheduler_status ON public.hse_warning_scheduler USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_warning_task_deadline; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_task_deadline ON public.hse_warning_task USING btree (deadline_date) WHERE (is_deleted = false);


--
-- Name: idx_warning_task_org; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_task_org ON public.hse_warning_task USING btree (org_id) WHERE (is_deleted = false);


--
-- Name: idx_warning_task_priority; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_task_priority ON public.hse_warning_task USING btree (priority) WHERE (is_deleted = false);


--
-- Name: idx_warning_task_responsible; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_task_responsible ON public.hse_warning_task USING btree (responsible_id) WHERE (is_deleted = false);


--
-- Name: idx_warning_task_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_task_status ON public.hse_warning_task USING btree (status) WHERE (is_deleted = false);


--
-- Name: idx_warning_task_warning; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_warning_task_warning ON public.hse_warning_task USING btree (warning_id) WHERE (is_deleted = false);


--
-- Name: idx_workflow_history_instance_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workflow_history_instance_id ON public.workflow_history USING btree (instance_id);


--
-- Name: idx_workflow_instances_initiator_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workflow_instances_initiator_id ON public.workflow_instances USING btree (initiator_id);


--
-- Name: idx_workflow_instances_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workflow_instances_status ON public.workflow_instances USING btree (status);


--
-- Name: idx_workflow_instances_workflow_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workflow_instances_workflow_id ON public.workflow_instances USING btree (workflow_id);


--
-- Name: idx_workflow_tasks_assignee_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workflow_tasks_assignee_id ON public.workflow_tasks USING btree (assignee_id);


--
-- Name: idx_workflow_tasks_instance_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workflow_tasks_instance_id ON public.workflow_tasks USING btree (instance_id);


--
-- Name: idx_workflow_tasks_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_workflow_tasks_status ON public.workflow_tasks USING btree (status);


--
-- Name: idx_wx_binding_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_wx_binding_employee ON public.wechat_user_bindings USING btree (employee_id);


--
-- Name: uk_batch_import_task_no; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_batch_import_task_no ON public.hse_batch_import_tasks USING btree (task_no);


--
-- Name: uk_checklist_template_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_checklist_template_code ON public.inspection_checklist_template USING btree (template_code) WHERE (is_deleted = false);


--
-- Name: uk_dept_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_dept_name ON public.departments USING btree (name);


--
-- Name: uk_doc_category_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_doc_category_code ON public.document_categories USING btree (code) WHERE (is_deleted = false);


--
-- Name: uk_doc_file_uuid; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_doc_file_uuid ON public.document_files USING btree (file_uuid);


--
-- Name: uk_doc_std_rel; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_doc_std_rel ON public.document_standard_relation USING btree (file_id, clause_code);


--
-- Name: uk_doc_tag_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_doc_tag_name ON public.document_tags USING btree (name) WHERE (is_deleted = false);


--
-- Name: uk_doc_tag_rel; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_doc_tag_rel ON public.document_tag_relation USING btree (file_id, tag_id);


--
-- Name: uk_emp_assign_primary; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_emp_assign_primary ON public.employee_assignment USING btree (employee_id) WHERE ((is_primary = true) AND (is_current = true) AND (is_deleted = false));


--
-- Name: uk_emp_cert_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_emp_cert_code ON public.employee_certificate USING btree (cert_code) WHERE ((cert_code IS NOT NULL) AND (is_deleted = false));


--
-- Name: uk_emp_cert_no_type; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_emp_cert_no_type ON public.employee_certificate USING btree (cert_no, cert_category) WHERE ((cert_no IS NOT NULL) AND (is_deleted = false));


--
-- Name: uk_emp_safety_profile_employee; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_emp_safety_profile_employee ON public.employee_safety_profile USING btree (employee_id) WHERE (is_deleted = false);


--
-- Name: uk_employee_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_employee_code ON public.employee USING btree (employee_code) WHERE ((employee_code IS NOT NULL) AND (is_deleted = false));


--
-- Name: uk_employee_idcard_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_employee_idcard_hash ON public.employee USING btree (id_card_hash) WHERE ((id_card_hash IS NOT NULL) AND (is_deleted = false));


--
-- Name: uk_employee_phone_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_employee_phone_hash ON public.employee USING btree (phone_hash) WHERE ((phone_hash IS NOT NULL) AND (is_deleted = false));


--
-- Name: uk_eval_item_task_clause_round; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_eval_item_task_clause_round ON public.standard_evaluation_items USING btree (task_id, clause_id, evaluation_round) WHERE (is_deleted = false);


--
-- Name: uk_grid_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_grid_code ON public.grid_areas USING btree (grid_code);


--
-- Name: uk_hazard_record_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_hazard_record_code ON public.hazard_record USING btree (hazard_code) WHERE (is_deleted = false);


--
-- Name: uk_hse_emp_rel_primary; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_hse_emp_rel_primary ON public.hse_employee_relation USING btree (employee_id) WHERE ((is_deleted = false) AND (is_current = true) AND (is_primary = true));


--
-- Name: uk_hse_events_source; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_hse_events_source ON public.hse_events USING btree (source_table, source_id);


--
-- Name: uk_hse_help_menu_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_hse_help_menu_unique ON public.hse_business_help USING btree (menu_code) WHERE (is_deleted = false);


--
-- Name: uk_hse_op_unit_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_hse_op_unit_code ON public.hse_operation_unit USING btree (unit_code) WHERE (is_deleted = false);


--
-- Name: uk_hse_org_unit_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_hse_org_unit_code ON public.hse_org_unit USING btree (org_code) WHERE (is_deleted = false);


--
-- Name: uk_hse_pos_alias_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_hse_pos_alias_unique ON public.hse_position_alias USING btree (position_id, alias_name) WHERE (is_deleted = false);


--
-- Name: uk_hse_resp_area_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_hse_resp_area_code ON public.hse_responsibility_area USING btree (area_code) WHERE (is_deleted = false);


--
-- Name: uk_hse_resp_config_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_hse_resp_config_unique ON public.hse_responsibility_config USING btree (position_id) WHERE (is_deleted = false);


--
-- Name: uk_import_batch_no; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_import_batch_no ON public.import_batch USING btree (batch_no) WHERE (is_deleted = false);


--
-- Name: uk_induction_employee_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_induction_employee_active ON public.employee_induction_training USING btree (employee_id) WHERE (is_deleted = false);


--
-- Name: uk_inspection_plan_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_inspection_plan_code ON public.inspection_plan USING btree (plan_code) WHERE (is_deleted = false);


--
-- Name: uk_inspection_task_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_inspection_task_code ON public.inspection_task USING btree (task_code) WHERE (is_deleted = false);


--
-- Name: uk_person_idcard; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_person_idcard ON public.personnel USING btree (id_card);


--
-- Name: uk_pos_safety_profile_position; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_pos_safety_profile_position ON public.position_safety_profile USING btree (position_id) WHERE (is_deleted = false);


--
-- Name: uk_pos_training_position_type; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_pos_training_position_type ON public.position_training_requirement USING btree (position_id, training_type) WHERE (is_deleted = false);


--
-- Name: uk_rectification_task_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_rectification_task_code ON public.rectification_task USING btree (task_code) WHERE (is_deleted = false);


--
-- Name: uk_review_record_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_review_record_code ON public.review_record USING btree (review_code) WHERE (is_deleted = false);


--
-- Name: uk_risk_source_id; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_risk_source_id ON public.risk_sources USING btree (source_id);


--
-- Name: uk_roster_name; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_roster_name ON public.training_roster USING btree (name);


--
-- Name: uk_safety_standard_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_safety_standard_code ON public.safety_standard_clauses USING btree (code) WHERE (is_deleted = false);


--
-- Name: uk_training_status_employee_position; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_training_status_employee_position ON public.employee_training_status USING btree (employee_id, position_id) WHERE (is_deleted = false);


--
-- Name: uk_vehicle_plate; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_vehicle_plate ON public.vehicles USING btree (plate);


--
-- Name: uq_bonus_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_bonus_code ON public.hse_bonus_rule USING btree (rule_code);


--
-- Name: uq_deduction_event_bizkey; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_deduction_event_bizkey ON public.hse_assessment_deduction USING btree (cycle_id, target_id, deduction_source, source_table, source_id, ((source_detail ->> 'kind'::text))) WHERE ((is_deleted = false) AND (source_id IS NOT NULL));


--
-- Name: INDEX uq_deduction_event_bizkey; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON INDEX public.uq_deduction_event_bizkey IS '事件模式扣分业务唯一兜底：同周期/对象/来源表/源记录/类型仅一条生效扣分（WP-C Sprint-13）';


--
-- Name: uq_deduction_monthly_bizkey; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_deduction_monthly_bizkey ON public.hse_assessment_deduction USING btree (cycle_id, target_id, deduction_source, source_table, ((source_detail ->> 'kind'::text)), ((source_detail ->> 'deductKey'::text))) WHERE ((is_deleted = false) AND (source_id IS NULL));


--
-- Name: INDEX uq_deduction_monthly_bizkey; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON INDEX public.uq_deduction_monthly_bizkey IS '月度模式扣分业务唯一兜底：同周期/对象/来源表/类型/deductKey 仅一条生效扣分（WP-C Sprint-13）';


--
-- Name: uq_hazards_hazard_record_alive; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_hazards_hazard_record_alive ON public.hazards USING btree (hazard_record_id) WHERE ((hazard_record_id IS NOT NULL) AND (is_deleted = false));


--
-- Name: uq_plan_module_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_plan_module_active ON public.hse_assessment_plan USING btree (module_code) WHERE ((status)::text = 'active'::text);


--
-- Name: uq_respform_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_respform_active ON public.safety_responsibility_forms USING btree (year, form_type, employee_id) WHERE (is_deleted = false);


--
-- Name: uq_rule_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_rule_code ON public.hse_assessment_rule USING btree (rule_code);


--
-- Name: uq_rule_detail; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_rule_detail ON public.hse_rule_detail USING btree (rule_id, detail_name);


--
-- Name: uq_veto_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_veto_code ON public.hse_assessment_veto_rule USING btree (rule_code);


--
-- Name: ux_accidents_accident_no; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_accidents_accident_no ON public.accidents USING btree (accident_no) WHERE ((accident_no IS NOT NULL) AND (is_deleted = false));


--
-- Name: ux_attachment_storage_gc_tasks_active_object; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_attachment_storage_gc_tasks_active_object ON public.attachment_storage_gc_tasks USING btree (bucket, object_key) WHERE ((status)::text = ANY ((ARRAY['pending'::character varying, 'processing'::character varying])::text[]));


--
-- Name: ux_biz_attachments_object_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_biz_attachments_object_key ON public.biz_attachments USING btree (object_key);


--
-- Name: ux_external_record_map_feishu_rec; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_external_record_map_feishu_rec ON public.external_record_map USING btree (biz_type, feishu_app_token, feishu_table_id, feishu_record_id) WHERE (feishu_record_id IS NOT NULL);


--
-- Name: ux_gir_client_request_id; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_gir_client_request_id ON public.grid_inspection_records USING btree (client_request_id) WHERE (client_request_id IS NOT NULL);


--
-- Name: ux_hazards_client_request_id; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_hazards_client_request_id ON public.hazards USING btree (client_request_id) WHERE (client_request_id IS NOT NULL);


--
-- Name: ux_mobile_dispatch_client_request_id; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_mobile_dispatch_client_request_id ON public.mobile_dispatch_tasks USING btree (client_request_id) WHERE (client_request_id IS NOT NULL);


--
-- Name: ux_pg_sync_outbox_active_dedup; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_pg_sync_outbox_active_dedup ON public.pg_sync_outbox USING btree (aggregate_type, aggregate_id, sync_revision, event_type) WHERE ((status)::text = ANY ((ARRAY['pending'::character varying, 'processing'::character varying, 'retry_wait'::character varying])::text[]));


--
-- Name: ux_users_employee_id; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_users_employee_id ON public.users USING btree (employee_id) WHERE (employee_id IS NOT NULL);


--
-- Name: ux_wx_binding_app_user_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_wx_binding_app_user_active ON public.wechat_user_bindings USING btree (appid, user_id) WHERE ((bind_status)::text = 'active'::text);


--
-- Name: attachment_storage_gc_tasks trg_attachment_storage_gc_tasks_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_attachment_storage_gc_tasks_updated_at BEFORE UPDATE ON public.attachment_storage_gc_tasks FOR EACH ROW EXECUTE FUNCTION public.tg_attachment_storage_gc_tasks_updated_at();


--
-- Name: hse_bonus_rule trg_bonus_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_bonus_updated_at BEFORE UPDATE ON public.hse_bonus_rule FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: hse_responsibility_chain trg_chain_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_chain_updated_at BEFORE UPDATE ON public.hse_responsibility_chain FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: hse_rule_condition trg_condition_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_condition_updated_at BEFORE UPDATE ON public.hse_rule_condition FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: hse_assessment_cycle trg_cycle_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_cycle_updated_at BEFORE UPDATE ON public.hse_assessment_cycle FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: hse_assessment_deduction trg_deduction_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_deduction_updated_at BEFORE UPDATE ON public.hse_assessment_deduction FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: hse_rule_detail trg_detail_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_detail_updated_at BEFORE UPDATE ON public.hse_rule_detail FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: meeting_records trg_meeting_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_meeting_updated_at BEFORE UPDATE ON public.meeting_records FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: hse_assessment_metric_rule trg_metric_rule_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_metric_rule_updated_at BEFORE UPDATE ON public.hse_assessment_metric_rule FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: hse_assessment_metric trg_metric_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_metric_updated_at BEFORE UPDATE ON public.hse_assessment_metric FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: hse_deduction_adjustment trg_prevent_adjustment_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prevent_adjustment_update BEFORE DELETE OR UPDATE ON public.hse_deduction_adjustment FOR EACH ROW EXECUTE FUNCTION public.prevent_adjustment_modify();


--
-- Name: hse_assessment_audit_log trg_prevent_audit_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prevent_audit_update BEFORE DELETE OR UPDATE ON public.hse_assessment_audit_log FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_modify();


--
-- Name: hse_assessment_event_log trg_prevent_event_delete; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prevent_event_delete BEFORE DELETE ON public.hse_assessment_event_log FOR EACH ROW EXECUTE FUNCTION public.prevent_assessment_event_delete();


--
-- Name: hse_assessment_target trg_prevent_frozen_target; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_prevent_frozen_target BEFORE UPDATE ON public.hse_assessment_target FOR EACH ROW EXECUTE FUNCTION public.prevent_frozen_target_modify();


--
-- Name: safety_responsibility_forms trg_respform_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_respform_updated_at BEFORE UPDATE ON public.safety_responsibility_forms FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: hse_assessment_rule trg_rule_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_rule_updated_at BEFORE UPDATE ON public.hse_assessment_rule FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: hse_assessment_score_detail trg_score_detail_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_score_detail_updated_at BEFORE UPDATE ON public.hse_assessment_score_detail FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: hse_assessment_score trg_score_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_score_updated_at BEFORE UPDATE ON public.hse_assessment_score FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: hse_assessment_target trg_target_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_target_updated_at BEFORE UPDATE ON public.hse_assessment_target FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: hse_assessment_veto_rule trg_veto_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_veto_updated_at BEFORE UPDATE ON public.hse_assessment_veto_rule FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: attachment_storage_gc_tasks attachment_storage_gc_tasks_attachment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attachment_storage_gc_tasks
    ADD CONSTRAINT attachment_storage_gc_tasks_attachment_id_fkey FOREIGN KEY (attachment_id) REFERENCES public.biz_attachments(id) ON DELETE SET NULL;


--
-- Name: audit_record audit_record_operation_log_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_record
    ADD CONSTRAINT audit_record_operation_log_id_fkey FOREIGN KEY (operation_log_id) REFERENCES public.sys_operation_log(id);


--
-- Name: biz_attachments biz_attachments_uploader_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.biz_attachments
    ADD CONSTRAINT biz_attachments_uploader_user_id_fkey FOREIGN KEY (uploader_user_id) REFERENCES public.users(id);


--
-- Name: department department_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.department
    ADD CONSTRAINT department_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.department(id) ON DELETE RESTRICT;


--
-- Name: document_categories document_categories_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_categories
    ADD CONSTRAINT document_categories_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.document_categories(id);


--
-- Name: document_files document_files_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_files
    ADD CONSTRAINT document_files_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.document_categories(id);


--
-- Name: document_standard_relation document_standard_relation_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_standard_relation
    ADD CONSTRAINT document_standard_relation_file_id_fkey FOREIGN KEY (file_id) REFERENCES public.document_files(id);


--
-- Name: document_tag_relation document_tag_relation_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_tag_relation
    ADD CONSTRAINT document_tag_relation_file_id_fkey FOREIGN KEY (file_id) REFERENCES public.document_files(id);


--
-- Name: document_tag_relation document_tag_relation_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_tag_relation
    ADD CONSTRAINT document_tag_relation_tag_id_fkey FOREIGN KEY (tag_id) REFERENCES public.document_tags(id);


--
-- Name: document_versions document_versions_file_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_versions
    ADD CONSTRAINT document_versions_file_id_fkey FOREIGN KEY (file_id) REFERENCES public.document_files(id);


--
-- Name: employee_history employee_history_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_history
    ADD CONSTRAINT employee_history_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employee(id) ON DELETE RESTRICT;


--
-- Name: employee_import_pending employee_import_pending_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_import_pending
    ADD CONSTRAINT employee_import_pending_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.employee_import_batch(id);


--
-- Name: employee_induction_records employee_induction_records_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_induction_records
    ADD CONSTRAINT employee_induction_records_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employee(id);


--
-- Name: employee_induction_records employee_induction_records_manual_operator_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_induction_records
    ADD CONSTRAINT employee_induction_records_manual_operator_user_id_fkey FOREIGN KEY (manual_operator_user_id) REFERENCES public.users(id);


--
-- Name: employee_induction_records employee_induction_records_source_activity_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_induction_records
    ADD CONSTRAINT employee_induction_records_source_activity_id_fkey FOREIGN KEY (source_activity_id) REFERENCES public.training_activity_records(id);


--
-- Name: accidents fk_accidents_handler_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accidents
    ADD CONSTRAINT fk_accidents_handler_id FOREIGN KEY (handler_id) REFERENCES public.employee(id) ON DELETE SET NULL;


--
-- Name: accidents fk_accidents_reporter_employee; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accidents
    ADD CONSTRAINT fk_accidents_reporter_employee FOREIGN KEY (reporter_id) REFERENCES public.employee(id) ON DELETE SET NULL;


--
-- Name: emergency_plans fk_emergency_plans_resp_person_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_plans
    ADD CONSTRAINT fk_emergency_plans_resp_person_id FOREIGN KEY (responsible_person_id) REFERENCES public.employee(id) ON DELETE SET NULL;


--
-- Name: hazards fk_hazards_checker_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hazards
    ADD CONSTRAINT fk_hazards_checker_id FOREIGN KEY (checker_id) REFERENCES public.employee(id) ON DELETE SET NULL;


--
-- Name: hazards fk_hazards_fixer_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hazards
    ADD CONSTRAINT fk_hazards_fixer_id FOREIGN KEY (fixer_id) REFERENCES public.employee(id) ON DELETE SET NULL;


--
-- Name: hse_assessment_plan_item hse_assessment_plan_item_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_plan_item
    ADD CONSTRAINT hse_assessment_plan_item_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.hse_assessment_plan(id) ON DELETE CASCADE;


--
-- Name: hse_assessment_score_detail hse_assessment_score_detail_rule_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_score_detail
    ADD CONSTRAINT hse_assessment_score_detail_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES public.hse_assessment_rule(id);


--
-- Name: hse_assessment_score_detail hse_assessment_score_detail_target_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_assessment_score_detail
    ADD CONSTRAINT hse_assessment_score_detail_target_id_fkey FOREIGN KEY (target_id) REFERENCES public.hse_assessment_target(id);


--
-- Name: hse_employee_org hse_employee_org_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_employee_org
    ADD CONSTRAINT hse_employee_org_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employee(id) ON DELETE RESTRICT;


--
-- Name: hse_employee_org hse_employee_org_enterprise_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_employee_org
    ADD CONSTRAINT hse_employee_org_enterprise_id_fkey FOREIGN KEY (enterprise_id) REFERENCES public.department(id) ON DELETE RESTRICT;


--
-- Name: hse_employee_org hse_employee_org_group_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_employee_org
    ADD CONSTRAINT hse_employee_org_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.department(id) ON DELETE RESTRICT;


--
-- Name: hse_employee_org hse_employee_org_position_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_employee_org
    ADD CONSTRAINT hse_employee_org_position_id_fkey FOREIGN KEY (position_id) REFERENCES public."position"(id) ON DELETE RESTRICT;


--
-- Name: hse_employee_org hse_employee_org_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_employee_org
    ADD CONSTRAINT hse_employee_org_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.department(id) ON DELETE RESTRICT;


--
-- Name: hse_employee_org hse_employee_org_region_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_employee_org
    ADD CONSTRAINT hse_employee_org_region_id_fkey FOREIGN KEY (region_id) REFERENCES public.department(id) ON DELETE RESTRICT;


--
-- Name: hse_employee_org hse_employee_org_supervisor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_employee_org
    ADD CONSTRAINT hse_employee_org_supervisor_id_fkey FOREIGN KEY (supervisor_id) REFERENCES public.employee(id) ON DELETE SET NULL;


--
-- Name: hse_employee_org hse_employee_org_team_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_employee_org
    ADD CONSTRAINT hse_employee_org_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.department(id) ON DELETE RESTRICT;


--
-- Name: hse_position_alias hse_position_alias_position_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_position_alias
    ADD CONSTRAINT hse_position_alias_position_id_fkey FOREIGN KEY (position_id) REFERENCES public."position"(id);


--
-- Name: hse_responsibility_area hse_responsibility_area_org_unit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_responsibility_area
    ADD CONSTRAINT hse_responsibility_area_org_unit_id_fkey FOREIGN KEY (org_unit_id) REFERENCES public.hse_org_unit(id);


--
-- Name: hse_responsibility hse_responsibility_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_responsibility
    ADD CONSTRAINT hse_responsibility_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employee(id);


--
-- Name: hse_responsibility hse_responsibility_responsible_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_responsibility
    ADD CONSTRAINT hse_responsibility_responsible_org_id_fkey FOREIGN KEY (responsible_org_id) REFERENCES public.hse_org_unit(id);


--
-- Name: hse_rule_condition hse_rule_condition_rule_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_rule_condition
    ADD CONSTRAINT hse_rule_condition_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES public.hse_assessment_rule(id);


--
-- Name: hse_rule_detail hse_rule_detail_rule_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.hse_rule_detail
    ADD CONSTRAINT hse_rule_detail_rule_id_fkey FOREIGN KEY (rule_id) REFERENCES public.hse_assessment_rule(id);


--
-- Name: import_error_log import_error_log_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.import_error_log
    ADD CONSTRAINT import_error_log_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.import_batch(id);


--
-- Name: import_logs import_logs_file_record_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.import_logs
    ADD CONSTRAINT import_logs_file_record_id_fkey FOREIGN KEY (file_record_id) REFERENCES public.file_records(id) ON DELETE SET NULL;


--
-- Name: legacy_migration_failures legacy_migration_failures_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legacy_migration_failures
    ADD CONSTRAINT legacy_migration_failures_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.legacy_migration_batches(batch_id);


--
-- Name: legacy_migration_records legacy_migration_records_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legacy_migration_records
    ADD CONSTRAINT legacy_migration_records_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.legacy_migration_batches(batch_id);


--
-- Name: position position_dept_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."position"
    ADD CONSTRAINT position_dept_id_fkey FOREIGN KEY (dept_id) REFERENCES public.department(id) ON DELETE RESTRICT;


--
-- Name: role_menu role_menu_menu_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_menu
    ADD CONSTRAINT role_menu_menu_id_fkey FOREIGN KEY (menu_id) REFERENCES public.menus(id) ON DELETE CASCADE;


--
-- Name: role_menu role_menu_role_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_menu
    ADD CONSTRAINT role_menu_role_id_fkey FOREIGN KEY (role_id) REFERENCES public.roles(id) ON DELETE CASCADE;


--
-- Name: token_blacklist token_blacklist_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.token_blacklist
    ADD CONSTRAINT token_blacklist_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: training_activity_records training_activity_records_origin_activity_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_activity_records
    ADD CONSTRAINT training_activity_records_origin_activity_id_fkey FOREIGN KEY (origin_activity_id) REFERENCES public.training_activity_records(id);


--
-- Name: training_activity_records training_activity_records_reviewer_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_activity_records
    ADD CONSTRAINT training_activity_records_reviewer_employee_id_fkey FOREIGN KEY (reviewer_employee_id) REFERENCES public.employee(id);


--
-- Name: training_activity_records training_activity_records_subject_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_activity_records
    ADD CONSTRAINT training_activity_records_subject_employee_id_fkey FOREIGN KEY (subject_employee_id) REFERENCES public.employee(id);


--
-- Name: training_activity_records training_activity_records_submitter_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_activity_records
    ADD CONSTRAINT training_activity_records_submitter_employee_id_fkey FOREIGN KEY (submitter_employee_id) REFERENCES public.employee(id);


--
-- Name: training_activity_records training_activity_records_submitter_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.training_activity_records
    ADD CONSTRAINT training_activity_records_submitter_user_id_fkey FOREIGN KEY (submitter_user_id) REFERENCES public.users(id);


--
-- Name: user_role user_role_role_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_role
    ADD CONSTRAINT user_role_role_id_fkey FOREIGN KEY (role_id) REFERENCES public.roles(id) ON DELETE CASCADE;


--
-- Name: user_role user_role_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_role
    ADD CONSTRAINT user_role_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: wechat_user_bindings wechat_user_bindings_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wechat_user_bindings
    ADD CONSTRAINT wechat_user_bindings_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employee(id);


--
-- Name: wechat_user_bindings wechat_user_bindings_unbound_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wechat_user_bindings
    ADD CONSTRAINT wechat_user_bindings_unbound_by_fkey FOREIGN KEY (unbound_by) REFERENCES public.users(id);


--
-- Name: wechat_user_bindings wechat_user_bindings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.wechat_user_bindings
    ADD CONSTRAINT wechat_user_bindings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: workflow_history workflow_history_instance_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_history
    ADD CONSTRAINT workflow_history_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES public.workflow_instances(id) ON DELETE CASCADE;


--
-- Name: workflow_instances workflow_instances_workflow_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_instances
    ADD CONSTRAINT workflow_instances_workflow_id_fkey FOREIGN KEY (workflow_id) REFERENCES public.workflows(id) ON DELETE CASCADE;


--
-- Name: workflow_tasks workflow_tasks_instance_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.workflow_tasks
    ADD CONSTRAINT workflow_tasks_instance_id_fkey FOREIGN KEY (instance_id) REFERENCES public.workflow_instances(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--

\unrestrict 1GoHO677RQelYQyir6xKZkadAwbwXtVXwPitznf9pd3PFdk3FekoxonTbZW75N5

