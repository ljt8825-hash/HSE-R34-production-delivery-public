-- SPRINT10 LOCAL TEST FIXTURE ONLY (NOT AUTHORITATIVE PRODUCTION DDL)
-- Reconstructs accident auxiliary tables referenced by server/services/accidentService.js
-- so isolated PostgreSQL E2E can validate application behavior. Production schema
-- remains gated on authoritative dual-base delivery.
CREATE TABLE IF NOT EXISTS accident_attachments (
  id BIGSERIAL PRIMARY KEY,
  accident_id BIGINT NOT NULL,
  filename VARCHAR(255) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  file_type VARCHAR(64) NOT NULL DEFAULT 'document',
  file_size BIGINT NOT NULL DEFAULT 0,
  file_url VARCHAR(512) NOT NULL,
  version VARCHAR(32) NOT NULL DEFAULT '1.0',
  uploaded_by VARCHAR(64),
  is_latest BOOLEAN NOT NULL DEFAULT TRUE,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_accident_attachments_accident ON accident_attachments(accident_id);
CREATE INDEX IF NOT EXISTS idx_accident_attachments_latest ON accident_attachments(accident_id, is_latest);

CREATE TABLE IF NOT EXISTS accident_versions (
  id BIGSERIAL PRIMARY KEY,
  accident_id BIGINT NOT NULL,
  version VARCHAR(32) NOT NULL,
  change_type VARCHAR(32) NOT NULL DEFAULT 'update',
  change_summary TEXT,
  changed_by VARCHAR(64),
  snapshot JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS accident_investigations (
  id BIGSERIAL PRIMARY KEY,
  accident_id BIGINT NOT NULL,
  investigator VARCHAR(255) NOT NULL,
  investigate_date DATE NOT NULL,
  process_detail TEXT,
  findings TEXT,
  conclusion TEXT,
  remark TEXT,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_accident_investigations_accident ON accident_investigations(accident_id);